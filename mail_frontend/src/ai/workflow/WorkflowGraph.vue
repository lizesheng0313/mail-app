<template>
  <VueFlow
    :id="canvasId" class="workflow-graph" :class="{ 'vertical-graph': vertical }"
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
    <template #node-action="{ data, selected: active }">
      <div class="workflow-action" :data-run-status="data.status || undefined"
           :class="[data.runClass, { 'is-selected': selectedId === data.id || active, 'has-branches': !vertical && data.outputs.length > 1 }]"
           :style="{ '--node-color': data.runColor || palette[data.color] || palette.blue }">
        <div class="flex items-center gap-3">
          <span class="workflow-icon">
            <NotificationIcon v-if="data.notification" :kind="data.notification" class="h-5 w-5" />
            <template v-else>{{ icons[data.icon] || '◇' }}</template>
          </span>
          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-semibold text-gray-900">{{ data.title }}</div>
            <div class="mt-1 truncate text-xs text-gray-500">{{ data.capability }}</div>
          </div>
          <CheckCircleIcon v-if="['success', 'completed'].includes(data.status)" class="h-5 w-5 shrink-0 text-green-600" />
          <XCircleIcon v-else-if="data.status === 'failed'" class="h-5 w-5 shrink-0 text-red-600" />
          <ArrowPathIcon v-else-if="data.status === 'running'" class="h-4 w-4 shrink-0 animate-spin text-blue-600" />
        </div>
        <div v-if="data.note" class="mt-3 whitespace-pre-wrap break-words text-xs text-gray-500">{{ data.note }}</div>
        <div v-if="data.error" class="mt-2 line-clamp-2 break-words text-xs text-red-600">{{ data.error }}</div>
        <div v-if="data.status || data.logCount" class="workflow-node-result" :class="data.status === 'failed' ? 'text-red-600' : ['success', 'completed'].includes(data.status) ? 'text-green-600' : 'text-gray-500'">
          <span>
            <span v-if="data.status">{{ t(`workflowCanvas.status_${data.status}`) }}</span>
            <span v-if="data.duration != null" :data-node-duration="data.id" class="ml-1.5 font-mono tabular-nums">{{ formatDuration(data.duration) }}</span>
          </span>
          <button type="button" class="nodrag nopan workflow-node-log-button"
                  :aria-label="`${t('workflowCanvas.executionLog')} · ${data.title}`" @click.stop="emit('select', 'node', data.id)">
            <CommandLineIcon class="h-3.5 w-3.5" />
            <span>{{ t('workflowCanvas.logMessage') }}</span>
          </button>
        </div>
        <Handle id="input" type="target" :position="vertical ? Position.Top : Position.Left" :connectable="!disabled" :title="t('workflowCanvas.inputPort')" />
        <template v-for="(branch, index) in data.outputs" :key="branch">
          <Handle :id="branch" type="source" :position="vertical ? Position.Bottom : Position.Right" :connectable="!disabled"
                  :style="vertical ? { left: ((index + 0.5) * 100 / data.outputs.length) + '%' } : { top: `${(index + 1) * 100 / (data.outputs.length + 1)}%` }"
                  :title="branchTitle(branch)" />
          <span v-if="data.outputs.length > 1" class="workflow-port-label"
                :style="vertical ? { left: ((index + 0.5) * 100 / data.outputs.length) + '%' }
                  : { top: `${(index + 1) * 100 / (data.outputs.length + 1)}%` }">{{ branchTitle(branch) }}</span>
        </template>
      </div>
    </template>
    <template #node-terminal="{ data }">
      <div class="workflow-terminal" :data-run-status="data.status || undefined"
           :class="[data.runClass, { 'is-selected': selectedId === data.id }]"
           :style="{ borderColor: data.runColor || palette[data.color] || palette.slate }">
        <div class="flex items-center justify-center gap-2">
          <span>{{ data.kind === 'start' ? 'ϟ' : '■' }}</span>
          <span class="truncate">{{ data.kind === 'start' ? t('workflowCanvas.triggers') : data.title }}</span>
        </div>
        <div v-for="trigger in data.triggers" :key="trigger.id" class="mt-1 truncate text-xs font-normal text-gray-500" :class="{ 'opacity-40': !trigger.is_enabled }">{{ trigger.name }}</div>
        <div v-if="data.triggerCount > 3" class="mt-1 text-xs font-normal text-gray-400">+{{ data.triggerCount - 3 }}</div>
        <div v-if="data.kind === 'start' && !data.triggerCount" class="mt-1 text-xs font-normal text-gray-400">{{ t('workflowCanvas.triggerManualExecution') }}</div>
        <button v-if="data.status || data.logCount" type="button" class="nodrag nopan mt-2 flex w-full items-center justify-center gap-1.5 text-[11px] font-normal"
                :class="data.status === 'failed' ? 'text-red-600' : ['success', 'completed'].includes(data.status) ? 'text-green-600' : 'text-gray-500'"
                :aria-label="`${t('workflowCanvas.executionLog')} · ${data.title}`" @click.stop="emit('select', 'node', data.id)">
          <span v-if="data.status">{{ t(`workflowCanvas.status_${data.status}`) }}</span>
          <CommandLineIcon class="h-3.5 w-3.5" />
        </button>
        <Handle v-if="data.kind === 'end'" id="input" type="target" :position="vertical ? Position.Top : Position.Left" :connectable="!disabled" :title="t('workflowCanvas.inputPort')" />
        <Handle v-else id="always" type="source" :position="vertical ? Position.Bottom : Position.Right" :connectable="!disabled" :title="t('workflowCanvas.branch_always')" />
      </div>
    </template>
    <template #node-frame="{ data }">
      <div class="workflow-frame" :class="{ 'is-selected': selectedId === data.groupId }"
           :style="{ borderColor: palette[data.color] || palette.slate }">
        <div class="text-xs font-medium text-gray-500">{{ data.title }}</div>
        <Handle v-if="data.collapsed" type="target" :position="vertical ? Position.Top : Position.Left" :connectable="false" />
        <Handle v-if="data.collapsed" type="source" :position="vertical ? Position.Bottom : Position.Right" :connectable="false" />
      </div>
    </template>
  </VueFlow>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { VueFlow, Handle, Position, MarkerType, useVueFlow, type Connection, type Node } from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import { ArrowPathIcon, CheckCircleIcon, CommandLineIcon, XCircleIcon } from '@heroicons/vue/24/outline'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import { graphOf, palette, type Draft } from './model'
import { findActionTool } from './configuration'
import { isPlatform, platformSection } from './platformNodes'
import { extractionLabel, isMailExtractor } from './mailExtraction'
import { isRobot } from './notificationNodes'
import NotificationIcon from './NotificationIcon.vue'
import { triggersOf } from './triggers'
import { elapsed, formatDuration, type NodeRun } from './execution'

const props = withDefaults(defineProps<{
  draft: Draft; activeEdges?: string[]; selectedId?: string; disabled?: boolean; tools?: any[]; results?: Record<string, NodeRun | string>; logCounts?: Record<string, number>; now?: number
}>(), { activeEdges: () => [], selectedId: '', disabled: false, tools: () => [], results: () => ({}), logCounts: () => ({}), now: 0 })
const emit = defineEmits<{
  select: [kind: string, id: string]
  move: [id: string, position: { x: number; y: number }]
  connect: [connection: { source: string; target: string; branch: string }]
  zoom: [value: number]
}>()
const { t } = useI18n()
const branchTitle = (branch: string) => branch.startsWith('case:') ? branch.slice(5) : t(`workflowCanvas.branch_${branch}`)
const canvasId = `workflow-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`
const { fitView, screenToFlowCoordinate, zoomTo, getViewport, setViewport, setCenter, dimensions, setNodes, setEdges } = useVueFlow(canvasId)
const icons: Record<string, string> = { action: '◇', mail: '✉', link: '↗', code: '#', clock: '◷', file: '▤', star: '☆', condition: '⑂', create: '+' }
const runColors: Record<string, string> = {
  'run-success': '#16a34a', 'run-failed': '#dc2626', 'run-running': '#2563eb', 'run-inactive': '#94a3b8'
}
const collapsedNodes = computed(() => {
  const graph = graphOf(props.draft)
  const collapsed = new Set((graph.groups || []).filter(group => group.collapsed).map(group => group.id))
  return new Map(graph.nodes.filter(node => node.group && collapsed.has(node.group)).map(node => [node.id, `group:${node.group}`]))
})
const vertical = computed(() => graphOf(props.draft).direction === 'vertical')
const nodes = computed<Node[]>(() => {
  const graph = graphOf(props.draft)
  const frames: Node[] = (graph.groups || []).flatMap(group => {
    const members = graph.nodes.filter(node => node.group === group.id)
    if (!members.length) return []
    const left = Math.min(...members.map(node => node.position.x)) - 20
    const top = Math.min(...members.map(node => node.position.y)) - 38
    const width = group.collapsed ? 244 : Math.max(...members.map(node => node.position.x)) - left + 264
    const height = group.collapsed ? 64 : Math.max(...members.map(node => node.position.y)) - top + 110
    return [{
      id: `group:${group.id}`, type: 'frame', position: { x: left, y: top },
      data: { ...group, kind: 'group', groupId: group.id }, draggable: false,
      style: { width: `${width}px`, height: `${height}px` }, zIndex: -1,
    }]
  })
  return [...frames, ...graph.nodes.filter(node => !collapsedNodes.value.has(node.id)).map(node => {
    const step = props.draft.steps.find(item => item.step_id === node.step_id)
    const tool = findActionTool(step, props.tools)
    const notification = step?.plugin_id === 'mail:group_notify' && isRobot(step.parameters?.provider)
      ? step.parameters.provider : step?.plugin_id === 'builtin:http_request' && node.icon === 'webhook' ? 'webhook' : undefined
    let capability = tool?.title || step?.name || step?.action || ''
    if (tool && isPlatform(tool) && capability === node.title) {
      capability = t('workflowCanvas.apiGroups.' + platformSection(tool))
    } else if (tool && isMailExtractor(tool)) {
      capability = extractionLabel(tool, t)
    } else if (step?.plugin_id === 'mail:select_mailboxes') {
      capability = t('mailToolbar.selectedMailboxes', { count: step.parameters?.mailboxes?.length || 0 })
    }
    const outputs = step?.plugin_id === 'builtin:condition' ? ['true', 'false'] : ['always']
    if (step?.plugin_id === 'builtin:switch') {
      if (Array.isArray(step.parameters?.cases)) step.parameters.cases.forEach((value: string) => outputs.push(`case:${value}`))
    }
    if (node.failure_output) outputs.push('failure')
    const value = props.results[node.id]
    const result = typeof value === 'string' ? { status: value } : value
    const status = result?.status || ''
    const runClass = ['success', 'completed', 'simulated'].includes(status) ? 'run-success' : status === 'failed' ? 'run-failed' :
      status === 'running' ? 'run-running' : ['skipped', 'stopped', 'interrupted'].includes(status) ? 'run-inactive' : ''
    const runColor = runColors[runClass]
    graph.edges.filter(edge => edge.source === node.id).forEach(edge => {
      const branch = edge.branch || 'always'
      if (!outputs.includes(branch)) outputs.push(branch)
    })
    return {
      id: node.id, type: node.kind === 'action' ? 'action' : 'terminal', position: { ...node.position },
      data: { ...node, outputs, capability, notification,
              triggers: node.kind === 'start' ? triggersOf(props.draft).slice(0, 3) : [],
              triggerCount: node.kind === 'start' ? triggersOf(props.draft).length : 0,
              status, duration: elapsed(result, props.now), error: result?.error || '',
              runClass, runColor, logCount: props.logCounts[node.id] || 0 },
      draggable: !props.disabled
    }
  })]
})
const edges = computed(() => {
  const graph = graphOf(props.draft)
  return graph.edges.map(edge => ({
    id: edge.id, source: collapsedNodes.value.get(edge.source) || edge.source,
    target: collapsedNodes.value.get(edge.target) || edge.target, type: 'smoothstep',
    sourceHandle: collapsedNodes.value.has(edge.source) ? undefined : edge.branch || 'always',
    targetHandle: collapsedNodes.value.has(edge.target) ? undefined : 'input',
    label: edge.title || (edge.branch && edge.branch !== 'always' ? branchTitle(edge.branch) : ''),
    markerEnd: MarkerType.ArrowClosed,
    style: () => ({ stroke: props.activeEdges.includes(edge.id) ? '#16a34a' : palette[edge.color || 'slate'] || palette.slate,
      strokeWidth: props.activeEdges.includes(edge.id) ? 3 : 1.6, strokeDasharray: edge.line === 'dashed' ? '6 4' : undefined }),
    labelStyle: { fontSize: 12 }, updatable: false
  })).filter(edge => edge.source !== edge.target)
})
const moveNode = ({ node }: { node: Node }) => {
  if (!props.disabled) emit('move', node.id, { x: node.position.x, y: node.position.y })
}
const validConnection = (connection: Connection) => {
  if (connection.source === connection.target) return false
  const graph = graphOf(props.draft)
  const source = graph.nodes.find(node => node.id === connection.source)
  const target = graph.nodes.find(node => node.id === connection.target)
  if (!source || !target || source.kind === 'end' || target.kind === 'start') return false
  const branch = connection.sourceHandle || 'always'
  const remaining = graph.edges.filter(edge => !(edge.source === connection.source &&
    ((edge.branch || 'always') === branch || ['true', 'false'].includes(branch) && (edge.branch || 'always') === 'always')))
  const seen = new Set<string>()
  const pending = [connection.target]
  while (pending.length) {
    const id = pending.pop()!
    if (id === connection.source) return false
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
let initialized = false
const readable = (duration = 180) => {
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
const fitGraph = () => fitView({ padding: 0.09, maxZoom: 1.2, duration: 0 })
watch(() => [dimensions.value.width, dimensions.value.height], ([width, height]) => {
  if (initialized && vertical.value && width && height) void fitGraph()
}, { flush: 'post' })
const initializeView = () => {
  if (initialized) return
  initialized = true
  if (vertical.value) {
    void fitGraph()
    return
  }
  readable(0)
}
const changeZoom = (step: number) => zoomTo(Math.max(0.1, Math.min(2.5, Math.round((getViewport().zoom + step) * 100) / 100)), { duration: 180 })
defineExpose({
  fit: () => vertical.value ? fitGraph() : fitView({ padding: 0.18, duration: 200, minZoom: 0.1, maxZoom: 1.25 }),
  readable,
  zoomIn: () => changeZoom(0.25),
  zoomOut: () => changeZoom(-0.25),
  project: screenToFlowCoordinate
})
</script>

<style scoped>
.workflow-graph { background: #f8fafc; }
.workflow-graph.vertical-graph { height: calc(100% - 96px); }
.vertical-graph .workflow-port-label { right: auto; bottom: 4px; transform: translateX(-50%); }
.vertical-graph .workflow-action:has(.workflow-port-label) { padding-bottom: 24px; }
.workflow-action { position: relative; width: 244px; min-height: 84px; padding: 16px; border: 1px solid #e2e8f0; border-left: 3px solid var(--node-color); border-radius: 12px; background: white; box-shadow: 0 2px 8px #0f172a08; }
.workflow-node-result { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 11px; line-height: 18px; white-space: nowrap; }
.workflow-node-log-button { display: inline-flex; align-items: center; gap: 4px; padding: 1px 3px; border-radius: 4px; color: #64748b; }
.workflow-node-log-button:hover { background: #ffffffb3; color: #0f172a; }
.run-success { border-color: #86efac; background: #f0fdf4; }
.run-failed { border-color: #fca5a5; background: #fef2f2; }
.run-running { border-color: #93c5fd; background: #eff6ff; }
.run-inactive { border-color: #cbd5e1; background: #f8fafc; }
.workflow-icon { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; color: var(--node-color); background: color-mix(in srgb, var(--node-color) 8%, white); font-size: 18px; }
.workflow-action.has-branches { padding-right: 40px; }
.workflow-port-label { position: absolute; right: 10px; transform: translateY(-50%); color: #64748b; font-size: 10px; line-height: 14px; pointer-events: none; }
.workflow-terminal { width: 136px; min-height: 48px; padding: 12px; border: 1px solid #cbd5e1; border-radius: 24px; background: white; color: #475569; font-size: 13px; font-weight: 600; }
.workflow-terminal.run-success { background: #f0fdf4; }
.workflow-terminal.run-failed { background: #fef2f2; }
.workflow-frame { width: 100%; height: 100%; border: 1px dashed; border-radius: 14px; padding: 12px 16px; background: #f1f5f94d; }
.is-selected { outline: 2px solid #3b82f6; outline-offset: 3px; }
:deep(.vue-flow__handle) { width: 10px; height: 10px; border: 2px solid white; background: #94a3b8; }
:deep(.vue-flow__handle.connectable:hover), :deep(.vue-flow__handle.valid) { background: #16a34a; }
</style>
