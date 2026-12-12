<template>
  <div class="flex min-w-0 flex-col gap-5">
    <section class="rounded-xl border border-gray-200 bg-white p-5 sm:p-6">
      <h1 class="mb-5 text-xl font-semibold text-gray-900">{{ t('trial') }}</h1>
      <form class="mb-5 flex flex-wrap items-end gap-3" @submit.prevent="loadAccounts">
        <label class="min-w-0 flex-1 text-sm text-gray-700">
          {{ t('search') }}
          <input v-model="query" type="search" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2" :aria-label="t('search')" />
        </label>
        <button type="submit" :disabled="loadingAccounts" class="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-50">{{ t('search') }}</button>
      </form>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="min-w-0 text-sm text-gray-700">{{ t('account') }}
          <select v-model="mailboxId" :disabled="loadingAccounts || busy" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2" :aria-label="t('account')">
            <option v-if="accounts.length === 0" :value="0">{{ t('noAccounts') }}</option>
            <option v-for="account in accounts" :key="account.id" :value="account.id">{{ account.email }}</option>
          </select>
        </label>
        <div class="flex flex-wrap items-end gap-2 pb-0.5">
          <span class="rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-700" data-testid="authorization-status">{{ authorizationLabel }}</span>
          <button type="button" :disabled="!mailboxId || busy" class="rounded-lg border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-50" @click="refreshAuthorization">{{ t('refresh') }}</button>
          <button type="button" :disabled="!mailboxId || busy" class="rounded-lg border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-50" @click="authorize">{{ t('authorize') }}</button>
        </div>
        <label class="text-sm text-gray-700">{{ t('folder') }}
          <select v-model="folder" :disabled="busy" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2" :aria-label="t('folder')">
            <option v-for="item in ['inbox', 'junkemail', 'sentitems']" :key="item" :value="item">{{ t(item) }}</option>
          </select>
        </label>
        <label class="text-sm text-gray-700">{{ t('limit') }}
          <select v-model.number="limit" :disabled="busy" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2" :aria-label="t('limit')">
            <option v-for="count in [5, 10, 20]" :key="count" :value="count">{{ count }}</option>
          </select>
        </label>
      </div>
      <div class="mt-5 flex flex-wrap justify-end gap-3">
        <button type="button" :disabled="!mailboxId || busy" class="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-50" @click="read(true)">{{ t('test') }}</button>
        <button type="button" :disabled="!mailboxId || busy" class="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50" @click="read(false)">{{ busy ? t('loading') : t('read') }}</button>
      </div>
      <p v-if="error" class="mt-4 break-words text-sm text-red-600" role="alert">{{ error }}</p>
      <p v-if="notice" class="mt-4 text-sm text-primary-700" role="status">{{ notice }}</p>
    </section>
    <section v-if="hasRead" class="grid min-w-0 gap-4" :class="selected ? 'lg:grid-cols-2' : ''">
      <div class="min-w-0 rounded-xl border border-gray-200 bg-white p-4">
        <h2 class="mb-3 text-sm font-medium text-gray-700">{{ t('total', { count: messages.length }) }}</h2>
        <p v-if="messages.length === 0" class="py-8 text-center text-sm text-gray-500">{{ t('empty') }}</p>
        <button v-for="message in messages" :key="message.id" type="button" class="block w-full min-w-0 rounded-lg p-3 text-left transition-colors hover:bg-gray-50" :class="selected?.id === message.id ? 'bg-primary-50' : ''" @click="selected = message">
          <strong class="block break-words text-sm text-gray-900">{{ message.subject }}</strong>
          <span class="mt-1 block break-all text-xs text-gray-500">{{ message.from_addr }}</span>
          <time class="mt-1 block text-xs text-gray-500">{{ date(message.received_at) }}</time>
          <span v-if="!message.is_read" class="mr-2 text-xs text-primary-600">{{ t('unread') }}</span>
          <span v-if="message.has_attachments" class="text-xs text-gray-500">{{ t('attachment') }}</span>
        </button>
      </div>
      <article v-if="selected" class="min-w-0 rounded-xl border border-gray-200 bg-white p-5">
        <h2 class="break-words text-lg font-semibold text-gray-900">{{ selected.subject }}</h2>
        <dl class="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs text-gray-500">
          <dt>{{ t('from') }}</dt><dd class="break-all">{{ selected.from_addr }}</dd>
          <dt>{{ t('to') }}</dt><dd class="break-all">{{ selected.to_addr }}</dd>
          <dt>{{ t('received') }}</dt><dd>{{ date(selected.received_at) }}</dd>
        </dl>
        <h3 class="mb-3 mt-6 text-sm font-medium text-gray-900">{{ t('preview') }}</h3>
        <p class="whitespace-pre-wrap break-words text-sm leading-7 text-gray-700">{{ selected.preview }}</p>
      </article>
    </section>
    <AuxiliaryBinding :mailbox-id="mailboxId" :mailbox-email="accounts.find(item => item.id === mailboxId)?.email || ''" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import api, { isTauri } from '@/services/api'
import { batchLoginAPI } from '@/api/batchLogin'
import { openExternalAuthUrl } from '@/utils/openExternalAuthUrl'
import { microsoftMessages } from './messages'
import AuxiliaryBinding from './AuxiliaryBinding.vue'

const { t, locale } = useI18n({ useScope: 'local', messages: microsoftMessages, fallbackLocale: 'en' })
type Account = { id: number; email: string; oauth_provider?: string }
type Message = { id: string; subject: string; from_addr: string; to_addr: string; received_at: string; preview: string; is_read: boolean; has_attachments: boolean }
const accounts = ref<Account[]>([]), mailboxId = ref(0), query = ref(''), loadingAccounts = ref(false)
const authorized = ref(false), canTryExisting = ref(false), folder = ref('inbox'), limit = ref(10)
const busy = ref(false), error = ref(''), notice = ref(''), hasRead = ref(false), messages = ref<Message[]>([]), selected = ref<Message | null>(null)
let revision = 0, listRevision = 0, alive = true, popup: Window | null = null, popupMailbox = 0
const authorizationLabel = computed(() => t(authorized.value ? 'authorized' : canTryExisting.value ? 'existing' : 'notAuthorized'))
const base = (id: number) => `/unified-emails/external-mailboxes/${id}/graph`
const apiOrigin = () => new URL(api.defaults.baseURL || window.location.origin, window.location.origin).origin
const date = (value: string) => { const d = new Date(value); return Number.isNaN(d.getTime()) ? value : d.toLocaleString(locale.value) }
const microsoft = (account: Account) => account.oauth_provider === 'microsoft' || /@(outlook\.com|hotmail\.com|live\.com|msn\.com|outlook\.cn)$/i.test(account.email)

async function loadAccounts() {
  const current = ++listRevision
  loadingAccounts.value = true
  try {
    const result: any = await batchLoginAPI.getAccounts(1, 100, { search: query.value.trim(), suppressErrorMessage: true })
    if (!alive || current !== listRevision) return
    if (result.code !== 0) throw new Error(result.message || t('failed'))
    accounts.value = (result.data?.accounts || []).filter(microsoft)
    if (!accounts.value.some(a => a.id === mailboxId.value)) mailboxId.value = accounts.value[0]?.id || 0
  } catch (e) { if (alive && current === listRevision) error.value = e instanceof Error ? e.message : t('failed') }
  finally { if (alive && current === listRevision) loadingAccounts.value = false }
}
async function refreshAuthorization() {
  const id = mailboxId.value, current = revision
  if (!id) return
  try {
    const result: any = await api.get(base(id) + '/status', { suppressErrorMessage: true })
    if (!alive || current !== revision || id !== mailboxId.value) return
    if (result.code !== 0) throw new Error(result.message || t('failed'))
    authorized.value = Boolean(result.data?.authorized)
    canTryExisting.value = Boolean(result.data?.can_try_existing)
  } catch (e) { if (alive && current === revision) error.value = e instanceof Error ? e.message : t('failed') }
}
async function authorize() {
  const id = mailboxId.value, current = revision
  if (!id || busy.value) return
  error.value = ''; notice.value = ''; busy.value = true
  popupMailbox = id
  if (!isTauri()) popup = window.open('about:blank', 'microsoft-graph-authorization', 'popup,width=600,height=760')
  try {
    const result: any = await api.post(base(id) + '/authorize', {}, { suppressErrorMessage: true })
    if (!alive || current !== revision) { popup?.close(); return }
    if (result.code !== 0) throw new Error(result.message || t('failed'))
    const url = new URL(result.data.auth_url)
    if (url.origin !== 'https://login.microsoftonline.com') throw new Error(t('popupFailed'))
    if (popup) popup.location.href = url.href
    else if (isTauri()) await openExternalAuthUrl(url.href)
    else throw new Error(t('popupFailed'))
    notice.value = t('authPending')
  } catch (e) { popup?.close(); if (alive && current === revision) error.value = e instanceof Error ? e.message : t('failed') }
  finally { if (alive && current === revision) busy.value = false }
}
async function read(testOnly: boolean) {
  const id = mailboxId.value, current = revision
  if (!id || busy.value) return
  busy.value = true; error.value = ''; notice.value = ''; messages.value = []; selected.value = null; hasRead.value = false
  try {
    const result: any = await api.post(base(id) + '/test', { folder: folder.value, limit: testOnly ? 1 : limit.value }, { timeout: 40000, suppressErrorMessage: true })
    if (!alive || current !== revision || id !== mailboxId.value) return
    if (result.code !== 0) {
      if (result.data?.authorization_required) { authorized.value = false; canTryExisting.value = false }
      throw new Error(result.message || t('failed'))
    }
    notice.value = testOnly ? t('connected') : ''
    if (!testOnly) { hasRead.value = true; messages.value = result.data.messages || []; selected.value = messages.value[0] || null }
    await refreshAuthorization()
  } catch (e) { if (alive && current === revision) error.value = e instanceof Error ? e.message : t('failed') }
  finally { if (alive && current === revision) busy.value = false }
}
function onAuthorization(event: MessageEvent) {
  if (!alive || popupMailbox !== mailboxId.value || event.origin !== apiOrigin() || !popup || event.source !== popup || event.data?.source !== 'microsoft-graph-callback') return
  if (event.data.success && event.data.mailbox_id === mailboxId.value) {
    notice.value = t('authorized'); error.value = ''; void refreshAuthorization()
  } else if (!event.data.success) { notice.value = ''; error.value = String(event.data.message || t('failed')) }
}
watch(mailboxId, () => { revision++; authorized.value = false; canTryExisting.value = false; busy.value = false; hasRead.value = false; messages.value = []; selected.value = null; error.value = ''; notice.value = ''; void refreshAuthorization() })
onMounted(() => { window.addEventListener('message', onAuthorization); void loadAccounts() })
onBeforeUnmount(() => { alive = false; revision++; listRevision++; window.removeEventListener('message', onAuthorization); popup?.close() })
</script>
