<template>
  <section class="mt-2 overflow-hidden rounded-2xl border border-gray-200 bg-white text-xs text-gray-700" :aria-label="card.title">
    <div class="flex items-start justify-between gap-3 border-b border-gray-100 px-3 py-2.5">
      <strong class="min-w-0 break-words font-medium">{{ card.title }}</strong>
      <span v-if="card.status" class="shrink-0" :class="status === 'failed' || status === 'uncertain' ? 'text-red-600' : 'text-gray-500'">{{ t(`accountAction.${displayStatus}`) }}</span>
    </div>
    <div class="space-y-2 px-3 py-3">
      <dl v-if="card.result?.mailbox_counts" class="space-y-1.5">
        <div v-for="(count, kind) in card.result.mailbox_counts" :key="kind" class="flex justify-between gap-3">
          <dt>{{ t(`accountAction.${kind}`) }}</dt><dd class="font-medium tabular-nums">{{ count }}</dd>
        </div>
      </dl>
      <p v-for="address in card.result?.addresses || []" :key="address" class="truncate text-gray-500">{{ address }}</p>
      <dl v-if="card.result?.progress" class="flex flex-wrap gap-x-4 gap-y-1 text-gray-500">
        <div v-for="(count, state) in card.result.progress" :key="state" class="inline-flex gap-1">
          <template v-if="state !== 'pending'"><dt>{{ t(`accountAction.${state}`) }}</dt><dd>{{ count }}</dd></template>
        </div>
      </dl>
      <template v-if="!card.result?.mailbox_counts && !payment">
        <div v-for="(field, index) in fields" :key="index" class="min-w-0">
          <p class="text-gray-400">{{ field.label }}</p>
          <p class="mt-0.5 whitespace-pre-wrap break-words">{{ field.value }}</p>
        </div>
      </template>
      <p v-if="card.result?.message" class="break-words text-gray-500">{{ card.result.message }}</p>
      <div v-if="payment" class="rounded-xl bg-gray-50 p-3 text-center">
        <p class="font-medium">{{ t('accountAction.amount') }} · ¥{{ payment.amount }}</p>
        <img v-if="payment.qr_image_url" :src="payment.qr_image_url" :alt="t('accountAction.payment')" class="mx-auto my-2 h-44 w-44 max-w-full rounded-lg bg-white" />
        <p class="mt-1">{{ t(payment.status === 'paid' ? 'accountAction.paid' : 'accountAction.unpaid') }}</p>
        <p class="mt-2 break-all text-[10px] text-gray-400">{{ payment.order_no }}</p>
      </div>
      <p v-if="error" role="alert" class="text-red-600">{{ error }}</p>
      <div class="flex flex-wrap gap-2 pt-1">
        <template v-if="status === 'pending'">
          <button type="button" :disabled="busy" class="rounded-lg bg-primary-600 px-3 py-2 text-white hover:bg-primary-700 disabled:opacity-50" @click="resolve('confirm')">{{ t('accountAction.confirm') }}</button>
          <button type="button" :disabled="busy" class="rounded-lg px-3 py-2 text-gray-500 hover:bg-gray-100 disabled:opacity-50" @click="resolve('cancel')">{{ t('accountAction.cancel') }}</button>
        </template>
        <button v-if="card.type === 'account_page' && /^\/user\//.test(card.path)" type="button" class="rounded-lg bg-primary-50 px-3 py-2 text-primary-700 hover:bg-primary-100" @click="router.push(card.path)">{{ t('accountAction.open') }}</button>
        <button v-if="card.result?.payment" type="button" :disabled="busy" class="rounded-lg bg-primary-50 px-3 py-2 text-primary-700 hover:bg-primary-100 disabled:opacity-50" @click="loadPayment">{{ t(payment ? 'accountAction.refresh' : 'accountAction.payment') }}</button>
        <button v-if="card.result?.download" type="button" :disabled="busy" class="rounded-lg bg-primary-50 px-3 py-2 text-primary-700 hover:bg-primary-100 disabled:opacity-50" @click="downloadFile">{{ t('accountAction.download') }} · {{ card.result.filename }}</button>
        <button v-if="status === 'running' || status === 'uncertain'" type="button" :disabled="busy" class="rounded-lg px-3 py-2 text-primary-700 hover:bg-primary-50" @click="refresh">{{ t('accountAction.refresh') }}</button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import api, { extractApiErrorMessage } from '@/services/api'
import { accountMessages } from './accountMessages'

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
  if (props.card.result?.payment) return payment.value?.status === 'paid' ? 'paid' : 'unpaid'
  return status.value
})
const fields = computed(() => props.card.fields || [])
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
onMounted(() => {
  if (props.card.result?.payment) void loadPayment()
  if (props.card.expires_at_ms) expiry = setTimeout(() => { clock.value = Date.now() }, Math.max(0, props.card.expires_at_ms - Date.now()))
  schedule()
})
onBeforeUnmount(() => { disposed = true; clearTimeout(poll); clearTimeout(expiry); payment.value = null })
</script>
