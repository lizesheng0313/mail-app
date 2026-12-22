<template>
  <section class="flex h-full min-h-0 flex-col overflow-auto bg-white text-sm text-slate-800" :aria-label="t('mailGroups.details')">
    <header class="mb-4 flex items-center justify-between border-b border-gray-200 pb-3">
      <h2 class="font-semibold text-base">{{ t('mailGroups.details') }}</h2>
      <button type="button" class="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" :aria-label="t('common.close')" @click="emit('close')">
        <XMarkIcon class="h-5 w-5" />
      </button>
    </header>
    <div class="mb-4 flex items-center gap-2">
      <EnvelopeIcon class="h-9 w-9 shrink-0 rounded-lg bg-primary-50 p-2 text-primary-700" />
      <div class="min-w-0 flex-1"><div class="break-all font-medium">{{ record.email }}</div><span class="text-xs text-slate-500">Outlook</span></div>
      <button type="button" class="rounded-md p-1.5 hover:bg-primary-50" :aria-label="t('common.copy') + ' ' + record.email" @click="copy(record.email)">
        <DocumentDuplicateIcon class="h-4 w-4" />
      </button>
    </div>
    <div class="rounded-xl bg-primary-50 p-4">
      <h3 class="mb-2 flex items-center gap-1.5 font-semibold text-primary-800"><ShieldCheckIcon class="h-5 w-5" />{{ t('externalMailbox.auxiliaryLinked') }}</h3>
      <div class="mb-3 flex items-center justify-between gap-2">
        <span class="break-all font-medium">{{ record.address }}</span>
        <button type="button" class="rounded-md p-1.5 text-primary-700 hover:bg-primary-100" :aria-label="t('common.copy') + ' ' + record.address" @click="copy(record.address)">
          <DocumentDuplicateIcon class="h-4 w-4" />
        </button>
      </div>
      <div v-if="record.type" class="flex flex-wrap justify-between gap-2 text-xs"><span class="text-slate-500">{{ t('workflowCanvas.mailboxPicker.type') }}</span>{{ t('developerWebhook.type_' + record.type) }}</div>
      <div v-if="record.bound_at" class="mt-2 flex flex-wrap justify-between gap-2 text-xs"><span class="text-slate-500">{{ t('externalMailbox.auxiliaryLinkedAt') }}</span>{{ formatTimestamp(record.bound_at) }}</div>
    </div>
    <div class="mt-5 border-t border-slate-100 pt-4">
      <h3 class="mb-2 font-medium">{{ t('mailGroups.title') }}</h3>
      <button v-if="failed" type="button" class="text-red-600" @click="load">{{ t('common.retry') }}</button>
      <button v-else type="button" class="flex w-full items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-left hover:border-primary-400"
        :aria-label="t('mailGroups.move')" @click="emit('move', record.id)">
        <FolderIcon class="h-4 w-4 shrink-0 text-primary-600" />
        <span class="flex-1 truncate">{{ loading ? t('common.loading') : current || t('mailGroups.none') }}</span>
        <ChevronDownIcon class="h-4 w-4" />
      </button>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { XMarkIcon, DocumentDuplicateIcon, EnvelopeIcon, FolderIcon, ChevronDownIcon, ShieldCheckIcon } from '@heroicons/vue/24/outline'
import { formatTimestamp } from '@/utils/timeUtils'
import { showMessage } from '@/utils/message'
import { useGroups, type BindingRecord } from './groups'
const { t } = useI18n()
const props = defineProps<{ record: BindingRecord }>()
const emit = defineEmits<{ close: []; move: [id: number] }>()
const { options, members, loading, failed, load } = useGroups(() => 'external', () => [props.record.id], ref(true))
const current = computed(() => options.value.filter(g => members.value[props.record.id]?.includes(g.value)).map(g => g.label).join(' · '))
async function copy(value: string) {
  try { await navigator.clipboard.writeText(value); showMessage(t('mail.copied'), 'success') }
  catch { showMessage(t('common.copyFailed'), 'error') }
}
</script>
