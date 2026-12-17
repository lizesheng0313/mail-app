import { describe, expect, it, vi } from 'vitest'
import { mailboxEvidence, redactMailboxError, rememberServerMailboxFailure, wrapMailboxInvoke } from './mailboxIssueEvidence'

describe('mailbox issue evidence', () => {
  it('keeps real native failures and removes credentials and mail content', async () => {
    localStorage.setItem('token', 'fixture-native-session')
    const error = new Error('connect failed secret-password private-body person@example.com')
    const invoke = vi.fn().mockRejectedValue(error)
    await expect(wrapMailboxInvoke(invoke)('send_smtp_email', { fromEmail: 'sender@example.com', password: 'secret-password', content: 'private-body' })).rejects.toBe(error)
    const evidence = mailboxEvidence(undefined, 'sender@example.com')!
    const log = evidence.client_diagnostic!.logs[0]
    expect(evidence.operation).toBe('send')
    expect(log.message).toContain('connect failed')
    expect(log.message).not.toMatch(/secret-password|private-body|person@example.com/)
    expect(invoke).toHaveBeenCalledWith('send_smtp_email', expect.objectContaining({ password: 'secret-password' }))
  })
  it('only remembers the diagnostic reference for server failures', () => {
    localStorage.setItem('token', 'fixture-server-session')
    rememberServerMailboxFailure({ config: { url: '/unified-emails/external-mailboxes/73/fetch', __authTokenSnapshot: 'fixture-server-session' }, data: { diagnostic_id: 'a'.repeat(32), message: 'failure' } })
    expect(mailboxEvidence(73)).toMatchObject({ diagnostic_id: 'a'.repeat(32), operation: 'receive' })
    expect(mailboxEvidence(73)).not.toHaveProperty('client_diagnostic')
    localStorage.setItem('token', 'different-session')
    expect(mailboxEvidence(73)).toBeNull()
  })
  it('does not save late failures from another login or unrelated commands', async () => {
    localStorage.setItem('token', 'original-session')
    let fail: (error: Error) => void = () => {}
    const wrapped = wrapMailboxInvoke((_command: string, _args?: any) => new Promise((_, reject) => { fail = reject }))
    const request = wrapped('fetch_emails', { mailboxId: 74 })
    localStorage.setItem('token', 'new-session')
    fail(new Error('old-session-error'))
    await expect(request).rejects.toThrow('old-session-error')
    expect(mailboxEvidence(74)).toBeNull()
    await expect(wrapMailboxInvoke(vi.fn().mockRejectedValue('not-mail'))('download_attachment', { mailboxId: 75 })).rejects.toBe('not-mail')
    expect(mailboxEvidence(75)).toBeNull()
  })
  it('redacts URLs, auth headers and JWTs', () => {
    expect(redactMailboxError('Bearer test-token https://user:pass@example.com/path password="abc"')).not.toMatch(/test-token|user:pass|"abc"/)
  })
  it('associates OAuth errors with the real mailbox route', () => {
    localStorage.setItem('token', 'oauth-error-session')
    rememberServerMailboxFailure({ config: { url: '/oauth2/mailboxes/76/access-token', __authTokenSnapshot: 'oauth-error-session' }, data: { diagnostic_id: 'b'.repeat(32) } })
    expect(mailboxEvidence(76)).toMatchObject({ operation: 'authorize', diagnostic_id: 'b'.repeat(32) })
  })
  it('captures native verification failures returned as a result without changing it', async () => {
    localStorage.setItem('token', 'structured-result-session')
    const result = { success: false, message: 'IMAP authentication rejected' }
    const invoke = wrapMailboxInvoke(vi.fn().mockResolvedValue(result))
    expect(await invoke('add_external_mailbox', { email: 'new@example.com' })).toBe(result)
    expect(mailboxEvidence(undefined, 'new@example.com')?.client_diagnostic?.logs[0].message).toBe(result.message)
  })
})
