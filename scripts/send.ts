import { readFileSync } from 'node:fs'
import { corpus } from '../shared/corpus.ts'
import type { Batch } from '../shared/service.ts'

const key = /^NORTH_KEY=(.+)$/m.exec(readFileSync('.dev.vars', 'utf8'))?.[1]?.trim()
if (!key) throw Error('Run npm run setup first')
const seed = Number(process.argv[2] ?? 42)
if (!Number.isSafeInteger(seed) || seed <= 0 || seed > 1_000_000)
  throw Error('Use an integer seed between 1 and 1000000')
const engine = process.argv[3] ?? 'wasm'
if (!['wasm', 'typescript'].includes(engine)) throw Error('Unsupported validator')
const data = corpus(seed, 48, 48, true)[0]
if (!data) throw Error('Could not generate batch')
const res = await fetch(`http://127.0.0.1:6217/api/batches?engine=${engine}`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/octet-stream' },
  body: data,
  redirect: 'error',
  signal: AbortSignal.timeout(8000),
})
if (!res.ok) throw Error(`Ingest HTTP ${res.status}`)
const { receipt, received, accepted, rejected, duplicates, conflicts, excursions } =
  (await res.json()) as Batch
console.log({ engine, seed, receipt, received, accepted, rejected, duplicates, conflicts, excursions })
