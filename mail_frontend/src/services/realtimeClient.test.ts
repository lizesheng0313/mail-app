import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ io: vi.fn(), bridge: vi.fn(), modes: vi.fn(), bind: vi.fn(), unbind: vi.fn(), unauthorized: vi.fn() }))
vi.mock('socket.io-client', () => ({ io: mocks.io }))
vi.mock('./desktopWorkflowBrowser', () => ({ bindDesktopBrowser: mocks.bind, hasDesktopBridge: mocks.bridge, desktopBrowserModes: mocks.modes }))
vi.mock('./desktopWorkflowFiles', () => ({ bindDesktopFiles: vi.fn() }))
vi.mock('@/services/api', () => ({ getApiBaseURL: () => '/mail-api/v1', handleSessionUnauthorized: mocks.unauthorized }))
import { ensureDesktopBrowser, registerRealtimeScope, setRealtimeIdentity, stopRealtime, subscribeRealtime } from './realtimeClient'

const cleanups: Array<() => void> = []
const settle = async () => { for (let i = 0; i < 15; i++) await Promise.resolve() }
let sockets: any[]
let response: any
const head = (seq = 0) => ({ 'user:1': { stream: 'stream-1', seq } })
const packet = (seq: number, payload: any = {}) => ({
  epoch: 'boot', scope: 'user:1', stream: 'stream-1', seq, event: 'chat_state_changed', payload,
})

beforeEach(() => {
  stopRealtime()
  vi.useFakeTimers()
  mocks.io.mockReset()
  mocks.bridge.mockReset().mockResolvedValue(true)
  mocks.modes.mockReset().mockResolvedValue(['embedded', 'external'])
  mocks.bind.mockReset().mockReturnValue(mocks.unbind)
  sockets = []
  response = { ok: true, epoch: 'boot', reset: true, heads: head(), events: [] }
  mocks.io.mockImplementation(() => {
    const handlers: Record<string, (...args: any[]) => void> = {}
    const next: any = {
      connected: false, handlers,
      on: (event: string, callback: any) => { handlers[event] = callback },
      timeout: () => next,
      emitWithAck: vi.fn(async () => response), emit: vi.fn(),
      removeAllListeners: vi.fn(() => Object.keys(handlers).forEach(key => delete handlers[key])),
      disconnect: vi.fn(() => { next.connected = false }),
    }
    sockets.push(next)
    return next
  })
})
afterEach(() => { cleanups.splice(0).forEach(stop => stop()); stopRealtime(); vi.unstubAllGlobals(); vi.useRealTimers() })

async function connect() {
  setRealtimeIdentity('token', 1)
  const socket = sockets[sockets.length - 1]
  socket.connected = true
  socket.handlers.connect()
  await settle()
  response = { ...response, reset: false }
  return socket
}

describe('shared application realtime transport', () => {
  it('does not register a browser without the native bridge and can recover when it is ready', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {})
    mocks.bridge.mockResolvedValue(false)
    const socket = await connect()
    expect(await ensureDesktopBrowser()).toBe('offline')
    expect(mocks.bind).not.toHaveBeenCalled()
    expect(socket.emitWithAck).not.toHaveBeenCalledWith('desktop_browser_register', expect.anything())
    mocks.bridge.mockResolvedValue(true)
    expect(await ensureDesktopBrowser()).toBe('ready')
    expect(mocks.bind).toHaveBeenCalledOnce()
  })

  it('does not reuse a registration after a device or login changes', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {})
    const first = await connect()
    expect(await ensureDesktopBrowser()).toBe('ready')
    const firstActive = mocks.bind.mock.calls[0][2]
    localStorage.setItem('workflow_browser_device', 'b'.repeat(32))
    expect(await ensureDesktopBrowser()).toBe('ready')
    expect(firstActive()).toBe(false)
    expect(first.emitWithAck).toHaveBeenLastCalledWith('desktop_browser_register', { device: 'b'.repeat(32), browser_modes: ['embedded', 'external'] })
    setRealtimeIdentity('another-login', 1)
    expect(await ensureDesktopBrowser()).toBe('offline')
    expect(first.disconnect).toHaveBeenCalledOnce()
    localStorage.removeItem('workflow_browser_device')
  })

  it('waits for the registration acknowledgement and retries only registration after a timeout', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {})
    setRealtimeIdentity('token', 17)
    const socket = sockets[0]
    socket.connected = true
    let fail!: () => void
    const registration = new Promise((_, reject) => { fail = () => reject(new Error('timeout')) })
    socket.emitWithAck.mockResolvedValueOnce(response).mockReturnValueOnce(registration)
    socket.handlers.connect()
    const waiting = ensureDesktopBrowser()
    await vi.dynamicImportSettled()
    expect(socket.emitWithAck).toHaveBeenCalledTimes(2)
    expect(socket.emitWithAck).toHaveBeenLastCalledWith('desktop_browser_register', { device: expect.stringMatching(/^[a-f0-9]{32}$/), browser_modes: ['embedded', 'external'] })
    fail()
    expect(await waiting).toBe('offline')
    socket.emitWithAck.mockResolvedValueOnce({ ok: true })
    expect(await ensureDesktopBrowser()).toBe('ready')
    expect(await ensureDesktopBrowser()).toBe('ready')
    expect(socket.emitWithAck).toHaveBeenCalledTimes(3)
    expect(mocks.bind).toHaveBeenCalledOnce()
  })

  it('reports a desktop login rejection even when the socket acknowledges successfully', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {})
    setRealtimeIdentity('token', 17)
    const socket = sockets[0]
    socket.connected = true
    socket.emitWithAck.mockResolvedValueOnce(response)
      .mockResolvedValueOnce({ ok: false, code: 'DESKTOP_LOGIN_REQUIRED' })
      .mockResolvedValueOnce({ ok: false, error: '需要登录桌面端' })
    socket.handlers.connect()
    expect(await ensureDesktopBrowser()).toBe('loginRequired')
    expect(await ensureDesktopBrowser()).toBe('loginRequired')
    expect(mocks.bind).toHaveBeenCalledOnce()
  })

  it('ignores a late acknowledgement from a previous connection on the same socket', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {})
    setRealtimeIdentity('token', 17)
    const socket = sockets[0]
    socket.connected = true
    let finish!: (value: any) => void
    socket.emitWithAck.mockResolvedValueOnce(response).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    socket.handlers.connect()
    const stale = ensureDesktopBrowser()
    await vi.dynamicImportSettled()
    const wasActive = mocks.bind.mock.calls[0][2]
    socket.connected = false
    socket.handlers.disconnect('transport close')
    expect(await ensureDesktopBrowser()).toBe('offline')
    socket.connected = true
    socket.handlers.connect()
    expect(wasActive()).toBe(false)
    expect(await ensureDesktopBrowser()).toBe('ready')
    finish({ ok: true })
    expect(await stale).toBe('offline')
    expect(mocks.bind).toHaveBeenCalledTimes(2)
  })

  it('registers the desktop when the profile arrives after the socket connects', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', {})
    setRealtimeIdentity('token', 0)
    const first = sockets[0]
    first.connected = true
    first.handlers.connect()
    await vi.dynamicImportSettled()
    expect(mocks.bind).not.toHaveBeenCalled()

    setRealtimeIdentity('token', 321)
    expect(first.disconnect).toHaveBeenCalledOnce()
    const current = sockets[1]
    current.connected = true
    current.handlers.connect()
    await vi.dynamicImportSettled()
    expect(mocks.bind).toHaveBeenCalledWith(current, 321, expect.any(Function))
    const active = mocks.bind.mock.calls[0][2]
    expect(active()).toBe(true)
    setRealtimeIdentity('token', 321)
    await vi.dynamicImportSettled()
    expect(mocks.io).toHaveBeenCalledTimes(2)
    expect(mocks.bind).toHaveBeenCalledOnce()
    setRealtimeIdentity('', 0)
    expect(active()).toBe(false)
  })

  it('keeps web transport unchanged when the user profile loads', async () => {
    setRealtimeIdentity('token', 0)
    await connect()
    expect(await ensureDesktopBrowser()).toBe('offline')
    expect(mocks.io).toHaveBeenCalledOnce()
    expect(mocks.bind).not.toHaveBeenCalled()
  })

  it('keeps unrelated business events out of the transport, including on reconnect', async () => {
    const refresh = vi.fn()
    cleanups.push(subscribeRealtime(['payment_changed', 'mailbox_config_changed', 'presence_changed', 'login_changed', 'external_mail_fetch_event', 'email_reach_event'], refresh, undefined, { immediate: true }))
    const socket = await connect()
    socket.handlers.realtime_event({ ...packet(1), event: 'mail_changed' })
    socket.handlers.connect()
    await settle()
    expect(refresh).not.toHaveBeenCalled()
  })


  it('refreshes new mail immediately, deduplicates replay, and catches up after reconnect', async () => {
    const refresh = vi.fn()
    cleanups.push(subscribeRealtime(['mail_changed'], refresh))
    const socket = await connect()
    refresh.mockClear()
    const delivery = { ...packet(1), event: 'mail_changed', payload: { type: 'email.received', mailbox_type: 'system', mailbox_id: 7, email_id: 99 } }
    socket.handlers.realtime_event(delivery)
    socket.handlers.realtime_event(delivery)
    await settle()
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenLastCalledWith(delivery.payload, 'mail_changed')
    socket.handlers.connect()
    await settle()
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(refresh).toHaveBeenLastCalledWith(undefined, 'realtime_reset')
    const count = refresh.mock.calls.length
    await vi.advanceTimersByTimeAsync(60000)
    expect(refresh).toHaveBeenCalledTimes(count)
  })

  it('does not reset views or check cursors when switching windows', async () => {
    const refresh = vi.fn()
    cleanups.push(subscribeRealtime(['chat_state_changed'], refresh))
    const socket = await connect()
    refresh.mockClear()
    socket.emitWithAck.mockClear()
    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      await settle()
    }
    expect(refresh).not.toHaveBeenCalled()
    expect(socket.emitWithAck).not.toHaveBeenCalled()
    expect(socket.disconnect).not.toHaveBeenCalled()
  })
  it('shares one live connection, and replaces it when authentication/capabilities change', async () => {
    const socket = await connect()
    setRealtimeIdentity('token', 1)
    cleanups.push(subscribeRealtime(['chat_state_changed'], vi.fn()))
    cleanups.push(subscribeRealtime(['account_state_changed'], vi.fn()))
    expect(mocks.io).toHaveBeenCalledTimes(1)
    cleanups.push(registerRealtimeScope('guest', { guest_chat_token: 'a'.repeat(64) }))
    expect(socket.disconnect).toHaveBeenCalledOnce()
    expect(mocks.io).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      auth: expect.objectContaining({ token: 'token', guest_chat_token: 'a'.repeat(64), realtime_version: 1 }),
    }))
    const old = sockets[sockets.length - 1]
    setRealtimeIdentity('', 0)
    expect(old.disconnect).toHaveBeenCalledOnce()
    expect(mocks.io).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      auth: expect.objectContaining({ token: '' }),
    }))
  })

  it('deduplicates notifications and replays gaps through the socket without idle list polling', async () => {
    const refresh = vi.fn()
    cleanups.push(subscribeRealtime(['chat_state_changed'], refresh))
    const socket = await connect()
    expect(refresh).toHaveBeenCalledTimes(1) // authoritative initial snapshot
    socket.handlers.realtime_event(packet(1, { id: 1 }))
    socket.handlers.realtime_event(packet(1, { id: 1 }))
    await settle()
    expect(refresh).toHaveBeenCalledTimes(2)
    response = { ok: true, epoch: 'boot', reset: false, heads: head(3), events: [packet(2), packet(3)] }
    socket.handlers.realtime_event(packet(3))
    await settle()
    expect(socket.emitWithAck).toHaveBeenLastCalledWith('realtime_sync', expect.objectContaining({
      cursors: { 'user:1': { stream: 'stream-1', seq: 1 } },
    }))
    const count = refresh.mock.calls.length
    response = { ...response, events: [] }
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect(refresh).toHaveBeenCalledTimes(count)
    socket.handlers.connect() // reconnect always checks authoritative state
    await settle()
    expect(refresh).toHaveBeenCalledTimes(count + 1)
  })

  it('retries failed snapshots without losing dirty state and cancels retries on unsubscribe', async () => {
    const refresh = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(true)
    const stop = subscribeRealtime(['chat_state_changed'], refresh)
    cleanups.push(stop)
    const socket = await connect()
    expect(refresh).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1400)
    expect(refresh).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2400)
    expect(refresh).toHaveBeenCalledTimes(3)
    refresh.mockResolvedValue(false)
    socket.handlers.realtime_event(packet(1))
    await settle()
    expect(refresh).toHaveBeenCalledTimes(4)
    stop()
    await vi.advanceTimersByTimeAsync(60000)
    expect(refresh).toHaveBeenCalledTimes(4)
  })

  it('requests a snapshot after a server restart and does not dispatch stale epochs', async () => {
    const refresh = vi.fn()
    cleanups.push(subscribeRealtime(['chat_state_changed'], refresh))
    const socket = await connect()
    response = { ok: true, epoch: 'new-boot', reset: true, heads: head(0), events: [] }
    socket.handlers.realtime_event({ ...packet(9), epoch: 'new-boot' })
    await settle()
    expect(refresh).toHaveBeenCalledTimes(2)
    response = { ...response, reset: false }
    socket.handlers.realtime_event({ ...packet(1), epoch: 'new-boot' })
    await settle()
    expect(refresh).toHaveBeenCalledTimes(3)
  })

  it('coalesces different changes into a snapshot and respects retry backoff under a flood', async () => {
    let finish!: (result?: unknown) => void
    const refresh = vi.fn(() => new Promise(resolve => { finish = resolve }))
    cleanups.push(subscribeRealtime(['chat_state_changed'], refresh))
    const socket = await connect()
    finish(true)
    await settle()
    socket.handlers.realtime_event(packet(1, { mailbox_type: 'system' }))
    socket.handlers.realtime_event(packet(2, { mailbox_type: 'hosted' }))
    socket.handlers.realtime_event(packet(3, { mailbox_type: 'external' }))
    finish(true)
    await settle()
    expect(refresh).toHaveBeenLastCalledWith(undefined, 'realtime_reset')
    finish(false)
    await settle()
    const count = refresh.mock.calls.length
    for (let seq = 4; seq < 40; seq++) socket.handlers.realtime_event(packet(seq))
    await settle()
    expect(refresh).toHaveBeenCalledTimes(count)
    await vi.advanceTimersByTimeAsync(1400)
    expect(refresh).toHaveBeenCalledTimes(count + 1)
    finish(true)
    await settle()
  })

  it('backs off cursor synchronization and clears authenticated state on server revocation', async () => {
    mocks.unauthorized.mockClear()
    const socket = await connect()
    response = { ok: false, retry_after_ms: 1000 }
    socket.handlers.realtime_event(packet(3))
    await settle()
    const calls = socket.emitWithAck.mock.calls.length
    for (let i = 0; i < 30; i++) socket.handlers.realtime_event(packet(3))
    await settle()
    expect(socket.emitWithAck).toHaveBeenCalledTimes(calls)
    response = { ok: true, epoch: 'boot', reset: false, heads: head(3), events: [packet(1), packet(2), packet(3)] }
    await vi.advanceTimersByTimeAsync(1000)
    expect(socket.emitWithAck).toHaveBeenCalledTimes(calls + 1)
    socket.handlers.disconnect('io server disconnect')
    expect(mocks.unauthorized).toHaveBeenCalledWith({ detail: '会话已失效' }, 'token')
  })

  it('replaces a stale connected transport immediately when the browser comes online', async () => {
    const old = await connect()
    window.dispatchEvent(new Event('online'))
    await settle()
    expect(old.disconnect).toHaveBeenCalledOnce()
    expect(mocks.io).toHaveBeenCalledTimes(2)
    const next = sockets[sockets.length - 1]
    next.connected = true
    next.handlers.connect()
    await settle()
    expect(next.emitWithAck).toHaveBeenCalledOnce()
  })

  it('does not let an outstanding acknowledgement delay or overwrite a new connection', async () => {
    const refresh = vi.fn()
    cleanups.push(subscribeRealtime(['chat_state_changed'], refresh))
    const old = await connect()
    let finish!: (result: any) => void
    old.emitWithAck.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    old.handlers.realtime_event(packet(3))
    cleanups.push(registerRealtimeScope('new-capability', { guest_chat_token: 'b'.repeat(64) }))
    const next = sockets[sockets.length - 1]
    next.connected = true
    next.handlers.connect()
    await settle()
    expect(next.emitWithAck).toHaveBeenCalledOnce()
    const count = refresh.mock.calls.length
    finish({ ok: true, epoch: 'obsolete', reset: true, heads: head(99), events: [] })
    await settle()
    expect(refresh).toHaveBeenCalledTimes(count)
    next.handlers.realtime_event(packet(1))
    await settle()
    expect(refresh).toHaveBeenCalledTimes(count + 1)
  })
})
