import { getApiBaseURL } from '@/services/api'

export const DEFAULT_COFFEE_COPY = {
  headline: '老板，累了就点杯咖啡吧',
  body: '出去走走，顺路把好心情带回来。'
}
const PREVIOUS_COPY_KEY = 'coffee-promotion-previous-copy'

export async function generateCoffeeCopy() {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 35_000)
  try {
    let previous
    try {
      const stored = JSON.parse(localStorage.getItem(PREVIOUS_COPY_KEY) || 'null')
      if (typeof stored?.headline === 'string' && stored.headline.length <= 24
        && typeof stored?.body === 'string' && stored.body.length <= 36) {
        previous = { headline: stored.headline, body: stored.body }
      }
    } catch { /* Storage can be unavailable. */ }
    const response = await fetch(`${getApiBaseURL()}/ai/coffee-promotion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ previous }),
      signal: controller.signal
    })
    if (!response.ok) throw new Error('Coffee copy unavailable')
    const result = await response.json()
    const data = result.data
    if (result.code !== 0 || typeof data?.headline !== 'string' || typeof data?.body !== 'string'
      || !data.headline.trim() || data.headline.length > 24 || !data.body.trim() || data.body.length > 36) {
      throw new Error('Invalid coffee copy')
    }
    const copy = { headline: data.headline, body: data.body }
    try {
      localStorage.setItem(PREVIOUS_COPY_KEY, JSON.stringify(copy))
    } catch { /* The copy remains usable without storage. */ }
    return copy
  } finally {
    clearTimeout(timeout)
  }
}
