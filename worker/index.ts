import { type Context, Hono } from 'hono'
import { getSignedCookie, setSignedCookie } from 'hono/cookie'
import { z } from 'zod'
import { engines, HTTP_RECORDS, kinds, WIDTH } from '../shared/protocol.ts'
import { type Channel, channels, roles, type Session } from '../shared/service.ts'
import type { Bindings } from './storage'

export { TelemetryStream } from './storage'

type Service = { Bindings: Bindings; Variables: { channel: Channel; role: Session['role'] } }
const app = new Hono<Service>()
const failure = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })
const selection = z.strictObject({ channel: z.enum(channels), role: z.enum(roles) })
const cookie = selection.extend({ csrf: z.string().uuid(), expires: z.number().int().positive() })
const query = z.strictObject({ engine: z.enum(engines).default('wasm') })
const identifier = z
  .string()
  .regex(/^[1-9][0-9]{0,14}$/)
  .transform(Number)
const filter = z.strictObject({
  condition: z.enum(['within', 'below', 'above']).optional(),
  metric: z.enum(kinds).optional(),
  sensor: identifier.pipe(z.number().max(999999)).optional(),
  before: identifier.optional(),
  limit: identifier.pipe(z.number().max(100)).optional(),
})
function stream(c: Context<Service>) {
  const ns = c.env.STREAMS
  return ns.get(ns.idFromName(c.get('channel')))
}

app.onError((err) => {
  if (err instanceof z.ZodError) return failure('invalid_input', 422)
  console.warn(JSON.stringify({ event: 'storage_failure', type: err.name }))
  return failure('storage_unavailable', 503)
})
app.use('/api/*', async (c, next) => {
  const host = new URL(c.req.url).hostname
  if (!['127.0.0.1', 'localhost'].includes(host) || c.env.LOCAL_DEMO !== 'enabled')
    return failure('local_only', 403)
  if (c.req.header('Sec-Fetch-Site') === 'cross-site') return failure('cross_site', 403)
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  await next()
})
app.get('/api/health', (c) => c.json({ service: 'traceedge', maxRows: HTTP_RECORDS, protocol: 'TE/1' }))
app.use('/api/*', async (c, next) => {
  const keys = [c.env.SESSION_KEY, c.env.NORTH_KEY, c.env.SOUTH_KEY]
  if (keys.some((k) => !k || k.length < 32) || new Set(keys).size !== 3)
    return failure('unconfigured', 503)
  await next()
})

async function session(c: Context<Service>): Promise<Session | null> {
  const raw = await getSignedCookie(c, c.env.SESSION_KEY, 'te')
  if (!raw) return null
  try {
    const { expires, ...info } = cookie.parse(JSON.parse(raw))
    return expires > Date.now() ? info : null
  } catch {
    return null
  }
}

async function issue(c: Context<Service>, values: z.infer<typeof selection>) {
  const info = { ...values, csrf: crypto.randomUUID() }
  await setSignedCookie(
    c,
    'te',
    JSON.stringify({ ...info, expires: Date.now() + 14400000 }),
    c.env.SESSION_KEY,
    { path: '/', httpOnly: true, sameSite: 'Strict', maxAge: 14400 },
  )
  return info
}

app.get('/api/session', async (c) =>
  c.json((await session(c)) ?? (await issue(c, { channel: 'north', role: 'operator' }))),
)
app.use('/api/*', async (c, next) => {
  const authorization = c.req.header('Authorization')
  if (authorization) {
    if (c.req.header('Origin') || c.req.path === '/api/session') return failure('key_scope', 403)
    const target =
      authorization === `Bearer ${c.env.NORTH_KEY}`
        ? 'north'
        : authorization === `Bearer ${c.env.SOUTH_KEY}`
          ? 'south'
          : undefined
    if (!target) return failure('invalid_key', 401)
    c.set('channel', target)
    c.set('role', 'operator')
  } else {
    const info = await session(c)
    if (!info) return failure('session_required', 401)
    if (
      c.req.method === 'POST' &&
      (c.req.header('Origin') !== new URL(c.req.url).origin ||
        c.req.header('X-CSRF-Token') !== info.csrf)
    )
      return failure('invalid_csrf', 403)
    c.set('channel', info.channel)
    c.set('role', info.role)
  }
  await next()
})
app.post('/api/session', async (c) => {
  if (c.req.header('Content-Type')?.split(';')[0] !== 'application/json')
    return failure('json_required', 415)
  const size = Number(c.req.header('Content-Length'))
  if (!Number.isSafeInteger(size) || size < 1 || size > 1024) return failure('size_limit', 413)
  const selected = selection.parse(await c.req.json().catch(() => null))
  return c.json(await issue(c, selected))
})
async function receive(c: Context<Service>, dryRun: boolean) {
  if (c.get('role') !== 'operator') return failure('operator_required', 403)
  const { engine } = query.parse(c.req.query())
  if (c.req.header('Content-Type') !== 'application/octet-stream' || c.req.header('Content-Encoding'))
    return failure('binary_required', 415)
  const length = Number(c.req.header('Content-Length'))
  if (!Number.isSafeInteger(length) || length > WIDTH * HTTP_RECORDS) return failure('size_limit', 413)
  if (length < WIDTH || length % WIDTH) return failure('invalid_frame', 400)
  const raw = await c.req.arrayBuffer()
  if (raw.byteLength !== length) return failure('length_mismatch', 400)
  const result = await stream(c).ingest(raw, engine, dryRun)
  if ('error' in result) {
    c.header('Retry-After', String(result.retry))
    c.header('X-RateLimit-Remaining', '0')
    return c.json(result, 429)
  }
  c.header('X-RateLimit-Remaining', String(result.remaining))
  return c.json(result)
}
app.post('/api/validate', (c) => receive(c, true))
app.post('/api/batches', (c) => receive(c, false))
app.get('/api/summary', async (c) => c.json(await stream(c).status()))
app.get('/api/events', async (c) => {
  const filters = filter.parse(c.req.query())
  return c.json(await stream(c).list({ ...filters, limit: filters.limit ?? 25 }))
})
app.get('/api/events/:id', async (c) => {
  const item = await stream(c).event(identifier.parse(c.req.param('id')))
  return item ? c.json(item) : failure('event_not_found', 404)
})
app.get('/api/receipts/:id', async (c) => {
  const receipt = await stream(c).receipt(identifier.parse(c.req.param('id')))
  return receipt ? c.json(receipt) : failure('receipt_not_found', 404)
})
app.get('/api/receipts/:id/binary', async (c) => {
  const id = identifier.parse(c.req.param('id'))
  const data = await stream(c).original(id)
  if (!data) return failure('receipt_not_found', 404)
  c.header('Content-Disposition', `attachment; filename="traceedge-${id}.bin"`)
  c.header('Content-Type', 'application/octet-stream')
  return c.body(data)
})
app.notFound(() => failure('not_found', 404))
export default app
