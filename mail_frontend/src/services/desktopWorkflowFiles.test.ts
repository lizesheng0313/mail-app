import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ get: vi.fn(), invoke: vi.fn(), open: vi.fn() }))
vi.mock('./api', () => ({ default: { get: mocks.get }, getApiBaseURL: () => 'https://mail.example.invalid/mail-api/v1', isTauri: () => true }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: mocks.open }))
import { bindDesktopFiles, chooseLocalDirectory, executeDesktopSave } from './desktopWorkflowFiles'

const payload = () => ({
  task_id: 'a'.repeat(32), directory_id: 'b'.repeat(32), subdirectory: '2026/12', conflict: 'rename',
  expires_at: Date.now() + 60000,
  files: [{ file_id: `file_${'c'.repeat(32)}`, filename: '发票.txt', sha256: 'd'.repeat(64), size: 7 }]
})
const receipt = () => ({ file_id: payload().files[0].file_id, filename: '发票.txt', path: '发票/2026/12/发票.txt', status: 'saved' })
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.setItem('user', JSON.stringify({ id: 41 }))
  mocks.get.mockResolvedValue(new Uint8Array([1, 2, 3, 4, 5, 6, 7]).buffer)
  mocks.invoke.mockImplementation(async (command: string) => command === 'save_workflow_file' ? receipt() :
    [{ id: 'b'.repeat(32), name: '发票', path: '/电脑/发票' }])
})

describe('desktop workflow file delivery', () => {
  it('downloads only an owned file URL and waits for the native write confirmation', async () => {
    let finish!: (value: any) => void
    mocks.invoke.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const task = payload()
    let complete = false
    const result = executeDesktopSave(task, 'server|41', new AbortController().signal).then(value => { complete = true; return value })
    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(1))
    expect(complete).toBe(false)
    expect(mocks.get).toHaveBeenCalledWith(
      `https://mail.example.invalid/open/v1/files/${task.files[0].file_id}/download`,
      expect.objectContaining({ responseType: 'arraybuffer' }))
    expect(mocks.invoke).toHaveBeenCalledWith('save_workflow_file', {
      request: expect.objectContaining({ owner: 'server|41', directoryId: task.directory_id,
        subdirectory: '2026/12', sha256: task.files[0].sha256, contentBase64: 'AQIDBAUGBw==' })
    })
    finish(receipt())
    expect((await result).ok).toBe(true)
  })

  it('does not write after logout, cancellation, expiry or an invalid file identifier', async () => {
    const controller = new AbortController(); controller.abort()
    for (const [task, signal, active] of [
      [payload(), controller.signal, () => true],
      [{ ...payload(), expires_at: 0 }, new AbortController().signal, () => true],
      [payload(), new AbortController().signal, () => false],
      [{ ...payload(), files: [{ ...payload().files[0], file_id: '/private/file' }] }, new AbortController().signal, () => true]
    ] as const) {
      expect((await executeDesktopSave(task as any, 'server|41', signal, active)).ok).toBe(false)
    }
    expect(mocks.get).not.toHaveBeenCalled()
    expect(mocks.invoke).not.toHaveBeenCalled()
  })

  it('reports native disk errors and partial saves as failure', async () => {
    mocks.invoke.mockRejectedValueOnce('磁盘空间不足')
    const result = await executeDesktopSave(payload(), 'server|41', new AbortController().signal)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('磁盘空间不足')
  })

  it('rejects a truncated download before passing it to the native writer', async () => {
    mocks.get.mockResolvedValue(new ArrayBuffer(2))
    const result = await executeDesktopSave(payload(), 'server|41', new AbortController().signal)
    expect(result.ok).toBe(false)
    expect(mocks.invoke).not.toHaveBeenCalled()
  })

  it('registers folder identifiers without publishing local paths and deduplicates repeated jobs', async () => {
    const handlers: Record<string, (...args: any[]) => void> = {}
    const emitWithAck = vi.fn().mockResolvedValue({ ok: true })
    const socket = { connected: true, on: (event: string, listener: any) => { handlers[event] = listener },
      timeout: () => ({ emitWithAck }) }
    await bindDesktopFiles(socket, 41, () => true)
    expect(emitWithAck).toHaveBeenCalledWith('desktop_files_register', {
      directories: [{ id: 'b'.repeat(32), name: '发票' }]
    })
    expect(JSON.stringify(emitWithAck.mock.calls)).not.toContain('/电脑/')
    const first = vi.fn(); const repeated = vi.fn()
    const task = payload()
    handlers.desktop_file_save(task, first)
    handlers.desktop_file_save(task, repeated)
    await vi.waitFor(() => expect(first).toHaveBeenCalledWith(expect.objectContaining({ ok: true })))
    expect(mocks.get).toHaveBeenCalledTimes(1)
    expect(mocks.invoke.mock.calls.filter(call => call[0] === 'save_workflow_file')).toHaveLength(1)
    expect(first).toHaveBeenCalledWith(expect.objectContaining({ ok: true }))
    expect(repeated).toHaveBeenCalledWith(expect.objectContaining({ ok: true }))
    handlers.disconnect()
    socket.connected = false
  })

  it('does not create a saved folder when the user cancels the picker', async () => {
    mocks.open.mockResolvedValue(null)
    expect(await chooseLocalDirectory()).toBeNull()
    expect(mocks.invoke).not.toHaveBeenCalled()
  })
})
