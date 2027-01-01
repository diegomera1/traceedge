import { devices, encode, kinds, type Reading, WIDTH } from './protocol.ts'
/** Repeatable synthetic measurements only. This generator is not for secrets. */
export function randomSource(seed: number) {
  let x = seed >>> 0
  return () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0
    return x / 4294967296
  }
}
export function fixture(opts: Partial<Reading> = {}): Reading {
  const metric = opts.metric ?? 'temperature'
  const { low, high } = devices[metric]
  return {
    metric,
    sensor: 114,
    sequence: 55,
    recorded: 1794996000,
    value: Math.floor((low + high) / 2),
    low,
    high,
    battery: 3480,
    quality: 99,
    ...opts,
  }
}

export function damage(input: Uint8Array, index: number, reason: number) {
  const p = index * WIDTH
  const v = new DataView(input.buffer, input.byteOffset + p, WIDTH)
  switch (reason) {
    case 1:
      v.setUint8(0, 0)
      break
    case 2:
      v.setUint8(2, 255)
      break
    case 3:
      v.setUint8(3, 0)
      break
    case 4:
      v.setUint32(4, 0, true)
      break
    case 5:
      v.setUint32(8, 0, true)
      break
    case 6:
      v.setUint32(12, 1, true)
      break
    case 7:
      v.setInt32(16, 2147483647, true)
      break
    case 8:
      v.setInt32(20, v.getInt32(24, true), true)
      break
    case 9:
      v.setUint16(28, 1300, true)
      break
    case 10:
      v.setUint8(30, 101)
      break
    case 11:
      v.setUint8(31, 1)
      break
    default:
      throw new RangeError('unexpected_fault_code')
  }
}
export function corpus(seed: number, count: number, batchSize: number, mixed: boolean) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 32768 ||
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > 512 ||
    count % batchSize
  )
    throw Error('invalid_corpus')
  const random = randomSource(seed),
    batches: Uint8Array<ArrayBuffer>[] = []
  for (let i = 0; i < count; i += batchSize) {
    const rows: Reading[] = []
    const faults: Array<[number, number]> = []
    for (let j = 0; j < batchSize; j++) {
      const metric = kinds[Math.floor(random() * 3)] ?? 'temperature'
      const { low, high } = devices[metric]
      const reading = Math.round(low + (high - low) * (random() * 1.32 - 0.16))
      rows.push(
        fixture({
          metric,
          sensor: 1 + Math.floor(random() * 10000),
          sequence: i + j + 1,
          recorded: 1794996000 + i + j,
          value: reading,
          quality: 60 + Math.floor(41 * random()),
          battery: 2600 + Math.floor(random() * 1600),
        }),
      )
      const rate = random(),
        invalid = 1 + Math.floor(random() * 11)
      if (mixed && rate < 0.25) faults.push([j, invalid])
    }
    const data = encode(rows)
    for (const [index, code] of faults) damage(data, index, code)
    batches.push(data)
  }
  return batches
}
