import { invoke } from '@tauri-apps/api/core'
import type { Socket } from 'socket.io-client'
import { directoryOwner } from './desktopWorkflowFiles'
import { browserDeviceId } from './workflowDevice'

const id = /^[a-f0-9]{32}$/
const operations = new Set(['navigate', 'location', 'inspect', 'fill', 'click', 'focus'])
// The app's own window is created by the opening step, so it accepts that too.
const embeddedOperations = new Set(['open', ...operations])
// Never forward the raw native error or the requested URL.
const navigationErrors = new Map([
  ['PAGE_OPEN_FAILED', 'PAGE_OPEN_FAILED'],
  ['PAGE_OPEN_TIMEOUT', 'PAGE_OPEN_TIMEOUT'],
  ['PAGE_DNS_FAILED', 'PAGE_DNS_FAILED'],
  ['PAGE_CERT_FAILED', 'PAGE_CERT_FAILED'],
  ['BROWSER_START_TIMEOUT', 'BROWSER_START_TIMEOUT'],
  ['浏览器检测超时', 'BROWSER_START_TIMEOUT'],
  ['本机浏览器已关闭', 'BROWSER_CLOSED'],
  ['浏览器已关闭', 'BROWSER_CLOSED'],
  ['本机浏览器已断开', 'BROWSER_DISCONNECTED'],
  ['本机浏览器连接失败', 'BROWSER_DISCONNECTED'],
  ['本机浏览器启动失败', 'BROWSER_START_FAILED'],
  ['本机浏览器窗口不存在', 'BROWSER_START_FAILED'],
  ['未找到本机 Chrome 或 Edge', 'BROWSER_MISSING']
])
export function bindDesktopAuxiliary(socket: Socket, userId: number, active: () => boolean) {
  const owner = directoryOwner(userId), device = browserDeviceId()
  const sessions = new Map<string, { pending: boolean; embedded: boolean; timer: ReturnType<typeof setTimeout> }>()
  const seen = new Set<string>()
  function close(session: string) {
    const entry = sessions.get(session)
    if (!entry) return
    clearTimeout(entry.timer); sessions.delete(session)
    if (entry.embedded) void invoke('microsoft_window_close', { session }).catch(() => {})
    else void invoke('close_auxiliary_browser', { owner, session }).catch(() => {})
  }
  const disconnect = () => { for (const key of sessions.keys()) close(key) }
  async function step(task: any, ack: (value: any) => void) {
    if (typeof ack !== 'function') return
    const receipt = { session_id: task?.session_id, task_id: task?.task_id }
    const reject = (error: string) => ack({ ...receipt, ok: false, error })
    const embedded = task?.embedded === true
    if (!active() || !id.test(task?.session_id) || !id.test(task?.task_id) || task.user_id !== userId ||
        task.device !== device || seen.has(task.task_id) ||
        !(embedded ? embeddedOperations : operations).has(task.operation) ||
        !Number.isFinite(task.expires_at) || task.expires_at <= Date.now() || task.expires_at > Date.now() + 90000) {
      reject('绑定任务无效或已过期'); return
    }
    let entry = sessions.get(task.session_id)
    if (task.start === true && !entry && sessions.size < 1) {
      entry = { pending: false, embedded, timer: setTimeout(() => close(task.session_id), 900000) }
      sessions.set(task.session_id, entry)
    } else if (!entry || task.start || entry.pending || entry.embedded !== embedded) {
      reject('本机绑定会话不可用'); return
    }
    seen.add(task.task_id); if (seen.size > 2000) seen.delete(seen.values().next().value!)
    entry.pending = true
    const deadline = setTimeout(() => close(task.session_id), task.expires_at - Date.now())
    try {
      const request = {
        session: task.session_id, start: task.start === true, expires_at: task.expires_at,
        operation: task.operation, selector: task.selector || '', index: task.index || 0,
        text: task.text || '', name: task.name || '', url: task.url || ''
      }
      const result = await invoke<Record<string, any>>(
        embedded ? 'microsoft_window_step' : 'auxiliary_browser_step',
        embedded ? { request } : { request: { owner, ...request } })
      if (!active() || sessions.get(task.session_id) !== entry || Date.now() >= task.expires_at) throw new Error()
      if (result?.success !== true) throw new Error()
      ack({ ...receipt, ok: true, result })
    } catch (error) {
      const current = active() && sessions.get(task.session_id) === entry && Date.now() < task.expires_at
      const code = current && !embedded && task.operation === 'navigate' && typeof error === 'string'
        ? navigationErrors.get(error) : undefined
      // The app window reports its own fixed failure text; nothing else is forwarded.
      const detail = current && embedded && typeof error === 'string' ? error.slice(0, 200) : ''
      close(task.session_id)
      ack({ ...receipt, ok: false, error: detail || '本机绑定浏览器已断开或操作失败', ...(code ? { code } : {}) })
    } finally { clearTimeout(deadline); entry.pending = false }
  }
  const stop = (task: any) => close(task?.session_id)
  socket.on('desktop_auxiliary_step', step)
  socket.on('desktop_auxiliary_close', stop)
  socket.on('disconnect', disconnect)
  return () => {
    disconnect(); socket.off('desktop_auxiliary_step', step); socket.off('desktop_auxiliary_close', stop); socket.off('disconnect', disconnect)
  }
}
