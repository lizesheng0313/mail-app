<template>
  <section class="account-action-card mt-3 overflow-hidden rounded-2xl border bg-white text-sm shadow-sm"
    :class="status === 'pending' ? 'border-primary-200' : 'border-gray-200'" :aria-label="card.title" :aria-busy="busy">
    <header class="flex items-start gap-3 px-4 py-4" :class="status === 'pending' ? 'bg-primary-50/60' : 'bg-gray-50/60'">
      <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white ring-1 ring-black/5" :class="statusTone">
        <component :is="statusIcon" class="h-5 w-5" :class="{ 'animate-spin': busy || status === 'running' }" />
      </span>
      <div class="min-w-0 flex-1 self-center">
        <h3 class="break-words font-semibold leading-5 text-gray-900">{{ card.title }}</h3>
      </div>
      <span v-if="card.status" class="mt-0.5 shrink-0 rounded-full px-2 py-1 text-[11px] font-medium" :class="statusBadge" role="status">{{ t(`accountAction.${displayStatus}`) }}</span>
    </header>
    <div class="space-y-3 px-4 pb-4 pt-1 text-gray-700">
      <dl v-if="card.result?.mailbox_counts" class="grid grid-cols-3 gap-2 rounded-xl bg-gray-50 p-3">
        <div v-for="(count, kind) in card.result.mailbox_counts" :key="kind" class="min-w-0 text-center">
          <dt class="text-xs text-gray-500">{{ t(`accountAction.${kind}`) }}</dt><dd class="mt-1 text-lg font-semibold tabular-nums text-gray-900">{{ count }}</dd>
        </div>
      </dl>
      <div v-if="card.result?.addresses?.length" class="max-h-32 space-y-1 overflow-y-auto rounded-lg bg-gray-50 px-3 py-2">
        <p v-for="address in card.result.addresses" :key="address" class="break-all text-xs text-gray-600">{{ address }}</p>
      </div>
      <dl v-if="card.result?.progress" class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
        <template v-for="(count, state) in card.result.progress" :key="state">
          <div v-if="String(state) !== 'pending'" class="inline-flex gap-1"><dt>{{ t(`accountAction.${state}`) }}</dt><dd class="tabular-nums">{{ count }}</dd></div>
        </template>
      </dl>
      <dl v-if="!card.result?.mailbox_counts && !payment" class="divide-y divide-gray-100">
        <div v-for="(field, index) in fields" :key="index" class="grid grid-cols-[minmax(0,5rem)_minmax(0,1fr)] gap-3 py-2.5 first:pt-1 last:pb-0">
          <dt class="break-words text-xs leading-5 text-gray-500">{{ field.label }}</dt>
          <dd class="max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-[13px] leading-5 text-gray-800">{{ field.value }}</dd>
        </div>
      </dl>
      <p v-if="card.result?.message" class="break-words text-xs leading-5 text-gray-600">{{ card.result.message }}</p>
      <div v-if="payment" class="rounded-xl bg-gray-50 p-4 text-center">
        <p class="text-xs text-gray-500">{{ t('accountAction.amount') }}</p>
        <p class="mt-1 text-2xl font-semibold tabular-nums text-gray-900">¥{{ payment.amount }}</p>
        <img v-if="payment.qr_image_url" :src="payment.qr_image_url" :alt="t('accountAction.payment')" class="mx-auto my-3 h-44 w-44 max-w-full rounded-lg bg-white" />
        <p class="mt-2 text-xs" :class="payment.status === 'paid' ? 'text-emerald-700' : 'text-gray-600'">{{ t(payment.status === 'paid' ? 'accountAction.paid' : 'accountAction.unpaid') }}</p>
        <p class="mt-2 break-all text-[10px] text-gray-400">{{ payment.order_no }}</p>
      </div>
      <p v-if="error" role="alert" class="rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-700">{{ error }}</p>
    </div>
    <footer v-if="hasActions" class="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 bg-gray-50/50 px-4 py-3">
      <template v-if="status === 'pending'">
        <button type="button" :disabled="busy" class="mr-auto h-9 rounded-lg border border-gray-200 bg-white px-4 text-xs font-medium text-gray-600 transition hover:border-gray-300 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 disabled:opacity-50" @click="resolve('cancel')">{{ t('accountAction.cancel') }}</button>
        <button type="button" :disabled="busy" class="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-primary-600 px-4 text-xs font-medium text-white transition hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 disabled:opacity-50" @click="resolve('confirm')">
          <ArrowPathIcon v-if="busy" class="h-3.5 w-3.5 animate-spin" />
          <CheckIcon v-else class="h-3.5 w-3.5" />{{ t('accountAction.confirm') }}
        </button>
      </template>
      <button v-if="card.type === 'account_page' && /^\/user\//.test(card.path)" type="button" class="inline-flex h-9 items-center gap-2 rounded-lg bg-primary-600 px-4 text-xs font-medium text-white hover:bg-primary-700" @click="router.push(card.path)">{{ t('accountAction.open') }}<ArrowUpRightIcon class="h-3.5 w-3.5" /></button>
      <button v-if="card.result?.payment" type="button" :disabled="busy" class="h-9 rounded-lg bg-white px-3 text-xs text-primary-700 ring-1 ring-gray-200 hover:bg-primary-50 disabled:opacity-50" @click="loadPayment">{{ t(payment ? 'accountAction.refresh' : 'accountAction.payment') }}</button>
      <button v-if="card.result?.download" type="button" :disabled="busy" class="max-w-full rounded-lg bg-white px-3 py-2 text-xs text-primary-700 ring-1 ring-gray-200 hover:bg-primary-50 disabled:opacity-50" @click="downloadFile">{{ t('accountAction.download') }} · {{ card.result.filename }}</button>
      <button v-if="status === 'running' || status === 'uncertain'" type="button" :disabled="busy" class="h-9 rounded-lg px-3 text-xs text-primary-700 hover:bg-primary-50 disabled:opacity-50" @click="refresh">{{ t('accountAction.refresh') }}</button>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import api, { extractApiErrorMessage } from '@/services/api'
import { accountMessages } from './accountMessages'
import { ArrowPathIcon, ArrowUpRightIcon, CheckIcon, CheckCircleIcon, ClockIcon, ExclamationCircleIcon, ShieldCheckIcon, XCircleIcon } from '@heroicons/vue/24/outline'

const props = defineProps<{ card: any }>()
const emit = defineEmits<{ changed: [card: any] }>()
const { t } = useI18n({ useScope: 'local', messages: accountMessages, missingWarn: false, fallbackWarn: false })
const router = useRouter()
const busy = ref(false)
const error = ref('')
const payment = ref<any>(null)
const clock = ref(Date.now())
let disposed = false
let poll: ReturnType<typeof setTimeout> | undefined
let expiry: ReturnType<typeof setTimeout> | undefined
const status = computed(() => props.card.status === 'pending' && props.card.expires_at_ms <= clock.value ? 'expired' : props.card.status)
const displayStatus = computed(() => {
  if (busy.value && status.value === 'pending') return 'running'
  if (props.card.result?.payment) return payment.value?.status === 'paid' ? 'paid' : 'unpaid'
  return status.value
})
const fields = computed(() => props.card.fields || [])
const statusIcon = computed(() => props.card.type === 'account_page' ? ArrowUpRightIcon
  : busy.value || status.value === 'running' ? ArrowPathIcon
  : displayStatus.value === 'unpaid' ? ClockIcon
  : displayStatus.value === 'paid' || status.value === 'succeeded' ? CheckCircleIcon
  : ['failed', 'uncertain'].includes(status.value) ? ExclamationCircleIcon
  : status.value === 'pending' ? ShieldCheckIcon : status.value === 'expired' ? ClockIcon : XCircleIcon)
const statusTone = computed(() => ['failed', 'uncertain'].includes(status.value) ? 'text-red-600'
  : displayStatus.value === 'unpaid' ? 'text-amber-600'
  : status.value === 'succeeded' ? 'text-emerald-600' : 'text-primary-600')
const statusBadge = computed(() => ['failed', 'uncertain'].includes(status.value) ? 'bg-red-50 text-red-700'
  : status.value === 'pending' || displayStatus.value === 'unpaid' ? 'bg-amber-100/70 text-amber-800'
  : status.value === 'succeeded' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500')
const hasActions = computed(() => ['pending', 'running', 'uncertain'].includes(status.value) ||
  props.card.result?.payment || props.card.result?.download ||
  (props.card.type === 'account_page' && /^\/user\//.test(props.card.path)))

const options = { silentErrorMessage: true, suppressErrorMessage: true, timeout: 75000 }

async function run(action: () => Promise<any>) {
  if (busy.value || disposed) return
  busy.value = true
  error.value = ''
  try {
    const response = await action()
    if (disposed) return
    if (response.code !== 0) throw new Error(response.message)
    return response.data
  } catch (cause: any) {
    if (!disposed) error.value = extractApiErrorMessage(cause?.response?.data, cause?.message || t('common.operationFailed'))
  } finally { if (!disposed) busy.value = false }
}

async function resolve(decision: 'confirm' | 'cancel') {
  if (status.value !== 'pending') return
  const card = await run(() => api.post(`/assistant/actions/${props.card.id}`, { decision }, options))
  if (card) emit('changed', card)
}

async function refresh() {
  const card = await run(() => api.get(`/assistant/actions/${props.card.id}`, options))
  if (card) emit('changed', card)
}

async function loadPayment() {
  const result = await run(() => api.get(`/assistant/actions/${props.card.id}/payment`, options))
  if (result) payment.value = result
}

async function downloadFile() {
  await run(async () => {
    const blob: any = await api.get(`/assistant/actions/${props.card.id}/download`, { ...options, responseType: 'blob' })
    if (disposed) return { code: 0 }
    if ((await import('@/services/clientPlatform')).isTauri()) {
      const { save } = await import('@tauri-apps/plugin-dialog')
      const { writeFile } = await import('@tauri-apps/plugin-fs')
      const path = await save({ defaultPath: props.card.result.filename })
      if (path && !disposed) await writeFile(path, new Uint8Array(await blob.arrayBuffer()))
    } else {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = props.card.result.filename || 'download'
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    }
    return { code: 0 }
  })
}

function schedule() {
  clearTimeout(poll)
  if (disposed || props.card.status !== 'running') return
  poll = setTimeout(async () => {
    if (document.visibilityState !== 'hidden') await refresh()
    schedule()
  }, 3000)
}

watch(() => props.card.status, schedule)
watch(() => [props.card.id, props.card.expires_at_ms], () => {
  clearTimeout(expiry)
  clock.value = Date.now()
  if (props.card.expires_at_ms) expiry = setTimeout(() => { clock.value = Date.now() }, Math.max(0, props.card.expires_at_ms - Date.now()))
}, { immediate: true })
onMounted(() => {
  if (props.card.result?.payment) void loadPayment()
  schedule()
})
onBeforeUnmount(() => { disposed = true; clearTimeout(poll); clearTimeout(expiry); payment.value = null })
</script>
