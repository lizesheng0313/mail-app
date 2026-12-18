<template>
  <div class="node-configuration mt-4 border-t border-gray-100 pt-4">
    <div class="mb-3 text-xs font-semibold text-gray-700">{{ t('workflowCanvas.parameters') }}</div>
    <label v-if="isLoop(step)" class="mb-3 block text-xs text-gray-600">
      {{ t('workflowCanvas.frames.mode') }}
      <CustomSelect :model-value="loopMode" :options="loopOptions" :disabled="disabled" size="compact" class="mt-1.5"
        :aria-label="t('workflowCanvas.frames.mode')" @change="emit('loopMode', String($event))" />
    </label>
    <button v-if="step.parameters?.workflow?.steps && !isFrame(step)" type="button" class="mb-3 h-9 rounded-lg border border-slate-200 px-3 text-xs text-primary-700 hover:bg-primary-50"
      :disabled="disabled" @click="emit('subworkflow')">{{ t('workflowCanvas.subflow') }}</button>
    <div v-if="step.plugin_id?.startsWith('platform:') && tool?._meta?.path" class="mb-3 break-all rounded-md bg-slate-50 p-2 font-mono text-[11px] text-slate-600">
      {{ tool._meta.method }} {{ tool._meta.path }}
    </div>
    <div v-if="step.plugin_id === 'mail:select_mailboxes'" class="space-y-3">
      <CustomSelect :model-value="mode" :options="modes" size="sm" :aria-label="t('workflowCanvas.mailboxPicker.mode')"
        :disabled="disabled" @change="changeMode($event as Selection['mode'])" />
      <MailboxPicker :key="step.step_id" :model-value="mailboxes" :disabled="disabled" :single="mode === 'single'"
        @update:model-value="emit('mailboxes', { mode, mailboxes: $event })" />
    </div>
    <div v-else class="space-y-3">
      <div v-if="arrival" class="space-y-2 text-xs">
        <label class="block text-gray-600">{{ t('workflowCanvas.mailboxPicker.title') }}*</label>
        <CustomSelect v-if="mailboxSources.length > 1" size="compact" :options="mailboxSources"
          :model-value="arrivalRef" :disabled="disabled" :aria-label="t('workflowCanvas.mailboxPicker.title')"
          @change="changeSource(String($event))" />
        <MailboxPicker v-if="!arrivalRef" :key="step.step_id" :model-value="arrivalBoxes" single :disabled="disabled"
          @update:model-value="setArrivalBox" />
      </div>
      <div v-if="step.plugin_id === 'mail:wait_verification_code'" class="flex justify-between text-xs text-slate-600">
        <span>{{ t('workflowCanvas.extraction.type') }}</span><span>{{ t('workflowCanvas.extraction.codes') }}</span>
      </div>
      <label v-if="extraction && extractionOptions.length" class="block text-xs text-gray-600">
        {{ t('workflowCanvas.extraction.type') }}
        <CustomSelect :model-value="step.action" :options="extractionOptions" size="compact" class="mt-1.5 text-gray-900"
          :aria-label="t('workflowCanvas.extraction.type')" :disabled="disabled"
          @change="emit('extraction', String($event))" />
      </label>
      <div v-for="field in fields" :key="fieldId(field)" :data-field="fieldId(field)">
        <div class="mb-1.5 flex items-center justify-between gap-2">
          <label :for="inputId(field)" class="text-xs text-gray-600">
            {{ label(field) }}<span v-if="field.required" class="ml-1 text-red-500">*</span>
          </label>
          <HoverTooltip v-if="field.key === 'directory_id' && isTauri()" :text="t('workflowCanvas.localDirectories')" placement="left">
            <button type="button" class="rounded p-1 text-slate-500 hover:bg-gray-100 hover:text-primary-700 disabled:opacity-50"
              :disabled="disabled" :aria-label="t('workflowCanvas.localDirectories')" @click="emit('directories')">
              <FolderIcon class="h-4 w-4" />
            </button>
          </HoverTooltip>
        </div>
        <CustomSelect v-if="referenceOptions(field).length" class="mb-1.5" size="compact"
          :options="referenceOptions(field)" :model-value="text(field)" :disabled="disabled"
          :aria-label="label(field) + ' · ' + t('workflowCanvas.templates.upstream')"
          :placeholder="t('workflowCanvas.templates.upstream')" @change="edit(field, String($event))" />
        <CustomSelect v-if="field.key === 'directory_id' || kind(field) === 'select'" :id="inputId(field)"
          :model-value="text(field)" :options="fieldOptions(field)" size="compact" :aria-label="label(field)"
          :disabled="disabled || (field.key === 'directory_id' && browserDownload && !isTauri())"
          :aria-invalid="!!errors[fieldId(field)]" :placeholder="t('workflowEditor.select')"
          @focus="focusSelect(field)" @blur="emit('end')" @change="edit(field, String($event))" />
        <input v-else-if="kind(field) === 'boolean'" :id="inputId(field)" type="checkbox" :checked="text(field) === 'true'" :disabled="disabled"
               class="h-4 w-4 accent-green-600" @focus="emit('begin')" @blur="emit('end')"
               @change="edit(field, String(($event.target as HTMLInputElement).checked))" />
        <textarea v-else-if="['json', 'textarea'].includes(kind(field))" :id="inputId(field)" :value="text(field)" :disabled="disabled"
                  :rows="kind(field) === 'json' ? 4 : 3" class="config-input resize-y" :class="{ 'font-mono': kind(field) === 'json' }"
                  :spellcheck="false" :aria-invalid="!!errors[fieldId(field)]" @focus="emit('begin')" @blur="emit('end')"
                  @input="edit(field, ($event.target as HTMLTextAreaElement).value)" />
        <input v-else :id="inputId(field)" :value="text(field)" :disabled="disabled" :type="field.schema.format === 'password' ? 'password' : 'text'"
               :inputmode="kind(field) === 'number' ? 'decimal' : 'text'" class="config-input" :aria-invalid="!!errors[fieldId(field)]"
               @focus="emit('begin')" @blur="emit('end')" @input="edit(field, ($event.target as HTMLInputElement).value)" />
        <div v-if="errors[fieldId(field)]" role="alert" class="mt-1 text-xs text-red-600">{{ errorLabel(errors[fieldId(field)]) }}</div>
      </div>
    </div>
    <details class="mt-4 border-t border-gray-100 pt-3">
      <summary class="cursor-pointer text-xs font-medium text-gray-600">{{ t('workflowCanvas.runtime') }}</summary>
      <div class="mt-3 space-y-3">
        <div v-for="field in settingsFields" :key="fieldId(field)" :data-field="fieldId(field)">
          <label :for="inputId(field)" class="mb-1.5 block text-xs text-gray-600">{{ label(field) }}</label>
          <textarea v-if="field.key === 'config'" :id="inputId(field)" :value="text(field)" :disabled="disabled" rows="4"
                    class="config-input resize-y font-mono" :spellcheck="false" :aria-invalid="!!errors[fieldId(field)]"
                    @focus="emit('begin')" @blur="emit('end')" @input="edit(field, ($event.target as HTMLTextAreaElement).value)" />
          <input v-else :id="inputId(field)" :value="text(field)" :disabled="disabled" type="text"
                 :inputmode="field.schema.type === 'string' ? 'text' : 'decimal'" class="config-input"
                 :aria-invalid="!!errors[fieldId(field)]" @focus="emit('begin')" @blur="emit('end')"
                 @input="edit(field, ($event.target as HTMLInputElement).value)" />
          <div v-if="errors[fieldId(field)]" role="alert" class="mt-1 text-xs text-red-600">{{ errorLabel(errors[fieldId(field)]) }}</div>
        </div>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import CustomSelect from '@/components/CustomSelect/index.vue'
import HoverTooltip from '@/components/HoverTooltip/index.vue'
import { FolderIcon } from '@heroicons/vue/24/outline'
import MailboxPicker from '@/components/Mail/MailboxPicker/index.vue'
import type { MailboxRef, Selection } from '@/components/Mail/MailboxPicker/api'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import api from '@/services/api'
import { isTauri } from '@/services/clientPlatform'
import { localDirectories, openPlatformRoot } from '@/services/desktopWorkflowFiles'
import { fieldId, fieldKind, fieldValue, formatField, hasExpression, parameterFields, runtimeFields, type ConfigField } from './configuration'
import { extractionLabel, isMailExtractor, resultMode } from './mailExtraction'
import { isRobot } from './notificationNodes'
import type { PaletteStep } from './platformNodes'
import type { OutputReference } from './configuration'
import { isFrame, isLoop } from './frameCanvas'
const props = defineProps<{
  step: Record<string, any>; tool?: any; disabled?: boolean; edits: Record<string, string>; errors: Record<string, string>
  extractors?: PaletteStep[]; references?: OutputReference[]; directoriesOpen?: boolean
}>()
const emit = defineEmits<{ edit: [field: ConfigField, raw: string]; loopMode: [mode: string]; extraction: [action: string]; mailboxes: [value: Selection]; directories: []; subworkflow: []; begin: []; end: [] }>()
const { t, te } = useI18n()
const loopMode = computed(() => props.step.parameters?.items !== undefined ? 'items' : 'count')
const loopOptions = computed(() => [{ value: 'count', label: t('workflowCanvas.frames.times') },
  { value: 'items', label: t('workflowCanvas.frames.list') }])
const settingsFields = computed(() => props.tool?.interactive ? runtimeFields.filter(item => item.key !== 'retry_count') : runtimeFields)
function referenceOptions(field: ConfigField) {
  const condition = props.step.plugin_id === 'builtin:condition' && ['condition', 'value'].includes(field.key)
  if (!condition && field.key !== 'binding_session' && !(isLoop(props.step) && field.key === loopMode.value) &&
    !(props.tool?.interactive && ['integer', 'array', 'object'].includes(field.schema.type))) return []
  return (props.references || []).filter(item => condition || item.type === 'any' || item.type === field.schema.type)
}
const modes = computed(() => ['multiple', 'single'].map(value => ({ value, label: t('workflowCanvas.mailboxPicker.' + value) })))
const mode = computed(() => props.step.parameters?.mode === 'single' ? 'single' : 'multiple')
const mailboxes = computed<MailboxRef[]>(() => Array.isArray(props.step.parameters?.mailboxes) ? props.step.parameters.mailboxes : [])
function changeMode(value: Selection['mode']) {
  emit('mailboxes', { mode: value, mailboxes: value === 'single' ? mailboxes.value.slice(0, 1) : mailboxes.value })
}
const arrival = computed(() => props.step.plugin_id === 'mail:wait_email')
const arrivalRef = computed(() => typeof props.step.parameters?.mailbox === 'string' ? props.step.parameters.mailbox : '')
const arrivalBoxes = computed<MailboxRef[]>(() => !arrivalRef.value && props.step.parameters?.mailbox ? [props.step.parameters.mailbox] : [])
const mailboxSources = computed(() => {
  const items = [{ value: '', label: t('workflowCanvas.mailboxPicker.title') }]
  for (const ref of props.references || []) {
    if (ref.type === 'mailbox' || ref.value === '${item}') items.push({ value: ref.value, label: ref.label })
  }
  if (arrivalRef.value && !items.some(item => item.value === arrivalRef.value)) {
    const value = arrivalRef.value
    items.push({ value, label: value === '${item.auxiliary}' ? t('workflowCanvas.bindingSteps.auxInbox') : value })
  }
  return items
})
function changeSource(value: string) {
  emit('edit', { key: 'mailbox', scope: 'parameters', schema: { type: 'object' } }, value)
}
function setArrivalBox(boxes: MailboxRef[]) {
  const box = boxes[0]
  changeSource(box ? JSON.stringify({ type: box.type, id: box.id }) : '')
}
const extraction = computed(() => isMailExtractor(props.step))
const extractionOptions = computed(() => (props.extractors || []).flatMap(item => item.action
  ? [{ value: item.action, label: extractionLabel(item, t) }] : []))
const fields = computed(() => {
  const binding = !!props.step.parameters?.binding_session
  const all = parameterFields(props.step, props.tool).filter(field =>
    !(arrival.value && field.key === 'mailbox') &&
    !(field.key === 'workflow' && props.step.parameters?.workflow?.steps) &&
    !(isFrame(props.step) && field.key === 'workflow_id') &&
    !(isLoop(props.step) && ['count', 'items'].includes(field.key) && field.key !== loopMode.value) &&
    !(['value_source', 'button_name', 'until_selector'].includes(field.key) && props.step.plugin_id === 'local_browser' && !binding) &&
    !(binding && props.step.parameters.value_source && props.step.parameters.value_source !== 'text' && ['text', 'text_list'].includes(field.key)))
  if (isLoop(props.step)) {
    const source = all.find(field => field.key === loopMode.value)
    if (source) source.required = true
  }
  if (!extraction.value || !props.tool?.inputSchema?.properties?.result_mode) return all
  const parameters = props.step.parameters || {}
  return all.filter(field => {
    if (field.key === 'return_first') return hasExpression(String(parameters.return_first))
    if (field.key === 'return_index') {
      field.required = parameters.result_mode === 'index'
      return resultMode(parameters) === 'index'
    }
    return true
  })
})
const directories = ref<{ id: string; name: string }[]>([])
const browserDownload = computed(() => props.step.plugin_id === 'local_browser' && props.step.action === 'download_file')
let loadId = 0
async function loadDirectories() {
  const request = ++loadId
  if (!fields.value.some(field => field.key === 'directory_id')) return
  try {
    if (browserDownload.value) {
      const items = isTauri() ? await localDirectories() : []
      if (request === loadId) directories.value = items.map(({ id, name }) => ({ id, name }))
      return
    }
    const result: any = await api.get(`${openPlatformRoot()}/open/v1/files/local-directories`, { suppressErrorMessage: true } as any)
    if (request === loadId) directories.value = result.code === 0 ? result.data?.items || [] : []
  } catch { if (request === loadId) directories.value = [] }
}
watch(() => props.directoriesOpen, (open, previous) => {
  if (previous && !open) void loadDirectories()
})
watch([() => props.step.step_id, browserDownload, () => fields.value.some(field => field.key === 'directory_id')], () => {
  directories.value = []
  void loadDirectories()
}, { immediate: true })
const text = (field: ConfigField) => extraction.value && field.key === 'result_mode'
  ? resultMode(props.step.parameters)
  : props.edits[fieldId(field)] ?? formatField(fieldValue(props.step, field), field.schema)
const kind = (field: ConfigField) => fieldKind(field, text(field))
function focusSelect(field: ConfigField) {
  if (field.key === 'directory_id') void loadDirectories()
  emit('begin')
}
function fieldOptions(field: ConfigField) {
  const current = text(field)
  if (isLoop(props.step) && field.key === 'on_error') return [
    { value: 'stop', label: t('workflowCanvas.frames.stop') },
    { value: 'continue', label: t('workflowCanvas.frames.proceed') }
  ]
  if (field.key === 'directory_id') {
    const options = directories.value.map(item => ({ value: item.id, label: item.name }))
    if (current && !options.some(item => item.value === current)) {
      options.unshift({ value: current, label: t('workflowCanvas.directoryOffline') })
    }
    return [{ value: '', label: t('workflowCanvas.chooseDirectory') }, ...options]
  }
  const robot = props.step.plugin_id === 'mail:group_notify' && field.key === 'provider'
  const options = (robot && isRobot(current)) || (extraction.value && ['source', 'result_mode'].includes(field.key))
    ? [] : [{ value: '', label: t('workflowEditor.select') }]
  if (hasExpression(current)) options.push({ value: current, label: current })
  for (const value of field.schema.enum) {
    if (value !== '' && !(value === current && hasExpression(current))) {
      const mailbox = field.container && ['type', 'mailbox_type'].includes(field.key) &&
        ['system', 'hosted', 'external', 'all'].includes(value)
      const key = 'workflowCanvas.extraction.' + value
      const label = robot && isRobot(value) ? t('workflowCanvas.notifications.platforms.' + value)
        : extraction.value && te?.(key) ? t(key)
        : mailbox ? t('developerWebhook.type_' + value) : field.schema.enum_labels?.[value] || value
      options.push({ value: String(value), label: String(label) })
    }
  }
  return options
}
const inputId = (field: ConfigField) => `node-${props.step.step_id}-${fieldId(field)}`
const label = (field: ConfigField) => {
  if (props.step.plugin_id === 'mail:group_notify' && field.scope === 'parameters') {
    const key = 'workflowCanvas.notifications.' + field.key
    if (te?.(key)) return t(key)
  }
  const extractionKey = 'workflowCanvas.extraction.' + field.key
  if (extraction.value && te?.(extractionKey)) return t(extractionKey)
  if (arrival.value && field.scope === 'parameters' && field.schema.title) return field.schema.title
  if (field.container && field.schema.title) return field.schema.title
  if (field.scope === 'parameters' && field.key === 'url' && props.step.plugin_id !== 'builtin:http_request') {
    return t('workflowCanvas.field_page_url')
  }
  const key = `workflowCanvas.field_${field.scope === 'step' ? 'step_' : ''}${field.key}`
  return te?.(key) ? t(key) : field.schema.title || field.schema.description?.split(/[\n（(：]/)[0] || field.key
}
const errorLabel = (error: string) => t(error === 'invalidJson' ? 'workflowEditor.invalidJson' : `workflowCanvas.${error}`)
const edit = (field: ConfigField, raw: string) => emit('edit', field, raw)
</script>

<style scoped>
.config-input { display: block; width: 100%; border: 1px solid #e5e7eb; border-radius: 7px; padding: 7px 9px; background: white; color: #111827; font-size: 12px; line-height: 18px; outline: none; }
input.config-input { @apply h-8 py-0; }
textarea.config-input { min-height: 34px; }
.config-input:focus { border-color: #4ade80; }
.config-input[aria-invalid="true"] { border-color: #f87171; }
.config-input:disabled { background: #f8fafc; opacity: .6; }
</style>
