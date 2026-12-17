<template>
  <BaseModal :model-value="Boolean(account)" title="上报问题" size="sm" confirm-text="提交上报" :confirm-loading="submitting" @update:model-value="value => !value && close()" @confirm="submit">
    <div class="space-y-4">
      <label class="block"><span class="mb-2 block text-sm font-medium text-gray-900">问题描述<span class="ml-1 text-xs font-normal text-gray-500">（选填）</span></span><textarea v-model="description" aria-label="问题描述" rows="4" maxlength="1000" :disabled="submitting" class="w-full resize-y rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-100" /></label>
      <div><span class="mb-2 block text-sm font-medium text-gray-900">图片<span class="ml-1 text-xs font-normal text-gray-500">（选填）</span></span><button type="button" :disabled="submitting" class="rounded-md border border-gray-300 px-3 py-2 text-xs text-gray-700 hover:bg-gray-50" @click="fileInput?.click()">＋ 添加图片</button><input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" multiple class="hidden" @change="selectFiles"><div class="mt-2 flex flex-wrap gap-2"><button v-for="(file, index) in files" :key="index" type="button" :disabled="submitting" :aria-label="'移除图片 ' + file.name" class="max-w-full break-all rounded bg-gray-100 px-2 py-1 text-xs text-gray-600" @click="files.splice(index, 1)">{{ file.name }} ×</button></div></div>
      <p v-if="error" role="alert" class="text-sm text-red-600">{{ error }}</p>
    </div>
  </BaseModal>
</template>
<script setup lang="ts">
import { ref, watch } from 'vue'
import BaseModal from '@/components/BaseModal/index.vue'
import { mailboxIssues } from '@/api/mailboxIssues'
import { mailboxEvidence } from '@/services/mailboxIssueEvidence'
const props = defineProps<{ account: any | null }>()
const emit = defineEmits<{ close: []; submitted: [report: any] }>()
const description = ref(''), error = ref(''), requestId = ref('')
const submitting = ref(false), files = ref<File[]>([]), fileInput = ref<HTMLInputElement | null>(null)
let generation = 0
let lastSignature = ''
watch(() => props.account, () => { generation++; description.value = ''; files.value = []; error.value = ''; requestId.value = crypto.randomUUID() }, { immediate: true })
function close() { if (!submitting.value) emit('close') }
function selectFiles(event: Event) {
  const selected = Array.from((event.target as HTMLInputElement).files || [])
  if (files.value.length + selected.length > 3) { error.value = '最多添加 3 张图片'; return }
  if (selected.some(file => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)) { error.value = '仅支持 5 MiB 以内的 PNG、JPEG、WebP 图片'; return }
  files.value.push(...selected); error.value = ''
}
async function submit() {
  if (submitting.value || !props.account) return
  submitting.value = true; error.value = ''
  const current = generation, session = localStorage.getItem('token') || ''
  const evidence = mailboxEvidence(Number(props.account.id) || undefined, props.account.email)
  const signature = JSON.stringify([props.account.id, description.value, evidence?.diagnostic_id, evidence?.client_diagnostic?.operation_id, files.value.map(file => [file.name, file.size, file.lastModified])])
  if (signature !== lastSignature) { lastSignature = signature; requestId.value = crypto.randomUUID() }
  try {
    const result = await mailboxIssues.create({ request_id: requestId.value, mailbox_id: Number(props.account.id) || undefined,
      email: props.account.email, description: description.value.trim(), operation: evidence?.operation || props.account.operation || 'receive',
      ...(evidence?.diagnostic_id ? { diagnostic_id: evidence.diagnostic_id } : {}),
      ...(evidence?.client_diagnostic ? { client_diagnostic: evidence.client_diagnostic } : {}) }, files.value)
    if (current !== generation || session !== (localStorage.getItem('token') || '')) return
    if (result.code !== 0) throw new Error(result.message || '上报失败')
    emit('submitted', result.data)
  } catch (cause: any) {
    if (current === generation && session === (localStorage.getItem('token') || '')) error.value = cause.response?.data?.message || cause.message || '上报失败，请重试'
  } finally { if (current === generation) submitting.value = false }
}
</script>
