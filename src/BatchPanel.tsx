import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, Check, Download, FileCode2, FlaskConical, Repeat2, Send } from 'lucide-react'
import { useState } from 'react'
import { corpus, fixture } from '../shared/corpus.ts'
import {
  devices,
  type Engine,
  encode,
  engines,
  kinds,
  type Metric,
  names,
  WIDTH,
} from '../shared/protocol'
import type { Batch, Session } from '../shared/service'
import { engineTitle, measured, num, read, refresh, send, stamp } from './client'
import { Dialog, Problem, Summary } from './panels'

function Verdicts({ batch }: { batch: Batch }) {
  const [type, choose] = useState('')
  const types = [...new Set(batch.outcomes.map((r) => r.outcome))]
  const rows = batch.outcomes.filter((r) => !type || r.outcome === type)
  return (
    <>
      <div className="across verdict-title">
        <h3>Row outcomes</h3>
        <select value={type} onChange={(e) => choose(e.target.value)} aria-label="Filter outcomes">
          <option value="">All rows</option>
          {types.map((t) => (
            <option value={t} key={t}>
              {t.slice(0, 1).toUpperCase() + t.slice(1)}
            </option>
          ))}
        </select>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: The bounded table must support keyboard scrolling (WCAG 2.1.1). */}
      <section className="verdicts" aria-label="Results by row" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Row</th>
              <th scope="col">Outcome</th>
              <th scope="col">Rule</th>
              <th scope="col">Stored ID</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.index}>
                <td>{r.index + 1}</td>
                <td>
                  <span className={`pill ${r.outcome}`}>{r.outcome}</span>
                </td>
                <td>{names[r.code]}</td>
                <td>{r.event ? `#${r.event}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}

function EnginePicker({ value, onChange }: { value: Engine; onChange: (engine: Engine) => void }) {
  return (
    <label>
      Validator
      <select value={value} onChange={(e) => onChange(e.target.value as Engine)}>
        {engines.map((key) => (
          <option key={key} value={key}>
            {engineTitle[key]}
          </option>
        ))}
      </select>
    </label>
  )
}

export function ReceiptPanel({
  id,
  session,
  close,
  open,
}: {
  id: number
  session: Session
  close: () => void
  open: (id: number) => void
}) {
  const record = useQuery({
    queryKey: ['receipt', session.channel, id],
    queryFn: () => read<Batch>(`receipts/${id}`),
  })
  const [choice, pick] = useState<Engine | null>(null)
  const current = record.data
  const selected = choice ?? (current?.engine === 'wasm' ? 'typescript' : 'wasm')
  const endpoint = `/api/receipts/${id}/binary`
  const replay = useMutation({
    mutationFn: async () => {
      const response = await fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(10000) })
      if (!response.ok) throw Error('This receipt is no longer available.')
      return send(session, new Uint8Array(await response.arrayBuffer()), selected)
    },
    onSuccess: async (data) => {
      await refresh()
      if (data.receipt) open(data.receipt)
    },
  })
  return (
    <Dialog name={`Batch receipt #${id}`} close={close}>
      <Problem error={record.error || replay.error} />
      {!current && record.isPending && <p role="status">Loading receipt…</p>}
      {current && (
        <div className="stack">
          <div className="across">
            <p className="mono">
              {engineTitle[current.engine]} · {stamp(current.at)} UTC
            </p>
            <a className="link" href={endpoint} download={`traceedge-${id}.bin`}>
              <Download />
              {num(current.received * WIDTH)} bytes
            </a>
          </div>
          <Summary totals={current} />
          <Verdicts batch={current} />
          {session.role === 'operator' && (
            <div className="replay">
              <h3>
                <Repeat2 />
                Replay original bytes
              </h3>
              <p>
                Identical rows count as duplicates. An existing ID with changed data remains a conflict.
              </p>
              <div className="formrow">
                <EnginePicker value={selected} onChange={pick} />
                <button
                  className="primary"
                  type="button"
                  onClick={() => replay.mutate()}
                  disabled={replay.isPending}
                >
                  <Repeat2 />
                  Replay batch
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}

export function Composer({
  session,
  open,
  close,
}: {
  session: Session
  open: (id: number) => void
  close: () => void
}) {
  const [sample, mode] = useState(true)
  const [engine, pick] = useState<Engine>('wasm')
  const [seed, randomize] = useState(() =>
    String(1 + ((crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % 900000)),
  )
  const [count, size] = useState(32)
  const [mix, mixed] = useState(true)
  const [sensor, setSensor] = useState('801')
  const [seq, setSeq] = useState('1')
  const [metric, setMetric] = useState<Metric>('temperature')
  const [reading, setReading] = useState('9200')
  const device = devices[metric]
  const [preview, show] = useState<Batch | null>(null)
  const mutation = useMutation({
    mutationFn: (dry: boolean) => {
      const draft = sample
        ? corpus(Number(seed), count, count, mix)[0]
        : encode([
            fixture({ sensor: Number(sensor), sequence: Number(seq), metric, value: Number(reading) }),
          ])
      if (!draft) throw Error('Empty packet')
      return send(session, draft, engine, dry)
    },
    onSuccess: async (result) => {
      if (result.receipt) {
        await refresh()
        open(result.receipt)
      } else show(result)
    },
  })
  return (
    <Dialog name="Send telemetry" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          mutation.mutate(false)
        }}
        onChange={(e) => {
          if (e.target instanceof HTMLElement && !e.target.closest('.preview')) show(null)
        }}
      >
        <div className="switch">
          <button
            type="button"
            aria-pressed={sample}
            onClick={() => {
              mode(true)
              show(null)
            }}
          >
            Generated batch
          </button>
          <button
            type="button"
            aria-pressed={!sample}
            onClick={() => {
              mode(false)
              show(null)
            }}
          >
            Single reading
          </button>
        </div>
        {sample ? (
          <>
            <div className="formrow">
              <label>
                Dataset seed
                <input
                  type="number"
                  min="1"
                  step={1}
                  max="1000000"
                  value={seed}
                  required
                  onChange={(e) => randomize(e.target.value)}
                />
              </label>
              <label>
                Records
                <select value={count} onChange={(e) => size(Number(e.target.value))}>
                  {[8, 32, 64, 128].map((n) => (
                    <option key={n} value={n}>
                      {n} rows
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Data quality
              <select
                value={mix ? 'mixed' : 'valid'}
                onChange={(e) => mixed(e.target.value === 'mixed')}
              >
                <option value="mixed">Mixed · inject invalid fields</option>
                <option value="valid">All structurally valid</option>
              </select>
            </label>
            <p>
              A seed reproduces the same synthetic readings. Mixed data introduces a fault with a
              one-in-four chance per record.
            </p>
          </>
        ) : (
          <>
            <div className="formrow">
              <label>
                Sensor ID
                <input
                  required
                  type="number"
                  min={1}
                  max={999999}
                  value={sensor}
                  onChange={(e) => setSensor(e.target.value)}
                />
              </label>
              <label>
                Sequence
                <input
                  required
                  type="number"
                  min={1}
                  max={4294967295}
                  value={seq}
                  onChange={(e) => setSeq(e.target.value)}
                />
              </label>
            </div>
            <div className="formrow">
              <label>
                Metric
                <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
                  {kinds.map((k) => (
                    <option value={k} key={k}>
                      {devices[k].name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Reading (
                {metric === 'temperature' ? 'm°C' : metric === 'humidity' ? 'basis points' : 'rpm'})
                <input
                  required
                  type="number"
                  min={-2147483648}
                  max={2147483647}
                  value={reading}
                  onChange={(e) => setReading(e.target.value)}
                />
              </label>
            </div>
            <p className="reading-hint">
              {measured(metric, Number(reading))} · Operating interval {measured(metric, device.low)} to{' '}
              {measured(metric, device.high)}
            </p>
            <p>
              An ID and sequence identify one observation in this plant. Change the value and keep the
              sequence to test a conflict.
            </p>
          </>
        )}
        <EnginePicker value={engine} onChange={pick} />
        <div className="protocol-info">
          <FileCode2 /> TE/1 · {(sample ? count : 1) * WIDTH} bytes · Fixed synthetic timestamps
        </div>
        <Problem error={mutation.error} />
        <div className="formrow">
          <button
            className="secondary"
            type="button"
            onClick={(e) => {
              if (e.currentTarget.form?.reportValidity()) mutation.mutate(true)
            }}
            disabled={mutation.isPending}
          >
            <FlaskConical />
            Dry run
          </button>
          <button className="primary" type="submit" disabled={mutation.isPending}>
            <Send />
            Submit batch
            <ArrowRight />
          </button>
        </div>
        {preview && (
          <section className="preview stack" aria-live="polite">
            <h3>
              <Check />
              Validated · Nothing stored
            </h3>
            <Summary totals={preview} preview />
            <Verdicts key={String(preview.at)} batch={preview} />
          </section>
        )}
      </form>
    </Dialog>
  )
}
