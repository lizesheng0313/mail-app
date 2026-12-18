<template>
  <div
    ref="triggerRef"
    class="inline-flex"
    @mouseenter="showTooltip"
    @mouseleave="hideTooltip"
    @focusin="showTooltip"
    @focusout="hideTooltip"
    @click.capture="hideTooltip"
    @keydown.esc="hideTooltip"
  >
    <slot />
  </div>

  <Teleport :to="portal">
    <div
      v-if="visible && text"
      ref="tipRef" role="tooltip"
      class="pointer-events-none fixed z-[12500] max-w-[calc(100vw-16px)] break-words rounded bg-gray-800 px-2 py-1 text-xs text-white shadow-sm"
      :style="tooltipStyle"
    >
      {{ text }}
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, ref, shallowRef, watch } from 'vue'

type Placement = 'top' | 'bottom' | 'left' | 'right'

const props = withDefaults(defineProps<{
  text?: string
  placement?: Placement
}>(), {
  text: '',
  placement: 'top'
})

const visible = ref(false)
const portal = shallowRef<Element | string>('body')
const triggerRef = ref<HTMLElement | null>(null)
const tooltipStyle = ref<Record<string, string>>({})

const tipRef = ref<HTMLElement>()
const updateTooltipPosition = () => {
  if (!triggerRef.value || !tipRef.value) return
  const rect = triggerRef.value.getBoundingClientRect()
  const { offsetWidth: width, offsetHeight: height } = tipRef.value
  const gap = 8
  let x = rect.left + (rect.width - width) / 2
  let y = rect.top + (rect.height - height) / 2
  if (props.placement === 'left' || props.placement === 'right') {
    const left = props.placement === 'left' ? rect.left >= width + gap : rect.right + width + gap > window.innerWidth
    x = left ? rect.left - width - gap : rect.right + gap
  } else {
    const top = props.placement === 'top' ? rect.top >= height + gap : rect.bottom + height + gap > window.innerHeight
    y = top ? rect.top - height - gap : rect.bottom + gap
  }
  tooltipStyle.value = {
    left: Math.max(gap, Math.min(window.innerWidth - width - gap, x)) + 'px',
    top: Math.max(gap, Math.min(window.innerHeight - height - gap, y)) + 'px'
  }
}

const showTooltip = async () => {
  if (!props.text) return
  portal.value = document.fullscreenElement || 'body'
  visible.value = true
  await nextTick()
  updateTooltipPosition()
}

const hideTooltip = () => {
  visible.value = false
}
watch(visible, (shown, _, onCleanup) => {
  if (!shown) return
  window.addEventListener('scroll', hideTooltip, true)
  window.addEventListener('resize', hideTooltip)
  document.addEventListener('fullscreenchange', hideTooltip)
  onCleanup(() => {
    window.removeEventListener('scroll', hideTooltip, true)
    window.removeEventListener('resize', hideTooltip)
    document.removeEventListener('fullscreenchange', hideTooltip)
  })
})
</script>
