<template>
  <div ref="container" class="relative flex shrink-0 items-center gap-2 pb-1" @focusout="onFocusOut">
    <HoverTooltip :text="compose.label" placement="bottom">
      <router-link :to="compose.path" :aria-current="route.path === compose.path ? 'page' : undefined"
        :aria-label="compose.label" data-guide="compose"
        class="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary-600 text-white hover:bg-primary-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600">
        <PencilSquareIcon class="h-[18px] w-[18px]" /><span class="sr-only">{{ compose.label }}</span>
      </router-link>
    </HoverTooltip>
    <HoverTooltip :text="open ? '' : t('workspace.mailboxTools')" placement="bottom">
      <button ref="trigger" type="button" aria-haspopup="menu" :aria-expanded="open" data-guide="tools"
        :aria-label="t('workspace.mailboxTools')"
        class="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-primary-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
        :class="activeTool || open ? 'bg-primary-50 text-primary-700' : 'text-gray-600'"
        @click="toggle" @keydown.down.prevent="openMenu(0)" @keydown.up.prevent="openMenu(-1)" @keydown.esc.prevent="close(true)">
        <WrenchScrewdriverIcon class="h-[18px] w-[18px]" /><span class="sr-only">{{ t('workspace.mailboxTools') }}</span>
      </button>
    </HoverTooltip>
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
import HoverTooltip from '@/components/HoverTooltip/index.vue'
import { PencilSquareIcon, WrenchScrewdriverIcon } from '@heroicons/vue/24/outline'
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
