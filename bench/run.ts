import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { arch, cpus, platform, release } from 'node:os'
import { join } from 'node:path'
import { summarize, type Trial } from './stats.ts'

const quick = process.argv.includes('--quick')
const seeds = quick ? [72817] : [72817, 161803, 104729, 314159, 271828, 811357]
const folder = `.local/bench-${Date.now()}`
mkdirSync(folder, { recursive: true })
const results: Trial[] = []
const flags = quick ? ['--quick'] : []
const timestamp = new Date().toISOString()
for (const [i, seed] of seeds.entries()) {
  const file = join(folder, `trial-${i}.json`)
  execFileSync(process.execPath, ['bench/trial.ts', String(i), String(seed), file, ...flags], {
    stdio: 'inherit',
    timeout: 180000,
  })
  results.push(JSON.parse(readFileSync(file, 'utf8')))
}
const binary = readFileSync('worker/generated/traceedge.wasm')
const metadata = {
  timestamp,
  quick,
  seeds,
  os: platform(),
  release: release(),
  arch: arch(),
  cpu: cpus()[0]?.model,
  logicalCpus: cpus().length,
  node: process.version,
  v8: process.versions.v8,
  wrangler: JSON.parse(readFileSync('node_modules/wrangler/package.json', 'utf8')).version as string,
  rustc: execFileSync('rustc', ['--version'], { encoding: 'utf8' }).trim(),
  bytes: binary.length,
  moduleSha256: createHash('sha256').update(binary).digest('hex'),
  kernelWarmups: quick ? 1 : 6,
  httpWarmups: quick ? 2 : 8,
  timeUnit: 'ns',
  pairedRatio: 'TypeScript duration / WebAssembly duration',
  percentiles: 'nearest rank',
}
const summary = summarize(results)
writeFileSync(join(folder, 'summary.json'), `${JSON.stringify({ metadata, ...summary }, null, 2)}\n`, {
  flag: 'wx',
})
for (const k of summary.kernel) {
  console.log(
    'Batch',
    k.batchSize,
    k.mixed ? 'mixed' : 'valid',
    'p50 nanoseconds/row · TS',
    (k.typescript.p50 / k.rowsPerSample).toFixed(2),
    'Wasm',
    (k.wasm.p50 / k.rowsPerSample).toFixed(2),
  )
}
console.log('Ingest p50 ms · TS', summary.http.typescript.p50 / 1e6, 'Wasm', summary.http.wasm.p50 / 1e6)
console.log('Saved', folder)
