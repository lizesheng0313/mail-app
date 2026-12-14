const key = 'workflow_browser_device'

export function browserDeviceId() {
  const current = localStorage.getItem(key)
  if (current && /^[a-f0-9]{32}$/.test(current)) return current
  const value = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
  localStorage.setItem(key, value)
  return value
}
