export const MAIL_SYNC_INTERVAL_MINUTES = [1, 2, 5, 10, 15, 30, 60, 120, 240] as const
const STORAGE_KEY = 'mail.desktop.syncPreferences.v1'
const FALLBACK_INTERVAL_MS = 60 * 1000
const MIN_INTERVAL_MINUTES = 1
const MAX_INTERVAL_MINUTES = 1440

const validInterval = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= MIN_INTERVAL_MINUTES && Number(value) <= MAX_INTERVAL_MINUTES

function preferences() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    return value && typeof value === 'object' ? value : {}
  } catch { return {} }
}

export function getMailboxReceiveIntervalMs(mailboxId: number) {
  const prefs = preferences()
  const override = prefs.mailboxes?.[String(mailboxId)]?.receive_interval_minutes
  if (validInterval(override)) return override * 60000
  return validInterval(prefs.auto_interval_minutes) ? prefs.auto_interval_minutes * 60000 : FALLBACK_INTERVAL_MS
}
