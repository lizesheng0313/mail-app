export type ClientPlatform = 'web' | 'desktop' | 'android'

export const isAndroidApp = () =>
  typeof window !== 'undefined' && /FeiMaoMobile\//.test(navigator.userAgent) &&
  typeof (window as any).FeiMaoMobile?.postMessage === 'function'

export const isTauri = () => {
  if (typeof window === 'undefined') return false
  const hasTauriGlobal = '__TAURI__' in window || '__TAURI_INTERNALS__' in window
  return hasTauriGlobal || window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost'
}

export const getClientPlatform = (): ClientPlatform => isAndroidApp() ? 'android' : isTauri() ? 'desktop' : 'web'
