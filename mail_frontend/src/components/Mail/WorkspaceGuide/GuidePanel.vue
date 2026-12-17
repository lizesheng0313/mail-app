<template>
  <Teleport to="body">
    <template v-if="step">
      <div aria-hidden="true" class="guide-ring pointer-events-none fixed rounded-xl" :style="ringStyle" />
      <section ref="panel" role="dialog" aria-modal="false" :aria-label="t(titles[step])"
        class="guide-panel fixed rounded-2xl border border-slate-200 bg-white p-4 text-slate-800"
        :style="cardStyle" @keydown.esc.prevent.stop="dismiss" @keydown.left.prevent="advance(-1)" @keydown.right.prevent="advance(1)">
        <span class="guide-arrow" :class="{ above }" :style="{ left: arrow + 'px' }" aria-hidden="true" />
        <div class="flex items-center justify-between gap-4">
          <div class="flex items-center gap-1" aria-hidden="true">
            <span v-for="(_, i) in steps" :key="i" class="h-1 rounded-full"
              :class="i === index ? 'w-5 bg-primary-600' : i < index ? 'w-2 bg-primary-400' : 'w-2 bg-slate-200'" />
          </div>
          <span class="text-xs font-medium tabular-nums text-slate-500">{{ index + 1 }} / {{ steps.length }}</span>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <h3 class="mb-1 mt-3 text-base font-semibold">{{ t(titles[step]) }}</h3>
          <p class="text-sm leading-6 text-slate-600">{{ description }}</p>
        </div>
        <footer class="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <button type="button" class="mr-auto rounded-md py-1.5 text-slate-500 hover:text-slate-800" @click="dismiss">{{ t('workspaceGuide.skip') }}</button>
          <button v-if="index" type="button" class="rounded-lg px-2 py-2 hover:bg-slate-100" @click="advance(-1)">{{ t('workspaceGuide.back') }}</button>
          <button ref="nextButton" type="button" class="rounded-lg bg-primary-600 px-4 py-2 font-medium text-white hover:bg-primary-700"
            @click="advance(1)">{{ t(index + 1 === steps.length ? 'workspaceGuide.done' : 'workspaceGuide.next') }}</button>
        </footer>
      </section>
    </template>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue'
import { useI18n } from 'vue-i18n'
import { guideProgress } from './progress'
import { guideMessages } from './guideMessages'
import { plans, targetFor, titles, type GuidePage, type Step } from './steps'

const props = defineProps<{ userId: number; page: GuidePage; manual: boolean }>()
const progress = guideProgress(props.userId, props.page)
const plan: readonly Step[] = plans[props.page]
const { t, locale } = useI18n()
const { t: guideText } = useI18n({ useScope: 'local', messages: guideMessages })
const steps = ref<Step[]>([])
const index = ref(0)
const step = computed(() => steps.value[index.value])
const description = computed(() => {
  if (props.page === 'hosted' && step.value === 'random') return guideText('workspaceGuide.hostedRandom')
  if (props.page === 'external' && step.value === 'refresh') return guideText('workspaceGuide.externalRefresh')
  return guideText('workspaceGuide.' + step.value)
})
const panel = ref<HTMLElement>()
const nextButton = ref<HTMLButtonElement>()
const ringStyle = ref<CSSProperties>({ visibility: 'hidden' })
const cardStyle = ref<CSSProperties>({ visibility: 'hidden' })
const above = ref(false)
const arrow = ref(0)
let previousFocus: HTMLElement | null = null
let activeTarget: HTMLElement | undefined
let disposed = false
let frame = 0
let timer: ReturnType<typeof setTimeout>
let observer: MutationObserver | undefined
let fallbackTimer: ReturnType<typeof setTimeout> | undefined
let fallbackExpired = false

function hasDialog() {
  return !!document.querySelector('[aria-modal="true"], .app-dialog-overlay [role="dialog"]')
}

function hideUntilVisible() {
  activeTarget?.removeAttribute('data-guide-active')
  activeTarget = undefined
  ringStyle.value = { visibility: 'hidden' }
  cardStyle.value = { visibility: 'hidden' }
}

function position() {
  if (disposed) return
  const target = step.value && targetFor(step.value)
  if (!target || !panel.value || hasDialog()) return hideUntilVisible()
  if (target !== activeTarget) {
    activeTarget?.removeAttribute('data-guide-active')
    activeTarget = target
    activeTarget?.setAttribute('data-guide-active', '')
  }
  const r = target.getBoundingClientRect()
  const { offsetWidth: width, offsetHeight: height } = panel.value
  const center = r.left + r.width / 2
  const left = Math.max(12, Math.min(window.innerWidth - width - 12, center - width / 2))
  above.value = r.bottom + height + 26 > window.innerHeight && r.top > window.innerHeight - r.bottom
  const top = above.value ? r.top - height - 14 : r.bottom + 14
  ringStyle.value = { left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' }
  cardStyle.value = { left: left + 'px', top: Math.max(10, Math.min(window.innerHeight - height - 10, top)) + 'px' }
  arrow.value = Math.max(20, Math.min(width - 20, center - left))
}

function reflow() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    if (disposed || !step.value) return
    if (hasDialog()) return hideUntilVisible()
    const current = step.value
    const available = plan.filter(s => targetFor(s))
    if (!available.length) return hideUntilVisible()
    steps.value = available
    index.value = available.includes(current) ? available.indexOf(current) : Math.min(index.value, available.length - 1)
    nextTick(position)
  })
}
function advance(delta: number) {
  const next = index.value + delta
  if (next < 0) return
  if (next >= steps.value.length) return dismiss()
  index.value = next
}
watch(step, current => {
  if (current && !disposed) progress.remember(current)
}, { flush: 'post' })
watch([step, () => locale?.value], () => nextTick(position))

function stopWaiting() {
  clearTimeout(timer)
  clearTimeout(fallbackTimer)
  observer?.disconnect()
  document.removeEventListener('visibilitychange', start)
}

function stop() {
  disposed = true
  activeTarget?.removeAttribute('data-guide-active')
  activeTarget = undefined
  stopWaiting()
  cancelAnimationFrame(frame)
  window.removeEventListener('resize', reflow)
  window.removeEventListener('scroll', reflow, true)
}
function dismiss() {
  if (hasDialog()) return
  progress.finish()
  if (panel.value?.contains(document.activeElement)) previousFocus?.focus({ preventScroll: true })
  stop()
  steps.value = []
}

// Watch controls opening/closing without treating a click elsewhere as a dismissal.
const observeOptions = { childList: true, subtree: true, attributeFilter: ['aria-modal', 'aria-current'] }
function waitForControls() {
  if (disposed) return
  observer = new MutationObserver(start)
  observer.observe(document.body, observeOptions)
  document.addEventListener('visibilitychange', start)
  void start()
}

async function start() {
  if (disposed || document.hidden || hasDialog()) return
  const anchor = props.page === 'hosted' ? 'random' : plan[0]
  if (!targetFor(anchor)) return
  if (!props.manual && progress.read() === null) {
    stopWaiting()
    const status = await progress.claim()
    if (status && !progress.finished()) waitForControls()
    return
  }
  if (props.manual) void progress.claim()
  const saved = props.manual ? null : progress.read()
  const wanted = plan.find(s => s === saved)
  const available = plan.filter(s => targetFor(s))
  // Group headers and mailbox actions may render after the initial list request.
  if (wanted && !available.includes(wanted) && !fallbackExpired) {
    fallbackTimer ??= setTimeout(() => {
      fallbackExpired = true
      void start()
    }, 1500)
    return
  }
  stopWaiting()
  const startAt = wanted ? plan.indexOf(wanted) : 0
  const next = available.findIndex(s => plan.indexOf(s) >= startAt)
  index.value = next >= 0 ? next : available.length - 1
  steps.value = available
  previousFocus = document.activeElement as HTMLElement | null
  await nextTick()
  if (disposed) return
  position()
  nextButton.value?.focus({ preventScroll: true })
  window.addEventListener('resize', reflow)
  window.addEventListener('scroll', reflow, true)
  observer = new MutationObserver(changes => {
    if (changes.some(change => !panel.value?.contains(change.target))) reflow()
  })
  observer.observe(document.body, observeOptions)
}

onMounted(() => {
  if (props.manual) waitForControls()
  else if (!progress.finished()) timer = setTimeout(waitForControls, 250)
})
onBeforeUnmount(stop)
</script>

<style scoped>
.guide-ring { z-index: 10051; border: 2px solid #16a34a; box-shadow: 0 0 0 5px #22c55e20; }
.guide-panel {
  z-index: 10052;
  width: min(320px, calc(100vw - 24px));
  box-shadow: 0 12px 40px #0f372624, 0 3px 8px #0f37260d;
}
.guide-arrow {
  position: absolute; top: -6px; width: 11px; height: 11px;
  border: solid #e2e8f0; border-width: 1px 0 0 1px;
  background: white; transform: translateX(-50%) rotate(45deg);
}
.guide-arrow.above { top: auto; bottom: -6px; transform: translateX(-50%) rotate(225deg); }
@media (max-height: 360px) {
  .guide-panel { max-height: calc(100dvh - 20px); overflow: auto; }
}
</style>
