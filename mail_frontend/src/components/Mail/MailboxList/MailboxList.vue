<template>
  <div class="flex h-full min-h-0 flex-col">
    <!-- 标题栏 -->
    <div class="mail-list-header shrink-0 border-b border-gray-200 pb-3 mb-3">
      <div class="flex min-h-8 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div class="min-w-0">
          <h2 class="truncate text-base font-semibold text-black">{{ resolvedTitle }}</h2>
        </div>
        <div class="flex min-h-8 min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
          <slot name="header-actions"></slot>

          <MailAction v-if="!hideDefaultBatchAction && !hideBatchMode && mailboxes.length > 0"
            :label="batchSelection.isBatchMode.value ? t('mailToolbar.exitBatch') : (batchActionText || t('mail.batchAction'))"
            :icon="batchSelection.isBatchMode.value ? XMarkIcon : QueueListIcon" data-guide="batch"
            :active="batchSelection.isBatchMode.value" @click="toggleBatchMode" />
        </div>
      </div>
      <p v-if="subtitle" class="mt-1 text-xs text-gray-500">{{ subtitle }}</p>
    </div>

    <div v-if="searchable" class="shrink-0 pb-2">
      <div class="relative flex items-center">
        <svg class="absolute left-2.5 w-3.5 h-3.5 text-gray-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
        </svg>
        <input
          v-model="searchText"
          type="text"
          :placeholder="resolvedSearchPlaceholder"
          class="w-full pl-8 pr-8 py-1.5 text-sm border border-gray-200 rounded-lg outline-none focus:border-primary-400 focus:ring-1 focus:ring-primary-100 transition-colors"
          @input="handleSearch"
          @keyup.escape="clearSearch"
        />
        <button
          v-if="searchText"
          @click="clearSearch"
          class="absolute right-2 text-gray-400 hover:text-gray-600"
        >
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
          </svg>
        </button>
      </div>
    </div>
    
    <!-- 邮箱列表 -->
    <div class="min-h-0 flex-1 overflow-y-auto scrollbar-stable space-y-2">
      <GroupSections v-if="groupType" :key="groupType" ref="groupSections" :type="groupType" :rows="mailboxes"
        :batch="batchSelection.isBatchMode.value" :selection="batchSelection.selectedIds.value" :filter="groupFilter"
        @filter="emit('group-filter', $event)" @moved="batchSelection.cancelBatchMode()" @batch-toggle="toggleBatchMode">
        <template #default="{ items }">
          <slot name="content" :mailboxes="items" :selectedId="selectedId" :batchMode="batchSelection.isBatchMode.value"
            :selectedIds="batchSelection.selectedIds.value" :toggleSelection="batchSelection.toggleSelection" :onSelect="handleSelect" />
        </template>
      </GroupSections>
      <slot v-else
        name="content"
        :mailboxes="mailboxes"
        :selectedId="selectedId"
        :batchMode="batchSelection.isBatchMode.value"
        :selectedIds="batchSelection.selectedIds.value"
        :toggleSelection="batchSelection.toggleSelection"
        :onSelect="handleSelect"
      ></slot>
      
      <!-- 空状态 -->
      <div
        v-if="mailboxes.length === 0"
        class="flex h-full flex-col items-center justify-center p-8 text-center text-gray-400"
      >
        <slot name="empty">
          <svg class="w-16 h-16 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 4.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path>
          </svg>
          <p class="text-sm">{{ resolvedEmptyText }}</p>
        </slot>
      </div>
    </div>
    
    <!-- 分页 -->
    <div
      v-if="showPagination"
      class="mail-list-pagination shrink-0 mt-4"
    >
      <slot name="pagination"></slot>
    </div>
    
    <!-- 批量操作工具栏 -->
    <MultiSelectToolbar
      v-if="batchSelection.isBatchMode.value"
      type="mailbox"
      :selectedCount="batchSelection.selectedCount.value"
      :isAllSelected="batchSelection.isAllSelected.value"
      @toggle-all="batchSelection.toggleSelectAll"
      @delete-selected="handleBatchDelete"
      @share-selected="handleBatchShare"
      @copy-selected="handleBatchCopy"
      @clear-selection="batchSelection.cancelBatchMode()"
    />
  </div>
</template>

<script setup lang="ts">
import MailAction from '../MailAction.vue'
import { QueueListIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import { computed, defineAsyncComponent, ref, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useBatchSelection } from '@/composables/useBatchSelection'
import { showMessage } from '@/utils/message'

const MultiSelectToolbar = defineAsyncComponent(() => import('@/components/MultiSelectToolbar/index.vue'))
const GroupSections = defineAsyncComponent(() => import('../MailboxGroups/GroupSections.vue'))
const groupSections = ref<{ openMove: (ids: number[]) => void }>()

interface Mailbox {
  id: number
  email: string
  [key: string]: any
}

interface Props {
  groupType?: 'system' | 'hosted' | 'external'
  groupFilter?: number
  title?: string
  subtitle?: string
  mailboxes: Mailbox[]
  selectedId?: number | null
  emptyText?: string
  showPagination?: boolean
  hideBatchMode?: boolean
  hideDefaultBatchAction?: boolean
  searchable?: boolean
  searchKeyword?: string
  searchPlaceholder?: string
  batchActionText?: string
}

const props = withDefaults(defineProps<Props>(), {
  groupFilter: -1,
  title: '',
  subtitle: '',
  selectedId: null,
  emptyText: '',
  showPagination: false,
  hideBatchMode: false,
  hideDefaultBatchAction: false,
  searchable: false,
  searchKeyword: '',
  searchPlaceholder: '',
  batchActionText: ''
})
const { t } = useI18n()
const resolvedTitle = computed(() => props.title || t('mail.myMailbox'))
const resolvedEmptyText = computed(() => props.emptyText || t('mail.noMailbox'))
const resolvedSearchPlaceholder = computed(() => props.searchPlaceholder || t('mail.searchMailboxesPlaceholder'))

const emit = defineEmits<{
  'group-filter': [id: number]
  'select': [mailbox: Mailbox]
  'batch-delete': [ids: number[]]
  'batch-share': [ids: number[]]
  'batch-mode-start': []
  'search': [keyword: string]
}>()

const searchText = ref(props.searchKeyword || '')
let searchTimer: any = null

watch(
  () => props.searchKeyword,
  (value) => {
    searchText.value = value || ''
  }
)

const handleSearch = () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    emit('search', searchText.value.trim())
  }, 400)
}

const clearSearch = () => {
  searchText.value = ''
  emit('search', '')
}

// 批量选择逻辑 - 使用 toRef 保持响应式
const batchSelection = useBatchSelection(toRef(props, 'mailboxes'))

// 选择邮箱
const handleSelect = (mailbox: Mailbox) => {
  if (!batchSelection.isBatchMode.value) {
    emit('select', mailbox)
  }
}

// 开启批量模式
const startBatchMode = () => {
  console.log('🔵 MailboxList - startBatchMode 被调用')
  emit('batch-mode-start')  // 通知父组件，让其他批量模式关闭
  batchSelection.startBatchMode()
  console.log('🔵 批量模式已开启，isBatchMode:', batchSelection.isBatchMode.value)
}

const toggleBatchMode = () => {
  if (batchSelection.isBatchMode.value) {
    batchSelection.cancelBatchMode()
    return
  }
  startBatchMode()
}

// 批量操作
const handleBatchDelete = () => {
  const ids = batchSelection.getSelectedIds()
  console.log('🔴 MailboxList基础组件 - handleBatchDelete 被调用')
  console.log('🔴 当前批量模式:', batchSelection.isBatchMode.value)
  console.log('🔴 选中的ids:', ids)
  console.log('🔴 选中数量:', ids.length)
  if (ids.length === 0) {
    console.warn('⚠️ MailboxList基础组件 - 没有选中任何项')
    return
  }
  console.log('🔴 准备触发 batch-delete 事件，ids:', ids)
  emit('batch-delete', ids)
  // 不要清空选中项，保持选中状态直到删除完成
}

// 批量分享
const handleBatchShare = () => {
  const ids = batchSelection.getSelectedIds()
  console.log('🔴 MailboxList基础组件 - handleBatchShare 被调用')
  console.log('🔴 选中的ids:', ids)
  if (ids.length === 0) {
    console.warn('⚠️ MailboxList基础组件 - 没有选中任何项')
    return
  }
  console.log('🔴 准备触发 batch-share 事件，ids:', ids)
  emit('batch-share', ids)
}

const handleBatchCopy = async () => {
  const selectedIds = batchSelection.getSelectedIds()
  const selectedEmails = props.mailboxes
    .filter((mailbox) => selectedIds.includes(Number(mailbox.id)))
    .map((mailbox) => String(mailbox.email || '').trim())
    .filter(Boolean)

  if (selectedEmails.length === 0) {
    return
  }

  try {
    await navigator.clipboard.writeText(selectedEmails.join('\n'))
    showMessage(t('mailToolbar.batchCopied', { count: selectedEmails.length }), 'success')
  } catch (error) {
    console.error('批量复制邮箱失败:', error)
    showMessage(t('mail.copyFailed'), 'error')
  }
}

// 暴露取消批量模式方法给父组件
const cancelBatchMode = () => {
  batchSelection.cancelBatchMode()
}

defineExpose({
  moveToGroup: (id: number) => groupSections.value?.openMove([Number(id)]),
  cancelBatchMode,
  toggleBatchMode,
  isBatchMode: batchSelection.isBatchMode,
  selectedIds: batchSelection.selectedIds,
  toggleSelection: batchSelection.toggleSelection
})
</script>

<style scoped>
.mail-list-header {
  container: mailbox-header / inline-size;
}
</style>
