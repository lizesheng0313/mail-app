export type ClientPlatform = 'web' | 'desktop' | 'android'

export const isAndroidApp = () =>
  typeof window !== 'undefined' && /FeiMaoMobile\//.test(navigator.userAgent) &&
  typeof (window as any).FeiMaoMobile?.postMessage === 'function'

export const isTauri = () => {
  const hasTauriGlobal = '__TAURI__' in window || '__TAURI_INTERNALS__' in window
  const isTauriProtocol = window.location.protocol === 'tauri:' ||
    window.location.hostname === 'tauri.localhost' ||
    (window.location.hostname === 'localhost' && window.location.port === '')
  return hasTauriGlobal || isTauriProtocol
}

export const getClientPlatform = (): ClientPlatform => isAndroidApp() ? 'android' : isTauri() ? 'desktop' : 'web'
