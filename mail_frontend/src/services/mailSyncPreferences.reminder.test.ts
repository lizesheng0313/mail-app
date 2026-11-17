import { afterEach, expect, it } from 'vitest'
import { getMailboxReceiveIntervalMs, MAIL_SYNC_INTERVAL_MINUTES } from './mailSyncPreferences'
afterEach(() => localStorage.clear())
it('uses one-minute fallback and includes short interval choices', () => {
  expect(getMailboxReceiveIntervalMs(7)).toBe(60000)
  expect(MAIL_SYNC_INTERVAL_MINUTES).toEqual(expect.arrayContaining([1,2,5]))
})
it('keeps existing global and per-mailbox intervals', () => {
  localStorage.setItem('mail.desktop.syncPreferences.v1', JSON.stringify({auto_interval_minutes:10, mailboxes:{7:{receive_interval_minutes:15}}}))
  expect(getMailboxReceiveIntervalMs(7)).toBe(900000)
  expect(getMailboxReceiveIntervalMs(8)).toBe(600000)
})
it('handles malformed stored settings without stopping collection', () => {
  localStorage.setItem('mail.desktop.syncPreferences.v1','{bad')
  expect(getMailboxReceiveIntervalMs(7)).toBe(60000)
})
