<template>
  <section class="node-run-log" :aria-label="t('workflowCanvas.executionLog')">
    <div class="mb-3 flex items-center gap-3 text-xs text-gray-500">
      <span v-if="status" class="flex items-center gap-1.5" :class="status === 'failed' ? 'text-red-600' : ['success', 'completed'].includes(status) ? 'text-green-600' : ''">
        <span class="h-1.5 w-1.5 rounded-full" :class="status === 'failed' ? 'bg-red-500' : ['success', 'completed'].includes(status) ? 'bg-green-500' : status === 'running' ? 'animate-pulse bg-blue-500' : 'bg-gray-400'" />
        {{ t(`workflowCanvas.status_${status}`) }}
      </span>
      <span class="font-mono tabular-nums">{{ formatDuration(duration) }}</span>
      <span class="ml-auto text-gray-400">{{ logs.length }}</span>
    </div>
    <div v-if="error" role="alert" class="mb-3 text-xs text-amber-600">{{ error }}</div>
    <div ref="scrollArea" role="log" class="node-log-body overflow-auto" @scroll="onScroll">
      <article v-for="log in logs" :key="log.id" :data-log-id="log.id" class="border-t border-gray-100 py-3 text-xs">
        <div class="mb-1.5 flex items-center gap-2 text-[11px] text-gray-400">
          <time class="font-mono tabular-nums">{{ time(log.created_at) }}</time>
          <span :class="log.status === 'failed' || log.level === 'ERROR' ? 'text-red-600' : log.status === 'success' ? 'text-green-600' : ''">
            {{ log.status ? t(`workflowCanvas.status_${log.status}`) : log.level }}
          </span>
          <span v-if="log.duration_ms != null" class="ml-auto font-mono tabular-nums">{{ formatDuration(log.duration_ms) }}</span>
        </div>
        <div class="whitespace-pre-wrap break-words text-gray-700" :class="log.status === 'failed' || log.level === 'ERROR' ? 'text-red-600' : ''">{{ log.message }}</div>
      </article>
      <div v-if="!logs.length" class="grid min-h-24 place-items-center text-xs text-gray-400">{{ t('workflowCanvas.noLogs') }}</div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatDuration, type RunLog } from './execution'
const props = defineProps<{
  status: string; duration?: number | null; logs: RunLog[]; error?: string
}>()
const { t, locale } = useI18n()
const scrollArea = ref<HTMLElement>()
let followEnd = true
let savedScrollTop = 0
const time = (value?: number | null) => value == null ? '—' :
  new Date(value).toLocaleTimeString(locale.value, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }) +
  `.${String(value % 1000).padStart(3, '0')}`
const onScroll = () => {
  const area = scrollArea.value
  if (area) {
    savedScrollTop = area.scrollTop
    followEnd = area.scrollHeight - area.clientHeight - area.scrollTop < 32
  }
}
watch(() => props.logs.length, async () => {
  if (!props.logs.length) { followEnd = true; savedScrollTop = 0 }
  await nextTick()
  if (scrollArea.value) scrollArea.value.scrollTop = followEnd ? scrollArea.value.scrollHeight : savedScrollTop
})
</script>

<style scoped>
.node-log-body { max-height: min(54vh, 480px); }
</style>
