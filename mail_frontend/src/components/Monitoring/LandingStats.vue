<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { monitoringAPI } from '@/api/monitoring'
import CustomSelect from '@/components/CustomSelect/index.vue'
import { channelNames, shareUrl, topics, type Channel, type Topic } from '@/views/portal/landing/content'

type Row = {
  entry_page: string
  source: Channel
  visitors: number
  workspace: number
  download: number
  registered: number
}
const periods = [7, 14, 30].map(n => ({ value: String(n), label: '近 ' + n + ' 天' }))
const pages = (['mail-client', 'temp-mail', 'domain-mail', 'external-mail', '189', '163', 'outlook', 'email-automation'] as const)
  .map(value => ({ value, label: topics[value].label }))
const channels = (['wechat', 'bilibili', 'douyin', 'xiaohongshu', 'zhihu', 'linuxdo', 'v2ex', 'partner', 'share'] as const)
  .map(value => ({ value, label: channelNames[value] }))
const topic = ref<Topic>('mail-client')
const channel = ref<Channel>('wechat')
const url = computed(() => shareUrl(topic.value, channel.value))
const copyState = ref('复制推广链接')
const field = ref<HTMLInputElement>()
const qr = ref('')
const generating = ref(false)
const qrFailed = ref(false)
const days = ref('7')
const open = ref(false)
const loading = ref(false)
const error = ref(false)
const rows = ref<Row[]>([])

function pageName(path: string) {
  return pages.find(option => '/' + option.value === path)?.label || path
}

async function load() {
  if (loading.value) return
  loading.value = true
  error.value = false
  try {
    const response = await monitoringAPI.getLandingStats(Number(days.value))
    if (response.code !== 0 || !Array.isArray(response.data?.rows)) throw new Error()
    rows.value = response.data.rows
  } catch {
    error.value = true
  } finally {
    loading.value = false
  }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(url.value)
    copyState.value = '链接已复制'
  } catch {
    field.value?.focus()
    field.value?.select()
    copyState.value = '请手动复制'
  }
}

async function generateQr() {
  const current = url.value
  generating.value = true
  qrFailed.value = false
  try {
    const { default: QRCode } = await import('qrcode')
    const image = await QRCode.toDataURL(current, { width: 512, margin: 4 })
    if (url.value === current) qr.value = image
  } catch {
    if (url.value === current) qrFailed.value = true
  } finally {
    generating.value = false
  }
}

watch(url, () => {
  copyState.value = '复制推广链接'
  qr.value = ''
  qrFailed.value = false
})
watch([open, days], () => { if (open.value) void load() })
</script>

<template>
  <section class="monitoring-panel">
    <div class="flex items-center justify-between gap-3">
      <h3 class="monitoring-panel-title">推广入口</h3>
      <button type="button" class="px-2 py-1 text-sm text-primary-700" :aria-expanded="open"
        aria-controls="landing-stats" @click="open = !open">{{ open ? '收起' : '展开' }}</button>
    </div>
    <div v-if="open" id="landing-stats" class="mt-4 space-y-4 text-sm">
      <div class="flex flex-wrap items-center gap-2">
        <CustomSelect v-model="topic" size="sm" class="w-36 grow sm:grow-0" aria-label="推广页面" :options="pages" />
        <CustomSelect v-model="channel" size="sm" class="w-32 grow sm:grow-0" aria-label="推广渠道" :options="channels" />
        <input ref="field" :value="url" readonly aria-label="推广链接" class="min-w-0 flex-auto rounded-md border border-gray-200 px-3 py-2"
          @focus="field?.select()" />
        <button class="btn-primary text-sm" type="button" aria-live="polite" @click="copy">{{ copyState }}</button>
        <button v-if="!qr" class="px-2 py-2 text-primary-700" type="button" :disabled="generating" @click="generateQr">
          {{ generating ? '生成中…' : '生成二维码' }}
        </button>
        <a v-else class="px-2 py-2 text-primary-700" :href="qr" :download="topic + '-' + channel + '.png'">下载二维码</a>
      </div>
      <p v-if="qrFailed" class="text-red-600" role="alert">二维码生成失败</p>
      <img v-if="qr" :src="qr" width="192" height="192" :alt="topics[topic].label + ' · ' + channelNames[channel] + '二维码'" />
      <div class="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4">
        <h4 class="mr-auto font-medium text-gray-700">首次访问 · 同一标签页 30 分钟内</h4>
        <CustomSelect v-model="days" size="sm" class="monitoring-period" aria-label="推广统计周期"
          :options="periods" :disabled="loading" />
        <button type="button" class="text-primary-700" :disabled="loading" @click="load">{{ error ? '重试' : '刷新' }}</button>
      </div>
      <p v-if="loading" role="status">加载中…</p>
      <p v-else-if="error" role="alert" class="text-red-600">推广统计加载失败</p>
      <p v-else-if="!rows.length" class="text-gray-500">暂无推广访问</p>
      <div v-else class="overflow-x-auto">
        <table class="w-full whitespace-nowrap text-right">
          <thead>
            <tr class="bg-gray-50 text-gray-600">
              <th class="text-left">入口页</th><th class="text-left">渠道</th>
              <th>去重访客</th><th>进入工作台</th><th>到达下载页</th><th>新注册</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.entry_page + row.source" class="border-b border-gray-100">
              <td class="text-left">{{ pageName(row.entry_page) }}</td>
              <td class="text-left">{{ channelNames[row.source] || row.source }}</td>
              <td>{{ row.visitors }}</td><td>{{ row.workspace }}</td>
              <td>{{ row.download }}</td><td>{{ row.registered }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<style scoped>
th, td { padding: 10px 12px; }
</style>
