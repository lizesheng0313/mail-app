import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getAllAccounts: vi.fn(),
  fetchRelay: vi.fn(),
  getRuntimeProxy: vi.fn(),
  invoke: vi.fn(),
  listen: vi.fn(),
  listener: null as null | ((event: any) => void)
}))

vi.mock('@/api/batchLogin', () => ({
  batchLoginAPI: {
    getAllAccounts: mocks.getAllAccounts,
    fetchExternalMailboxOnline: mocks.fetchRelay
  }
}))
vi.mock('@/api/mailboxProxy', () => ({
  default: { getRuntimeProxy: mocks.getRuntimeProxy }
}))
vi.mock('@/services/api', () => ({
  getServerUrl: () => 'http://localhost:8088/mail-api/v1',
  isTauri: () => true
}))
vi.mock('@/services/desktopOAuthMailbox', () => ({
  getDesktopOAuthAccessToken: vi.fn(),
  runDesktopOAuthMailboxAction: vi.fn()
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: mocks.listen }))

import { getDesktopMailboxAccounts, invalidateDesktopMailboxes, stopDesktopMailboxCache } from './desktopMailboxCache'
import { desktopExternalMailSync, mailboxSyncMode } from './desktopExternalMailSync'
import { invokeDesktopMailboxFetch } from './mailboxCollection'
import { getDesktopOAuthAccessToken, runDesktopOAuthMailboxAction } from './desktopOAuthMailbox'

const emit = (mailboxId: number, generation: number, status: string) => {
  mocks.listener?.({ payload: { mailboxId, generation, status } })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.setItem('token', 'local-test-token')
  mocks.listener = null
  mocks.listen.mockImplementation(async (_name, callback) => {
    mocks.listener = callback
    return () => { mocks.listener = null }
  })
  mocks.getRuntimeProxy.mockResolvedValue({ code: 0, data: { runtime_proxy: null } })
  mocks.invoke.mockImplementation(async (command) => {
    if (command === 'start_imap_watch') return 7
    if (command === 'fetch_emails') return { count: 2 }
    return undefined
  })
  mocks.fetchRelay.mockResolvedValue({ code: 0, data: { new_email_count: 1 } })
  vi.mocked(getDesktopOAuthAccessToken).mockImplementation(async id => ({
    email: `fixture${id}@example.test`, access_token: 'synthetic', imap_host: 'imap.example.test', imap_port: 993
  }))
  vi.mocked(runDesktopOAuthMailboxAction).mockImplementation(async (id, action) =>
    action(await getDesktopOAuthAccessToken(id)))
})

afterEach(async () => {
  await desktopExternalMailSync.stop()
  stopDesktopMailboxCache()
  vi.useRealTimers()
  localStorage.clear()
})

describe('desktop external mail sync', () => {
  it('tries local IMAP for ten failed server inboxes without accepting disabled, deleted or Graph accounts', async () => {
    vi.useFakeTimers()
    const failed = Array.from({ length: 10 }, (_, index) => ({
      id: index + 1, email: `fixture${index + 1}@example.test`, auth_type: 'oauth2',
      oauth_provider: 'microsoft', protocol: 'imap', imap_host: 'imap.example.test', status: 'failed'
    }))
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      ...failed,
      { ...failed[0], id: 11, status: 'disabled' },
      { ...failed[0], id: 12, status: 'deleted' },
      { ...failed[0], id: 13, protocol: 'graph' }
    ] } })
    await desktopExternalMailSync.start(42)
    await vi.advanceTimersByTimeAsync(0)
    const watched = mocks.invoke.mock.calls.filter(([command]) => command === 'start_imap_watch')
    expect(watched.map(([, args]) => args.mailboxId)).toEqual(failed.map(account => account.id))
    expect((await getDesktopMailboxAccounts()).slice(0, 10).every(account => account.status === 'failed')).toBe(true)
    for (const account of failed) emit(account.id, 7, 'ready')
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(10)
    expect((await getDesktopMailboxAccounts()).slice(0, 10).every(account => account.status === 'active')).toBe(true)
    expect(mocks.fetchRelay).not.toHaveBeenCalled()
  })

  it('uploads status after a real successful empty local inbox and stops forcing it once recovered', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [{
      id: 1, email: 'fixture@example.test', auth_type: 'oauth2', protocol: 'imap', status: 'failed'
    }] } })
    mocks.invoke.mockResolvedValue({ count: 0 })
    await desktopExternalMailSync.start(42)
    expect(mocks.invoke).toHaveBeenCalledWith('fetch_emails', expect.objectContaining({
      mailboxId: 1, authType: 'oauth2', forceStatusSync: true
    }))
    expect((await getDesktopMailboxAccounts())[0].status).toBe('active')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(mocks.invoke).toHaveBeenLastCalledWith('fetch_emails', expect.objectContaining({ forceStatusSync: false }))
    expect(mocks.fetchRelay).not.toHaveBeenCalled()
  })

  it('retains a failed local inbox and respects the regular interval after authentication rejection', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [{
      id: 1, email: 'fixture@example.test', auth_type: 'oauth2', protocol: 'imap', status: 'failed'
    }] } })
    mocks.invoke.mockRejectedValue({ message: 'authentication failed', failure_kind: 'auth' })
    await desktopExternalMailSync.start(42)
    expect(mocks.invoke).toHaveBeenCalledTimes(1)
    expect((await getDesktopMailboxAccounts())[0].status).toBe('failed')
    await vi.advanceTimersByTimeAsync(59_999)
    expect(mocks.invoke).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.invoke).toHaveBeenCalledTimes(2)
    expect((await getDesktopMailboxAccounts())[0].status).toBe('failed')
  })

  it('does not run a second IMAP or relay collector for Graph mailboxes', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 7, protocol: 'graph', auth_type: 'oauth2', imap_host: 'imap.example', status: 'active' },
    ] } })
    await desktopExternalMailSync.start(42)
    await vi.advanceTimersByTimeAsync(120000)
    expect(mocks.invoke.mock.calls.filter(([command]) => ['start_imap_watch', 'fetch_emails'].includes(command))).toHaveLength(0)
    expect(mocks.fetchRelay).not.toHaveBeenCalled()
  })
  it('keeps POP3 deadlines and IMAP connections unchanged across window switches', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 1, email: 'imap@test.local', protocol: 'imap', imap_host: 'imap.test', status: 'active' },
      { id: 2, email: 'pop@test.local', protocol: 'pop3', status: 'active' },
    ] } })
    await desktopExternalMailSync.start(42)
    emit(1, 7, 'ready')
    await vi.advanceTimersByTimeAsync(0)
    const before = mocks.invoke.mock.calls.length
    await vi.advanceTimersByTimeAsync(59000)
    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(1)
    }
    expect(mocks.invoke).toHaveBeenCalledTimes(before)
    expect(mocks.getAllAccounts).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(995)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(3)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'start_imap_watch')).toHaveLength(1)
  })
  it('selects IDLE only for locally connected IMAP and bounds the connections', () => {
    expect(mailboxSyncMode({ id: 1, email: 'a@test', protocol: 'imap', imap_host: 'imap.test' }, true)).toBe('idle')
    expect(mailboxSyncMode({ id: 1, email: 'a@test', protocol: 'imap', imap_host: 'imap.test' }, false)).toBe('interval')
    expect(mailboxSyncMode({ id: 2, email: 'b@test', protocol: 'pop3' }, true)).toBe('interval')
    expect(mailboxSyncMode({ id: 3, email: 'c@test', protocol: 'pop3', relay_fetch_enabled: true }, true)).toBe('relay')
  })

  it('starts an IMAP watcher and fetches only after ready or a new-mail notification', async () => {
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [{
      id: 1, email: 'imap@test.local', password: 'secret', protocol: 'imap',
      imap_host: 'imap.test.local', imap_port: 993, status: 'active'
    }] } })
    const synced = vi.fn()
    window.addEventListener('external-mailbox-synced', synced)
    try {
      await desktopExternalMailSync.start(42)
      await vi.waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith('start_imap_watch', expect.objectContaining({ mailboxId: 1 })))
      expect(mocks.invoke.mock.calls.some(([command]) => command === 'fetch_emails')).toBe(false)
      emit(1, 7, 'ready')
      await vi.waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith('fetch_emails', expect.objectContaining({ protocol: 'imap', mailboxId: 1 })))
      expect(synced).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('external-mailbox-synced', synced)
    }
  })

  it('checks POP3 on startup and falls back when IDLE is unsupported', async () => {
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 2, email: 'pop@test.local', password: 'secret', protocol: 'pop3', pop3_host: 'pop.test.local', pop3_port: 995, status: 'active' },
      { id: 3, email: 'imap@test.local', password: 'secret', protocol: 'imap', imap_host: 'imap.test.local', imap_port: 993, status: 'active' }
    ] } })
    await desktopExternalMailSync.start(42)
    expect(mocks.invoke).toHaveBeenCalledWith('fetch_emails', expect.objectContaining({ mailboxId: 2, protocol: 'pop3' }))
    emit(3, 7, 'unsupported')
    await vi.waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith('fetch_emails', expect.objectContaining({ mailboxId: 3, protocol: 'imap' })))
    await desktopExternalMailSync.stop()
    expect(mocks.invoke).toHaveBeenCalledWith('stop_all_imap_watches')
  })

  it('falls back after thirty seconds when an IMAP watcher never becomes ready', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 1, email: 'imap@test.local', protocol: 'imap', imap_host: 'imap.test', status: 'active' }
    ] } })
    await desktopExternalMailSync.start(42)
    await vi.advanceTimersByTimeAsync(29999)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(60000)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(2)
  })

  it('collects immediately after IDLE disconnects and removes polling when the watcher recovers', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 1, email: 'imap@test.local', protocol: 'imap', imap_host: 'imap.test', status: 'active' }
    ] } })
    await desktopExternalMailSync.start(42)
    emit(1, 7, 'ready')
    await vi.advanceTimersByTimeAsync(0)
    emit(1, 7, 'disconnected')
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(30000)
    emit(1, 7, 'ready')
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(60000)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(3)
  })

  it('collects immediately when creating the watcher fails instead of waiting through reconnect backoff', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 1, email: 'imap@test.local', protocol: 'imap', imap_host: 'imap.test', status: 'active' }
    ] } })
    mocks.invoke.mockImplementation(async command => {
      if (command === 'start_imap_watch') throw new Error('connection refused')
      if (command === 'fetch_emails') return { count: 1 }
    })
    await desktopExternalMailSync.start(42)
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(1)
  })

  it('drains a full native batch after one IDLE event even when the server deduplicates it', async () => {
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [{
      id: 1, email: 'imap@test.local', protocol: 'imap', status: 'active'
    }] } })
    let collections = 0
    mocks.invoke.mockImplementation(async command => {
      if (command === 'start_imap_watch') return 7
      if (command === 'fetch_emails') {
        collections++
        return collections === 1 ? { count: 0, has_more: true } : { count: 5, has_more: false }
      }
    })
    await desktopExternalMailSync.start(42)
    emit(1, 7, 'changed')
    await vi.waitFor(() => expect(collections).toBe(2))
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(collections).toBe(2)
    expect(mocks.getAllAccounts).toHaveBeenCalledTimes(1)
    expect(mocks.getRuntimeProxy).toHaveBeenCalledTimes(1)
  })

  it('checks POP3 again every minute while the desktop session stays open', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [{
      id: 2, email: 'pop@test.local', password: 'secret', protocol: 'pop3',
      pop3_host: 'pop.test.local', pop3_port: 995, status: 'active'
    }] } })
    await desktopExternalMailSync.start(42)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(60 * 1000)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(2)
    expect(mocks.getAllAccounts).toHaveBeenCalledTimes(1)
    expect(mocks.getRuntimeProxy).toHaveBeenCalledTimes(1)
  })

  it('limits simultaneous fetches when many IMAP accounts become ready together', async () => {
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [1, 2, 3, 4].map((id) => ({
      id, email: `imap${id}@test.local`, password: 'secret', protocol: 'imap',
      imap_host: 'imap.test.local', imap_port: 993, status: 'active'
    })) } })
    const releases: Array<(result: { count: number }) => void> = []
    mocks.invoke.mockImplementation(async (command) => {
      if (command === 'start_imap_watch') return 7
      if (command === 'fetch_emails') return await new Promise((resolve) => releases.push(resolve))
      return undefined
    })
    await desktopExternalMailSync.start(42)
    await vi.waitFor(() => expect(mocks.invoke.mock.calls.filter(([command]) => command === 'start_imap_watch')).toHaveLength(4))
    for (const id of [1, 2, 3, 4]) emit(id, 7, 'ready')
    await vi.waitFor(() => expect(releases).toHaveLength(3))
    releases[0]({ count: 0 })
    await vi.waitFor(() => expect(releases).toHaveLength(4))
    releases.slice(1).forEach((release) => release({ count: 0 }))
  })

  it.each(['SELECT Unsafe Login.', '邮箱未开启 IMAP 服务', '邮箱未开启 POP3 服务'])(
    'waits for the normal check after a provider rejection (%s)', async (message) => {
      vi.useFakeTimers()
      mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
        { id: 1, email: 'fixture@163.com', protocol: 'pop3', status: 'active' }
      ] } })
      mocks.invoke.mockRejectedValueOnce({ message, failure_kind: 'mailbox' })
      await desktopExternalMailSync.start(42)
      await vi.advanceTimersByTimeAsync(59999)
      expect(mocks.invoke).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(mocks.invoke).toHaveBeenCalledTimes(2)
    }
  )

  it('keeps the regular schedule without rapid retries when Outlook cannot connect the inbox', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 1, email: 'owner@outlook.com', auth_type: 'oauth2', relay_fetch_enabled: true, status: 'active' }
    ] } })
    mocks.fetchRelay.mockResolvedValueOnce({ code: 1, message: '微软已授权，但 Outlook IMAP 未连接到邮箱。' })
    await desktopExternalMailSync.start(42)
    await vi.advanceTimersByTimeAsync(59999)
    expect(mocks.fetchRelay).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.fetchRelay).toHaveBeenCalledTimes(2)
  })

  it('uses one schedule for foreground relay mail and one-minute fallback collection', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 1, email: 'relay@189.cn', relay_fetch_enabled: true, status: 'active' },
      { id: 2, email: 'pop@test.local', protocol: 'pop3', status: 'active' }
    ] } })
    await desktopExternalMailSync.start(42)
    desktopExternalMailSync.setRelayForeground(1)
    await vi.advanceTimersByTimeAsync(304000)
    expect(mocks.fetchRelay).toHaveBeenCalledTimes(39) // Initial collection plus 38 eight-second checks.
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(6)
    expect(mocks.getAllAccounts).toHaveBeenCalledTimes(1)
    desktopExternalMailSync.setRelayForeground(0)
    await vi.advanceTimersByTimeAsync(59999)
    expect(mocks.fetchRelay).toHaveBeenCalledTimes(39)
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.fetchRelay).toHaveBeenCalledTimes(40)
  })

  it('ends foreground relay checks after ten minutes and stops all work on logout', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 1, email: 'relay@189.cn', relay_fetch_enabled: true, status: 'active' }
    ] } })
    await desktopExternalMailSync.start(42)
    desktopExternalMailSync.setRelayForeground(1)
    await vi.advanceTimersByTimeAsync(600000)
    expect(mocks.fetchRelay).toHaveBeenCalledTimes(75)
    await desktopExternalMailSync.stop()
    await vi.advanceTimersByTimeAsync(3600000)
    expect(mocks.fetchRelay).toHaveBeenCalledTimes(75)
  })

  it('counts a manual collection toward the next scheduled check', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 2, email: 'pop@test.local', protocol: 'pop3', status: 'active' }
    ] } })
    await desktopExternalMailSync.start(42)
    await vi.advanceTimersByTimeAsync(59000)
    await invokeDesktopMailboxFetch(mocks.invoke, {
      mailboxId: 2, token: 'local-test-token', serverUrl: 'http://localhost:8088/mail-api/v1'
    })
    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(59000)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'fetch_emails')).toHaveLength(3)
  })

  it('retries failed uploads without repeatedly querying account or proxy configuration', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [{ id: 2, email: 'pop@test', protocol: 'pop3', status: 'active' }] } })
    let attempts = 0
    mocks.invoke.mockImplementation(async command => {
      if (command !== 'fetch_emails') return
      if (++attempts === 1) throw { message: '本地收取成功，但同步到服务器失败', failure_kind: 'network' }
      return { count: 0 }
    })
    await desktopExternalMailSync.start(42)
    expect(attempts).toBe(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(attempts).toBe(2)
    await vi.advanceTimersByTimeAsync(10000)
    expect(attempts).toBe(2)
    expect(mocks.getAllAccounts).toHaveBeenCalledTimes(1)
    expect(mocks.getRuntimeProxy).toHaveBeenCalledTimes(1)
  })

  it('uses changed credentials on the next fetch after a configuration push', async () => {
    const account = { id: 2, email: 'pop@test', protocol: 'pop3', password: 'old', status: 'active' }
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [account] } })
    await desktopExternalMailSync.start(42)
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [{ ...account, password: 'new' }] } })
    invalidateDesktopMailboxes({ resource: 'accounts', mailbox_id: 2 })
    await vi.waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith('fetch_emails', expect.objectContaining({ password: 'new' })))
    expect(mocks.getAllAccounts).toHaveBeenCalledTimes(2)
  })

  it('does not let repeated IDLE events bypass failed upload backoff', async () => {
    vi.useFakeTimers()
    mocks.getAllAccounts.mockResolvedValue({ code: 0, data: { accounts: [{
      id: 1, email: 'imap@test', protocol: 'imap', imap_host: 'imap.test', status: 'active'
    }] } })
    let reject!: (error: unknown) => void
    let attempts = 0
    mocks.invoke.mockImplementation(async command => {
      if (command === 'start_imap_watch') return 7
      if (command === 'fetch_emails' && ++attempts === 1) return new Promise((_resolve, fail) => { reject = fail })
      return { count: 0 }
    })
    await desktopExternalMailSync.start(42)
    await vi.advanceTimersByTimeAsync(0)
    emit(1, 7, 'ready')
    await vi.advanceTimersByTimeAsync(0)
    for (let i = 0; i < 20; i++) emit(1, 7, 'changed')
    reject({ message: '本地收取成功，但同步到服务器失败', failure_kind: 'network' })
    await vi.advanceTimersByTimeAsync(0)
    expect(attempts).toBe(1)
    for (let i = 0; i < 20; i++) emit(1, 7, 'changed')
    await vi.advanceTimersByTimeAsync(4999)
    expect(attempts).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(attempts).toBe(2)
  })
})
