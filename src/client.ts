import { QueryClient } from '@tanstack/react-query'
import { devices, type Engine, type Metric } from '../shared/protocol'
import type { Batch, Session } from '../shared/service'

export const cache = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 4000, refetchOnWindowFocus: true },
    mutations: { retry: false },
  },
})
export const engineTitle = { wasm: 'Rust / WASM', typescript: 'TypeScript' }
export const num = (value: number) => value.toLocaleString('en-US')
export const measured = (metric: Metric, value: number) => {
  const unit = devices[metric]
  return `${(value / unit.scale).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${unit.unit}`
}
export const stamp = (value: number) => new Date(value).toISOString().slice(11, 19)
export const date = (value: number) =>
  new Date(value).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
const reasons: Record<string, string> = {
  event_not_found: 'Reading unavailable on this channel.',
  receipt_not_found: 'This receipt has expired or belongs to another stream.',
  invalid_input: 'Check the sensor and filter values.',
  invalid_csrf: 'The session changed. Reload and try again.',
  operator_required: 'Switch to the operator role to write.',
  session_required: 'This session has expired. Reload to continue.',
}
export async function read<T>(path: string, options: RequestInit = {}): Promise<T> {
  const r = await fetch(`/api/${path}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(14000),
    ...options,
  })
  const data = await r.json().catch(() => null)
  if (r.status === 429)
    throw Error(`Request budget exhausted. Retry in ${r.headers.get('Retry-After') ?? 1} second.`)
  if (!r.ok || !data)
    throw Error(reasons[data?.error] ?? 'The local service could not complete that request.')
  return data
}
export function send(session: Session, body: Uint8Array<ArrayBuffer>, engine: Engine, dry = false) {
  return read<Batch>(`${dry ? 'validate' : 'batches'}?engine=${engine}`, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/octet-stream', 'X-CSRF-Token': session.csrf },
  })
}
export async function refresh() {
  await cache.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'session' })
}
