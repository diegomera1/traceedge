import { DurableObject } from 'cloudflare:workers'
import { codeAt, decodeValid, type Engine, HTTP_RECORDS, valid, WIDTH } from '../shared/protocol.ts'
import {
  type Batch,
  type Bucket,
  CAPACITY,
  type Filter,
  type Page,
  PER_SECOND,
  type Receipt,
  type Result,
  type RowResult,
  refill,
  type Stats,
  type StoreRow,
  type Totals,
  take,
} from '../shared/service.ts'
import { rust, typescript } from '../shared/validate.ts'
import module from './generated/traceedge.wasm'

const validators = { typescript, wasm: rust(module) }
export type Bindings = {
  LOCAL_DEMO: string
  SESSION_KEY: string
  NORTH_KEY: string
  SOUTH_KEY: string
  STREAMS: DurableObjectNamespace<TelemetryStream>
}

const projection = 'id,sensor,sequence,recorded,metric,value,low,high,battery,quality,condition'
const counts = 'received,accepted,rejected,duplicates,conflicts,excursions'
const zero = (): Totals => ({
  received: 0,
  accepted: 0,
  rejected: 0,
  duplicates: 0,
  conflicts: 0,
  excursions: 0,
})
const retention = 64
export class TelemetryStream extends DurableObject<Bindings> {
  private sql: SqlStorage
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS schema_versions (id INTEGER PRIMARY KEY) STRICT')
    const version = this.sql
      .exec<{ v: number }>('SELECT COALESCE(MAX(id),0) v FROM schema_versions')
      .one().v
    // Each named stream has one durable SQLite store. All schema changes are
    // synchronous and ordered before RPC calls are accepted.
    if (version > 1) throw Error('unsupported_schema')
    if (version < 1) {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(`
         CREATE TABLE IF NOT EXISTS samples(
           id INTEGER PRIMARY KEY,sensor INTEGER NOT NULL,sequence INTEGER NOT NULL,
           recorded INTEGER NOT NULL,metric TEXT NOT NULL CHECK(metric IN ('speed','temperature','humidity')),
           value INTEGER NOT NULL,low INTEGER NOT NULL,high INTEGER NOT NULL,battery INTEGER NOT NULL,quality INTEGER NOT NULL,
           condition TEXT NOT NULL CHECK(condition IN ('within','below','above')),wire BLOB NOT NULL CHECK(length(wire)=32),
           UNIQUE(sensor,sequence)
         ) STRICT;
         CREATE INDEX IF NOT EXISTS by_metric ON samples(metric,id);
         CREATE INDEX IF NOT EXISTS by_condition ON samples(condition,id);
         CREATE INDEX IF NOT EXISTS by_sensor ON samples(sensor,id);
         CREATE TABLE IF NOT EXISTS bucket(slot INTEGER PRIMARY KEY,credit INTEGER NOT NULL,updated INTEGER NOT NULL) STRICT;
         CREATE TABLE IF NOT EXISTS counters(slot INTEGER PRIMARY KEY,received INTEGER NOT NULL,
           accepted INTEGER NOT NULL,rejected INTEGER NOT NULL,duplicates INTEGER NOT NULL,conflicts INTEGER NOT NULL,
           excursions INTEGER NOT NULL) STRICT;
         INSERT OR IGNORE INTO counters VALUES(1,0,0,0,0,0,0);
         CREATE TABLE IF NOT EXISTS receipts(
           id INTEGER PRIMARY KEY,engine TEXT NOT NULL,at INTEGER NOT NULL,received INTEGER NOT NULL,accepted INTEGER NOT NULL,
           rejected INTEGER NOT NULL,duplicates INTEGER NOT NULL,conflicts INTEGER NOT NULL,excursions INTEGER NOT NULL,wire BLOB NOT NULL,
           outcomes TEXT NOT NULL
         ) STRICT;
         INSERT INTO schema_versions(id) VALUES(1);
       `)
      })
    }
  }
  private level(): Bucket {
    return (
      this.sql.exec<Bucket>('SELECT credit,updated FROM bucket WHERE slot=1').toArray()[0] ?? {
        credit: CAPACITY * 1000,
        updated: 0,
      }
    )
  }
  private storeBatch(bytes: Uint8Array<ArrayBuffer>, outcomes: RowResult[], totals: Totals) {
    const candidates = outcomes.flatMap(({ index, code }) =>
      valid(code) ? [{ index, ...decodeValid(bytes, index), condition: code }] : [],
    )
    if (!candidates.length) return
    // Preserve the first valid row in wire order. SQLite does not promise
    // a RETURNING order, so reconcile by identity rather than array position.
    const insert = this.sql
      .exec<{ sensor: number; sequence: number; id: number }>(
        `
      INSERT INTO samples(sensor,sequence,recorded,metric,value,low,high,battery,quality,condition,wire)
      SELECT json_extract(j.value,'$.sensor'),json_extract(j.value,'$.sequence'),
             json_extract(j.value,'$.recorded'),json_extract(j.value,'$.metric'),
             json_extract(j.value,'$.value'),json_extract(j.value,'$.low'),json_extract(j.value,'$.high'),
             json_extract(j.value,'$.battery'),json_extract(j.value,'$.quality'),json_extract(j.value,'$.condition'),
             substr(?,1+32*json_extract(j.value,'$.index'),32)
        FROM json_each(?) j WHERE 1 ORDER BY j.key
        ON CONFLICT(sensor,sequence) DO NOTHING RETURNING sensor,sequence,id`,
        bytes.buffer,
        JSON.stringify(candidates),
      )
      .toArray()
    const key = (r: { sensor: number; sequence: number }) => `${String(r.sensor)}/${r.sequence}`
    const ids = new Map(insert.map((row) => [key(row), row.id]))
    const repeats: number[][] = []
    for (const row of candidates) {
      const event = ids.get(key(row))
      const result = outcomes[row.index]
      if (!result) throw Error('missing_result')
      if (event === undefined) {
        repeats.push([row.index, row.sensor, row.sequence])
        continue
      }
      result.outcome = 'accepted'
      result.event = event
      totals.accepted++
      if (row.condition !== 'within') totals.excursions++
      ids.delete(key(row))
    }
    if (repeats.length) {
      const existing = this.sql
        .exec<{ idx: number; id: number; same: number }>(
          `
        SELECT json_extract(j.value,'$[0]') idx,s.id,
               s.wire=substr(?,1+32*json_extract(j.value,'$[0]'),32) same
          FROM json_each(?) j JOIN samples s
            ON s.sensor=json_extract(j.value,'$[1]') AND s.sequence=json_extract(j.value,'$[2]')`,
          bytes.buffer,
          JSON.stringify(repeats),
        )
        .toArray()
      if (existing.length !== repeats.length) throw Error('missing_original')
      for (const saved of existing) {
        const result = outcomes[saved.idx]
        if (!result) throw Error('missing_result')
        result.outcome = saved.same ? 'duplicate' : 'conflict'
        result.event = saved.id
        if (saved.same) totals.duplicates++
        else totals.conflicts++
      }
    }
  }

  ingest(raw: ArrayBuffer, engine: Engine, dryRun: boolean): Result {
    if (raw.byteLength < WIDTH || raw.byteLength > WIDTH * HTTP_RECORDS || raw.byteLength % WIDTH)
      throw Error('invalid_batch_size')
    return this.ctx.storage.transactionSync(() => {
      const at = Date.now()
      const rate = take(this.level(), at)
      this.sql.exec(
        'INSERT INTO bucket VALUES(1,?,?) ON CONFLICT(slot) DO UPDATE SET credit=excluded.credit,updated=excluded.updated',
        rate.state.credit,
        rate.state.updated,
      )
      if (!rate.allowed) return { error: 'rate_limited' as const, retry: rate.retry }
      const bytes = new Uint8Array(raw)
      const answers = validators[engine](bytes)
      const totals = zero()
      totals.received = answers.length
      const outcomes: RowResult[] = Array.from(answers, (n, index) => {
        const code = codeAt(n)
        if (!valid(code)) totals.rejected++
        return { index, code, event: null, outcome: valid(code) ? 'valid' : 'rejected' }
      })
      let receipt: number | null = null
      if (!dryRun) {
        this.storeBatch(bytes, outcomes, totals)
        if (totals.received !== totals.accepted + totals.rejected + totals.duplicates + totals.conflicts)
          throw Error('unaccounted_rows')
        const values = [
          totals.received,
          totals.accepted,
          totals.rejected,
          totals.duplicates,
          totals.conflicts,
          totals.excursions,
        ]
        this.sql.exec(
          `UPDATE counters SET received=received+?,accepted=accepted+?,rejected=rejected+?,
         duplicates=duplicates+?,conflicts=conflicts+?,excursions=excursions+? WHERE slot=1`,
          ...values,
        )
        receipt = this.sql
          .exec<{ id: number }>(
            `INSERT INTO receipts(engine,at,${counts},wire,outcomes)
        VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id`,
            engine,
            at,
            ...values,
            raw,
            JSON.stringify(outcomes),
          )
          .one().id
        if (receipt > retention) this.sql.exec('DELETE FROM receipts WHERE id<=?', receipt - retention)
      }
      return { engine, dryRun, at, receipt, ...totals, outcomes, remaining: rate.remaining }
    })
  }

  list(filter: Filter): Page {
    const clauses: string[] = [],
      params: (string | number)[] = []
    if (filter.metric) {
      clauses.push('metric=?')
      params.push(filter.metric)
    }
    if (filter.condition) {
      clauses.push('condition=?')
      params.push(filter.condition)
    }
    if (filter.before) {
      clauses.push('id<?')
      params.push(filter.before)
    }
    if (filter.sensor) {
      clauses.push('sensor=?')
      params.push(filter.sensor)
    }
    const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''
    const data = this.sql
      .exec<StoreRow>(
        `SELECT ${projection} FROM samples${where} ORDER BY id DESC LIMIT ?`,
        ...params,
        filter.limit + 1,
      )
      .toArray()
    const rows = data.slice(0, filter.limit)
    return { rows, next: data.length > filter.limit ? (rows.at(-1)?.id ?? null) : null }
  }
  event(id: number): StoreRow | null {
    return (
      this.sql.exec<StoreRow>(`SELECT ${projection} FROM samples WHERE id=?`, id).toArray().at(0) ?? null
    )
  }
  status(): Stats {
    const totals = this.sql.exec<Totals>(`SELECT ${counts} FROM counters WHERE slot=1`).one()
    const history = this.sql
      .exec<Receipt>(`SELECT id,engine,at,${counts} FROM receipts ORDER BY id DESC LIMIT 24`)
      .toArray()
    return {
      totals,
      rate: {
        remaining: Math.floor(refill(this.level(), Date.now()).credit / 1000),
        capacity: CAPACITY,
        perSecond: PER_SECOND,
      },
      history,
    }
  }
  original(id: number): ArrayBuffer | null {
    return (
      this.sql.exec<{ wire: ArrayBuffer }>('SELECT wire FROM receipts WHERE id=?', id).toArray()[0]
        ?.wire ?? null
    )
  }
  receipt(id: number): Omit<Batch, 'remaining'> | null {
    const item = this.sql
      .exec<Receipt & { outcomes: string }>(
        `SELECT id,engine,at,outcomes,${counts} FROM receipts WHERE id=?`,
        id,
      )
      .toArray()[0]
    if (!item) return null
    const { id: receipt, outcomes, ...data } = item
    return { ...data, dryRun: false, receipt, outcomes: JSON.parse(outcomes) }
  }
}
