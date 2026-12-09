import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { isAndroidApp } from '@/services/clientPlatform'

const POSITION_KEY = 'unified_assistant_position'
const GREETING_KEY = 'unified_assistant_greeted'
const SIZE = 64

export function useAssistantLauncher(visible: Ref<boolean>) {
  const bottomInset = isAndroidApp() ? 64 : 0
  const position = ref<{ x: number; y: number } | null>(null)
  const viewport = ref({ width: window.innerWidth, height: window.innerHeight - bottomInset })
  const greeting = ref(false)
  let moved = false
  let stopDrag = () => {}
  let greetTimer: ReturnType<typeof setTimeout> | undefined
  let dismissTimer: ReturnType<typeof setTimeout> | undefined
  const bounded = (x: number, y: number) => ({
    x: Math.max(12, Math.min(x, window.innerWidth - SIZE - 12)),
    y: Math.max(12, Math.min(y, window.innerHeight - bottomInset - SIZE - 12)),
  })
  const style = computed(() => position.value
    ? { left: `${position.value.x}px`, top: `${position.value.y}px` }
    : { right: '24px', bottom: `${24 + bottomInset}px` })
  function interact() {
    greeting.value = false
    clearTimeout(greetTimer); clearTimeout(dismissTimer)
    sessionStorage.setItem(GREETING_KEY, '1')
  }
  function toggle() {
    interact()
    if (moved) { moved = false; return }
    visible.value = !visible.value
  }
  function start(event: PointerEvent) {
    if (event.button !== 0) return
    interact(); stopDrag(); moved = false
    const element = event.currentTarget as HTMLElement
    const rect = element.getBoundingClientRect()
    const origin = { x: rect.left, y: rect.top, px: event.clientX, py: event.clientY }
    const previous = position.value
    element.setPointerCapture?.(event.pointerId)
    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      if (Math.hypot(next.clientX - origin.px, next.clientY - origin.py) > 5) moved = true
      if (moved) position.value = bounded(origin.x + next.clientX - origin.px, origin.y + next.clientY - origin.py)
    }
    const end = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      if (next.type === 'pointercancel') { position.value = previous; moved = true }
      else if (moved && position.value) localStorage.setItem(POSITION_KEY, JSON.stringify(position.value))
      stopDrag()
    }
    stopDrag = () => {
      element.releasePointerCapture?.(event.pointerId)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  const resize = () => {
    viewport.value = { width: window.innerWidth, height: window.innerHeight - bottomInset }
    if (position.value) position.value = bounded(position.value.x, position.value.y)
  }
  const hideGreeting = () => { if (document.visibilityState === 'hidden') greeting.value = false }
  onMounted(() => {
    try {
      let saved = JSON.parse(localStorage.getItem(POSITION_KEY) || 'null')
      if (!saved) {
        const previous = JSON.parse(localStorage.getItem('live_chat_launcher_position') || 'null')
        if (Number.isFinite(previous?.x) && Number.isFinite(previous?.y)) {
          saved = { x: window.innerWidth - 88 + previous.x, y: window.innerHeight - 88 + previous.y }
        }
      }
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position.value = bounded(saved.x, saved.y)
    } catch {}
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', hideGreeting)
    if (!sessionStorage.getItem(GREETING_KEY)) {
      greetTimer = setTimeout(() => {
        if (visible.value || document.visibilityState === 'hidden') return
        greeting.value = true
        sessionStorage.setItem(GREETING_KEY, '1')
        dismissTimer = setTimeout(() => { greeting.value = false }, 8000)
      }, 20000)
    }
  })
  onBeforeUnmount(() => {
    stopDrag(); clearTimeout(greetTimer); clearTimeout(dismissTimer)
    window.removeEventListener('resize', resize)
    document.removeEventListener('visibilitychange', hideGreeting)
  })
  return { position, viewport, style, greeting, start, toggle, interact }
}
