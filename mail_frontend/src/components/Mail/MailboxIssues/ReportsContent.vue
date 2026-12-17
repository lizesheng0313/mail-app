<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-3">
      <span class="text-xs text-gray-500">{{ total }} 条上报</span>
      <button type="button" class="text-xs text-primary-600" :disabled="loading" @click="load()">刷新</button>
    </div>
    <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
    <div v-if="loading && !items.length" class="py-12 text-center text-sm text-gray-400" role="status">加载中</div>
    <div v-else class="grid min-w-0 grid-cols-1 items-start gap-4 md:grid-cols-2">
      <div class="min-w-0">
        <div class="overflow-hidden rounded-lg border border-gray-200">
          <button
            v-for="item in items" :key="item.id" type="button"
            class="block w-full border-b border-gray-100 p-4 text-left last:border-0 hover:bg-gray-50"
            :class="selectedId === item.id ? 'bg-primary-50' : 'bg-white'"
            :aria-current="selectedId === item.id ? 'true' : undefined"
            @click="select(item.id)"
          >
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
              <span class="font-mono">{{ item.report_no }}</span>
              <span>{{ formatTime(item.created_at_ms) }}</span>
            </div>
            <p class="mt-3 break-all text-sm font-medium text-gray-900">{{ item.email }}</p>
            <p class="mt-2 break-words text-xs leading-5 text-gray-600">{{ item.summary }}</p>
            <p v-if="admin && item.occurrence_count > 1" class="mt-2 text-xs text-gray-500">
              上报 {{ item.occurrence_count }} 次
            </p>
          </button>
          <p v-if="!items.length" class="p-12 text-center text-sm text-gray-400">暂无上报</p>
        </div>
        <Pagination
          v-if="totalPages > 1" :current-page="page" :total-pages="totalPages"
          :total="total" :loading="loading" @page-change="changePage"
        />
      </div>
      <section v-if="detail" class="min-w-0 rounded-lg border border-gray-200 bg-white p-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-semibold text-gray-900">上报详情</h3>
          <span class="font-mono text-xs text-gray-500">{{ detail.report_no }}</span>
        </div>
        <p class="mt-3 break-all text-sm text-gray-900">{{ detail.email }}</p>
        <p class="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-gray-700">{{ detail.summary }}</p>
        <p v-if="detail.description && detail.description !== detail.summary"
          class="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-gray-700">{{ detail.description }}</p>
        <div v-if="images.length" class="mt-4 grid grid-cols-2 gap-2">
          <a v-for="image in images" :key="image.id" :href="image.url" target="_blank" rel="noopener">
            <img :src="image.url" alt="问题截图" class="max-h-40 w-full rounded border border-gray-100 object-contain" />
          </a>
        </div>
        <div v-if="admin" class="mt-4 rounded-md bg-gray-50 p-3">
          <h4 class="text-xs font-medium text-gray-700">后台诊断日志</h4>
          <p v-if="!hasLogs" class="mt-2 text-xs text-gray-500">该错误没有可关联的日志记录</p>
          <template v-for="source in logSources" :key="source.name">
            <template v-if="source.data">
              <div class="mt-3 flex flex-wrap gap-2 text-xs text-gray-500">
                <span>{{ source.name }}</span>
                <span class="break-all font-mono">{{ source.data.request_id || source.data.operation_id }}</span>
              </div>
              <p v-if="source.name === '桌面端'" class="mt-1 text-xs text-gray-500">客户端提交</p>
              <pre v-if="source.data.logs?.length" class="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md bg-white p-3 text-xs leading-5 text-gray-700">{{ source.data.logs.map(formatLog).join('\n\n') }}</pre>
            </template>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Pagination from '@/components/Pagination/index.vue'
import { mailboxIssues } from '@/api/mailboxIssues'

type LogEntry = { time_ms: number; level: string; logger?: string; message: string }
type Diagnostic = { source?: string; request_id?: string; operation_id?: string; logs?: LogEntry[] }
type Report = {
  id: number
  report_no: string
  email: string
  summary: string
  description?: string
  created_at_ms: number
  occurrence_count: number
  diagnostic?: Diagnostic & { client?: Diagnostic }
}

const props = defineProps<{ admin?: boolean; initialReportId?: number }>()
const items = ref<Report[]>([])
const detail = ref<Report | null>(null)
const selectedId = ref(props.initialReportId || 0)
const page = ref(1)
const total = ref(0)
const totalPages = ref(0)
const error = ref('')
const loading = ref(false)
const images = ref<{ id: string; url: string }[]>([])
let listSequence = 0
let detailSequence = 0

const logSources = computed(() => [
  { name: '服务端', data: detail.value?.diagnostic?.source === 'server' ? detail.value.diagnostic : null },
  { name: '桌面端', data: detail.value?.diagnostic?.client }
])
const hasLogs = computed(() => logSources.value.some(source => source.data?.logs?.length))
const formatTime = (time: number) => time ? new Date(time).toLocaleString() : ''
const formatLog = (log: LogEntry) => `${formatTime(log.time_ms)} ${log.level} ${log.logger || ''}\n${log.message}`
const message = (cause: any) => cause?.response?.data?.message || cause?.message || '加载失败，请重试'

function clearDetail() {
  detailSequence++
  detail.value = null
  images.value.forEach(image => URL.revokeObjectURL(image.url))
  images.value = []
}

function changePage(value: number) {
  page.value = value
  selectedId.value = 0
  clearDetail()
  void load()
}

async function load() {
  const sequence = ++listSequence
  const session = localStorage.getItem('token')
  const current = () => sequence === listSequence && session === localStorage.getItem('token')
  loading.value = true
  error.value = ''
  try {
    const result = await mailboxIssues.list(props.admin, page.value)
    if (!current()) return
    if (result.code !== 0) throw new Error(result.message)
    items.value = result.data.items
    total.value = result.data.total
    totalPages.value = result.data.total_pages
    const id = selectedId.value || items.value[0]?.id
    if (id) await select(id)
    else clearDetail()
  } catch (cause) {
    if (current()) error.value = message(cause)
  } finally {
    if (sequence === listSequence) loading.value = false
  }
}

async function select(id: number) {
  clearDetail()
  const sequence = detailSequence
  const session = localStorage.getItem('token')
  const current = () => sequence === detailSequence && session === localStorage.getItem('token')
  selectedId.value = id
  error.value = ''
  try {
    const result = await mailboxIssues.detail(id, props.admin)
    if (!current()) return
    if (result.code !== 0) throw new Error(result.message)
    detail.value = result.data
    for (const image of result.data.images || []) {
      const blob = await mailboxIssues.image(image.id, props.admin)
      if (!current()) return
      images.value.push({ id: image.id, url: URL.createObjectURL(blob) })
    }
  } catch (cause) {
    if (current()) error.value = message(cause)
  }
}

watch(() => props.initialReportId, id => { if (id) void select(id) })
void load()
onBeforeUnmount(() => { listSequence++; clearDetail() })
</script>
