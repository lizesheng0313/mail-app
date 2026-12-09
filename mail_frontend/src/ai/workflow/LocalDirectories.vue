<template>
  <section class="fixed inset-0 z-[4100] flex items-center justify-center bg-black/20 p-6" role="dialog" aria-modal="true"
           :aria-label="t('workflowCanvas.localDirectories')" @click.self="emit('close')">
    <div class="w-full max-w-lg rounded-xl border border-gray-200 bg-white p-5 shadow-lg">
      <div class="mb-4 flex items-center justify-between gap-4">
        <h2 class="text-sm font-semibold text-gray-900">{{ t('workflowCanvas.localDirectories') }}</h2>
        <button type="button" :aria-label="t('common.close')" @click="emit('close')"><XMarkIcon class="h-5 w-5 text-gray-500" /></button>
      </div>
      <div v-for="directory in directories" :key="directory.id" class="flex items-center gap-3 border-b border-gray-100 py-3">
        <FolderIcon class="h-5 w-5 shrink-0 text-gray-500" />
        <div class="min-w-0 flex-1"><div class="truncate text-sm text-gray-900">{{ directory.name }}</div><div class="break-all text-xs text-gray-500">{{ directory.path }}</div></div>
        <button type="button" :disabled="busy" :aria-label="t('workflowCanvas.removeDirectory')" @click="remove(directory.id)">
          <TrashIcon class="h-4 w-4 text-gray-500" />
        </button>
      </div>
      <p v-if="!directories.length && !busy" class="py-5 text-center text-sm text-gray-500">{{ t('workflowCanvas.noDirectories') }}</p>
      <p v-if="error" role="alert" class="mt-3 text-xs text-red-600">{{ error }}</p>
      <button type="button" :disabled="busy" class="mt-4 rounded-lg bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50"
              @click="choose">{{ t('workflowCanvas.chooseDirectory') }}</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { FolderIcon, TrashIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import { localDirectories, chooseLocalDirectory, removeLocalDirectory } from '@/services/desktopWorkflowFiles'
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const directories = ref<{ id: string; name: string; path: string }[]>([])
const busy = ref(false)
const error = ref('')
async function perform(operation: () => Promise<any>) {
  busy.value = true; error.value = ''
  try { const result = await operation(); if (result) directories.value = result }
  catch (reason: any) { error.value = typeof reason === 'string' ? reason : reason?.message || t('common.operationFailed') }
  finally { busy.value = false }
}
const choose = () => perform(chooseLocalDirectory)
const remove = (id: string) => perform(() => removeLocalDirectory(id))
onMounted(() => perform(localDirectories))
</script>
