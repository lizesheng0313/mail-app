<template>
  <div class="text-xs">
    <button v-if="!expanded || binding" type="button" class="flex items-center gap-1.5 rounded-md py-1.5 font-medium text-primary-700 hover:bg-primary-50 disabled:opacity-50"
      :disabled="disabled" :aria-expanded="expanded" @click="expanded = !expanded">
      <FolderIcon class="h-4 w-4" />{{ t(auxiliary ? 'mailGroups.auxiliary' : binding ? 'mailGroups.targets' : 'mailGroups.filter') }}
      <ChevronDownIcon class="h-3.5 w-3.5" :class="{ 'rotate-180': expanded }" />
    </button>
    <template v-if="expanded">
      <button v-if="failed" type="button" class="text-red-600" @click="load">{{ t('common.retry') }}</button>
      <div v-else-if="binding" class="grid gap-2 rounded-lg border border-gray-200 p-3">
        <label v-for="key in keys" :key="key" class="flex flex-wrap items-center gap-2 text-slate-600">
          <span v-if="!auxiliary" class="w-28">{{ t('mailGroups.' + key) }}</span>
          <CustomSelect size="compact" class="min-w-36 flex-1" :aria-label="t('mailGroups.' + key)"
            :disabled="disabled || loading" :model-value="grouping?.[key] ?? -1" :options="targets" @change="setTarget(key, Number($event))" />
        </label>
        <form v-if="creating" class="flex items-center gap-2" @submit.prevent="create">
          <input v-model="name" class="h-8 min-w-0 flex-1 rounded-md border border-gray-200 px-2" maxlength="100"
            :aria-label="t('mailGroups.name')" :placeholder="t('mailGroups.name')" :disabled="saving" />
          <button type="submit" class="text-primary-700" :disabled="disabled || saving || !name.trim()">{{ t('common.confirm') }}</button>
          <button type="button" :disabled="saving" @click="creating = false">{{ t('common.cancel') }}</button>
        </form>
        <button v-else type="button" class="justify-self-start text-primary-700" :disabled="disabled" @click="creating = true">{{ t('mailGroups.create') }}</button>
        <p v-if="error" role="alert" class="text-red-600">{{ error }}</p>
      </div>
      <CustomSelect v-else size="sm" :aria-label="t('mailGroups.filter')" :model-value="filter ?? -1"
        :options="targets" :disabled="disabled || loading" @change="emit('update:filter', Number($event))" />
    </template>
  </div>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronDownIcon, FolderIcon } from '@heroicons/vue/24/outline'
import CustomSelect from '@/components/CustomSelect/index.vue'
import type { AddressSource } from '../MailboxPicker/api'
import { changeGroup, useGroups, type Grouping } from './groups'
const props = defineProps<{ type: AddressSource; binding?: boolean; auxiliary?: boolean; disabled?: boolean; grouping?: Grouping; filter?: number }>()
const emit = defineEmits<{ 'update:grouping': [value: Grouping]; 'update:filter': [value: number] }>()
const { t } = useI18n()
const expanded = ref((props.filter ?? -1) >= 0)
const { options, failed, loading, load } = useGroups(() => props.type, () => [], expanded)
const keys = computed<(keyof Grouping)[]>(() => props.auxiliary ? ['auxiliary'] : ['pending', 'bound'])
const targets = computed(() => [{ value: -1, label: t(props.binding ? 'mailGroups.keep' : 'mailGroups.all') },
  { value: 0, label: t('mailGroups.none') }, ...options.value])
function setTarget(key: keyof Grouping, id: number) {
  const value = { ...props.grouping }
  if (id < 0) delete value[key]
  else value[key] = id
  emit('update:grouping', value)
}
const creating = ref(false), saving = ref(false), name = ref(''), error = ref('')
async function create() {
  if (!name.value.trim() || saving.value || props.disabled) return
  saving.value = true; error.value = ''
  try {
    await changeGroup({ operation: 'create', type: props.type, name: name.value.trim() })
    name.value = ''; creating.value = false
  } catch (e: any) { error.value = e?.message || t('common.operationFailed') }
  finally { saving.value = false }
}
</script>
