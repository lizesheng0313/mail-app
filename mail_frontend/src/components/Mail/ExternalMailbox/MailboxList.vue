<template>
  <MailboxList
    ref="mailboxListRef"
    :title="isSendEmailView ? t('sendEmail.fromMailbox') : t('home.externalMailbox')"
    :subtitle="isSendEmailView ? sendViewSubtitle : ''"
    :mailboxes="displayAccounts"
    :group-type="groupEnabled && !isSendEmailView ? 'external' : undefined"
    :group-filter="groupFilter"
    @group-filter="filterAccounts"
    :selectedId="activeMailboxId ?? selectedId"
    :showPagination="true"
    :hideBatchMode="isSendEmailView"
    :hide-default-batch-action="!isSendEmailView"
    :searchable="true"
    :search-keyword="searchKeyword"
    :search-placeholder="groupEnabled && !isSendEmailView ? t('mailGroups.search') : undefined"
    @select="$emit('select', $event)"
    @batch-delete="handleBatchDelete"
    @batch-share="handleBatchShare"
    @batch-mode-start="$emit('batch-mode-start')"
    @search="handleSearch"
  >
    <template #header-actions>
      <slot name="header-actions"></slot>
      <div v-if="!isSendEmailView" class="relative">
        <MailAction :icon="EllipsisHorizontalIcon" :label="t('externalMailbox.moreActions')" data-guide="more"
          :aria-expanded="showHeaderActionMenu" :active="showHeaderActionMenu" @click.stop="toggleHeaderActionMenu" />
        <div
          v-if="showHeaderActionMenu"
          class="absolute right-0 top-full z-20 mt-2 min-w-[160px] overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg"
          @click.stop
        >
          <button
            v-if="props.fetchingAll"
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
            @click.stop="emit('refresh-progress')"
          >
            <BaseIcon name="refresh" size="sm" />
            {{ t('externalMailbox.refreshHistoryProgress') }}
          </button>
          <button
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="!props.fetchingAll && fetchingAllDisabled"
            :title="props.fetchingAll ? historyFetchLabel : t('home.fetchAll')"
            @click.stop="handleFetchAllAction"
          >
            <BaseIcon
              :name="props.fetchingAll ? 'stop' : 'refresh'"
              size="sm"
              :class="props.fetchingAll ? 'shrink-0 text-red-500' : 'shrink-0'"
            />
            <span v-if="props.fetchingAll" class="flex min-w-0 flex-col leading-tight">
              <span class="font-medium text-gray-800">{{ t('externalMailbox.stopHistoryFetch') }}</span>
              <span class="mt-0.5 whitespace-nowrap text-xs text-gray-500">{{ historyFetchProgressText }}</span>
            </span>
            <span v-else>{{ t('home.fetchAll') }}</span>
          </button>
          <button
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="exporting || totalAccounts === 0"
            @click.stop="handleExportAccounts"
          >
            <BaseIcon name="download" size="sm" />
            {{ exporting ? t('externalMailbox.exporting') : t('externalMailbox.exportPasswords') }}
          </button>
          <button v-if="!groupEnabled"
            type="button"
            class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="totalAccounts === 0"
            @click.stop="toggleBatchActionMode"
          >
            <BaseIcon name="list" size="sm" />
            {{ isBatchModeActive ? t('mailToolbar.exitBatch') : t('mail.batchAction') }}
          </button>
        </div>
      </div>
    </template>
    <template #pagination>
      <Pagination
        :current-page="currentPage"
        :total-pages="totalPages"
        :total="totalAccounts"
        @page-change="loadAccounts"
      />
    </template>
    <template
      #content="{ mailboxes, selectedId, batchMode, selectedIds, toggleSelection, onSelect }"
    >
      <MailboxCard
        v-for="account in mailboxes"
        :key="account.id"
        :batch-mode="batchMode"
        :checked="selectedIds.includes(toAccountId(account))"
        :card-class="[
          getSendItemClass(account, selectedId, batchMode, selectedIds),
          isSendEmailView && !hasSendCapability(account) ? 'cursor-not-allowed' : 'cursor-pointer'
        ]"
        @click="handleItemClick(account, batchMode, toggleSelection, onSelect)"
        @toggle-check="toggleSelection(toAccountId(account))"
      >
        <template #leading>
          <div
            v-if="!batchMode && isSendEmailView"
            class="mr-2 flex h-5 w-5 flex-shrink-0 items-center justify-center"
          >
            <svg
              v-if="(selectedSendIds || []).map(toNumberId).includes(toAccountId(account)) && hasSendCapability(account)"
              class="h-5 w-5 text-primary-600"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <div
              v-else
              class="h-4 w-4 rounded-full border-2"
              :class="hasSendCapability(account) ? 'border-gray-300' : 'border-gray-200'"
            ></div>
          </div>
        </template>
        <div class="flex items-center gap-2 min-w-0">
          <span
            v-if="isSendEmailView ? hasSendCapability(account) : account.status === 'active'"
            class="w-2 h-2 rounded-full flex-shrink-0 bg-green-500"
            :title="t('externalMailbox.online')"
          ></span>
          <span
            v-else-if="isSendEmailView && !hasSendCapability(account)"
            class="w-2 h-2 rounded-full flex-shrink-0 bg-gray-400"
            :title="account.smtp_error || '未配置 SMTP，不可选'"
          ></span>
          <span
            v-else-if="account.status === 'failed'"
            class="w-2 h-2 rounded-full flex-shrink-0 bg-red-500"
            :title="`${t('externalMailbox.connectionFailed')}${account.error_message ? `: ${mailboxConnectionMessage(account.error_message)}` : ''}`"
          ></span>
          <span
            v-else
            class="w-2 h-2 rounded-full flex-shrink-0 bg-gray-400"
            :title="t('externalMailbox.disabled')"
          ></span>
          <div class="min-w-0 max-w-full text-left">
            <code
              :title="account.email"
              class="block text-sm truncate"
              :class="[
                account.status === 'failed' ? 'text-red-600' : 'text-black',
                isSendEmailView && !hasSendCapability(account) ? 'text-slate-400' : ''
              ]"
            >
              {{ account.email }}
            </code>
          </div>
          <span v-if="account.protocol === 'graph'" class="shrink-0 rounded bg-primary-50 px-1.5 py-0.5 text-[10px] font-medium text-primary-700">Graph</span>
        </div>
        <p
          v-if="isSendEmailView && !hasSendCapability(account)"
          class="mt-1 text-xs text-slate-400"
        >
          {{ account.smtp_error || '未配置 SMTP，不可选' }}
        </p>
        <p
          v-if="!isSendEmailView || hasMailboxError(account)"
          class="text-xs mt-1"
          :class="account.status === 'failed' ? 'text-red-500' : 'text-gray-600'"
        >
          <span v-if="hasMailboxError(account)">
            {{ mailboxConnectionMessage(account.error_message) }}
            <button v-if="!isSendEmailView" type="button" class="mt-1.5 block text-xs font-medium text-primary-600 hover:text-primary-700" @click.stop="openIssueReport(account)">{{ reportedMailboxes[account.id] ? '已上报 · 查看详情' : '上报问题' }}</button>
          </span>
          <span v-else>
            {{ getUpdatedText(account) }}
          </span>
        </p>
        <div v-if="!isSendEmailView && account.auxiliary_binding?.address" class="mt-1 flex min-w-0 items-center gap-1 text-xs text-primary-700">
          <button type="button" class="flex min-w-0 flex-1 items-center gap-1 rounded py-1 text-left hover:text-primary-900 hover:underline"
            :title="t('externalMailbox.auxiliaryLinked') + ' · ' + account.auxiliary_binding.address + ' · ' + formatDate(account.auxiliary_binding.bound_at)"
            :aria-label="t('externalMailbox.auxiliaryLinked') + ' ' + account.auxiliary_binding.address"
            @click.stop="showBinding(account)">
            <ShieldCheckIcon class="h-4 w-4 shrink-0" /><span class="shrink-0 font-medium">{{ t('mailGroups.linked') }}</span>
            <span class="truncate">{{ account.auxiliary_binding.address }}</span>
          </button>
          <button type="button" class="rounded p-1 hover:bg-primary-100"
            :title="t('externalMailbox.copyMailbox')" :aria-label="t('common.copy') + ' ' + account.auxiliary_binding.address"
            @click.stop="handleCopyEmail(account.auxiliary_binding.address)">
            <BaseIcon name="copy" size="sm" class="shrink-0" />
          </button>
        </div>
        <MailboxTags
          v-if="!isSendEmailView && toAccountId(account) in tagsData"
          :mailbox-id="toAccountId(account)"
          mailbox-type="external"
          :editable="true"
          :max-display="3"
          :initial-sites="tagsData[toAccountId(account)]?.sites || []"
          :initial-tags="tagsData[toAccountId(account)]?.tags || []"
        />
        <template v-if="!isSendEmailView" #actions>
          <div
            class="relative"
            @mouseenter="handleActionMenuEnter(toAccountId(account), $event)"
            @mouseleave="handleActionMenuLeave(toAccountId(account))"
          >
            <button
              type="button"
              class="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-white hover:text-gray-700"
              :title="t('externalMailbox.moreActions')"
              @click.stop="openActionMenu(toAccountId(account), $event)"
            >
              <BaseIcon name="more" size="sm" />
            </button>
            <div
              v-if="openMenuId === toAccountId(account)"
              :class="[
                'absolute right-0 z-20 min-w-[128px] overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg',
                openMenuPlacement === 'up' ? 'bottom-full' : 'top-full'
              ]"
              @click.stop
            >
              <button v-if="groupEnabled" type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
                @click.stop="closeActionMenu(); mailboxListRef?.moveToGroup(account.id)">
                <FolderArrowDownIcon class="h-4 w-4" />{{ t('mailGroups.move') }}
              </button>
              <button v-if="account.protocol === 'graph'" type="button"
                class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
                @click.stop="closeActionMenu(); emit('oauth-reauthorize', account)">
                {{ t('batchAdd.graphAuthorize') }}
              </button>
              <button v-if="!isSendEmailView && isMicrosoft(account) && !account.auxiliary_binding?.address" type="button"
                class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
                @click.stop="openAuxiliary(account)">
                <ShieldCheckIcon class="h-4 w-4 shrink-0" />
                {{ t('automationWorkflows.auxiliary') }}
              </button>
              <button
                type="button"
                class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50"
                @click.stop="handleCopyEmail(account.email)"
              >
                <BaseIcon name="copy" size="sm" />
                {{ t('externalMailbox.copyMailbox') }}
              </button>
              <button
                type="button"
                class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50"
                @click.stop="handleShareAction(account)"
              >
                <BaseIcon name="share" size="sm" />
                {{ t('externalMailbox.shareMailbox') }}
              </button>
              <button
                type="button"
                class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-600 transition-colors hover:bg-red-50"
                @click.stop="handleDeleteAction(toAccountId(account))"
              >
                <BaseIcon name="delete" size="sm" />
                {{ t('externalMailbox.deleteAccount') }}
              </button>
            </div>
          </div>
        </template>
      </MailboxCard>
    </template>
  </MailboxList>

  <AuxiliaryTask v-if="auxiliaryPrimary" :primary="auxiliaryPrimary" @close="auxiliaryPrimary = null" />
  <ConfirmDialog
    :visible="showConfirm"
    :mask="false"
    :title="isDeleting.batch ? t('externalMailbox.batchDeleteTitle') : t('externalMailbox.deleteTitle')"
    :message="isDeleting.batch ? t('externalMailbox.deleteBatchMessage', { count: pendingDeleteCount }) : t('externalMailbox.deleteSingleMessage')"
    :loading="deleting"
    @confirm="confirmDelete"
    @cancel="closeDeleteConfirm"
  />
  <IssueReportDialog v-if="issueAccount" :account="issueAccount" @close="issueAccount = null" @submitted="handleIssueSubmitted" />
  <IssueBaseModal v-if="showIssueHistory" v-model="showIssueHistory" title="我的上报" size="lg" :show-footer="false"><IssueReportsContent :initial-report-id="initialIssueId" /></IssueBaseModal>
</template>

<script setup lang="ts">
import MailAction from '../MailAction.vue'
import { EllipsisHorizontalIcon } from '@heroicons/vue/24/outline'
import { useRoute } from 'vue-router'
import { wrapMailboxInvoke } from '@/services/mailboxIssueEvidence'
import { watch } from 'vue'

import { invokeDesktopMailboxFetch } from '@/services/mailboxCollection'
import { getDesktopRuntimeProxy } from '@/services/desktopMailboxCache'
import { ref, computed, defineAsyncComponent, onMounted, onBeforeUnmount } from 'vue'
import { FolderArrowDownIcon, ShieldCheckIcon } from '@heroicons/vue/24/outline'
import type { BindingRecord } from '../MailboxGroups/groups'
import { useI18n } from 'vue-i18n'
import MailboxList from '@/components/Mail/MailboxList/MailboxList.vue'
import MailboxCard from '@/components/Mail/MailboxList/MailboxCard.vue'
import Pagination from '@/components/Pagination/index.vue'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import BaseIcon from '@/components/BaseIcon/index.vue'
const MailboxTags = defineAsyncComponent(() => import('@/components/MailboxTags/index.vue'))
import { batchLoginAPI } from '@/api/batchLogin'
import { unifiedAPI } from '@/api/unified'
import { mailboxTagsAPI } from '@/api/mailboxTags'
import { showMessage } from '@/utils/message'
import { isOutlookImapDisconnected, mailboxConnectionMessage, normalizeOAuthRecoveryErrorMessage } from '@/utils/oauthRecovery'
import { formatTimestamp } from '@/utils/timeUtils'
import { isTauri, getServerUrl } from '@/services/api'
import { isAndroidApp } from '@/services/clientPlatform'
import { buildNativeSmtpAccountMap } from '@/services/nativeMail'
import { runDesktopOAuthMailboxAction } from '@/services/desktopOAuthMailbox'
import { normalizeSmtpEmail } from '@/utils/smtpCapability'
import {
  runExternalMailboxWithRelayFallback,
} from '@/utils/externalMailboxRelay'

const props = defineProps<{
  groupEnabled?: boolean
  isSendEmailView?: boolean
  activeMailboxId?: number | null
  selectedSendIds?: number[]
  smtpAccounts?: any[]
  fetchingAll?: boolean
  historyFetchProgress?: any | null
  fetchingIds?: number[]
}>()
const { t } = useI18n()

const isDesktop = isTauri()

const sendViewSubtitle = computed(() => {
  const selectedCount = (props.selectedSendIds || [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0).length
  return selectedCount > 0
    ? t('sendEmail.compose.selectedSenderCount', { count: selectedCount })
    : t('sendEmail.compose.senderSelectionHint')
})

const historyFetchLabel = computed(() => {
  const progress = props.historyFetchProgress
  const processed = Number(progress?.completed_mailbox_count ?? progress?.processed_mailbox_count ?? 0)
  const total = Number(progress?.total_mailbox_count || 0)
  const newEmailCount = Number(progress?.new_email_count || 0)
  if (total > 0) {
    return t('externalMailbox.historyFetching', { processed, total, count: newEmailCount })
  }
  return t('home.fetchingAll')
})

const historyFetchProgressText = computed(() => {
  const progress = props.historyFetchProgress
  const processed = Number(progress?.completed_mailbox_count ?? progress?.processed_mailbox_count ?? 0)
  const total = Number(progress?.total_mailbox_count || 0)
  const newEmailCount = Number(progress?.new_email_count || 0)
  if (total > 0) {
    return t('externalMailbox.historyFetchProgress', { processed, total, count: newEmailCount })
  }
  return t('externalMailbox.historyFetchingSimple')
})

// SMTP 状态查询
const smtpEmailSet = computed(() => {
  return new Set(buildNativeSmtpAccountMap(props.smtpAccounts || []).keys())
})

const hasSmtp = (email: string) => smtpEmailSet.value.has(normalizeSmtpEmail(email))
const hasSendCapability = (account: any) => {
  if (props.isSendEmailView) {
    if (!account || !Object.prototype.hasOwnProperty.call(account, 'smtp_verified')) {
      return false
    }

    const smtpVerified = account.smtp_verified
    if (typeof smtpVerified === 'string') {
      const normalized = smtpVerified.trim().toLowerCase()
      return ['1', 'true', 'yes'].includes(normalized)
    }

    return smtpVerified === true || smtpVerified === 1
  }

  return hasSmtp(account?.email || '')
}
const toNumberId = (value: unknown) => {
  const id = Number(value)
  return Number.isFinite(id) ? id : 0
}
const toAccountId = (account: any) => toNumberId(account?.id)

const getSendItemClass = (account: any, selectedId: any, batchMode: boolean, selectedIds: any) => {
  const accountId = toAccountId(account)
  if (props.isSendEmailView) {
    if (!hasSendCapability(account)) return 'border border-slate-200 bg-slate-50 opacity-50'
    const selected = (props.selectedSendIds || []).map(toNumberId).includes(accountId)
    if (selected) return 'bg-primary-100 border-primary-300'
    return 'bg-gray-50 hover:bg-primary-50'
  }
  if (batchMode && selectedIds?.map?.(toNumberId)?.includes?.(accountId)) return 'bg-primary-100 border-primary-200'
  if (toNumberId(selectedId) === accountId) return 'bg-primary-100 border-primary-200'
  return 'bg-gray-50 hover:bg-primary-100'
}

const handleItemClick = (
  account: any,
  batchMode: boolean,
  toggleSelection: Function,
  onSelect: Function
) => {
  if (batchMode) {
    closeActionMenu()
    toggleSelection(account.id)
    return
  }
  // 发件模式下，SMTP未验证的不让选
  if (props.isSendEmailView && !hasSendCapability(account)) {
    return
  }
  closeActionMenu()
  selectedId.value = toAccountId(account)
  onSelect(account)
}

const emit = defineEmits<{
  'binding-info': [record: BindingRecord]
  select: [id: number]
  refresh: [payload?: { mailboxId?: number }]
  'fetch-all': []
  'cancel-fetch-all': []
  'refresh-progress': []
  share: [mailboxes: any[]]
  'oauth-reauthorize': [account: any]
  'batch-mode-start': []
  deleted: [ids: number[]]
  'accounts-loaded': [accounts: any[]]
}>()

const IssueReportDialog = defineAsyncComponent(() => import('@/components/Mail/MailboxIssues/ReportDialog.vue'))
const IssueReportsContent = defineAsyncComponent(() => import('@/components/Mail/MailboxIssues/ReportsContent.vue'))
const IssueBaseModal = defineAsyncComponent(() => import('@/components/BaseModal/index.vue'))
const issueAccount = ref<any | null>(null)
const showIssueHistory = ref(false)
const initialIssueId = ref<number | undefined>()
const reportedMailboxes = ref<Record<number, number>>({})
const issueRoute = useRoute()
function hasMailboxError(account: Record<string, unknown>) {
  return account.status === 'failed' && typeof account.error_message === 'string' && !!account.error_message.trim()
}
function openIssueReport(account: any) {
  if (reportedMailboxes.value[account.id]) {
    initialIssueId.value = reportedMailboxes.value[account.id]
    showIssueHistory.value = true
  } else issueAccount.value = account
}
function handleIssueSubmitted(report: any) {
  if (issueAccount.value?.id) reportedMailboxes.value[issueAccount.value.id] = report.id
  initialIssueId.value = report.id
  issueAccount.value = null
  showMessage('上报成功', 'success')
}
watch(() => issueRoute?.query?.issue_report, value => {
  const id = Number(value)
  if (Number.isSafeInteger(id) && id > 0) { initialIssueId.value = id; showIssueHistory.value = true }
}, { immediate: true })

const accounts = ref<any[]>([])
function showBinding(account: any) {
  const { address, type, bound_at } = account.auxiliary_binding
  emit('binding-info', { id: Number(account.id), email: account.email, address, type, bound_at })
}
const groupFilter = ref(-1)
watch(() => props.isSendEmailView, () => {
  if (groupFilter.value >= 0) void loadAccounts(1)
})
function filterAccounts(id: number) {
  groupFilter.value = id
  void loadAccounts(1, true)
}
const AuxiliaryTask = defineAsyncComponent(() => import('@/components/Mail/MicrosoftAuxiliary/AuxiliaryTask.vue'))
const auxiliaryPrimary = ref<{ id: number; email: string } | null>(null)
const isMicrosoft = (account: any) => account.oauth_provider === 'microsoft' ||
  /@(outlook\.com|hotmail\.com|live\.com|msn\.com|outlook\.cn)$/i.test(account.email)
function openAuxiliary(account: any) {
  closeActionMenu()
  auxiliaryPrimary.value = { id: toAccountId(account), email: account.email }
}
let accountsRequestSeq = 0
let accountsRequest: { key: string; promise: Promise<unknown> } | undefined
const showConfirm = ref(false)
const deleting = ref(false)
const isDeleting = ref({ batch: false, ids: [] as number[] })
const selectedId = ref<number | null>(null)
const fetchingIds = ref<number[]>([])
const onlineFetchingIds = ref<number[]>([])
const exporting = ref(false)
const mailboxListRef = ref()
const tagsData = ref<Record<number, { sites: any[]; tags: any[] }>>({})
const showHeaderActionMenu = ref(false)
const openMenuId = ref<number | null>(null)
const openMenuPlacement = ref<'up' | 'down'>('down')
let closeMenuTimer: ReturnType<typeof setTimeout> | null = null
const mergedFetchingIds = computed(() => {
  const ids = [...(props.fetchingIds || []), ...fetchingIds.value, ...onlineFetchingIds.value]
  return Array.from(new Set(ids))
})
const isBatchModeActive = computed(() => Boolean(mailboxListRef.value?.isBatchMode))
const fetchingAllDisabled = computed(
  () =>
    totalAccounts.value === 0 ||
    Boolean(props.fetchingAll) ||
    mergedFetchingIds.value.length > 0
)

// 分页数据
const currentPage = ref(1)
const totalPages = ref(1)
const totalAccounts = ref(0)
const searchKeyword = ref('')

const displayAccounts = computed(() => {
  if (!props.isSendEmailView) {
    return accounts.value
  }

  return [...accounts.value].sort((first: any, second: any) => {
    const firstCanSend = hasSendCapability(first) ? 1 : 0
    const secondCanSend = hasSendCapability(second) ? 1 : 0
    if (firstCanSend !== secondCanSend) {
      return secondCanSend - firstCanSend
    }
    return (second.id || 0) - (first.id || 0)
  })
})

const isOnlineFetchSupported = (account: any) => {
  if (isAndroidApp()) return !['disabled', 'deleted'].includes(String(account?.status || '').toLowerCase())
  if (account?.online_fetch_supported === true) return true

  const provider = String(account?.oauth_provider || account?.provider || '').toLowerCase()
  const authType = String(account?.auth_type || '').toLowerCase()
  const status = String(account?.status || '').toLowerCase()
  return provider === 'microsoft'
    && authType === 'oauth2'
    && status !== 'disabled'
    && status !== 'deleted'
}
const getOnlineFetchSupportedIds = () =>
  accounts.value
    .filter((account: any) => isOnlineFetchSupported(account))
    .map((account: any) => toAccountId(account))
    .filter((id: number) => id > 0)

const formatDate = (date: string | number) => {
  if (!date) return t('externalMailbox.unknown')
  const timestamp = typeof date === 'number' ? date : new Date(date).getTime()
  if (isNaN(timestamp)) return t('externalMailbox.unknown')
  return formatTimestamp(timestamp, 'datetime')
}

const getUpdatedText = (account: any) => t('externalMailbox.updatedAt', {
  date: account.last_sync_at || account.created_at
    ? formatDate(account.last_sync_at || account.created_at)
    : t('externalMailbox.notFetched')
})

const handleRecoveredMailbox = () => {
  void loadAccounts(currentPage.value || 1)
}
const refreshBindings = () => {
  if (!props.isSendEmailView) void loadAccounts(currentPage.value || 1, true)
}

const handleMailboxStatus = (event: Event) => {
  const detail = (event as CustomEvent).detail
  const account = accounts.value.find((item: any) => Number(item.id) === detail?.mailboxId)
  if (account) Object.assign(account, { status: detail.status, error_message: detail.error_message })
}

const closeActionMenu = () => {
  if (closeMenuTimer) {
    clearTimeout(closeMenuTimer)
    closeMenuTimer = null
  }
  openMenuId.value = null
}

const closeHeaderActionMenu = () => {
  showHeaderActionMenu.value = false
}

const resolveMenuPlacement = (event: Event) => {
  const target = event.currentTarget as HTMLElement | null
  if (!target) return 'down' as const

  const triggerRect = target.getBoundingClientRect()
  const scrollContainer = target.closest('.scrollbar-stable') as HTMLElement | null
  const containerTop = scrollContainer
    ? Math.max(scrollContainer.getBoundingClientRect().top, 0)
    : 0
  const containerBottom = scrollContainer
    ? Math.min(scrollContainer.getBoundingClientRect().bottom, window.innerHeight)
    : window.innerHeight
  const menuHeight = 208
  const spaceAbove = triggerRect.top - containerTop
  const spaceBelow = containerBottom - triggerRect.bottom

  if (spaceBelow >= menuHeight) return 'down'
  if (spaceAbove >= menuHeight) return 'up'
  return spaceBelow >= spaceAbove ? 'down' : 'up'
}

const openActionMenu = (accountId: number, event: Event) => {
  if (closeMenuTimer) {
    clearTimeout(closeMenuTimer)
    closeMenuTimer = null
  }
  closeHeaderActionMenu()
  openMenuId.value = accountId
  openMenuPlacement.value = resolveMenuPlacement(event)
}

const handleActionMenuEnter = (accountId: number, event: Event) => {
  openActionMenu(accountId, event)
}

const handleActionMenuLeave = (accountId: number) => {
  if (openMenuId.value === accountId) {
    closeMenuTimer = setTimeout(() => {
      if (openMenuId.value === accountId) {
        openMenuId.value = null
      }
      closeMenuTimer = null
    }, 160)
  }
}

const toggleHeaderActionMenu = () => {
  showHeaderActionMenu.value = !showHeaderActionMenu.value
  closeActionMenu()
}

const applyAccountsPagination = (pagination?: any, fallbackCount = accounts.value.length) => {
  if (pagination) {
    currentPage.value = Number(pagination.page || pagination.current_page || 1)
    totalPages.value = Number(pagination.total_pages || 0)
    totalAccounts.value = Number(pagination.total || fallbackCount || 0)
    return
  }

  totalAccounts.value = fallbackCount
  totalPages.value = fallbackCount > 0 ? Math.max(1, Math.ceil(fallbackCount / 20)) : 0
  currentPage.value = 1
}

const replaceAccounts = (items: any[] = [], pagination?: any) => {
  accounts.value = Array.isArray(items) ? [...items] : []
  emit('accounts-loaded', accounts.value)
  applyAccountsPagination(pagination, accounts.value.length)

  if (accounts.value.length > 0) {
    loadTagsData()
  } else {
    tagsData.value = {}
  }
}

const upsertAccounts = (items: any[] = []) => {
  if (!items.length) return

  let addedCount = 0
  const nextAccounts = [...accounts.value]
  for (const item of items) {
    const accountId = Number(item?.id)
    if (!Number.isFinite(accountId) || accountId <= 0) continue

    const index = nextAccounts.findIndex((account: any) => Number(account?.id) === accountId)
    if (index >= 0) {
      nextAccounts[index] = { ...nextAccounts[index], ...item }
    } else {
      nextAccounts.unshift(item)
      addedCount += 1
    }
  }

  accounts.value = nextAccounts
  emit('accounts-loaded', accounts.value)
  if (addedCount > 0) {
    totalAccounts.value += addedCount
    totalPages.value = Math.max(1, Math.ceil(totalAccounts.value / 20))
  }
  loadTagsData()
}

const removeAccounts = (ids: number[] = []) => {
  const idSet = new Set(
    ids.map((item) => Number(item)).filter((item) => Number.isFinite(item) && item > 0)
  )
  if (!idSet.size) return

  const originalCount = accounts.value.length
  accounts.value = accounts.value.filter((account: any) => !idSet.has(Number(account?.id)))
  const removedCount = originalCount - accounts.value.length

  if (selectedId.value && idSet.has(Number(selectedId.value))) {
    selectedId.value = null
  }

  if (removedCount > 0) {
    totalAccounts.value = Math.max(0, totalAccounts.value - removedCount)
    totalPages.value = totalAccounts.value > 0 ? Math.max(1, Math.ceil(totalAccounts.value / 20)) : 0
  }

  if (accounts.value.length > 0) {
    loadTagsData()
  } else {
    tagsData.value = {}
  }
}

const queryAccounts = async (page = 1) => {
  const requestSeq = ++accountsRequestSeq
  try {
    const res = await batchLoginAPI.getAccounts(page, 20, {
      search: searchKeyword.value,
      ...(!props.isSendEmailView && groupFilter.value >= 0 ? { group_id: groupFilter.value } : {})
    })
    if (requestSeq !== accountsRequestSeq) return

    if (res.code === 0) {
      const data = res.data || []
      replaceAccounts(Array.isArray(data) ? data : data.accounts || [], data.pagination)
    } else {
      console.error('❌ API返回错误:', res.message)
      return false
    }
  } catch (e) {
    if (requestSeq !== accountsRequestSeq) return
    console.error('❌ 加载外部邮箱失败', e)
    return false
  }
}

const loadAccounts = (page = 1, fresh = false) => {
  const key = JSON.stringify([localStorage.getItem('token'), page, searchKeyword.value, groupFilter.value, props.isSendEmailView])
  if (!fresh && accountsRequest?.key === key) return accountsRequest.promise
  const promise = queryAccounts(page)
  accountsRequest = { key, promise }
  void promise.finally(() => { if (accountsRequest?.promise === promise) accountsRequest = undefined })
  return promise
}

const ensureAccountVisible = async (accountId: number) => {
  const normalizedId = toNumberId(accountId)
  if (!normalizedId) return

  const exists = accounts.value.some((account: any) => toAccountId(account) === normalizedId)
  if (exists) return

  try {
    const response = await batchLoginAPI.getAllAccounts(100, {
      suppressErrorMessage: true,
    })
    if (response.code !== 0) return

    const data = response.data || {}
    const allAccounts = Array.isArray(data) ? data : data.accounts || []
    const matched = allAccounts.find((account: any) => toAccountId(account) === normalizedId)
    if (matched) {
      upsertAccounts([matched])
    }
  } catch (error) {
    console.error('补充外部邮箱到当前列表失败', error)
  }
}

const handleSearch = async (keyword: string) => {
  searchKeyword.value = String(keyword || '').trim()
  await loadAccounts(1)
}

// 批量加载邮箱标签数据
const loadTagsData = async () => {
  try {
    const ids = accounts.value.map((a: any) => Number(a.id))
    if (ids.length === 0) return

    const res = await mailboxTagsAPI.getBatchMailboxTags('external', ids)
    if (res.data) {
      tagsData.value = res.data
    }
  } catch (e) {
    console.error('加载标签数据失败:', e)
  }
}

const handleDelete = (id: number) => {
  isDeleting.value = { batch: false, ids: [id] }
  showConfirm.value = true
}

const normalizeIds = (ids: unknown): number[] => {
  const rawIds = Array.isArray(ids)
    ? ids
    : Array.isArray((ids as any)?.value)
      ? (ids as any).value
      : []

  return Array.from(
    new Set(
      rawIds
        .map((item) => Number(item))
        .filter((item) => Number.isFinite(item) && item > 0)
    )
  )
}

const getCurrentBatchSelectedIds = () => normalizeIds(mailboxListRef.value?.selectedIds)

const resolvePendingDeleteIds = () => {
  if (!isDeleting.value.batch) {
    return normalizeIds(isDeleting.value.ids)
  }

  const currentIds = getCurrentBatchSelectedIds()
  return currentIds.length ? currentIds : normalizeIds(isDeleting.value.ids)
}

const pendingDeleteCount = computed(() => resolvePendingDeleteIds().length)

const closeDeleteConfirm = () => {
  showConfirm.value = false
  isDeleting.value = { batch: false, ids: [] }
}

const handleShare = (account: any) => {
  emit('share', [account])
}

const handleCopyEmail = (text: string) => {
  closeActionMenu()
  copy(text)
}

const handleShareAction = (account: any) => {
  closeActionMenu()
  handleShare(account)
}

const handleDeleteAction = (id: number) => {
  closeActionMenu()
  handleDelete(id)
}

const handleBatchDelete = (ids: number[]) => {
  console.log('🟢 外部邮箱组件 - handleBatchDelete 被调用')
  console.log('🟢 接收到的 ids:', ids)
  console.log('🟢 ids 类型:', typeof ids)
  console.log('🟢 ids 是数组吗:', Array.isArray(ids))
  if (!ids || ids.length === 0) {
    console.warn('⚠️ 外部邮箱组件 - ids 为空或长度为0')
    showMessage(t('externalMailbox.selectDeleteWarning'), 'warning')
    return
  }
  console.log('🟢 准备显示确认对话框')
  isDeleting.value = { batch: true, ids }
  showConfirm.value = true
  console.log('🟢 showConfirm 设置为:', showConfirm.value)
}

const handleBatchShare = (ids: number[]) => {
  console.log('🟢 外部邮箱 - 批量分享，ids:', ids)
  // 获取选中的邮箱对象
  const selectedAccounts = accounts.value.filter((a) => ids.includes(a.id))
  emit('share', selectedAccounts)
}

const toggleBatchActionMode = () => {
  closeHeaderActionMenu()
  mailboxListRef.value?.toggleBatchMode?.()
}

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    showMessage(t('mail.copied'), 'success')
  } catch {
    showMessage(t('common.copyFailed'), 'error')
  }
}

const downloadTextFile = (content: string, filename: string) => {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.URL.revokeObjectURL(url)
}

const saveTextFileOnDesktop = async (content: string, filename: string) => {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const { writeFile } = await import('@tauri-apps/plugin-fs')

  const savePath = await save({
    defaultPath: filename,
    filters: [
      {
        name: 'Text',
        extensions: ['txt'],
      },
    ],
  })

  if (!savePath) return false

  await writeFile(savePath, new TextEncoder().encode(content))
  return true
}

const handleExportAccounts = async () => {
  if (exporting.value) return

  closeHeaderActionMenu()
  exporting.value = true
  try {
    const response = await batchLoginAPI.exportAccounts()
    if (response.code !== 0) {
      showMessage(response.message || t('externalMailbox.exportFailed'), 'error')
      return
    }

    const content = String(response.data?.content || '')
    if (!content.trim()) {
      showMessage(t('externalMailbox.noExportableAccounts'), 'warning')
      return
    }

    const filename = String(response.data?.filename || `external-mailboxes-${Date.now()}.txt`)
    if (isDesktop) {
      const saved = await saveTextFileOnDesktop(content, filename)
      if (!saved) return
    } else {
      downloadTextFile(content, filename)
    }
    showMessage(response.message || t('externalMailbox.exportSuccess'), 'success')
  } catch (error: any) {
    showMessage(error?.message || t('externalMailbox.exportFailed'), 'error')
  } finally {
    exporting.value = false
  }
}

const handleFetchAllAction = () => {
  if (props.fetchingAll) {
    closeHeaderActionMenu()
    emit('cancel-fetch-all')
    return
  }
  if (fetchingAllDisabled.value) return
  closeHeaderActionMenu()
  emit('fetch-all')
}

const fetchExternalMailboxThroughRelay = async (account: any) => {
  const response: any = await batchLoginAPI.fetchExternalMailboxOnline(account.id)
  if (response.code !== 0) {
    throw new Error(response.message || t('externalMailbox.fetchFailed'))
  }

  return response
}

const handleOnlineFetchAction = async (accountId: number) => {
  closeActionMenu()
  if (mergedFetchingIds.value.includes(accountId)) return
  onlineFetchingIds.value.push(accountId)
  try {
    const account = accounts.value.find((item: any) => item.id === accountId) || { id: accountId }
    const response = await fetchExternalMailboxThroughRelay(account)
    showMessage(response.message || t('externalMailbox.fetchSuccess'), 'success')
    await loadAccounts()
    selectedId.value = accountId
    emit('refresh', { mailboxId: accountId })
  } catch (error: any) {
    showMessage(error?.message || t('externalMailbox.fetchFailed'), 'error')
  } finally {
    onlineFetchingIds.value = onlineFetchingIds.value.filter(id => id !== accountId)
  }
}

const handleWindowClick = () => {
  closeActionMenu()
  closeHeaderActionMenu()
}

const confirmDelete = async () => {
  deleting.value = true
  try {
    const deletedIds = resolvePendingDeleteIds()
    if (!deletedIds.length) {
      showMessage(t('externalMailbox.selectDeleteWarning'), 'warning')
      return
    }
    await Promise.all(deletedIds.map((id) => unifiedAPI.deleteMailbox(id, 'external')))
    showMessage(t('externalMailbox.batchDeleted', { count: deletedIds.length }))
    emit('deleted', deletedIds)
    if (isDeleting.value.batch && mailboxListRef.value?.cancelBatchMode) {
      mailboxListRef.value.cancelBatchMode()
    }
    await loadAccounts()
    emit('refresh')
  } catch (e: any) {
    showMessage(e.message || t('systemMailbox.deleteFailed'), 'error')
  } finally {
    deleting.value = false
    closeDeleteConfirm()
  }
}

// 收取单个邮箱的邮件
const fetchSingleMailbox = async (accountId: number) => {
  // 防止重复点击
  if (mergedFetchingIds.value.includes(accountId)) {
    return
  }

  try {
    const account = accounts.value.find((a: any) => a.id === accountId)
    if (!account) {
      showMessage(t('externalMailbox.mailboxNotFound'), 'error')
      return
    }

    if (!isDesktop || account.protocol === 'graph') {
      if (!isOnlineFetchSupported(account)) {
        showMessage(t('externalMailbox.desktopOnlyFetch'), 'warning')
        return
      }
      await handleOnlineFetchAction(accountId)
      return
    }

    // 桌面端本地收取状态
    fetchingIds.value.push(accountId)

    showMessage(t('externalMailbox.fetchingMailNow'), 'primary', 0)

    if (account.auth_type === 'oauth2') {
      // OAuth2 邮箱 + 桌面端：先获取 token，再走本地 IMAP XOAUTH2
      try {
        const { invoke: nativeInvoke } = await import('@tauri-apps/api/core')
        const invoke = wrapMailboxInvoke(nativeInvoke)
        const token = localStorage.getItem('token') || ''
        const serverUrl = getServerUrl()

        await runDesktopOAuthMailboxAction(account.id, async (tokenPayload) => {
          return invokeDesktopMailboxFetch(invoke, {
            mailboxId: account.id,
            email: tokenPayload.email,
            password: '',
            protocol: 'imap',
            host: tokenPayload.imap_host,
            port: tokenPayload.imap_port,
            token,
            serverUrl,
            authType: 'oauth2',
            accessToken: tokenPayload.access_token,
            proxy: await getDesktopRuntimeProxy(account.id)
          })
        })
        showMessage(t('externalMailbox.fetchSuccess'), 'success')
      } catch (e: any) {
        const message = typeof e === 'string' ? e : e.message || t('externalMailbox.fetchFailed')
        if (isOutlookImapDisconnected(message)) {
          const reason = mailboxConnectionMessage(message)
          await batchLoginAPI.updateMailboxStatus(account.id, 'failed', reason)
          throw new Error(reason)
        }
        if (String(account.password || '').trim()) {
          try {
            const { invoke: nativeInvoke } = await import('@tauri-apps/api/core')
        const invoke = wrapMailboxInvoke(nativeInvoke)
            const token = localStorage.getItem('token') || ''
            const serverUrl = getServerUrl()
            await invoke('recover_and_fetch_external_mailbox', {
              mailboxId: account.id,
              token,
              serverUrl
            })
            showMessage(t('externalMailbox.fetchSuccess'), 'success')
          } catch (recoveryError: any) {
            const recoveryMessage = normalizeOAuthRecoveryErrorMessage(
              typeof recoveryError === 'string' ? recoveryError : recoveryError?.message || message
            )
            try {
              await batchLoginAPI.updateMailboxStatus(account.id, 'failed', recoveryMessage)
              window.dispatchEvent(
                new CustomEvent('external-mailbox-updated', {
                  detail: { mailboxId: account.id }
                })
              )
            } catch (statusError) {}
            showMessage(
              recoveryMessage,
              'error'
            )
          }
        } else {
          emit('oauth-reauthorize', account)
        }
      }
    } else {
      try {
        const fetchResult = await runExternalMailboxWithRelayFallback({
          email: account.email,
          preferRelay: account?.relay_fetch_enabled === true,
          localAction: async () => {
            const { invoke: nativeInvoke } = await import('@tauri-apps/api/core')
        const invoke = wrapMailboxInvoke(nativeInvoke)
            const token = localStorage.getItem('token') || ''
            const serverUrl = getServerUrl()
            const host = account.protocol === 'imap' ? account.imap_host : account.pop3_host
            const port = account.protocol === 'imap' ? account.imap_port : account.pop3_port

            return invokeDesktopMailboxFetch(invoke, {
              mailboxId: account.id,
              email: account.email,
              password: account.password,
              protocol: account.protocol,
              host: host || null,
              port: port || null,
              token,
              serverUrl,
              proxy: await getDesktopRuntimeProxy(account.id)
            })
          },
          relayAction: () => fetchExternalMailboxThroughRelay(account)
        })
        if (fetchResult.source === 'relay' && account?.relay_fetch_enabled !== true) {
          try {
            const response: any = await batchLoginAPI.updateExternalMailboxRelayFetchMode(account.id, true)
            if (response.code === 0) account.relay_fetch_enabled = true
          } catch {}
        }
        showMessage(t('externalMailbox.fetchSuccess'), 'success')
      } catch (e: any) {
        showMessage(typeof e === 'string' ? e : e.message || t('externalMailbox.fetchFailed'), 'error')
      }
    }
    await loadAccounts()
    selectedId.value = accountId
    emit('refresh', { mailboxId: accountId })
  } catch (e: any) {
    showMessage(typeof e === 'string' ? e : e.message || t('externalMailbox.fetchFailed'), 'error')
    await loadAccounts()
  } finally {
    fetchingIds.value = fetchingIds.value.filter((id) => id !== accountId)
  }
}

// 暴露加载方法给父组件调用（不要在onMounted自动加载）
defineExpose({
  moveToGroup: (id: number) => mailboxListRef.value?.moveToGroup(id),
  loadAccounts,
  ensureAccountVisible,
  replaceAccounts,
  upsertAccounts,
  removeAccounts,
  getOnlineFetchSupportedIds,
  loadTagsData,
  cancelBatchMode: () => {
    console.log('🔵 外部邮箱组件 - cancelBatchMode 被调用')
    if (mailboxListRef.value?.cancelBatchMode) {
      mailboxListRef.value.cancelBatchMode()
    }
  },
  isBatchMode: computed(() => mailboxListRef.value?.isBatchMode),
  selectedIds: computed(() => mailboxListRef.value?.selectedIds),
  toggleSelection: (id: number) => {
    if (mailboxListRef.value?.toggleSelection) {
      mailboxListRef.value.toggleSelection(id)
    }
  }
})

onMounted(() => {
  window.addEventListener('click', handleWindowClick)
  window.addEventListener('external-mailbox-recovered', handleRecoveredMailbox)
  window.addEventListener('external-mailbox-updated', handleRecoveredMailbox)
  window.addEventListener('auxiliary-binding-completed', refreshBindings)
  window.addEventListener('external-mailbox-status', handleMailboxStatus)
})

onBeforeUnmount(() => {
  accountsRequestSeq++
  if (closeMenuTimer) {
    clearTimeout(closeMenuTimer)
    closeMenuTimer = null
  }
  window.removeEventListener('click', handleWindowClick)
  window.removeEventListener('external-mailbox-recovered', handleRecoveredMailbox)
  window.removeEventListener('external-mailbox-updated', handleRecoveredMailbox)
  window.removeEventListener('auxiliary-binding-completed', refreshBindings)
  window.removeEventListener('external-mailbox-status', handleMailboxStatus)
})
</script>
