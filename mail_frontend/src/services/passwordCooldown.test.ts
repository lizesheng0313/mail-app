import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  clearPasswordCooldown, getPasswordRetryAfter, readPasswordCooldown, savePasswordCooldown
} from './passwordCooldown'

beforeEach(() => {
  sessionStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
})
afterEach(() => vi.useRealTimers())

it('reads waits from business errors, HTTP errors and Retry-After headers', () => {
  expect(getPasswordRetryAfter({ code: 1, data: { retry_after_seconds: 30 } })).toBe(30)
  expect(getPasswordRetryAfter({
    response: { status: 429, data: { code: 1, data: { retry_after_seconds: 60 } } }
  })).toBe(60)
  expect(getPasswordRetryAfter({ response: { status: 429, headers: { 'retry-after': '120' } } })).toBe(120)
  expect(getPasswordRetryAfter({ response: {
    status: 429, headers: { 'retry-after': new Date(Date.now() + 30_000).toUTCString() }
  } })).toBe(30)
  expect(getPasswordRetryAfter({ response: { status: 429 } })).toBe(60)
  expect(getPasswordRetryAfter({ code: 1, data: { retry_after_seconds: 'invalid' } })).toBe(0)
})

it('normalizes account identities, expires at the saved deadline and clears on recovery', () => {
  const deadline = savePasswordCooldown(' Member@EXAMPLE.com ', 30)
  expect(readPasswordCooldown('member@example.com')).toBe(deadline)
  expect(readPasswordCooldown('other@example.com')).toBe(0)
  vi.setSystemTime(deadline)
  expect(readPasswordCooldown('member@example.com')).toBe(0)
  savePasswordCooldown('member@example.com', 30)
  clearPasswordCooldown('MEMBER@example.com')
  expect(readPasswordCooldown('member@example.com')).toBe(0)
})
