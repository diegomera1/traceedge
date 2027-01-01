import { checkLength, MAX_RECORDS, WIDTH } from './protocol.ts'

export type Validate = (data: Uint8Array) => Uint8Array<ArrayBuffer>
function status(v: DataView, i: number) {
  if (v.getUint8(i) !== 84 || v.getUint8(i + 1) !== 69) return 1
  if (v.getUint8(i + 2) !== 1) return 2
  const kind = v.getUint8(i + 3)
  if (kind < 1 || kind > 3) return 3
  const lower = kind === 1 ? -80000 : 0
  const upper = kind === 1 ? 150000 : kind === 2 ? 10000 : 120000
  const sensor = v.getUint32(i + 4, true)
  if (sensor === 0 || sensor > 999999) return 4
  if (v.getUint32(i + 8, true) === 0) return 5
  const timestamp = v.getUint32(i + 12, true)
  if (timestamp < 1577836800 || timestamp >= 4102444800) return 6
  const reading = v.getInt32(i + 16, true)
  const low = v.getInt32(i + 20, true)
  const high = v.getInt32(i + 24, true)
  if (reading < lower || reading > upper) return 7
  if (low < lower || high > upper || low >= high) return 8
  const battery = v.getUint16(i + 28, true)
  if (battery < 1800 || battery > 5200) return 9
  if (v.getUint8(i + 30) > 100) return 10
  if (v.getUint8(i + 31) !== 0) return 11
  if (reading < low) return 12
  if (reading > high) return 13
  return 0
}

export const typescript: Validate = (data) => {
  checkLength(data.byteLength)
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const output = new Uint8Array(data.byteLength / WIDTH)
  for (let i = 0; i < output.length; i++) output[i] = status(view, i * WIDTH)
  return output
}
type ModuleApi = {
  memory: WebAssembly.Memory
  input_ptr(): number
  output_ptr(): number
  validate_batch(n: number): number
}
export function rust(compiled: WebAssembly.Module): Validate {
  const instance = new WebAssembly.Instance(compiled)
  const api = instance.exports as unknown as ModuleApi
  const workspace = new Uint8Array(api.memory.buffer, api.input_ptr(), MAX_RECORDS * WIDTH)
  const results = new Uint8Array(api.memory.buffer, api.output_ptr(), MAX_RECORDS)
  return (data) => {
    checkLength(data.byteLength)
    // No host imports, asynchronous work or retained output references.
    // The full JS -> Wasm copy and the result copy belong to the benchmark.
    workspace.set(data)
    const count = api.validate_batch(data.byteLength)
    if (count !== data.byteLength / WIDTH) throw new RangeError('incorrect_result_size')
    return results.slice(0, count)
  }
}
