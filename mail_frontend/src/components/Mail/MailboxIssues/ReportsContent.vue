<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-3"><CustomSelect v-model="status" :options="statusOptions" aria-label="问题状态" size="sm" class="w-36" /><button type="button" class="text-xs text-primary-600" :disabled="loading" @click="load">刷新</button><span class="ml-auto text-xs text-gray-500">{{ total }} 条上报</span></div>
    <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
    <div v-if="loading && !items.length" class="py-12 text-center text-sm text-gray-400" role="status">加载中</div>
    <div v-else class="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
      <div class="min-w-0"><div class="overflow-hidden rounded-lg border border-gray-200"><button v-for="item in items" :key="item.id" type="button" class="block w-full border-b border-gray-100 p-4 text-left last:border-0 hover:bg-gray-50" :class="selectedId === item.id ? 'bg-primary-50' : 'bg-white'" @click="select(item.id)"><div class="flex flex-wrap items-center justify-between gap-2"><span class="font-mono text-xs text-gray-500">{{ item.report_no }}</span><span class="rounded px-2 py-1 text-xs" :class="statusStyles[item.status]">{{ statusNames[item.status] }}</span></div><p class="mt-3 break-all text-sm font-medium text-gray-900">{{ item.email }}</p><p class="mt-2 break-words text-xs leading-5 text-gray-600">{{ item.summary }}</p><div class="mt-3 flex justify-between gap-2 text-xs text-gray-400"><span>{{ formatTime(item.updated_at_ms) }}</span><span v-if="admin">{{ item.assignee ? '已认领' : '未认领' }} · {{ item.occurrence_count }} 次</span></div></button><p v-if="!items.length" class="p-12 text-center text-sm text-gray-400">暂无上报</p></div><Pagination v-if="totalPages > 1" :current-page="page" :total-pages="totalPages" :total="total" @page-change="value => { page = value; load() }" /></div>
      <section v-if="detail" class="min-w-0 rounded-lg border border-gray-200 bg-white p-4">
        <div class="flex flex-wrap items-center justify-between gap-2"><h3 class="text-sm font-semibold text-gray-900">上报详情</h3><span class="rounded px-2 py-1 text-xs" :class="statusStyles[detail.status]">{{ statusNames[detail.status] }}</span></div><p class="mt-3 break-all text-sm text-gray-900">{{ detail.email }}</p><p class="mt-1 font-mono text-xs text-gray-400">{{ detail.report_no }}</p><p v-if="detail.description" class="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-gray-700">{{ detail.description }}</p>
        <div v-if="images.length" class="mt-4 grid grid-cols-2 gap-2"><a v-for="image in images" :key="image.id" :href="image.url" target="_blank" rel="noopener"><img :src="image.url" alt="问题截图" class="max-h-40 w-full rounded border border-gray-100 object-contain" /></a></div>
        <template v-if="admin"><div class="mt-4 rounded-md bg-gray-50 p-3"><h4 class="text-xs font-medium text-gray-700">后台诊断日志</h4><p v-if="!hasLogs" class="mt-2 text-xs text-gray-500">该错误没有可关联的日志记录</p><template v-for="source in logSources" :key="source.name"><template v-if="source.data"><div class="mt-3 flex flex-wrap gap-2 text-xs text-gray-500"><span>{{ source.name }}</span><span class="break-all font-mono">{{ source.data.request_id || source.data.operation_id }}</span></div><p v-if="source.name === '桌面端'" class="mt-1 text-xs text-gray-500">客户端提交</p><pre v-if="source.data.logs?.length" class="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md bg-white p-3 text-xs leading-5 text-gray-700">{{ source.data.logs.map((log: any) => `${formatTime(log.time_ms)} ${log.level} ${log.logger || ''}\n${log.message}`).join('\n\n') }}</pre></template></template></div></template>
        <h4 class="mb-4 mt-5 text-xs font-medium text-gray-500">处理记录</h4><div v-for="event in detail.events" :key="event.id" class="mb-4 border-l-2 border-gray-100 pl-3"><div class="flex flex-wrap items-center justify-between gap-2 text-xs"><span class="font-medium text-gray-700">{{ event.actor_type === 'admin' ? '客服' : '我' }}<span v-if="event.internal" class="ml-1 font-normal text-gray-400">· 内部</span></span><span class="text-gray-400">{{ formatTime(event.created_at_ms) }}</span></div><p class="mt-1.5 whitespace-pre-wrap break-words text-xs leading-6 text-gray-700">{{ event.content }}</p></div>
        <template v-if="detail.status !== 'closed'"><div v-if="admin" class="mb-3 flex gap-4 border-b border-gray-100"><button type="button" class="pb-2 text-xs" :class="!internal ? 'border-b-2 border-primary-500 text-primary-600' : 'text-gray-500'" @click="internal = false">公开回复</button><button type="button" class="pb-2 text-xs" :class="internal ? 'border-b-2 border-primary-500 text-primary-600' : 'text-gray-500'" @click="internal = true">内部备注</button></div><label class="block"><span class="mb-2 block text-xs font-medium text-gray-700">{{ admin ? internal ? '内部备注' : '回复内容' : '补充内容' }}</span><textarea v-model="reply" :aria-label="admin ? '回复内容' : '补充内容'" :disabled="saving" rows="3" maxlength="1000" class="w-full resize-y rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-100" /></label><div class="mt-3 flex flex-wrap justify-end gap-2"><button v-if="admin && !detail.assignee" type="button" :disabled="saving" class="rounded-md border border-gray-300 px-3 py-2 text-xs text-gray-700" @click="update('processing', true)">认领</button><button v-if="admin && !internal" type="button" :disabled="saving" class="rounded-md border border-gray-300 px-3 py-2 text-xs text-gray-700" @click="update('needs_info')">要求补充</button><button type="button" :disabled="saving" class="rounded-md bg-primary-600 px-3 py-2 text-xs text-white hover:bg-primary-700 disabled:opacity-50" @click="update()">{{ saving ? '提交中' : admin ? internal ? '保存备注' : '发送回复' : '发送' }}</button></div><div v-if="admin || detail.status === 'resolved'" class="mt-4 flex flex-wrap justify-end gap-2 border-t border-gray-100 pt-4"><button v-if="admin && ['pending','needs_info'].includes(detail.status)" type="button" :disabled="saving" class="rounded-md border border-gray-300 px-3 py-2 text-xs" @click="update('processing')">开始处理</button><button v-if="admin && ['pending','processing','needs_info'].includes(detail.status)" type="button" :disabled="saving" class="rounded-md bg-primary-600 px-3 py-2 text-xs text-white" @click="update('resolved')">标记已解决</button><button v-if="!admin && detail.status === 'resolved'" type="button" :disabled="saving" class="rounded-md border border-gray-300 px-3 py-2 text-xs" @click="update('processing')">仍有问题</button><button v-if="detail.status === 'resolved'" type="button" :disabled="saving" class="rounded-md border border-gray-300 px-3 py-2 text-xs" @click="update('closed')">{{ admin ? '关闭问题' : '确认解决' }}</button></div></template>
      </section>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import CustomSelect from '@/components/CustomSelect/index.vue'
import Pagination from '@/components/Pagination/index.vue'
import { mailboxIssues } from '@/api/mailboxIssues'
const props = defineProps<{ admin?: boolean; initialReportId?: number }>()
const statusNames: Record<string, string> = { pending: '待处理', processing: '处理中', needs_info: '待补充', resolved: '已解决', closed: '已关闭' }
const statusStyles: Record<string, string> = { pending: 'bg-amber-50 text-amber-700', processing: 'bg-blue-50 text-blue-700', needs_info: 'bg-orange-50 text-orange-700', resolved: 'bg-primary-50 text-primary-700', closed: 'bg-gray-100 text-gray-600' }
const statusOptions = [{ label: '全部状态', value: '' }, ...Object.entries(statusNames).map(([value, label]) => ({ value, label }))]
const status = ref(''), items = ref<any[]>([]), detail = ref<any>(null), selectedId = ref(props.initialReportId || 0), page = ref(1), total = ref(0), totalPages = ref(0)
const error = ref(''), loading = ref(false), saving = ref(false), reply = ref(''), internal = ref(false), images = ref<{ id: string; url: string }[]>([])
let listSequence = 0, detailSequence = 0, actionKey = '', actionId = ''
const logSources = computed(() => [{ name: '服务端', data: detail.value?.diagnostic?.source === 'server' ? detail.value.diagnostic : null }, { name: '桌面端', data: detail.value?.diagnostic?.client }])
const hasLogs = computed(() => logSources.value.some(source => source.data?.logs?.length))
const formatTime = (time: number) => time ? new Date(time).toLocaleString() : ''
const message = (cause: any) => cause?.response?.data?.message || cause?.message || '加载失败，请重试'
function clearImages() { images.value.forEach(image => URL.revokeObjectURL(image.url)); images.value = [] }
async function load() {
  const sequence = ++listSequence, session = localStorage.getItem('token') || ''
  loading.value = true; error.value = ''
  try {
    const result = await mailboxIssues.list(props.admin, page.value, status.value)
    if (sequence !== listSequence || session !== (localStorage.getItem('token') || '')) return
    if (result.code !== 0) throw new Error(result.message)
    items.value = result.data.items; total.value = result.data.total; totalPages.value = result.data.total_pages
    const id = selectedId.value || items.value[0]?.id
    if (id) await select(id)
    else { detailSequence++; detail.value = null; clearImages() }
  } catch (cause) { if (sequence === listSequence) error.value = message(cause) }
  finally { if (sequence === listSequence) loading.value = false }
}
async function select(id: number) {
  const sequence = ++detailSequence, session = localStorage.getItem('token') || ''
  selectedId.value = id; detail.value = null; clearImages(); reply.value = ''; internal.value = false
  try {
    const result = await mailboxIssues.detail(id, props.admin)
    if (sequence !== detailSequence || session !== (localStorage.getItem('token') || '')) return
    if (result.code !== 0) throw new Error(result.message)
    detail.value = result.data
    for (const image of result.data.images || []) {
      const blob = await mailboxIssues.image(image.id, props.admin)
      if (sequence !== detailSequence || session !== (localStorage.getItem('token') || '')) return
      images.value.push({ id: image.id, url: URL.createObjectURL(blob) })
    }
  } catch (cause) { if (sequence === detailSequence) error.value = message(cause) }
}
async function update(nextStatus?: string, claim = false) {
  if (saving.value || !detail.value) return
  const id = detail.value.id, session = localStorage.getItem('token') || '', content = reply.value.trim()
  const payload = { version: detail.value.version, content, internal: Boolean(props.admin && internal.value), ...(nextStatus ? { status: nextStatus } : {}), claim }
  const key = JSON.stringify([id, payload]); if (key !== actionKey) { actionKey = key; actionId = crypto.randomUUID() }
  saving.value = true; error.value = ''
  try {
    const result = await mailboxIssues.update(id, { ...payload, request_id: actionId }, props.admin)
    if (session !== (localStorage.getItem('token') || '')) return
    if (result.code !== 0) throw new Error(result.message)
    reply.value = ''; await load()
  } catch (cause) { if (session === (localStorage.getItem('token') || '')) error.value = message(cause) }
  finally { saving.value = false }
}
watch(status, () => { page.value = 1; selectedId.value = 0; void load() })
watch(() => props.initialReportId, id => { if (id) { selectedId.value = id; void select(id) } })
void load()
onBeforeUnmount(() => { listSequence++; detailSequence++; clearImages() })
</script>
