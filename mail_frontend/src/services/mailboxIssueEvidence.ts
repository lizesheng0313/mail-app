type Evidence = { diagnostic_id?: string; client_diagnostic?: Record<string, any>; operation: string; mailbox_id?: number; email?: string; at: number; session: string }
const evidence: Evidence[] = []
const sensitive = /password|passwd|secret|token|authorization|cookie|credential|accessToken|refreshToken|content|body|subject|recipient/i

function secretsFrom(value: any): string[] {
  if (!value || typeof value !== 'object') return []
  const leaves = (item: any): string[] => typeof item === 'string' ? [item] : item && typeof item === 'object' ? Object.values(item).flatMap(leaves) : []
  return Object.entries(value).flatMap(([key, item]) => sensitive.test(key) ? leaves(item) : secretsFrom(item))
}
export function redactMailboxError(value: unknown, secrets: string[] = []) {
  let text = String(value && typeof value === 'object' && 'message' in value ? value.message : value || '')
  if (text.length > 8192) return '[oversized error omitted]'
  for (const secret of [...new Set(secrets.filter(Boolean))].sort((a, b) => b.length - a.length)) text = text.split(secret).join('[redacted]')
  return text.replace(/(?:https?|socks\d?):\/\/[^\s<>"']+/gi, '[url]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/((?:password|passwd|secret|token|authorization|cookie)[\w-]*["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;}]+)/gi, '$1[redacted]')
    .replace(/[\w.!#$%&'*+/=?^`{|}~-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]').slice(0, 2000)
}
function remember(item: Omit<Evidence, 'at' | 'session'>, session = localStorage.getItem('token') || '') {
  if (session !== (localStorage.getItem('token') || '')) return
  evidence.push({ ...item, at: Date.now(), session })
  if (evidence.length > 100) evidence.splice(0, evidence.length - 100)
}
export function rememberServerMailboxFailure(response: any) {
  const data = response?.data
  const config = response?.config || {}
  if (!data?.diagnostic_id) return
  let payload: any = config.data
  try { if (typeof payload === 'string') payload = JSON.parse(payload) } catch { payload = {} }
  const path = String(config.url || '')
  const mailboxId = Number(path.match(/(?:external-mailboxes|oauth2\/mailboxes)\/(\d+)/)?.[1] || payload?.mailbox_id || 0) || undefined
  remember({ diagnostic_id: data.diagnostic_id, mailbox_id: mailboxId, email: String(payload?.email || config.params?.email || '').toLowerCase(), operation: path.includes('smtp') ? 'send' : path.includes('verify') ? 'verify' : path.includes('oauth') ? 'authorize' : path.endsWith('external-mailboxes') && config.method === 'post' ? 'add' : 'receive' }, config.__authTokenSnapshot || '')
}
export function mailboxEvidence(mailboxId?: number, email?: string) {
  const session = localStorage.getItem('token') || ''
  const cutoff = Date.now() - 86400000
  for (let index = evidence.length - 1; index >= 0; index--) {
    const item = evidence[index]
    if (item.session !== session || item.at < cutoff) { evidence.splice(index, 1); continue }
    if (mailboxId && item.mailbox_id === mailboxId || email && item.email === email.toLowerCase()) {
      const { at, session: ignored, ...result } = item
      return result
    }
  }
  return null
}
export function wrapMailboxInvoke<T extends (...args: any[]) => Promise<any>>(invoke: T): T {
  return (async (command: string, args: Record<string, any> = {}) => {
    const session = localStorage.getItem('token') || ''
    function capture(error: unknown, stage = command) {
      if (['add_external_mailbox', 'fetch_emails', 'send_smtp_email', 'recover_and_fetch_external_mailbox', 'recover_external_mailbox_session'].includes(command)) {
        const message = redactMailboxError(error, secretsFrom(args))
        const operation = command === 'send_smtp_email' ? 'send' : command === 'add_external_mailbox' ? 'verify' : 'receive'
        remember({ operation, mailbox_id: Number(args.mailboxId || 0) || undefined, email: String(args.email || args.fromEmail || args.from || '').toLowerCase(), client_diagnostic: {
          source: 'desktop', operation_id: crypto.randomUUID(), stage, error_summary: message,
          logs: [{ time_ms: Date.now(), level: 'ERROR', logger: `desktop.${stage}`, message }],
        } }, session)
      }
    }
    try {
      const result = await invoke(command, args)
      if (result?.success === false) capture(result.message || result.error || '邮箱操作失败')
      else if (result?.smtp_checked && result?.smtp_verified === false && result?.smtp_error) capture(result.smtp_error, `${command}.smtp`)
      return result
    } catch (error) {
      capture(error)
      throw error
    }
  }) as T
}
