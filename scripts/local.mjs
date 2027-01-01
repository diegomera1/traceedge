import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

if (!existsSync('.dev.vars')) {
  const keys = ['SESSION_KEY', 'NORTH_KEY', 'SOUTH_KEY']
    .map((field) => `${field}=${randomBytes(32).toString('hex')}`)
    .join('\n')
  writeFileSync('.dev.vars', `${keys}\n`, { flag: 'wx', mode: 0o600 })
}
const cmd = process.argv[2]
const test = cmd === 'test' || cmd === 'bench'
const port = cmd === 'bench' ? 6617 : test ? 6417 : 6217
const env = { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' }
const cli = join('node_modules', '.bin', 'wrangler')
mkdirSync('.local', { recursive: true })
mkdirSync('dist', { recursive: true })
const state = test ? mkdtempSync('.local/isolated-') : '.local/state'
const storage = ['--local', '--persist-to', state]
if (cmd === 'dev' || test) {
  const child = spawn(
    cli,
    [
      'dev',
      ...storage,
      '--ip',
      '127.0.0.1',
      '--port',
      String(port),
      '--inspector-port',
      String(port + 3100),
      '--no-show-interactive-dev-session',
    ],
    { env, stdio: 'inherit' },
  )
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s))
  child.on('exit', (code) => {
    if (test && state.startsWith('.local/isolated-')) rmSync(state, { recursive: true, force: true })
    process.exitCode = code ?? 0
  })
}
