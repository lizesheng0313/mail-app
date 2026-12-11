<template>
  <div ref="container" class="relative flex shrink-0 items-center gap-2 pb-1" @focusout="onFocusOut">
    <router-link
      :to="compose.path"
      :aria-current="route.path === compose.path ? 'page' : undefined"
      class="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary-600 px-3 text-xs font-medium text-white transition-colors hover:bg-primary-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
    >
      <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m16 4 4 4M4 20l4-1L20 7a2.83 2.83 0 0 0-4-4L4 15v5Z" /></svg>
      {{ compose.label }}
    </router-link>
    <button
      ref="trigger"
      type="button"
      aria-haspopup="menu"
      :aria-expanded="open"
      class="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors hover:bg-primary-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
      :class="activeTool ? 'bg-primary-50 text-primary-700' : 'text-gray-600'"
      @click="toggle"
      @keydown.down.prevent="openMenu(0)"
      @keydown.up.prevent="openMenu(-1)"
      @keydown.esc.prevent="close(true)"
    >
      {{ t('workspace.mailboxTools') }}
      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6" /></svg>
    </button>
    <div
      v-if="open"
      role="menu"
      :aria-label="t('workspace.mailboxTools')"
      class="absolute right-0 top-full z-[80] mt-1 min-w-36 max-w-[calc(100vw-2rem)] rounded-lg border border-gray-200 bg-white p-1 shadow-lg"
      @keydown="onMenuKeydown"
    >
      <router-link
        v-for="item in tools"
        :key="item.path"
        :to="item.path"
        role="menuitem"
        tabindex="-1"
        :aria-current="route.path === item.path ? 'page' : undefined"
        class="block whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors hover:bg-primary-50 focus:bg-primary-50 focus:outline-none"
        :class="route.path === item.path ? 'bg-primary-50 text-primary-700' : 'text-gray-700'"
        @click="close()"
      >{{ item.label }}</router-link>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'

type Entry = { path: string; label: string }
const props = defineProps<{ compose: Entry; tools: Entry[] }>()
const { t } = useI18n()
const route = useRoute()
const open = ref(false)
const container = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const activeTool = computed(() => props.tools.some(item => item.path === route.path))
const items = () => [...(container.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') || [])]

async function openMenu(index = 0) {
  open.value = true
  await nextTick()
  const links = items()
  links[index < 0 ? links.length - 1 : index]?.focus()
}
function close(restoreFocus = false) {
  open.value = false
  if (restoreFocus) trigger.value?.focus()
}
function toggle() {
  if (open.value) close()
  else void openMenu()
}
function onMenuKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close(true)
    return
  }
  const links = items()
  const index = links.indexOf(document.activeElement as HTMLElement)
  let target: number
  if (event.key === 'ArrowDown') target = (index + 1) % links.length
  else if (event.key === 'ArrowUp') target = (index + links.length - 1) % links.length
  else if (event.key === 'Home') target = 0
  else if (event.key === 'End') target = links.length - 1
  else return
  event.preventDefault()
  links[target]?.focus()
}
function onPointerDown(event: PointerEvent) {
  if (event.target instanceof Node && !container.value?.contains(event.target)) close()
}
function onFocusOut(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !container.value?.contains(event.relatedTarget)) close()
}
watch(() => route.fullPath, () => close())
onMounted(() => document.addEventListener('pointerdown', onPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown))
</script>
