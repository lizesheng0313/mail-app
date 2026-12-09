import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ post: vi.fn(), invoke: vi.fn() }))
vi.mock('./api', () => ({ default: { post: mocks.post } }))
vi.mock('./clientPlatform', () => ({ isAndroidApp: () => true }))
vi.mock('./mobileBridge', () => ({ invokeMobile: mocks.invoke }))

const installation = { installation_id: '11111111-1111-4111-8111-111111111111',
  installation_secret: 'a'.repeat(43), version: '0.2.0' }

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  localStorage.clear()
  mocks.invoke.mockResolvedValue(installation)
})
afterEach(() => { vi.useRealTimers() })

describe('automatic App identity', () => {
  it('opens one shared guest session and persists only the display identity', async () => {
    mocks.post.mockResolvedValue({ code: 0, data: { access_token: 'guest-session', is_guest: true,
      has_bound_account: false, installation_id: installation.installation_id } })
    const mobile = await import('./mobileSession')
    await Promise.all([mobile.openMobileSession(), mobile.openMobileSession()])
    expect(mocks.invoke).toHaveBeenCalledOnce()
    expect(mocks.post).toHaveBeenCalledOnce()
    expect(mocks.post.mock.calls[0][2].skipAuth).toBe(true)
    expect(localStorage.getItem('token')).toBe('guest-session')
    expect(localStorage.getItem('app_is_guest')).toBe('true')
    expect(localStorage.getItem('browser_instance_id')).toBe(installation.installation_id)
    expect(JSON.stringify(localStorage)).not.toContain(installation.installation_secret)
  })

  it('binds only with the newly verified account token and retains guest selection on failure', async () => {
    localStorage.setItem('token', 'guest-session')
    localStorage.setItem('app_is_guest', 'true')
    mocks.post.mockResolvedValueOnce({ code: 1, message: '绑定失败' })
    const mobile = await import('./mobileSession')
    await expect(mobile.bindMobileAccount('verified-existing-account')).rejects.toThrow('绑定失败')
    expect(localStorage.getItem('token')).toBe('guest-session')
    expect(localStorage.getItem('app_is_guest')).toBe('true')
    expect(mocks.post.mock.calls[0][2]).toMatchObject({
      skipAuth: true, headers: { Authorization: 'Bearer verified-existing-account' },
    })
    mocks.post.mockResolvedValueOnce({ code: 0 })
    await mobile.bindMobileAccount('verified-existing-account')
    expect(localStorage.getItem('app_is_guest')).toBe('false')
    expect(localStorage.getItem('app_has_bound')).toBe('true')
  })

  it('does not replace a usable session after an initialization failure', async () => {
    localStorage.setItem('token', 'previous-session')
    mocks.post.mockRejectedValue(new Error('offline'))
    const mobile = await import('./mobileSession')
    await expect(mobile.openMobileSession()).rejects.toThrow('offline')
    expect(localStorage.getItem('token')).toBe('previous-session')
  })

  it('stops active heartbeats while the native app is backgrounded', async () => {
    vi.useFakeTimers()
    mocks.post.mockResolvedValue({ code: 0 })
    const mobile = await import('./mobileSession')
    const stop = mobile.startMobileHeartbeat()
    window.dispatchEvent(new CustomEvent('app-lifecycle', { detail: { foreground: false } }))
    await vi.advanceTimersByTimeAsync(180000)
    expect(mocks.post).toHaveBeenCalledOnce()
    expect(mocks.post.mock.calls[0][1].foreground).toBe(false)
    window.dispatchEvent(new CustomEvent('app-lifecycle', { detail: { foreground: true } }))
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.post.mock.calls[1][1].foreground).toBe(true)
    stop()
    await vi.advanceTimersByTimeAsync(180000)
    expect(mocks.post).toHaveBeenCalledTimes(2)
  })
})
