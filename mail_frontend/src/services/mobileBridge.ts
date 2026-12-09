import { isAndroidApp } from './clientPlatform'

const pending = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void; timer: number }>()
let boundBridge: any

export function invokeMobile<T = any>(command: string, args: Record<string, any> = {}): Promise<T> {
  if (!isAndroidApp()) return Promise.reject(new Error('手机端连接不可用'))
  const bridge = (window as any).FeiMaoMobile
  if (boundBridge !== bridge) {
    bridge.onmessage = (event: MessageEvent) => {
      let response: any
      try { response = JSON.parse(String(event.data)) } catch { return }
      const item = pending.get(response.id)
      if (!item) return
      pending.delete(response.id)
      window.clearTimeout(item.timer)
      if (response.error) item.reject(new Error(String(response.error)))
      else item.resolve(response.result)
    }
    boundBridge = bridge
  }
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    const timer = window.setTimeout(() => {
      pending.delete(id)
      reject(new Error('手机端操作超时'))
    }, 180000)
    pending.set(id, { resolve, reject, timer })
    try { bridge.postMessage(JSON.stringify({ id, command, args })) }
    catch (error) {
      pending.delete(id)
      window.clearTimeout(timer)
      reject(error)
    }
  })
}
