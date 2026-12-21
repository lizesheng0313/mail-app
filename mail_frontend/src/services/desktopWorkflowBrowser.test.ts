import { expect, it, vi } from 'vitest'
import { bindDesktopBrowser, hasDesktopBridge, desktopBrowserModes } from './desktopWorkflowBrowser'

const invoke = vi.hoisted(() => vi.fn())
const events = vi.hoisted(() => ({ listen: vi.fn().mockResolvedValue(undefined), show: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: events.listen }))
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key } } }))
vi.mock('@/utils/message', () => ({ showMessage: events.show }))
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('./desktopWorkflowFiles', () => ({ directoryOwner: (id: number) => 'owner|' + id }))
vi.mock('./workflowDevice', () => ({ browserDeviceId: () => 'd'.repeat(32) }))
vi.mock('./api', () => ({ default: {} }))

it('checks native availability without opening a browser or installing components', async () => {
  invoke.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  expect(await hasDesktopBridge()).toBe(false)
  expect(await hasDesktopBridge()).toBe(true)
  expect(invoke.mock.calls).toEqual([['is_tauri'], ['is_tauri']])
  invoke.mockClear()
})

it('only advertises WebView when the native desktop actually supports it', async () => {
  invoke.mockReset().mockResolvedValueOnce('WebView').mockResolvedValueOnce('Chrome').mockRejectedValueOnce('old desktop')
  expect(await desktopBrowserModes()).toEqual(['embedded', 'external'])
  expect(await desktopBrowserModes()).toEqual(['external'])
  expect(await desktopBrowserModes()).toEqual(['external'])
  expect(invoke.mock.calls).toEqual(Array.from({ length: 3 }, () => ['workflow_browser_status', { display: 'embedded' }]))
  invoke.mockClear()
})

it('never installs at connection time and ignores component events after logout', async () => {
  const unlisten = vi.fn()
  events.listen.mockResolvedValueOnce(unlisten)
  const socket = { on: vi.fn(), off: vi.fn(), timeout: () => ({ emitWithAck: async () => ({}) }) }
  let active = true
  const release = bindDesktopBrowser(socket as any, 17, () => active)
  expect(invoke).not.toHaveBeenCalled()
  const [name, notify] = events.listen.mock.lastCall!
  expect(name).toBe('workflow-browser-component')
  for (const payload of ['downloading', 'ready', 'failed']) notify({ payload })
  expect(events.show.mock.calls.map(c => c[1])).toEqual(['info', 'success', 'error'])
  active = false
  release()
  notify({ payload: 'ready' })
  expect(events.show).toHaveBeenCalledTimes(3)
  await vi.waitFor(() => expect(unlisten).toHaveBeenCalledOnce())
})

it('rejects stale tasks, wrong identities and replays, chunks screenshots, closes on logout', async () => {
  const handlers: Record<string, Function> = {}
  const socket = {
    on: (name: string, fn: Function) => { handlers[name] = fn },
    off: (name: string) => { delete handlers[name] },
    timeout: () => ({ emitWithAck: async () => ({ ok: true }) })
  }
  const release = bindDesktopBrowser(socket as any, 17, () => true)
  const step = handlers.desktop_browser_step
  const task = { task_id: 'a'.repeat(32), session_id: 'b'.repeat(32), start: true,
    device: 'd'.repeat(32), action: 'capture_screenshot', parameters: {}, expires_at: Date.now() + 30000, user_id: 17 }
  const ack = vi.fn()
  for (const bad of [{ user_id: 18 }, { device: 'c'.repeat(32) }, { expires_at: 0 }, { start: false }]) {
    await step({ ...task, ...bad }, ack)
    expect(ack.mock.lastCall![0].ok).toBe(false)
  }
  expect(invoke).not.toHaveBeenCalled()
  invoke.mockResolvedValueOnce({ success: true, image: 'A'.repeat(64001) }).mockResolvedValue(undefined)
  await step(task, ack)
  expect(ack.mock.lastCall![0].result).toEqual({ success: true, image_length: 64001 })
  handlers.desktop_browser_image({ ...task, offset: 64000 }, ack)
  expect(ack.mock.lastCall![0].data).toBe('A')
  await step(task, ack)
  expect(ack.mock.lastCall![0].ok).toBe(false)
  expect(invoke).toHaveBeenCalledTimes(1)
  release()
  expect(invoke).toHaveBeenLastCalledWith('close_workflow_browser', { owner: 'owner|17', session: task.session_id })
})

it('forwards native download metadata only and rejects an unconfirmed save', async () => {
  const handlers: Record<string, Function> = {}
  const socket = {
    on: (name: string, fn: Function) => { handlers[name] = fn },
    off: (name: string) => { delete handlers[name] },
    timeout: () => ({ emitWithAck: async () => ({ ok: true }) })
  }
  const release = bindDesktopBrowser(socket as any, 17, () => true)
  const step = handlers.desktop_browser_step
  const task = { task_id: 'a'.repeat(32), session_id: 'b'.repeat(32), start: true, user_id: 17,
    device: 'd'.repeat(32), action: 'download_file', expires_at: Date.now() + 30000,
    parameters: { selector: '#download', directory_id: 'e'.repeat(32), conflict: 'rename' } }
  const ack = vi.fn()
  const result = { success: true, filename: 'invoice.txt', size: 11, status: 'saved' }
  invoke.mockResolvedValueOnce({ ...result, path: '/secret', download: { content_base64: 'private' } })
  await step(task, ack)
  expect(invoke).toHaveBeenLastCalledWith('workflow_browser_step', { request: {
    owner: 'owner|17', session: task.session_id, start: true, action: task.action, display: 'embedded',
    task_id: task.task_id, expires_at: task.expires_at, parameters: task.parameters
  } })
  expect(ack).toHaveBeenCalledWith({ ok: true, task_id: task.task_id, session_id: task.session_id, result })
  invoke.mockResolvedValueOnce({ ...result, status: 'pending' }).mockResolvedValue(undefined)
  await step({ ...task, start: false, task_id: 'c'.repeat(32) }, ack)
  expect(ack.mock.lastCall![0].ok).toBe(false)
  expect(invoke).toHaveBeenLastCalledWith('close_workflow_browser', { owner: 'owner|17', session: task.session_id })
  let finish!: (result: unknown) => void
  invoke.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const pending = step({ ...task, task_id: 'f'.repeat(32) }, ack)
  handlers.desktop_browser_close({ session_id: task.session_id })
  finish(result)
  await pending
  expect(ack.mock.lastCall![0].ok).toBe(false)
  release()
})

it('defaults to WebView and refuses to change an active workflow to an external browser', async () => {
  invoke.mockReset().mockResolvedValue({ success: true })
  const handlers: Record<string, Function> = {}
  const socket = { on: (name: string, fn: Function) => { handlers[name] = fn }, off: vi.fn() }
  const release = bindDesktopBrowser(socket as any, 17, () => true)
  const task = { user_id: 17, device: 'd'.repeat(32), task_id: 'a'.repeat(32), session_id: 'b'.repeat(32),
    start: true, action: 'open_browser', parameters: { url: 'https://example.com/' }, expires_at: Date.now() + 30000 }
  const ack = vi.fn()
  await handlers.desktop_browser_step(task, ack)
  expect(invoke.mock.lastCall![1].request.display).toBe('embedded')
  const before = invoke.mock.calls.length
  await handlers.desktop_browser_step({ ...task, task_id: 'c'.repeat(32), start: false,
    action: 'get_text', display: 'external', parameters: { selector: 'h1' } }, ack)
  expect(ack.mock.lastCall![0].ok).toBe(false)
  expect(invoke.mock.calls.length).toBe(before)
  await handlers.desktop_browser_step({ ...task, task_id: 'e'.repeat(32), session_id: 'f'.repeat(32), display: 'external' }, ack)
  expect(invoke.mock.lastCall![1].request.display).toBe('external')
  await handlers.desktop_browser_step({ ...task, task_id: '4'.repeat(32), session_id: 'f'.repeat(32),
    start: false, action: 'get_text', parameters: { selector: 'h1' } }, ack)
  expect(ack.mock.lastCall![0].ok).toBe(true)
  expect(invoke.mock.lastCall![1].request.display).toBe('external')
  release()
})
