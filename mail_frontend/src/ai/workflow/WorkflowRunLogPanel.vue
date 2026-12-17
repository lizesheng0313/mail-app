<template>
  <section class="shrink-0 border-t border-slate-200 bg-white" :aria-label="t('workflowCanvas.executionLog')">
    <section v-if="bindings?.length" class="max-h-28 overflow-y-auto bg-emerald-50 px-4 py-2 text-xs" :aria-label="t('externalMailbox.auxiliaryLinked')">
      <div v-for="item in bindings" :key="item.scope + item.primary_address" class="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-0.5">
        <span class="inline-flex items-center gap-1 font-medium text-emerald-800">
          <ShieldCheckIcon class="h-4 w-4" />{{ t('externalMailbox.auxiliaryLinked') }}
        </span>
        <span class="break-all text-slate-800">{{ item.primary_address }}</span>
        <ArrowRightIcon class="h-3.5 w-3.5 text-emerald-700" />
        <span class="break-all text-slate-800">{{ item.auxiliary_address }}</span>
        <time class="ml-auto text-[11px] tabular-nums text-slate-500">{{ new Date(item.bound_at).toLocaleString(locale) }}</time>
      </div>
    </section>
    <header class="flex h-10 items-center gap-3 px-4 text-xs">
      <button type="button" class="flex h-full min-w-0 items-center gap-2 font-medium text-slate-700 hover:text-primary-700"
        :aria-expanded="open" :aria-label="t(open ? 'workflowCanvas.collapseLogs' : 'workflowCanvas.executionLog')" @click="emit('update:open', !open)">
        <ChevronDownIcon v-if="open" class="h-4 w-4" /><ChevronUpIcon v-else class="h-4 w-4" />
        {{ t('workflowCanvas.executionLog') }}
      </button>
      <span v-if="status" :class="status === 'failed' ? 'text-red-600' : ['completed', 'success'].includes(status) ? 'text-emerald-700' : 'text-slate-500'">{{ t(`workflowCanvas.status_${status}`) }}</span>
      <span v-if="activeNode" class="min-w-0 truncate text-blue-700">{{ activeNode }}</span>
      <span v-if="duration != null" class="font-mono tabular-nums text-slate-500">{{ formatDuration(duration) }}</span>
      <span v-if="nodeId" class="ml-auto min-w-0 truncate text-slate-500">{{ nodeTitle }}</span>
      <button v-if="nodeId && configurable" type="button" class="shrink-0 rounded-md px-2 py-1 text-primary-700 hover:bg-primary-50" @click="emit('configure', nodeId)">{{ t('workflowCanvas.parameters') }}</button>
      <button v-if="nodeId" type="button" class="shrink-0 rounded-md px-2 py-1 text-primary-700 hover:bg-primary-50" @click="emit('update:nodeId', '')">{{ t('workflowCanvas.allLogs') }}</button>
    </header>
    <WorkflowRunLog v-if="open" :key="nodeId" class="workflow-bottom-log px-4 pb-2" :logs="visibleLogs" status="" :error="error" hide-summary />
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowRightIcon, ChevronDownIcon, ChevronUpIcon, ShieldCheckIcon } from '@heroicons/vue/24/outline'
import { formatDuration, type AuxiliaryReceipt, type RunLog } from './execution'
import WorkflowRunLog from './WorkflowRunLog.vue'
const props = defineProps<{
  open: boolean; logs: RunLog[]; status: string; duration?: number | null; error?: string
  nodeId?: string; nodeTitle?: string; activeNode?: string; configurable?: boolean
  bindings?: AuxiliaryReceipt[]
}>()
const emit = defineEmits<{ 'update:open': [value: boolean]; 'update:nodeId': [value: string]; configure: [id: string] }>()
const { t, locale } = useI18n()
const visibleLogs = computed(() => !props.nodeId ? props.logs : props.logs.filter(log =>
  props.nodeId === 'start' || props.nodeId === 'end' ? !log.node_id : log.node_id === props.nodeId))
</script>

<style scoped>
.workflow-bottom-log { height: clamp(140px, 27vh, 300px); }
@media (max-height: 600px) { .workflow-bottom-log { height: 130px; } }
</style>
