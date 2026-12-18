<template>
  <VueFlow
    :id="canvasId" class="workflow-graph" :class="{ 'vertical-graph': vertical, 'with-frames': tree.compact }"
    :nodes-connectable="!disabled" :nodes-draggable="!disabled" :edges-updatable="false"
    :connect-on-click="false" :is-valid-connection="validConnection"
    :delete-key-code="null" :min-zoom="0.1" :max-zoom="2.5" :default-viewport="{ zoom: 1.25 }"
    @nodes-initialized="initializeView" @viewport-change="viewport => emit('zoom', viewport.zoom)"
    @node-click="({ node }) => emit('select', node.data.kind === 'group' ? 'group' : 'node', node.data.groupId || node.id)"
    @edge-click="({ edge }) => emit('select', 'edge', edge.id)"
    @pane-click="emit('select', '', '')"
    @node-drag-stop="moveNode"
    @connect="connectNodes"
  >
    <Background :gap="24" pattern-color="#cbd5e1" />
    <template #node-container="{ data }">
      <div class="flow-container" :class="[data.runClass, { 'is-selected': selectedId === data.id, folded: data.folded }]"
           :data-frame="data.id" :data-run-status="data.status || undefined">
        <div class="flow-heading flex items-center gap-2 px-3">
          <ArrowPathIcon v-if="data.loop" class="h-4 w-4 shrink-0 text-violet-600" />
          <RectangleStackIcon v-else class="h-4 w-4 shrink-0 text-violet-600" />
          <span class="flex min-w-0" :class="data.folded ? 'flex-col gap-0.5' : 'items-center gap-2'">
            <span class="truncate text-sm font-semibold text-slate-800" :title="data.title">{{ data.title }}</span>
            <span class="shrink-0 text-xs text-slate-500">{{ t('workflowCanvas.templates.nodes', { count: data.count }) }}</span>
          </span>
          <span class="flex-1" />
          <div v-if="data.rounds.length > 1" class="nodrag flex items-center gap-1 text-xs tabular-nums" @click.stop>
            <button type="button" :disabled="data.roundIndex <= 0" :aria-label="t('workflowCanvas.frames.previous')" @click="emit('round', data.id, data.rounds[data.roundIndex - 1])">‹</button>
            {{ data.roundIndex + 1 }} / {{ data.rounds.length }}
            <button type="button" :disabled="data.roundIndex >= data.rounds.length - 1" :aria-label="t('workflowCanvas.frames.next')" @click="emit('round', data.id, data.rounds[data.roundIndex + 1])">›</button>
          </div>
          <button v-if="!disabled" type="button" class="nodrag" :aria-label="t('workflowCanvas.frames.add')"
            :title="t('workflowCanvas.frames.add')" @click.stop="emit('insert', data.id)"><PlusIcon class="h-4 w-4" /></button>
          <button type="button" class="nodrag frame-toggle" :aria-expanded="!data.folded"
            :aria-label="t(data.folded ? 'workflowCanvas.frames.expand' : 'workflowCanvas.collapsed')"
            @click.stop="toggleFrame(data.id, !data.folded)">
            <span v-if="data.folded" class="truncate text-xs font-medium">{{ t('workflowCanvas.frames.expand') }}</span>
            <ChevronDownIcon class="h-4 w-4" :class="{ '-rotate-90': data.folded }" />
          </button>
        </div>
        <button v-if="!data.folded && !data.count && !disabled" class="empty-frame nodrag" type="button"
          @click.stop="emit('insert', data.id)"><PlusIcon class="h-4 w-4" />{{ t('workflowCanvas.frames.add') }}</button>
        <svg v-if="data.loop && !data.folded && data.route" class="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          <path :d="data.route" fill="none" stroke="#8b5cf6" stroke-dasharray="5 4" stroke-width="1.5" />
          <path :d="data.arrow" fill="#8b5cf6" />
          <text x="50%" y="100%" dy="-9" fill="#7c3aed" font-size="11" text-anchor="middle">{{ t('workflowCanvas.frames.next') }}</text>
        </svg>
        <Handle id="input" type="target" :position="data.input" :connectable="!disabled" :title="t('workflowCanvas.inputPort')" />
        <Handle v-for="(branch,index) in data.outputs" :key="branch" :id="branch" type="source" :position="data.output"
                :style="data.vertical ? { left: (index+1)*100/(data.outputs.length+1)+'%' } : { top: (index+1)*100/(data.outputs.length+1)+'%' }"
                :connectable="!disabled" :title="branchTitle(branch)" />
      </div>
    </template>
    <template #node-action="{ data, selected: active }">
      <div class="workflow-action" :data-run-status="data.status || undefined"
           :class="[data.runClass, { 'is-selected': selectedId === data.id || active, 'has-branches': !data.vertical && data.outputs.length > 1 }]"
           :style="{ '--node-color': data.runColor || palette[data.color] || palette.blue }">
        <div class="flex items-center gap-3">
          <span class="workflow-icon">
            <NotificationIcon v-if="data.notification" :kind="data.notification" class="h-5 w-5" />
            <WindowIcon v-else-if="data.browser" class="h-5 w-5" />
            <ArrowPathIcon v-else-if="data.icon === 'loop'" class="h-5 w-5" />
            <template v-else>{{ icons[data.icon] || '◇' }}</template>
          </span>
          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-semibold text-gray-900">{{ data.title }}</div>
            <div class="mt-1 truncate text-xs text-gray-500">{{ data.capability }}</div>
          </div>

        </div>
        <div v-if="data.note" class="mt-3 whitespace-pre-wrap break-words text-xs text-gray-500">{{ data.note }}</div>
        <WorkflowNodeRun :node-id="data.id" :title="data.title" :status="data.status" :duration="data.duration" :error="data.error"
          :logs="data.logs" :expanded="expandedLogId === data.id" :configurable="!disabled"
          @toggle="toggleLogs(data.id)" @configure="emit('configure', data.id)" />
        <Handle id="input" type="target" :position="data.input" :connectable="!disabled" :title="t('workflowCanvas.inputPort')" />
        <template v-for="(branch, index) in data.outputs" :key="branch">
          <Handle :id="branch" type="source" :position="data.output" :connectable="!disabled"
                  :style="data.vertical ? { left: ((index + 0.5) * 100 / data.outputs.length) + '%' } : { top: `${(index + 1) * 100 / (data.outputs.length + 1)}%` }"
                  :title="branchTitle(branch)" />
          <span v-if="data.outputs.length > 1" class="workflow-port-label"
                :style="data.vertical ? { left: ((index + 0.5) * 100 / data.outputs.length) + '%' }
                  : { top: `${(index + 1) * 100 / (data.outputs.length + 1)}%` }">{{ branchTitle(branch) }}</span>
        </template>
      </div>
    </template>
    <template #node-terminal="{ data }">
      <div class="workflow-terminal" :data-run-status="data.status || undefined"
           :class="[data.runClass, { 'is-selected': selectedId === data.id }]"
           :style="{ borderColor: data.runColor || palette[data.color] || palette.slate }">
        <div class="flex items-center justify-center gap-2">
          <span aria-hidden="true">{{ data.kind === 'start' ? (data.triggerCount ? 'ϟ' : '▶') : '■' }}</span>
          <span class="truncate">{{ data.triggerCount ? t('workflowCanvas.triggers') : data.title }}</span>
        </div>
        <div v-for="trigger in data.triggers" :key="trigger.id" class="mt-1 truncate text-xs font-normal text-gray-500" :class="{ 'opacity-40': !trigger.is_enabled }">{{ trigger.name }}</div>
        <div v-if="data.triggerCount > 3" class="mt-1 text-xs font-normal text-gray-400">+{{ data.triggerCount - 3 }}</div>
        <WorkflowNodeRun v-if="!tree.compact" :node-id="data.id" :title="data.title" :status="data.status" :duration="data.duration" :error="data.error"
          :logs="data.logs" :expanded="expandedLogId === data.id"
          @toggle="toggleLogs(data.id)" />
        <Handle v-if="data.kind === 'end'" id="input" type="target" :position="data.input" :connectable="!disabled" :title="t('workflowCanvas.inputPort')" />
        <Handle v-else id="always" type="source" :position="data.output" :connectable="!disabled" :title="t('workflowCanvas.branch_always')" />
      </div>
    </template>
    <template #node-frame="{ data }">
      <div class="workflow-frame" :class="{ 'is-selected': selectedId === data.groupId }"
           :style="{ borderColor: palette[data.color] || palette.slate }">
        <div class="text-xs font-medium text-gray-500">{{ data.title }}</div>
        <Handle v-if="data.collapsed" type="target" :position="data.input" :connectable="false" />
        <Handle v-if="data.collapsed" type="source" :position="data.output" :connectable="false" />
      </div>
    </template>
  </VueFlow>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { VueFlow, Handle, Position, MarkerType, useVueFlow, type Connection, type Node } from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import { ArrowPathIcon, WindowIcon, PlusIcon, ChevronDownIcon, RectangleStackIcon } from '@heroicons/vue/24/outline'
import WorkflowNodeRun from './WorkflowNodeRun.vue'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import { graphOf, palette, type Draft } from './model'
import { frameTree, scopedId, isLoop, type FrameTree } from './frameCanvas'
import { findActionTool } from './configuration'
import { isPlatform, platformSection } from './platformNodes'
import { extractionLabel, isMailExtractor } from './mailExtraction'
import { isRobot } from './notificationNodes'
import NotificationIcon from './NotificationIcon.vue'
import { triggersOf } from './triggers'
import { elapsed, type NodeRun, type RunLog } from './execution'

const props = withDefaults(defineProps<{
  projection?: FrameTree; rounds?: Map<string, string[]>; scopes?: Map<string, string>
  draft: Draft; activeEdges?: string[]; selectedId?: string; disabled?: boolean; initialOverview?: boolean; tools?: any[]; results?: Record<string, NodeRun | string>; logCounts?: Record<string, number>; logs?: RunLog[]; expandedLogId?: string; now?: number
}>(), { activeEdges: () => [], selectedId: '', disabled: false, tools: () => [], results: () => ({}), logCounts: () => ({}), logs: () => [], expandedLogId: '', now: 0 })
const emit = defineEmits<{
  select: [kind: string, id: string]
  move: [id: string, position: { x: number; y: number }]
  connect: [connection: { source: string; target: string; branch: string }]
  insert: [id: string]
  fold: [id: string, folded: boolean]
  round: [id: string, scope: string]
  zoom: [value: number]
  logs: [id: string]
  configure: [id: string]
}>()
const { t, te } = useI18n()
const toggleLogs = (id: string) => emit('logs', props.expandedLogId === id ? '' : id)
const nodeLogs = computed(() => {
  const grouped: Record<string, RunLog[]> = {}
  for (const log of props.logs) {
    const id = log.node_id || graphOf(props.draft).nodes.find(node => node.kind === 'end')?.id
    if (id) (grouped[id] ||= []).push(log)
  }
  return grouped
})
const branchTitle = (branch: string) => branch.startsWith('case:') ? branch.slice(5) : t(`workflowCanvas.branch_${branch}`)
const canvasId = `workflow-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`
const { fitView, screenToFlowCoordinate, zoomTo, getViewport, setViewport, setCenter, dimensions, setNodes, setEdges } = useVueFlow(canvasId)
const icons: Record<string, string> = { action: '◇', mail: '✉', link: '↗', code: '#', clock: '◷', file: '▤', star: '☆', condition: '⑂', create: '+' }
const runColors: Record<string, string> = {
  'run-success': '#16a34a', 'run-failed': '#dc2626', 'run-running': '#2563eb', 'run-inactive': '#94a3b8'
}
const temporaryFolds = ref<Record<string, boolean>>({})
const tree = computed(() => Object.keys(temporaryFolds.value).length
  ? frameTree(props.draft, temporaryFolds.value) : props.projection || frameTree(props.draft))
async function toggleFrame(id: string, folded: boolean) {
  const { x, y, zoom } = getViewport()
  const inOverview = folded && [...tree.value.nodes.values()].every(n =>
    tree.value.hidden.has(n.id) || (n.absolute.x * zoom + x >= 0 && n.absolute.y * zoom + y >= 0 &&
      (n.absolute.x + n.size.width) * zoom + x <= dimensions.value.width &&
      (n.absolute.y + n.size.height) * zoom + y <= dimensions.value.height))
  if (props.disabled) temporaryFolds.value[id] = folded
  else emit('fold', id, folded)
  await nextTick()
  const frame = tree.value.nodes.get(id)
  if (!frame) return
  const left = frame.absolute.x * zoom + x, top = frame.absolute.y * zoom + y
  if (inOverview || left < 0 || top < 0 || left + frame.size.width * zoom > dimensions.value.width ||
      top + frame.size.height * zoom > dimensions.value.height - 72) void fitGraph()
}
watch(() => props.disabled, () => { temporaryFolds.value = {} })
const collapsedNodes = computed(() => {
  const graph = graphOf(props.draft)
  const collapsed = new Set((graph.groups || []).filter(group => group.collapsed).map(group => group.id))
  return new Map(graph.nodes.filter(node => node.group && collapsed.has(node.group)).map(node => [node.id, `group:${node.group}`]))
})
const vertical = computed(() => graphOf(props.draft).direction === 'vertical')
// Reserve temporary space for inline logs without writing runtime layout into the draft.
const logAnchor = computed(() => graphOf(props.draft).nodes.find(node => node.id === props.expandedLogId))
const displayPosition = (node: { id: string; position: { x: number; y: number } }) => ({ ...node.position,
  y: node.position.y + (logAnchor.value && node.position.y > logAnchor.value.position.y ? 240 : 0) })
const nodes = computed<Node[]>(() => {
  const graph = graphOf(props.draft)
  const frames: Node[] = (graph.groups || []).flatMap(group => {
    const members = graph.nodes.filter(node => node.group === group.id)
    if (!members.length) return []
    const left = Math.min(...members.map(node => displayPosition(node).x)) - 20
    const top = Math.min(...members.map(node => displayPosition(node).y)) - 38
    const width = group.collapsed ? 244 : Math.max(...members.map(node => displayPosition(node).x)) - left + 264
    const height = group.collapsed ? 64 : Math.max(...members.map(node => displayPosition(node).y)) - top + 110
    return [{
      id: `group:${group.id}`, type: 'frame', position: { x: left, y: top },
      data: { ...group, kind: 'group', groupId: group.id }, draggable: false,
      style: { width: `${width}px`, height: `${height}px` }, zIndex: -1,
    }]
  })
  return [...frames, ...[...tree.value.nodes.values()].filter(entry =>
    !tree.value.hidden.has(entry.id) && !collapsedNodes.value.has(entry.id)).map(entry => {
    const { step, id, scope, child, folded, size, reverse } = entry
    const node = entry.node
    const upright = !scope && vertical.value
    const input = upright || entry.wrapInput ? Position.Top : reverse ? Position.Right : Position.Left
    const output = upright || entry.wrapOutput ? Position.Bottom : reverse ? Position.Left : Position.Right
    const position = scope ? { ...entry.position } : displayPosition({ id, position: entry.position })
    const common = { id, position, ...(scope ? { parentNode: scope } : {}), draggable: !props.disabled,
      zIndex: props.expandedLogId === id ? 20 : entry.depth }
    const tool = findActionTool(step, props.tools)
    const notification = step?.plugin_id === 'mail:group_notify' && isRobot(step.parameters?.provider)
      ? step.parameters.provider : step?.plugin_id === 'builtin:http_request' && node.icon === 'webhook' ? 'webhook' : undefined
    let capability = tool?.title || step?.name || step?.action || ''
    const browser = step?.plugin_id === 'local_browser'
    if (browser && te?.('workflowBrowser.nodes.' + step?.action)) {
      capability = t('workflowBrowser.nodes.' + step?.action)
    } else if (tool && isPlatform(tool) && capability === node.title) {
      capability = t('workflowCanvas.apiGroups.' + platformSection(tool))
    } else if (tool && isMailExtractor(tool)) {
      capability = extractionLabel(tool, t)
    } else if (step?.plugin_id === 'mail:wait_email') {
      capability = step.parameters?.mailbox === '${item.auxiliary}' ? t('workflowCanvas.bindingSteps.auxInbox')
        : t('workflowCanvas.mailboxPicker.title')
    } else if (step?.plugin_id === 'mail:wait_verification_code') {
      capability = t('workflowCanvas.extraction.codes')
    } else if (step?.plugin_id === 'mail:select_mailboxes') {
      capability = t('mailToolbar.selectedMailboxes', { count: step.parameters?.mailboxes?.length || 0 })
    }
    const outputs = step?.plugin_id === 'builtin:condition' ? ['true', 'false'] : ['always']
    if (step?.plugin_id === 'builtin:switch') {
      if (Array.isArray(step.parameters?.cases)) step.parameters.cases.forEach((value: string) => outputs.push(`case:${value}`))
    }
    if (node.failure_output) outputs.push('failure')
    const value = props.results[id]
    const result = typeof value === 'string' ? { status: value } : value
    const status = result?.status || ''
    const runClass = ['success', 'completed', 'simulated'].includes(status) ? 'run-success' : status === 'failed' ? 'run-failed' :
      status === 'running' ? 'run-running' : ['skipped', 'stopped', 'interrupted'].includes(status) ? 'run-inactive' : ''
    const runColor = runColors[runClass]
    graphOf(entry.draft).edges.filter(edge => edge.source === node.id).forEach(edge => {
      const branch = edge.branch || 'always'
      if (!outputs.includes(branch)) outputs.push(branch)
    })
    const title = !scope || node.kind === 'action' ? node.title : t(node.kind === 'start'
      ? 'workflowCanvas.frames.entry' : isLoop(tree.value.nodes.get(scope)?.step) ? 'workflowCanvas.frames.roundEnd' : 'workflowCanvas.frames.exit')
    const mail = ['mail:wait_email', 'mail:wait_verification_code'].includes(step?.plugin_id)
    const data = { ...node, icon: mail ? 'mail' : node.icon, id, title, input, output, vertical: upright, outputs, capability, notification, browser,
      triggers: !scope && node.kind === 'start' ? triggersOf(props.draft).slice(0, 3) : [],
      triggerCount: !scope && node.kind === 'start' ? triggersOf(props.draft).length : 0,
      status, duration: elapsed(result, props.now), error: result?.error || '',
      runClass, runColor, logs: nodeLogs.value[id] || [], logCount: props.logCounts[id] || 0 }
    if (child) {
      const members = tree.value.entries.get(id) || []
      const start = members.find(m => m.node.kind === 'start')
      const end = members.find(m => m.node.kind === 'end')
      const x = (end?.position.x || 0) + (end?.size.width || 0) / 2, y = (end?.position.y || 0) + 48
      const tx = (start?.position.x || 0) + (start?.size.width || 0) / 2, ty = (start?.position.y || 0) + 48
      const rounds = props.rounds?.get(id) || []
      return { ...common, type: 'container', dragHandle: '.flow-heading',
        style: { width: size.width + 'px', height: size.height + 'px' },
        data: { ...data, folded, loop: isLoop(step), count: child.steps.length, rounds,
          roundIndex: rounds.indexOf(props.scopes?.get(id) || ''),
          route: start && end ? 'M' + x + ' ' + y + ' V' + (size.height-29) + ' H19 V' + (ty+14) + ' H' + tx + ' V' + ty : '',
          arrow: 'M' + tx + ' ' + ty + ' l-4 8 h8 z' } }
    }
    return { ...common, type: node.kind === 'action' ? 'action' : 'terminal', data }
  })]
})
const edges = computed(() => {
  return [...tree.value.edges.values()].filter(({scope}) => !scope ||
    (!tree.value.hidden.has(scope) && !tree.value.nodes.get(scope)?.folded)).map(({edge, id, scope}) => ({
    id, source: scope ? scopedId(scope, edge.source) : collapsedNodes.value.get(edge.source) || edge.source,
    target: scope ? scopedId(scope, edge.target) : collapsedNodes.value.get(edge.target) || edge.target, type: 'smoothstep',
    sourceHandle: !scope && collapsedNodes.value.has(edge.source) ? undefined : edge.branch || 'always',
    targetHandle: !scope && collapsedNodes.value.has(edge.target) ? undefined : 'input',
    label: edge.title || (edge.branch && edge.branch !== 'always' ? branchTitle(edge.branch) : ''),
    markerEnd: MarkerType.ArrowClosed,
    style: () => ({ stroke: props.activeEdges.includes(id) ? '#16a34a' : palette[edge.color || 'slate'] || palette.slate,
      strokeWidth: props.activeEdges.includes(id) ? 3 : 1.6, strokeDasharray: edge.line === 'dashed' ? '6 4' : undefined }),
    labelStyle: { fontSize: 12 }, updatable: false
  })).filter(edge => edge.source !== edge.target)
})
const moveNode = ({ node }: { node: Node }) => {
  const item = tree.value.nodes.get(node.id)
  if (props.disabled || !item) return
  const before = item.scope ? item.position : displayPosition({ id: node.id, position: item.position })
  emit('move', node.id, { x: node.position.x, y: node.position.y - (before.y - item.position.y) })
}
const validConnection = (connection: Connection) => {
  if (connection.source === connection.target) return false
  const from = tree.value.nodes.get(connection.source)
  const to = tree.value.nodes.get(connection.target)
  if (!from || !to || from.scope !== to.scope) return false
  const graph = graphOf(from.draft)
  const source = from.node, target = to.node
  if (!source || !target || source.kind === 'end' || target.kind === 'start') return false
  const branch = connection.sourceHandle || 'always'
  const remaining = graph.edges.filter(edge => !(edge.source === source.id &&
    ((edge.branch || 'always') === branch || ['true', 'false'].includes(branch) && (edge.branch || 'always') === 'always')))
  const seen = new Set<string>()
  const pending = [target.id]
  while (pending.length) {
    const id = pending.pop()!
    if (id === source.id) return false
    if (seen.has(id)) continue
    seen.add(id)
    remaining.filter(edge => edge.source === id).forEach(edge => pending.push(edge.target))
  }
  return true
}
const connectNodes = (connection: Connection) => {
  if (!props.disabled && validConnection(connection)) emit('connect', {
    source: connection.source, target: connection.target, branch: connection.sourceHandle || 'always'
  })
}
watch([nodes, edges], ([nextNodes, nextEdges], previous) => {
  if (nextNodes !== previous?.[0]) setNodes(nextNodes)
  if (nextEdges !== previous?.[1]) setEdges(nextEdges)
}, { immediate: true })
watch(() => props.expandedLogId, async id => {
  const node = graphOf(props.draft).nodes.find(item => item.id === id)
  if (!node) return
  await nextTick()
  if (props.expandedLogId !== id) return
  void setCenter(node.position.x + (node.kind === 'action' ? 122 : 68), node.position.y + 120,
    { zoom: Math.max(0.85, getViewport().zoom), duration: 180 })
})
let initialized = false
const readable = (duration = 180) => {
  const selected = tree.value.nodes.get(props.selectedId)
  if (selected && (selected.scope || selected.child)) {
    const { absolute, size } = selected
    const aside = dimensions.value.width > 700 && !props.disabled ? 348 : 0
    const zoom = Math.min(1.1, Math.max(.25, Math.min((dimensions.value.width-aside-64)/size.width, (dimensions.value.height-120)/size.height)))
    return setCenter(absolute.x + size.width/2 + aside/(2*zoom), absolute.y + size.height/2 + 28, { zoom, duration })
  }
  if (tree.value.compact) return fitGraph()
  const graph = graphOf(props.draft)
  const target = graph.nodes.find(node => node.id === props.selectedId) || graph.nodes.find(node => node.kind === 'start') || graph.nodes[0]
  if (!target) return
  if (target.kind === 'start') return setViewport({
    x: 64 - target.position.x * 1.25,
    y: Math.max(80, dimensions.value.height * 0.32) - target.position.y * 1.25,
    zoom: 1.25
  }, { duration })
  return setCenter(target.position.x + (target.kind === 'action' ? 122 : 68), target.position.y + 42, { zoom: 1.25, duration })
}
const fitGraph = () => {
  const { width, height } = dimensions.value
  if (!tree.value.compact || !width || !height) return fitView({ padding: .09, minZoom: .1, maxZoom: 1.2, duration: 0 })
  // Vue Flow measures new nodes asynchronously. The frame projection already has
  // their final bounds, including the cells in the last row and the toolbar margin.
  const visible = [...tree.value.nodes.values()].filter(n => !tree.value.hidden.has(n.id))
  const left = Math.min(...visible.map(n => n.absolute.x)), top = Math.min(...visible.map(n => n.absolute.y))
  const right = Math.max(...visible.map(n => n.absolute.x + n.size.width))
  const bottom = Math.max(...visible.map(n => n.absolute.y + n.size.height))
  const available = Math.max(100, height - 84)
  const zoom = Math.max(.1, Math.min(1.15, (width - 60) / (right - left), (available - 32) / (bottom - top)))
  return setViewport({ x: (width - (right + left) * zoom) / 2, y: (available - (bottom + top) * zoom) / 2, zoom }, { duration: 0 })
}
watch(() => [dimensions.value.width, dimensions.value.height], ([width, height]) => {
  if (initialized && (vertical.value || props.initialOverview || (tree.value.compact && props.disabled)) && width && height) void fitGraph()
}, { flush: 'post' })
const initializeView = () => {
  if (initialized) return
  initialized = true
  if (vertical.value || props.initialOverview || tree.value.compact) {
    void fitGraph()
    return
  }
  readable(0)
}
const changeZoom = (step: number) => zoomTo(Math.max(0.1, Math.min(2.5, Math.round((getViewport().zoom + step) * 100) / 100)), { duration: 180 })
defineExpose({
  fit: () => vertical.value || tree.value.compact ? fitGraph() : fitView({ padding: 0.18, duration: 200, minZoom: 0.1, maxZoom: 1.25 }),
  readable,
  zoomIn: () => changeZoom(0.25),
  zoomOut: () => changeZoom(-0.25),
  project: screenToFlowCoordinate
})
</script>

<style scoped>
.flow-container { position:relative; width:100%; height:100%; border:1.5px solid #a78bfa; border-radius:16px; background:rgb(139 92 246 / 5%); }
.flow-container.folded { background:#f5f3ff; }
.flow-container.run-success { background:rgb(34 197 94 / 6%); border-color:#22c55e; }
.flow-container.run-success .flow-heading { background:#dcfce7; }
.flow-container.run-failed { background:rgb(239 68 68 / 6%); border-color:#ef4444; }
.flow-container.run-failed .flow-heading { background:#fee2e2; }
.flow-container.run-running { background:rgb(59 130 246 / 6%); border-color:#3b82f6; }
.flow-container.run-running .flow-heading { background:#dbeafe; }
.flow-container.run-inactive { background:rgb(148 163 184 / 6%); border-color:#94a3b8; }
.with-frames .workflow-action { width:184px; min-height:72px; padding:12px 10px; }
.with-frames .workflow-action.has-branches { padding-right:22px; }
.with-frames .workflow-icon { width:26px; height:26px; }
.with-frames .workflow-terminal { width:104px; padding-inline:8px; }
.with-frames .workflow-action > div:first-child { gap:8px; }
.flow-heading { height:46px; border-radius:16px 16px 0 0; background:rgb(237 233 254 / 80%); color:#6d28d9; cursor:grab; }
.folded .flow-heading { height:100%; border-radius:16px; }
.flow-heading button { display:grid; place-items:center; flex:none; height:27px; min-width:26px; border-radius:6px; }
.folded .frame-toggle { display:flex; align-items:center; gap:2px; max-width:102px; padding:0 6px; background:rgb(255 255 255 / 75%); }
.flow-heading button:hover { background:white; }
.flow-heading button:disabled { opacity:.35; }
.empty-frame { position:absolute; top:82px; left:50%; display:flex; gap:5px; align-items:center; transform:translateX(-50%); font-size:12px; padding:6px 10px; background:white; border:1px dashed #a78bfa; color:#6d28d9; border-radius:7px; }
.workflow-graph { background: #f8fafc; }
.workflow-graph.vertical-graph { height: calc(100% - 96px); }
.vertical-graph .workflow-port-label { right: auto; bottom: 4px; transform: translateX(-50%); }
.vertical-graph .workflow-action:has(.workflow-port-label) { padding-bottom: 24px; }
.workflow-action { position: relative; width: 244px; min-height: 84px; padding: 16px; border: 1px solid #e2e8f0; border-left: 3px solid var(--node-color); border-radius: 12px; background: white; box-shadow: 0 2px 8px #0f172a08; }
.workflow-node-result { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 11px; line-height: 18px; white-space: nowrap; }
.workflow-node-log-button { display: inline-flex; align-items: center; gap: 4px; padding: 1px 3px; border-radius: 4px; color: #64748b; }
.workflow-node-log-button:hover { background: #ffffffb3; color: #0f172a; }
.run-success { border-color: #22c55e; background: #dcfce7; }
.run-failed { border-color: #ef4444; background: #fee2e2; }
.run-running { border-color: #3b82f6; background: #dbeafe; box-shadow: 0 0 0 3px #3b82f61a; }
.run-inactive { border-color: #cbd5e1; background: #f8fafc; }
.workflow-icon { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; color: var(--node-color); background: color-mix(in srgb, var(--node-color) 8%, white); font-size: 18px; }
.workflow-action.has-branches { padding-right: 40px; }
.workflow-port-label { position: absolute; right: 10px; transform: translateY(-50%); color: #64748b; font-size: 10px; line-height: 14px; pointer-events: none; }
.workflow-terminal { width: 136px; min-height: 48px; padding: 12px; border: 1px solid #cbd5e1; border-radius: 24px; background: white; color: #475569; font-size: 13px; font-weight: 600; }
.workflow-terminal.run-success { background: #dcfce7; }
.workflow-terminal.run-failed { background: #fee2e2; }
.workflow-frame { width: 100%; height: 100%; border: 1px dashed; border-radius: 14px; padding: 12px 16px; background: #f1f5f94d; }
.is-selected { outline: 2px solid #3b82f6; outline-offset: 3px; }
:deep(.vue-flow__handle) { width: 10px; height: 10px; border: 2px solid white; background: #94a3b8; }
:deep(.vue-flow__handle.connectable:hover), :deep(.vue-flow__handle.valid) { background: #16a34a; }
</style>
