import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { isAndroidApp } from '@/services/clientPlatform'
import { workflowAssistant } from '@/services/unifiedAssistant'

const POSITION_KEY = 'unified_assistant_position'
const PANEL_POSITION_KEY = 'unified_assistant_panel_position'
const GREETING_KEY = 'unified_assistant_greeted'
const SIZE = 64

export function useAssistantLauncher(visible: Ref<boolean>, onToggle?: (opened: boolean) => void) {
  const bottomInset = isAndroidApp() ? 64 : 0
  const position = ref<{ x: number; y: number } | null>(null)
  const panelPosition = ref<{ x: number; y: number } | null>(null)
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
  // Avoid the open node panel without changing the user's saved position.
  const anchorPosition = computed(() => {
    const point = position.value
    const editor = workflowAssistant.value
    if (!editor) return point
    const right = editor.paletteRight?.value
    const leftEdge = right ? 0 : 256
    const rightEdge = viewport.value.width - (right ? 256 : 0)
    const side = editor.propertiesSide?.value
    const minX = leftEdge + (side === 'left' ? 352 : 0)
    const maxX = rightEdge - SIZE - (side === 'right' ? 352 : 0)
    if (point && point.x >= minX && point.x <= maxX) return point
    return right ? { x: rightEdge - SIZE - 24, y: viewport.value.height - SIZE - 24 } : null
  })
  const style = computed(() => anchorPosition.value
    ? { left: `${anchorPosition.value.x}px`, top: `${anchorPosition.value.y}px` }
    : { right: '24px', bottom: `${24 + bottomInset}px` })
  const panelSize = computed(() => ({ width: Math.min(400, viewport.value.width - 24), height: Math.min(600, viewport.value.height - 32) }))
  const boundedPanel = (x: number, y: number) => ({
    x: Math.max(12, Math.min(x, viewport.value.width - panelSize.value.width - 12)),
    y: Math.max(12, Math.min(y, viewport.value.height - panelSize.value.height - 12)),
  })
  const panelStyle = computed(() => {
    const size = panelSize.value
    const anchor = anchorPosition.value || { x: viewport.value.width - 88, y: viewport.value.height - 88 }
    const point = boundedPanel(panelPosition.value?.x ?? anchor.x - size.width + SIZE,
      panelPosition.value?.y ?? anchor.y + SIZE - size.height)
    return { left: `${point.x}px`, top: `${point.y}px`, width: `${size.width}px`, height: `${size.height}px` }
  })
  function interact() {
    greeting.value = false
    clearTimeout(greetTimer); clearTimeout(dismissTimer)
    sessionStorage.setItem(GREETING_KEY, '1')
  }
  function toggle() {
    interact()
    if (moved) { moved = false; return }
    visible.value = !visible.value
    onToggle?.(visible.value)
  }
  function start(event: PointerEvent) { startDrag(event, false) }
  function startPanel(event: PointerEvent) {
    if ((event.target as Element).closest('button, a, input, textarea, select')) return
    startDrag(event, true)
  }
  function startDrag(event: PointerEvent, panel: boolean) {
    if (event.button !== 0 || event.isPrimary === false) return
    interact(); stopDrag()
    if (!panel) moved = false
    let dragged = false
    const target = panel ? panelPosition : position
    const clamp = panel ? boundedPanel : bounded
    const element = event.currentTarget as HTMLElement
    const rect = (panel ? element.closest('.unified-panel')! : element).getBoundingClientRect()
    const origin = { x: rect.left, y: rect.top, px: event.clientX, py: event.clientY }
    const previous = target.value
    element.setPointerCapture?.(event.pointerId)
    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      if (Math.hypot(next.clientX - origin.px, next.clientY - origin.py) > 5) dragged = true
      if (!panel) moved = dragged
      if (dragged) target.value = clamp(origin.x + next.clientX - origin.px, origin.y + next.clientY - origin.py)
    }
    const end = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return
      if (next.type === 'pointercancel') { target.value = previous; if (!panel) moved = true }
      else if (dragged && target.value) localStorage.setItem(panel ? PANEL_POSITION_KEY : POSITION_KEY, JSON.stringify(target.value))
      stopDrag()
    }
    stopDrag = () => {
      if (element.hasPointerCapture?.(event.pointerId)) element.releasePointerCapture?.(event.pointerId)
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
    if (panelPosition.value) panelPosition.value = boundedPanel(panelPosition.value.x, panelPosition.value.y)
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
    try {
      const savedPanel = JSON.parse(localStorage.getItem(PANEL_POSITION_KEY) || 'null')
      if (Number.isFinite(savedPanel?.x) && Number.isFinite(savedPanel?.y)) panelPosition.value = boundedPanel(savedPanel.x, savedPanel.y)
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
  return { position: anchorPosition, viewport, style, panelStyle, greeting, start, startPanel, toggle, interact }
}
