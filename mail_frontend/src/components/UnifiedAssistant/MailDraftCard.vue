<template>
  <section class="mail-draft-card mt-3 overflow-hidden rounded-xl border border-emerald-200 bg-white" :aria-label="t('mailWriting.draft')">
    <header class="border-b border-gray-100 px-3 py-2 text-xs font-medium text-emerald-800">{{ t('mailWriting.draft') }}</header>
    <h3 class="break-words px-3 pt-3 text-sm font-semibold text-gray-900">{{ draft.subject }}</h3>
    <p class="max-h-80 overflow-y-auto whitespace-pre-wrap break-words px-3 py-3 text-sm leading-6 text-gray-700">{{ draft.body }}</p>
    <footer class="flex flex-wrap gap-2 border-t border-gray-100 px-3 py-2">
      <button type="button" class="rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-700 disabled:opacity-50"
        :disabled="disabled" @click="$emit('apply', draft)">{{ t('mailWriting.useDraft') }}</button>
      <button type="button" class="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-50" @click="copy">{{ t('mailWriting.copy') }}</button>
      <button type="button" class="rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-50" :disabled="disabled"
        @click="$emit('refine', t('mailWriting.shortenPrompt'))">{{ t('mailWriting.shorten') }}</button>
      <button type="button" class="rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-50" :disabled="disabled"
        @click="$emit('refine', t('mailWriting.formalPrompt'))">{{ t('mailWriting.formal') }}</button>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { MailDraft } from '@/services/mailComposeAssistant'
import { showMessage } from '@/utils/message'

const props = defineProps<{ draft: MailDraft; disabled?: boolean }>()
defineEmits<{ apply: [draft: MailDraft]; refine: [prompt: string] }>()
const { t } = useI18n()
async function copy() {
  try {
    await navigator.clipboard.writeText([props.draft.subject, props.draft.body].filter(Boolean).join('\n\n'))
    showMessage(t('mailWriting.copied'), 'success')
  } catch { showMessage(t('mailWriting.copyFailed'), 'error') }
}
</script>
