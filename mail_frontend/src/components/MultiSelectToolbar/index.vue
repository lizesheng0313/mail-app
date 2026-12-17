<template>
  <Teleport to="body">
    <div
      class="fixed bottom-5 left-1/2 z-[10050] w-max max-w-[calc(100vw-1rem)] -translate-x-1/2"
    >
      <div class="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-gray-200 bg-white/95 px-3 py-2 shadow-[0_10px_30px_rgba(15,23,42,0.12)] backdrop-blur-sm">
        <div class="flex items-center gap-2 pr-2">
          <div class="flex h-6 w-6 items-center justify-center rounded-full bg-primary-100">
            <svg class="h-3.5 w-3.5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
            </svg>
          </div>
          <span class="text-sm font-medium text-black whitespace-nowrap">
            {{ selectedSummary }}
          </span>
        </div>
        <div class="h-6 w-px bg-gray-200"></div>
        <div class="flex items-center gap-1">
          <MailAction :icon="isAllSelected ? MinusCircleIcon : CheckCircleIcon" tone="muted"
            :label="t(isAllSelected ? 'mailToolbar.deselectAll' : 'mailToolbar.selectCurrentList')" @click="$emit('toggle-all')" />
          <template v-if="type === 'mailbox'">
            <MailAction :icon="ShareIcon" :label="t('mailToolbar.batchShare')" :disabled="loading || !selectedCount" @click="$emit('share-selected')" />
            <MailAction :icon="ClipboardDocumentIcon" tone="muted" :label="t('mailToolbar.batchCopy')" :disabled="loading || !selectedCount" @click="$emit('copy-selected')" />
          </template>
          <MailAction :icon="loading ? ArrowPathIcon : TrashIcon" tone="danger" :label="t(loading ? 'mailToolbar.deleting' : 'mailToolbar.batchDelete')"
            :disabled="loading || !selectedCount" @click="$emit('delete-selected')" />
          <MailAction :icon="XMarkIcon" tone="muted" :label="t('mailToolbar.exitBatch')" @click="$emit('clear-selection')" />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import MailAction from '@/components/Mail/MailAction.vue'
import { CheckCircleIcon, MinusCircleIcon, ShareIcon, ClipboardDocumentIcon, TrashIcon, XMarkIcon, ArrowPathIcon } from '@heroicons/vue/24/outline'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{
  selectedCount: number
  isAllSelected: boolean
  type: 'mailbox' | 'email'
  loading?: boolean
  position?: 'mailbox' | 'email' | 'center'
}>()

defineEmits<{
  'toggle-all': []
  'delete-selected': []
  'share-selected': []
  'copy-selected': []
  'clear-selection': []
}>()

const selectedSummary = computed(() => (
  props.type === 'mailbox'
    ? t('mailToolbar.selectedMailboxes', { count: props.selectedCount })
    : t('mailToolbar.selectedEmails', { count: props.selectedCount })
))
</script>
