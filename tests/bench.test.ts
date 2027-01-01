import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { order, pct, summarize, type Trial } from '../bench/stats.ts'
import { corpus } from '../shared/corpus.ts'
import { typescript } from '../shared/validate.ts'

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const saved = (label: string) => JSON.parse(readFileSync(`results/${label}/summary.json`, 'utf8'))
const data = (label: string) =>
  Array.from(
    { length: 6 },
    (_, i): Trial => JSON.parse(readFileSync(`results/${label}/trial-${i}.json`, 'utf8')),
  )
it('uses nearest-rank percentiles and a balanced paired schedule', () => {
  expect(pct([5, 3, 1, 2], 0.5)).toBe(2)
  expect(pct([5, 3, 1, 2], 0.95)).toBe(5)
  expect(() => pct([], 1)).toThrow('invalid_sample')
  expect([0, 1, 2, 3].map((i) => order(i)[0])).toEqual(['typescript', 'wasm', 'wasm', 'typescript'])
})
it('recomputes every reported aggregate and verifies the paired input bytes', () => {
  const baseline = data('row-writes'),
    current = data('batch-writes')
  for (const [label, rows] of [
    ['row-writes', baseline],
    ['batch-writes', current],
  ] as const) {
    const { metadata, ...summary } = saved(label)
    expect(summarize(rows)).toEqual(summary)
    expect(metadata.quick).toBe(false)
    expect(rows.map((t) => t.seed)).toEqual(metadata.seeds)
    expect(summary.http.tsFirst * 2).toBe(summary.http.pairs)
    for (const k of summary.kernel) {
      expect(k.pairs).toBe(144)
      expect(k.tsFirst * 2).toBe(k.pairs)
    }
  }
  for (const trial of current) {
    const first = baseline[trial.round]
    expect(first?.http.inputSha).toEqual(trial.http.inputSha)
    expect(first?.http.accepted).toEqual(trial.http.accepted)
    expect(first?.http.rejected).toEqual(trial.http.rejected)
    const packets = corpus(trial.seed, 56 * 64, 64, true)
    expect(hash(Buffer.concat(packets))).toBe(trial.http.inputSha)
    for (const mixed of [false, true]) {
      const values = corpus(trial.seed, 8192, 128, mixed)
      const input = hash(Buffer.concat(values)),
        output = hash(Buffer.concat(values.map(typescript)))
      for (const row of [trial, first]) {
        expect(row?.kernel.filter((k) => k.mixed === mixed)).toHaveLength(4)
        for (const k of row?.kernel ?? []) {
          if (k.mixed === mixed) {
            expect(k.inputSha).toBe(input)
            expect(k.outputSha).toBe(output)
          }
        }
      }
    }
  }
})
