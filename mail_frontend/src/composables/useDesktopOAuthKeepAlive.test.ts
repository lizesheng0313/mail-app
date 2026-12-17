import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'

const mocks = vi.hoisted(() => ({ accounts: vi.fn(), token: vi.fn(), status: vi.fn(), invoke: vi.fn() }))
vi.mock('@/api/batchLogin', () => ({ batchLoginAPI: { getAllAccounts: mocks.accounts, getOAuth2AccessToken: mocks.token, updateMailboxStatus: mocks.status } }))
vi.mock('@/api/mailboxProxy', () => ({ default: {} }))
vi.mock('@/services/api', () => ({ isTauri: () => true, getServerUrl: () => 'https://api.test/v1' }))
vi.mock('@/services/realtimeClient', () => ({ subscribeRealtime: () => () => {} }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))

import { useDesktopOAuthKeepAlive } from './useDesktopOAuthKeepAlive'
import { getDesktopMailboxAccounts, invalidateDesktopMailboxes, stopDesktopMailboxCache } from '@/services/desktopMailboxCache'

let app: ReturnType<typeof createApp>
let service: ReturnType<typeof useDesktopOAuthKeepAlive>
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  localStorage.setItem('token', 'session-test')
  mocks.accounts.mockResolvedValue({ code: 0, data: { accounts: [{ id: 1, auth_type: 'oauth2', status: 'active' }] } })
  mocks.token.mockImplementation(async () => ({ code: 0, data: { access_token: 'access', expires_at: Date.now() + 3600000, refresh_before_at: Date.now() + 3300000, should_cache: true } }))
  app = createApp(defineComponent({ setup() { service = useDesktopOAuthKeepAlive(); return () => h('div') } }))
  app.mount(document.createElement('div'))
})
afterEach(() => { app.unmount(); stopDesktopMailboxCache(); localStorage.clear(); vi.useRealTimers() })

it('shares accounts with collection and checks tokens at expiry instead of every five minutes', async () => {
  await Promise.all([service.start(), getDesktopMailboxAccounts()])
  await vi.advanceTimersByTimeAsync(30 * 60000)
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(1)
  expect(mocks.accounts).toHaveBeenCalledTimes(1)
  expect(mocks.token).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(25 * 60000)
  await vi.waitFor(() => expect(mocks.token).toHaveBeenCalledTimes(2))
  expect(mocks.accounts).toHaveBeenCalledTimes(1)
})

it('keeps mailbox connection failures separate from expired authorization', async () => {
  const account = { auth_type: 'oauth2', oauth_provider: 'microsoft', status: 'failed' }
  mocks.accounts.mockResolvedValue({ code: 0, data: { accounts: [
    { ...account, id: 1, error_message: 'IMAP OAuth2 认证失败: 微软 OAuth 已认证，但 Outlook IMAP 没有连接到邮箱。' },
    { ...account, id: 2, error_message: '微软已授权，但 Outlook IMAP 未连接到邮箱。' },
    { ...account, id: 3, error_message: '微软邮箱授权已失效，请重新授权' }
  ] } })
  await service.start()
  expect(mocks.status).toHaveBeenCalledExactlyOnceWith(3, 'active')
  expect(mocks.invoke).not.toHaveBeenCalled()
})

it('backs off failed renewal without repeatedly fetching the mailbox list', async () => {
  mocks.token.mockRejectedValue(new Error('offline'))
  await service.start()
  await vi.advanceTimersByTimeAsync(4 * 60000)
  expect(mocks.token).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(60000)
  await vi.waitFor(() => expect(mocks.token).toHaveBeenCalledTimes(2))
  expect(mocks.accounts).toHaveBeenCalledTimes(1)
})

it('has no periodic account request when there are no OAuth mailboxes', async () => {
  mocks.accounts.mockResolvedValue({ code: 0, data: { accounts: [] } })
  await service.start()
  await vi.advanceTimersByTimeAsync(60 * 60000)
  expect(mocks.accounts).toHaveBeenCalledTimes(1)
  expect(mocks.token).not.toHaveBeenCalled()
})

it('restarts renewal with changed configuration without recovering stale credentials', async () => {
  const account = { id: 1, auth_type: 'oauth2', status: 'active', password: 'old-password' }
  mocks.accounts.mockResolvedValue({ code: 0, data: { accounts: [account] } })
  let reject!: (error: Error) => void
  mocks.token.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
  const starting = service.start()
  await vi.waitFor(() => expect(mocks.token).toHaveBeenCalledTimes(1))
  mocks.accounts.mockResolvedValue({ code: 0, data: { accounts: [{ ...account, password: 'new-password' }] } })
  invalidateDesktopMailboxes({ resource: 'accounts', mailbox_id: 1 })
  // The change timer fires while the old renewal is still in flight.
  await vi.advanceTimersByTimeAsync(300)
  reject(new Error('邮箱授权配置已变化，请重试'))
  await starting
  expect(mocks.invoke).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(300)
  await vi.waitFor(() => expect(mocks.token).toHaveBeenCalledTimes(2))
  expect(mocks.accounts).toHaveBeenCalledTimes(2)
})

it('does not mark a previous session mailbox after delayed native recovery fails', async () => {
  mocks.accounts.mockResolvedValue({ code: 0, data: { accounts: [{ id: 1, auth_type: 'oauth2', password: 'password' }] } })
  mocks.token.mockRejectedValueOnce(new Error('refresh_token 失效'))
  let reject!: (error: Error) => void
  mocks.invoke.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
  const starting = service.start()
  await vi.waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1))
  service.stop()
  localStorage.setItem('token', 'new-session')
  reject(new Error('__AUTO_RECOVERY_LIMIT__::自动恢复次数已达上限'))
  await starting
  expect(mocks.status).not.toHaveBeenCalled()
})
