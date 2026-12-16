import { expect, it, vi } from 'vitest'
import { bindDesktopAuxiliary } from './desktopAuxiliaryBrowser'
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
