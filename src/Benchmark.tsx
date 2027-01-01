import { ArrowDownToLine, FlaskConical } from 'lucide-react'
import { useState } from 'react'
import report from '../results/batch-writes/summary.json'
import reportLink from '../results/batch-writes/summary.json?url'
import baseline from '../results/row-writes/summary.json'
import previousLink from '../results/row-writes/summary.json?url'

type Latency = 'p50' | 'p95'
const title = { typescript: 'TypeScript', wasm: 'Rust / WASM' }
type Sample = { typescript: { p50: number; p95: number }; wasm: { p50: number; p95: number } }
type Row = { label: string; sample: Sample; divisor: number }
function Comparison({ rows, metric, unit }: { rows: Row[]; metric: Latency; unit: string }) {
  const max = Math.max(
    ...rows.flatMap((r) => [r.sample.typescript[metric] / r.divisor, r.sample.wasm[metric] / r.divisor]),
  )
  return (
    <div className="chartbox">
      <div className="legend">
        <span>
          <i />
          TypeScript
        </span>
        <span>
          <i />
          Rust / WASM
        </span>
      </div>
      {rows.map((r) => (
        <div className="benchmark-row" key={r.label}>
          <b>{r.label}</b>
          <div>
            {(['typescript', 'wasm'] as const).map((engine) => {
              const value = r.sample[engine][metric] / r.divisor
              return (
                <div key={engine} className={`bar ${engine}`}>
                  <span className="sr-only">{title[engine]}</span>
                  <div className="track">
                    <i style={{ width: `${(value / max) * 100}%` }} />
                  </div>
                  <span className="mono">
                    {value.toFixed(unit === 'ms' ? 3 : 2)} <small>{unit}</small>
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

export function Benchmark() {
  const [metric, setMetric] = useState<Latency>('p50')
  const [mixed, choose] = useState(true)
  const [implementation, revision] = useState<'batch' | 'row'>('batch')
  const input = implementation === 'batch' ? report : baseline
  const stats = input.kernel.filter((s) => s.mixed === mixed)
  const meta = input.metadata
  const http = input.http
  return (
    <>
      <div className="across page-title">
        <div>
          <div className="eyebrow">
            <FlaskConical />
            Recorded local results
          </div>
          <h1>Benchmark lab</h1>
        </div>
        <div className="switch">
          <button type="button" aria-pressed={metric === 'p50'} onClick={() => setMetric('p50')}>
            Median
          </button>
          <button type="button" aria-pressed={metric === 'p95'} onClick={() => setMetric('p95')}>
            95th percentile
          </button>
        </div>
      </div>
      <div className="lab-context">
        <span>
          {meta.cpu} · {meta.arch}
        </span>
        <span>Node {meta.node}</span>
        <span>Wrangler {meta.wrangler}</span>
        <span>{meta.rustc.split(' (')[0]}</span>
      </div>
      <div className="lab-grid">
        <section className="paper chart">
          <div className="across">
            <h2>Validation cost</h2>
            <select
              value={mixed ? 'mixed' : 'clean'}
              onChange={(e) => choose(e.target.value === 'mixed')}
              aria-label="Benchmark data"
            >
              <option value="mixed">Mixed records</option>
              <option value="clean">Valid records</option>
            </select>
          </div>
          <p>Nanoseconds per row in Node · Lower is faster</p>
          <Comparison
            metric={metric}
            rows={stats.map((k) => ({
              label: `${k.batchSize} ${k.batchSize === 1 ? 'row' : 'rows'}`,
              sample: k,
              divisor: k.rowsPerSample,
            }))}
            unit="ns"
          />
          <div className="across chart-foot">
            <span>{stats[0]?.pairs} pairs per size · 131,072 rows per sample</span>
            <select
              aria-label="Timing series"
              value={implementation}
              onChange={(e) => revision(e.target.value === 'row' ? 'row' : 'batch')}
            >
              <option value="batch">Second run</option>
              <option value="row">Initial run</option>
            </select>
          </div>
        </section>
        <section className="paper chart">
          <h2>End-to-end ingestion</h2>
          <p>Milliseconds per HTTP request · 64 mixed rows</p>
          <Comparison
            metric={metric}
            rows={[
              { label: 'Row writes', sample: baseline.http, divisor: 1e6 },
              { label: 'Batch writes', sample: report.http, divisor: 1e6 },
            ]}
            unit="ms"
          />
          <div className="insight">
            <h3>Where did the time go?</h3>
            <p>
              WASM validated rows faster in memory. With grouped writes, it finished first in{' '}
              {report.http.wasmFaster} of {report.http.pairs} paired requests. The larger change followed
              batching the database writes.
            </p>
          </div>
          <p className="caption">
            The two storage versions ran in sequence on this machine. The comparison includes host noise
            and excludes WAN latency.
          </p>
        </section>
      </div>
      <section className="paper method">
        <div className="across">
          <h2>How to read these results</h2>
          <a
            download={`traceedge-${implementation}.json`}
            className="link"
            href={implementation === 'batch' ? reportLink : previousLink}
          >
            <ArrowDownToLine />
            Download selected run
          </a>
        </div>
        <div className="method-grid">
          <div>
            <h3>Same inputs</h3>
            <p>
              {input.trials} isolated trials. Both engines received the same byte arrays and returned the
              same verdicts. Their order alternated within each trial.
            </p>
          </div>
          <div>
            <h3>Complete requests</h3>
            <p>
              {http.pairs} measured pairs after warm-up. The local Worker accepted{' '}
              {http.accepted.toLocaleString('en-US')} rows and rejected{' '}
              {http.rejected.toLocaleString('en-US')} per engine, including durable storage in this
              timing.
            </p>
          </div>
          <div>
            <h3>Limits</h3>
            <p>
              The 512-row measurement is an in-memory case. The HTTP endpoint allows up to 128 rows.
              Percentiles use nearest rank. These numbers describe a local experiment.
            </p>
          </div>
        </div>
      </section>
    </>
  )
}
