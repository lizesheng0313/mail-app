<template>
  <div class="min-w-0 space-y-3" :class="{ 'flex min-h-0 flex-col': bindingGroups }">
    <template v-if="!onlySelected">
      <div v-if="!fixedProvider && (!lockSource || source === 'external')" class="flex flex-wrap gap-2">
        <CustomSelect v-if="!lockSource" :model-value="source" :options="sources" size="sm" :disabled="disabled"
          class="max-w-full flex-[1_0_auto]" :aria-label="label('type')" @change="changeSource($event as Source)" />
        <CustomSelect v-if="source === 'external'" :model-value="provider" :options="options" size="sm"
          class="max-w-full flex-[1_0_176px]" :disabled="disabled" :aria-label="label('provider')" @change="provider = $event as Provider | 'all'" />
      </div>
      <CustomSelect v-if="tree.filters.length || (directory && group >= 0)" size="sm" :aria-label="t('mailGroups.filter')"
        :model-value="group" :disabled="disabled" :options="groupFilters" @change="group = Number($event)" />
      <GroupOptions v-else-if="!directory && source !== 'all'" :key="source" :type="source" v-model:filter="group"
        :disabled="disabled" :shared="bindingGroups" />
    </template>
    <div v-if="single && !onlySelected" class="space-y-2">
      <CustomSelect :model-value="singleKey" :selected-label="pickedLabel" :options="singleOptions" :query="search" :max-length="200"
        size="sm" :aria-label="label('title')" :placeholder="tr('search')" :disabled="disabled"
        :empty-text="loading ? t('common.loading') : t(fixedProvider ? 'automationWorkflows.none' : 'mail.noMailbox')"
        @search="search = $event" @change="selectSingle" />
      <div v-if="modelValue.length" class="flex justify-end gap-3 text-xs">
        <button type="button" class="text-primary-700" :disabled="disabled" :aria-pressed="false" @click="onlySelected = true">
          {{ t('mailToolbar.selectedMailboxes', { count: modelValue.length }) }}
        </button>
        <button type="button" class="text-slate-500" :disabled="disabled" @click="update([])">{{ tr('clear') }}</button>
      </div>
      <div v-if="failed" role="alert" class="text-xs text-red-600">
        {{ t('common.operationFailed') }}
        <button type="button" class="ml-2 text-primary-700" @click="reload">{{ t('common.retry') }}</button>
      </div>
    </div>
    <SearchableList v-else v-model="keyword" :placeholder="tr('search')" :max-length="200" :disabled="disabled"
      :class="{ 'min-h-32': bindingGroups }" @enter="!onlySelected && reload()">
      <div v-if="modelValue.length" class="flex shrink-0 flex-wrap items-center gap-2 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
        <span v-if="onlySelected">{{ t('mailToolbar.selectedMailboxes', { count: modelValue.length }) }}</span>
        <button type="button" class="ml-auto text-primary-700"
          :aria-pressed="onlySelected" @click="onlySelected = !onlySelected">
          {{ onlySelected ? tr('all') : t('mailToolbar.selectedMailboxes', { count: modelValue.length }) }}
        </button>
        <button type="button" class="text-slate-500 hover:text-red-600" :disabled="disabled || loading"
          @click="update([])">{{ tr('clear') }}</button>
      </div>
      <div class="max-h-[min(45vh,420px)] min-h-20 divide-y divide-gray-100 overflow-y-auto" :key="page + ':' + onlySelected">
        <div v-if="loading && !rows.length" class="py-7 text-center text-sm text-gray-500" role="status">{{ t('common.loading') }}</div>
        <div v-else-if="failed" role="alert" class="px-3 py-7 text-center text-sm text-red-600">
          {{ onlySelected ? tr('unavailable') : t('common.operationFailed') }}
          <button type="button" class="ml-2 text-primary-700" @click="reload">{{ t('common.retry') }}</button>
        </div>
        <div v-else-if="!rows.length" class="py-7 text-center text-sm text-gray-500">
          {{ t(fixedProvider ? 'automationWorkflows.none' : 'mail.noMailbox') }}
        </div>
        <section v-for="part in visibleSections" :key="part.key" :aria-label="part.path"
          :style="{ paddingInlineStart: Math.min(part.parents.length, 4) * 12 + 'px' }">
          <div class="flex items-center bg-slate-50/70 hover:bg-slate-100">
            <label v-if="!single && !onlySelected" class="flex cursor-pointer items-center py-2 pl-3 pr-1.5">
              <input type="checkbox" :aria-label="part.path" class="h-4 w-4 accent-primary-600"
                :checked="part.checked" :indeterminate="part.partial" :disabled="disabled || loading"
                @change="toggleGroup(part, $event)" />
            </label>
            <button type="button" :aria-expanded="!closed.has(part.key)" :aria-label="part.path"
              class="flex min-w-0 flex-1 items-center gap-1.5 py-2 pr-3 text-left text-xs font-medium text-slate-700"
              :class="{ 'pl-3': single || onlySelected }" @click="toggleSection(part.key)">
              <ChevronRightIcon class="h-3.5 w-3.5 shrink-0" :class="{ 'rotate-90': !closed.has(part.key) }" />
              <FolderIcon class="h-4 w-4 shrink-0" :class="part.key === 'none' ? 'text-gray-400' : 'text-primary-600'" />
              <span class="min-w-0 break-all">{{ part.title }}</span>
              <span class="ml-auto text-slate-500">{{ part.subtree.length }}</span>
            </button>
          </div>
          <div v-if="!closed.has(part.key)">
            <label v-for="mail in part.items" :key="keyOf(mail)" class="flex cursor-pointer items-center gap-2 py-2.5 pl-8 pr-3 text-sm hover:bg-gray-50"
              :class="{ 'bg-primary-50/50': selected.has(keyOf(mail)) }">
              <input data-choice :type="single ? 'radio' : 'checkbox'" class="h-4 w-4 shrink-0 accent-primary-600"
                :checked="selected.has(keyOf(mail))" :disabled="disabled || loading || (!single && !selected.has(keyOf(mail)) && modelValue.length >= limit)"
                @change="toggle(mail)" />
              <span class="min-w-0 flex-1 break-all">{{ mail.email }}</span>
              <span v-if="!initialSource && (source === 'all' || onlySelected)" class="shrink-0 text-[11px] text-slate-500">
                {{ t('developerWebhook.type_' + mail.type) }}
              </span>
              <span v-if="!single && selected.has(keyOf(mail))" class="text-xs tabular-nums text-primary-700">{{ selected.get(keyOf(mail)) }}</span>
            </label>
          </div>
        </section>
      </div>
    </SearchableList>
    <div v-if="overLimit || modelValue.length >= limit" class="text-xs text-amber-700" role="status">{{ tr('limit', { count: limit }) }}</div>
    <div v-if="page || hasNext" class="flex flex-wrap items-center justify-end gap-3 text-xs">
      <button type="button" class="text-primary-700 disabled:text-gray-400" :disabled="loading || !page" @click="turn(-1)">{{ t('pagination.prevPage') }}</button>
      <span>{{ page + 1 }}</span>
      <button type="button" class="text-primary-700 disabled:text-gray-400" :disabled="loading || !hasNext" @click="turn(1)">{{ t('pagination.nextPage') }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronRightIcon, FolderIcon } from '@heroicons/vue/24/outline'
import SearchableList from '@/components/CustomSelect/SearchableList.vue'
import CustomSelect from '@/components/CustomSelect/index.vue'
import GroupOptions from '../MailboxGroups/GroupOptions.vue'
import type { useGroups } from '../MailboxGroups/groups'
import { addressPage, limit, providers, resolveMailboxes, type AddressSource, type Mailbox, type MailboxRef, type PickerGroups, type Provider, type Source } from './api'
import { mailboxSections, type Section } from './sections'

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
const keyword = computed({
  get: () => onlySelected.value ? selectedSearch.value : search.value,
  set: (value: string) => { if (onlySelected.value) selectedSearch.value = value; else search.value = value }
})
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
const singleKey = computed(() => props.modelValue[0] ? keyOf(props.modelValue[0]) : '')
const picked = ref<Mailbox>()
const addressLabel = (mail: Mailbox) => source.value === 'all' || source.value !== mail.type
  ? mail.email + ' · ' + t('developerWebhook.type_' + mail.type) : mail.email
const directory = shallowRef<PickerGroups>()
const reviewDirectory = shallowRef<PickerGroups>()
const closed = ref(new Set<string>())
const tree = computed(() => {
  const review = onlySelected.value
  const groups = review ? reviewDirectory.value : directory.value
  return mailboxSections(rows.value, groups ?? {}, review ? -1 : group.value,
    type => source.value === 'all' || review ? t('developerWebhook.type_' + type) : '', t('mailGroups.none'))
})
const groupFilters = computed(() => [
  { value: -1, label: t('mailGroups.all') }, { value: 0, label: t('mailGroups.none') }, ...tree.value.filters
])
const groupMatches = shallowRef(new Map<string, string[]>())
const visibleSections = computed(() => tree.value.sections
  .filter(part => !part.parents.some(id => closed.value.has(id)))
  .map(part => {
    const complete = groupMatches.value.get(part.key)
    const keys = complete ?? part.subtree.map(keyOf)
    // A full page alone doesn't prove that the whole group is selected.
    const checked = (!!complete || (!page.value && !next.value)) && keys.every(key => selected.value.has(key))
    return { ...part, checked, partial: !checked && keys.some(key => selected.value.has(key)) }
  }))
function toggleSection(key: string) {
  if (closed.value.has(key)) closed.value.delete(key)
  else closed.value.add(key)
}
const singleOptions = computed(() => tree.value.sections.flatMap(part => part.items.map(mail => ({
  value: keyOf(mail), label: addressLabel(mail), group: part.path
}))))
const pickedLabel = computed(() => picked.value && keyOf(picked.value) === singleKey.value
  ? addressLabel(picked.value) : undefined)
function selectSingle(value: string | number) {
  const mailbox = rows.value.find(item => keyOf(item) === value)
  if (!mailbox || props.disabled || loading.value) return
  picked.value = mailbox
  search.value = ''
  update([mailbox])
}
function changeSource(value: Source) {
  if (value !== source.value) {
    group.value = -1
    directory.value = undefined
  }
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
function toggleMembers(members: Mailbox[]) {
  const missing = members.filter(mail => !selected.value.has(keyOf(mail)))
  if (missing.length) return update([...props.modelValue, ...missing])
  const keys = new Set(members.map(keyOf))
  update(props.modelValue.filter(mail => !keys.has(keyOf(mail))))
}
const providerFilter = computed(() => provider.value === 'all' ? undefined : provider.value)
async function toggleGroup(part: Section & { checked: boolean; partial: boolean }, event: Event) {
  // The checkbox reflects the accepted selection, including after a failed or oversized request.
  const input = event.target as HTMLInputElement
  input.checked = part.checked
  input.indeterminate = part.partial
  if (props.single || onlySelected.value || props.disabled || loading.value) return
  if (!page.value && !next.value) return toggleMembers(part.subtree)

  const current = ++generation
  loading.value = true
  failed.value = overLimit.value = false
  try {
    // With a group filter, even a parent heading must stay inside that exact filter.
    const target = group.value >= 0 ? group.value : part.id
    const includeDescendants = group.value < 0 && target > 0
    const data = await addressPage(part.type ?? source.value, providerFilter.value, search.value, limit,
      undefined, target, { bulk: true, includeDescendants })
    if (current !== generation || props.single || props.disabled) return
    if (data.next_before) {
      overLimit.value = true
      return
    }
    if (!data.items.length) {
      await reload()
      return
    }
    const complete = new Map(groupMatches.value)
    const keys = data.items.map(keyOf)
    complete.set(part.key, keys)
    if (includeDescendants && data.groups) {
      const nested = mailboxSections(data.items, data.groups, -1, () => '', '')
      for (const child of nested.sections) {
        if (child.parents.includes(part.key)) complete.set(child.key, child.subtree.map(keyOf))
      }
    } else if (group.value > 0) {
      // When filtering to a child, its ancestors cover only the filtered results.
      for (const section of tree.value.sections) complete.set(section.key, keys)
    }
    groupMatches.value = complete
    toggleMembers(data.items)
  } catch { if (current === generation) failed.value = true }
  finally { if (current === generation) loading.value = false }
}
async function reload() {
  clearTimeout(timer)
  const current = ++generation
  loading.value = true
  items.value = []
  failed.value = overLimit.value = false
  try {
    if (onlySelected.value) {
      const resolved = await resolveMailboxes(props.modelValue)
      if (current === generation) {
        reviewDirectory.value = resolved.groups
        items.value = resolved.items
        if (props.single) picked.value = resolved.items[0]
      }
    } else {
      const data = await addressPage(source.value, providerFilter.value, search.value, props.pageSize, cursors[page.value], group.value)
      if (current !== generation) return
      directory.value = data.groups
      if (group.value > 0 && data.groups && !tree.value.filters.some(option => option.value === group.value)) {
        group.value = -1
        return
      }
      items.value = data.items
      const visibleSelection = props.single && data.items.find(item => keyOf(item) === singleKey.value)
      if (visibleSelection) picked.value = visibleSelection
      next.value = data.next_before || undefined
    }
  } catch { if (current === generation) failed.value = true }
  finally { if (current === generation) loading.value = false }
}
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
watch([source, provider, group, search], () => { groupMatches.value = new Map() })
watch([keyword, page, source, provider, onlySelected, group], () => closed.value.clear())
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
    // A late group request must not overwrite a mode change or undo.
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
