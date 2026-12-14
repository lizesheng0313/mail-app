<template>
  <section role="dialog" aria-modal="true" :aria-label="t('workflowBrowser.title')"
    class="fixed inset-0 z-[4100] flex items-center justify-center bg-black/20 p-4"
    @click.self="emit('close')" @keydown.esc.stop="emit('close')">
    <div class="w-full max-w-sm rounded-xl bg-white p-5 text-sm shadow-lg">
      <div class="flex items-center justify-between gap-3">
        <h2 class="font-semibold text-gray-900">{{ t('workflowBrowser.local') }}</h2>
        <button type="button" :aria-label="t('common.close')" @click="emit('close')"><XMarkIcon class="h-5 w-5" /></button>
      </div>
      <p role="status" class="my-4 text-gray-600">{{ channel ?? t('common.loading') }}</p>
      <p v-if="channel === ''" role="alert" class="text-amber-700">{{ t('workflowBrowser.unavailable') }}</p>
      <div class="flex justify-end gap-2">
        <button type="button" class="rounded-lg border px-3 py-2" @click="emit('close')">{{ t('common.cancel') }}</button>
        <button type="button" class="rounded-lg bg-primary-600 px-3 py-2 text-white disabled:opacity-50"
          :disabled="!channel || busy" @click="previous ? emit('convert') : emit('bind')">
          {{ previous ? t('workflowBrowser.convert', { count: previous }) : t('workflowBrowser.bind') }}
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { XMarkIcon } from '@heroicons/vue/24/outline'
import { useI18n } from 'vue-i18n'
defineProps<{ busy: boolean; channel?: string; previous: number }>()
const emit = defineEmits<{ close: []; bind: []; convert: [] }>()
const { t } = useI18n()
</script>
