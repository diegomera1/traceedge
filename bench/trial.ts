import { deepStrictEqual, equal, ok } from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { corpus } from '../shared/corpus.ts'
import { type Engine, WIDTH } from '../shared/protocol.ts'
import type { Batch } from '../shared/service.ts'
import { rust, typescript, type Validate } from '../shared/validate.ts'
import { type Http, type Kernel, order, type Pair, type Trial } from './stats.ts'

const quick = process.argv.includes('--quick')
const round = Number(process.argv[2])
const seed = Number(process.argv[3])
const output = process.argv[4]
if (
  !Number.isSafeInteger(seed) ||
  !Number.isSafeInteger(round) ||
  !output ||
  !/^\.local\/bench-\d+\/trial-\d\.json$/.test(output)
)
  throw Error('Run via npm run bench')
const schedule = quick
  ? { samples: 4, warmup: 1, cycles: 1, web: 4, warmHttp: 2 }
  : { samples: 24, warmup: 6, cycles: 16, web: 48, warmHttp: 8 }
const binary = readFileSync('worker/generated/traceedge.wasm')
const validators = { typescript, wasm: rust(new WebAssembly.Module(binary)) }
const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const timer = process.hrtime.bigint

function pass(run: Validate, frames: Uint8Array[], cycles: number) {
  let guard = 0
  const start = timer()
  for (let i = 0; i < cycles; i++) {
    for (const packet of frames) {
      const codes = run(packet)
      // Read a result byte from every batch so the computation is observable.
      guard = (guard + (codes[i % codes.length] ?? 0)) >>> 0
    }
  }
  const elapsed = Number(timer() - start)
  return { elapsed, guard }
}

function kernel(batchSize: number, mixed: boolean): Kernel {
  const rowsPerPass = 8192
  const frames = corpus(seed, rowsPerPass, batchSize, mixed)
  const all = Buffer.concat(frames)
  const expected = Buffer.concat(frames.map(typescript))
  equal(expected.length, rowsPerPass)
  ok(expected.equals(Buffer.concat(frames.map(validators.wasm))), 'different verdict bytes')
  const pairs: Pair[] = []
  for (let i = -schedule.warmup; i < schedule.samples; i++) {
    const [first, other] = order(i + round + schedule.warmup)
    const a = pass(validators[first], frames, schedule.cycles)
    const b = pass(validators[other], frames, schedule.cycles)
    equal(a.guard, b.guard)
    if (i >= 0) {
      const pair = { first, typescript: 0, wasm: 0 }
      pair[first] = a.elapsed
      pair[other] = b.elapsed
      pairs.push(pair)
    }
  }
  const invalidRows = expected.filter((n) => n > 0 && n < 12).length
  return {
    mixed,
    batchSize,
    inputSha: sha(all),
    outputSha: sha(expected),
    rowsPerPass,
    sampleRows: rowsPerPass * schedule.cycles,
    invalidRows,
    pairs,
  }
}
const base = 'http://127.0.0.1:6617'
async function worker(): Promise<Http> {
  if (await fetch(`${base}/api/health`).catch(() => null)) throw Error('Benchmark port is occupied')
  const proc = spawn(process.execPath, ['scripts/local.mjs', 'bench'], { stdio: 'ignore' })
  const exited = once(proc, 'exit')
  try {
    let ready = false
    for (let i = 0; i < 180; i++) {
      if (proc.exitCode !== null || proc.signalCode !== null)
        throw Error('Isolated Worker did not start')
      if ((await fetch(`${base}/api/health`).catch(() => null))?.ok) {
        ready = true
        break
      }
      await delay(100)
    }
    ok(ready)
    const vars = readFileSync('.dev.vars', 'utf8')
    const north = /^NORTH_KEY=(.+)$/m.exec(vars)?.[1]?.trim()
    const south = /^SOUTH_KEY=(.+)$/m.exec(vars)?.[1]?.trim()
    ok(north && south && north !== south)
    const keys = round % 2 ? { wasm: north, typescript: south } : { wasm: south, typescript: north }
    const batchSize = 64
    const count = schedule.web + schedule.warmHttp
    const frames = corpus(seed, count * batchSize, batchSize, true)
    const send = async (bytes: Uint8Array<ArrayBuffer>, engine: Engine) => {
      const headers = {
        Authorization: `Bearer ${keys[engine]}`,
        'Content-Type': 'application/octet-stream',
      }
      const url = `${base}/api/batches?engine=${engine}`
      const start = timer()
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: bytes,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
      const body = await response.arrayBuffer()
      const duration = Number(timer() - start)
      equal(response.status, 200)
      const result = JSON.parse(Buffer.from(body).toString()) as Batch
      equal(result.engine, engine)
      equal(result.received, bytes.byteLength / WIDTH)
      equal(result.conflicts + result.duplicates, 0)
      return { duration, result }
    }
    let accepted = 0,
      rejected = 0
    const pairs: Pair[] = []
    for (const [i, bytes] of frames.entries()) {
      const [first, other] = order(i + round)
      const a = await send(bytes, first),
        b = await send(bytes, other)
      deepStrictEqual(a.result.outcomes, b.result.outcomes)
      equal(a.result.accepted, b.result.accepted)
      equal(a.result.rejected, b.result.rejected)
      if (i < schedule.warmHttp) continue
      const pair = { first, typescript: 0, wasm: 0 }
      pair[first] = a.duration
      pair[other] = b.duration
      pairs.push(pair)
      accepted += a.result.accepted
      rejected += a.result.rejected
    }
    equal(accepted + rejected, schedule.web * batchSize)
    return {
      batchSize,
      accepted,
      rejected,
      wasmChannel: round % 2 ? 'north' : 'south',
      inputSha: sha(Buffer.concat(frames)),
      pairs,
    }
  } finally {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGTERM')
    await exited
  }
}
const sizes = [1, 16, 128, 512]
const sequence = [...sizes.slice(round % 4), ...sizes.slice(0, round % 4)]
const suite: Kernel[] = []
for (const mixed of round % 2 ? [true, false] : [false, true]) {
  for (const size of sequence) suite.push(kernel(size, mixed))
  const same = suite.filter((k) => k.mixed === mixed)
  equal(new Set(same.map((k) => k.inputSha)).size, 1)
  equal(new Set(same.map((k) => k.outputSha)).size, 1)
}
const run: Trial = { round, seed, kernel: suite, http: await worker() }
writeFileSync(output, `${JSON.stringify(run, null, 2)}\n`, { flag: 'wx' })
console.log(
  'Trial',
  round + 1,
  'verified',
  suite.length,
  'kernel cases and',
  run.http.pairs.length,
  'HTTP pairs',
)
