import type { Condition, Engine, Metric, Reading, Verdict } from './protocol.ts'
export const channels = ['north', 'south'] as const
export const roles = ['operator', 'auditor'] as const
export const channelNames = { north: 'North plant', south: 'South plant' }
export type Channel = (typeof channels)[number]
export type Role = (typeof roles)[number]
export type Session = { channel: Channel; role: Role; csrf: string }
export type RowResult = {
  index: number
  outcome: 'accepted' | 'duplicate' | 'conflict' | 'rejected' | 'valid'
  code: Verdict
  event: number | null
}
export type StoreRow = Reading & { id: number; condition: Condition }
export type Totals = {
  received: number
  accepted: number
  rejected: number
  duplicates: number
  conflicts: number
  excursions: number
}
export type Receipt = Totals & { id: number; engine: Engine; at: number }
export type Batch = Totals & {
  receipt: number | null
  dryRun: boolean
  engine: Engine
  at: number
  outcomes: RowResult[]
  remaining: number
}
export type Filter = {
  metric?: Metric
  condition?: Condition
  sensor?: number
  before?: number
  limit: number
}
export type Page = { rows: StoreRow[]; next: number | null }
export type Stats = {
  totals: Totals
  rate: { remaining: number; capacity: number; perSecond: number }
  history: Receipt[]
}
export type Result = { error: 'rate_limited'; retry: number } | Batch
export const CAPACITY = 72
export const PER_SECOND = 6
export type Bucket = { credit: number; updated: number }
export function refill(previous: Bucket, now: number) {
  const elapsed = Math.max(0, now - previous.updated)
  return {
    credit: Math.min(CAPACITY * 1000, previous.credit + elapsed * PER_SECOND),
    updated: Math.max(now, previous.updated),
  }
}
export function take(previous: Bucket, now: number) {
  const current = refill(previous, now)
  const allowed = current.credit >= 1000
  const state = { ...current, credit: current.credit - (allowed ? 1000 : 0) }
  return {
    state,
    allowed,
    remaining: Math.floor(state.credit / 1000),
    retry: allowed ? 0 : Math.max(1, Math.ceil((1000 - state.credit) / (1000 * PER_SECOND))),
  }
}
