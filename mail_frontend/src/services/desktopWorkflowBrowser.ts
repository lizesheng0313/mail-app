import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { Socket } from 'socket.io-client'
import { i18n } from '@/i18n'
import { showMessage } from '@/utils/message'
import api from './api'
import { directoryOwner, openPlatformRoot } from './desktopWorkflowFiles'
import { browserDeviceId } from './workflowDevice'
import { bindDesktopAuxiliary } from './desktopAuxiliaryBrowser'

type Task = {
  task_id: string; session_id: string; device: string; user_id: number; start: boolean
  action: string; parameters: Record<string, any>; expires_at: number
  display?: 'embedded' | 'external'
}
type Session = {
  pending: boolean; cancel: AbortController; expiry: ReturnType<typeof setTimeout>
  display: 'embedded' | 'external'
  image?: { task: string; data: string }
}
const id = /^[0-9a-f]{32}$/

export async function hasDesktopBridge() {
  return await invoke<boolean>('is_tauri') === true
}

export async function desktopBrowserModes(): Promise<Array<'embedded' | 'external'>> {
  const browser = await invoke<string>('workflow_browser_status', { display: 'embedded' }).catch(() => '')
  return browser === 'WebView' ? ['embedded', 'external'] : ['external']
}

async function fileInput(params: Task['parameters'], signal: AbortSignal) {
  const { file, file_id } = params
  if (!/^file_[0-9a-f]{32}$/.test(file_id) || !Number.isInteger(file?.size) ||
      file.size <= 0 || file.size > 10485760 || !/^[a-f0-9]{64}$/.test(file.sha256)) {
    throw new Error('文件参数无效')
  }
  const bytes = new Uint8Array(await api.get(openPlatformRoot() + '/open/v1/files/' + file_id + '/download',
    { responseType: 'arraybuffer', signal, timeout: 30000, suppressErrorMessage: true } as any) as any)
  if (bytes.byteLength !== file.size) throw new Error('文件大小不一致')
  let binary = ''
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return { ...params, file: { ...file, base64: btoa(binary) } }
}

export function bindDesktopBrowser(socket: Socket, userId: number, active: () => boolean) {
  const unbindAuxiliary = bindDesktopAuxiliary(socket, userId, active)
  const owner = directoryOwner(userId)
  const device = browserDeviceId()
  const sessions = new Map<string, Session>()
  const seen = new Set<string>()
  const notices = listen<string>('workflow-browser-component', ({ payload }) => {
    if (!active()) return
    if (payload === 'downloading') showMessage(i18n.global.t('workflowBrowser.downloading'), 'info')
    if (payload === 'ready') showMessage(i18n.global.t('workflowBrowser.ready'), 'success')
    if (payload === 'failed') showMessage(i18n.global.t('workflowBrowser.installFailed'), 'error')
  }).catch(() => undefined)
  const close = (session: string) => {
    const entry = sessions.get(session)
    if (!entry) return
    sessions.delete(session)
    entry.cancel.abort()
    clearTimeout(entry.expiry)
    void invoke('close_workflow_browser', { owner, session }).catch(() => {})
  }
  const disconnect = () => { for (const key of sessions.keys()) close(key) }
  const step = async (task: Task, ack: (value: any) => void) => {
    if (typeof ack !== 'function') return
    const key = task?.session_id
    const receipt = { task_id: task?.task_id, session_id: key }
    const reject = (error: string) => ack({ ...receipt, ok: false, error })
    let entry = sessions.get(key)
    const display = task?.display ?? task?.parameters?.display ?? entry?.display ?? 'embedded'
    if (!active() || !id.test(key) || !id.test(task.task_id) || task.user_id !== userId ||
        task.device !== device || seen.has(task.task_id) || !Number.isFinite(task.expires_at) ||
        task.expires_at <= Date.now() || !['embedded', 'external'].includes(display) ||
        !task.parameters || typeof task.parameters !== 'object') {
      reject('本地浏览器任务无效或已过期'); return
    }
    if (task.start === true && !entry && sessions.size < 4) {
      entry = { pending: false, display, cancel: new AbortController(), expiry: setTimeout(() => close(key), 310000) }
      sessions.set(key, entry)
    } else if (!entry || task.start || entry.pending || entry.display !== display) {
      reject('本地浏览器会话不可用'); return
    }
    seen.add(task.task_id)
    if (seen.size > 1000) seen.delete(seen.values().next().value!)
    entry.pending = true
    entry.image = undefined
    const timer = setTimeout(() => close(key), Math.min(300000, task.expires_at - Date.now()))
    try {
      const parameters = task.action === 'upload_file'
        ? await fileInput(task.parameters, entry.cancel.signal) : task.parameters
      if (!active() || entry.cancel.signal.aborted) throw new Error()
      const result = await invoke<Record<string, any>>('workflow_browser_step', {
        request: { owner, session: key, start: task.start, action: task.action, parameters,
          display,
          task_id: task.task_id, expires_at: task.expires_at }
      })
      if (!active() || entry.cancel.signal.aborted || Date.now() >= task.expires_at) throw new Error()
      if (!result?.success) {
        close(key); reject(result?.error || '本地浏览器操作失败'); return
      }
      if (task.action === 'download_file') {
        const { filename, status, size } = result
        if (typeof filename !== 'string' || !filename || /[/\\:\x00-\x1f]/.test(filename) ||
            !['saved', 'skipped'].includes(status) || !Number.isInteger(size) || size <= 0 || size > 10485760) {
          throw new Error('下载回执无效')
        }
        ack({ ...receipt, ok: true, result: { success: true, filename, status, size } })
        return
      }
      if (task.action === 'capture_screenshot') {
        if (typeof result.image !== 'string' || result.image.length > 8388608) throw new Error()
        entry.image = { task: task.task_id, data: result.image }
        result.image_length = result.image.length
        delete result.image
      }
      ack({ ...receipt, ok: true, result })
    } catch (e) {
      close(key)
      reject(typeof e === 'string' ? e.slice(0, 160) : '本地浏览器操作失败或已停止')
    } finally {
      clearTimeout(timer)
      entry.pending = false
    }
  }
  const image = (req: any, ack: (value: any) => void) => {
    if (typeof ack !== 'function') return
    const item = sessions.get(req?.session_id)?.image
    if (!active() || !item || item.task !== req.task_id || !Number.isInteger(req.offset) ||
        req.offset < 0 || req.offset >= item.data.length) { ack({}); return }
    ack({ task_id: item.task, offset: req.offset, data: item.data.slice(req.offset, req.offset + 64000) })
  }
  const stop = (task: Task) => close(task?.session_id)
  socket.on('desktop_browser_step', step)
  socket.on('desktop_browser_close', stop)
  socket.on('desktop_browser_image', image)
  socket.on('disconnect', disconnect)
  return () => {
    unbindAuxiliary()
    void notices.then(unlisten => unlisten?.()).catch(() => {})
    disconnect()
    socket.off('desktop_browser_step', step)
    socket.off('desktop_browser_image', image)
    socket.off('desktop_browser_close', stop)
    socket.off('disconnect', disconnect)
  }
}
