const AUTO_RECOVERY_LIMIT_MARKER = '__AUTO_RECOVERY_LIMIT__::'

export const isOutlookImapDisconnected = (error: any) => {
  const text = String(error?.response?.data?.message || error?.message || error || '')
  return /authenticated but not connected|Outlook IMAP (?:未|没有)连接到邮箱/i.test(text)
}

export const mailboxConnectionMessage = (message: string) =>
  isOutlookImapDisconnected(message)
    ? '微软已授权，但 Outlook IMAP 未连接到邮箱。请在 Outlook 网页版确认邮箱可用并已开启 IMAP。'
    : message

export const isAutoRecoveryLimitError = (message: any) =>
  String(message || '').includes(AUTO_RECOVERY_LIMIT_MARKER)

export const normalizeOAuthRecoveryErrorMessage = (message: any) =>
  mailboxConnectionMessage(String(message || '').replace(AUTO_RECOVERY_LIMIT_MARKER, '').trim())

