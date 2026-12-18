<template>
  <div v-if="!shared || options.length || failed || (filter ?? -1) >= 0" class="text-xs">
    <button v-if="!shared && (!expanded || binding)" type="button" class="flex items-center gap-1.5 rounded-md py-1.5 font-medium text-primary-700 hover:bg-primary-50 disabled:opacity-50"
      :disabled="disabled" :aria-expanded="expanded" @click="expanded = !expanded">
      <FolderIcon class="h-4 w-4" />{{ t(auxiliary ? 'mailGroups.auxiliary' : binding ? 'mailGroups.targets' : 'mailGroups.filter') }}
      <ChevronDownIcon class="h-3.5 w-3.5" :class="{ 'rotate-180': expanded }" />
    </button>
    <template v-if="expanded">
      <button v-if="failed" type="button" :disabled="disabled" class="text-red-600" @click="load">{{ t('common.retry') }}</button>
      <div v-else-if="binding" class="grid gap-2">
        <div v-for="key in keys" :key="key" class="flex items-center gap-2 text-slate-600">
          <span v-if="!auxiliary || shared" class="max-w-[42%] break-words" :class="{ 'w-24': !auxiliary }">{{ label(key) }}</span>
          <CustomSelect size="sm" class="min-w-0 flex-1" :aria-label="label(key)"
            :disabled="disabled || loading" :model-value="grouping?.[key] ?? -1" :options="targets" @change="setTarget(key, Number($event))" />
        </div>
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
import { useGroups, type Grouping } from './groups'
const props = defineProps<{
  type: AddressSource; binding?: boolean; auxiliary?: boolean; disabled?: boolean; grouping?: Grouping; filter?: number
  shared?: ReturnType<typeof useGroups>
}>()
const emit = defineEmits<{ 'update:grouping': [value: Grouping]; 'update:filter': [value: number] }>()
const { t } = useI18n()
const expanded = ref(!!props.shared || (props.filter ?? -1) >= 0)
const { options, failed, loading, load } = props.shared ?? useGroups(() => props.type, () => [], expanded)
const keys = computed<(keyof Grouping)[]>(() => props.auxiliary ? ['auxiliary'] : ['pending', 'bound'])
const label = (key: keyof Grouping) => t('mailGroups.' + (props.shared && props.auxiliary ? 'bound' : key))
const targets = computed(() => [{ value: -1, label: t(props.binding ? 'mailGroups.keep' : 'mailGroups.all') },
  { value: 0, label: t('mailGroups.none') }, ...options.value])
function setTarget(key: keyof Grouping, id: number) {
  const value = { ...props.grouping }
  if (id < 0) delete value[key]
  else value[key] = id
  emit('update:grouping', value)
}
</script>
