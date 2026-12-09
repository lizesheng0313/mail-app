<template>
  <div class="node-configuration mt-4 border-t border-gray-100 pt-4">
    <div class="mb-3 text-xs font-semibold text-gray-700">{{ t('workflowCanvas.parameters') }}</div>
    <div class="space-y-3">
      <div v-for="field in fields" :key="fieldId(field)" :data-field="fieldId(field)">
        <label :for="inputId(field)" class="mb-1.5 block text-xs text-gray-600">
          {{ label(field) }}<span v-if="field.required" class="ml-1 text-red-500">*</span>
        </label>
        <select v-if="field.key === 'directory_id'" :id="inputId(field)" :value="text(field)" :disabled="disabled" class="config-input"
                @focus="loadDirectories(); emit('begin')" @blur="emit('end')" @change="edit(field, ($event.target as HTMLSelectElement).value)">
          <option value="">{{ t('workflowCanvas.chooseDirectory') }}</option>
          <option v-if="text(field) && !directories.some(item => item.id === text(field))" :value="text(field)">{{ t('workflowCanvas.directoryOffline') }}</option>
          <option v-for="directory in directories" :key="directory.id" :value="directory.id">{{ directory.name }}</option>
        </select>
        <select v-else-if="kind(field) === 'select'" :id="inputId(field)" :value="text(field)" :disabled="disabled" class="config-input"
                :aria-invalid="!!errors[fieldId(field)]" @focus="emit('begin')" @blur="emit('end')"
                @change="edit(field, ($event.target as HTMLSelectElement).value)">
          <option value="" />
          <option v-if="hasExpression(text(field))" :value="text(field)">{{ text(field) }}</option>
          <option v-for="value in field.schema.enum" :key="String(value)" :value="String(value)">{{ field.schema.enum_labels?.[value] || value }}</option>
        </select>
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
        <div v-for="field in runtimeFields" :key="fieldId(field)" :data-field="fieldId(field)">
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
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import api from '@/services/api'
import { openPlatformRoot } from '@/services/desktopWorkflowFiles'
import { fieldId, fieldKind, fieldValue, formatField, hasExpression, parameterFields, runtimeFields, type ConfigField } from './configuration'
const props = defineProps<{
  step: Record<string, any>; tool?: any; disabled?: boolean; edits: Record<string, string>; errors: Record<string, string>
}>()
const emit = defineEmits<{ edit: [field: ConfigField, raw: string]; begin: []; end: [] }>()
const { t, te } = useI18n()
const fields = computed(() => parameterFields(props.step, props.tool))
const directories = ref<{ id: string; name: string }[]>([])
async function loadDirectories() {
  if (!fields.value.some(field => field.key === 'directory_id')) return
  try {
    const result: any = await api.get(`${openPlatformRoot()}/open/v1/files/local-directories`, { suppressErrorMessage: true } as any)
    if (result.code === 0) directories.value = result.data?.items || []
  } catch { directories.value = [] }
}
onMounted(loadDirectories)
const text = (field: ConfigField) => props.edits[fieldId(field)] ?? formatField(fieldValue(props.step, field), field.schema)
const kind = (field: ConfigField) => fieldKind(field, text(field))
const inputId = (field: ConfigField) => `node-${props.step.step_id}-${fieldId(field)}`
const label = (field: ConfigField) => {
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
.config-input { display: block; width: 100%; min-height: 34px; border: 1px solid #e5e7eb; border-radius: 7px; padding: 7px 9px; background: white; color: #111827; font-size: 12px; line-height: 18px; outline: none; }
.config-input:focus { border-color: #4ade80; }
.config-input[aria-invalid="true"] { border-color: #f87171; }
.config-input:disabled { background: #f8fafc; opacity: .6; }
</style>
