<template>
  <button type="button" :disabled="busy" :aria-busy="busy" @click="reset"
    class="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-black transition-colors hover:bg-gray-100 disabled:opacity-50">
    <ArrowPathIcon v-if="busy" class="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
    <BookOpenIcon v-else class="h-4 w-4 shrink-0" aria-hidden="true" />
    {{ t('workspaceGuide.reset') }}
  </button>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ArrowPathIcon, BookOpenIcon } from '@heroicons/vue/24/outline'
import { useI18n } from 'vue-i18n'
import { showMessage } from '@/utils/message'
import { resetGuides } from './progress'
import type { GuidePage } from './steps'

const props = defineProps<{ userId: number; page?: GuidePage | null }>()
const emit = defineEmits<{ reset: [] }>()
const { t } = useI18n()
const busy = ref(false)

async function reset() {
  if (busy.value) return
  busy.value = true
  const { userId, page } = props
  try {
    await resetGuides(userId, page)
    if (props.userId !== userId || props.page !== page) return
    emit('reset')
    if (!page) showMessage(t('workspaceGuide.resetDone'), 'success')
  } catch {
    if (props.userId === userId) showMessage(t('common.operationFailed'), 'error')
  } finally {
    busy.value = false
  }
}
</script>
