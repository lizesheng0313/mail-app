<template>
  <EmailList :title="t('mailSpam.title')" :emails="emails" :selected-id="selectedId" :searchable="true" :auto-refresh="false" :allow-batch="false" :show-pagination="true" @select="emit('select',$event)" @search="search = $event; page = 1; load()">
    <template #title-extra><button type="button" class="ml-2 rounded-lg px-2 py-1 text-xs text-primary-700 hover:bg-primary-50" @click="emit('back')">{{ t('mail.inbox') }}</button></template>
    <template #actions><button type="button" class="text-xs text-gray-500" :disabled="loading" @click="load">{{ t('mailSpam.refresh') }}</button></template>
    <template #content="{ emails: rows, onSelect }">
      <div v-for="email in rows" :key="email.id" class="rounded-lg p-3" :class="selectedId === email.id ? 'bg-primary-100' : 'bg-gray-50'">
        <button type="button" class="block w-full min-w-0 text-left" @click="onSelect(email)"><span class="block truncate text-sm text-gray-900" :class="{ 'font-semibold': !email.is_read }">{{ email.subject || t('emailItem.noSubject') }}</span><span class="mt-1 block truncate text-xs text-gray-500">{{ email.from_addr }}</span></button>
        <button type="button" class="mt-2 rounded-md px-2 py-1 text-xs text-primary-700 hover:bg-primary-50" :disabled="moving === email.id" @click.stop="restore(email)">{{ t('mailSpam.notSpam') }}</button>
      </div>

    </template>
<template #empty><p v-if="loading" role="status">{{ t('common.loading') }}</p><p v-else-if="error" role="alert" class="text-red-600">{{ error }}</p><p v-else>{{ t('mail.noEmails') }}</p></template>
    <template #pagination><p v-if="error && emails.length" role="alert" class="mb-2 text-xs text-red-600">{{ error }}</p><Pagination :current-page="page" :total-pages="pages" :total="total" @page-change="page = $event; load()" /></template>
  </EmailList>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import EmailList from './EmailList/EmailList.vue'
import Pagination from '@/components/Pagination/index.vue'
import { emailAPI } from '@/api/email'
import { subscribeRealtime } from '@/services/realtimeClient'

const props = defineProps<{ type: string; mailboxId?: number | null; guestToken?: string; selectedId?: number | null }>()
const emit = defineEmits<{ select: [email: any]; back: []; changed: [email: any] }>()
const { t } = useI18n()
const emails = ref<any[]>([]), page = ref(1), pages = ref(1), total = ref(0), search = ref(''), loading = ref(false), error = ref(''), moving = ref<number | null>(null)
let generation = 0, disposed = false
const failure = (cause: any) => cause?.response?.data?.detail || cause?.message || t('common.operationFailed')
async function load() {
  const current = ++generation; loading.value = true; error.value = ''
  try {
    const response: any = await emailAPI.getSpam({ type: props.type, mailbox_id: props.mailboxId || undefined, page: page.value, page_size: 20, search: search.value || undefined },props.guestToken || '')
    if (current !== generation || disposed) return
    if (response.code !== 0) throw new Error(response.message)
    emails.value = response.data.emails || []; total.value = response.data.pagination?.total || 0; pages.value = response.data.pagination?.total_pages || 1
    if (page.value > pages.value) { page.value = pages.value; void load() }
  } catch (cause) { if (current === generation) error.value = failure(cause) } finally { if (current === generation) loading.value = false }
}
async function restore(email: any) {
  if (moving.value) return
  moving.value = email.id
  const scope = JSON.stringify([props.type,props.mailboxId,props.guestToken])
  try {
    const response: any = await emailAPI.classifySpam(email.id,{ type: props.type, mailbox_id: email.mailbox_id, is_spam: false },props.guestToken || '')
    if (response.code !== 0) throw new Error(response.message)
    if (disposed || scope !== JSON.stringify([props.type,props.mailboxId,props.guestToken])) return
    emit('changed',email); await load()
  } catch (cause) { if (!disposed && scope === JSON.stringify([props.type,props.mailboxId,props.guestToken])) error.value = failure(cause) } finally { moving.value = null }
}
watch(() => [props.type,props.mailboxId,props.guestToken],() => { page.value = 1; emails.value = []; void load() },{ immediate: true })
const unsubscribe = subscribeRealtime(['mail_changed'],() => load())
onBeforeUnmount(() => { disposed = true; generation++; unsubscribe() })
defineExpose({ load })
</script>
