import { isAndroidApp } from './clientPlatform'
import api, { isTauri } from './api'
import { invokeMobile } from './mobileBridge'
import { wrapMailboxInvoke } from './mailboxIssueEvidence'
import { buildDesktopSendableSmtpAccountMap, canDesktopSmtpSend, normalizeSmtpEmail } from '@/utils/smtpCapability'

export const hasNativeMail = () => isAndroidApp() || isTauri()
export function buildNativeSmtpAccountMap(accounts: any[]) {
  if (!isAndroidApp()) return buildDesktopSendableSmtpAccountMap(accounts)
  return new Map((accounts || []).filter(account =>
    canDesktopSmtpSend(account) || (account.auth_type === 'oauth2' && account.status === 'active' &&
      account.smtp_host && Number(account.smtp_port) > 0))
    .map(account => [normalizeSmtpEmail(account.email), account]))
}
export async function nativeMailInvoke() {
  if (isAndroidApp()) return async <T = any>(command: string, args: Record<string, any> = {}): Promise<T> => {
    if (command === 'send_smtp_email' && args.authType === 'oauth2') {
      const response: any = await api.post(`/smtp-accounts/${Number(args.smtpAccountId)}/oauth2-access-token`)
      if (response.code !== 0 || !response.data?.access_token) throw new Error(response.message || '邮箱授权已过期')
      args = { ...args, accessToken: response.data.access_token }
    }
    return invokeMobile<T>(command, args)
  }
  if (isTauri()) return wrapMailboxInvoke((await import('@tauri-apps/api/core')).invoke)
  return null
}
