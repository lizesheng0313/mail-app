<template>
  <section class="fixed inset-0 z-[3150] flex min-h-0 flex-col bg-white" role="dialog" aria-modal="true" :aria-label="draft.name">
    <header class="flex h-11 shrink-0 items-center gap-3 border-b border-slate-200 px-3">
      <button type="button" class="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-50" :aria-label="t('workflowCanvas.back')" @click="emit('close')"><ArrowLeftIcon class="h-4 w-4" /></button>
      <h2 class="min-w-0 flex-1 truncate text-sm font-semibold">{{ draft.name }}</h2>
      <CustomSelect v-if="options.length > 1" :model-value="scope" :options="options" size="compact" class="w-24" :aria-label="t('workflowCanvas.subflow')" @change="selectedScope = String($event)" />
      <button v-if="canStop" type="button" class="rounded-md border border-red-200 px-3 py-1 text-xs text-red-600 hover:bg-red-50" @click="emit('stop')">{{ t('workflowCanvas.stop') }}</button>
    </header>
    <main class="relative min-h-0 flex-1">
      <WorkflowGraph :key="scope" ref="graph" :draft="draft" :tools="tools" disabled initial-overview :results="results" :now="now" :log-counts="logCounts"
        :selected-id="nodeId" @select="select" @logs="showLogs" />
      <div class="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
        <button type="button" class="grid h-8 w-8 place-items-center rounded-lg hover:bg-slate-50" :aria-label="t('workflowCanvas.zoomOut')" @click="graph?.zoomOut()"><MinusIcon class="h-4 w-4" /></button>
        <button type="button" class="grid h-8 w-8 place-items-center rounded-lg hover:bg-slate-50" :aria-label="t('workflowCanvas.zoomIn')" @click="graph?.zoomIn()"><PlusIcon class="h-4 w-4" /></button>
        <button type="button" class="grid h-8 w-8 place-items-center rounded-lg hover:bg-slate-50" :aria-label="t('workflowCanvas.fitView')" @click="graph?.fit()"><ViewfinderCircleIcon class="h-4 w-4" /></button>
      </div>
    </main>
    <WorkflowRunLogPanel v-model:open="logsOpen" v-model:node-id="nodeId" :logs="childLogs" status="" :active-node="activeNode"
      :bindings="bindings?.filter(item => item.scope === scope)"
      :node-title="graphOf(draft).nodes.find(node => node.id === nodeId)?.title" />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowLeftIcon, MinusIcon, PlusIcon, ViewfinderCircleIcon } from '@heroicons/vue/24/outline'
import CustomSelect from '@/components/CustomSelect/index.vue'
import { graphOf, normalizeDraft } from './model'
import type { AuxiliaryReceipt, NodeRun, RunLog } from './execution'
import WorkflowGraph from './WorkflowGraph.vue'
import WorkflowRunLogPanel from './WorkflowRunLogPanel.vue'
const props = defineProps<{ workflow: Record<string, any>; parentId: string; tools: any[]; nodes: Record<string, NodeRun>; logs: RunLog[]; now: number; status: string; canStop?: boolean; bindings?: AuxiliaryReceipt[] }>()
const emit = defineEmits<{ close: []; stop: [] }>()
const { t } = useI18n()
const graph = ref<InstanceType<typeof WorkflowGraph>>()
const logsOpen = ref(true), nodeId = ref(''), selectedScope = ref('')
const draft = computed(() => normalizeDraft(props.workflow))
const scopes = computed(() => [...new Set(props.logs.filter(log => log.node_id === props.parentId && log.scope).map(log => log.scope!))])
const options = computed(() => scopes.value.map((value, index) => ({ value, label: String(index + 1) })))
const scope = computed(() => selectedScope.value || scopes.value[scopes.value.length - 1] || '')
const childLogs = computed(() => props.logs.filter(log => log.scope === scope.value).map(log => ({ ...log, node_id: log.child_node_id })))
const results = computed<Record<string, NodeRun>>(() => {
  const prefix = scope.value + '::'
  const values = Object.fromEntries(Object.entries(props.nodes).filter(([key]) => key.startsWith(prefix)).map(([key, result]) => [key.slice(prefix.length), result]))
  if (Object.keys(values).length) values.start = { status: 'success' }
  if (Object.keys(values).length && (scope.value !== scopes.value[scopes.value.length - 1] || !['pending', 'running', 'executing'].includes(props.status))) {
    const statuses = Object.values(values).map(value => value.status)
    values.end = { status: statuses.includes('failed') ? 'failed' : statuses.includes('interrupted') || statuses.includes('stopped') ? 'stopped' : 'success' }
  }
  return values
})
const activeNode = computed(() => graphOf(draft.value).nodes.filter(node => results.value[node.id]?.status === 'running').map(node => node.title).join(' · '))
const logCounts = computed(() => {
  const counts: Record<string, number> = {}
  for (const log of childLogs.value) if (log.node_id) counts[log.node_id] = (counts[log.node_id] || 0) + 1
  return counts
})
function showLogs(id: string) { nodeId.value = id; logsOpen.value = true }
function select(kind: string, id: string) { if (kind === 'node') showLogs(id) }
watch(scope, () => { nodeId.value = '' })
</script>
