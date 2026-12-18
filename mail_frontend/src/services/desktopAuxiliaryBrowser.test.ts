import { expect, it, vi } from 'vitest'
import { bindDesktopAuxiliary } from './desktopAuxiliaryBrowser'

it.each([
  ['PAGE_OPEN_FAILED', 'PAGE_OPEN_FAILED'],
  ['PAGE_OPEN_TIMEOUT', 'PAGE_OPEN_TIMEOUT'],
  ['PAGE_CERT_FAILED', 'PAGE_CERT_FAILED'],
  ['PAGE_DNS_FAILED', 'PAGE_DNS_FAILED'],
  ['BROWSER_START_TIMEOUT', 'BROWSER_START_TIMEOUT'],
  ['本机浏览器已断开', 'BROWSER_DISCONNECTED'],
  ['本机浏览器已关闭', 'BROWSER_CLOSED'],
  ['PAGE_OPEN_FAILED https://example.invalid/private', undefined]
])('only forwards a fixed navigation error code for %s', async (error, code) => {
  invoke.mockReset().mockRejectedValueOnce(error).mockResolvedValue(undefined)
  const handlers: Record<string, Function> = {}
  const socket = { on: (name: string, fn: Function) => { handlers[name] = fn }, off: vi.fn() }
  const release = bindDesktopAuxiliary(socket as any, 41, () => true)
  const ack = vi.fn()
  const task = { task_id: 'a'.repeat(32), session_id: 'b'.repeat(32), user_id: 41, device: 'd'.repeat(32),
    start: true, operation: 'navigate', expires_at: Date.now() + 30000 }
  await handlers.desktop_auxiliary_step(task, ack)
  release()
  expect(ack).toHaveBeenCalledOnce()
  expect(ack.mock.lastCall![0]).toEqual({ task_id: task.task_id, session_id: task.session_id, ok: false,
    error: '本机绑定浏览器已断开或操作失败', ...(code ? { code } : {}) })
  expect(invoke.mock.calls.map(row => row[0])).toEqual(['auxiliary_browser_step', 'close_auxiliary_browser'])
})
const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('./desktopWorkflowFiles', () => ({ directoryOwner: (id: number) => 'owner|' + id }))
vi.mock('./workflowDevice', () => ({ browserDeviceId: () => 'd'.repeat(32) }))
it('rejects foreign, expired and arbitrary-script tasks and ignores receipts after logout', async () => {
  invoke.mockReset()
  const handlers: Record<string, Function> = {}
  const socket = { on: (name: string, fn: Function) => { handlers[name] = fn }, off: (name: string) => { delete handlers[name] } }
  let active = true
  const release = bindDesktopAuxiliary(socket as any, 41, () => active)
  const ack = vi.fn(), task = { task_id: 'a'.repeat(32), session_id: 'b'.repeat(32), user_id: 41,
    device: 'd'.repeat(32), start: true, operation: 'location', expires_at: Date.now() + 30000 }
  for (const bad of [{ user_id: 42 }, { device: 'e'.repeat(32) }, { expires_at: 0 }, { operation: 'evaluate' }]) {
    await handlers.desktop_auxiliary_step({ ...task, ...bad }, ack); expect(ack.mock.lastCall![0].ok).toBe(false)
  }
  expect(invoke).not.toHaveBeenCalled()
  let finish!: (value: any) => void
  invoke.mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue(undefined)
  const pending = handlers.desktop_auxiliary_step(task, ack)
  active = false; release(); finish({ success: true }); await pending
  expect(ack.mock.lastCall![0].ok).toBe(false)
  expect(invoke).toHaveBeenCalledWith('close_auxiliary_browser', { owner: 'owner|41', session: task.session_id })
})

it('drives the app window for embedded sessions and never mixes the two drivers', async () => {
  invoke.mockReset().mockResolvedValue({ success: true, opened: true })
  const handlers: Record<string, Function> = {}
  const socket = { on: (name: string, fn: Function) => { handlers[name] = fn }, off: vi.fn() }
  const release = bindDesktopAuxiliary(socket as any, 41, () => true)
  const ack = vi.fn()
  const open = { task_id: 'a'.repeat(32), session_id: 'b'.repeat(32), user_id: 41, device: 'd'.repeat(32),
    embedded: true, start: true, operation: 'open', expires_at: Date.now() + 30000,
    url: 'https://account.live.com/proofs/Add?mkt=zh-CN&apt=2' }
  await handlers.desktop_auxiliary_step(open, ack)
  expect(invoke).toHaveBeenCalledWith('microsoft_window_step', { request: {
    session: open.session_id, start: true, expires_at: open.expires_at, operation: 'open',
    selector: '', index: 0, text: '', name: '', url: open.url } })
  expect(ack.mock.lastCall![0].ok).toBe(true)

  await handlers.desktop_auxiliary_step({ ...open, task_id: 'c'.repeat(32), start: false, operation: 'inspect' }, ack)
  expect(invoke.mock.lastCall![0]).toBe('microsoft_window_step')

  // A second window for one session, a foreign driver switch and the external-only
  // operation set are all refused before any desktop call.
  const before = invoke.mock.calls.length
  for (const bad of [{ ...open, task_id: 'd'.repeat(32), start: true },
                     { ...open, task_id: 'e'.repeat(32), start: false, operation: 'location', embedded: false },
                     { ...open, task_id: 'f'.repeat(32), start: false, operation: 'evaluate' }]) {
    await handlers.desktop_auxiliary_step(bad, ack)
    expect(ack.mock.lastCall![0].ok).toBe(false)
  }
  expect(invoke.mock.calls.length).toBe(before)

  invoke.mockReset().mockRejectedValue('打开微软页面已等待 20 秒，未收到加载结果')
  await handlers.desktop_auxiliary_step({ ...open, task_id: '9'.repeat(32), start: false, operation: 'inspect' }, ack)
  expect(ack.mock.lastCall![0]).toEqual({ task_id: '9'.repeat(32), session_id: open.session_id, ok: false,
    error: '打开微软页面已等待 20 秒，未收到加载结果' })

  await handlers.desktop_auxiliary_close({ session_id: open.session_id })
  expect(invoke.mock.lastCall![0]).toBe('microsoft_window_close')
  release()
})
