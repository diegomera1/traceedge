import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Droplets, Gauge, Inbox, Search, Thermometer } from 'lucide-react'
import { useState } from 'react'
import { devices, kinds, type Metric, names } from '../shared/protocol'
import type { Channel, Page, Stats, StoreRow } from '../shared/service'
import { date, engineTitle, measured, read, stamp } from './client'
import { ConditionTag, Dialog, Pager, Problem } from './panels'

const symbols = { temperature: Thermometer, humidity: Droplets, speed: Gauge }
function Sensor({ metric, sensor }: { metric: Metric; sensor: number }) {
  const Icon = symbols[metric]
  return (
    <span className="sensor">
      <i className={metric}>
        <Icon />
      </i>
      <span>
        <b>SN-{String(sensor).padStart(6, '0')}</b>
        <small>{devices[metric].name}</small>
      </span>
    </span>
  )
}
function Band({ row }: { row: StoreRow }) {
  const offset = (row.value - row.low) / (row.high - row.low)
  const pos = Math.min(100, Math.max(0, 20 + 60 * offset))
  return (
    <span className={`band ${row.condition}`} aria-hidden="true">
      <i style={{ left: `${pos}%` }} />
    </span>
  )
}
export function Inspect({ row, close }: { row: StoreRow; close: () => void }) {
  return (
    <Dialog name={`Stored reading #${row.id}`} close={close} small>
      <div className="stack">
        <div className="across">
          <Sensor {...row} />
          <ConditionTag status={row.condition} />
        </div>
        <div className="meter">
          <b>{measured(row.metric, row.value)}</b>
          <Band row={row} />
          <p>
            {measured(row.metric, row.low)} to {measured(row.metric, row.high)} operating range
          </p>
        </div>
        <dl className="record">
          {[
            ['Sensor sequence', row.sequence],
            ['Recorded UTC', `${date(row.recorded * 1000)} · ${stamp(row.recorded * 1000)}`],
            ['Wire value', row.value],
            ['Battery', `${row.battery} mV`],
            ['Synthetic quality', `${row.quality} / 100`],
          ].map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p>
          Only structurally valid measurements are stored. Identical deliveries leave this reading
          unchanged.
        </p>
      </div>
    </Dialog>
  )
}

export function Readings({ channel, inspect }: { channel: Channel; inspect: (row: StoreRow) => void }) {
  const [metric, setMetric] = useState('')
  const [condition, setStatus] = useState('')
  const [sensor, choose] = useState('')
  const [cursors, page] = useState<number[]>([])
  const query = new URLSearchParams({ limit: '12' })
  if (metric) query.set('metric', metric)
  if (condition) query.set('condition', condition)
  if (Number(sensor)) query.set('sensor', String(Number(sensor)))
  const before = cursors.at(-1)
  if (before) query.set('before', String(before))
  const key = query.toString()
  const result = useQuery({
    queryKey: ['events', channel, key],
    queryFn: ({ signal }) => read<Page>(`events?${key}`, { signal }),
    refetchInterval: 10000,
  })
  const rows = result.data?.rows
  return (
    <section className="paper readings">
      <div className="across filterline">
        <h2>Stored readings</h2>
        <div className="tools">
          <label className="find">
            <Search />
            <input
              type="search"
              maxLength={6}
              inputMode="numeric"
              aria-label="Search by sensor ID"
              placeholder="Sensor ID"
              value={sensor}
              onChange={(e) => {
                choose(e.target.value.replace(/\D/g, ''))
                page([])
              }}
            />
          </label>
          <select
            aria-label="Filter by metric"
            value={metric}
            onChange={(e) => {
              setMetric(e.target.value)
              page([])
            }}
          >
            <option value="">All metrics</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {devices[k].name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by condition"
            value={condition}
            onChange={(e) => {
              setStatus(e.target.value)
              page([])
            }}
          >
            <option value="">All conditions</option>
            {(['within', 'above', 'below'] as const).map((k) => (
              <option key={k} value={k}>
                {names[k]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <Problem error={result.error} />
      {result.isPending ? (
        <p className="waiting" role="status">
          Reading channel…
        </p>
      ) : rows?.length ? (
        <>
          <div className="headings grid-row">
            <span>Sensor</span>
            <span>Reading</span>
            <span>Operating range</span>
            <span>Condition</span>
            <span>Recorded · UTC</span>
            <span />
          </div>
          {rows.map((r) => (
            <button type="button" key={r.id} className="grid-row" onClick={() => inspect(r)}>
              <Sensor {...r} />
              <span className="reading">{measured(r.metric, r.value)}</span>
              <span className="limits">
                <Band row={r} />
                <small>
                  {measured(r.metric, r.low)} – {measured(r.metric, r.high)}
                </small>
              </span>
              <ConditionTag status={r.condition} />
              <span className="when">
                {stamp(r.recorded * 1000)}
                <small>{date(r.recorded * 1000)}</small>
              </span>
              <ArrowRight />
            </button>
          ))}
        </>
      ) : (
        !result.error && (
          <div className="empty">
            <Inbox />
            <h3>No matching readings</h3>
            <p>Choose a different filter or submit synthetic telemetry.</p>
          </div>
        )
      )}
      <Pager cursors={cursors} next={result.data?.next ?? null} change={page} />
    </section>
  )
}

export function Receipts({ stats, open }: { stats: Stats; open: (id: number) => void }) {
  return (
    <section className="paper receipts">
      <div className="across filterline">
        <div>
          <h2>Batch history</h2>
          <p>Last 24 receipts · Original bytes retained for 64 batches</p>
        </div>
      </div>
      {stats.history.length ? (
        <>
          <div className="headings receipt-row">
            <span>Receipt</span>
            <span>Validator</span>
            <span>Accepted</span>
            <span>Duplicates</span>
            <span>Conflicts</span>
            <span>Rejected</span>
            <span />
          </div>
          {stats.history.map((row) => (
            <button className="receipt-row" type="button" key={row.id} onClick={() => open(row.id)}>
              <span className="when">
                <b>#{row.id}</b>
                <small>{stamp(row.at)} UTC</small>
              </span>
              <span>{engineTitle[row.engine]}</span>
              <span>
                <i /> {row.accepted}
                <small>Accepted</small>
              </span>
              <span>
                <i />
                {row.duplicates}
                <small>Duplicates</small>
              </span>
              <span>
                <i />
                {row.conflicts}
                <small>Conflicts</small>
              </span>
              <span>
                <i />
                {row.rejected}
                <small>Rejected</small>
              </span>
              <ArrowRight />
            </button>
          ))}
        </>
      ) : (
        <div className="empty">
          <Inbox />
          <h3>No receipts yet</h3>
          <p>Submit an event batch to store a receipt.</p>
        </div>
      )}
    </section>
  )
}
