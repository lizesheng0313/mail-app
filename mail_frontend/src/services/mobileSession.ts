import api from './api'
import { isAndroidApp } from './clientPlatform'
import { invokeMobile } from './mobileBridge'

type Installation = { installation_id: string; installation_secret: string; version: string }
let credential: Promise<Installation> | undefined
let opening: Promise<any> | undefined

export const mobileCredential = () => credential ||= invokeMobile<Installation>('installation')
export const isMobileGuest = () => isAndroidApp() && localStorage.getItem('app_is_guest') === 'true'

export async function openMobileSession(account?: 'guest' | 'bound') {
  if (!isAndroidApp()) return null
  if (opening) return opening
  opening = (async () => {
    const identity = await mobileCredential()
    const selected = account || (localStorage.getItem('app_account') === 'guest' ? 'guest' : 'bound')
    const response: any = await api.post('/auth/app/session', { ...identity, account: selected },
      { skipAuth: true, suppressErrorMessage: true } as any)
    if (response.code !== 0 || !response.data?.access_token) {
      throw new Error(response.message || '手机端身份初始化失败')
    }
    const data = response.data
    localStorage.setItem('token', data.access_token)
    localStorage.setItem('isAuthenticated', 'true')
    localStorage.setItem('app_installation_id', data.installation_id)
    localStorage.setItem('browser_instance_id', data.installation_id)
    localStorage.setItem('app_is_guest', String(data.is_guest))
    localStorage.setItem('app_has_bound', String(data.has_bound_account))
    localStorage.setItem('app_account', data.is_guest ? 'guest' : 'bound')
    return data
  })().finally(() => { opening = undefined })
  return opening
}

export async function bindMobileAccount(accessToken: string) {
  if (!isAndroidApp()) return
  const identity = await mobileCredential()
  const response: any = await api.post('/auth/app/bind', identity, {
    skipAuth: true, headers: { Authorization: `Bearer ${accessToken}` },
  } as any)
  if (response.code !== 0) throw new Error(response.message || '绑定失败')
  localStorage.setItem('app_is_guest', 'false')
  localStorage.setItem('app_has_bound', 'true')
  localStorage.setItem('app_account', 'bound')
}

export async function switchMobileAccount(account: 'guest' | 'bound') {
  await openMobileSession(account)
  window.location.assign('/')
}

export function startMobileHeartbeat() {
  if (!isAndroidApp()) return () => {}
  let stopped = false
  let sending = false
  let foreground = true
  const send = async () => {
    if (stopped || sending) return
    sending = true
    try {
      const identity = await mobileCredential()
      if (!stopped) await api.post('/auth/app/heartbeat', {
        ...identity, foreground: foreground && document.visibilityState === 'visible',
      }, { skipAuth: true, suppressErrorMessage: true } as any)
    } catch { /* A monitoring failure does not interrupt mailbox operations. */ }
    finally { sending = false }
  }
  const timer = window.setInterval(() => {
    if (foreground && document.visibilityState === 'visible') void send()
  }, 60000)
  document.addEventListener('visibilitychange', send)
  const lifecycle = (event: Event) => {
    foreground = (event as CustomEvent).detail?.foreground === true
    void send()
  }
  window.addEventListener('app-lifecycle', lifecycle)
  return () => {
    stopped = true
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', send)
    window.removeEventListener('app-lifecycle', lifecycle)
  }
}
