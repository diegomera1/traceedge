import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const binary = readFileSync('validator/target/wasm32-unknown-unknown/release/traceedge.wasm')
const compiled = new WebAssembly.Module(binary)
if (WebAssembly.Module.imports(compiled).length !== 0)
  throw new Error('The validator must not require host imports')
const exports = WebAssembly.Module.exports(compiled).map((x) => x.name)
for (const name of ['memory', 'input_ptr', 'output_ptr', 'validate_batch']) {
  if (!exports.includes(name)) throw new Error(`Missing export ${name}`)
}
mkdirSync('worker/generated', { recursive: true })
writeFileSync('worker/generated/traceedge.wasm', binary)
console.log(
  'Wasm module',
  binary.length,
  'bytes · SHA-256',
  createHash('sha256').update(binary).digest('hex'),
)
