<template>
  <section v-show="visible" class="min-w-0 space-y-4" :aria-label="t('title')">
    <div class="flex items-center gap-3">
      <ArrowPathIcon v-if="active" class="h-4 w-4 animate-spin text-primary-600" />
      <CheckCircleIcon v-else-if="status === 'succeeded'" class="h-5 w-5 text-emerald-600" />
      <ExclamationCircleIcon v-else class="h-5 w-5 text-slate-400" />
      <span class="min-w-0 flex-1 text-sm font-medium text-slate-800" role="status">{{ t(status) }}</span>
      <button v-if="active" type="button" :disabled="interacting" class="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" :aria-label="t('cancel')" @click="cancel"><StopIcon class="h-4 w-4" /></button>
    </div>
    <dl class="space-y-2 text-xs">
      <div v-if="primaryAddress" class="grid grid-cols-[5rem_minmax(0,1fr)] gap-3"><dt class="text-slate-500">{{ t('primary') }}</dt><dd class="break-all text-slate-800">{{ primaryAddress }}</dd></div>
      <div v-if="address" class="grid grid-cols-[5rem_minmax(0,1fr)] gap-3"><dt class="text-slate-500">{{ t('auxiliary') }}</dt><dd class="break-all text-slate-800">{{ address }}</dd></div>
    </dl>
    <p v-if="error" role="alert" class="text-sm text-red-600">{{ error }}</p>
    <button v-if="status === 'verification'" type="button" :disabled="interacting" class="w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm text-white hover:bg-primary-700 disabled:opacity-50" @click="focusBrowser">{{ t('verificationPage') }}</button>
    <button v-else-if="error && active" type="button" class="text-sm text-primary-700" @click="poll">{{ globalT('common.retry') }}</button>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowPathIcon, CheckCircleIcon, ExclamationCircleIcon, StopIcon } from '@heroicons/vue/24/outline'
import api from '@/services/api'
import { quiet } from './candidates'
import { notifyAuxiliaryBindingCompleted } from '@/services/mailboxChanges'
import { auxiliaryMessages } from './messages'
const props = withDefaults(defineProps<{ taskId: string; compact?: boolean }>(), { compact: false })
const emit = defineEmits<{ status: [status: string]; settled: [status: string]; visibility: [value: boolean] }>()
const { t: globalT } = useI18n({ useScope: 'global' })
const { t } = useI18n({ useScope: 'local', fallbackLocale: 'en', messages: auxiliaryMessages })
const status = ref('starting'), primaryAddress = ref(''), address = ref(''), error = ref(''), interacting = ref(false)
const active = computed(() => ['starting', 'sign_in', 'verification', 'binding', 'waiting_code', 'checking'].includes(status.value))
const visible = computed(() => !props.compact || status.value === 'verification' || !!error.value || !active.value)
watch(visible, value => emit('visibility', value), { immediate: true })
let alive = true, polling = false, settled = false, timer: ReturnType<typeof setTimeout> | undefined
const controller = new AbortController()
const base = '/unified-emails/microsoft-auxiliary/' + props.taskId
function update(value: string) {
  status.value = value; emit('status', value)
  window.dispatchEvent(new CustomEvent('auxiliary-binding-status', { detail: { taskId: props.taskId, status: value } }))
  if (!active.value && !settled) {
    clearTimeout(timer)
    settled = true
    emit('settled', value)
    if (value === 'succeeded') notifyAuxiliaryBindingCompleted()
  }
}
async function poll() {
  if (!alive || polling || settled) return
  polling = true; clearTimeout(timer)
  try {
    const response: any = await api.get(base, { ...quiet, signal: controller.signal })
    if (!alive) return
    if (response.code !== 0) throw new Error(response.message)
    error.value = ['browser_start_failed', 'microsoft_page_failed', 'binding_step_failed', 'address_unconfirmed'].includes(response.data.error_code) ? t(response.data.error_code) : ''
    address.value = response.data.auxiliary_address || ''; primaryAddress.value = response.data.microsoft_email || ''
    update(response.data.status)
  } catch (cause) { if (alive) error.value = cause instanceof Error ? cause.message : t('failed') }
  finally { polling = false; if (alive && active.value) timer = setTimeout(() => void poll(), 3000) }
}
async function focusBrowser() {
  if (!alive || !active.value || interacting.value) return
  interacting.value = true
  try { const response: any = await api.post(base + '/input', { action: 'focus' }, quiet); if (response.code !== 0) throw new Error(response.message) }
  catch (cause) { if (alive) error.value = cause instanceof Error ? cause.message : t('failed') }
  finally { interacting.value = false }
}
async function cancel() {
  if (!active.value || interacting.value) return
  interacting.value = true
  try { const response: any = await api.delete(base, quiet); if (!alive) return; if (response.code !== 0) throw new Error(response.message); update(response.data.status) }
  catch (cause) { if (alive) error.value = cause instanceof Error ? cause.message : t('failed') }
  finally { if (alive) interacting.value = false }
}
onMounted(() => void poll())
onBeforeUnmount(() => { alive = false; clearTimeout(timer); controller.abort() })
</script>
