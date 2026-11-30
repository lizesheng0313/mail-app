export const getPasswordRetryAfter = (value: any): number => {
  const response = value?.response || value
  const payload = response?.data?.code !== undefined ? response.data : response
  const seconds = Number(payload?.data?.retry_after_seconds)
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds)

  const header = response?.headers?.['retry-after']
  if (header) {
    const seconds = Number(header)
    if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds)
    const deadline = Date.parse(header)
    if (Number.isFinite(deadline)) return Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  }
  return response?.status === 429 ? 60 : 0
}

const storageKey = (email: string) => `password-cooldown:${email.trim().toLowerCase()}`

export const readPasswordCooldown = (email: string): number => {
  if (!email.trim()) return 0
  try {
    const deadline = Number(sessionStorage.getItem(storageKey(email)))
    return Number.isFinite(deadline) && deadline > Date.now() ? deadline : 0
  } catch {
    return 0
  }
}

export const savePasswordCooldown = (email: string, seconds: number): number => {
  if (!email.trim() || !Number.isFinite(seconds) || seconds <= 0) return 0
  const deadline = Date.now() + Math.ceil(seconds) * 1000
  try {
    sessionStorage.setItem(storageKey(email), String(deadline))
  } catch {
    // 当前页面仍显示倒计时。
  }
  return deadline
}

export const clearPasswordCooldown = (email: string) => {
  try {
    sessionStorage.removeItem(storageKey(email))
  } catch {
    // 存储不可用时不影响登录或找回密码。
  }
}
