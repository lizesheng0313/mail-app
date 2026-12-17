<template>
  <section class="fixed inset-0 z-[3100] flex min-h-0 flex-col bg-white" role="dialog" aria-modal="true"
    :aria-label="t('workflowCanvas.executionView')" @keydown.esc.stop="emit('close')">
    <header class="flex h-11 shrink-0 items-center gap-3 border-b border-gray-200 px-4">
      <h2 class="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">{{ draft?.name || name || t('workflowCanvas.executionView') }}</h2>
      <span v-if="status" class="shrink-0 text-xs" :class="status === 'failed' ? 'text-red-600' : status === 'completed' ? 'text-green-600' : 'text-gray-500'">{{ t(`workflowCanvas.status_${status}`) }}</span>
      <span v-if="duration != null" class="shrink-0 font-mono text-xs tabular-nums text-gray-500">{{ formatDuration(duration) }}</span>
      <button type="button" class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
        :aria-label="t('common.close')" @click="emit('close')"><XMarkIcon class="h-4 w-4" /></button>
    </header>
    <WorkflowSubflowRun :bindings="bindings" v-if="nestedStep" :workflow="nestedStep.parameters.workflow" :parent-id="'step:' + nestedStep.step_id" :tools="tools" :nodes="nodes" :logs="logs" :now="now" :status="status" @close="nestedStepId = ''" />
    <main class="relative min-h-0 flex-1 overflow-hidden">
      <WorkflowGraph v-if="draft" ref="graph" :draft="draft" :tools="tools" :selected-id="selectedId" disabled initial-overview
        :projection="tree" :rounds="frameRun?.rounds" :scopes="frameRun?.scopes" @round="pickRound"
        :results="frameRun?.current || results" :log-counts="logCounts" :now="now" @logs="showNodeLogs" @select="selectNode" @zoom="zoom = $event" />
      <div v-else class="grid h-full place-items-center px-6 text-sm text-gray-500" role="status">{{ t(loading ? 'common.loading' : 'workflowCanvas.snapshotUnavailable') }}</div>
      <div v-if="error" role="alert" class="absolute left-4 right-4 top-4 rounded-lg border border-red-100 bg-white px-3 py-2 text-xs text-red-600">
        {{ error }} <button type="button" class="ml-2 text-primary-700" @click="load">{{ t('common.retry') }}</button>
      </div>
      <div v-if="draft" class="absolute bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-gray-200 bg-white p-1.5 shadow-sm" role="toolbar" :aria-label="t('workflowCanvas.canvasTools')">
        <button type="button" class="viewer-tool" :aria-label="t('workflowCanvas.zoomOut')" @click="graph?.zoomOut()"><MinusIcon /></button>
        <span class="min-w-12 text-center font-mono text-xs tabular-nums text-gray-600">{{ Math.round(zoom * 100) }}%</span>
        <button type="button" class="viewer-tool" :aria-label="t('workflowCanvas.zoomIn')" @click="graph?.zoomIn()"><PlusIcon /></button>
        <button type="button" class="viewer-tool" :aria-label="t('workflowCanvas.fitView')" @click="graph?.fit()"><ViewfinderCircleIcon /></button>

      </div>
      <WorkflowRunLog v-if="!draft && !loading" class="absolute inset-x-4 top-12 bottom-4 rounded-xl border border-gray-200 bg-white p-4" :logs="logs" :status="''" :error="connectionError" compact />
      <p v-else-if="connectionError" role="alert" class="absolute left-4 top-4 text-xs text-amber-600">{{ connectionError }}</p>
    </main>
    <WorkflowRunLogPanel :bindings="bindings" v-if="draft" v-model:open="logsOpen" v-model:node-id="selectedId" :logs="frameRun?.forNode(selectedId) || logs" :status="''" :error="connectionError"
      :active-node="activeNodeTitle" :node-title="tree?.nodes.get(selectedId)?.node.title" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { MinusIcon, PlusIcon, ViewfinderCircleIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import { workflowApi } from '@/api/workflow'
import { useUserStore } from '@/stores/user'
import { executionAssistantContext } from '@/services/unifiedAssistant'
import { authoringApi, streamRun } from './api'
import { graphOf, normalizeDraft, type Draft } from './model'
import { formatDuration, type AuxiliaryReceipt, type NodeRun, type RunLog } from './execution'
import { frameRuns, frameTree, isFrame } from './frameCanvas'
import WorkflowGraph from './WorkflowGraph.vue'
import WorkflowRunLog from './WorkflowRunLog.vue'
import WorkflowRunLogPanel from './WorkflowRunLogPanel.vue'
import WorkflowSubflowRun from './WorkflowSubflowRun.vue'

const props = defineProps<{ execution: Record<string, any>; name?: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const user = useUserStore()
const graph = ref<InstanceType<typeof WorkflowGraph>>()
const draft = ref<Draft | null>(null), tools = ref<any[]>([]), logs = ref<RunLog[]>([])
const nodes = ref<Record<string, NodeRun>>({})
const bindings = ref<AuxiliaryReceipt[]>([])
const selectedId = ref(''), status = ref(''), error = ref(''), connectionError = ref('')
const logsOpen = ref(true)
const nestedStepId = ref('')
const nestedStep = computed(() => draft.value?.steps.find(step => step.step_id === nestedStepId.value && step.parameters?.workflow?.steps))
const activeNodeTitle = computed(() => draft.value ? graphOf(draft.value).nodes.filter(node => nodes.value[node.id]?.status === 'running').map(node => node.title).join(' · ') : '')
const loading = ref(false), zoom = ref(1), clock = ref(Date.now()), offset = ref(0)
const started = ref<number | null>(null), finishedDuration = ref<number | null>(null)
const now = computed(() => clock.value + offset.value)
const duration = computed(() => status.value === 'running' && started.value != null ? Math.max(0, now.value - started.value) : finishedDuration.value)
const results = computed<Record<string, NodeRun>>(() => {
  const values = { ...nodes.value }
  if (draft.value) for (const node of graphOf(draft.value).nodes) {
    if (node.kind === 'start') values[node.id] = { status: started.value != null ? 'success' : 'pending' }
    if (node.kind === 'end') values[node.id] = { status: ['running', 'pending'].includes(status.value) ? 'pending' : status.value, duration_ms: duration.value }
  }
  return values
})
const tree = computed(() => draft.value ? frameTree(draft.value) : undefined)
const pickedRounds = ref<Record<string, string>>({})
function pickRound(id: string, scope: string) { pickedRounds.value[id] = scope }
const frameRun = computed(() => tree.value && frameRuns(tree.value, results.value, logs.value, pickedRounds.value))
const logCounts = computed(() => {
  const counts: Record<string, number> = {}
  for (const log of logs.value) if (log.node_id) counts[log.node_id] = (counts[log.node_id] || 0) + 1
  if (draft.value) for (const node of graphOf(draft.value).nodes) if (node.kind !== 'action') counts[node.id] = logs.value.filter(log => !log.node_id).length
  return counts
})
let controller: AbortController | undefined, generation = 0, disposed = false
let timer: ReturnType<typeof setInterval> | undefined
let context: { executionId: number; name: string } | null = null
const normalizedStatus = (value: string) => ({ success: 'completed', created: 'pending', executing: 'running', cancelled: 'stopped' }[value] || value || '')
function showNodeLogs(id: string) { selectedId.value = id; logsOpen.value = true }
function selectNode(kind: string, id: string) {
  if (kind !== 'node') return
  showNodeLogs(id)
  const step = draft.value?.steps.find(step => id === 'step:' + step.step_id)
  if (!isFrame(step) && step?.parameters?.workflow?.steps) nestedStepId.value = step.step_id
}
async function legacyLogs(current: number) {
  const record = props.execution
  if (!record.workflow_id || !record.execution_id) throw new Error(t('executionHistory.loadLogsFailed'))
  const response: any = await workflowApi.getExecutionLogs(record.workflow_id, record.execution_id)
  if (disposed || current !== generation) return
  if (response.code !== 0) throw new Error(response.message || t('executionHistory.loadLogsFailed'))
  logs.value = (response.data?.logs || []).map((log: any, index: number) => {
    let data = log.log_data
    try { data = typeof data === 'string' ? JSON.parse(data) : data } catch { data = {} }
    return { id: log.id || index + 1, created_at: log.created_at, node_id: data?.node_id || (log.step_id ? `step:${log.step_id}` : null),
      step_name: log.step_name, level: log.log_level || 'INFO', status: data?.node_status, message: log.log_message || '', duration_ms: data?.duration_ms ?? log.execution_time_ms,
      screenshot_url: data?.screenshot_url }
  })
}
async function load() {
  controller?.abort(); controller = new AbortController()
  const connection = controller, current = ++generation
  draft.value = null; tools.value = []; logs.value = []; bindings.value = []; nodes.value = {}; selectedId.value = ''; error.value = ''; connectionError.value = ''
  logsOpen.value = true
  nestedStepId.value = ''; pickedRounds.value = {}
  loading.value = true; offset.value = 0; status.value = normalizedStatus(props.execution.status)
  started.value = null; finishedDuration.value = typeof props.execution.duration === 'number' ? props.execution.duration : null
  const executionId = Number(props.execution.id)
  context = { executionId, name: props.name || '' }; executionAssistantContext.value = context
  try {
    if (!Number.isSafeInteger(executionId) || executionId <= 0) { await legacyLogs(current); return }
    let response: any
    try { response = await authoringApi.runCanvas(executionId, connection.signal) }
    catch (cause: any) {
      if ([403, 404].includes(cause?.response?.status)) { await legacyLogs(current); return }
      throw cause
    }
    if (disposed || current !== generation || connection.signal.aborted) return
    if (response.code !== 0) throw new Error(response.message || t('executionHistory.loadLogsFailed'))
    draft.value = response.data.draft ? normalizeDraft(response.data.draft) : null
    tools.value = response.data.tools || []
    if (context) context.name = draft.value?.name || props.name || ''
    loading.value = false
    void streamRun(executionId, 0, connection.signal, event => {
      if (disposed || current !== generation || connection.signal.aborted) return
      if (event.type === 'connection') { connectionError.value = [event.message, t('workflowCanvas.reconnecting')].filter(Boolean).join(' · '); return }
      if (event.type !== 'run') return
      const data = event.data
      bindings.value = data.auxiliary_bindings || []
      nodes.value = data.node_details || Object.fromEntries(Object.entries(data.nodes || {}).map(([id, value]) => [id, { status: String(value) }]))
      const combined = new Map(logs.value.map(log => [log.id, log])); for (const log of data.logs || []) combined.set(log.id, log)
      logs.value = [...combined.values()].sort((a, b) => a.id - b.id)
      status.value = data.stopped ? 'stopped' : normalizedStatus(data.status)
      started.value = data.started_at ?? null; finishedDuration.value = data.duration_ms ?? null
      if (data.server_time) offset.value = data.server_time - Date.now()
      clock.value = Date.now(); connectionError.value = ''
    }).catch(cause => { if (!disposed && current === generation && !connection.signal.aborted) connectionError.value = cause?.message || t('workflowCanvas.logReadFailed') })
  } catch (cause: any) {
    if (!disposed && current === generation && !connection.signal.aborted) error.value = cause?.message || t('executionHistory.loadLogsFailed')
  } finally { if (!disposed && current === generation) loading.value = false }
}
watch(() => props.execution, () => void load())
watch(() => user.user?.id, () => {
  controller?.abort(); generation++; draft.value = null; logs.value = []; nodes.value = {}
  if (executionAssistantContext.value === context) executionAssistantContext.value = null
  emit('close')
})
onMounted(() => { void load(); timer = setInterval(() => { if (status.value === 'running') clock.value = Date.now() }, 250) })
onBeforeUnmount(() => { disposed = true; generation++; controller?.abort(); clearInterval(timer); if (executionAssistantContext.value === context) executionAssistantContext.value = null })
</script>

<style scoped>
.viewer-tool { display: flex; height: 32px; width: 32px; align-items: center; justify-content: center; border-radius: 8px; color: #64748b; }
.viewer-tool:hover { background: #f0fdf4; color: #15803d; }
.viewer-tool svg { height: 18px; width: 18px; }
</style>
