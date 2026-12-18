<template>
  <button v-if="!expanded" :class="onRight ? 'right-3' : 'left-3'" class="absolute top-3 z-20 flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 shadow-sm hover:text-primary-700"
    type="button" :aria-expanded="false" @click="toggle">
    <SquaresPlusIcon class="h-4 w-4 text-primary-600" />{{ t('workflowCanvas.pickNode') }}
  </button>
  <div v-if="expanded && narrow" class="absolute inset-0 z-30 bg-slate-900/20" @click="toggle" />
  <aside v-if="expanded" :aria-label="t('workflowCanvas.pickNode')" @keydown.esc.stop="toggle"
    @pointerdown="startPointer" @dragstart.capture="avoidNativeDuplicate"
    class="workflow-palette flex min-h-0 w-64 shrink-0 flex-col border-gray-200 bg-white text-[13px] text-slate-700"
    :class="narrow ? 'absolute inset-y-0 left-0 z-40 max-w-[90%] shadow-xl' : onRight ? 'order-last border-l' : 'border-r'">
    <div class="flex items-center justify-between px-3 pb-2 pt-3">
      <h2 class="mr-auto pl-1 font-semibold text-slate-900">{{ t('workflowCanvas.pickNode') }}</h2>
      <HoverTooltip v-if="!narrow" :text="dockLabel" placement="bottom">
        <button type="button" class="rounded-md p-1.5 text-slate-500 hover:bg-gray-100" :aria-label="dockLabel" @click="switchSide">
          <ArrowsRightLeftIcon class="h-4 w-4" />
        </button>
      </HoverTooltip>
      <HoverTooltip :text="t('workflowCanvas.collapseNodes')" placement="bottom">
        <button type="button" class="rounded-md p-1.5 text-slate-500 hover:bg-gray-100"
          :aria-label="t('workflowCanvas.collapseNodes')" :aria-expanded="true" @click="toggle">
          <ChevronDoubleLeftIcon class="h-4 w-4" :class="{ 'rotate-180': onRight }" />
        </button>
      </HoverTooltip>
    </div>
    <div class="relative mx-3 mb-3">
      <MagnifyingGlassIcon class="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-gray-400" />
      <input v-model="search" type="search" :placeholder="t('workflowCanvas.searchNodes')" :aria-label="t('workflowCanvas.searchNodes')"
        class="h-8 w-full rounded-lg border border-gray-200 bg-gray-50 pl-8 pr-2 text-xs outline-none focus:border-primary-400 focus:bg-white" />
    </div>
    <button v-if="targetTitle" type="button" class="mx-3 mb-3 flex items-center justify-between gap-2 rounded-lg bg-violet-50 px-2 py-2 text-left text-xs text-violet-800"
      @click="emit('untarget')">
      <span class="truncate">{{ t('workflowCanvas.frames.target', { name: targetTitle }) }}</span>
      <XMarkIcon class="h-4 w-4 shrink-0" />
    </button>
    <div ref="scrollArea" class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-5">
      <section v-if="templates.length" class="mb-3" data-category="templates">
        <button type="button" class="mb-1.5 flex w-full items-center gap-2 py-1.5 text-left text-xs font-medium text-gray-700"
          :aria-expanded="isOpen('templates')" @click="toggleGroup('templates')">
          <ChevronDownIcon class="h-3.5 w-3.5 text-gray-400" :class="{ '-rotate-90': !isOpen('templates') }" />
          {{ t('workflowCanvas.templates.title') }}
          <span class="ml-auto text-[11px] font-normal text-gray-400">{{ templates.length }}</span>
        </button>
        <div v-if="isOpen('templates')" class="space-y-2">
          <button v-for="item in templates" :key="item.id" type="button" :disabled="locked"
            :data-tool-name="'template:' + item.id"
            class="flex w-full items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50/50 p-2 text-left text-xs font-medium text-slate-800 hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-50"
            :draggable="!narrow && !locked" @dragstart="dragTemplate($event, item.id)" @dragend="emit('drag', '')"
            @click="drawer = false; emit('add', 'template:' + item.id)">
            <span class="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-white text-emerald-600 shadow-sm">
              <RectangleStackIcon class="h-[18px] w-[18px]" />
            </span>
            <span class="min-w-0 flex-1 break-words">{{ t(item.title) }}
              <span class="mt-0.5 block text-[11px] font-normal text-slate-500">{{ t('workflowCanvas.templates.nodes', { count: item.steps.length }) }}</span>
            </span>
            <ChevronRightIcon class="h-3.5 w-3.5 shrink-0 text-gray-400" />
          </button>
        </div>
      </section>
      <section v-if="frames.length" data-category="frames" class="mb-3">
        <button type="button" class="mb-1.5 flex w-full items-center gap-2 py-1.5 text-left text-xs font-medium text-gray-700"
          :aria-expanded="isOpen('frames')" @click="toggleGroup('frames')">
          <ChevronDownIcon class="h-3.5 w-3.5 text-gray-400" :class="{ '-rotate-90': !isOpen('frames') }" />
          {{ t('workflowCanvas.frames.title') }}
          <span class="ml-auto text-[11px] font-normal text-gray-400">{{ frames.length }}</span>
        </button>
        <div v-if="isOpen('frames')" class="palette-grid grid grid-cols-2 gap-2">
          <WorkflowNodeCard v-for="item in frames" :key="item.name" :item="item" :title="item.title"
            :icon="item.name === groupTool ? RectangleStackIcon : ArrowPathIcon" tone="bg-violet-50 text-violet-600"
            :locked="locked" :narrow="narrow" :blocked="false" @add="activate" @drag="emit('drag', $event)" />
        </div>
      </section>
      <section v-if="apiGroups.length" class="mb-3" data-category="platform">
        <button type="button" class="mb-1.5 flex w-full items-center gap-2 py-1.5 text-left text-xs font-medium text-gray-700"
          :aria-expanded="isOpen('platform')" @click="toggleGroup('platform')">
          <ChevronDownIcon class="h-3.5 w-3.5 text-gray-400 transition-transform" :class="{ '-rotate-90': !isOpen('platform') }" />
          {{ groupTitle('platform') }}
          <span class="ml-auto text-[11px] font-normal text-gray-400">{{ apiCount }}</span>
        </button>
        <div v-if="isOpen('platform')" class="mt-1 divide-y divide-gray-100">
          <section v-for="group in apiGroups" :key="group.key" :data-api-group="group.key">
            <button type="button" class="flex w-full items-center gap-2 py-2 pl-1 text-left text-xs font-medium text-slate-700 hover:text-primary-700"
              :aria-expanded="isOpen(group.key)" @click="toggleGroup(group.key)">
              <ChevronDownIcon class="h-3.5 w-3.5 text-gray-400 transition-transform" :class="{ '-rotate-90': !isOpen(group.key) }" />
              {{ group.title }}
              <span class="ml-auto pr-1 text-[11px] tabular-nums text-gray-400">{{ group.items.length }}</span>
            </button>
            <div v-if="isOpen(group.key)" class="palette-grid grid grid-cols-2 gap-2 pb-2">
              <WorkflowNodeCard v-for="item in group.items" :key="item.name" :item="item" :title="item.title"
                :icon="group.icon" :tone="group.tone" :locked="locked" :narrow="narrow" :blocked="blocked(item)"
                :restriction="restriction(item) ? t(restriction(item)) : ''" @add="activate" @drag="emit('drag', $event)" />
            </div>
          </section>
        </div>
      </section>
      <section v-for="group in groups" :key="group.key" class="palette-category mb-3" :data-category="group.key">
        <button type="button" class="mb-1.5 flex w-full items-center gap-2 py-1.5 text-left text-xs font-medium text-gray-700"
          :aria-expanded="isOpen(group.key)" @click="toggleGroup(group.key)">
          <ChevronDownIcon class="h-3.5 w-3.5 text-gray-400 transition-transform" :class="{ '-rotate-90': !isOpen(group.key) }" />
          <span>{{ groupTitle(group.key) }}</span>
          <span class="ml-auto text-[11px] font-normal text-gray-400">{{ group.items.length + (group.directories ? 1 : 0) }}</span>
        </button>
        <template v-if="isOpen(group.key)">
          <div v-if="group.key === 'browser'" class="mb-2 space-y-2 text-[11px]">
            <div class="flex items-center gap-1 text-slate-500" data-browser="local">
              <ComputerDesktopIcon class="h-3.5 w-3.5" />
              {{ desktop ? (browserChannel ?? t('common.loading')) : t('workflowBrowser.desktopOnly') }}
            </div>
            <div v-if="desktop && browserChannel === ''" role="status" class="text-amber-700">{{ t('workflowBrowser.unavailable') }}</div>
            <button v-if="desktop && (previous || otherDevice)" type="button" class="text-left text-primary-700"
              :disabled="locked || !browserChannel" @click="drawer = false; emit('browser')">
              {{ previous ? t('workflowBrowser.convert', { count: previous }) : t('workflowBrowser.bind') }}
            </button>
          </div>
          <button v-if="group.directories" type="button" class="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-slate-700 hover:bg-gray-50 hover:text-primary-700 disabled:opacity-50"
            :disabled="locked" @click="drawer = false; emit('directories')">
            <FolderIcon class="h-4 w-4 shrink-0 text-slate-500" />
            {{ t('workflowCanvas.localDirectories') }}
            <ChevronRightIcon class="ml-auto h-3.5 w-3.5 text-gray-400" />
          </button>
          <div v-if="group.visible.length" class="palette-grid grid grid-cols-2 gap-2">
            <WorkflowNodeCard v-for="item in group.visible" :key="item.name" :item="item" :title="stepTitle(item)"
              :icon="actionIcon(item) || group.icon" :tone="group.tone" :locked="locked" :narrow="narrow" :blocked="blocked(item)"
              @add="activate" @drag="emit('drag', $event)" />
          </div>
          <button v-if="group.key === 'browser' && !query && group.items.length > commonActions.length" type="button"
            class="mt-1 flex w-full items-center justify-center gap-1 rounded-md py-1.5 text-xs text-slate-500 hover:bg-gray-50 hover:text-primary-700"
            :aria-expanded="showAll" @click="showAll = !showAll">
            {{ t(showAll ? 'workflowEditor.collapse' : 'common.more') }}
            <ChevronDownIcon class="h-3.5 w-3.5" :class="{ 'rotate-180': showAll }" />
          </button>
        </template>
      </section>
      <p v-if="query && !frames.length && !templates.length && !groups.length && !apiGroups.length" class="py-5 text-center text-xs text-slate-500">{{ t('workflowCanvas.empty') }}</p>
    </div>
  </aside>
  <Teleport to="body">
    <div v-if="floating" :style="{ left: floating.x + 12 + 'px', top: floating.y + 12 + 'px' }"
      class="pointer-events-none fixed z-[5000] max-w-48 truncate rounded-lg border border-primary-300 bg-white px-3 py-2 text-xs font-medium text-primary-800 shadow-lg"
      aria-hidden="true">{{ floating.title }}</div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import { showMessage } from '@/utils/message'
import HoverTooltip from '@/components/HoverTooltip/index.vue'
import {
  CameraIcon, ComputerDesktopIcon, CursorArrowRaysIcon, DocumentTextIcon, PencilSquareIcon,
  ArrowsRightLeftIcon, ArrowPathIcon, BellIcon, ChevronDoubleLeftIcon, ChevronDownIcon, ChevronRightIcon,
  ClockIcon, EnvelopeIcon, FolderIcon, GlobeAltIcon, MagnifyingGlassIcon, RectangleStackIcon,
  SparklesIcon, Squares2X2Icon, SquaresPlusIcon, VariableIcon, WindowIcon, XMarkIcon
} from '@heroicons/vue/24/outline'

import WorkflowNodeCard from './WorkflowNodeCard.vue'
import { isPlatform, matchesNode, platformRestriction, platformSection, sectionKeys, type PlatformSection, type PaletteStep as Step } from './platformNodes'
import { taskTemplates } from './taskTemplates'
import { groupTool, isLoop } from './frameCanvas'
import { notificationAliases, notificationKey } from './notificationNodes'
import { providers } from '@/components/Mail/MailboxPicker/api'
import { extractionLabel, isMailExtractor } from './mailExtraction'
const props = defineProps<{
  steps: Step[]; desktop: boolean; locked: boolean; startCollapsed: boolean
  browserChannel?: string; previous: number; otherDevice: boolean; targetTitle?: string
}>()
const emit = defineEmits<{ add: [name: string]; drag: [name: string]; browser: []; directories: []; dock: [right: boolean]; untarget: []
  place: [name: string, point: { x: number; y: number }] }>()
const { t, te } = useI18n()
const media = window.matchMedia?.('(max-width: 959px)')
const narrow = ref(media?.matches ?? false)
const collapsed = ref(props.startCollapsed)
const drawer = ref(false)
const expanded = computed(() => narrow.value ? drawer.value : !collapsed.value)
// Use pointer coordinates inside the app. Some desktop webviews intercept native file drops.
const floating = ref<{ x: number; y: number; title: string }>()
let cancelPointer: (() => void) | undefined
function avoidNativeDuplicate(event: DragEvent) {
  if (cancelPointer) { event.preventDefault(); event.stopPropagation() }
}
function startPointer(event: PointerEvent) {
  if (props.locked || narrow.value || event.button !== 0 || event.pointerType === 'touch') return
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-tool-name]')
  const name = button?.dataset.toolName
  if (!button || !name || !button.draggable || button.disabled) return
  cancelPointer?.()
  event.preventDefault()
  const title = button.textContent?.trim() || name
  const move = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return
    if (!floating.value && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 5) return
    floating.value = { x: e.clientX, y: e.clientY, title }
  }
  const release = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return
    const dragged = !!floating.value
    cancelPointer?.()
    if (!dragged || props.locked) return
    const suppress = (click: MouseEvent) => { click.preventDefault(); click.stopImmediatePropagation() }
    window.addEventListener('click', suppress, true)
    setTimeout(() => window.removeEventListener('click', suppress, true), 0)
    emit('place', name, { x: e.clientX, y: e.clientY })
  }
  const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') cancelPointer?.() }
  const cancel = () => {
    floating.value = undefined
    cancelPointer = undefined
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', release, true)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('keydown', escape, true)
  }
  cancelPointer = cancel
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', release, true)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', escape, true)
}
onBeforeUnmount(() => cancelPointer?.())
const sideKey = 'workflow_node_panel_side'
const right = ref(false)
try { right.value = localStorage.getItem(sideKey) === 'right' } catch {}
const onRight = computed(() => !narrow.value && right.value)
const dockLabel = computed(() => t(onRight.value ? 'workflowCanvas.dockLeft' : 'workflowCanvas.dockRight'))
watch(() => onRight.value && expanded.value, value => emit('dock', value), { immediate: true })
function switchSide() {
  right.value = !right.value
  try { localStorage.setItem(sideKey, right.value ? 'right' : 'left') } catch {}
}
function resize(event: MediaQueryListEvent) {
  narrow.value = event.matches
  drawer.value = false
}
media?.addEventListener?.('change', resize)
onBeforeUnmount(() => media?.removeEventListener?.('change', resize))
function toggle() {
  if (narrow.value) drawer.value = !drawer.value
  else collapsed.value = !collapsed.value
}
const commonIcons: Record<string, Component> = {
  open_browser: GlobeAltIcon, click_element: CursorArrowRaysIcon, input_text: PencilSquareIcon,
  get_text: DocumentTextIcon, wait_element: ClockIcon, capture_screenshot: CameraIcon
}
const commonActions = Object.keys(commonIcons)
const showAll = ref(false)
const isBrowser = (item: Step) => item.plugin_id === 'local_browser'
function actionIcon(item: Step) {
  if (isMailExtractor(item)) return DocumentTextIcon
  return isBrowser(item) && item.action && commonIcons[item.action]
}
const restriction = (item: Step) => platformRestriction(item, props.desktop)
const blocked = (item: Step) => isBrowser(item) ? (!props.desktop || !props.browserChannel) : !!restriction(item)
const groupTitle = (key: string) => t(key === 'browser' ? 'workflowBrowser.title' : 'workflowCanvas.category_' + key)
function stepTitle(item: Step) {
  if (item.plugin_id === 'mail:wait_email') return t('workflowCanvas.bindingSteps.arrival')
  if (item.notification) return t(notificationKey(item.notification.kind))
  if (item.plugin_id === 'mail:select_mailboxes') return t('workflowCanvas.mailboxPicker.title')
  if (isMailExtractor(item)) return t('workflowCanvas.extraction.title')
  const key = 'workflowBrowser.nodes.' + item.action
  return isBrowser(item) && te?.(key) ? t(key) : item.title
}
function activate(item: Step) {
  if (props.locked || (isPlatform(item) && restriction(item))) return
  if (blocked(item)) {
    const text = !props.desktop ? 'workflowBrowser.desktopOnly' : props.browserChannel === '' ? 'workflowBrowser.unavailable' : 'common.loading'
    showMessage(t(text), 'info')
    return
  }
  drawer.value = false
  emit('add', item.name)
}

const search = ref('')
const scrollArea = ref<HTMLElement>()
const query = computed(() => search.value.trim().toLowerCase())
const terms = computed(() => query.value.split(/\s+/).filter(Boolean))
const matches = (...values: (string | undefined)[]) => matchesNode(terms.value, ...values)
const frames = computed(() => props.steps.flatMap(item => {
  const loop = isLoop(item)
  if (!loop && item.plugin_id !== 'builtin:subworkflow') return []
  const title = t(loop ? 'workflowCanvas.frames.loop' : 'workflowCanvas.frames.group')
  if (!matches(title, t('workflowCanvas.frames.title'), item.name, item.title, loop ? 'loop' : 'group')) return []
  return [{ ...item, title, name: loop ? item.name : groupTool }]
}))
defineExpose({ open() { collapsed.value = false; drawer.value = true; search.value = '' } })
const templates = computed(() => taskTemplates.filter(item => matches(
  t('workflowCanvas.templates.title'), t(item.title), ...item.steps.map(step => t(step.id === 'processAccounts' ? 'workflowCanvas.bindingSteps.processAccounts' : 'workflowCanvas.templates.' + step.id)),
  ...item.aliases.map(alias => te?.(alias) ? t(alias) : alias)
)))
function dragTemplate(event: DragEvent, id: string) {
  if (props.locked || narrow.value || !event.dataTransfer) return event.preventDefault()
  const name = 'template:' + id
  event.dataTransfer.setData('application/x-workflow-tool', name)
  event.dataTransfer.effectAllowed = 'copy'
  emit('drag', name)
}
const categories = [
  { key: 'browser', icon: WindowIcon, tone: 'bg-blue-50 text-blue-600' },
  { key: 'mail', icon: EnvelopeIcon, tone: 'bg-emerald-50 text-emerald-600' },
  { key: 'receiving', icon: EnvelopeIcon, tone: 'bg-violet-50 text-violet-600' },
  { key: 'notification', icon: BellIcon, tone: 'bg-cyan-50 text-cyan-600' },
  { key: 'orchestration', icon: ArrowsRightLeftIcon, tone: 'bg-amber-50 text-amber-600' },
  { key: 'logic', icon: ArrowsRightLeftIcon, tone: 'bg-amber-50 text-amber-600' },
  { key: 'data', icon: Squares2X2Icon, tone: 'bg-indigo-50 text-indigo-600' },
  { key: 'file', icon: Squares2X2Icon, tone: 'bg-indigo-50 text-indigo-600' },
  { key: 'local', icon: ComputerDesktopIcon, tone: 'bg-blue-50 text-blue-600' },
  { key: 'model', icon: SparklesIcon, tone: 'bg-violet-50 text-violet-600' },
  { key: 'network', icon: GlobeAltIcon, tone: 'bg-cyan-50 text-cyan-600' },
  { key: 'variable', icon: VariableIcon, tone: 'bg-violet-50 text-violet-600' },
  { key: 'utility', icon: ClockIcon, tone: 'bg-slate-100 text-slate-600' }
]
const apiCategories: Record<PlatformSection, string> = {
  mail: 'mail', mailboxes: 'mail', sharing: 'network', receiving: 'receiving', domains: 'network',
  codes: 'data', files: 'file', recognition: 'model', notifications: 'notification', reach: 'mail',
  tasks: 'orchestration', desktop: 'file', developer: 'utility'
}
const apiGroups = computed(() => {
  const buckets = new Map<string, Step[]>()
  const direct = new Set<string>()
  const platformTitle = groupTitle('platform')
  for (const step of props.steps) {
    if (!isPlatform(step)) continue
    const key = platformSection(step)
    const title = t('workflowCanvas.apiGroups.' + key)
    const fields = [step.title, step.name, step.action, step._meta?.method, step._meta?.path]
    if (!matches(platformTitle, title, ...fields)) continue
    if (query.value && matches(...fields)) direct.add(step.name)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key)!.push(step)
  }
  return sectionKeys.flatMap(key => {
    const items = buckets.get(key)
    if (items && direct.size) items.sort((a, b) => Number(direct.has(b.name)) - Number(direct.has(a.name)))
    const style = categories.find(group => group.key === apiCategories[key]) || { icon: Squares2X2Icon, tone: 'bg-slate-100 text-slate-600' }
    return items ? [{ ...style, key: 'api-' + key, title: t('workflowCanvas.apiGroups.' + key), items }] : []
  })
})
const apiCount = computed(() => apiGroups.value.reduce((sum, group) => sum + group.items.length, 0))
const groups = computed(() => {
  const buckets = new Map<string, Step[]>()
  const extractors = props.steps.filter(isMailExtractor)
  const extraction = extractors.find(item => matches(item.title, extractionLabel(item, t), item.action, item.name,
    stepTitle(item), groupTitle('mail'), item.action === 'extract_urls_from_email' ? t('automationWorkflows.links') : ''))
  for (const step of props.steps) {
    if (isPlatform(step) || isLoop(step) || step.plugin_id === 'mail:bind_auxiliary') continue
    const extractor = isMailExtractor(step)
    if (extractor && step !== extraction) continue
    const mail = extractor || step.category === 'email'
    const category = isBrowser(step) ? 'browser' : mail ? 'mail' : step.category
    const key = categories.find(group => group.key === category)?.key || 'utility'
    const selector = step.plugin_id === 'mail:select_mailboxes'
    const aliases = selector ? [t('workflowCanvas.templates.search'), t('workflowCanvas.templates.accounts'),
      ...['system', 'hosted', 'external'].map(kind => t('developerWebhook.type_' + kind)), 'Hotmail',
      ...providers.map(item => item.label)] : []
    if (step.notification) {
      const { kind } = step.notification
      if (!matches(stepTitle(step), groupTitle(key), notificationAliases[kind],
        kind === 'webhook' ? '' : step.title + ' 群通知 群消息通知 群机器人 bot group_notify')) continue
    } else if (!extractor && !matches(step.title, stepTitle(step), groupTitle(key), step.action, step.name, step._meta?.path, ...aliases)) continue
    if (!buckets.has(key)) buckets.set(key, [])
    if (extractor || selector) buckets.get(key)!.unshift(step)
    else buckets.get(key)!.push(step)
  }
  return categories.flatMap(group => {
    const items = buckets.get(group.key) || []
    const directories = group.key === 'local' && props.desktop && matches(groupTitle('local'), t('workflowCanvas.localDirectories'))
    if (!items.length && !directories) return []
    if (group.key !== 'browser') return [{ ...group, items, visible: items, directories }]
    const rank = (step: Step) => {
      const i = commonActions.indexOf(step.action || '')
      return i < 0 ? commonActions.length : i
    }
    items.sort((a, b) => rank(a) - rank(b))
    const visible = showAll.value || query.value ? items : items.slice(0, commonActions.length)
    return [{ ...group, items, visible, directories }]
  })
})
const folded = ref(new Set(['frames', 'platform', ...categories.map(group => group.key), ...sectionKeys.map(key => 'api-' + key)]))
const filteredFolded = ref(new Set<string>())
watch(query, () => {
  filteredFolded.value.clear()
  if (scrollArea.value) scrollArea.value.scrollTop = 0
})
const currentFolded = computed(() => query.value ? filteredFolded.value : folded.value)
const isOpen = (key: string) => !currentFolded.value.has(key)
function toggleGroup(key: string) {
  const set = currentFolded.value
  if (set.has(key)) set.delete(key)
  else set.add(key)
}
</script>

<style>
.workflow-palette .palette-tile {
  @apply flex min-w-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white p-1.5 text-left text-[11px] leading-4 text-gray-700 transition-colors disabled:opacity-50;
  min-height: 52px;
  text-wrap: balance;
}
.workflow-palette .palette-tile:hover:not(:disabled):not([aria-disabled=true]), .workflow-palette .palette-tile:focus-visible { @apply border-primary-300 bg-primary-50; }
.workflow-palette .palette-tile[aria-disabled=true] { @apply bg-gray-50 text-slate-500; }
.workflow-palette .palette-icon { @apply grid h-[22px] w-[22px] shrink-0 place-items-center rounded-md; }
.workflow-palette [data-category="notification"] .palette-tile { @apply flex-col justify-center gap-1 text-center; }
</style>
