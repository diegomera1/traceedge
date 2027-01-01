import { readFileSync } from 'node:fs'
import { type APIRequestContext, expect, test } from '@playwright/test'
import { corpus, damage, fixture } from '../shared/corpus.ts'
import { type Engine, encode, HTTP_RECORDS, WIDTH } from '../shared/protocol.ts'
import { type Batch, CAPACITY, type Page, type Session, type Stats } from '../shared/service.ts'

const vars = readFileSync('.dev.vars', 'utf8')
const north = /^NORTH_KEY=(.+)$/m.exec(vars)?.[1]?.trim()
const south = /^SOUTH_KEY=(.+)$/m.exec(vars)?.[1]?.trim()
if (!north || !south) throw Error('Missing local test setup')
const origin = 'http://127.0.0.1:6417'
const binary = { 'Content-Type': 'application/octet-stream' }
const auth = (key = north) => ({ Authorization: `Bearer ${key}` })
const send = (
  c: APIRequestContext,
  bytes: Uint8Array,
  engine: Engine = 'wasm',
  key = north,
  dry = false,
) =>
  c.post(`${dry ? '/api/validate' : '/api/batches'}?engine=${engine}`, {
    headers: { ...auth(key), ...binary },
    data: Buffer.from(bytes),
  })
async function json<T>(c: APIRequestContext, path: string, key = north): Promise<T> {
  const result = await c.get(`/api/${path}`, { headers: auth(key) })
  expect(result.status()).toBe(200)
  return result.json()
}
const stats = (c: APIRequestContext, key = north) => json<Stats>(c, 'summary', key)

test('rejects malformed framing, invalid content types and unauthorized selectors', async ({
  request: c,
}) => {
  const wire = encode([fixture()])
  expect((await c.get('/api/events')).status()).toBe(401)
  expect((await c.get('/api/events', { headers: auth('not-a-key') })).status()).toBe(401)
  expect((await c.post('/api/batches', { headers: auth(), data: { fake: true } })).status()).toBe(415)
  expect((await send(c, wire.slice(0, 31))).status()).toBe(400)
  expect((await send(c, new Uint8Array(WIDTH * (HTTP_RECORDS + 1)))).status()).toBe(413)
  expect(
    (
      await c.post('/api/batches?engine=unknown', {
        headers: { ...auth(), ...binary },
        data: Buffer.from(wire),
      })
    ).status(),
  ).toBe(422)
  expect((await c.get('/api/events?channel=south', { headers: auth() })).status()).toBe(422)
  expect(
    (
      await c.post('/api/batches', {
        headers: { ...auth(), ...binary, Origin: origin },
        data: Buffer.from(wire),
      })
    ).status(),
  ).toBe(403)
})

test('browser identity, CSRF and read-only role are enforced', async ({ request: c }) => {
  const s = (await (await c.get('/api/session')).json()) as Session
  const row = Buffer.from(encode([fixture()]))
  expect((await c.post('/api/batches', { headers: binary, data: row })).status()).toBe(403)
  const res = await c.post('/api/session', {
    headers: { Origin: origin, 'X-CSRF-Token': s.csrf },
    data: { channel: 'south', role: 'auditor' },
  })
  expect(res.status()).toBe(200)
  const next = (await res.json()) as Session
  expect(next.role).toBe('auditor')
  const headers = { 'X-CSRF-Token': next.csrf, Origin: origin, ...binary }
  expect((await c.post('/api/batches', { headers, data: row })).status()).toBe(403)
  expect((await c.post('/api/validate', { headers, data: row })).status()).toBe(403)
  expect((await c.get('/api/summary')).status()).toBe(200)
})

test('a raced cross-engine delivery stores one row and rejects changed contents', async ({
  request: c,
}) => {
  const row = fixture({ sensor: 980101, sequence: 120, value: 9100 })
  const data = encode([row])
  const before = await stats(c)
  const results = await Promise.all(
    (['wasm', 'typescript'] as const).map((engine) => send(c, data, engine)),
  )
  const rows: Batch[] = await Promise.all(results.map((r) => r.json()))
  expect(rows.map((r) => r.outcomes[0]?.outcome).sort()).toEqual(['accepted', 'duplicate'])
  expect(rows[0]?.outcomes[0]?.event).toBe(rows[1]?.outcomes[0]?.event)
  const changed = await send(c, encode([{ ...row, value: 4900 }]))
  const receipt: Batch = await changed.json()
  expect(receipt.conflicts).toBe(1)
  expect(receipt.accepted).toBe(0)
  const page = await json<Page>(c, 'events?sensor=980101')
  expect(page.rows).toHaveLength(1)
  expect(page.rows[0]).toMatchObject({ ...row, condition: 'above' })
  const after = await stats(c)
  expect(after.totals.accepted - before.totals.accepted).toBe(1)
  expect(after.totals.excursions - before.totals.excursions).toBe(1)
  expect(after.totals.duplicates - before.totals.duplicates).toBe(1)
  expect(after.totals.conflicts - before.totals.conflicts).toBe(1)
})
test('a different stream can accept the same sensor sequence without reading the prior channel', async ({
  request: c,
}) => {
  const row = fixture({ sensor: 908143, sequence: 500 })
  expect((await (await send(c, encode([row]))).json()).accepted).toBe(1)
  const prior = await json<Page>(c, 'events?sensor=908143', south)
  expect(prior.rows).toHaveLength(0)
  const alt = { ...row, value: 3700 }
  expect((await (await send(c, encode([alt]), 'typescript', south)).json()).accepted).toBe(1)
  expect((await json<Page>(c, 'events?sensor=908143', south)).rows[0]?.value).toBe(3700)
  expect((await json<Page>(c, 'events?sensor=908143', north)).rows[0]?.value).toBe(row.value)
})
test('a dry run returns identical results without changing totals, and a receipt contains the original bytes', async ({
  request: c,
}) => {
  const data = corpus(121, 128, 128, true)[0]
  if (!data) throw Error('sample missing')
  const previous = await stats(c)
  const preview: Batch = await (await send(c, data, 'wasm', north, true)).json()
  const other: Batch = await (await send(c, data, 'typescript', north, true)).json()
  expect(preview.outcomes).toEqual(other.outcomes)
  expect(preview.receipt).toBeNull()
  expect((await stats(c)).totals).toEqual(previous.totals)
  const committed: Batch = await (await send(c, data)).json()
  const receipt = await json<Batch>(c, `receipts/${committed.receipt}`)
  expect(receipt.outcomes).toEqual(committed.outcomes)
  const download = await c.get(`/api/receipts/${committed.receipt}/binary`, { headers: auth() })
  expect(Buffer.from(data).equals(await download.body())).toBe(true)
  expect(committed.accepted + committed.rejected + committed.conflicts + committed.duplicates).toBe(128)
  const page1 = await json<Page>(c, 'events?limit=5')
  const page2 = await json<Page>(c, `events?before=${page1.next}&limit=5`)
  expect(new Set([...page1.rows, ...page2.rows].map((r) => r.id)).size).toBe(10)
})
test('per-row failure and duplicate reporting works inside a single atomic receipt', async ({
  request: c,
}) => {
  const values = fixture({ sensor: 999980 })
  const data = encode([values, values, { ...values, quality: 20 }, fixture()])
  damage(data, 3, 11)
  const result: Batch = await (await send(c, data, 'typescript')).json()
  expect(result.outcomes.map((r) => r.outcome)).toEqual([
    'accepted',
    'duplicate',
    'conflict',
    'rejected',
  ])
  expect(result.outcomes[3]?.code).toBe('reserved')
})

test('bounded burst rejects excess work, isolates other streams and recovers after refill', async ({
  request: c,
}) => {
  const data = encode([fixture({ sensor: 883810 })])
  const responses = await Promise.all(
    Array.from({ length: CAPACITY + 22 }, () => send(c, data, 'wasm', south, true)),
  )
  const throttled = responses.find((r) => r.status() === 429)
  expect(throttled?.headers()['retry-after']).toBe('1')
  expect(responses.every((r) => r.status() === 200 || r.status() === 429)).toBe(true)
  expect((await send(c, data, 'typescript', north, true)).status()).toBe(200)
  await expect
    .poll(async () => (await send(c, data, 'wasm', south, true)).status(), {
      intervals: [250, 500],
      timeout: 3000,
    })
    .toBe(200)
})

test('batch storage agrees with a serial reference over mixed first writes, replays and conflicts', async ({
  request: c,
}) => {
  const rowsByKey = new Map<string, Buffer>()
  const counts = { accepted: 0, rejected: 0, duplicate: 0, conflict: 0 }
  const previous = await stats(c)
  for (let trial = 0; trial < 9; trial++) {
    const rows = Array.from({ length: 128 }, (_, i) =>
      fixture({
        sensor: 830001 + (i % 7),
        sequence: 1 + ((i * 7 + trial * 3) % 13),
        recorded: 1794996000 + (i % 7),
        value: trial % 3 === 2 || i % 23 === 0 ? 3100 : 3400,
        quality: i % 17 === 0 ? 128 : 99,
      }),
    )
    const packet = encode(rows)
    const expected = rows.map((r, i) => {
      if (r.quality > 100) return 'rejected'
      const key = `${r.sensor}/${r.sequence}`
      const raw = Buffer.from(packet.slice(i * WIDTH, (i + 1) * WIDTH))
      const existing = rowsByKey.get(key)
      if (existing) return existing.equals(raw) ? 'duplicate' : 'conflict'
      rowsByKey.set(key, raw)
      return 'accepted'
    })
    const response = await send(c, packet, trial % 2 ? 'wasm' : 'typescript')
    expect(response.status()).toBe(200)
    const receipt: Batch = await response.json()
    expect(receipt.outcomes.map((r) => r.outcome)).toEqual(expected)
    for (const name of expected) counts[name]++
  }
  const after = await stats(c)
  expect(after.totals.accepted - previous.totals.accepted).toBe(counts.accepted)
  expect(after.totals.rejected - previous.totals.rejected).toBe(counts.rejected)
  expect(after.totals.duplicates - previous.totals.duplicates).toBe(counts.duplicate)
  expect(after.totals.conflicts - previous.totals.conflicts).toBe(counts.conflict)
  expect(Object.values(counts).every((n) => n > 0)).toBe(true)
})
