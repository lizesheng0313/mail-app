<template>
  <div class="mb-3">
    <div class="flex items-center justify-between gap-3">
      <h3 class="text-sm font-semibold text-black">{{ t('autoDns.config') }}</h3>
      <button type="button" class="inline-flex items-center gap-1.5 rounded-lg border border-primary-200 px-3 py-1.5 text-sm text-primary-700 hover:bg-primary-50"
        :aria-expanded="open" data-auto-dns="toggle" @click="toggle">
        <BoltIcon class="h-4 w-4" />{{ t('autoDns.title') }}
        <ChevronDownIcon class="h-3.5 w-3.5" :class="{ 'rotate-180': open }" />
      </button>
    </div>
    <section v-if="open" class="mt-3 space-y-4 rounded-xl border border-gray-200 bg-gray-50 p-4" :aria-busy="busy">
      <div class="flex flex-wrap gap-2">
        <button v-for="(label, key) in services" :key="key" type="button" :aria-pressed="provider === key"
          :disabled="busy" :data-provider="key" class="rounded-lg border px-3 py-1.5 text-sm"
          :class="provider === key ? 'border-primary-500 bg-white text-primary-700' : 'border-gray-200 text-gray-600 hover:bg-white'"
          @click="switchProvider(key)">{{ label }}</button>
      </div>
      <label v-if="!result && saved?.includes(provider)" class="flex items-center gap-2 text-sm">
        <input type="checkbox" :checked="useSaved" :disabled="busy" class="accent-primary-600"
          @change="oneTime = !oneTime; secret = ''; keyId = ''" />
        {{ t('autoDns.useSaved') }}
      </label>
      <div v-if="!result && !useSaved" class="grid gap-3" :class="{ 'sm:grid-cols-2': provider === 'aliyun' }">
        <label v-if="provider === 'aliyun'" class="block text-xs text-gray-700">AccessKey ID
          <input v-model.trim="keyId" :disabled="busy" type="text" spellcheck="false" autocomplete="off" maxlength="128" class="dns-input" />
        </label>
        <label class="block text-xs text-gray-700">{{ provider === 'aliyun' ? 'AccessKey Secret' : 'API Token' }}
          <input v-model.trim="secret" :disabled="busy" type="password" autocomplete="new-password" maxlength="512" class="dns-input" />
        </label>
      </div>
      <template v-else-if="result">
        <div class="flex flex-wrap items-center justify-between gap-1 text-xs text-gray-600">
          <span>{{ result.domain }}</span><span>Zone · {{ result.zone }}</span>
        </div>
        <div class="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
          <label v-for="row in result.records" :key="row.type" class="flex items-start gap-3 p-3 text-xs">
            <input v-if="result.confirmation" v-model="selected" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-primary-600"
              :aria-label="row.type + ' ' + row.host" :value="row.type" :disabled="busy || row.status !== 'missing'" />
            <span class="min-w-0 flex-1 space-y-1 break-all">
              <span class="block font-medium text-gray-900">{{ row.type }} · {{ row.host }}</span>
              <span v-if="row.current.length && row.status === 'conflict'" class="block text-gray-500">{{ t('autoDns.current') }} {{ row.current.join(' · ') }}</span>
              <span class="block text-gray-700">{{ row.value }}<span v-if="row.priority != null"> · {{ t('autoDns.priority') }} {{ row.priority }}</span></span>
            </span>
            <span class="max-w-[34%] shrink-0 rounded px-2 py-1"
              :class="['exists','added'].includes(row.status) ? 'bg-green-50 text-green-700' : row.status === 'missing' ? 'bg-gray-100 text-gray-600' : 'bg-amber-50 text-amber-800'">
              {{ t('autoDns.' + row.status) }}
            </span>
          </label>
        </div>
      </template>
      <p v-if="error" role="alert" class="text-xs text-red-600">{{ error }}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" :disabled="busy" class="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-100"
          @click="result ? reset() : toggle()">{{ t(result ? 'autoDns.back' : 'common.cancel') }}</button>
        <button v-if="!result || result.confirmation && result.records.some(row => row.status === 'missing')" type="button"
          :disabled="busy || verifying || (!useSaved && (!secret || (provider === 'aliyun' && !keyId))) || (!!result && !selected.length)"
          data-auto-dns="submit" class="rounded-lg bg-primary-600 px-4 py-2 text-sm text-white hover:bg-primary-700 disabled:opacity-50"
          @click="submit">{{ t(busy ? 'autoDns.busy' : result ? 'autoDns.confirm' : 'autoDns.preview', { count: selected.length }) }}</button>
        <button v-else type="button" :disabled="verifying" class="rounded-lg bg-primary-600 px-3 py-2 text-sm text-white disabled:opacity-50"
          @click="emit('verify', domain.id)">{{ t(verifying ? 'autoDns.busy' : 'autoDns.verify') }}</button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { BoltIcon, ChevronDownIcon } from '@heroicons/vue/24/outline'
import { hostedDomainAPI } from '@/api/hostedDomain'
type Provider = 'aliyun' | 'cloudflare'
type RecordRow = { type: 'TXT' | 'MX'; host: string; value: string; priority?: number; current: string[]; status: string }
type Plan = { confirmation?: string; domain: string; zone: string; records: RecordRow[] }
const props = defineProps<{ domain: { id: number; domain_name: string }; verifying: boolean; saved?: string[] }>()
const emit = defineEmits<{ verify: [id: number] }>()
const { t } = useI18n()
const services = computed(() => ({ aliyun: t('autoDns.aliyun'), cloudflare: 'Cloudflare' }))
const open = ref(false), busy = ref(false)
const keyId = ref(''), secret = ref(''), error = ref('')
const provider = ref<Provider>('aliyun')
const oneTime = ref(false)
const useSaved = computed(() => !oneTime.value && !!props.saved?.includes(provider.value))
const result = ref<Plan | null>(null)
const selected = ref<string[]>([])
let pending: AbortController | undefined
function reset() {
  pending?.abort()
  pending = undefined
  busy.value = false
  secret.value = keyId.value = error.value = ''
  result.value = null
  selected.value = []
  oneTime.value = false
}
function toggle() {
  reset(); open.value = !open.value
  if (open.value && props.saved?.length === 1) provider.value = props.saved[0] as Provider
}
function switchProvider(next: Provider) {
  if (provider.value !== next) { reset(); provider.value = next }
}
watch(() => props.domain.id, () => { reset(); open.value = false })
watch(() => props.saved, () => reset())
onBeforeUnmount(reset)
async function submit() {
  if (busy.value || props.verifying) return
  const controller = pending = new AbortController()
  const { id, domain_name } = props.domain
  const plan = result.value
  if (plan && (!plan.confirmation || !selected.value.length)) return
  busy.value = true
  error.value = ''
  try {
    const response: any = await hostedDomainAPI.autoDns(id, {
      provider: provider.value,
      ...(useSaved.value ? { use_saved: true } :
        { secret: secret.value, ...(provider.value === 'aliyun' ? { access_key: keyId.value } : {}) }),
      ...(plan ? { confirmation: plan.confirmation, selected: [...selected.value] } : {})
    }, controller.signal)
    if (pending !== controller || props.domain.id !== id) return
    if (response.code !== 0 || response.data?.domain !== domain_name.toLowerCase()) {
      result.value = null
      error.value = response.message || t('autoDns.failed')
      return
    }
    const data: Plan = response.data
    result.value = data
    selected.value = data.records.filter(r => r.status === 'missing').map(r => r.type)
    if (plan && data.records.some(r => r.status === 'added')) emit('verify', id)
  } catch {
    if (controller === pending) { result.value = null; error.value = t('autoDns.failed') }
  } finally {
    if (controller === pending) {
      if (plan || !result.value || !selected.value.length) secret.value = keyId.value = ''
      pending = undefined
      busy.value = false
    }
  }
}
</script>

<style scoped>
.dns-input { display:block; width:100%; margin-top:6px; padding:8px 10px; background:white; border:1px solid #d1d5db; border-radius:8px; font-size:14px; }
</style>
