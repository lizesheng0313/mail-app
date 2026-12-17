import api from '@/services/api'
import { plans, type GuidePage, type Step } from './steps'

// Keep the previous "already seen" marker so an upgrade does not replay old guides.
const seen = '1'
const memory = new Map<string, string>()
const pending = new Map<string, Promise<string | null>>()
const resetSignal = 'workspace-guides-reset'
const cacheKey = (userId: number, page: GuidePage) => 'workspace-guide:' + userId + ':' + page

function clearProgress(userId: number) {
  for (const page of Object.keys(plans) as GuidePage[]) {
    const key = cacheKey(userId, page)
    pending.delete(key)
    memory.delete(key)
    try { sessionStorage.removeItem(key) } catch { /* Storage is optional. */ }
  }
}

window.addEventListener('storage', event => {
  if (event.key === resetSignal && event.newValue) clearProgress(Number(event.newValue.split(':')[0]))
})

export async function resetGuides(userId: number, page?: GuidePage | null) {
  const token = localStorage.getItem('token')
  const result: any = await api.post('/users/me/workspace-guides/reset', null, {
    params: page ? { current_page: page } : {}, suppressErrorMessage: true
  } as any)
  if (token !== localStorage.getItem('token') || result.code !== 0) throw new Error()
  clearProgress(userId)
  if (page) guideProgress(userId, page).remember(plans[page][0])
  try { localStorage.setItem(resetSignal, userId + ':' + Date.now()) } catch { /* This tab is already reset. */ }
}

export function guideProgress(userId: number, page: GuidePage) {
  const key = cacheKey(userId, page)

  function read() {
    if (memory.has(key)) return memory.get(key)!
    try { return sessionStorage.getItem(key) }
    catch { return null }
  }

  function save(value: Step | typeof seen) {
    try { sessionStorage.setItem(key, value); memory.delete(key) }
    catch { memory.set(key, value) }
  }

  // A route can unmount before the first response. A second visit shares that request.
  function claim() {
    const current = read()
    if (current !== null) return Promise.resolve(current)
    const existing = pending.get(key)
    if (existing) return existing
    const request: Promise<string | null> = api.post('/users/me/workspace-guides/' + page + '/claim', null, { suppressErrorMessage: true } as any)
      .then((res: any) => {
        if (pending.get(key) !== request || res.code !== 0 || typeof res.data?.show !== 'boolean') return null
        if (read() === null) save(res.data.show ? plans[page][0] : seen)
        return read()
      })
      .catch(() => null)
      .finally(() => { if (pending.get(key) === request) pending.delete(key) })
    pending.set(key, request)
    return request
  }

  return { claim, read, remember: (step: Step) => save(step), finish: () => save(seen), finished: () => read() === seen }
}
