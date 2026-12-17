<template>
  <EmailList :title="t(folder === 'trash' ? 'mailTrash.title' : 'mailSpam.title')" :emails="emails" :selected-id="selectedId" :searchable="true" :auto-refresh="false" :allow-batch="false" :show-pagination="true" @select="emit('select',$event)" @search="search = $event; page = 1; load()">
    <template #notice><p v-if="folder === 'trash'" role="note" class="mb-3 shrink-0 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">{{ t('mailTrash.retentionNotice') }}</p></template>
    <template #actions><MailAction :icon="ArrowPathIcon" tone="muted" :label="t('mailSpam.refresh')" :disabled="loading" @click="load" /></template>
    <template #content="{ emails: rows, onSelect }">
      <div v-for="email in rows" :key="email.id" class="rounded-lg p-3" :class="selectedId === email.id ? 'bg-primary-100' : 'bg-gray-50'">
        <button type="button" class="block w-full min-w-0 text-left" @click="onSelect(email)"><span class="block truncate text-sm text-gray-900" :class="{ 'font-semibold': !email.is_read }">{{ email.subject || t('emailItem.noSubject') }}</span><span class="mt-1 block truncate text-xs text-gray-500">{{ email.from_addr }}</span><span v-if="email.mailbox_email" class="mt-1 block truncate text-xs text-gray-400">{{ email.mailbox_email }}</span></button>
        <div v-if="folder === 'trash'" class="mt-2 flex items-center justify-between gap-2">
          <span class="text-xs text-gray-500">{{ email.deleted_at_ms ? t('folderStatus.deletedAt', { date: new Date(email.deleted_at_ms).toLocaleDateString(locale) }) : t('folderStatus.deletedAtUnknown') }}</span>
          <HoverTooltip :text="t('mailTrash.restore')" placement="left">
            <button type="button" class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-primary-700 transition-colors hover:bg-primary-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 disabled:opacity-50" :aria-label="t('mailTrash.restore')" :disabled="!!moving" @click.stop="requestRestore(email)">
              <svg class="h-4 w-4" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M9 10H4V5m0 5 4-4a8 8 0 1 1-1.4 10" /></svg>
            </button>
          </HoverTooltip>
        </div>
        <div v-else class="mt-2 flex gap-1">
          <MailAction :icon="InboxArrowDownIcon" :label="t('mailSpam.notSpam')" :disabled="moving === email.id" @click.stop="restore(email)" />
          <MailAction :icon="TrashIcon" tone="muted" :label="t('mailTrash.move')" :disabled="moving === email.id" @click.stop="moveToTrash(email)" />
        </div>
      </div>

    </template>
<template #empty><p v-if="loading" role="status">{{ t('common.loading') }}</p><p v-else-if="error" role="alert" class="text-red-600">{{ error }}</p><p v-else>{{ t('mail.noEmails') }}</p></template>
    <template #pagination><p v-if="error && emails.length" role="alert" class="mb-2 text-xs text-red-600">{{ error }}</p><Pagination :current-page="page" :total-pages="pages" :total="total" @page-change="page = $event; load()" /></template>
  </EmailList>
  <ConfirmDialog v-if="pendingRestore" :visible="true" :title="t('mailTrash.restore')" :message="[pendingRestore.email.subject || t('emailItem.noSubject'), pendingRestore.email.mailbox_email].filter(Boolean).join(' · ')" type="info" :confirm-text="t('mailTrash.restore')" :show-warning="false" :loading="!!moving" @confirm="confirmRestore" @cancel="cancelRestore" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import MailAction from './MailAction.vue'
import { ArrowPathIcon, InboxArrowDownIcon, TrashIcon } from '@heroicons/vue/24/outline'
import EmailList from './EmailList/EmailList.vue'
import Pagination from '@/components/Pagination/index.vue'
import HoverTooltip from '@/components/HoverTooltip/index.vue'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import { folderMessages } from './folderMessages'
import { emailAPI } from '@/api/email'
import { trashAPI } from '@/api/mailTrash'
import { subscribeRealtime } from '@/services/realtimeClient'

const props = withDefaults(defineProps<{ type: string; folder?: 'spam' | 'trash'; mailboxId?: number | null; guestToken?: string; selectedId?: number | null }>(), { folder: 'spam' })
const emit = defineEmits<{ select: [email: any]; back: []; changed: [email: any] }>()
const { t, locale } = useI18n({ useScope: 'local', messages: folderMessages, missingWarn: false, fallbackWarn: false })
const emails = ref<any[]>([]), page = ref(1), pages = ref(1), total = ref(0), search = ref(''), loading = ref(false), error = ref(''), moving = ref<number | null>(null)
const pendingRestore = ref<{ email: any; scope: string } | null>(null)
let generation = 0, disposed = false
const failure = (cause: any) => cause?.response?.data?.detail || cause?.message || t('common.operationFailed')
async function load() {
  const current = ++generation; loading.value = true; error.value = ''
  try {
    const response: any = await (props.folder === 'trash' ? trashAPI.getTrash : emailAPI.getSpam)({ type: props.type, mailbox_id: props.mailboxId || undefined, page: page.value, page_size: 20, search: search.value || undefined },props.guestToken || '')
    if (current !== generation || disposed) return
    if (response.code !== 0) throw new Error(response.message)
    emails.value = response.data.emails || []; total.value = response.data.pagination?.total || 0; pages.value = response.data.pagination?.total_pages || 1
    if (page.value > pages.value) { page.value = pages.value; void load() }
  } catch (cause) { if (current === generation) error.value = failure(cause) } finally { if (current === generation) loading.value = false }
}
const currentScope = () => JSON.stringify([props.type,props.folder,props.mailboxId,props.guestToken])
async function change(email: any, action: () => Promise<any>) {
  if (moving.value) return
  moving.value = email.id
  const scope = currentScope()
  try {
    const response: any = await action()
    if (response.code !== 0) throw new Error(response.message)
    if (disposed || scope !== currentScope()) return
    emit('changed',email); await load()
  } catch (cause) { if (!disposed && scope === currentScope()) error.value = failure(cause) } finally { moving.value = null }
}
function restore(email: any) {
  return change(email, () => props.folder === 'trash'
    ? trashAPI.restoreEmail(email.id,{ type: props.type, mailbox_id: email.mailbox_id },props.guestToken || '')
    : emailAPI.classifySpam(email.id,{ type: props.type, mailbox_id: email.mailbox_id, is_spam: false },props.guestToken || ''))
}
function requestRestore(email: any) {
  if (props.folder !== 'trash' || moving.value || pendingRestore.value) return
  pendingRestore.value = { email: { ...email }, scope: currentScope() }
}
function cancelRestore() {
  if (!moving.value) pendingRestore.value = null
}
async function confirmRestore() {
  const pending = pendingRestore.value
  if (!pending || moving.value) return
  if (props.folder !== 'trash' || pending.scope !== currentScope()) {
    pendingRestore.value = null
    return
  }
  await restore(pending.email)
  if (pendingRestore.value === pending) pendingRestore.value = null
}
function moveToTrash(email: any) {
  return change(email, () => emailAPI.deleteEmail(email.id,props.type,props.guestToken || ''))
}
watch(() => [props.type,props.folder,props.mailboxId,props.guestToken],() => { pendingRestore.value = null; page.value = 1; emails.value = []; void load() },{ immediate: true })
const unsubscribe = subscribeRealtime(['mail_changed'],() => load())
onBeforeUnmount(() => { disposed = true; generation++; unsubscribe() })
defineExpose({ load })
</script>
