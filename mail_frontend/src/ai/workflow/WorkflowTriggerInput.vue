<template>
  <div class="fixed inset-0 z-[4100] flex items-center justify-center bg-black/30 p-3 sm:p-6" @keydown.esc.stop="!submitting && emit('close')">
    <section ref="dialogRoot" tabindex="-1" class="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl" role="dialog" aria-modal="true" :aria-label="t('workflowTriggerInput.title')">
      <header class="flex items-center justify-between border-b border-gray-100 px-5 py-4">
        <h2 class="font-semibold text-gray-900">{{ t('workflowTriggerInput.title') }}</h2>
        <button type="button" class="p-1 text-gray-500" :aria-label="t('common.close')" :disabled="submitting" @click="emit('close')"><XMarkIcon class="h-5 w-5" /></button>
      </header>
      <div class="min-h-0 overflow-y-auto p-5">
        <CustomSelect v-if="triggerKinds.length > 1" v-model="triggerKind" :disabled="submitting" size="sm" class="mb-4"
          :aria-label="t('workflowCanvas.triggers')" :options="triggerKinds.map(value => ({ value, label: t('workflowCanvas.trigger_' + value) }))" />
        <template v-if="triggerKind === 'email'">
        <div class="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          <button v-for="kind in ['create','existing','generate'] as const" :key="kind" type="button" class="rounded-lg px-2 py-2.5 text-sm font-medium transition-colors" :aria-pressed="source === kind" :class="source === kind ? 'bg-white text-primary-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'" :disabled="submitting" @click="chooseSource(kind)">{{ t(`workflowTriggerInput.${kind}`) }}</button>
        </div>
        <div v-if="source !== 'create'" class="mb-4 items-center gap-2" :class="source === 'existing' && !ready ? 'grid grid-cols-2 sm:flex' : 'flex'">
          <template v-if="source === 'existing' && !ready">
            <CustomSelect v-model="mailType" :options="mailTypes" size="sm" class="min-w-0 text-gray-900 sm:w-36"
              :aria-label="t('workflowTriggerInput.mailType')" @change="searchEmails" />
            <CustomSelect v-model="folder" :options="folders" size="sm" class="min-w-0 text-gray-900 sm:w-32"
              :aria-label="t('workflowTriggerInput.folder')" @change="searchEmails" />
            <form class="col-span-2 flex min-w-0 flex-1 gap-2" @submit.prevent="searchEmails">
              <input v-model="search" class="h-10 min-w-0 flex-1 rounded-lg border border-gray-200 px-3 text-sm" :aria-label="t('workflowCanvas.search')" />
              <button type="submit" class="h-10 rounded-lg border px-3 text-sm">{{ t('workflowCanvas.search') }}</button>
            </form>
          </template>
          <template v-if="source === 'generate'">
            <CustomSelect v-model="scenario" :options="scenarios" size="sm" class="min-w-0 flex-1 text-gray-900 sm:max-w-56"
              :aria-label="t('workflowTriggerInput.scenario')" :disabled="loading || submitting" />
            <button type="button" class="rounded-lg border px-3 h-10 text-sm" :disabled="loading || submitting" @click="generate">{{ t('workflowTriggerInput.regenerate') }}</button>
          </template>
          <button v-if="source === 'existing' && ready" type="button" class="rounded-lg border px-3 h-10 text-sm" :disabled="submitting" @click="ready = false; result = null; loadEmails()">{{ t('workflowTriggerInput.reselect') }}</button>
        </div>
        <p v-if="loading" role="status" class="py-5 text-center text-sm text-gray-500">{{ t('common.loading') }}</p>
        <template v-if="source === 'existing' && !ready && !loading">
          <div class="space-y-2">
            <button v-for="email in emails" :key="email.id" type="button" class="block w-full rounded-xl border border-gray-200 p-3 text-left hover:border-primary-300" @click="selectEmail(email)">
              <span class="block truncate text-sm font-medium text-gray-900">{{ email.subject || t('emailDetail.noSubject') }}</span>
              <span class="mt-1 block truncate text-xs text-gray-500">{{ email.from_addr }} → {{ email.to_addr }}</span>
            </button>
            <p v-if="!emails.length" class="py-6 text-center text-sm text-gray-400">{{ t('mail.noEmails') }}</p>
          </div>
          <div class="mt-3 flex items-center justify-end gap-3 text-sm">
            <button type="button" :disabled="page <= 1" :aria-label="t('workflowTriggerInput.previous')" @click="page--; loadEmails()">‹</button><span>{{ page }} / {{ pages }}</span>
            <button type="button" :disabled="page >= pages" :aria-label="t('workflowTriggerInput.next')" @click="page++; loadEmails()">›</button>
          </div>
        </template>
        <form v-if="ready" class="space-y-3" @submit.prevent="start"><fieldset :disabled="submitting" class="space-y-3">
          <div class="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]">
            <label class="min-w-0 text-xs text-gray-500">{{ t('workflowTriggerInput.mailType') }}
              <CustomSelect v-model="sample.mailbox_type" :options="mailTypes" size="sm" class="mt-1 text-gray-900"
                :aria-label="t('workflowTriggerInput.mailType')" :disabled="submitting" @change="sample.mailbox_id = null; sourceEmailId = undefined" />
            </label>

            <label v-for="field in ['from_addr','to_addr'] as const" :key="field" class="text-xs text-gray-500">{{ t(field === 'from_addr' ? 'common.sender' : 'common.recipient') }}<input v-model="sample[field]" maxlength="500" class="mt-1 w-full rounded-lg border border-gray-200 px-3 h-10 text-sm text-gray-900" /></label>
          </div>
          <label class="block text-xs text-gray-500">{{ t('workflowTriggerInput.subject') }}<input v-model="sample.subject" maxlength="1000" class="mt-1 w-full rounded-lg border border-gray-200 px-3 h-10 text-sm text-gray-900" data-testid="trigger-subject" /></label>
          <label class="block text-xs text-gray-500">{{ t('workflowTriggerInput.body') }}<textarea v-model="sample.content_text" rows="6" maxlength="50000" class="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900" data-testid="trigger-body" /></label>
          <div class="flex items-center justify-between text-xs text-gray-500"><span v-if="!sourceEmailId || sample.attachments.length">{{ t('workflowTriggerInput.attachments') }}</span><button v-if="!sourceEmailId" type="button" :disabled="sample.attachments.length >= 10" class="text-primary-600" @click="sample.attachments.push({ filename: 'sample.txt', content_type: 'text/plain', content_text: '' })">{{ t('workflowTriggerInput.addAttachment') }}</button></div>
          <div v-for="(attachment,index) in sample.attachments" :key="index" class="space-y-2 rounded-xl border border-gray-200 p-3">
            <div class="flex gap-2"><input v-model="attachment.filename" :readonly="!!sourceEmailId" maxlength="255" class="min-w-0 flex-1 rounded-lg border border-gray-200 px-2 py-1.5 text-sm" :aria-label="t('workflowTriggerInput.filename')" /><button v-if="!sourceEmailId" type="button" class="text-gray-400" :aria-label="t('workflowTriggerInput.remove')" @click="sample.attachments.splice(index,1)">×</button></div>
            <textarea v-if="!sourceEmailId" v-model="attachment.content_text" maxlength="20000" rows="2" class="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-sm" :aria-label="t('workflowTriggerInput.attachmentContent')" />
          </div>
          <div class="flex justify-end pt-2"><button type="submit" class="rounded-lg bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50" :disabled="submitting || loading">{{ t(submitting ? 'workflowTriggerInput.submitting' : 'workflowCanvas.run') }}</button></div>
        </fieldset></form>
        </template>
        <div v-else class="flex items-center justify-between gap-3">
          <span class="text-sm font-medium">{{ t('workflowCanvas.trigger_schedule') }}</span>
          <button type="button" :disabled="submitting" class="h-10 rounded-lg bg-primary-600 px-4 text-sm text-white disabled:opacity-50" @click="start">{{ t(submitting ? 'workflowTriggerInput.submitting' : 'workflowCanvas.run') }}</button>
        </div>
        <p v-if="error || (submissionError && !result)" role="alert" class="mt-3 text-sm text-red-600">{{ error || submissionError }}</p>
        <section v-if="result" class="mt-5 space-y-3 border-t border-gray-100 pt-4" aria-live="polite" data-testid="trigger-result">
          <h3 v-if="result.trigger" class="text-sm font-semibold" :class="result.trigger?.matched ? 'text-green-700' : 'text-amber-700'">{{ t(result.trigger.matched ? 'workflowTriggerInput.matched' : 'workflowTriggerInput.unmatched') }}</h3>
          <div v-for="trigger in result.trigger?.items || []" :key="trigger.id" class="rounded-lg bg-gray-50 p-3 text-xs">
            <div class="flex flex-wrap items-center gap-2"><strong>{{ trigger.name }}</strong><span>{{ t(trigger.matched ? 'workflowTriggerInput.matched' : 'workflowTriggerInput.unmatched') }}</span><span v-if="!trigger.enabled" class="text-amber-600">{{ t('workflowTriggerInput.disabled') }}</span></div>
            <p v-for="(check,index) in trigger.checks || []" :key="index" class="mt-1 break-words" :class="check.matched ? 'text-green-700' : 'text-gray-500'">{{ check.matched ? '✓' : '×' }} {{ fieldLabel(check.field) }} · {{ operatorLabel(check.operator) }} · {{ check.expected }}</p>
          </div>
          <p v-for="message in result.errors || []" :key="message" class="text-xs text-red-600">{{ message }}</p>
        </section>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import CustomSelect from '@/components/CustomSelect/index.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { XMarkIcon } from '@heroicons/vue/24/outline'
import { emailAPI } from '@/api/email'
import { authoringApi } from './api'
import { clone, type Draft } from './model'
import { triggersOf } from './triggers'

const props = defineProps<{ draft: Draft; busy?: boolean; outcome?: any; submissionError?: string }>()
const triggerKinds = computed(() => [...new Set(triggersOf(props.draft).map(item => item.trigger_type))].filter(kind => ['email', 'schedule'].includes(kind)))
const triggerKind = ref(triggerKinds.value.includes('email') ? 'email' : 'schedule')
const sourceEmailId = ref<number>()
const emit = defineEmits<{ close: []; start: [value: { trigger_type: string; sample?: Record<string, any>; source_email_id?: number }] }>()
const { t, te, locale } = useI18n()
const fieldLabel = (field: string) => {
  const name = field.replace(/^email\./, '')
  const key = ({ sender: 'common.sender', from_addr: 'common.sender', recipient: 'common.recipient', to_addr: 'common.recipient', subject: 'workflowTriggerInput.subject', body: 'workflowTriggerInput.body', content_text: 'workflowTriggerInput.body', mailbox_type: 'workflowTriggerInput.mailType', mailbox_id: 'workflowTriggerInput.mailbox', has_attachments: 'workflowTriggerInput.attachments', attachments: 'workflowTriggerInput.attachments', size: 'workflowTriggerInput.size' } as Record<string,string>)[name]
  return key ? t(key) : name
}
const operatorLabel = (operator: string) => te(`workflowTriggerInput.op_${operator}`) ? t(`workflowTriggerInput.op_${operator}`) : operator
const dialogRoot = ref<HTMLElement>()
const previousFocus = document.activeElement as HTMLElement | null
onMounted(() => dialogRoot.value?.focus())
const inputOptions = (values: string[]) => values.map(value => ({ value, label: t('workflowTriggerInput.' + value) }))
const mailTypes = computed(() => inputOptions(['system', 'hosted', 'external']))
const scenarios = computed(() => inputOptions(['match', 'miss', 'boundary']))
const folders = computed(() => [
  { value: 'inbox', label: t('mail.inbox') },
  { value: 'spam', label: t('mailSpam.title') }
])
const source = ref<'create' | 'existing' | 'generate'>('create'), mailType = ref('system'), scenario = ref('match'), folder = ref('inbox'), search = ref('')
const page = ref(1), pages = ref(1), emails = ref<any[]>([])
const ready = ref(true), loading = ref(false), error = ref(''), result = ref<any>(null)
const submitting = computed(() => !!props.busy)
watch(() => props.outcome, value => { result.value = value })
const empty = () => ({ mailbox_type: 'system', mailbox_id: null as number | null | string, from_addr: '', to_addr: '', subject: '', content_text: '', attachments: [] as { filename: string; content_type: string; content_text: string }[] })
const sample = ref(empty())
let generation = 0, disposed = false
const failure = (cause: any) => cause?.response?.data?.detail || cause?.message || t('workflowTriggerInput.failed')
function chooseSource(value: typeof source.value) {
  if (submitting.value || source.value === value) return
  generation++; loading.value = false; source.value = value; ready.value = value === 'create'; result.value = null; error.value = ''; sourceEmailId.value = undefined; sample.value = empty()
  if (value === 'existing') searchEmails()
  else if (value === 'generate') void generate()
}
function searchEmails() {
  page.value = 1
  void loadEmails()
}
async function loadEmails() {
  const current = ++generation; loading.value = true; error.value = ''
  try {
    const response: any = await (folder.value === 'spam' ? emailAPI.getSpam : emailAPI.getUserEmails)({ type: mailType.value, page: page.value, page_size: 20, search: search.value || undefined })
    if (current !== generation || disposed) return
    if (response.code !== 0) throw new Error(response.message)
    emails.value = response.data.emails || []; pages.value = Math.max(1,response.data.pagination?.total_pages || 1)
  } catch (cause) { if (current === generation) error.value = failure(cause) } finally { if (current === generation) loading.value = false }
}
async function selectEmail(email: any) {
  const current = ++generation; loading.value = true; error.value = ''
  try {
    const response: any = await emailAPI.getEmail(email.id,mailType.value)
    if (current !== generation || disposed) return
    if (response.code !== 0) throw new Error(response.message)
    const value = response.data
    sample.value = { ...empty(), mailbox_type: mailType.value, mailbox_id: value.mailbox_id || email.mailbox_id,
      from_addr: value.from_addr || value.sender || '', to_addr: value.to_addr || value.recipient || '', subject: value.subject || '',
      content_text: value.content_text || value.text_content || value.content || value.content_html || value.html_content || value.contentHtml || '',
      attachments: (value.attachments || []).slice(0,10).map((item: any) => ({ filename: item.filename || item.name || 'sample.txt', content_type: item.content_type || 'text/plain', content_text: '' })) }
    sourceEmailId.value = email.id
    ready.value = true
  } catch (cause) { if (current === generation) error.value = failure(cause) } finally { if (current === generation) loading.value = false }
}
async function generate() {
  const current = ++generation; loading.value = true; error.value = ''; result.value = null; sourceEmailId.value = undefined
  try {
    const response: any = await authoringApi.sampleEmail(clone(props.draft),scenario.value,locale.value)
    if (current !== generation || disposed) return
    if (response.code !== 0) throw new Error(response.message)
    sample.value = { ...empty(), ...response.data }; ready.value = true
  } catch (cause) { if (current === generation) error.value = failure(cause) } finally { if (current === generation) loading.value = false }
}
function start() {
  if (submitting.value || (triggerKind.value === 'email' && (loading.value || !ready.value))) return
  error.value = ''; result.value = null
  emit('start', triggerKind.value === 'email' ? {
    trigger_type: 'email', sample: { ...clone(sample.value), mailbox_id: Number(sample.value.mailbox_id) || null },
    ...(sourceEmailId.value ? { source_email_id: sourceEmailId.value } : {})
  } : { trigger_type: 'schedule' })
}
watch(triggerKind, () => {
  generation++; loading.value = false; result.value = null; error.value = ''
  if (triggerKind.value === 'email' && source.value === 'existing' && !ready.value) searchEmails()
})
watch([sample, () => props.draft], () => { if (!submitting.value) result.value = null }, { deep: true })
onBeforeUnmount(() => { disposed = true; generation++; if (previousFocus?.isConnected) previousFocus.focus() })
</script>
