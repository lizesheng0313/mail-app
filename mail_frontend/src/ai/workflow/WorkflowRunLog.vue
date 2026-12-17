<template>
  <section class="node-run-log flex min-h-0 flex-col" :aria-label="t('workflowCanvas.executionLog')">
    <div v-if="!compact && !hideSummary" class="mb-3 flex items-center gap-3 text-xs text-gray-500">
      <span v-if="status" class="flex items-center gap-1.5" :class="status === 'failed' ? 'text-red-600' : ['success', 'completed'].includes(status) ? 'text-green-600' : ''">
        <span class="h-1.5 w-1.5 rounded-full" :class="status === 'failed' ? 'bg-red-500' : ['success', 'completed'].includes(status) ? 'bg-green-500' : status === 'running' ? 'animate-pulse bg-blue-500' : 'bg-gray-400'" />
        {{ t(`workflowCanvas.status_${status}`) }}
      </span>
      <span class="font-mono tabular-nums">{{ formatDuration(duration) }}</span>
      <span class="ml-auto text-gray-400">{{ logs.length }}</span>
    </div>
    <div v-if="error" role="alert" class="mb-3 text-xs text-amber-600">{{ error }}</div>
    <div ref="scrollArea" role="log" class="node-log-body overflow-auto" :class="{ 'bottom-rows': hideSummary }" @scroll="onScroll">
      <article v-for="log in logs" :key="log.id" :data-log-id="log.id" class="border-t border-gray-100 py-3 text-xs">
        <div class="mb-1.5 flex items-center gap-2 text-[11px] text-gray-400">
          <time class="font-mono tabular-nums">{{ time(log.created_at) }}</time>
          <span v-if="!compact && log.step_name" class="min-w-0 truncate font-medium text-slate-700">{{ log.step_name }}</span>
          <span v-if="!compact" :class="log.status === 'failed' || log.level === 'ERROR' ? 'text-red-600' : log.status === 'success' ? 'text-green-600' : ''">
            {{ log.status ? t(`workflowCanvas.status_${log.status}`) : log.level }}
          </span>
          <span v-if="!compact && log.duration_ms != null" class="ml-auto font-mono tabular-nums">{{ formatDuration(log.duration_ms) }}</span>
        </div>
        <div v-if="!hideSummary || !duplicateStatus(log)" class="min-w-0 whitespace-pre-wrap break-words text-gray-700" :class="log.status === 'failed' || log.level === 'ERROR' ? 'text-red-600' : ''">{{ log.message }}</div>
        <div v-if="filename(log)" class="mt-2">
          <a v-if="previews[filename(log)]" :href="previews[filename(log)]" target="_blank" rel="noopener noreferrer">
            <img :src="previews[filename(log)]" :alt="t('workflowBrowser.nodes.capture_screenshot')" class="max-h-40 max-w-full rounded-lg border border-gray-200" />
          </a>
          <button v-else type="button" class="rounded-md px-2 py-1 text-primary-700 hover:bg-primary-50 disabled:opacity-50"
            :disabled="!!requests[filename(log)]" @click="loadScreenshot(filename(log))">{{ t(requests[filename(log)] ? 'common.loading' : 'workflowBrowser.nodes.capture_screenshot') }}</button>
          <span v-if="failures[filename(log)]" role="alert" class="ml-2 text-amber-600">{{ t('executionHistory.loadLogsFailed') }}</span>
        </div>
      </article>
      <div v-if="!logs.length" class="grid min-h-24 place-items-center text-xs text-gray-400">{{ t('workflowCanvas.noLogs') }}</div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowReactive, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { getWorkflowScreenshotFilename } from '@/utils/workflowScreenshots'
import { formatDuration, type RunLog } from './execution'
const props = defineProps<{
  status: string; duration?: number | null; logs: RunLog[]; error?: string; compact?: boolean; hideSummary?: boolean
}>()
const { t, locale } = useI18n()
const scrollArea = ref<HTMLElement>()
const lifecycle: Record<string, string> = { running: '开始执行', success: '执行成功', failed: '执行失败', skipped: '已跳过', interrupted: '执行中断' }
const duplicateStatus = (log: RunLog) => log.status && lifecycle[log.status] === log.message
const filename = (log: RunLog) => getWorkflowScreenshotFilename(log.screenshot_url)
const previews = ref<Record<string, string>>({}), failures = ref<Record<string, boolean>>({})
const requests = shallowReactive<Record<string, AbortController>>({})
const filenames = computed(() => new Set(props.logs.map(filename).filter(Boolean)))
function discardScreenshot(name: string) {
  requests[name]?.abort(); delete requests[name]
  if (previews.value[name]) URL.revokeObjectURL(previews.value[name])
  delete previews.value[name]; delete failures.value[name]
}
async function loadScreenshot(name: string) {
  if (!filenames.value.has(name) || requests[name] || previews.value[name]) return
  const controller = new AbortController(); requests[name] = controller; delete failures.value[name]
  try {
    const { workflowApi } = await import('@/api/workflow')
    const blob = await workflowApi.getScreenshot(name, controller.signal)
    if (!controller.signal.aborted && filenames.value.has(name)) {
      if (!(blob instanceof Blob) || !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type)) throw new Error('Invalid image')
      previews.value[name] = URL.createObjectURL(blob)
    }
  } catch { if (!controller.signal.aborted) failures.value[name] = true }
  finally { if (requests[name] === controller) delete requests[name] }
}
watch(filenames, names => {
  for (const name of new Set([...Object.keys(previews.value), ...Object.keys(requests), ...Object.keys(failures.value)])) {
    if (!names.has(name)) discardScreenshot(name)
  }
})
onBeforeUnmount(() => {
  for (const name of new Set([...Object.keys(previews.value), ...Object.keys(requests)])) discardScreenshot(name)
})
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
.node-log-body { flex: 1; min-height: 0; }
.bottom-rows article { padding: 8px 0; }
.bottom-rows article > div:first-child { margin: 0; color: #64748b; }
@media (min-width: 900px) {
  .bottom-rows article { display: grid; grid-template-columns: minmax(250px, 36%) minmax(0, 1fr); align-items: baseline; gap: 4px 16px; }
  .bottom-rows article > div:not(:first-child) { grid-column: 2; }
}
</style>
