<template>
  <div v-show="prompt.kind !== 'auxiliary_binding' || bindingVisible" class="workflow-interaction-layer" @keydown.esc.stop>
    <section :role="prompt.kind === 'auxiliary_binding' ? 'region' : 'dialog'" :aria-label="prompt.title" :aria-modal="prompt.kind === 'auxiliary_binding' ? undefined : true"
      class="workflow-interaction-panel">
      <header class="flex shrink-0 items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-50 text-primary-700">
          <ShieldCheckIcon v-if="prompt.kind === 'review' || prompt.kind === 'auxiliary_binding'" class="h-[18px] w-[18px]" />
          <PlusIcon v-else-if="prompt.kind === 'create' || prompt.kind === 'temporary_purchase'" class="h-[18px] w-[18px]" />
          <EnvelopeIcon v-else class="h-[18px] w-[18px]" />
        </span>
        <h2 class="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{{ prompt.kind === 'temporary_purchase' ? t('developerWebhook.type_system') : prompt.title }}</h2>
        <span v-if="prompt.kind === 'auxiliary_binding'" class="rounded-md bg-slate-50 px-2 py-1 text-[11px] tabular-nums text-slate-500">{{ prompt.index }} / {{ prompt.total }}</span>
        <button v-if="prompt.kind !== 'temporary_purchase'" type="button" class="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
          :aria-label="t('workflowCanvas.stop')" :title="t('workflowCanvas.stop')" @click="emit('stop')"><StopIcon class="h-4 w-4" /></button>
      </header>
      <div class="min-h-0 flex-1 overflow-y-auto p-5" :class="{ 'flex flex-col': bindingGroups }">
        <div v-if="prompt.kind === 'mailboxes' && prompt.allow_generate" class="shrink-0 space-y-3" :class="{ 'mb-3': !choosingGeneration || source === 'hosted' }">
          <CustomSelect v-model="source" :options="mailboxSources" size="sm" :disabled="busy || prompt.source !== 'all'"
            :aria-label="t('workflowCanvas.mailboxPicker.type')" />
          <div v-if="source !== 'external'" class="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
            <button v-for="generate in [false, true]" :key="String(generate)" type="button" :disabled="busy"
              :aria-pressed="choosingGeneration === generate" @click="chooseMode(generate)"
              class="min-h-8 rounded-md text-sm transition-colors disabled:opacity-40"
              :class="choosingGeneration === generate ? 'bg-white font-medium text-primary-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'">
              {{ tr(generate ? 'generate' : 'existingSource') }}
            </button>
          </div>
        </div>
        <AuxiliaryBindingSession v-if="prompt.kind === 'auxiliary_binding'" :key="prompt.task_id" :task-id="prompt.task_id"
          compact
          @visibility="bindingVisible = $event" @settled="bindingSettled = true" />
        <MailboxPicker v-else-if="prompt.kind === 'mailboxes' && !choosingGeneration" :key="prompt.allow_generate ? source : initialSource" v-model="selected" :single="prompt.mode === 'single'"
          :initial-source="prompt.allow_generate ? source : initialSource" :fixed-provider="prompt.source === 'microsoft' ? 'microsoft' : undefined"
          :lock-source="prompt.allow_generate || prompt.source !== 'all'" :binding-groups="bindingGroups" :disabled="busy" @source="selected = []" />
        <div v-else-if="prompt.kind === 'temporary_purchase'" class="space-y-4 text-sm tabular-nums text-slate-600">
          <div role="status">
            <p class="font-medium text-amber-700">{{ t('workflowCanvas.quotaExhausted', { count: prompt.limit }) }}</p>
            <p v-if="prompt.created" class="mt-1 text-xs">{{ tr('created', { count: prompt.created }) }}</p>
          </div>
          <div class="space-y-2 rounded-xl bg-slate-50 px-4 py-3">
            <div class="flex items-center justify-between gap-2">
              <span>{{ t('workflowCanvas.remainingToGenerate') }}</span><strong class="text-slate-900">{{ prompt.count }}</strong>
            </div>
            <div class="text-xs">{{ t('home.customGenerateUnitPriceValue', { price: prompt.unit_price }) }}</div>
            <div class="flex items-center justify-between gap-2 border-t border-slate-200 pt-2">
              <span>{{ t('workflowCanvas.purchaseTotal') }}</span>
              <strong class="text-base text-slate-900">{{ prompt.total }} {{ t('home.coinUnit') }}</strong>
            </div>
          </div>
          <div class="flex items-center justify-between gap-2 text-xs">
            <span>{{ t('home.coinBalanceLabel') }}</span><span>{{ prompt.balance }} {{ t('home.coinUnit') }}</span>
          </div>
          <div v-if="prompt.insufficient" class="flex items-center justify-between gap-3 text-xs">
            <span role="alert" class="text-red-600">{{ t('home.customGenerateInsufficientTitle') }}</span>
            <RouterLink to="/user/finance#recharge" class="font-medium text-primary-700 hover:underline">{{ t('home.goRecharge') }}</RouterLink>
          </div>
          <p v-else-if="prompt.error" role="alert" class="text-xs text-red-600">{{ prompt.error }}</p>
        </div>
        <div v-else-if="prompt.kind === 'create' || choosingGeneration" class="space-y-4">
          <div v-if="prompt.kind === 'create'">
            <div class="mb-1.5 text-xs text-slate-600">{{ t('workflowCanvas.mailboxPicker.type') }}</div>
            <CustomSelect v-model="source" :options="createOptions" :disabled="busy || prompt.kind === 'create' && prompt.source !== 'choose'"
              size="sm" :aria-label="t('workflowCanvas.mailboxPicker.type')" />
          </div>
          <div v-if="source === 'hosted'">
            <div class="mb-1.5 text-xs text-slate-600">{{ t('home.customGenerateDomainLabel') }}</div>
            <CustomSelect v-model="domainId" :options="domains" size="sm" :aria-label="t('home.customGenerateDomainLabel')"
              :disabled="busy || loading || !domains.length || prompt.kind === 'create' && !!prompt.domain_id"
              :placeholder="loading ? t('common.loading') : t('home.customGenerateDomainLabel')" />
            <div v-if="!loading && !domains.length" role="status" class="mt-2 text-xs text-slate-500">
              {{ tr('noDomain') }}
              <button type="button" class="ml-2 text-primary-700" @click="loadDomains">{{ t('common.retry') }}</button>
            </div>
          </div>
          <div v-if="source === 'system' && freeQuota" class="flex items-center justify-between gap-2 text-xs text-slate-600">
            <span>{{ t('workflowCanvas.freeToday') }}</span>
            <span class="tabular-nums"><strong class="text-slate-900">{{ freeQuota.remaining }}</strong> / {{ freeQuota.limit }}</span>
          </div>
          <div v-if="prompt.kind === 'create'" class="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-4 text-sm text-slate-600">
            <span>{{ t('home.customGenerateQuantityLabel') }}</span><strong class="text-xl font-semibold tabular-nums text-slate-900">{{ prompt.count }}</strong>
          </div>
          <div v-if="prompt.kind === 'create' && prompt.created" class="text-sm text-emerald-700">{{ tr('created', { count: prompt.created }) }}</div>
          <div v-if="prompt.kind === 'create' && prompt.error" class="text-sm text-amber-700" role="alert">{{ prompt.error }}</div>
        </div>
        <template v-else-if="prompt.kind === 'review'">
          <div v-if="loading" class="py-8 text-center text-sm text-slate-500" role="status">{{ t('common.loading') }}</div>
          <button v-else-if="!result" class="text-primary-700" type="button" @click="loadReview">{{ t('common.retry') }}</button>
          <template v-else-if="result">
            <div class="mb-4 flex flex-wrap gap-2 text-xs tabular-nums" role="status">
              <span v-for="(count, key) in summary" :key="key" class="rounded-md bg-slate-50 px-2 py-1.5" :class="tones[key]">
                {{ tr(key) }} <strong>{{ count }}</strong>
              </span>
            </div>
            <p v-if="result.excluded" class="mb-3 text-xs text-amber-700">{{ tr('excluded', { count: result.excluded }) }}</p>
            <p v-if="openError" role="alert" class="mb-3 text-xs text-red-600">{{ t('common.operationFailed') }}</p>
            <div v-if="pages > 1" class="mb-3 flex items-center justify-end gap-3 text-xs">
              <button type="button" class="text-primary-700 disabled:text-gray-400" :disabled="page <= 1" @click="page--">{{ t('pagination.prevPage') }}</button>
              <span>{{ page }} / {{ pages }}</span>
              <button type="button" class="text-primary-700 disabled:text-gray-400" :disabled="page >= pages" @click="page++">{{ t('pagination.nextPage') }}</button>
            </div>
            <div class="space-y-2.5">
              <article v-for="row in visibleRows" :key="row.id" class="space-y-3 rounded-xl border border-slate-100 bg-slate-50/40 px-4 py-4">
                <div class="flex items-start justify-between gap-3">
                  <span class="min-w-0 break-all text-sm font-medium text-slate-900">{{ row.email }}</span>
                  <span class="shrink-0 rounded-md bg-white px-2 py-1 text-[11px] ring-1 ring-slate-100" :class="tones[status(row)]">{{ tr(status(row)) }}</span>
                </div>
                <div v-if="row.auxiliary" class="flex items-start gap-2 text-[13px] text-slate-600">
                  <ArrowTurnDownRightIcon class="h-4 w-4 shrink-0 text-primary-600" />
                  <span class="break-all">{{ row.auxiliary.email }}</span>
                </div>
                <div v-if="row.auxiliary && !prompt.binding" class="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <a :href="securityUrl" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-xs text-primary-700 hover:underline"
                    @click="openSecurity($event, securityUrl)">
                    {{ tr('security') }} <ArrowTopRightOnSquareIcon class="h-3.5 w-3.5" />
                  </a>
                  <CustomSelect class="w-36" size="compact" :model-value="status(row)" :options="outcomes"
                    :aria-label="tr('mark') + ' ' + row.email" @change="marks[row.id] = String($event)" />
                </div>
              </article>
            </div>
          </template>
        </template>
        <div v-if="error" role="alert" class="mt-3 text-sm text-red-600">{{ error }}</div>
      </div>
      <footer v-if="prompt.kind !== 'auxiliary_binding' || (bindingSettled && error)" class="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/40 px-5 py-4">
        <GroupOptions v-if="prompt.kind === 'mailboxes' && bindingGroups && (choosingGeneration || selected.length)"
          :type="source" :auxiliary="prompt.allow_generate" :shared="bindingGroups"
          v-model:grouping="grouping" binding class="min-w-0 flex-[1_1_224px]" :disabled="busy" />
        <button v-if="prompt.kind === 'temporary_purchase'" type="button" class="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-700 hover:bg-slate-50"
          :disabled="busy" @click="emit('stop')">{{ t('workflowCanvas.stop') }}</button>
        <button type="button" class="h-10 rounded-xl bg-primary-600 px-5 text-sm font-medium text-white transition-colors hover:bg-primary-700 disabled:opacity-40"
          :disabled="busy || !ready" @click="submit(choosingGeneration)">
          <template v-if="prompt.kind === 'temporary_purchase'">{{ t(prompt.insufficient ? 'workflowCanvas.refreshBalance' : 'workflowCanvas.payAndContinue') }}</template>
          <template v-else>{{ t(prompt.kind === 'create' ? 'home.customGenerateConfirm' : prompt.kind === 'review' && prompt.binding ? 'automationWorkflows.auxiliary' : prompt.kind === 'auxiliary_binding' ? 'common.retry' : 'common.confirm') }}</template>
        </button>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { userAPI } from '@/api/user'
import { ArrowTopRightOnSquareIcon, ArrowTurnDownRightIcon, EnvelopeIcon, PlusIcon, ShieldCheckIcon, StopIcon } from '@heroicons/vue/24/outline'
import { hostedDomainAPI } from '@/api/hostedDomain'
import { isAndroidApp, isTauri } from '@/services/clientPlatform'
import { openExternalAuthUrl } from '@/utils/openExternalAuthUrl'
import CustomSelect from '@/components/CustomSelect/index.vue'
import { reviewAddresses, type AddressReview, type Preview } from '@/components/Mail/MicrosoftAuxiliary/candidates'
import { canGenerateHostedMailbox } from '@/components/Mail/SystemMailbox/domainFreshness'
import MailboxPicker from '@/components/Mail/MailboxPicker/index.vue'
import GroupOptions from '@/components/Mail/MailboxGroups/GroupOptions.vue'
import { useGroups, type Grouping } from '@/components/Mail/MailboxGroups/groups'
import AuxiliaryBindingSession from '@/components/Mail/MicrosoftAuxiliary/AuxiliaryBindingSession.vue'
import type { AddressSource, MailboxRef } from '@/components/Mail/MailboxPicker/api'
import { authoringApi } from './api'
import type { RunPrompt } from './interaction'

const props = defineProps<{ prompt: RunPrompt; execution: number }>()
const emit = defineEmits<{ stop: [] }>()
const { t } = useI18n()
const tr = (key: string, params = {}) => t('workflowCanvas.templates.' + key, params)
const busy = ref(false)
const selected = ref<MailboxRef[]>([])
const grouping = ref<Grouping>({})
const bindingSettled = ref(false), bindingVisible = ref(false), choosingGeneration = ref(false)
const initialSource = computed(() => {
  const item = props.prompt
  if (item.kind !== 'mailboxes') return
  if (item.source === 'microsoft') return 'external'
  return item.source === 'all' ? item.allow_generate ? 'hosted' : undefined : item.source
})
const source = ref<AddressSource>(props.prompt.kind === 'create' ? props.prompt.source === 'system' ? 'system' : 'hosted' : initialSource.value || 'hosted')
const freeQuota = ref<{ remaining: number; limit: number }>()
watch(() => source.value === 'system' && (props.prompt.kind === 'create' || choosingGeneration.value), async (active, _, onCleanup) => {
  freeQuota.value = undefined
  if (!active) return
  let current = true
  onCleanup(() => { current = false })
  try {
    const response: any = await userAPI.getProfile()
    if (!current || response.code !== 0) return
    const limit = Number(response.data?.daily_mailbox_limit)
    const remaining = Number(response.data?.remaining_mailboxes_today)
    if (Number.isInteger(limit) && Number.isInteger(remaining) && remaining >= 0 && remaining <= limit) {
      freeQuota.value = { limit, remaining }
    }
  } catch { /* The server checks the actual quota when creating each mailbox. */ }
}, { immediate: true })
// Filtering and moving selected mailboxes share one group list for this request.
const bindingGroups = props.prompt.kind === 'mailboxes' && props.prompt.binding_groups
  ? useGroups(() => source.value, () => [], ref(true)) : undefined
const domainId = ref(props.prompt.kind === 'create' ? props.prompt.domain_id || 0 : 0)
const domains = ref<{ value: number; label: string }[]>([])
const createOptions = computed(() => ['hosted', 'system'].map(value => ({ value, label: t('developerWebhook.type_' + value) })))
const mailboxSources = computed(() => ['hosted', 'system', 'external'].map(value => ({ value, label: t('developerWebhook.type_' + value) })))
const securityUrl = 'https://account.microsoft.com/security'
const result = ref<Preview>()
const page = ref(1)
const pageSize = 20
const pages = computed(() => Math.ceil((result.value?.items.length || 0) / pageSize))
const visibleRows = computed(() => result.value?.items.slice((page.value - 1) * pageSize, page.value * pageSize))
const openError = ref(false)
const loading = ref(false)
const error = ref('')
const marks = ref<Record<number, string>>({})
const tones: Record<string, string> = {
  pending: 'text-blue-700', done: 'text-emerald-700', failed: 'text-red-600', skipped: 'text-gray-500',
  existing: 'text-gray-500', duplicate: 'text-amber-700', missing: 'text-amber-700'
}
const outcomes = computed(() => ['pending', 'done', 'failed', 'skipped'].map(value => ({ value, label: tr(value) })))
const status = (row: AddressReview) => marks.value[row.id] || row.status
const summary = computed(() => {
  const counts: Record<string, number> = { pending: 0, done: 0, failed: 0, skipped: 0 }
  for (const row of result.value?.items || []) {
    const key = status(row)
    counts[['existing', 'duplicate', 'missing'].includes(key) ? 'skipped' : key]++
  }
  return props.prompt.kind === 'review' && props.prompt.binding ? { pending: counts.pending, skipped: counts.skipped } : counts
})
async function openSecurity(event: MouseEvent, url: string) {
  if (!isTauri() && !isAndroidApp()) return
  event.preventDefault()
  openError.value = false
  try { await openExternalAuthUrl(url) } catch { openError.value = true }
}

const ready = computed(() => {
  if (props.prompt.kind === 'temporary_purchase') return true
  if (props.prompt.kind === 'auxiliary_binding') return bindingSettled.value
  if (props.prompt.kind === 'mailboxes' && !choosingGeneration.value) return !!selected.value.length
  if (props.prompt.kind === 'review') return !!result.value
  return source.value === 'system' || (!loading.value && domains.value.some(item => item.value === domainId.value))
})
async function loadDomains() {
  if (loading.value || (props.prompt.kind !== 'create' && !choosingGeneration.value) || source.value !== 'hosted') return
  loading.value = true
  error.value = ''
  try {
    const response: any = await hostedDomainAPI.listAllDomains()
    if (response.code !== 0) throw new Error()
    domains.value = (response.data?.items || []).filter(canGenerateHostedMailbox)
      .map((item: { id: number; domain_name: string }) => ({ value: item.id, label: item.domain_name }))
    if (domains.value.length === 1 && !domainId.value) domainId.value = domains.value[0].value
  } catch { error.value = t('common.operationFailed') }
  finally { loading.value = false }
}
async function loadReview() {
  const item = props.prompt
  if (item.kind !== 'review') return
  loading.value = true
  error.value = ''
  try {
    result.value = await reviewAddresses(item.primary, item.auxiliary[0]?.type || 'hosted', item.auxiliary)
  } catch { error.value = tr('unavailable') }
  finally { loading.value = false }
}
function chooseMode(generate: boolean) {
  if (busy.value || choosingGeneration.value === generate) return
  choosingGeneration.value = generate
  selected.value = []
  error.value = ''
  void loadDomains()
}
watch(source, () => {
  selected.value = []
  delete grouping.value.auxiliary
  if (source.value === 'external') choosingGeneration.value = false
  void loadDomains()
})
onMounted(() => {
  void loadDomains()
  void loadReview()
})
async function submit(generate: boolean) {
  const item = props.prompt
  if (busy.value || !ready.value || (generate && (item.kind !== 'mailboxes' || !item.allow_generate || !!selected.value.length))) return
  busy.value = true
  error.value = ''
  const value = item.kind === 'mailboxes' ? { mailboxes: selected.value, generate,
    ...(item.binding_groups && Object.keys(grouping.value).length ? { grouping: grouping.value } : {}),
    ...(generate ? { generation: { source: source.value, ...(source.value === 'hosted' ? { domain_id: domainId.value } : {}) } } : {}) }
    : item.kind === 'temporary_purchase' ? (item.insufficient ? { action: 'refresh' } : { action: 'pay_temporary', count: item.count, total: item.total })
    : item.kind === 'create' ? { source: source.value, ...(source.value === 'hosted' ? { domain_id: domainId.value } : {}) }
    : item.kind === 'auxiliary_binding' ? { task_id: item.task_id } : { confirmed: true }
  try {
    const response: any = await authoringApi.answer(props.execution, item.request_id, value)
    if (response.code !== 0) throw new Error()
  } catch {
    busy.value = false
    error.value = t('common.operationFailed')
  }
}
</script>

<style scoped>
.workflow-interaction-layer { position: absolute; inset: 56px 16px 16px; z-index: 4100; display: flex; align-items: flex-start; justify-content: flex-end; pointer-events: none; }
.workflow-interaction-panel { display: flex; width: 440px; max-width: 100%; max-height: 100%; min-width: 0; flex-direction: column; overflow: hidden; border: 1px solid #e2e8e7; border-radius: 20px; background: white; box-shadow: 0 18px 56px #1638241f, 0 2px 8px #1638240a; pointer-events: auto; }
@media (max-width: 640px) { .workflow-interaction-layer { inset: 52px 10px 10px; } .workflow-interaction-panel { width: 100%; border-radius: 16px; } }
</style>
