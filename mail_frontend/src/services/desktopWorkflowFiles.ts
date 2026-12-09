import api, { getApiBaseURL, isTauri } from './api'

type Directory = { id: string; name: string; path: string }
type FileRecord = { file_id: string; filename: string; sha256: string; size: number }
type SaveTask = { task_id: string; directory_id: string; files: FileRecord[]; subdirectory: string; conflict: string; expires_at: number }
type SocketLike = { connected: boolean; on: (event: string, listener: (...args: any[]) => void) => unknown;
  timeout: (milliseconds: number) => { emitWithAck: (event: string, payload: unknown) => Promise<any> } }
const bindings = new WeakSet<object>()
const registrations = new Map<SocketLike, () => Promise<void>>()

export function openPlatformRoot() {
  const base = getApiBaseURL().replace(/\/mail-api\/v1\/?$/, '')
  return /^https?:\/\//.test(base) ? base : window.location.origin
}

export function directoryOwner(userId?: number) {
  if (!userId) {
    try { const user = JSON.parse(localStorage.getItem('user') || '{}'); userId = Number(user.id || user.user_id) } catch { /* invalid session */ }
  }
  if (!userId) throw new Error('请先登录')
  return `${openPlatformRoot()}|${userId}`
}

export async function localDirectories(): Promise<Directory[]> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke('workflow_directories', { owner: directoryOwner() })
}

export async function chooseLocalDirectory(): Promise<Directory[] | null> {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const path = await open({ directory: true, multiple: false })
  if (typeof path !== 'string') return null
  const { invoke } = await import('@tauri-apps/api/core')
  const directories = await invoke<Directory[]>('add_workflow_directory', { owner: directoryOwner(), path })
  await refreshDesktopDirectories()
  return directories
}

export async function removeLocalDirectory(directoryId: string): Promise<Directory[]> {
  const { invoke } = await import('@tauri-apps/api/core')
  const directories = await invoke<Directory[]>('remove_workflow_directory', { owner: directoryOwner(), directoryId })
  await refreshDesktopDirectories()
  return directories
}

export async function refreshDesktopDirectories() {
  for (const [socket, register] of registrations) {
    if (socket.connected) await register()
    else registrations.delete(socket)
  }
}

function encode(bytes: Uint8Array) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 16384) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 16384))
  }
  return btoa(binary)
}

export async function executeDesktopSave(task: SaveTask, owner: string, signal: AbortSignal,
  isActive: () => boolean = () => true) {
  const files: any[] = []
  const valid = task && /^[a-f0-9]{32}$/.test(task.task_id) && /^[a-f0-9]{32}$/.test(task.directory_id)
    && Array.isArray(task.files) && task.files.length > 0 && task.files.length <= 50
    && new Set(task.files.map(file => file.file_id)).size === task.files.length
    && task.files.every(file => /^file_[a-f0-9]{32}$/.test(file.file_id) && /^[a-f0-9]{64}$/.test(file.sha256)
      && typeof file.filename === 'string' && file.filename.length <= 255
      && Number.isInteger(file.size) && file.size > 0 && file.size <= 10 * 1024 * 1024)
  if (!valid) return { ok: false, task_id: task?.task_id, error: '保存任务参数无效', files }
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    for (const file of task.files) {
      const check = () => {
        if (signal.aborted || !isActive() || Date.now() >= task.expires_at) throw new Error('保存任务已停止或超时')
      }
      check()
      const payload: any = await api.get(`${openPlatformRoot()}/open/v1/files/${file.file_id}/download`,
        { responseType: 'arraybuffer', signal, timeout: 30000, suppressErrorMessage: true } as any)
      const bytes = new Uint8Array(payload)
      if (bytes.byteLength !== file.size) throw new Error('下载文件大小不一致')
      check()
      files.push(await invoke('save_workflow_file', { request: {
        owner, directoryId: task.directory_id, taskId: task.task_id, fileId: file.file_id,
        filename: file.filename, subdirectory: task.subdirectory || '', conflict: task.conflict,
        contentBase64: encode(bytes), sha256: file.sha256, expiresAt: task.expires_at
      } }))
    }
    return { ok: true, task_id: task.task_id, files }
  } catch (error: any) {
    const message = typeof error === 'string' ? error : error?.message || error?.response?.data?.message || '电脑保存失败'
    return { ok: false, task_id: task.task_id, files, error: files.length ? `已处理 ${files.length} 个文件，后续保存失败：${message}` : message }
  }
}

export async function bindDesktopFiles(socket: SocketLike, userId: number, isActive: () => boolean) {
  if (!isTauri() || !userId) return
  const owner = directoryOwner(userId)
  const register = async () => {
    if (!socket.connected || !isActive()) return
    const { invoke } = await import('@tauri-apps/api/core')
    const directories = await invoke<Directory[]>('workflow_directories', { owner })
    if (!socket.connected || !isActive()) return
    const response = await socket.timeout(8000).emitWithAck('desktop_files_register', {
      directories: directories.map(({ id, name }) => ({ id, name }))
    })
    if (!response?.ok) throw new Error(response?.error || '电脑文件夹登记失败')
  }
  registrations.set(socket, register)
  if (!bindings.has(socket)) {
    bindings.add(socket)
    const pending = new Map<string, { fingerprint: string; controller: AbortController; result: Promise<any> }>()
    socket.on('desktop_file_save', (task: SaveTask, acknowledge: (result: any) => void) => {
      if (typeof acknowledge !== 'function') return
      const fingerprint = JSON.stringify(task)
      let entry = pending.get(task?.task_id)
      if (entry && entry.fingerprint !== fingerprint) {
        acknowledge({ ok: false, task_id: task?.task_id, error: '重复任务参数不一致' }); return
      }
      if (!entry) {
        const controller = new AbortController()
        entry = { fingerprint, controller, result: executeDesktopSave(task, owner, controller.signal, isActive) }
        pending.set(task?.task_id, entry)
        entry.result.finally(() => {
          // Native receipts keep replay idempotent even after this small memory cache is evicted.
          if (pending.size > 100) pending.delete(pending.keys().next().value!)
        })
      }
      entry.result.then(acknowledge)
    })
    socket.on('desktop_file_cancel', (payload: { task_id: string }) => pending.get(payload?.task_id)?.controller.abort())
    socket.on('disconnect', () => {
      registrations.delete(socket)
      for (const entry of pending.values()) entry.controller.abort()
    })
  }
  await register()
}
