import { expect, it } from 'vitest'
import { CAPACITY, refill, take } from '../shared/service.ts'

it('permits the exact burst size and retains fractional credit across requests', () => {
  const now = 100000
  let state = { updated: now, credit: CAPACITY * 1000 }
  for (let n = 0; n < CAPACITY; n++) {
    const step = take(state, now)
    expect(step.allowed).toBe(true)
    expect(step.remaining).toBe(CAPACITY - n - 1)
    state = step.state
  }
  const denied = take(state, now + 166)
  expect(denied.allowed).toBe(false)
  expect(denied.retry).toBe(1)
  expect(take(denied.state, now + 167)).toMatchObject({ allowed: true, state: { credit: 2 } })
})
it('clamps long gaps and refuses to mint tokens on backward time', () => {
  const state = { updated: 1550, credit: 491 }
  expect(refill(state, 1200)).toEqual(state)
  expect(refill(state, 9000000).credit).toBe(CAPACITY * 1000)
  expect(take(state, 1550).allowed).toBe(false)
})
