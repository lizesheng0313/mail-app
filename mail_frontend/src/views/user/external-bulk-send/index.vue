<template>
  <div class="flex h-full min-h-0 flex-col">
    <div class="flex shrink-0 items-center gap-2 pb-2">
      <button type="button" class="inline-flex h-9 min-w-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 hover:border-primary-300 hover:bg-primary-50"
        :aria-expanded="senderPickerOpen" aria-controls="compose-senders" @click="senderPickerOpen = !senderPickerOpen">
        {{ t('sendEmail.fromMailbox') }}<span class="text-xs text-gray-400">{{ selectedMailboxIds.length ? t('sendEmail.compose.selectedSenderCount', { count: selectedMailboxIds.length }) : t('mailWriting.selectSender') }}</span>
        <span aria-hidden="true">{{ senderPickerOpen ? '⌃' : '⌄' }}</span>
      </button>
    </div>
    <div class="flex min-h-0 flex-1 flex-col gap-2 md:flex-row">
      <div
        v-show="senderPickerOpen"
        id="compose-senders"
        class="h-36 min-h-0 w-full shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-white p-2 md:h-auto md:w-52 lg:w-60"
      >
        <ExternalMailboxList
          ref="externalMailboxListRef"
          :is-send-email-view="true"
          :selected-send-ids="selectedMailboxIds"
          :smtp-accounts="smtpAccounts"
          @select="handleSelectMailbox"
        />
      </div>

      <div
        class="min-h-0 min-w-0 flex-1 overflow-hidden rounded-lg border border-gray-200 bg-white"
      >
        <SendEmailPanel
          ref="sendEmailPanelRef"
          :selected-mailbox-ids="selectedMailboxIds"
          :page-mode="true"
          :owner-id="Number(userStore.user?.id)"
        />
      </div>
      <aside v-show="wide && assistantVisible" ref="assistantHost" class="h-full w-80 min-w-0 shrink-0 overflow-hidden rounded-xl border border-gray-200 bg-white 2xl:w-[360px]" :aria-label="t('mailWriting.write')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useUserStore } from '@/stores/user'
import { assistantDock, assistantVisible } from '@/services/unifiedAssistant'
import { takeMailDraft } from '@/services/mailComposeAssistant'
import ExternalMailboxList from '@/components/Mail/ExternalMailbox/MailboxList.vue'
import SendEmailPanel from '@/components/Mail/SendEmailPanel.vue'
import smtpAccountsAPI from '@/api/smtpAccounts'

const smtpAccounts = ref<any[]>([])
let disposed = false
const { t } = useI18n()
const userStore = useUserStore()
const senderPickerOpen = ref(false)
const assistantHost = ref<HTMLElement>()
const query = window.matchMedia?.('(min-width: 1280px)')
const wide = ref(query?.matches ?? window.innerWidth >= 1280)
const resize = () => { wide.value = query?.matches ?? window.innerWidth >= 1280 }
watch([assistantHost, wide], ([element, enabled]) => {
  if (element && enabled) assistantDock.value = { element, detailOpen: false, context: { mailbox_type: 'external' } }
  else if (assistantDock.value?.element === assistantHost.value) assistantDock.value = null
}, { flush: 'post' })
const selectedMailboxIds = ref<number[]>([])
const sendEmailPanelRef = ref<any>(null)
const externalMailboxListRef = ref<any>(null)

const DRAFT_STORAGE_KEY = 'external-bulk-send-draft'

const handleExternalSmtpStatusUpdated = async () => {
  await loadSmtpAccounts()
  await externalMailboxListRef.value?.loadAccounts?.()
}

const handleSelectMailbox = (mailbox: number | { id?: number | string | null }) => {
  const normalizedId = Number(
    typeof mailbox === 'object' && mailbox !== null ? mailbox.id : mailbox
  )
  if (!Number.isFinite(normalizedId) || normalizedId <= 0) return

  if (selectedMailboxIds.value.includes(normalizedId)) {
    selectedMailboxIds.value = selectedMailboxIds.value.filter((id) => id !== normalizedId)
    return
  }

  selectedMailboxIds.value = [...selectedMailboxIds.value, normalizedId]
}

const loadSmtpAccounts = async () => {
  const owner = userStore.user?.id
  const response = await smtpAccountsAPI.getAccounts()
  if (disposed || owner !== userStore.user?.id) return
  if (response.code === 0) {
    smtpAccounts.value = response.data?.accounts || []
  }
}

const restoreDraft = async () => {
  const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY)
  if (!raw) return

  sessionStorage.removeItem(DRAFT_STORAGE_KEY)

  try {
    const draft = JSON.parse(raw)
    if (draft?.external_mailbox_id) {
      selectedMailboxIds.value = [Number(draft.external_mailbox_id)].filter(
        (id) => Number.isFinite(id) && id > 0
      )
    }

    await nextTick()
    sendEmailPanelRef.value?.loadDraftFromSent?.(draft)
  } catch (error) {
    console.error('恢复发件草稿失败', error)
  }
}

onMounted(async () => {
  const owner = userStore.user?.id
  await restoreDraft()
  if (disposed || owner !== userStore.user?.id) return
  const draft = takeMailDraft(Number(userStore.user?.id))
  if (draft) sendEmailPanelRef.value?.applyAiDraft?.(draft)
  query?.addEventListener('change', resize)
  window.addEventListener('external-smtp-status-updated', handleExternalSmtpStatusUpdated)
  void loadSmtpAccounts().catch(() => {})
  void externalMailboxListRef.value?.loadAccounts?.()?.catch(() => {})
})

onBeforeUnmount(() => {
  disposed = true
  query?.removeEventListener('change', resize)
  if (assistantDock.value?.element === assistantHost.value) assistantDock.value = null
  window.removeEventListener('external-smtp-status-updated', handleExternalSmtpStatusUpdated)
})
</script>
