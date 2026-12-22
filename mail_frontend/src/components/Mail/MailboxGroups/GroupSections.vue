<template>
  <div class="space-y-1.5">
    <div class="sticky top-0 z-10 flex flex-wrap items-center gap-1 bg-white pb-1 text-xs">
      <CustomSelect v-if="(groups.length || filter >= 0) && !batch" class="min-w-24 flex-1" size="compact" :model-value="filter"
        :aria-label="t('mailGroups.filter')" :options="filters" @change="chooseFilter(Number($event))" />
      <MailAction v-if="batch" :icon="FolderArrowDownIcon" :label="t('mailGroups.move')" :disabled="!selection.length"
        @click="openMove(selection)" />
      <MailAction v-else :icon="FolderPlusIcon" :label="t('mailGroups.create')" data-guide="createGroup" @click="openGroup('create')" />
      <MailAction v-if="type === 'external'" :icon="batch ? XMarkIcon : QueueListIcon" :active="batch" data-guide="batch"
        :label="t(batch ? 'mailToolbar.exitBatch' : 'mail.batchAction')" @click="emit('batchToggle')" />
      <MailAction v-if="failed" :icon="ArrowPathIcon" :label="t('common.retry')" tone="danger" @click="load" />
    </div>
    <slot v-if="!groups.length || failed" :items="rows" />
    <template v-else>
      <section v-for="part in sections" :key="part.id" class="space-y-1.5" :aria-label="part.path"
        :style="{ paddingInlineStart: Math.min(part.parents.length, 4) * 12 + 'px' }">
        <div class="group-heading flex items-center rounded-md hover:bg-slate-50"
          :data-guide="part.id && !batch ? 'manage' : undefined">
          <button type="button" class="flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-2 text-left text-xs font-medium text-slate-700"
            :disabled="batch" :aria-expanded="batch || !closed.has(part.id)" @click="toggle(part.id)">
            <ChevronRightIcon class="h-3.5 w-3.5 shrink-0 text-gray-400" :class="{ 'rotate-90': batch || !closed.has(part.id) }" />
            <FolderIcon class="h-4 w-4 shrink-0" :class="part.id ? 'text-primary-600' : 'text-gray-400'" />
            <span class="truncate" :title="part.path">{{ part.name }}</span><span class="text-gray-500">{{ part.count }}</span>
          </button>
          <div v-if="part.id && !batch" class="group-actions flex shrink-0 transition-opacity">
            <MailAction v-if="!part.parents.length" :icon="FolderPlusIcon" :label="t('mailGroups.createChild') + ' ' + part.name"
              :hint="t('mailGroups.createChild')" :disabled="saving" @click="openGroup('createChild', part)" />
            <MailAction :icon="PencilIcon" tone="muted" :label="t('mailGroups.rename') + ' ' + part.name"
              :hint="t('mailGroups.rename')" :disabled="saving" @click="openGroup('rename', part)" />
            <MailAction :icon="TrashIcon" tone="danger" :label="t('mailGroups.delete') + ' ' + part.name"
              :hint="t('mailGroups.delete')" :disabled="saving" @click="openGroup('delete', part)" />
          </div>
        </div>
        <slot v-if="part.items.length && (batch || !closed.has(part.id))" :items="part.items" />
      </section>
    </template>
    <BaseModal v-if="mode" :model-value="true" :mask="false" size="sm" :title="t('mailGroups.' + mode)"
      :show-close="!saving" :show-cancel="!saving" :confirm-loading="saving"
      :confirm-disabled="mode === 'move' ? target === -1 : mode !== 'delete' && !name.trim()" @close="close" @confirm="submit">
      <div v-if="mode === 'move'" class="space-y-3">
        <p class="break-all text-sm text-slate-600">{{ movingEmail || t('mailGroups.choose', { count: moving.length }) }}</p>
        <CustomSelect v-model="target" :aria-label="t('mailGroups.move')" :disabled="saving" :placeholder="t('mailGroups.move')" :options="destinations" size="sm" />
      </div>
      <p v-else-if="mode === 'delete'" class="break-all text-sm">{{ t('mailGroups.remove', { name }) }}</p>
      <form v-else @submit.prevent="submit">
        <div v-if="mode === 'createChild'" class="mb-3 flex items-center gap-2 break-all text-sm text-slate-700">
          <FolderIcon class="h-4 w-4 shrink-0 text-primary-600" />{{ parentName }}
        </div>
        <BaseInput v-model="name" size="sm" maxlength="100" :disabled="saving" :aria-label="t('mailGroups.name')" :placeholder="t('mailGroups.name')" />
      </form>
      <p v-if="error" role="alert" class="mt-2 text-xs text-red-600">{{ error }}</p>
    </BaseModal>
  </div>
</template>
<script setup lang="ts">
import MailAction from '../MailAction.vue'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowPathIcon, ChevronRightIcon, FolderIcon, FolderPlusIcon, FolderArrowDownIcon, PencilIcon, QueueListIcon, TrashIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import BaseModal from '@/components/BaseModal/index.vue'
import BaseInput from '@/components/BaseInput/index.vue'
import CustomSelect from '@/components/CustomSelect/index.vue'
import { showMessage } from '@/utils/message'
import type { AddressSource } from '../MailboxPicker/api'
import { changeGroup, useGroups, type Group } from './groups'

const props = defineProps<{ type: AddressSource; rows: any[]; selection: number[]; batch: boolean; filter: number }>()
const emit = defineEmits<{ filter: [value: number]; moved: []; batchToggle: [] }>()
const { t } = useI18n()
const closed = ref(new Set<number>())
const { groups, tree, members, options, loading, failed, load } = useGroups(() => props.type, () => props.rows.map(row => Number(row.id)), ref(true))
const destinations = computed(() => [{ value: 0, label: t('mailGroups.none') }, ...options.value])
const filters = computed(() => [{ value: -1, label: t('mailGroups.all') }, ...destinations.value])
const created = ref(new Set<number>())
const sections = computed(() => {
  const parts = new Map<number, any[]>()
  const filtered = props.filter === 0 || groups.value.some(group => group.id === props.filter)
  if (filtered && props.filter > 0) parts.set(props.filter, [])
  for (const row of props.rows) {
    const id = filtered ? props.filter : members.value[row.id]?.[0] || 0
    if (!parts.has(id)) parts.set(id, [])
    parts.get(id)!.push(row)
  }
  // Keep new empty groups visible without listing every off-page group on every page.
  const counts = new Map<number, number>()
  for (const group of tree.value) {
    const fresh = !props.batch && created.value.has(group.id) &&
      (!filtered || (props.filter > 0 && group.parent_id === props.filter))
    if (!parts.has(group.id) && !fresh) continue
    const count = parts.get(group.id)?.length ?? 0
    for (const id of [...group.parents, group.id]) counts.set(id, (counts.get(id) ?? 0) + count)
  }
  const result = tree.value
    .filter(group => counts.has(group.id) && (props.batch || !group.parents.some(id => closed.value.has(id))))
    .map(group => ({ ...group, count: counts.get(group.id)!, items: parts.get(group.id) ?? [] }))
  const ungrouped = parts.get(0)
  if (ungrouped) {
    const label = t('mailGroups.none')
    result.push({ id: 0, parent_id: 0, parents: [], name: label, path: label, count: ungrouped.length, items: ungrouped })
  }
  return result
})
function toggle(id: number) {
  if (closed.value.has(id)) closed.value.delete(id)
  else closed.value.add(id)
}
function expand(id: number) {
  closed.value.delete(id)
  for (const parent of tree.value.find(group => group.id === id)?.parents ?? []) closed.value.delete(parent)
}
function chooseFilter(id: number) {
  expand(id)
  emit('filter', id)
}
type GroupAction = 'create' | 'createChild' | 'delete' | 'rename'
const mode = ref<'' | GroupAction | 'move'>('')
const name = ref(''), error = ref(''), saving = ref(false)
const editing = ref(0), target = ref(-1), moving = ref<number[]>([])
const parentName = computed(() => tree.value.find(group => group.id === editing.value)?.path)
const movingEmail = ref('')
// 分组 ID 自增，重命名和成员调整不改变创建顺序。
const latestGroupId = computed(() => groups.value.reduce((latest, group) => Math.max(latest, group.id), -1))
watch(groups, items => {
  if (props.filter > 0 && !items.some(item => item.id === props.filter)) chooseFilter(-1)
  if (mode.value !== 'move' || saving.value) return
  if (target.value === -1) target.value = latestGroupId.value
  else if (target.value > 0 && !items.some(item => item.id === target.value)) target.value = -1
})
watch(() => props.selection.join(','), () => {
  if (moving.value.length) close()
})
function close() { if (!saving.value) { mode.value = ''; error.value = ''; moving.value = [] } }
function openGroup(action: GroupAction, group?: Pick<Group, 'id' | 'name'>) {
  if (saving.value) return
  error.value = ''
  name.value = action === 'createChild' ? '' : group?.name || ''
  editing.value = group?.id || 0
  moving.value = []
  mode.value = action
}
function openMove(ids: number[]) {
  if (saving.value || !ids.length) return
  error.value = ''
  movingEmail.value = ids.length === 1 ? props.rows.find(row => Number(row.id) === ids[0])?.email || '' : ''
  moving.value = [...ids]
  target.value = loading.value || failed.value ? -1 : latestGroupId.value
  mode.value = 'move'
}
async function submit() {
  const action = mode.value
  if (saving.value || !action) return
  saving.value = true; error.value = ''
  try {
    if (action === 'create' || action === 'createChild') {
      if (!name.value.trim()) return
      const parent = action === 'createChild' ? editing.value : 0
      const result = await changeGroup({ operation: 'create', type: props.type, name: name.value.trim(),
        ...(parent ? { parent_id: parent } : {}) })
      created.value.add(result.id)
      if (parent) expand(parent)
      if (props.filter >= 0 && (!parent || props.filter !== parent)) chooseFilter(-1)
    } else if (action === 'rename') {
      if (!name.value.trim()) return
      await changeGroup({ operation: action, type: props.type, name: name.value.trim(), group_id: editing.value })
    } else if (action === 'delete') {
      await changeGroup({ operation: 'delete', type: props.type, group_id: editing.value })
    } else if (action === 'move') {
      if (target.value < 0 || !moving.value.length) return
      await changeGroup({ operation: 'move', group_id: target.value, type: props.type, ids: moving.value })
      expand(target.value)
      showMessage(t('mailGroups.moved', { count: moving.value.length }), 'success')
      emit('moved')
      if (props.filter >= 0) chooseFilter(target.value)
    }
    mode.value = ''; moving.value = []
  } catch (e: any) { error.value = e?.message || t('common.operationFailed') }
  finally { saving.value = false }
}
defineExpose({ openMove })
</script>

<style scoped>
@media (hover: hover) and (pointer: fine) {
  .group-heading:not(:hover):not(:has(:focus-visible)):not([data-guide-active]) .group-actions {
    opacity: 0;
    pointer-events: none;
  }
}
</style>
