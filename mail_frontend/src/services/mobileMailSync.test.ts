import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ post: vi.fn(), invoke: vi.fn(), accounts: vi.fn() }))
vi.mock('./api', () => ({ default: { post: mocks.post } }))
vi.mock('./mobileBridge', () => ({ invokeMobile: mocks.invoke }))
vi.mock('@/api/batchLogin', () => ({ batchLoginAPI: { getAllAccounts: mocks.accounts } }))
const account = { id: 7, email: 'native@example.invalid', password: 'fixture', protocol: 'imap' }
beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  localStorage.setItem('token', 'owner-session')
  mocks.accounts.mockResolvedValue({ code: 0, data: { accounts: [account] } })
  mocks.post.mockResolvedValue({ code: 0, data: { count: 1 } })
})
describe('device-side App collection', () => {
  it('continues pages through the native bridge and never calls a server collection endpoint', async () => {
    mocks.invoke.mockResolvedValueOnce({ emails: [{ message_id: 'one' }], cursor: { beforeUid: 20 } })
      .mockResolvedValueOnce({ emails: [{ message_id: 'two' }], cursor: null })
    const { fetchMobileMailbox } = await import('./mobileMailSync')
    expect((await fetchMobileMailbox(7)).data.new_email_count).toBe(2)
    expect(mocks.invoke).toHaveBeenCalledTimes(2)
    expect(mocks.invoke.mock.calls[1][1].cursor).toEqual({ beforeUid: 20 })
    expect(mocks.post.mock.calls.map(call => call[0])).toEqual([
      '/unified-emails/external-emails/sync', '/unified-emails/external-emails/sync',
    ])
  })
  it('does not synchronize an old native response after the account identity changes', async () => {
    mocks.invoke.mockImplementation(async () => {
      localStorage.setItem('token', 'another-owner')
      return { emails: [{ message_id: 'private' }], cursor: null }
    })
    const { fetchMobileMailbox } = await import('./mobileMailSync')
    await fetchMobileMailbox(7)
    expect(mocks.post).not.toHaveBeenCalled()
  })
  it('keeps a native failure as a failure without relay fallback', async () => {
    mocks.invoke.mockRejectedValue(new Error('TLS verification failed'))
    const { fetchMobileMailbox } = await import('./mobileMailSync')
    await expect(fetchMobileMailbox(7)).rejects.toThrow('TLS verification failed')
    expect(mocks.post).not.toHaveBeenCalled()
  })
  it('returns running progress immediately and can cancel before syncing an in-flight page', async () => {
    let finish!: (value: any) => void
    mocks.invoke.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const mobile = await import('./mobileMailSync')
    const started = await mobile.fetchAllMobileMailboxes()
    expect(started.data.status).toBe('running')
    await vi.waitFor(() => expect(mocks.invoke).toHaveBeenCalledOnce())
    mobile.cancelMobileCollection()
    finish({ emails: [{ message_id: 'cancelled-page' }], cursor: null })
    await vi.waitFor(() => expect(mobile.mobileCollectionStatus().data.status).toBe('cancelled'))
    expect(mocks.post).not.toHaveBeenCalled()
  })
})
