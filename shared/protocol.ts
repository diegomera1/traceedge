export const WIDTH = 32
export const MAX_RECORDS = 512
export const HTTP_RECORDS = 128
export const kinds = ['temperature', 'humidity', 'speed'] as const
export const engines = ['typescript', 'wasm'] as const
export const faults = [
  'within',
  'magic',
  'version',
  'metric',
  'sensor',
  'sequence',
  'timestamp',
  'reading',
  'limits',
  'battery',
  'quality',
  'reserved',
  'below',
  'above',
] as const
export const names = {
  within: 'In range',
  below: 'Below limit',
  above: 'Above limit',
  magic: 'Invalid header',
  version: 'Unknown version',
  metric: 'Unknown metric',
  sensor: 'Invalid sensor',
  sequence: 'Missing sequence',
  timestamp: 'Invalid time',
  reading: 'Physical range',
  limits: 'Invalid limits',
  battery: 'Invalid battery',
  quality: 'Invalid quality',
  reserved: 'Reserved byte',
}
export const devices = {
  temperature: {
    name: 'Temperature',
    unit: '°C',
    scale: 1000,
    min: -80000,
    max: 150000,
    low: 2000,
    high: 8000,
  },
  humidity: { name: 'Humidity', unit: '% RH', scale: 100, min: 0, max: 10000, low: 3600, high: 6900 },
  speed: { name: 'Motor speed', unit: 'rpm', scale: 1, min: 0, max: 120000, low: 1400, high: 2800 },
} as const

export type Engine = (typeof engines)[number]
export type Metric = (typeof kinds)[number]
export type Verdict = (typeof faults)[number]
export type Condition = 'within' | 'below' | 'above'
export type Reading = {
  sensor: number
  sequence: number
  recorded: number
  metric: Metric
  value: number
  low: number
  high: number
  battery: number
  quality: number
}

export function codeAt(n: number): Verdict {
  const code = faults[n]
  if (!code) throw Error('Unknown validation result')
  return code
}
export function valid(code: Verdict): code is Condition {
  return code === 'within' || code === 'above' || code === 'below'
}
export function checkLength(n: number) {
  if (!Number.isSafeInteger(n) || n <= 0 || n % WIDTH !== 0 || n > MAX_RECORDS * WIDTH)
    throw new RangeError('invalid_batch_size')
}
export function encode(rows: Reading[]): Uint8Array<ArrayBuffer> {
  checkLength(rows.length * WIDTH)
  const out = new Uint8Array(rows.length * WIDTH)
  const view = new DataView(out.buffer)
  rows.forEach((row, i) => {
    const offset = i * WIDTH
    for (const v of [
      row.sensor,
      row.sequence,
      row.recorded,
      row.value,
      row.low,
      row.high,
      row.battery,
      row.quality,
    ]) {
      if (!Number.isInteger(v)) throw new TypeError('not_an_integer')
    }
    for (const n of [row.sensor, row.sequence, row.recorded]) {
      if (n < 0 || n > 0xffff_ffff) throw new RangeError('uint32_overflow')
    }
    for (const n of [row.value, row.low, row.high]) {
      if (n < -2147483648 || n > 2147483647) throw new RangeError('int32_overflow')
    }
    if (row.battery < 0 || row.battery > 65535 || row.quality < 0 || row.quality > 255)
      throw new RangeError('field_overflow')
    view.setUint16(offset, 0x4554, true)
    view.setUint8(offset + 2, 1)
    view.setUint8(offset + 3, kinds.indexOf(row.metric) + 1)
    view.setUint32(offset + 4, row.sensor, true)
    view.setUint32(offset + 8, row.sequence, true)
    view.setUint32(offset + 12, row.recorded, true)
    view.setInt32(offset + 16, row.value, true)
    view.setInt32(offset + 20, row.low, true)
    view.setInt32(offset + 24, row.high, true)
    view.setUint16(offset + 28, row.battery, true)
    view.setUint8(offset + 30, row.quality)
  })
  return out
}

export function decodeValid(bytes: Uint8Array, index: number): Reading {
  const offset = index * WIDTH
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, WIDTH)
  const metric = kinds[view.getUint8(3) - 1]
  if (!metric) throw new RangeError('invalid_metric')
  return {
    sensor: view.getUint32(4, true),
    sequence: view.getUint32(8, true),
    recorded: view.getUint32(12, true),
    value: view.getInt32(16, true),
    low: view.getInt32(20, true),
    high: view.getInt32(24, true),
    battery: view.getUint16(28, true),
    quality: view.getUint8(30),
    metric,
  }
}
