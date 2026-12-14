import api from './api'
import { invokeMobile } from './mobileBridge'
import { collectMailbox } from './mailboxCollection'
import { batchLoginAPI } from '@/api/batchLogin'

let cancelled = false
let running = false
let progress: any = null
export const cancelMobileCollection = () => { cancelled = true }
export const mobileCollectionStatus = () => ({ code: 0, data: progress })

function notifyProgress(status: string) {
  window.dispatchEvent(new CustomEvent('external-mail-fetch-progress', { detail: {
    type: 'history_progress', job_id: progress.id, job_status: progress.status,
    new_email_count: progress.new_email_count, status,
  } }))
}

export async function downloadMobileAttachment(mailboxId: number, messageId: string, filename: string) {
  const response: any = await batchLoginAPI.getAllAccounts()
  if (response.code !== 0) throw new Error(response.message)
  const account = response.data.accounts.find((item: any) => Number(item.id) === Number(mailboxId))
  if (!account) throw new Error('邮箱不存在')
  let accessToken = ''
  if (account.auth_type === 'oauth2') {
    const oauth: any = await api.post(`/oauth2/mailboxes/${mailboxId}/access-token`)
    if (oauth.code !== 0) throw new Error(oauth.message)
    accessToken = oauth.data?.access_token || ''
    if (!accessToken) throw new Error('邮箱授权已过期')
  }
  return invokeMobile('download_attachment', { account, messageId, filename, accessToken })
}

export async function fetchMobileMailbox(mailboxId: number) {
  if (!running) cancelled = false
  const token = localStorage.getItem('token') || ''
  return collectMailbox(mailboxId, 'android', async () => {
    const response: any = await batchLoginAPI.getAllAccounts()
    if (response.code !== 0) throw new Error(response.message)
    const accounts = response.data?.accounts || response.data || []
    const account = accounts.find((item: any) => Number(item.id) === Number(mailboxId))
    if (!account) throw new Error('邮箱不存在')
    if (account.protocol === 'graph') {
      const result: any = await api.post(`/unified-emails/external-mailboxes/${mailboxId}/fetch`)
      if (result.code !== 0) throw new Error(result.message)
      return result
    }
    let accessToken = ''
    if (account.auth_type === 'oauth2') {
      const oauth: any = await api.post(`/oauth2/mailboxes/${mailboxId}/access-token`)
      if (oauth.code !== 0) throw new Error(oauth.message)
      accessToken = oauth.data?.access_token || ''
      if (!accessToken) throw new Error('邮箱授权已过期')
    }
    let cursor: any = null
    let count = 0
    do {
      if (cancelled || token !== localStorage.getItem('token')) break
      const page = await invokeMobile('fetch_mail_page', { account, cursor, accessToken })
      if (cancelled || token !== localStorage.getItem('token')) break
      const synced: any = await api.post('/unified-emails/external-emails/sync',
        { mailbox_id: mailboxId, emails: page.emails })
      if (synced.code !== 0) throw new Error(synced.message)
      count += Number(synced.data?.count || 0)
      cursor = page.cursor
    } while (cursor)
    return { code: 0, data: { new_email_count: count } }
  }, token)
}

export async function fetchAllMobileMailboxes() {
  if (running) return mobileCollectionStatus()
  running = true
  cancelled = false
  progress = { id: Date.now(), status: 'running', completed_mailbox_count: 0, failed_mailbox_count: 0, new_email_count: 0 }
  const token = localStorage.getItem('token')
  void runMobileCollection(token)
  return mobileCollectionStatus()
}

async function runMobileCollection(token: string | null) {
  let success = 0
  let failed = 0
  try {
    const response: any = await batchLoginAPI.getAllAccounts()
    if (response.code !== 0) throw new Error(response.message)
    const accounts = response.data?.accounts || response.data || []
    progress.total_mailbox_count = accounts.length
    progress.no_accounts = accounts.length === 0
    for (const account of accounts) {
      if (cancelled || token !== localStorage.getItem('token')) { cancelled = true; break }
      try {
        const result = await fetchMobileMailbox(Number(account.id))
        progress.new_email_count += Number(result.data?.new_email_count || 0)
        success++
      }
      catch { failed++ }
      progress.completed_mailbox_count = success
      progress.failed_mailbox_count = failed
      notifyProgress('mailbox_completed')
    }
    progress.status = cancelled ? 'cancelled' : failed ? 'completed_with_errors' : 'completed'
  } catch (error: any) {
    progress.status = 'failed'
    progress.error_message = error?.message || '收取失败'
  } finally {
    running = false
    notifyProgress('mailbox_completed')
  }
}
