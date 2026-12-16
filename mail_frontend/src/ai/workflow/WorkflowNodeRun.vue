<template>
  <section v-if="status || logs.length || error" class="node-run" :data-node-run="nodeId" @pointerdown.stop @click.stop>
    <div class="node-run-summary">
      <span class="node-run-state" :class="tone">
        <ArrowPathIcon v-if="status === 'running'" class="h-3.5 w-3.5 animate-spin" />
        <CheckCircleIcon v-else-if="['success', 'completed', 'simulated'].includes(status)" class="h-3.5 w-3.5" />
        <XCircleIcon v-else-if="status === 'failed'" class="h-3.5 w-3.5" />
        <span v-if="status">{{ t(`workflowCanvas.status_${status}`) }}</span>
        <span v-if="duration != null" :data-node-duration="nodeId" class="font-mono tabular-nums">{{ formatDuration(duration) }}</span>
      </span>
      <button type="button" class="nodrag nopan node-run-toggle" :aria-label="`${t('workflowCanvas.executionLog')} · ${title}`"
        :aria-expanded="expanded" @click="emit('toggle')">
        <ChevronUpIcon v-if="expanded" class="h-3.5 w-3.5" /><CommandLineIcon v-else class="h-3.5 w-3.5" />
      </button>
    </div>
    <p v-if="error && !expanded" class="mt-2 line-clamp-2 break-words text-left text-xs font-normal text-red-600">{{ error }}</p>
    <div v-if="expanded" class="nodrag nopan nowheel node-run-details">
      <WorkflowRunLog :status="''" :logs="details" :error="error" compact />
      <button v-if="configurable" type="button" class="mt-2 rounded px-1.5 py-1 text-xs text-slate-500 hover:bg-white" @click="emit('configure')">{{ t('workflowCanvas.parameters') }}</button>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowPathIcon, CheckCircleIcon, ChevronUpIcon, CommandLineIcon, XCircleIcon } from '@heroicons/vue/24/outline'
import WorkflowRunLog from './WorkflowRunLog.vue'
import { formatDuration, type RunLog } from './execution'
const props = defineProps<{ nodeId: string; title: string; status: string; duration?: number | null; error?: string; logs: RunLog[]; expanded: boolean; configurable?: boolean }>()
const emit = defineEmits<{ toggle: []; configure: [] }>()
const { t } = useI18n()
const tone = computed(() => props.status === 'failed' ? 'text-red-600' : ['success', 'completed', 'simulated'].includes(props.status) ? 'text-green-700' : props.status === 'running' ? 'text-blue-600' : 'text-slate-500')
// Lifecycle state already appears once in the node summary. Retain errors and artifacts.
const details = computed(() => props.logs.filter(log => log.screenshot_url || log.level === 'ERROR' || log.status === 'failed' ||
  !/^(?:(?:节点|步骤|任务|流程)?(?:开始执行|执行开始|执行成功|执行完成|开始|完成|成功)|(?:node |step |workflow )?(?:started|completed|succeeded))[:：.!。\s]*$/i.test(log.message.trim())))
</script>
<style scoped>
.node-run { margin-top: 10px; padding-top: 8px; border-top: 1px solid #0f172a0d; }
.node-run-summary { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.node-run-state { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 400; white-space: nowrap; }
.node-run-toggle { display: grid; width: 24px; height: 24px; place-items: center; border-radius: 6px; color: #64748b; }
.node-run-toggle:hover, .node-run-toggle[aria-expanded=true] { background: #ffffffb3; color: #0f172a; }
.node-run-details { margin-top: 6px; text-align: left; font-weight: 400; }
.node-run-details :deep(.node-log-body) { max-height: 176px; overscroll-behavior: contain; }
</style>
