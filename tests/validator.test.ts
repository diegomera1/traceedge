import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { corpus, damage, fixture, randomSource } from '../shared/corpus.ts'
import { codeAt, decodeValid, devices, encode, kinds, MAX_RECORDS, WIDTH } from '../shared/protocol.ts'
import { rust, typescript } from '../shared/validate.ts'

const module = new WebAssembly.Module(readFileSync('worker/generated/traceedge.wasm'))
const wasm = rust(module)
const engines = [typescript, wasm]
it('reads a nonzero byte offset and round-trips a signed observation', () => {
  const signed = fixture({
    value: -77000,
    sequence: 4294967295,
    recorded: 4102444799,
    low: -80000,
    high: -64000,
  })
  const data = encode([signed])
  const raw = new Uint8Array(45)
  raw.set(data, 7)
  const view = raw.subarray(7, 39)
  expect(decodeValid(view, 0)).toStrictEqual(signed)
  for (const run of engines) expect([...run(view)]).toEqual([0])
})
it('implements every structural code with deterministic priority', () => {
  const data = encode(Array.from({ length: 12 }, () => fixture()))
  for (let i = 1; i < 12; i++) damage(data, i, i)
  for (const run of engines) expect([...run(data)]).toEqual(Array.from({ length: 12 }, (_, i) => i))
  damage(data, 11, 5)
  for (const run of engines) expect(run(data)[11]).toEqual(5)
})
it('distinguishes excursions from impossible physical data in each unit', () => {
  for (const metric of kinds) {
    const { min, max, low, high } = devices[metric]
    const rows = [min - 1, min, low, high, max, max + 1].map((value) => fixture({ metric, value }))
    for (const run of engines) {
      expect([...run(encode(rows))].map(codeAt)).toEqual([
        'reading',
        'below',
        'within',
        'within',
        'above',
        'reading',
      ])
    }
  }
})
it('guards all integer boundaries and rejects silent truncation', () => {
  const data = encode(
    [
      { battery: 1800 },
      { battery: 5200 },
      { battery: 5201 },
      { quality: 100 },
      { quality: 101 },
      { sensor: 999999 },
      { sensor: 1000000 },
      { sequence: 0 },
      { recorded: 1577836799 },
      { recorded: 1577836800 },
      { recorded: 4102444800 },
      { high: 150001 },
      { low: -80001 },
      { high: 2000 },
    ].map((values) => fixture(values)),
  )
  for (const run of engines) expect([...run(data)]).toEqual([0, 0, 9, 0, 10, 0, 4, 5, 6, 0, 6, 8, 8, 8])
  for (const item of [
    { value: 1.1 },
    { value: 2147483648 },
    { sequence: -1 },
    { quality: 256 },
    { battery: 65536 },
  ]) {
    expect(() => encode([fixture(item)])).toThrow()
  }
})
it('refuses truncated and oversized buffers at both wrapper and module boundaries', () => {
  for (const run of engines) {
    for (const n of [0, 1, WIDTH - 1, WIDTH + 1, MAX_RECORDS * WIDTH + WIDTH])
      expect(() => run(new Uint8Array(n))).toThrow(RangeError)
  }
  const entry = new WebAssembly.Instance(module).exports.validate_batch as (n: number) => number
  expect(entry(-1)).toBe(-1)
  expect(entry(31)).toBe(-1)
  expect(entry(MAX_RECORDS * WIDTH)).toBe(MAX_RECORDS)
  expect(entry((MAX_RECORDS + 1) * WIDTH)).toBe(-1)
  expect(WebAssembly.Module.imports(module)).toEqual([])
})
it('always returns an owned result and never modifies the source', () => {
  const data = encode([fixture({ value: -11000 }), fixture({ battery: 220 })])
  const original = data.slice()
  for (const run of engines) {
    const output = run(data)
    run(encode([fixture(), fixture()]))
    expect([...output]).toEqual([12, 9])
    expect(data).toEqual(original)
    output[0] = 8
    expect(run(data)[0]).toBe(12)
  }
})
it('matches all output bytes across 32,768 mixed rows, irrespective of batch size', () => {
  const joined = Buffer.concat(corpus(202701, 32768, 128, true))
  const expected = Buffer.concat(corpus(202701, 32768, 512, true).map(typescript))
  expect(new Set(expected).size).toBe(14)
  for (const size of [1, 32, 256, 512]) {
    const batches = corpus(202701, 32768, size, true)
    expect(Buffer.concat(batches).equals(joined)).toBe(true)
    expect(Buffer.concat(batches.map(wasm)).equals(expected)).toBe(true)
    expect(Buffer.concat(batches.map(typescript)).equals(expected)).toBe(true)
  }
})
it('agrees on seeded perturbations of valid rows without sharing validation code', () => {
  const random = randomSource(31129)
  for (const chunk of corpus(519, 8192, 128, false)) {
    for (let row = 0; row < 128; row++) {
      const byte = Math.floor(random() * WIDTH)
      chunk[row * WIDTH + byte] = Math.floor(random() * 256)
    }
    expect(wasm(chunk)).toEqual(typescript(chunk))
  }
})
