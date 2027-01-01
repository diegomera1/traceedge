import type { Engine } from '../shared/protocol.ts'
export type Pair = { typescript: number; wasm: number; first: Engine }
export type Kernel = {
  batchSize: number
  mixed: boolean
  inputSha: string
  outputSha: string
  rowsPerPass: number
  invalidRows: number
  sampleRows: number
  pairs: Pair[]
}
export type Http = {
  batchSize: number
  accepted: number
  rejected: number
  inputSha: string
  wasmChannel: string
  pairs: Pair[]
}
export type Trial = { seed: number; round: number; kernel: Kernel[]; http: Http }
export const order = (n: number): [Engine, Engine] =>
  n % 4 === 0 || n % 4 === 3 ? ['typescript', 'wasm'] : ['wasm', 'typescript']
export function pct(values: number[], q: number) {
  if (!values.length || q <= 0 || q > 1 || values.some((n) => !Number.isFinite(n) || n < 0))
    throw Error('invalid_sample')
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * q) - 1] as number
}
export function summary(pairs: Pair[]) {
  const ts = pairs.map((p) => p.typescript)
  const wasm = pairs.map((p) => p.wasm)
  if ([...ts, ...wasm].some((n) => n <= 0)) throw Error('missing_duration')
  const describe = (a: number[]) => ({ p50: pct(a, 0.5), p95: pct(a, 0.95) })
  return {
    typescript: describe(ts),
    wasm: describe(wasm),
    pairs: pairs.length,
    tsFirst: pairs.filter((p) => p.first === 'typescript').length,
    wasmFaster: pairs.filter((p) => p.typescript > p.wasm).length,
    pairedRatio: pct(
      pairs.map((p) => p.typescript / p.wasm),
      0.5,
    ),
  }
}

export function summarize(runs: Trial[]) {
  const ref = runs[0]
  if (
    !ref ||
    runs.some((r) => r.kernel.length !== ref.kernel.length || r.http.batchSize !== ref.http.batchSize)
  )
    throw Error('incompatible_trials')
  return {
    trials: runs.length,
    kernel: ref.kernel.map((k) => {
      const rows = runs.map((r) =>
        r.kernel.find((x) => x.batchSize === k.batchSize && x.mixed === k.mixed),
      )
      const samples = rows.flatMap((row) => {
        if (!row || row.sampleRows !== k.sampleRows || row.rowsPerPass !== k.rowsPerPass)
          throw Error('different_corpora')
        return row.pairs
      })
      return { mixed: k.mixed, batchSize: k.batchSize, rowsPerSample: k.sampleRows, ...summary(samples) }
    }),
    http: {
      batchSize: ref.http.batchSize,
      accepted: runs.reduce((n, r) => n + r.http.accepted, 0),
      rejected: runs.reduce((n, r) => n + r.http.rejected, 0),
      ...summary(runs.flatMap((r) => r.http.pairs)),
    },
  }
}
