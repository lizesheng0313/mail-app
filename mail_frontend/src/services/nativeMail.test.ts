import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ post: vi.fn(), invoke: vi.fn() }))
vi.mock('./api', () => ({ default: { post: mocks.post }, isTauri: () => false }))
vi.mock('./clientPlatform', () => ({ isAndroidApp: () => true }))
vi.mock('./mobileBridge', () => ({ invokeMobile: mocks.invoke }))

beforeEach(() => { vi.clearAllMocks() })

describe('mobile OAuth SMTP', () => {
  it('includes active OAuth senders and excludes disabled or incomplete SMTP accounts', async () => {
    const { buildNativeSmtpAccountMap } = await import('./nativeMail')
    const account = { email: 'native@example.test', auth_type: 'oauth2',
      status: 'active', smtp_host: 'smtp.example.test', smtp_port: 587 }
    expect([...buildNativeSmtpAccountMap([account, { ...account, email: 'off@example.test', status: 'disabled' },
      { ...account, email: 'missing@example.test', smtp_host: '' }]).keys()]).toEqual(['native@example.test'])
  })
  it('gets the owned account token before sending through the device', async () => {
    mocks.post.mockResolvedValue({ code: 0, data: { access_token: 'fresh-owned-token' } })
    mocks.invoke.mockResolvedValue({ success: true })
    const { nativeMailInvoke } = await import('./nativeMail')
    const invoke = await nativeMailInvoke()
    await invoke!('send_smtp_email', { authType: 'oauth2', smtpAccountId: 12, subject: 'test' })
    expect(mocks.post).toHaveBeenCalledWith('/smtp-accounts/12/oauth2-access-token')
    expect(mocks.invoke).toHaveBeenCalledWith('send_smtp_email', expect.objectContaining({
      accessToken: 'fresh-owned-token', subject: 'test',
    }))
  })

  it('does not send or fall back when account authorization fails', async () => {
    mocks.post.mockResolvedValue({ code: 1, message: '邮箱授权已过期' })
    const { nativeMailInvoke } = await import('./nativeMail')
    const invoke = await nativeMailInvoke()
    await expect(invoke!('send_smtp_email', { authType: 'oauth2', smtpAccountId: 12 }))
      .rejects.toThrow('邮箱授权已过期')
    expect(mocks.invoke).not.toHaveBeenCalled()
  })
})
