import { isAndroidApp } from './clientPlatform'
import { invokeMobile } from './mobileBridge'
import { showMessage } from '@/utils/message'

export function installMobileDownloads() {
  if (!isAndroidApp()) return () => {}
  const download = async (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target.closest('a') : null
    if (!target || (!target.hasAttribute('download') && !target.href.startsWith('blob:'))) return
    event.preventDefault()
    try {
      const url = new URL(target.href, location.href)
      const token = localStorage.getItem('token')
      const headers: Record<string, string> = {}
      if (token && url.origin === location.origin && url.protocol !== 'blob:') headers.Authorization = `Bearer ${token}`
      const response = await fetch(url.href, { headers })
      if (!response.ok) throw new Error('下载失败')
      const blob = await response.blob()
      if (blob.size > 20 * 1024 * 1024) throw new Error('文件超过 20 MB')
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1])
        reader.onerror = () => reject(new Error('文件读取失败'))
        reader.readAsDataURL(blob)
      })
      await invokeMobile('save_file', {
        name: target.download || 'download', mime: blob.type || 'application/octet-stream', data: encoded,
      })
    } catch (error: any) { showMessage(error?.message || '下载失败', 'error') }
  }
  document.addEventListener('click', download, true)
  return () => document.removeEventListener('click', download, true)
}
