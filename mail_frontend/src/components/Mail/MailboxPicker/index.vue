<template>
  <div class="min-w-0 space-y-3" :class="{ 'flex min-h-0 flex-col': bindingGroups }">
    <template v-if="!onlySelected">
      <div v-if="!fixedProvider && (!lockSource || source === 'external')" class="flex flex-wrap gap-2">
        <CustomSelect v-if="!lockSource" :model-value="source" :options="sources" size="sm" :disabled="disabled"
          class="max-w-full flex-[1_0_auto]" :aria-label="label('type')" @change="changeSource($event as Source)" />
        <CustomSelect v-if="source === 'external'" :model-value="provider" :options="options" size="sm"
          class="max-w-full flex-[1_0_176px]" :disabled="disabled" :aria-label="label('provider')" @change="provider = $event as Provider | 'all'" />
      </div>
      <div :class="bindingGroups ? 'flex shrink-0 items-center gap-2' : 'space-y-3'">
        <GroupOptions v-if="source !== 'all'" :key="source" :type="source" v-model:filter="group" :disabled="disabled"
          :shared="bindingGroups" :class="{ 'min-w-28 flex-[2]': bindingGroups }" />
        <div class="min-w-0 flex-[3]">
          <BaseInput v-model="search" size="sm" type="search" maxlength="200" :placeholder="tr('search')"
            :disabled="disabled" :aria-label="tr('search')" @enter="reload">
            <template #left-icon><MagnifyingGlassIcon class="h-4 w-4 text-gray-400" /></template>
          </BaseInput>
        </div>
      </div>
    </template>
    <BaseInput v-else v-model="selectedSearch" size="sm" type="search" maxlength="200" :placeholder="tr('search')"
      :aria-label="tr('search')" />
    <div class="overflow-hidden rounded-xl border border-gray-200" :class="{ 'flex min-h-32 flex-col': bindingGroups }">
      <div class="flex shrink-0 flex-wrap items-center gap-2 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
        <label v-if="!single && !onlySelected" class="flex cursor-pointer items-center gap-2">
          <input type="checkbox" class="h-4 w-4 accent-primary-600" :checked="all"
            :indeterminate="some && !all" :disabled="disabled || loading || !rows.length" @change="togglePage" />
          {{ tr('page') }}
        </label>
        <span v-if="onlySelected">{{ t('mailToolbar.selectedMailboxes', { count: modelValue.length }) }}</span>
        <button type="button" class="ml-auto text-primary-700 disabled:text-gray-500" :disabled="!modelValue.length"
          :aria-pressed="onlySelected" @click="onlySelected = !onlySelected">
          {{ onlySelected ? tr('all') : t('mailToolbar.selectedMailboxes', { count: modelValue.length }) }}
        </button>
        <button type="button" v-if="modelValue.length" class="text-slate-500 hover:text-red-600" :disabled="disabled || loading"
          @click="update([])">{{ tr('clear') }}</button>
      </div>
      <div class="max-h-[min(45vh,420px)] min-h-20 divide-y divide-gray-100 overflow-y-auto" :key="page + ':' + onlySelected">
        <div v-if="loading" class="py-7 text-center text-sm text-gray-500" role="status">{{ t('common.loading') }}</div>
        <div v-else-if="failed" role="alert" class="px-3 py-7 text-center text-sm text-red-600">
          {{ onlySelected ? tr('unavailable') : t('common.operationFailed') }}
          <button type="button" class="ml-2 text-primary-700" @click="reload">{{ t('common.retry') }}</button>
        </div>
        <div v-else-if="!rows.length" class="py-7 text-center text-sm text-gray-500">
          {{ t(fixedProvider ? 'automationWorkflows.none' : 'mail.noMailbox') }}
        </div>
        <label v-for="mail in rows" :key="keyOf(mail)" class="flex cursor-pointer items-center gap-2 px-3 py-2.5 text-sm hover:bg-gray-50"
          :class="{ 'bg-primary-50/50': selected.has(keyOf(mail)) }">
          <input :type="single ? 'radio' : 'checkbox'" class="h-4 w-4 shrink-0 accent-primary-600"
            :checked="selected.has(keyOf(mail))" :disabled="disabled || (!single && !selected.has(keyOf(mail)) && modelValue.length >= limit)"
            @change="toggle(mail)" />
          <span class="min-w-0 flex-1 break-all">{{ mail.email }}</span>
          <span v-if="!initialSource && (source === 'all' || onlySelected)" class="shrink-0 text-[11px] text-slate-500">
            {{ t('developerWebhook.type_' + mail.type) }}
          </span>
          <span v-if="!single && selected.has(keyOf(mail))" class="text-xs tabular-nums text-primary-700">{{ selected.get(keyOf(mail)) }}</span>
        </label>
      </div>
    </div>
    <div v-if="overLimit || modelValue.length >= limit" class="text-xs text-amber-700" role="status">{{ tr('limit', { count: limit }) }}</div>
    <div v-if="page || hasNext" class="flex flex-wrap items-center justify-end gap-3 text-xs">
      <button v-if="!single && !onlySelected" type="button" class="mr-auto text-primary-700 disabled:text-gray-400"
        :disabled="disabled || loading || modelValue.length >= limit" @click="selectMatching">{{ label('matching') }}</button>
      <button type="button" class="text-primary-700 disabled:text-gray-400" :disabled="loading || !page" @click="turn(-1)">{{ t('pagination.prevPage') }}</button>
      <span>{{ page + 1 }}</span>
      <button type="button" class="text-primary-700 disabled:text-gray-400" :disabled="loading || !hasNext" @click="turn(1)">{{ t('pagination.nextPage') }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { MagnifyingGlassIcon } from '@heroicons/vue/24/outline'
import BaseInput from '@/components/BaseInput/index.vue'
import CustomSelect from '@/components/CustomSelect/index.vue'
import GroupOptions from '../MailboxGroups/GroupOptions.vue'
import type { useGroups } from '../MailboxGroups/groups'
import { addressPage, limit, providers, resolveMailboxes, type AddressSource, type Mailbox, type MailboxRef, type Provider, type Source } from './api'

const props = withDefaults(defineProps<{
  modelValue: MailboxRef[]; initialSource?: AddressSource; fixedProvider?: Provider
  single?: boolean; lockSource?: boolean; disabled?: boolean; pageSize?: number
  bindingGroups?: ReturnType<typeof useGroups>
}>(), { pageSize: 20 })
const emit = defineEmits<{ 'update:modelValue': [value: MailboxRef[]]; source: [value: AddressSource] }>()
const { t } = useI18n()
const tr = (name: string, params = {}) => t('workflowCanvas.templates.' + name, params)
const label = (name: string) => t('workflowCanvas.mailboxPicker.' + name)
const source = ref<Source>(props.fixedProvider ? 'external' : props.initialSource || 'all')
const provider = ref<Provider | 'all'>(props.fixedProvider || 'all')
const sources = computed(() => (props.initialSource ? ['hosted', 'system', 'external'] : ['all', 'system', 'hosted', 'external'])
  .map(value => ({ value, label: value === 'all' ? tr('all') : t('developerWebhook.type_' + value) })))
const options = computed(() => [{ value: 'all', label: label('allProviders') }, ...providers])
const search = ref('')
const group = ref(-1)
const selectedSearch = ref('')
const onlySelected = ref(false)
const items = ref<Mailbox[]>([])
const loading = ref(false)
const failed = ref(false)
const overLimit = ref(false)
const page = ref(0)
const cursors: (string | undefined)[] = [undefined]
const next = ref<string>()
const matches = computed(() => {
  const term = selectedSearch.value.trim().toLowerCase()
  return term ? items.value.filter(item => item.email.toLowerCase().includes(term)) : items.value
})
const rows = computed(() => onlySelected.value
  ? matches.value.slice(page.value * props.pageSize, (page.value + 1) * props.pageSize) : items.value)
const hasNext = computed(() => onlySelected.value ? (page.value + 1) * props.pageSize < matches.value.length : !!next.value)
let generation = 0
let timer: ReturnType<typeof setTimeout> | undefined
const keyOf = (mail: MailboxRef) => mail.type + ':' + mail.id
const selected = computed(() => new Map(props.modelValue.map((mail, i) => [keyOf(mail), i + 1])))
const some = computed(() => rows.value.some(item => selected.value.has(keyOf(item))))
const all = computed(() => rows.value.length > 0 && rows.value.every(item => selected.value.has(keyOf(item))))
function changeSource(value: Source) {
  if (value !== source.value) group.value = -1
  source.value = value
  provider.value = 'all'
  if (props.initialSource && value !== 'all') emit('source', value)
}
function update(value: MailboxRef[]) {
  if (props.disabled) return
  overLimit.value = value.length > limit
  if (overLimit.value) return
  emit('update:modelValue', value.map(({ id, type }) => ({ id, type })))
}
function toggle(mail: Mailbox) {
  if (props.single) return update([mail])
  update(selected.value.has(keyOf(mail)) ? props.modelValue.filter(item => keyOf(item) !== keyOf(mail)) : [...props.modelValue, mail])
}
function append(items: Mailbox[]) {
  update([...props.modelValue, ...items.filter(item => !selected.value.has(keyOf(item)))])
}
function togglePage() {
  if (!all.value) return append(rows.value)
  const ids = new Set(rows.value.map(keyOf))
  update(props.modelValue.filter(item => !ids.has(keyOf(item))))
}
function query(size: number, before?: string) {
  return addressPage(source.value, provider.value === 'all' ? undefined : provider.value, search.value, size, before, group.value)
}
async function load(matching: boolean) {
  clearTimeout(timer)
  const current = ++generation
  loading.value = true
  if (!matching) items.value = []
  failed.value = overLimit.value = false
  try {
    if (onlySelected.value) {
      const resolved = await resolveMailboxes(props.modelValue)
      if (current === generation) items.value = resolved
    } else {
      const data = matching ? await query(limit) : await query(props.pageSize, cursors[page.value])
      if (current !== generation) return
      if (matching) {
        if (data.next_before) overLimit.value = true
        else append(data.items)
      } else {
        items.value = data.items
        next.value = data.next_before || undefined
      }
    }
  } catch { if (current === generation) failed.value = true }
  finally { if (current === generation) loading.value = false }
}
const reload = () => load(false)
const selectMatching = () => load(true)
function turn(by: number) {
  if (onlySelected.value) {
    page.value += by
    return
  }
  if (by > 0) cursors[page.value + 1] = next.value
  page.value += by
  void reload()
}
watch(selectedSearch, () => { page.value = 0 })
watch(search, () => {
  generation++
  clearTimeout(timer)
  page.value = 0
  items.value = []
  next.value = undefined
  loading.value = true
  timer = setTimeout(reload, 250)
}, { flush: 'sync' })
watch([source, provider, onlySelected, group], () => {
  page.value = 0
  selectedSearch.value = ''
  next.value = undefined
  void reload()
}, { immediate: true })
watch(() => props.modelValue, value => {
  if (!onlySelected.value) {
    // A late "select all" result must not overwrite a mode change or undo.
    if (loading.value) void reload()
    return
  }
  if (!value.length) onlySelected.value = false
  else {
    const kept = items.value.filter(item => selected.value.has(keyOf(item)))
    if (kept.length === value.length && kept.every((item, i) => keyOf(item) === keyOf(value[i]))) {
      items.value = kept
      if (page.value && !rows.value.length) page.value--
    } else {
      page.value = 0
      void reload()
    }
  }
})
onBeforeUnmount(() => { generation++; clearTimeout(timer) })
</script>
