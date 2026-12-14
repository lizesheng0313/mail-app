import api, { isTauri } from '@/services/api'
import { isAndroidApp } from '@/services/clientPlatform'
import { showMessage } from '@/utils/message'

type Attachment = { id: number; filename: string }
type Translate = (key: string, params?: Record<string, unknown>) => string

const downloadAttachment = async (email: any, att: Attachment, t: Translate) => {
  if (!email) return
  const currentEmail = email

  // 桌面端：本地 IMAP/POP3 实时取附件
  if (isTauri() && currentEmail.message_id && currentEmail.mailbox_type === 'external') {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      const { save } = await import('@tauri-apps/plugin-dialog')

      // 弹保存对话框
      const savePath = await save({ defaultPath: att.filename })
      if (!savePath) return

      showMessage(t('emailDetail.downloadingAttachment'), 'info')

      // 获取邮箱连接信息
      const mailboxId = email.mailbox_id
      const { batchLoginAPI } = await import('@/api/batchLogin')
      const accountsRes = await batchLoginAPI.getAllAccounts(100, {
        suppressErrorMessage: true
      })
      const accountsData = accountsRes?.data
      const accounts = Array.isArray(accountsData)
        ? accountsData
        : (accountsData?.accounts || accountsData?.mailboxes || [])
      const mailbox = accounts.find((a: any) => a.id === mailboxId)

      if (!mailbox) {
        showMessage(t('emailDetail.mailboxConfigMissing'), 'error')
        return
      }

      if (mailbox.protocol === 'graph') {
        const { writeFile } = await import('@tauri-apps/plugin-fs')
        const data: any = await api.get(
          `/unified-emails/external-mailboxes/${mailboxId}/graph/messages/${currentEmail.id}/attachments/${att.id}`,
          { responseType: 'arraybuffer', timeout: 45000 })
        await writeFile(savePath, new Uint8Array(data))
        showMessage(t('emailDetail.attachmentSaved', { path: savePath }), 'success')
        return
      }

      const isOAuth2 = mailbox.auth_type === 'oauth2'
      let host = mailbox.imap_host || ''
      let port = mailbox.imap_port || 993
      let protocol = mailbox.protocol || 'imap'

      if (isOAuth2) {
        const { runDesktopOAuthMailboxAction } = await import('@/services/desktopOAuthMailbox')
        await runDesktopOAuthMailboxAction(mailboxId, async (tokenPayload) => {
          host = tokenPayload.imap_host
          port = tokenPayload.imap_port
          protocol = 'imap'

          await invoke('download_attachment', {
            email: mailbox.email,
            password: mailbox.password || '',
            protocol,
            host,
            port,
            messageId: currentEmail.message_id,
            filename: att.filename,
            savePath,
            authType: 'oauth2',
            accessToken: tokenPayload.access_token,
            subject: currentEmail.subject || '',
            fromAddr: currentEmail.from_addr || '',
            toAddr: currentEmail.to_addr || '',
            emailDateMs: Number(currentEmail.email_date || currentEmail.received_at || 0),
          })
        })

        showMessage(t('emailDetail.attachmentSaved', { path: savePath }), 'success')
        return
      } else if (protocol === 'pop3') {
        host = mailbox.pop3_host || ''
        port = mailbox.pop3_port || 995
      }

      await invoke('download_attachment', {
        email: mailbox.email,
        password: mailbox.password || '',
        protocol,
        host,
        port,
        messageId: currentEmail.message_id,
        filename: att.filename,
        savePath,
        authType: isOAuth2 ? 'oauth2' : 'password',
        accessToken: undefined,
        subject: currentEmail.subject || '',
        fromAddr: currentEmail.from_addr || '',
        toAddr: currentEmail.to_addr || '',
        emailDateMs: Number(currentEmail.email_date || currentEmail.received_at || 0),
      })

      showMessage(t('emailDetail.attachmentSaved', { path: savePath }), 'success')
      return
    } catch (e: any) {
      console.error('桌面端下载附件失败:', e)
      showMessage(typeof e === 'string' ? e : (e?.message || t('emailDetail.downloadFailed')), 'error')
      return
    }
  }
}

export const downloadEmailAttachment = async (email: any, att: Attachment, t: Translate) => {
  if (isAndroidApp() && (email?.mailbox_type === 'external') && email?.message_id) {
    try {
      const { downloadMobileAttachment } = await import('@/services/mobileMailSync')
      await downloadMobileAttachment(Number(email.mailbox_id), email.message_id, att.filename)
    } catch (error: any) { showMessage(error?.message || '附件下载失败', 'error') }
    return
  }
  if (!(email?.mailbox_type === 'external')) {
    showMessage(t('emailDetail.tempAttachmentUnsupported'), 'warning')
    return
  }

  if (!isTauri()) {
    showMessage(t('emailDetail.desktopDownloadOnly'), 'warning')
    return
  }

  await downloadAttachment(email, att, t)
}
