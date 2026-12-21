<template>
  <ThreeColumnLayout
    embedded
    :compact-panels="!userStore.isAuthenticated"
    :flush-right="currentView === 'emails' && !mailStore.selectedEmail && !bindingInfo"
    :use-main="currentView === 'send-email'"
    :page-scrollable="currentView === 'send-email'"
    workspace-mode
    resizable-panels
    :hide-left="isFolderView"
    :mobile-panes="mobilePanes"
    v-model:mobile-active-pane="mobileActivePane"
    :mobile-navigation-label="t('workspace.mailboxTools')"
  >
    <!-- 左栏：邮箱 -->
    <template #left>
      <div v-if="!userStore.isAuthenticated" class="h-full">
        <div v-show="mailboxType === 'system'" class="h-full">
          <TempMailbox
            @select="mobileActivePane = 'middle'"
            @share="handleShareMailboxes"
            @deleted="handleSystemMailboxesDeleted"
          >
            <template #header-actions>
              <MailboxCreationActions
                :primary-label="systemMailboxActionText"
                :custom-label="t('home.customGenerate')"
                :primary-disabled="mailboxStore.claimingMailbox || guestMailboxLimitReached"
                @primary="handleSystemMailboxEntryAction"
                @custom="handleSystemCustomGenerateAction"
              />
            </template>
          </TempMailbox>
        </div>

        <div
          v-show="mailboxType === 'hosted' || mailboxType === 'external'"
          class="flex h-full flex-col"
        >
          <div class="guest-mailbox-header mb-3 border-b border-gray-200 pb-3">
            <div class="flex min-h-8 flex-wrap items-center justify-between gap-2">
              <h2 class="min-w-0 truncate text-base font-semibold text-black">{{ guestPreviewFeatureLabel }}</h2>
              <MailboxCreationActions
                v-if="mailboxType === 'hosted'"
                :primary-label="mailboxStore.claimingMailbox ? t('home.claiming') : t('home.freeClaimMailbox')"
                :custom-label="t('home.customGenerate')"
                :primary-disabled="mailboxStore.claimingMailbox"
                @primary="handleHostedGenerateAction"
                @custom="handleHostedCustomGenerateAction"
              />
              <MailboxHeaderAction
                v-else
                :label="batchLoginLoading ? t('home.addingMailbox') : t('home.addMailbox')"
                :disabled="batchLoginLoading"
                @click="handleExternalAddMailboxAction"
              />
            </div>
          </div>

          <div class="flex flex-1 items-center justify-center overflow-y-auto">
            <div class="p-8 text-center text-gray-400">
              <svg class="w-16 h-16 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 4.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path>
              </svg>
              <p class="text-sm">{{ t('mail.noMailbox') }}</p>
            </div>
          </div>
        </div>
      </div>

      <!-- 系统邮箱和外部邮箱（两套独立组件，用v-show切换）-->
      <div v-else :key="userStore.user?.id" class="h-full">
        <div v-show="mailboxType === 'system'" class="h-full">
          <SystemMailboxList
            ref="systemMailboxListRef"
            :group-enabled="mailboxType === 'system'" :group-filter="mailboxStore.groupFilter" @group-filter="filterSystem"
            @select="handleSelectMailbox"
            @share="handleShareMailboxes"
            @deleted="handleSystemMailboxesDeleted"
            @batch-mode-start="handleMailboxBatchStart"
          >
            <template #header-actions>
              <MailboxCreationActions
                :primary-label="systemMailboxActionText"
                :custom-label="t('home.customGenerate')"
                :primary-disabled="mailboxStore.claimingMailbox"
                @primary="handleSystemMailboxEntryAction"
                @custom="handleSystemCustomGenerateAction"
              />
            </template>
          </SystemMailboxList>
        </div>

        <div v-show="mailboxType === 'hosted'" class="h-full">
          <SystemMailboxList
            ref="hostedMailboxListRef"
            :group-enabled="mailboxType === 'hosted'" :group-filter="hostedGroup" @group-filter="filterHosted"
            mailbox-type="hosted"
            :title="t('home.hostedMailbox')"
            :search-keyword="hostedMailboxSearchKeyword"
            :mailboxes="hostedMailboxItems"
            :pagination="{
              page: hostedMailboxPage,
              total_pages: hostedMailboxTotalPages,
              total: hostedMailboxTotal
            }"
            :on-page-change="handleHostedMailboxPageChange"
            :on-search="handleHostedMailboxSearch"
            @select="handleSelectHostedMailbox"
            @share="handleShareMailboxes"
            @deleted="handleHostedMailboxesDeleted"
            @refresh="loadHostedDomainSummary"
            @batch-mode-start="handleMailboxBatchStart"
          >
            <template #header-actions>
              <MailboxCreationActions
                :primary-label="mailboxStore.claimingMailbox ? t('home.claiming') : t('home.freeClaimMailbox')"
                :custom-label="t('home.customGenerate')"
                :primary-disabled="mailboxStore.claimingMailbox"
                @primary="handleHostedGenerateAction"
                @custom="handleHostedCustomGenerateAction"
              />
            </template>
          </SystemMailboxList>
        </div>

        <div v-show="mailboxType === 'external'" class="h-full">
          <ExternalMailboxList
            ref="externalMailboxListRef"
            :group-enabled="mailboxType === 'external'"
            :is-send-email-view="currentView === 'send-email'"
            :active-mailbox-id="currentView === 'outbox' ? selectedOutboxMailboxId : selectedExternalMailboxId"
            :selected-send-ids="selectedExternalMailboxIds"
            :smtp-accounts="smtpAccounts"
            :fetching-all="fetchingExternalEmails"
            :history-fetch-progress="externalHistoryFetchProgress"
            :fetching-ids="externalMailboxFetchingIds"
            @select="handleSelectExternalMailbox"
            @binding-info="openBindingInfo"
            @share="handleShareMailboxes"
            @deleted="handleExternalMailboxesDeleted"
            @fetch-all="fetchAllExternalEmails"
            @cancel-fetch-all="cancelExternalHistoryFetch"
            @refresh-progress="refreshExternalHistoryFetchStatus"
            @refresh="handleRefreshExternalEmails"
            @accounts-loaded="syncMailboxAuthTypeMap"
            @oauth-reauthorize="handleOAuthMailboxReauthorize"
            @batch-mode-start="handleMailboxBatchStart"
          >
            <template #header-actions>
              <MailboxHeaderAction
                :label="batchLoginLoading ? t('home.addingMailbox') : t('home.addMailbox')"
                :disabled="batchLoginLoading"
                @click="handleExternalAddMailboxAction"
              />
            </template>
          </ExternalMailboxList>
        </div>
      </div>
    </template>

    <!-- 中栏 -->
    <template #middle>
      <SpamMailPanel v-if="folder !== 'inbox' && currentView === 'emails'" ref="spamPanel" :type="mailboxType" :folder="folder" :mailbox-id="spamMailboxId" :guest-token="spamGuestToken" :selected-id="mailStore.selectedEmail?.id" @back="router.push({ query: {} })" @select="selectSpamEmail" @changed="spamChanged" />
      <template v-else>
      <!-- 临时邮箱邮件列表 -->
      <div v-if="currentView === 'emails' && mailboxType === 'system'" class="h-full">
        <EmailList
          ref="systemEmailListRef"
          :title="t('mail.inbox')"
          :emails="mailStore.emails"
          :selectedId="mailStore.selectedEmail?.id"
          :showPagination="true"
          :searchable="true"
          @select="handleSelectEmail"
          @batch-delete="handleBatchDeleteEmails"
          @batch-mode-start="handleEmailBatchStart"
          @search="handleSearchEmails"
        >
          <template #title-extra>
            <EmailRefreshButton
              :loading="refreshingSystemEmails"
              @refresh="handleImmediateRefreshSystemEmails"
            />
            <MailAction v-if="selectedMailboxId" :icon="InboxStackIcon" :label="t('home.viewAll')" @click="backToAllEmails" />
          </template>

          <template #actions>
            <MailAction :icon="EnvelopeIcon" :label="t('home.unreadOnly')" :active="showOnlyUnread"
              :aria-pressed="showOnlyUnread" @click="toggleUnreadFilter" />
          </template>

          <template
            #content="{ emails, selectedId, batchMode, selectedIds, toggleSelection, onSelect }"
          >
            <EmailItem
              v-for="email in emails"
              :key="email.id"
              :email="email"
              :isSelected="selectedId === email.id"
              :isChecked="(selectedIds?.value || []).includes(email.id)"
              :batchMode="batchMode"
              @click="onSelect(email)"
              @toggle="toggleSelection(email.id)"
              @delete="handleDeleteEmail(email.id)"
              @copy-code="copyVerificationCode"
            />
          </template>

          <template #pagination>
            <Pagination
              :current-page="mailStore.currentPage"
              :total-pages="mailStore.totalPages"
              :total="mailStore.totalEmails"
              @page-change="handlePageChange"
            />
          </template>
        </EmailList>
      </div>

      <div
        v-else-if="!userStore.isAuthenticated && currentView === 'emails' && (mailboxType === 'hosted' || mailboxType === 'external')"
        class="h-full"
      >
        <EmailList
          :title="t('mail.allEmails')"
          :emails="guestPreviewEmails"
          :show-pagination="false"
          :searchable="true"
        />
      </div>

      <div v-else-if="currentView === 'emails' && mailboxType === 'hosted'" class="h-full">
        <EmailList
          ref="hostedEmailListRef"
          :title="selectedHostedMailboxId ? t('mail.inbox') : t('mail.allEmails')"
          :emails="hostedEmails"
          :selected-id="selectedHostedEmailId"
          :show-pagination="true"
          :searchable="true"
          @select="handleSelectHostedEmail"
          @batch-delete="handleBatchDeleteHostedEmails"
          @batch-mode-start="handleEmailBatchStart"
          @search="handleSearchHostedEmails"
        >
          <template #title-extra>
            <EmailRefreshButton
              :loading="refreshingHostedEmails"
              :disabled="!userStore.isAuthenticated"
              @refresh="handleImmediateRefreshHostedEmails"
            />
            <MailAction v-if="selectedHostedMailboxId" :icon="InboxStackIcon" :label="t('home.viewAll')" @click="backToAllHostedEmails" />
          </template>

          <template #actions>
            <MailAction :icon="EnvelopeIcon" :label="t('home.unreadOnly')" :active="showOnlyUnreadHosted"
              :aria-pressed="showOnlyUnreadHosted" @click="toggleHostedUnread" />
          </template>

          <template
            #content="{ emails, selectedId, batchMode, selectedIds, toggleSelection, onSelect }"
          >
            <EmailItem
              v-for="email in emails"
              :key="email.id"
              :email="email"
              :is-selected="selectedId === email.id"
              :is-checked="(selectedIds?.value || []).includes(email.id)"
              :batch-mode="batchMode"
              @click="onSelect(email)"
              @toggle="toggleSelection(email.id)"
              @delete="handleDeleteEmail(email.id)"
              @copy-code="copyVerificationCode"
            />
          </template>

          <template #pagination>
            <Pagination
              :current-page="hostedEmailPage"
              :total-pages="Math.ceil(hostedEmailTotal / hostedEmailPageSize) || 1"
              :total="hostedEmailTotal"
              @page-change="handleHostedEmailPageChange"
            />
          </template>
        </EmailList>
      </div>

      <!-- 第三方邮箱邮件列表 -->
      <div v-else-if="currentView === 'emails' && mailboxType === 'external'" class="h-full">
        <EmailList
          ref="externalEmailListRef"
          :title="selectedExternalMailboxId ? t('mail.inbox') : t('mail.allEmails')"
          :emails="externalEmails"
          :empty-text="selectedExternalMailboxId ? t('externalMailbox.emptySelectedMailbox') : t('externalMailbox.selectMailboxToFetch')"
          :selectedId="selectedExternalEmailId"
          :showPagination="true"
          :searchable="true"
          :autoRefresh="false"
          @select="handleSelectExternalEmail"
          @batch-delete="handleBatchDeleteExternalEmails"
          @batch-mode-start="handleEmailBatchStart"
          @search="handleSearchExternalEmails"
        >
          <template #title-extra>
            <EmailRefreshButton
              :loading="fetchingSelectedExternalMailboxId !== null"
              :disabled="fetchingExternalEmails"
              @refresh="fetchExternalMailboxEmails"
            />
            <MailAction v-if="selectedExternalMailboxId" :icon="InboxStackIcon" :label="t('home.viewAll')" @click="backToAllExternalEmails" />
          </template>

          <template #actions></template>

          <!-- 完全复用EmailItem组件 -->
          <template
            #content="{ emails, selectedId, batchMode, selectedIds, toggleSelection, onSelect }"
          >
            <EmailItem
              v-for="email in emails"
              :key="email.id"
              :email="email"
              :isSelected="selectedId === email.id"
              :isChecked="(selectedIds?.value || []).includes(email.id)"
              :batchMode="batchMode"
              @click="onSelect(email)"
              @toggle="toggleSelection(email.id)"
              @delete="handleDeleteEmail(email.id)"
              @copy-code="copyVerificationCode"
            />
          </template>

          <template #pagination>
            <Pagination
              :current-page="externalEmailPage"
              :total-pages="Math.ceil(externalEmailTotal / externalEmailPageSize) || 1"
              :total="externalEmailTotal"
              @page-change="handleExternalEmailPageChange"
            />
          </template>
        </EmailList>
      </div>

      <div v-else-if="currentView === 'outbox'" class="h-full">
        <OutboxListPanel
          ref="outboxListRef"
          :filter-mailbox-id="selectedOutboxMailboxId"
          @select="handleSelectOutboxRecord"
          @clear-filter="selectedOutboxMailboxId = null"
        />
      </div>
      </template>
    </template>

    <!-- 右栏：详情-->
    <template #right>
      <BindingInfo v-if="bindingInfo" :record="bindingInfo" @close="closeBindingInfo"
        @move="externalMailboxListRef?.moveToGroup($event)" />
      <template v-else-if="currentView === 'emails'">
        <div v-show="!mailStore.selectedEmail" ref="assistantDockHost" class="h-full min-h-0" data-testid="workspace-assistant" />
        <EmailDetail
          v-if="mailStore.selectedEmail"
          :email="mailStore.selectedEmail || null"
          :spam-action="folder !== 'trash'" @classify-spam="classifySelectedSpam"
          @expand="openEmailModal"
          @reply="handleReplyExternalEmail"
        />
      </template>

      <OutboxDetailPanel
        v-else-if="currentView === 'outbox'"
        :record="selectedOutboxRecord"
        @reedit="handleReeditSentEmail"
      />
    </template>

    <template v-if="currentView === 'send-email'" #main>
      <component
        v-if="SendEmailPanel"
        :is="SendEmailPanel"
        ref="sendEmailPanelRef"
        :selected-mailbox-ids="selectedExternalMailboxIds"
        :owner-id="Number(userStore.user?.id)"
      />
      <div v-else role="status" class="flex h-full items-center justify-center text-sm text-gray-500">
        {{ t('common.loading') }}
      </div>
    </template>

  </ThreeColumnLayout>

  <!-- 邮件内容弹窗 -->
  <EmailContentModal
    v-if="showEmailModal"
    :visible="showEmailModal"
    :email="modalEmail"
    @update:visible="showEmailModal = $event"
  />

  <!-- 删除确认弹窗 -->
  <ConfirmDialog
    :visible="showDeleteConfirm"
    :mask="false"
    :title="t('mailTrash.move') + (deletingBatch ? ' · ' + pendingEmailDeleteCount : '')"
    message=""
    :loading="deleting"
    @confirm="confirmDeleteEmails"
    @cancel="closeDeleteEmailConfirm"
  />

  <!-- 批量添加邮箱弹窗（含 OAuth2 授权） -->
  <BatchAddAccountModal
    ref="batchAddModalRef"
    :visible="showBatchAddModal"
    :loading="batchLoginLoading"
    @close="handleCloseBatchAddModal"
    @submit="handleBatchAddAccounts"
    @oauth-complete="handleOAuth2Complete"
  />

  <!-- 下载桌面端提示弹窗 -->
  <ConfirmDialog
    :visible="showDownloadDialog"
    :mask="false"
    :title="downloadDialogTitle"
    :message="downloadDialogMessage"
    :confirm-text="t('home.downloadDesktop')"
    :cancel-text="t('common.cancel')"
    :show-warning="false"
    @confirm="openDownloadDesktop"
    @cancel="showDownloadDialog = false"
  />

  <ConfirmDialog
    :visible="showGuestRegisterDialog"
    :mask="false"
    :title="t('home.guestRegisterTitle')"
    :message="guestRegisterMessage"
    type="info"
    :show-warning="false"
    :confirm-text="t('pageHeader.registerNow')"
    :cancel-text="t('common.cancel')"
    @confirm="handleGuestRegisterConfirm"
    @cancel="showGuestRegisterDialog = false"
  />

  <!-- 分享邮箱弹窗 -->
  <ShareMailboxModal
    v-if="showShareModal"
    :visible="showShareModal"
    :mailbox-ids="shareMailboxIds"
    :mailbox-type="mailboxType"
    :selected-mailboxes="shareMailboxes"
    @close="handleCloseShareModal"
    @success="handleShareSuccess"
  />

  <!-- 发送邮件弹窗 -->
  <SendEmailModal
    v-if="showSendEmailModal"
    :visible="showSendEmailModal"
    :mailboxes="externalMailboxList"
    @update:visible="showSendEmailModal = $event"
    @sent="handleEmailSent"
  />
  <CustomGenerateModal
    v-if="showCustomGenerateModal"
    v-model:visible="showCustomGenerateModal"
    mailbox-type="system"
    @success="handleCustomGenerateSuccess"
  />
  <CustomGenerateModal
    v-if="showHostedCustomGenerateModal"
    v-model:visible="showHostedCustomGenerateModal"
    mailbox-type="hosted"
    @success="handleCustomGenerateSuccess"
  />
</template>

<script setup lang="ts">
import MailAction from '@/components/Mail/MailAction.vue'
import { InboxStackIcon, EnvelopeIcon } from '@heroicons/vue/24/outline'
import { wrapMailboxInvoke } from '@/services/mailboxIssueEvidence'
import { invokeDesktopMailboxFetch } from '@/services/mailboxCollection'
import { computed, defineAsyncComponent, ref, shallowRef, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useUserStore } from '@/stores/user'
import { useMailboxStore } from '@/stores/auth'
import { useMailStore } from '@/stores/mail'
import ThreeColumnLayout from '@/components/Mail/Layout/ThreeColumnLayout.vue'
import MailboxCreationActions from '@/components/Mail/MailboxList/MailboxCreationActions.vue'
import MailboxHeaderAction from '@/components/Mail/MailboxList/MailboxHeaderAction.vue'
import TempMailbox from '@/components/Mail/TempMailbox/TempMailbox.vue'
import SystemMailboxList from '@/components/Mail/SystemMailbox/MailboxList.vue'
import ExternalMailboxList from '@/components/Mail/ExternalMailbox/MailboxList.vue'
import type { BindingRecord } from '@/components/Mail/MailboxGroups/groups'
import EmailList from '@/components/Mail/EmailList/EmailList.vue'
import EmailRefreshButton from '@/components/Mail/EmailList/EmailRefreshButton.vue'
import EmailItem from '@/components/Mail/EmailItem.vue'
import BatchAddAccountModal from '@/components/Mail/BatchAddAccountModal.vue'
import batchLoginAPI from '@/api/batchLogin'
import { isAndroidApp } from '@/services/clientPlatform'
import { invokeMobile } from '@/services/mobileBridge'
import mailboxProxyApi from '@/api/mailboxProxy'
import smtpAccountsAPI from '@/api/smtpAccounts'
import { mailboxAPI } from '@/api/mailbox'
import Pagination from '@/components/Pagination/index.vue'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import { dispatchAccountState } from '@/services/accountRealtime'
import { createRealtimeRefresh } from '@/services/realtimeRefresh'
import { registerRealtimeScope, subscribeRealtime } from '@/services/realtimeClient'
import { desktopExternalMailSync } from '@/services/desktopExternalMailSync'
import { showMessage } from '@/utils/message'
import { isTauri, getServerUrl } from '@/services/api'
import { getDesktopMailboxAccounts, getDesktopRuntimeProxy } from '@/services/desktopMailboxCache'
import { runDesktopOAuthMailboxAction } from '@/services/desktopOAuthMailbox'
import { DESKTOP_DOWNLOAD_URLS } from '@/config/desktopRelease'
import { isOutlookImapDisconnected, mailboxConnectionMessage, normalizeOAuthRecoveryErrorMessage } from '@/utils/oauthRecovery'
import { runPromisePool } from '@/utils/promisePool'
import { canDesktopSmtpSend, normalizeSmtpEmail } from '@/utils/smtpCapability'
import {
  DEFAULT_BATCH_LOGIN_OAUTH_TOKEN_CONCURRENCY,
  DEFAULT_PASSWORD_BATCH_LOGIN_CONCURRENCY,
  resolveOAuthProviderByEmail,
  runPasswordMailboxPool
} from '@/utils/externalMailboxRules'
import {
  isExternalMailboxNetworkFailure,
  runExternalMailboxWithRelayFallback,
  supportsExternalMailboxRelay,
  verifyExternalMailboxThroughRelay
} from '@/utils/externalMailboxRelay'
import {
  hostedDomainAPI
} from '@/api/hostedDomain'
import { getCurrentLocale } from '@/i18n'
import {
  countGuestMailboxesCreatedToday,
  GUEST_MAILBOX_DAILY_LIMIT,
  loadStoredGuestMailboxes
} from '@/utils/guestMailboxes'
const EmailDetail = defineAsyncComponent(() => import('@/components/Mail/EmailDetail/EmailDetail.vue'))
const SpamMailPanel = defineAsyncComponent(() => import('@/components/Mail/SpamMailPanel.vue'))
const BindingInfo = defineAsyncComponent(() => import('@/components/Mail/MailboxGroups/BindingInfo.vue'))
import { folderMessages } from '@/components/Mail/folderMessages'
import { assistantDock } from '@/services/unifiedAssistant'

const OutboxListPanel = defineAsyncComponent(() => import('@/components/Mail/OutboxListPanel.vue'))
const OutboxDetailPanel = defineAsyncComponent(() => import('@/components/Mail/OutboxDetailPanel.vue'))
const ShareMailboxModal = defineAsyncComponent(() => import('@/components/Mail/ShareMailboxModal.vue'))
const SendEmailModal = defineAsyncComponent(() => import('@/components/Mail/SendEmailModal.vue'))
const EmailContentModal = defineAsyncComponent(() => import('@/components/Mail/EmailContentModal.vue'))
const CustomGenerateModal = defineAsyncComponent(() => import('@/components/Mail/SystemMailbox/CustomGenerateModal.vue'))

// 获取 Tauri invoke（按需加载，避免竞态）
async function getTauriInvoke() {
  if (isAndroidApp()) return invokeMobile
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    if (typeof invoke !== 'function') return null

    if (isTauri()) {
      return wrapMailboxInvoke(invoke)
    }

    const runtimeReady = await invoke<boolean>('is_tauri').catch(() => false)
    return runtimeReady ? wrapMailboxInvoke(invoke) : null
  } catch {
    return null
  }
}
import { unifiedAPI } from '@/api/unified'
import { emailAPI } from '@/api/email'

const props = withDefaults(defineProps<{
  initialMailboxType?: 'system' | 'hosted' | 'external'
}>(), { initialMailboxType: 'system' })

const { t } = useI18n({ useScope: 'local', messages: folderMessages, missingWarn: false, fallbackWarn: false })

const userStore = useUserStore()
const mailboxStore = useMailboxStore()
const mailStore = useMailStore()
const router = useRouter()
const route = useRoute()

const systemMailboxListRef = ref()
const hostedMailboxListRef = ref()
const externalMailboxListRef = ref()
const systemEmailListRef = ref()
const externalEmailListRef = ref()
const hostedEmailListRef = ref()
const mailboxType = ref<'system' | 'hosted' | 'external'>(props.initialMailboxType)
const currentView = ref<'emails' | 'send-email' | 'outbox'>('emails')
const assistantDockHost = ref<HTMLElement>()
onBeforeUnmount(() => { if (assistantDock.value?.element === assistantDockHost.value) assistantDock.value = null })
const mobileActivePane = ref<'left' | 'middle' | 'right' | 'main'>('left')
defineExpose({ showGuideStart: () => { mobileActivePane.value = 'left' } })
const bindingInfo = ref<BindingRecord>()
function openBindingInfo(record: BindingRecord) {
  bindingInfo.value = record
  mobileActivePane.value = 'right'
}
function closeBindingInfo() {
  bindingInfo.value = undefined
  mobileActivePane.value = 'left'
}
watch([currentView, mailboxType, () => route.query.folder, () => userStore.user?.id, () => mailStore.selectedEmail],
  () => { bindingInfo.value = undefined })
const mobilePanes = computed(() => {
  const mailboxes = { key: 'left' as const, label: t('workspace.mailboxes') }
  if (currentView.value === 'send-email') {
    return [mailboxes, { key: 'main' as const, label: t('sendEmail.title') }]
  }
  return [
    ...(isFolderView.value ? [] : [mailboxes]),
    { key: 'middle' as const, label: currentView.value === 'outbox' ? t('userLayout.outbox') : t(folder.value === 'trash' ? 'mailTrash.title' : folder.value === 'spam' ? 'mailSpam.title' : 'mail.inbox') },
    { key: 'right' as const, label: bindingInfo.value ? t('mailGroups.details') : mailStore.selectedEmail ? t('emailDetail.title') : t('unifiedAssistant.title') + ' AI' }
  ]
})
watch(currentView, (view) => {
  if (view === 'send-email') {
    mobileActivePane.value = 'main'
    void ensureSendEmailPanel()
  } else if (mobileActivePane.value === 'main') mobileActivePane.value = 'middle'
})
const selectedMailboxId = ref<number | null>(null)
watch([assistantDockHost, currentView, () => mailStore.selectedEmail, selectedMailboxId, mailboxType], ([element, view, email, mailboxId, kind]) => {
  assistantDock.value = element && view === 'emails' ? {
    element, detailOpen: !!email,
    context: { mailbox_id: email?.mailbox_id || mailboxId || undefined,
      mailbox_type: email?.mailbox_type || kind, email_id: email?.id },
  } : null
}, { flush: 'post' })
const folder = computed<'inbox' | 'spam' | 'trash'>(() => route.query.folder === 'trash' ? 'trash' : route.query.folder === 'spam' ? 'spam' : 'inbox')
const isFolderView = computed(() => folder.value !== 'inbox' && currentView.value === 'emails')
const spamPanel = ref<{ load: () => Promise<void> }>()
const spamMailboxId = computed(() => userStore.isAuthenticated ? null : mailboxStore.tempMailbox?.id)
const spamGuestToken = computed(() => userStore.isAuthenticated ? '' : String((mailboxStore.tempMailbox as any)?.claim_token || ''))
async function selectSpamEmail(email: any) {
  const type = mailboxType.value, selectedFolder = folder.value, scope = spamMailboxId.value
  mailStore.selectedEmail = { ...email, mailbox_type: type, folder: selectedFolder }
  mobileActivePane.value = 'right'
  try {
    const response: any = await (selectedFolder === 'trash' ? (await import('@/api/mailTrash')).trashAPI.getTrashEmail(email.id,{ type, mailbox_id: email.mailbox_id },spamGuestToken.value) : emailAPI.getEmail(email.id,type,spamGuestToken.value))
    if (folder.value !== selectedFolder || spamMailboxId.value !== scope || mailboxType.value !== type || mailStore.selectedEmail?.id !== email.id) return
    if (response.code !== 0) throw new Error(response.message)
    mailStore.selectedEmail = { ...email,...response.data,is_spam: selectedFolder === 'spam',folder:selectedFolder }
    if (selectedFolder === 'trash') return
    if (!email.is_read) {
      await emailAPI.markAsRead(email.id,type,spamGuestToken.value)
      if (mailStore.selectedEmail?.id === email.id) mailStore.selectedEmail.is_read = true
    }
  } catch (cause: any) { showMessage(cause?.message || t('home.loadEmailDetailFailed'),'error') }
}
async function spamChanged(email: any) {
  const kind = email.mailbox_type || mailboxType.value
  if (mailStore.selectedEmail?.id === email.id && mailboxType.value === kind) mailStore.clearSelectedEmail()
  if (mailboxType.value !== kind) return
  if (mailboxType.value === 'system') {
    await refreshSystemEmails()
  } else if (mailboxType.value === 'hosted') await loadHostedEmails()
  else await loadAllExternalEmails()
}
async function classifySelectedSpam(isSpam: boolean) {
  const email = mailStore.selectedEmail
  if (!email) return
  try {
    const response: any = await emailAPI.classifySpam(email.id,{ type:mailboxType.value,mailbox_id:email.mailbox_id,is_spam:isSpam },spamGuestToken.value)
    if (response.code !== 0) throw new Error(response.message)
    await spamChanged(email)
    await spamPanel.value?.load()
    showMessage(t('mailSpam.updated'),'success')
  } catch (cause: any) { showMessage(cause?.response?.data?.detail || cause?.message || t('common.operationFailed'),'error') }
}
const showOnlyUnread = ref(false)
const refreshingSystemEmails = ref(false)
const refreshingHostedEmails = ref(false)
const showEmailModal = ref(false)
const modalEmail = ref<any>(null)
const showBatchAddModal = ref(false)
const batchAddModalRef = ref<any>(null)
const batchAddRunId = ref(0)
const pendingOAuthAccounts = ref<Array<{ email: string; provider: string; protocol?: string }>>([])
const showDownloadDialog = ref(false)
const showGuestRegisterDialog = ref(false)
const guestRegisterFeature = ref('')
const downloadDialogTitle = ref(t('home.desktopRequiredTitle'))
const downloadDialogMessage = ref(t('home.desktopRequiredMessage'))
const showCustomGenerateModal = ref(false)
const showHostedCustomGenerateModal = ref(false)
const showDeleteConfirm = ref(false)
const deleting = ref(false)
const deletingIds = ref<number[]>([])
const deletingBatch = ref(false)
const batchLoginLoading = ref(false)

const openDownloadDesktop = () => {
  showDownloadDialog.value = false

  const userAgent = globalThis.navigator?.userAgent || ''
  const platform = globalThis.navigator?.platform || ''
  const isMac = /Mac|Macintosh|MacIntel/i.test(`${platform} ${userAgent}`)
  const isWindows = /Win/i.test(`${platform} ${userAgent}`)

  if (isMac) {
    globalThis.location.href = DESKTOP_DOWNLOAD_URLS.macos
    return
  }

  if (isWindows) {
    globalThis.location.href = DESKTOP_DOWNLOAD_URLS.windows
    return
  }

  globalThis.location.href = 'https://zjkdongao.cn/download'
}

const openDesktopDownloadDialog = (
  message = t('home.desktopRequiredMessage'),
  title = t('home.desktopRequiredTitle')
) => {
  downloadDialogTitle.value = title
  downloadDialogMessage.value = message
  showDownloadDialog.value = true
}

// 分享相关状态
const showShareModal = ref(false)
const shareMailboxIds = ref<number[]>([])
const shareMailboxes = ref<any[]>([])

// 发送邮件相关状态
const showSendEmailModal = ref(false)
const externalMailboxList = ref<any[]>([])
const smtpAccounts = ref<any[]>([])

// 域名邮箱相关状态
const hostedDomains = ref<any[]>([])
const hostedDomainMailboxes = ref<any[]>([])
const hostedMailboxPage = ref(1)
const hostedMailboxPageSize = ref(50)
const hostedMailboxTotal = ref(0)
const hostedMailboxTotalPages = ref(0)
const hostedMailboxSearchKeyword = ref('')
const hostedGroup = ref(-1)
let hostedSequence = 0
function filterSystem(id: number) {
  mailboxStore.groupFilter = id
  void mailboxStore.fetchMailboxes(1, mailboxStore.pageSize)
}
function filterHosted(id: number) {
  hostedGroup.value = id
  void loadHostedDomainSummary(1)
}
onBeforeUnmount(() => { mailboxStore.groupFilter = -1 })
watch(() => userStore.user?.id, () => {
  mailboxStore.groupFilter = -1
  hostedGroup.value = -1
  hostedSequence++
})
const selectedHostedMailboxId = ref<number | null>(null)
const selectedHostedEmailId = ref<number | null>(null)
const hostedEmails = ref<any[]>([])
const showOnlyUnreadHosted = ref(false)
const hostedEmailPage = ref(1)
const hostedEmailPageSize = ref(20)
const hostedEmailTotal = ref(0)
const hostedSearchKeyword = ref('')

// 外部邮箱相关状态
const selectedExternalMailboxId = ref<number | null>(null)
const selectedExternalMailboxIds = ref<number[]>([])
const selectedExternalEmailId = ref<number | null>(null)
const selectedExternalAuthType = ref<string>('password')
const sendEmailPanelRef = ref<any>(null)
const SendEmailPanel = shallowRef()
let sendEmailPanelLoad: Promise<void> | null = null
async function ensureSendEmailPanel() {
  try {
    if (!SendEmailPanel.value) {
      sendEmailPanelLoad ||= import('@/components/Mail/SendEmailPanel.vue').then(module => {
        SendEmailPanel.value = module.default
      }).catch(error => {
        sendEmailPanelLoad = null
        throw error
      })
      await sendEmailPanelLoad
    }
    await nextTick()
    return sendEmailPanelRef.value
  } catch (error) {
    console.error('加载写信面板失败:', error)
    showMessage(t('common.operationFailed'), 'error')
    return null
  }
}
const outboxListRef = ref<any>(null)
const selectedOutboxMailboxId = ref<number | null>(null)
const selectedOutboxRecord = ref<any>(null)
const externalEmails = ref<any[]>([])
const fetchingExternalEmails = ref(false)
const fetchingSelectedExternalMailboxId = ref<number | null>(null)
const externalHistoryFetchProgress = ref<any>(null)
const showOnlyUnreadExternal = ref(false)
const externalEmailPage = ref(1)
const externalEmailPageSize = ref(20)
const externalSearchKeyword = ref('')
const externalEmailTotal = ref(0)
const externalMailboxAuthTypeMap = ref<Record<number, string>>({})
const externalMailboxEmailMap = ref<Record<number, string>>({})
const externalMailboxRelayFetchMap = ref<Record<number, boolean>>({})
const externalMailboxFetchingIds = ref<number[]>([])
const externalEmailListRequestSeq = ref(0)
const hostedEmailListRequestSeq = ref(0)
const TITLE_ALERT_PREFIX_RE = /^[【\[].*?[】\]]/
const browserBaseTitle = ref(t('home.defaultBrowserTitle'))
const titleAlertHiddenAt = ref(0)
let browserTitleScrollTimer: number | null = null
let browserTitleScrollIndex = 0
let browserTitleScrollSource = ''
let externalAccountsDirty = false
const externalMailRefresh = createRealtimeRefresh(async () => {
  const reloadAccounts = externalAccountsDirty
  externalAccountsDirty = false
  if (mailboxType.value !== 'external' || !userStore.isAuthenticated) return
  const results = await Promise.all([
    selectedExternalMailboxId.value ? queryExternalMailboxEmails() : queryAllExternalEmails(),
    reloadAccounts ? externalMailboxListRef.value?.loadAccounts?.() : undefined
  ])
  if (results.some(result => result === false)) {
    externalAccountsDirty ||= reloadAccounts
    return false
  }
}, { delay: 150 })
const requestExternalMailRefresh = (accounts = false) => {
  externalAccountsDirty ||= accounts
  return externalMailRefresh.request()
}
const loadExternalMailboxEmails = () => requestExternalMailRefresh()
const loadAllExternalEmails = () => requestExternalMailRefresh()
let completedExternalHistoryFetchJobId: number | null = null
let lastExternalHistoryFetchJobId: number | null = null
let lastExternalHistoryFetchNewEmailCount = 0
const titleAlertSeenEmailIds: Record<'system' | 'hosted' | 'external', Set<number>> = {
  system: new Set<number>(),
  hosted: new Set<number>(),
  external: new Set<number>()
}
const titleAlertInitialized: Record<'system' | 'hosted' | 'external', boolean> = {
  system: false,
  hosted: false,
  external: false
}
const pendingTitleAlertEmails = new Map<string, any>()

const hostedDomainNameMap = computed(() =>
  Object.fromEntries(
    hostedDomains.value.map((item: any) => [Number(item.id), item.domain_name || ''])
  )
)

const hostedMailboxItems = computed(() =>
  hostedDomainMailboxes.value.map((item: any) => ({
    ...item,
    domain_name: hostedDomainNameMap.value[Number(item.domain_id)] || item.domain_name || ''
  }))
)

const guestPreviewFeatureLabel = computed(() =>
  mailboxType.value === 'hosted'
    ? t('home.hostedMailbox')
    : mailboxType.value === 'external'
      ? t('home.externalMailbox')
      : t('home.temporaryMailbox')
)

const guestPreviewEmails = computed(() => [])

const guestRegisterMessage = computed(() =>
  t('home.guestRegisterMessage', {
    feature: guestRegisterFeature.value || guestPreviewFeatureLabel.value
  })
)

const guestMailboxesCreatedToday = computed(() =>
  Math.max(
    mailboxStore.guestDailyUsed ?? 0,
    countGuestMailboxesCreatedToday(mailboxStore.guestMailboxes)
  )
)
const guestMailboxLimitReached = computed(() =>
  guestMailboxesCreatedToday.value >= GUEST_MAILBOX_DAILY_LIMIT
)
const systemMailboxActionText = computed(() => {
  if (mailboxStore.claimingMailbox) return t('home.claiming')
  if (userStore.isAuthenticated) return t('home.freeClaimMailbox')
  if (guestMailboxLimitReached.value) return t('home.guestMailboxLimitReached')
  return t('home.freeClaimMailbox')
})

const normalizeMailboxEmail = (email: string) => (email || '').trim().toLowerCase()

const syncMailboxAuthTypeMap = (items: any[]) => {
  for (const item of items || []) {
    const id = Number(item?.id)
    const authType = (item?.auth_type || 'password').toLowerCase()
    if (id) {
      externalMailboxAuthTypeMap.value[id] = authType
      externalMailboxEmailMap.value[id] = normalizeMailboxEmail(item?.email || '')
      externalMailboxRelayFetchMap.value[id] = item?.relay_fetch_enabled === true
    }
  }
  const selected = Number(selectedExternalMailboxId.value || 0)
  if (selected && externalMailboxAuthTypeMap.value[selected]) {
    selectedExternalAuthType.value = externalMailboxAuthTypeMap.value[selected]
  }
  syncRelayForeground()
}

const normalizeBrowserBaseTitle = (title?: string) => {
  const cleaned = String(title || '')
    .replace(TITLE_ALERT_PREFIX_RE, '')
    .trim()
  return cleaned || t('home.defaultBrowserTitle')
}

const rememberBrowserBaseTitle = (title?: string) => {
  browserBaseTitle.value = normalizeBrowserBaseTitle(title || document.title)
}

const getTitleAlertEmailKey = (mailType: 'system' | 'hosted' | 'external', email: any) => {
  const id = Number(email?.id)
  if (!Number.isFinite(id) || id <= 0) {
    return ''
  }
  return `${mailType}:${id}`
}

const getEmailTimestamp = (email: any) => {
  const candidates = [email?.received_at, email?.email_date, email?.created_at]
  for (const value of candidates) {
    if (value === null || value === undefined || value === '') {
      continue
    }
    const timestamp = new Date(value).getTime()
    if (!Number.isNaN(timestamp) && timestamp > 0) {
      return timestamp
    }
	    const numericValue = Number(value)
	    if (Number.isFinite(numericValue) && numericValue > 0) {
	      return numericValue < 1000000000000 ? numericValue * 1000 : numericValue
	    }
  }
  return 0
}

const stopBrowserTitleScroll = (baseTitle?: string) => {
  if (browserTitleScrollTimer !== null) {
    window.clearInterval(browserTitleScrollTimer)
    browserTitleScrollTimer = null
  }
  browserTitleScrollIndex = 0
  browserTitleScrollSource = ''
  if (baseTitle) {
    document.title = baseTitle
  }
}

const startBrowserTitleScroll = (titleText: string) => {
  const text = `${titleText}     `
  if (browserTitleScrollTimer !== null && browserTitleScrollSource === text) {
    return
  }
  if (browserTitleScrollTimer !== null) {
    window.clearInterval(browserTitleScrollTimer)
  }
  browserTitleScrollSource = text
  browserTitleScrollIndex = 0
  document.title = text
  browserTitleScrollTimer = window.setInterval(() => {
    browserTitleScrollIndex = (browserTitleScrollIndex + 1) % text.length
    document.title = `${text.slice(browserTitleScrollIndex)}${text.slice(0, browserTitleScrollIndex)}`
  }, 700)
}

const applyBrowserTitleAlert = () => {
  const baseTitle = normalizeBrowserBaseTitle(browserBaseTitle.value || document.title)
  if (!document.hidden || pendingTitleAlertEmails.size === 0) {
    stopBrowserTitleScroll(baseTitle)
    if (document.title !== baseTitle) {
      document.title = baseTitle
    }
    return
  }

  const pendingEmails = Array.from(pendingTitleAlertEmails.values()).sort(
    (left, right) => getEmailTimestamp(right) - getEmailTimestamp(left)
  )
  const latestCode = String(
    pendingEmails.find((item) => String(item?.verification_code || '').trim())?.verification_code ||
      ''
  ).trim()
  const alertPrefix = latestCode
    ? `来新消息了 ${t('home.titleAlertCode', { code: latestCode })}`
    : pendingTitleAlertEmails.size > 1
      ? `来新消息了 ${t('home.titleAlertNewMailCount', { count: pendingTitleAlertEmails.size })}`
      : `来新消息了 ${t('home.titleAlertNewMail')}`

  startBrowserTitleScroll(`${alertPrefix} ${baseTitle}`)
}

const clearBrowserTitleAlerts = () => {
  pendingTitleAlertEmails.clear()
  applyBrowserTitleAlert()
}

const registerTitleAlertEmails = (
  mailType: 'system' | 'hosted' | 'external',
  emails: any[] = []
) => {
  const seenIds = titleAlertSeenEmailIds[mailType]
  if (!titleAlertInitialized[mailType]) {
    for (const email of emails) {
      const emailId = Number(email?.id)
      if (Number.isFinite(emailId) && emailId > 0) {
        seenIds.add(emailId)
      }
    }
    titleAlertInitialized[mailType] = true
    return
  }

  for (const email of emails) {
    const emailId = Number(email?.id)
    if (!Number.isFinite(emailId) || emailId <= 0) {
      continue
    }

    const alertKey = getTitleAlertEmailKey(mailType, email)
    const isUnread = !email?.is_read
    const emailTimestamp = getEmailTimestamp(email)
    const isNewAfterHidden =
      titleAlertHiddenAt.value > 0 && (emailTimestamp <= 0 || emailTimestamp > titleAlertHiddenAt.value)

    if (document.hidden && isUnread && isNewAfterHidden && !seenIds.has(emailId) && alertKey) {
      pendingTitleAlertEmails.set(alertKey, email)
    }
    if (!isUnread && alertKey) {
      pendingTitleAlertEmails.delete(alertKey)
    }

    seenIds.add(emailId)
  }

  applyBrowserTitleAlert()
}

const loadTitleAlertEmailsByType = async (mailType: 'system' | 'hosted' | 'external') => {
  if (mailType === 'system' && !userStore.isAuthenticated) {
    const tempMailboxId = Number(mailboxStore.tempMailbox?.id || 0)
    if (!tempMailboxId) {
      return []
    }
    const response: any = await mailboxAPI.getTempMailboxEmails(tempMailboxId, {
      page: 1,
      page_size: 20
    }, String((mailboxStore.tempMailbox as any)?.claim_token || ''))
    return response.code === 0 && response.data ? response.data.emails || [] : []
  }

  if (!userStore.isAuthenticated) {
    return []
  }

  const response: any = await emailAPI.getUserEmails({
    type: mailType,
    page: 1,
    page_size: 20
  })
  if (response.code !== 0 || !response.data) {
    return []
  }

  if (mailType === 'hosted') {
    return normalizeHostedEmailRows(response.data.emails || [])
  }
  return response.data.emails || []
}

const handleBrowserVisibilityChange = () => {
  if (document.hidden) {
    titleAlertHiddenAt.value = Date.now()
    rememberBrowserBaseTitle()
    return
  }

  titleAlertHiddenAt.value = 0
  clearBrowserTitleAlerts()
  rememberBrowserBaseTitle()
}

const usesRelayForeground = () => {
  if (!isTauri()) return false
  const mailboxId = Number(selectedExternalMailboxId.value || 0)
  if (!userStore.isAuthenticated || mailboxType.value !== 'external' || currentView.value !== 'emails') {
    return false
  }
  if (!mailboxId) return false
  return (
    externalMailboxRelayFetchMap.value[mailboxId] === true &&
    supportsExternalMailboxRelay(externalMailboxEmailMap.value[mailboxId] || '')
  )
}

const clearRelayForeground = () => desktopExternalMailSync.setRelayForeground(0)
const syncRelayForeground = () => desktopExternalMailSync.setRelayForeground(
  usesRelayForeground() && !fetchingExternalEmails.value && fetchingSelectedExternalMailboxId.value === null
    ? Number(selectedExternalMailboxId.value) : 0
)
const renewRelayForeground = () => desktopExternalMailSync.setRelayForeground(
  usesRelayForeground() && !fetchingExternalEmails.value && fetchingSelectedExternalMailboxId.value === null
    ? Number(selectedExternalMailboxId.value) : 0, true
)

const syncMailCollectionDemand = () => {
  if (mailboxType.value === 'external' && userStore.isAuthenticated) syncRelayForeground()
  else clearRelayForeground()
}

const setExternalMailboxFetchingIds = (ids: number[]) => {
  externalMailboxFetchingIds.value = Array.from(
    new Set(ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
  )
}

const addExternalMailboxFetchingIds = (ids: number[]) => {
  const nextIds = ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
  if (nextIds.length === 0) return
  externalMailboxFetchingIds.value = Array.from(
    new Set([...externalMailboxFetchingIds.value, ...nextIds])
  )
}

const clearExternalMailboxFetchingIds = () => {
  externalMailboxFetchingIds.value = []
}

const removeExternalMailboxFetchingIds = (ids: number[]) => {
  const removing = new Set(
    ids.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)
  )
  externalMailboxFetchingIds.value = externalMailboxFetchingIds.value.filter(
    (id) => !removing.has(id)
  )
}

const markRecoveredMailboxAsPassword = (mailboxId: number) => {
  externalMailboxAuthTypeMap.value[mailboxId] = 'password'
  if (selectedExternalMailboxId.value === mailboxId) {
    selectedExternalAuthType.value = 'password'
  }
}

const loadExternalMailboxAccountById = async (mailboxId: number) => {
  if (isTauri()) {
    const accounts = await getDesktopMailboxAccounts()
    return accounts.find((item: any) => Number(item?.id) === Number(mailboxId)) || null
  }
  const response: any = await batchLoginAPI.getAllAccounts(100, {
    suppressErrorMessage: true
  })
  if (response.code !== 0) {
    throw new Error(response.message || t('home.loadMailboxInfoFailed'))
  }
  const accounts = response.data?.accounts || []
  return accounts.find((item: any) => Number(item?.id) === Number(mailboxId)) || null
}

const loadMailboxRuntimeProxy = async (mailboxId: number) => {
  if (!mailboxId) return null
  if (isTauri()) return getDesktopRuntimeProxy(mailboxId)
  const response: any = await mailboxProxyApi.getRuntimeProxy(mailboxId)
  if (response.code !== 0) throw new Error(response.message || '获取代理配置失败')
  return response?.data?.runtime_proxy || null
}

const previewMailboxRuntimeProxy = async (email: string, oauthProvider: string | null = null, proxyId: number | null = null) => {
  if (!email && !proxyId) return null
  const response: any = await mailboxProxyApi.previewRuntimeProxy({
    email,
    oauth_provider: oauthProvider || null,
    proxy_id: proxyId || null
  })
  if (response.code !== 0) throw new Error(response.message || '获取代理配置失败')
  return response?.data?.runtime_proxy || null
}

const fetchExternalMailboxThroughRelay = async (account: any) => {
  const response: any = await batchLoginAPI.fetchExternalMailboxOnline(account.id)
  if (response.code !== 0) {
    throw new Error(response.message || t('home.fetchFailed'))
  }

  return Number(response.data?.new_email_count || 0)
}

const enableExternalMailboxRelayFetch = async (mailboxId: number) => {
  if (!isTauri() || !mailboxId || externalMailboxRelayFetchMap.value[mailboxId] === true) return
  try {
    const response = await batchLoginAPI.updateExternalMailboxRelayFetchMode(mailboxId, true)
    if (response.code !== 0) {
      console.warn(response.message || '保存国内线路收信设置失败')
      return
    }
    externalMailboxRelayFetchMap.value[mailboxId] = true
    if (Number(selectedExternalMailboxId.value || 0) === mailboxId) {
      renewRelayForeground()
    }
  } catch (error) {
    console.warn('保存国内线路收信设置失败:', error)
  }
}

const openOAuthReauthorizeModal = async (account: any) => {
  const provider = resolveOAuthProviderByEmail(
    account?.email || '',
    account?.oauth_provider || account?.provider || ''
  )
  if (!provider) {
    throw new Error(t('home.oauthReauthorizeUnsupported'))
  }

  pendingOAuthAccounts.value = [{ email: account.email, provider, protocol: account.protocol }]
  showBatchAddModal.value = true
  await nextTick()
  batchAddModalRef.value?.clearResults?.()
  batchAddModalRef.value?.addOAuthAccounts?.(pendingOAuthAccounts.value)
  await nextTick()
  await batchAddModalRef.value?.startOAuthAuthorization?.()
}

const fetchOAuthMailboxOnceById = async (
  tauriInvoke: any,
  mailboxId: number,
  options: { account?: any; allowInteractiveReauth?: boolean } = {}
) => {
  const token = localStorage.getItem('token') || ''
  const serverUrl = getServerUrl()
  const account = options.account || (await loadExternalMailboxAccountById(mailboxId))
  if (account?.protocol === 'graph') return fetchExternalMailboxThroughRelay(account)
  const runtimeProxy = await loadMailboxRuntimeProxy(mailboxId)

  try {
    const fetchResult = await runDesktopOAuthMailboxAction(mailboxId, async (tokenPayload) => {
      return invokeDesktopMailboxFetch(tauriInvoke, {
        forceStatusSync: !!account?.status && account.status !== 'active',
        mailboxId,
        email: tokenPayload.email,
        password: '',
        protocol: 'imap',
        host: tokenPayload.imap_host,
        port: tokenPayload.imap_port,
        token,
        serverUrl,
        authType: 'oauth2',
        accessToken: tokenPayload.access_token,
        proxy: runtimeProxy
      })
    })

    return Number(fetchResult?.count || 0)
  } catch (error: any) {
    if (!account || isOutlookImapDisconnected(error)) {
      throw error
    }

    if (String(account?.password || '').trim()) {
      const recoverResult = await tauriInvoke('recover_and_fetch_external_mailbox', {
        mailboxId,
        token,
        serverUrl
      })
      markRecoveredMailboxAsPassword(mailboxId)
      await batchLoginAPI.updateMailboxStatus(mailboxId, 'active')
      return Number(recoverResult?.count || 0)
    }

    if (options.allowInteractiveReauth) {
      await openOAuthReauthorizeModal(account)
      throw new Error('__oauth_reauthorizing__')
    }

    throw error
  }
}

const MAILBOX_TYPE_STORAGE_KEY = 'portal_home_mailbox_type'
const saveMailboxType = (type: 'system' | 'hosted' | 'external') => {
  try {
    localStorage.setItem(MAILBOX_TYPE_STORAGE_KEY, type)
  } catch {
    // ignore
  }
}

const promptGuestRegister = (feature = guestPreviewFeatureLabel.value) => {
  guestRegisterFeature.value = feature
  showGuestRegisterDialog.value = true
}

const handleGuestRegisterConfirm = () => {
  showGuestRegisterDialog.value = false
  router.push('/login?mode=register')
}

// 保存每个Tab的选中邮件
const systemSelectedEmail = ref<any>(null)
const hostedSelectedEmail = ref<any>(null)
const externalSelectedEmail = ref<any>(null)

const normalizeIds = (ids: number[] = []) =>
  Array.from(
    new Set(ids.map((item) => Number(item)).filter((item) => Number.isFinite(item) && item > 0))
  )

const getCurrentEmailBatchSelectedIds = () => {
  const currentListRef =
    mailboxType.value === 'system'
      ? systemEmailListRef.value
      : mailboxType.value === 'hosted'
        ? hostedEmailListRef.value
        : externalEmailListRef.value

  const rawIds = currentListRef?.selectedIds
  const selectedIds = Array.isArray(rawIds)
    ? rawIds
    : Array.isArray(rawIds?.value)
      ? rawIds.value
      : []

  return normalizeIds(selectedIds)
}

const resolvePendingEmailDeleteIds = () => {
  if (!deletingBatch.value) {
    return normalizeIds(deletingIds.value)
  }

  const currentIds = getCurrentEmailBatchSelectedIds()
  return currentIds.length ? currentIds : normalizeIds(deletingIds.value)
}

const pendingEmailDeleteCount = computed(() => resolvePendingEmailDeleteIds().length)

const closeDeleteEmailConfirm = () => {
  showDeleteConfirm.value = false
  deletingIds.value = []
  deletingBatch.value = false
}

const isExternalEmailRecord = (email: any) =>
  Boolean(email) && String(email?.mailbox_type || '') === 'external'

const isHostedEmailRecord = (email: any) =>
  Boolean(email) && String(email?.mailbox_type || '') === 'hosted'

const isSystemEmailRecord = (email: any) =>
  Boolean(email) && !isExternalEmailRecord(email) && !isHostedEmailRecord(email)

const clearSavedSelectedEmails = (matcher: (email: any) => boolean) => {
  if (matcher(systemSelectedEmail.value)) {
    systemSelectedEmail.value = null
  }
  if (matcher(hostedSelectedEmail.value)) {
    hostedSelectedEmail.value = null
  }
  if (matcher(externalSelectedEmail.value)) {
    externalSelectedEmail.value = null
  }
  if (matcher(mailStore.selectedEmail)) {
    mailStore.clearSelectedEmail()
  }
}

const normalizeHostedEmailRows = (items: any[] = []) =>
  items.map((item: any) => ({
    ...item,
    mailbox_type: 'hosted'
  }))

const loadHostedDomainSummary = async (
  page = hostedMailboxPage.value,
  search = hostedMailboxSearchKeyword.value
) => {
  const sequence = ++hostedSequence
  try {
    const [domainsResponse, mailboxesResponse] = await Promise.all([
      hostedDomainAPI.listAllDomains(),
      mailboxAPI.getMailboxes({
        mailbox_type: 'hosted',
        ...(hostedGroup.value >= 0 ? { group_id: hostedGroup.value } : {}),
        page,
        page_size: hostedMailboxPageSize.value,
        ...(String(search || '').trim() ? { search: String(search || '').trim() } : {})
      })
    ])

    if (sequence !== hostedSequence) return
    if (domainsResponse.code === 0 && domainsResponse.data) {
      hostedDomains.value = domainsResponse.data.items || []
    }

    if (mailboxesResponse.code === 0 && mailboxesResponse.data) {
      hostedDomainMailboxes.value = mailboxesResponse.data.mailboxes || []
      hostedMailboxPage.value = Number(mailboxesResponse.data.pagination?.page || page)
      hostedMailboxTotal.value = Number(
        mailboxesResponse.data.pagination?.total || hostedDomainMailboxes.value.length
      )
      hostedMailboxTotalPages.value = Number(mailboxesResponse.data.pagination?.total_pages || 1)
      if (
        selectedHostedMailboxId.value &&
        !hostedDomainMailboxes.value.some(
          (item: any) => Number(item.id) === Number(selectedHostedMailboxId.value)
        )
      ) {
        selectedHostedMailboxId.value = null
      }
    }
  } catch (error) {
    console.error('加载域名邮箱概览失败:', error)
  }
}

const handleHostedMailboxPageChange = async (page: number) => {
  hostedMailboxPage.value = page
  await loadHostedDomainSummary(page)
}

const handleHostedMailboxSearch = async (keyword: string) => {
  hostedMailboxSearchKeyword.value = String(keyword || '').trim()
  hostedMailboxPage.value = 1
  await loadHostedDomainSummary(1, hostedMailboxSearchKeyword.value)
}

const resolvePreferredHostedDomainId = () => {
  if (selectedHostedMailboxId.value) {
    const selectedMailbox = hostedDomainMailboxes.value.find(
      (item: any) => Number(item.id) === Number(selectedHostedMailboxId.value)
    )
    if (String(selectedMailbox?.access_mode || '') === 'public_claim') {
      return null
    }
    const selectedDomainId = Number(selectedMailbox?.domain_id || 0)
    if (selectedDomainId) {
      return selectedDomainId
    }
  }

  const verifiedDomains = hostedDomains.value.filter(
    (item: any) => {
      const verificationStatus = String(
        item?.verification_status || item?.status || ''
      ).toLowerCase()
      return item?.is_active !== false && verificationStatus === 'verified'
    }
  )
  if (!verifiedDomains.length) {
    return null
  }
  const randomDomain = verifiedDomains[Math.floor(Math.random() * verifiedDomains.length)]
  const verifiedDomainId = Number(randomDomain?.id || 0)
  return verifiedDomainId || null
}

const generateHostedMailbox = async () => {
  const preferredDomainId = resolvePreferredHostedDomainId()
  const payload: Record<string, any> = {
    mailbox_type: 'hosted',
    auto_local_part: true
  }
  if (preferredDomainId) {
    payload.domain_id = preferredDomainId
  }

  const result = await mailboxStore.allocateMailbox(payload)

  if (!result.success) {
    showMessage(result.error || t('home.generateMailboxFailed'), 'error')
    return
  }

  showMessage(t('home.hostedMailboxCreated'), 'success')
  await loadHostedDomainSummary()
  selectedHostedMailboxId.value = null
  selectedHostedEmailId.value = null
  hostedEmailPage.value = 1
  await loadHostedEmails(1)
}

const handleSystemEmailsDeleted = (ids: number[] = []) => {
  const normalizedIds = normalizeIds(ids)
  if (!normalizedIds.length) return

  const idSet = new Set(normalizedIds)
  mailStore.removeEmails(normalizedIds)
  clearSavedSelectedEmails((email) => isSystemEmailRecord(email) && idSet.has(Number(email?.id)))
}

const handleExternalEmailsDeleted = (ids: number[] = []) => {
  const normalizedIds = normalizeIds(ids)
  if (!normalizedIds.length) return

  const idSet = new Set(normalizedIds)
  removeExternalEmailsByIds(normalizedIds)
  clearSavedSelectedEmails((email) => isExternalEmailRecord(email) && idSet.has(Number(email?.id)))
}

const handleHostedEmailsDeleted = (ids: number[] = []) => {
  const normalizedIds = normalizeIds(ids)
  if (!normalizedIds.length) return

  const idSet = new Set(normalizedIds)
  removeHostedEmailsByIds(normalizedIds)
  clearSavedSelectedEmails((email) => isHostedEmailRecord(email) && idSet.has(Number(email?.id)))
}

const handleSystemMailboxesDeleted = (ids: number[] = []) => {
  const normalizedIds = normalizeIds(ids)
  if (!normalizedIds.length) return

  const idSet = new Set(normalizedIds)
  mailboxStore.removeMailboxes(normalizedIds)
  mailStore.removeEmailsByMailboxIds(normalizedIds)
  if (selectedMailboxId.value && idSet.has(Number(selectedMailboxId.value))) {
    selectedMailboxId.value = null
  }
  clearSavedSelectedEmails(
    (email) => isSystemEmailRecord(email) && idSet.has(Number(email?.mailbox_id))
  )
}

const handleExternalMailboxesDeleted = (ids: number[] = []) => {
  const normalizedIds = normalizeIds(ids)
  if (!normalizedIds.length) return

  const idSet = new Set(normalizedIds)
  externalMailboxListRef.value?.removeAccounts?.(normalizedIds)
  removeExternalEmailsByMailboxIds(normalizedIds)
  selectedExternalMailboxIds.value = selectedExternalMailboxIds.value.filter(
    (id) => !idSet.has(Number(id))
  )
  clearSavedSelectedEmails(
    (email) => isExternalEmailRecord(email) && idSet.has(Number(email?.mailbox_id))
  )
}

const handleHostedMailboxesDeleted = (ids: number[] = []) => {
  const normalizedIds = normalizeIds(ids)
  if (!normalizedIds.length) return

  const idSet = new Set(normalizedIds)
  hostedDomainMailboxes.value = hostedDomainMailboxes.value.filter(
    (item: any) => !idSet.has(Number(item.id))
  )
  removeHostedEmailsByMailboxIds(normalizedIds)
  if (selectedHostedMailboxId.value && idSet.has(Number(selectedHostedMailboxId.value))) {
    selectedHostedMailboxId.value = null
  }
  clearSavedSelectedEmails(
    (email) => isHostedEmailRecord(email) && idSet.has(Number(email?.mailbox_id))
  )
}

// 批量模式互斥：邮箱批量开启时，关闭邮件批量
const handleMailboxBatchStart = () => {
  console.log('🔵 邮箱批量模式开启，关闭邮件批量模式')
  if (systemMailboxListRef.value?.cancelBatchMode) {
    systemMailboxListRef.value.cancelBatchMode()
  }
  if (hostedMailboxListRef.value?.cancelBatchMode) {
    hostedMailboxListRef.value.cancelBatchMode()
  }
  if (externalMailboxListRef.value?.cancelBatchMode) {
    externalMailboxListRef.value.cancelBatchMode()
  }
  // 关闭系统邮件列表的批量模式
  if (systemEmailListRef.value?.cancelBatchMode) {
    systemEmailListRef.value.cancelBatchMode()
  }
  if (hostedEmailListRef.value?.cancelBatchMode) {
    hostedEmailListRef.value.cancelBatchMode()
  }
  // 关闭外部邮件列表的批量模式
  if (externalEmailListRef.value?.cancelBatchMode) {
    externalEmailListRef.value.cancelBatchMode()
  }
}

const handleSystemMailboxEntryAction = async () => {
  if (!userStore.isAuthenticated) {
    const result = await mailboxStore.getTempMailbox()
    showMessage(
      result.success
        ? t('home.allocateMailboxSuccess')
        : result.error || t('home.allocateMailboxFailed'),
      result.success ? 'success' : 'error'
    )
    return
  }
  await allocateMailbox()
}

const handleSystemCustomGenerateAction = () => {
  if (!userStore.isAuthenticated) {
    promptGuestRegister(t('home.temporaryMailbox'))
    return
  }
  showCustomGenerateModal.value = true
}

const handleHostedGenerateAction = async () => {
  if (!userStore.isAuthenticated) {
    promptGuestRegister(t('home.hostedMailbox'))
    return
  }
  await generateHostedMailbox()
}

const handleHostedCustomGenerateAction = () => {
  if (!userStore.isAuthenticated) {
    promptGuestRegister(t('home.hostedMailbox'))
    return
  }
  showHostedCustomGenerateModal.value = true
}

const handleExternalAddMailboxAction = async () => {
  if (!userStore.isAuthenticated) {
    promptGuestRegister(t('home.externalMailbox'))
    return
  }
  await handleBatchLogin()
}

// 切换邮箱类型
const switchMailboxType = async (type: 'system' | 'hosted' | 'external') => {
  currentView.value = 'emails'
  mobileActivePane.value = folder.value === 'inbox' ? 'left' : 'middle'
  // 保存当前Tab的选中邮件
  if (mailboxType.value === 'system') {
    systemSelectedEmail.value = mailStore.selectedEmail
  } else if (mailboxType.value === 'hosted') {
    hostedSelectedEmail.value = mailStore.selectedEmail
  } else {
    externalSelectedEmail.value = mailStore.selectedEmail
  }

  // 切换类型
  mailboxType.value = type
  saveMailboxType(type)

  if (!userStore.isAuthenticated) {
    if (type === 'system') {
      mailStore.selectedEmail = systemSelectedEmail.value
    } else {
      mailStore.clearSelectedEmail()
    }
    syncMailCollectionDemand()
    return
  }

  // 恢复目标Tab的选中邮件
  if (type === 'system') {
    mailStore.selectedEmail = systemSelectedEmail.value
    const params = {
      page: mailStore.currentPage,
      page_size: 20,
      ...(showOnlyUnread.value ? { unread: true } : {}),
      ...(mailStore.searchKeyword ? { search: mailStore.searchKeyword } : {})
    }
    await Promise.all([
      mailboxStore.fetchMailboxes(),
      selectedMailboxId.value
        ? mailStore.fetchMailboxEmails(selectedMailboxId.value, params)
        : mailStore.fetchUserEmails(params.page, 20, false, showOnlyUnread.value || undefined, params.search)
    ])
  } else if (type === 'hosted') {
    mailStore.selectedEmail = hostedSelectedEmail.value
    await Promise.all([loadHostedDomainSummary(), loadHostedEmails()])
  } else {
    mailStore.selectedEmail = externalSelectedEmail.value

    // 加载外部邮箱列表
    await Promise.all([
      externalMailboxListRef.value?.loadAccounts?.(),
      loadSmtpAccounts(),
      loadAllExternalEmails()
    ])
    await resumeExternalHistoryFetchStatus()
  }

  syncMailCollectionDemand()
}

// 批量登录 - 打开添加账号弹窗
const handleBatchLogin = async () => {
  showBatchAddModal.value = true
}

// OAuth2 授权登录（Outlook / Gmail）
const handleOAuth2Login = async (provider: string) => {
  try {
    const res = await batchLoginAPI.getOAuth2AuthUrl(provider)
    if (res.code === 0 && res.data?.auth_url) {
      // 打开授权页面（桌面端优先系统浏览器）
      if (isAndroidApp()) {
        await invokeMobile('open_external_url', { url: res.data.auth_url })
      } else if (isTauri()) {
        try {
          const { open } = await import('@tauri-apps/plugin-shell')
          await open(res.data.auth_url)
        } catch {
          window.open(res.data.auth_url, '_blank')
        }
      } else {
        window.open(res.data.auth_url, '_blank')
      }
      showMessage(
        t('home.openingOauthPage', { provider: provider === 'microsoft' ? 'Outlook' : 'Gmail' }),
        'success'
      )
    } else {
      showMessage(res.message || t('login.getAuthLinkFailed'), 'error')
    }
  } catch (e: any) {
    showMessage(e.message || t('login.getAuthLinkFailed'), 'error')
  }
}

// 处理分享邮箱
const handleShareMailboxes = async (mailboxes: any[]) => {
  console.log('🔵 首页 - 处理分享邮箱', mailboxes)
  let resolvedMailboxes = mailboxes

  if (mailboxType.value === 'system' && userStore.isAuthenticated && mailboxes.length > 0) {
    const selectedEmailSet = new Set(
      mailboxes
        .map((item) => normalizeMailboxEmail(item?.email || item?.email_address || ''))
        .filter(Boolean)
    )
    const refreshResult = await mailboxStore.fetchMailboxes(
      mailboxStore.currentPage,
      mailboxStore.pageSize,
      mailboxStore.searchKeyword
    )
    if (refreshResult.success && selectedEmailSet.size > 0) {
      const refreshedMailboxes = mailboxStore.mailboxes.filter((item: any) =>
        selectedEmailSet.has(normalizeMailboxEmail(item?.email || item?.email_address || ''))
      )
      if (refreshedMailboxes.length === selectedEmailSet.size) {
        resolvedMailboxes = refreshedMailboxes
      }
    }
  }

  shareMailboxes.value = resolvedMailboxes
  shareMailboxIds.value = resolvedMailboxes.map((m) => m.id)
  showShareModal.value = true
}

// 关闭分享弹窗
const handleCloseShareModal = () => {
  showShareModal.value = false
  // 延迟重置，等待动画完成
  setTimeout(() => {
    shareMailboxIds.value = []
    shareMailboxes.value = []
  }, 300)
}

// 分享成功
const handleShareSuccess = (data: any) => {
  console.log('🔵 分享成功', data)
  showMessage(t('home.shareCreated'), 'success')
}

const loadSmtpAccounts = async () => {
  try {
    const response = await smtpAccountsAPI.getAccounts()
    if (response.code === 0) {
      smtpAccounts.value = response.data?.accounts || []
    }
  } catch (error) {
    console.error('获取 SMTP 账号列表失败:', error)
  }
}

// 打开发送邮件弹窗
const openSendEmailModal = async () => {
  // 先加载外部邮箱列表
  try {
    const response = await batchLoginAPI.getAccounts(1, 100)
    if (response.code === 0 && response.data) {
      externalMailboxList.value = response.data.accounts || []
      if (externalMailboxList.value.length === 0) {
        showMessage(t('home.addExternalFirst'), 'error')
        return
      }
      showSendEmailModal.value = true
    }
  } catch (error) {
    console.error('获取邮箱列表失败:', error)
    showMessage(t('home.fetchMailboxListFailed'), 'error')
  }
}

// 邮件发送成功回调
const handleEmailSent = () => {
  // 刷新已发送邮件列表（如果有的话）
  if (selectedExternalMailboxId.value) {
    loadExternalMailboxEmails()
  } else {
    loadAllExternalEmails()
  }
}

const handleCloseBatchAddModal = () => {
  showBatchAddModal.value = false
  batchAddRunId.value += 1
}

// 批量添加账号
const handleBatchAddAccounts = async (accounts: any[]) => {
  const currentBatchAddRunId = batchAddRunId.value
  const isBatchAddCancelled = () =>
    currentBatchAddRunId !== batchAddRunId.value || !showBatchAddModal.value

  batchLoginLoading.value = true

  // 初始化结果列表（全部邮箱）
  if (batchAddModalRef.value) {
    batchAddModalRef.value.initResults(
      accounts.map((account: any, index: number) => ({
        row_id: String(account?.row_id || `${index}-${account?.email || 'unknown'}`),
        email: account.email
      }))
    )
  }

  // 清空待授权列表
  pendingOAuthAccounts.value = []

  try {
    let successCount = 0
    let failCount = 0
    let skippedCount = 0
    const pendingOAuthSet = new Set<string>()

    const normalizeEmail = (email: string) => (email || '').trim().toLowerCase()
    const resolveAccountRowKey = (account: any, index = 0) =>
      String(account?.row_id || `${index}-${account?.email || 'unknown'}`)

    const isAlreadyAddedMessage = (message: string) => {
      const text = (message || '').toLowerCase()
      return (
        text.includes('已添加过') ||
        text.includes('无需重复添加') ||
        text.includes('already added') ||
        text.includes('already exists')
      )
    }

    const resolveErrorMessage = (error: any) =>
      normalizeOAuthRecoveryErrorMessage(
        error?.response?.data?.message || error?.message || String(error || '')
      )

    const updatePendingForAccount = (account: any, index: number, message?: string) => {
      if (isBatchAddCancelled()) return
      batchAddModalRef.value?.updatePending?.(resolveAccountRowKey(account, index), message)
    }

    const updateResultForAccount = (
      account: any,
      index: number,
      status: 'success' | 'error' | 'skipped',
      message?: string
    ) => {
      if (isBatchAddCancelled()) return
      batchAddModalRef.value?.updateResult?.(resolveAccountRowKey(account, index), status, message)
    }

    const startBatchAddProgressHints = (accountData: any, account: any, index: number) => {
      const timers: number[] = []
      const pushHint = (message: string) => {
        updatePendingForAccount(account, index, message)
      }

      const protocol = String(accountData.protocol || 'auto').toLowerCase()
      const isCustom = Boolean(
        (protocol === 'imap' && accountData.imap_host) ||
        (protocol === 'pop3' && accountData.pop3_host)
      )

      if (protocol === 'auto') {
        pushHint('正在自动识别协议')
        timers.push(window.setTimeout(() => pushHint('正在尝试 IMAP 协议'), 300))
        timers.push(window.setTimeout(() => pushHint('正在尝试 POP3 协议'), 1600))
      } else if (protocol === 'pop3') {
        pushHint(isCustom ? '正在尝试自定义 POP3 协议' : '正在尝试 POP3 协议')
      } else {
        pushHint(isCustom ? '正在尝试自定义 IMAP 协议' : '正在尝试 IMAP 协议')
      }

      if (accountData.verify_smtp !== false) {
        const smtpDelay = protocol === 'auto' ? 2800 : 1200
        timers.push(window.setTimeout(() => pushHint('正在尝试 SMTP 验证'), smtpDelay))
      }

      return () => {
        timers.forEach(timer => window.clearTimeout(timer))
      }
    }

    const markNoNeedOAuth = (account: any, index = 0) => {
      skippedCount++
      updateResultForAccount(account, index, 'success', t('home.batchAddAlreadyExists'))
    }

    const enqueueOAuthPending = (email: string, provider: string, protocol?: string) => {
      const key = `${provider}:${normalizeEmail(email)}`
      if (pendingOAuthSet.has(key)) return
      pendingOAuthSet.add(key)
      pendingOAuthAccounts.value.push({ email, provider, protocol })
    }

    const existingEmailSet = new Set<string>()
    try {
      const existingResponse: any = await batchLoginAPI.getAllAccounts(100, {
        suppressErrorMessage: true
      })
      if (existingResponse.code === 0) {
        const existingAccounts = existingResponse.data?.accounts || []
        existingAccounts.forEach((item: any) => {
          const email = normalizeEmail(item?.email || '')
          if (email) existingEmailSet.add(email)
        })
      }
    } catch (error) {
      console.warn('批量添加前置查重失败，继续走后端查重:', error)
    }

    const accountsToAdd = accounts.filter((account: any) => {
      const email = normalizeEmail(account?.email || '')
      if (!email || !existingEmailSet.has(email)) return true
      markNoNeedOAuth(account)
      return false
    })

    // ========== OAuth Token 批量导入（4段格式：邮箱----密码----Client_ID----Refresh_Token） ==========
    const providerFor = (account: any) => account.protocol === 'graph' ? 'microsoft' : resolveOAuthProviderByEmail(account.email)
    const isTokenImport = (account: any) => !!(account.oauth_refresh_token && account.oauth_client_id && providerFor(account))
    const tokenAccounts = accountsToAdd.filter(isTokenImport)
    const normalAccounts = accountsToAdd.filter(account => !isTokenImport(account))

      await runPromisePool(
        tokenAccounts,
        DEFAULT_BATCH_LOGIN_OAUTH_TOKEN_CONCURRENCY,
        async (account: any, index: number) => {
        if (isBatchAddCancelled()) return
        try {
          const provider = providerFor(account)
          if (!provider) {
            throw new Error(t('home.oauthReauthorizeUnsupported'))
          }
          let refreshedToken: any = null

          if (provider === 'microsoft' && account.protocol !== 'graph') {
            if (isTauri()) {
              const tauriInvoke = await getTauriInvoke()
              if (!tauriInvoke) {
                throw new Error(t('home.desktopApiNotReady'))
              }

              updatePendingForAccount(account, index, '正在本地刷新 Token')
              refreshedToken = await tauriInvoke('refresh_oauth2_token_locally', {
                provider,
                email: account.email,
                refreshToken: account.oauth_refresh_token,
                clientId: account.oauth_client_id
              })
            }
          }

          updatePendingForAccount(account, index, '正在写入账号')
          const importItems = [{
            email: account.email,
            provider,
            ...(account.protocol === 'graph' ? { protocol: 'graph' } : { password: account.password }),
            refresh_token: refreshedToken?.refresh_token || account.oauth_refresh_token,
            client_id: account.oauth_client_id,
            access_token: refreshedToken?.access_token,
            expires_at: refreshedToken?.expires_at
          }]

          const res = await batchLoginAPI.batchImportOAuth2(importItems)
          const importResults = res.data?.results || res.results || []
          const r = importResults[0]
          if (!r) {
            throw new Error(res.message || t('home.oauthTokenImportFailed'))
          }
          if (r.success) {
            successCount++
            updateResultForAccount(
              account,
              index,
              'success',
              account.protocol === 'graph' ? t('batchAdd.graphActive')
                : t('home.oauthTokenImportSuccess', { status: t('home.manualFetchReadySuffix') })
            )
          } else {
            failCount++
            updateResultForAccount(account, index, 'error', r.error || t('home.oauthTokenImportFailed'))
          }
        } catch (error: any) {
          failCount++
          updateResultForAccount(account, index, 'error', resolveErrorMessage(error))
        }
      }
    )

    // ========== 普通账号：走密码登录流程 ==========
    const processNormalAccount = async (account: any, index: number) => {
      if (isBatchAddCancelled()) return
      const oauthProvider = providerFor(account)

      if (account.oauth_only && oauthProvider) {
        enqueueOAuthPending(account.email, oauthProvider, account.protocol)
        if (account.protocol === 'graph') updatePendingForAccount(account, index, t('batchAdd.authPending'))
        else updateResultForAccount(account, index, 'error', t('home.oauthAuthorizationRequired'))
        return
      }

      try {
        const accountData: any = {
          email: account.email,
          password: account.password,
          protocol: account.protocol || 'auto',
          verify_smtp: account.verify_smtp !== false
        }

        if (account.pop3_host && account.pop3_port) {
          accountData.pop3_host = account.pop3_host
          accountData.pop3_port = account.pop3_port
        }

        if (account.imap_host && account.imap_port) {
          accountData.imap_host = account.imap_host
          accountData.imap_port = account.imap_port
        }

        if (isTauri() || isAndroidApp()) {
          try {
            const tauriInvoke = await getTauriInvoke()
            if (!tauriInvoke) {
              throw new Error(t('home.desktopApiNotReady'))
            }
            const previewRuntimeProxy = isAndroidApp() ? null : await previewMailboxRuntimeProxy(
              accountData.email,
              oauthProvider,
              Number(account.proxy_id || 0) || null
            )
            if (account.proxy_id && !previewRuntimeProxy) {
              throw new Error('所选代理当前不可用，请更换后重试')
            }
            const stopProgressHints = startBatchAddProgressHints(accountData, account, index)

            let result: any = null
            let localVerifyError = ''
            let localVerifyFailure: any = null
            try {
              try {
                result = await tauriInvoke('add_external_mailbox', {
                  email: accountData.email,
                  password: accountData.password,
                  protocol: accountData.protocol,
                  host: accountData.protocol === 'imap'
                    ? accountData.imap_host
                    : accountData.protocol === 'pop3'
                      ? accountData.pop3_host
                      : null,
                  port: accountData.protocol === 'imap'
                    ? accountData.imap_port
                    : accountData.protocol === 'pop3'
                      ? accountData.pop3_port
                      : null,
                  verifySmtp: accountData.verify_smtp !== false,
                  proxy: previewRuntimeProxy
                })
              } catch (error: any) {
                localVerifyFailure = error
                localVerifyError = resolveErrorMessage(error)
                if (
                  isAndroidApp() || !supportsExternalMailboxRelay(accountData.email) ||
                  !isExternalMailboxNetworkFailure(error)
                ) {
                  throw error
                }
              }
            } finally {
              stopProgressHints()
            }

            const shouldUseRelay =
              !isAndroidApp() &&
              !result?.success &&
              supportsExternalMailboxRelay(accountData.email) &&
              isExternalMailboxNetworkFailure(result || localVerifyFailure)

            if (shouldUseRelay) {
              updatePendingForAccount(account, index, t('home.serverRelayVerifying'))
              result = await verifyExternalMailboxThroughRelay({
                email: accountData.email,
                password: accountData.password,
                protocol: accountData.protocol,
                verifySmtp: accountData.verify_smtp !== false
              })
            }

            if (!result?.success) {
              throw new Error(result?.message || localVerifyError || t('home.mailboxVerifyFailed'))
            }

            const resolvedProtocol = String(result.protocol || '').toLowerCase()
            if (!['imap', 'pop3'].includes(resolvedProtocol)) {
              throw new Error('邮箱验证成功但未返回实际收件协议，请重试')
            }
            accountData.protocol = resolvedProtocol
            if (result.host && result.port) {
              if (accountData.protocol === 'imap') {
                accountData.imap_host = result.host
                accountData.imap_port = result.port
              } else {
                accountData.pop3_host = result.host
                accountData.pop3_port = result.port
              }
            }

            const response = await batchLoginAPI.addAccount({
              ...accountData,
              skip_verify: true,
              relay_fetch_enabled: isTauri() && shouldUseRelay,
              proxy_id: Number(account.proxy_id || 0) || null
            }, {
              suppressErrorMessage: true
            })
            if (response.code === 0) {
              successCount++

              let canSend = false
              if (accountData.verify_smtp !== false && result.smtp_verified) {
                try {
                  await smtpAccountsAPI.addAccount({
                    email: accountData.email,
                    password: accountData.password,
                    smtp_host: result.smtp_host,
                    smtp_port: result.smtp_port,
                    skip_verify: isAndroidApp()
                  })
                } catch (error) {}
              }

              if (accountData.verify_smtp !== false) {
                try {
                  const smtpAccountsResponse = await smtpAccountsAPI.getAccounts()
                  const smtpAccounts =
                    smtpAccountsResponse.code === 0 ? smtpAccountsResponse.data?.accounts || [] : []
                  canSend = smtpAccounts.some(
                    (item: any) =>
                      normalizeSmtpEmail(item?.email) === normalizeSmtpEmail(accountData.email) &&
                      canDesktopSmtpSend(item)
                  )
                } catch (error) {
                  canSend = false
                }
              }

              const smtpStatus =
                accountData.verify_smtp === false
                  ? t('home.smtpNotEnabled')
                  : canSend
                    ? t('home.smtpReceiveAndSend')
                    : t('home.smtpReceiveOnly')

              updateResultForAccount(
                account,
                index,
                'success',
                t('home.localVerifySuccess', {
                  smtpStatus,
                  status: t('home.manualFetchReadySuffix')
                })
              )
            } else {
              const responseMessage = response.message || ''
              if (isAlreadyAddedMessage(responseMessage)) {
                markNoNeedOAuth(account, index)
              } else {
                failCount++
                updateResultForAccount(account, index, 'error', response.message)
              }
            }
          } catch (error: any) {
            if (oauthProvider) {
              const errorMessage = resolveErrorMessage(error)
              if (isAlreadyAddedMessage(errorMessage)) {
                markNoNeedOAuth(account, index)
              } else {
                enqueueOAuthPending(account.email, oauthProvider)
                updateResultForAccount(account, index, 'error', t('home.passwordLoginNeedsOAuth'))
              }
            } else {
              failCount++
              updateResultForAccount(account, index, 'error', resolveErrorMessage(error))
            }
          }
        } else if (oauthProvider) {
          enqueueOAuthPending(account.email, oauthProvider)
          updateResultForAccount(account, index, 'error', t('home.oauthAuthorizationRequired'))
        } else {
          updatePendingForAccount(account, index, '正在网页登录验证')
          const response = await batchLoginAPI.addAccount({
            ...accountData,
            skip_verify: false,
            proxy_id: Number(account.proxy_id || 0) || null
          }, {
            suppressErrorMessage: true
          })
          if (response.code === 0) {
            successCount++
            updateResultForAccount(
              account,
              index,
              'success',
              t('home.localVerifySuccess', {
                smtpStatus: t('home.smtpReceiveOnly'),
                status: t('home.manualFetchReadySuffix')
              })
            )
          } else {
            const responseMessage = response.message || ''
            if (isAlreadyAddedMessage(responseMessage)) {
              markNoNeedOAuth(account, index)
            } else {
              failCount++
              updateResultForAccount(account, index, 'error', responseMessage || t('home.mailboxVerifyFailed'))
            }
          }
        }
      } catch (error: any) {
        if (oauthProvider) {
          const errorMessage = resolveErrorMessage(error)
          if (isAlreadyAddedMessage(errorMessage)) {
            markNoNeedOAuth(account, index)
          } else {
            enqueueOAuthPending(account.email, oauthProvider)
            updateResultForAccount(account, index, 'error', t('home.passwordLoginNeedsOAuth'))
          }
        } else {
          failCount++
          updateResultForAccount(account, index, 'error', resolveErrorMessage(error))
        }
      }
    }

    await runPasswordMailboxPool(normalAccounts, {
      scene: 'batch-login',
      defaultConcurrency: DEFAULT_PASSWORD_BATCH_LOGIN_CONCURRENCY,
      getEmail: (account: any) => account.email,
      worker: processNormalAccount
    })

    // 如果有需要 OAuth2 授权的邮箱，在同一个弹窗内显示授权列表
    if (!isBatchAddCancelled() && pendingOAuthAccounts.value.length > 0) {
      if (batchAddModalRef.value?.addOAuthAccounts) {
        batchAddModalRef.value.addOAuthAccounts(pendingOAuthAccounts.value)
      }
    }

    // 显示结果
    if (!isBatchAddCancelled() && successCount > 0) {
      showMessage(t('home.batchAddSuccess', { count: successCount }), 'success')
    }

    // 刷新列表
    if (successCount > 0 && externalMailboxListRef.value?.loadAccounts) {
      await externalMailboxListRef.value.loadAccounts()
    }
    if (successCount > 0 && mailboxType.value === 'external' && currentView.value === 'emails') {
      if (selectedExternalMailboxId.value) {
        await loadExternalMailboxEmails()
      } else {
        await loadAllExternalEmails()
      }
    }
    if (successCount > 0) {
      await loadSmtpAccounts()
    }
    if (successCount > 0 && sendEmailPanelRef.value?.loadData) {
      await sendEmailPanelRef.value.loadData()
    }

  } catch (error) {
    console.error('批量添加账号失败:', error)
    showMessage(t('home.batchAddFailed'), 'error')
  } finally {
    batchLoginLoading.value = false
  }
}

// OAuth2 授权完成的回调
const handleOAuth2Complete = async (result: {
  successCount: number
  failCount: number
  accounts?: any[]
}) => {
  pendingOAuthAccounts.value = []

  for (const account of result.accounts || []) {
    if (account.protocol === 'graph' && account.status !== 'pending') {
      const ok = account.status === 'success'
      batchAddModalRef.value?.updateResult(account.email, ok ? 'success' : 'error',
        t(ok ? 'batchAdd.graphActive' : 'batchAdd.authFailed'))
    }
  }
  if (result.successCount > 0) {
    showMessage(t('home.oauthCompleteSuccess', { count: result.successCount }), 'success')

    // 刷新邮箱列表
    if (externalMailboxListRef.value?.loadAccounts) {
      await externalMailboxListRef.value.loadAccounts()
    }
    await loadSmtpAccounts()
  } else if (result.failCount > 0) {
    showMessage(t('home.oauthCompleteFailed', { count: result.failCount }), 'error')
  }
}

// 批量模式互斥：邮件批量开启时，关闭邮箱批量
const handleEmailBatchStart = () => {
  console.log('🔵 邮件批量模式开启，关闭邮箱批量模式')
  if (systemEmailListRef.value?.cancelBatchMode) {
    systemEmailListRef.value.cancelBatchMode()
  }
  if (hostedEmailListRef.value?.cancelBatchMode) {
    hostedEmailListRef.value.cancelBatchMode()
  }
  if (externalEmailListRef.value?.cancelBatchMode) {
    externalEmailListRef.value.cancelBatchMode()
  }
  // 关闭系统邮箱列表的批量模式
  if (systemMailboxListRef.value?.cancelBatchMode) {
    systemMailboxListRef.value.cancelBatchMode()
  }
  if (hostedMailboxListRef.value?.cancelBatchMode) {
    hostedMailboxListRef.value.cancelBatchMode()
  }
  // 关闭外部邮箱列表的批量模式
  if (externalMailboxListRef.value?.cancelBatchMode) {
    externalMailboxListRef.value.cancelBatchMode()
  }
}

const MANUAL_REFRESH_MIN_SPIN_MS = 1200

const refreshSystemEmails = async (options?: { minSpinMs?: number }) => {
  if (refreshingSystemEmails.value) {
    return
  }

  refreshingSystemEmails.value = true
  const refreshStartedAt = Date.now()

  try {
    if (mailboxType.value !== 'system') {
      return
    }

    // 登录用户
    if (userStore.isAuthenticated) {
      const params: any = {
        page: mailStore.currentPage,
        page_size: 20,
        ...(showOnlyUnread.value ? { unread: true } : {})
      }
      // 保持搜索关键词
      if (mailStore.searchKeyword) params.search = mailStore.searchKeyword
      if (selectedMailboxId.value) {
        const result = await mailStore.fetchMailboxEmails(selectedMailboxId.value, params, true)
        if (result?.success === false) return false
      } else {
        const result = await mailStore.fetchUserEmails(
          mailStore.currentPage,
          20,
          true,
          showOnlyUnread.value || undefined,
          mailStore.searchKeyword || undefined
        )
        if (result?.success === false) return false
      }
    } else if (mailboxStore.tempMailbox?.id) {
      // 临时用户：用临时邮箱接口刷新
      try {
        const res: any = await mailboxAPI.getTempMailboxEmails(
          mailboxStore.tempMailbox.id,
          {},
          String((mailboxStore.tempMailbox as any)?.claim_token || '')
        )
        if (res.code !== 0) return false
        if (res.code === 0 && res.data) {
          mailStore.emails = res.data.emails || []
        }
      } catch (e) {
        return false
      }
    }

    // 刷新邮箱标签（可能有新邮件触发了新站点识别）
    systemMailboxListRef.value?.loadTagsData?.()
  } finally {
    const minSpinMs = options?.minSpinMs || 0
    const elapsed = Date.now() - refreshStartedAt
    if (elapsed < minSpinMs) {
      await new Promise((resolve) => setTimeout(resolve, minSpinMs - elapsed))
    }
    refreshingSystemEmails.value = false
  }
}

const loadHostedEmails = async (page = hostedEmailPage.value) => {
  const requestSeq = ++hostedEmailListRequestSeq.value
  try {
    const params: any = {
      page,
      page_size: hostedEmailPageSize.value,
      type: 'hosted'
    }
    if (selectedHostedMailboxId.value) {
      params.mailbox_id = selectedHostedMailboxId.value
    }
    if (showOnlyUnreadHosted.value) {
      params.unread = true
    }
    if (hostedSearchKeyword.value) {
      params.search = hostedSearchKeyword.value
    }

    const response: any = await emailAPI.getUserEmails(params)
    if (requestSeq !== hostedEmailListRequestSeq.value) return
    if (response.code !== 0) return false
    if (response.code === 0 && response.data) {
      hostedEmails.value = normalizeHostedEmailRows(response.data.emails || [])
      hostedEmailPage.value = response.data.pagination?.page || page
      hostedEmailPageSize.value = response.data.pagination?.page_size || hostedEmailPageSize.value
      hostedEmailTotal.value = response.data.pagination?.total || 0
    }
  } catch (error) {
    if (requestSeq !== hostedEmailListRequestSeq.value) return
    console.error('加载域名邮箱邮件失败:', error)
    return false
  }
}

const refreshHostedEmails = async () => {
  if (mailboxType.value !== 'hosted') {
    return
  }
  return loadHostedEmails(hostedEmailPage.value || 1)
}

const refreshSystemEmailsWhenIdle = async () => {
  if (refreshingSystemEmails.value) {
    return false
  }
  return refreshSystemEmails()
}

const refreshSelectedMailAfterChange = async (type: 'system' | 'hosted' | 'external', emailId: number) => {
  const selected = mailStore.selectedEmail
  if (!selected || (emailId && Number(selected.id) !== emailId)
    || String(selected.mailbox_type || 'system') !== type) return
  if (folder.value !== 'inbox') return
  const result = await mailStore.fetchEmailDetail(Number(selected.id), type, true)
  if (result.unavailable) {
    clearSavedSelectedEmails(email => Number(email?.id) === Number(selected.id)
      && String(email?.mailbox_type || 'system') === type)
  }
  return result.success || result.error === 'stale' ? undefined : false
}

const refreshFromMailEvent = async (type: 'system' | 'hosted' | 'external', emailId: number, received = true, mailboxId = 0) => {
  // Incoming bounce mail can also change a sent record's delivery status.
  if (type === 'external') dispatchAccountState('outbox')
  const selectedMailbox = type === 'external' ? selectedExternalMailboxId.value
    : type === 'hosted' ? selectedHostedMailboxId.value : selectedMailboxId.value
  const page = type === 'external' ? externalEmailPage.value
    : type === 'hosted' ? hostedEmailPage.value : mailStore.currentPage
  const search = type === 'external' ? externalSearchKeyword.value
    : type === 'hosted' ? hostedSearchKeyword.value : mailStore.searchKeyword
  const listContainsMailbox = mailboxType.value === type
    && page === 1 && !search
    && (type !== 'external' || currentView.value === 'emails')
    && (!selectedMailbox || (mailboxId > 0 && Number(selectedMailbox) === mailboxId))
  // Active list watchers already feed title alerts. Query separately only for
  // mail outside that list, so background notifications do not double the read.
  if (document.hidden && received && !listContainsMailbox) {
    try {
      const emails = await loadTitleAlertEmailsByType(type)
      if (!titleAlertInitialized[type]) {
        for (const email of emails) {
          const id = Number(email?.id)
          // A local collection reports a batch count, not an individual mail ID.
          const newlyReceived = emailId > 0 ? id === emailId
            : getEmailTimestamp(email) > titleAlertHiddenAt.value
          if (id > 0 && !newlyReceived) titleAlertSeenEmailIds[type].add(id)
        }
        titleAlertInitialized[type] = true
      }
      registerTitleAlertEmails(type, emails)
    } catch (error) {
      console.error('加载新邮件标题提醒失败:', error)
      return false
    }
  }
  if (mailboxType.value === type) {
    let result
    if (type === 'system') result = await refreshSystemEmailsWhenIdle()
    else if (type === 'hosted') result = await refreshHostedEmails()
    else if (currentView.value === 'emails') result = await requestExternalMailRefresh(true)
    else return
    if (result === false) return false
    if (!received) return refreshSelectedMailAfterChange(type, emailId)
  }
}

let unsubscribeMailRealtime: (() => void) | undefined
let unsubscribeMailScope: (() => void) | undefined
let mailRealtimeClosed = false

const closeMailRealtime = () => {
  unsubscribeMailRealtime?.()
  unsubscribeMailRealtime = undefined
  unsubscribeMailScope?.()
  unsubscribeMailScope = undefined
}

const connectMailRealtime = () => {
  if (mailRealtimeClosed || unsubscribeMailRealtime) return
  const guestMailboxes = loadStoredGuestMailboxes().map(({ id, claim_token }) => ({ id, claim_token }))
  unsubscribeMailScope = registerRealtimeScope('home-mail', { guest_mailboxes: guestMailboxes })
  unsubscribeMailRealtime = subscribeRealtime(['mail_changed'], async (payload, event) => {
    if (event !== 'realtime_reset' && payload?.mailbox_type) {
      return refreshFromMailEvent(payload.mailbox_type, Number(payload.email_id || 0), true, Number(payload.mailbox_id || 0))
    }
    // Reconnect/replay gaps must catch up without changing the selected mail.
    return refreshFromMailEvent(mailboxType.value, 0, true)
  })
}

watch(
  () => [userStore.isAuthenticated, mailboxStore.guestMailboxes.map((item: any) => item.id).join(',')],
  () => {
    if (!mailRealtimeClosed) { closeMailRealtime(); connectMailRealtime() }
  }
)

const handleImmediateRefreshSystemEmails = async () => {
  await refreshSystemEmails({ minSpinMs: MANUAL_REFRESH_MIN_SPIN_MS })
}

const handleImmediateRefreshHostedEmails = async () => {
  if (refreshingHostedEmails.value || !userStore.isAuthenticated) return
  refreshingHostedEmails.value = true
  const refreshStartedAt = Date.now()
  try {
    await refreshHostedEmails()
  } finally {
    const remaining = MANUAL_REFRESH_MIN_SPIN_MS - (Date.now() - refreshStartedAt)
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining))
    refreshingHostedEmails.value = false
  }
}

const removeExternalEmailsByIds = (ids: number[] = []) => {
  const idSet = new Set(
    ids.map((item) => Number(item)).filter((item) => Number.isFinite(item) && item > 0)
  )
  if (!idSet.size) return

  const originalCount = externalEmails.value.length
  externalEmails.value = externalEmails.value.filter((email: any) => !idSet.has(Number(email?.id)))
  const removedCount = originalCount - externalEmails.value.length

  if (selectedExternalEmailId.value && idSet.has(Number(selectedExternalEmailId.value))) {
    selectedExternalEmailId.value = null
  }
  if (mailStore.selectedEmail && idSet.has(Number(mailStore.selectedEmail.id))) {
    mailStore.clearSelectedEmail()
  }

  if (removedCount > 0) {
    externalEmailTotal.value = Math.max(0, externalEmailTotal.value - removedCount)
  }
}

const removeHostedEmailsByIds = (ids: number[] = []) => {
  const idSet = new Set(
    ids.map((item) => Number(item)).filter((item) => Number.isFinite(item) && item > 0)
  )
  if (!idSet.size) return

  const originalCount = hostedEmails.value.length
  hostedEmails.value = hostedEmails.value.filter((email: any) => !idSet.has(Number(email?.id)))
  const removedCount = originalCount - hostedEmails.value.length

  if (selectedHostedEmailId.value && idSet.has(Number(selectedHostedEmailId.value))) {
    selectedHostedEmailId.value = null
  }
  if (mailStore.selectedEmail && idSet.has(Number(mailStore.selectedEmail.id))) {
    mailStore.clearSelectedEmail()
  }

  if (removedCount > 0) {
    hostedEmailTotal.value = Math.max(0, hostedEmailTotal.value - removedCount)
  }
}

const removeExternalEmailsByMailboxIds = (mailboxIds: number[] = []) => {
  const idSet = new Set(
    mailboxIds.map((item) => Number(item)).filter((item) => Number.isFinite(item) && item > 0)
  )
  if (!idSet.size) return

  const originalCount = externalEmails.value.length
  externalEmails.value = externalEmails.value.filter(
    (email: any) => !idSet.has(Number(email?.mailbox_id))
  )
  const removedCount = originalCount - externalEmails.value.length

  if (selectedExternalMailboxId.value && idSet.has(Number(selectedExternalMailboxId.value))) {
    selectedExternalMailboxId.value = null
    selectedExternalAuthType.value = 'password'
  }
  if (
    mailStore.selectedEmail &&
    String(mailStore.selectedEmail.mailbox_type || '') === 'external' &&
    idSet.has(Number(mailStore.selectedEmail.mailbox_id))
  ) {
    mailStore.clearSelectedEmail()
  }
  if (
    selectedExternalEmailId.value &&
    !externalEmails.value.some(
      (email: any) => Number(email?.id) === Number(selectedExternalEmailId.value)
    )
  ) {
    selectedExternalEmailId.value = null
  }

  if (removedCount > 0) {
    externalEmailTotal.value = Math.max(0, externalEmailTotal.value - removedCount)
  }
}

const removeHostedEmailsByMailboxIds = (mailboxIds: number[] = []) => {
  const idSet = new Set(
    mailboxIds.map((item) => Number(item)).filter((item) => Number.isFinite(item) && item > 0)
  )
  if (!idSet.size) return

  const originalCount = hostedEmails.value.length
  hostedEmails.value = hostedEmails.value.filter(
    (email: any) => !idSet.has(Number(email?.mailbox_id))
  )
  const removedCount = originalCount - hostedEmails.value.length

  if (selectedHostedMailboxId.value && idSet.has(Number(selectedHostedMailboxId.value))) {
    selectedHostedMailboxId.value = null
  }
  if (
    mailStore.selectedEmail &&
    String(mailStore.selectedEmail.mailbox_type || '') === 'hosted' &&
    idSet.has(Number(mailStore.selectedEmail.mailbox_id))
  ) {
    mailStore.clearSelectedEmail()
  }
  if (
    selectedHostedEmailId.value &&
    !hostedEmails.value.some(
      (email: any) => Number(email?.id) === Number(selectedHostedEmailId.value)
    )
  ) {
    selectedHostedEmailId.value = null
  }

  if (removedCount > 0) {
    hostedEmailTotal.value = Math.max(0, hostedEmailTotal.value - removedCount)
  }
}

watch(
  () => mailStore.emails,
  (emails) => {
    registerTitleAlertEmails('system', Array.isArray(emails) ? emails : [])
  }
)

watch(hostedEmails, (emails) => {
  registerTitleAlertEmails('hosted', Array.isArray(emails) ? emails : [])
})

watch(externalEmails, (emails) => {
  registerTitleAlertEmails('external', Array.isArray(emails) ? emails : [])
})

watch(
  () => [selectedExternalMailboxId.value, externalEmailPage.value, externalEmailPageSize.value,
    externalSearchKeyword.value, showOnlyUnreadExternal.value, mailboxType.value, userStore.user?.id],
  () => { externalEmailListRequestSeq.value++ },
  { flush: 'sync' }
)

watch([mailboxType, currentView, selectedExternalMailboxId, fetchingExternalEmails, fetchingSelectedExternalMailboxId], () => {
  if (usesRelayForeground()) {
    syncRelayForeground()
  } else {
    clearRelayForeground()
  }
})

watch([folder, spamMailboxId, () => userStore.user?.id, spamGuestToken], ([value], previous) => {
  if (value !== 'inbox' || (previous?.[0] && previous[0] !== value)) {
    mailStore.clearSelectedEmail(); mobileActivePane.value = 'middle'
  }
}, { flush: 'sync', immediate: true })

// 汇总文件夹会卸载左栏，第三方邮箱数据在列表组件内，需等它重新挂载后再加载。
watch(isFolderView, hidden => {
  if (!hidden && folder.value === 'inbox' && mailboxType.value === 'external' && userStore.isAuthenticated) {
    void externalMailboxListRef.value?.loadAccounts()
  }
}, { flush: 'post' })

watch(() => props.initialMailboxType, type => {
  if (type !== mailboxType.value) switchMailboxType(type)
})

// 切换邮箱时同步菜单，继续使用原有邮箱处理逻辑。
watch(mailboxType, type => {
  if (type !== props.initialMailboxType) {
    void router.replace(`/user/mailboxes/${type}`)
  }
})

// 页面加载时获取数据并启动自动刷新
async function handleAssistantAccountUpdated() {
  if (isFolderView.value) {
    mailStore.clearSelectedEmail()
    await spamPanel.value?.load()
  } else {
    await switchMailboxType(mailboxType.value)
  }
}
onMounted(async () => {
  window.addEventListener('assistant-account-updated', handleAssistantAccountUpdated)
  window.addEventListener(
    'external-mailbox-recovered',
    handleRecoveredMailboxEvent as EventListener
  )
  window.addEventListener('external-mailbox-synced', handleDesktopMailboxSynced as EventListener)
  window.addEventListener(
    'external-mail-fetch-progress',
    handleExternalHistoryFetchSocketProgress as EventListener
  )
  document.addEventListener('visibilitychange', handleBrowserVisibilityChange)
  rememberBrowserBaseTitle()

  if (userStore.isAuthenticated) {
    const claimedCount = Number(sessionStorage.getItem('guest_mailboxes_claimed_count') || 0)
    if (claimedCount > 0) {
      sessionStorage.removeItem('guest_mailboxes_claimed_count')
      showMessage(t('home.guestMailboxesSaved', { count: claimedCount }), 'success')
    }
    // 只加载当前邮箱类型，列表和邮件并行获取。
    await switchMailboxType(props.initialMailboxType)
  } else {
    mailboxType.value = 'system'
    syncMailCollectionDemand()
    mailboxStore.restoreGuestMailboxes()
    await mailboxStore.fetchGuestQuota()
    if (guestMailboxLimitReached.value && mailboxStore.guestMailboxes.length === 0) return
    const result = await mailboxStore.ensureInitialGuestMailbox()
    if (!result.success) {
      showMessage(result.error || t('home.allocateMailboxFailed'), 'error')
    }
    connectMailRealtime()
    return
  }

  syncMailCollectionDemand()
  connectMailRealtime()
  await nextTick()
})

onBeforeUnmount(() => {
  window.removeEventListener('assistant-account-updated', handleAssistantAccountUpdated)
  mailRealtimeClosed = true
  closeMailRealtime()
  window.removeEventListener(
    'external-mailbox-recovered',
    handleRecoveredMailboxEvent as EventListener
  )
  window.removeEventListener('external-mailbox-synced', handleDesktopMailboxSynced as EventListener)
  window.removeEventListener(
    'external-mail-fetch-progress',
    handleExternalHistoryFetchSocketProgress as EventListener
  )
  document.removeEventListener('visibilitychange', handleBrowserVisibilityChange)
  clearRelayForeground()
  externalMailRefresh.dispose()
  clearBrowserTitleAlerts()
})

// 生成系统邮箱
const allocateMailbox = async () => {
  const result = await mailboxStore.allocateMailbox()
  if (result.success) {
    // 刷新用户信息以更新剩余邮箱数量
    await userStore.updateUserProfile()
  }
  showMessage(
    result.success
      ? t('home.allocateMailboxSuccess')
      : result.error || t('home.allocateMailboxFailed'),
    result.success ? 'success' : 'error'
  )
}

const handleCustomGenerateSuccess = async () => {
  await Promise.all([
    mailboxStore.fetchMailboxes(),
    mailStore.fetchUserEmails(),
    userStore.updateUserProfile(),
    loadHostedDomainSummary(),
    loadHostedEmails(1)
  ])
}

// 选择系统邮箱
const handleSelectMailbox = async (mailbox: any) => {
  mobileActivePane.value = 'middle'
  selectedMailboxId.value = mailbox.id
  mailStore.clearEmails()
  mailStore.currentPage = 1
  const params = {
    page: 1,
    page_size: 20,
    ...(showOnlyUnread.value ? { unread: true } : {})
  }
  await mailStore.fetchMailboxEmails(mailbox.id, params)
}

const handleSelectHostedMailbox = async (mailbox: any) => {
  mobileActivePane.value = 'middle'
  selectedHostedMailboxId.value = Number(mailbox.id)
  selectedHostedEmailId.value = null
  hostedEmailPage.value = 1
  hostedEmails.value = []
  hostedEmailTotal.value = 0
  mailStore.clearSelectedEmail()
  await loadHostedEmails(1)
}

// 选择外部邮箱
const handleSelectExternalMailbox = async (account: any) => {
  bindingInfo.value = undefined
  mailboxType.value = 'external'
  if (currentView.value === 'send-email') {
    const idx = selectedExternalMailboxIds.value.indexOf(account.id)
    if (idx > -1) {
      selectedExternalMailboxIds.value.splice(idx, 1)
    } else {
      selectedExternalMailboxIds.value.push(account.id)
    }
    // 同步更新单选 ID（用于左侧高亮等）
    selectedExternalMailboxId.value =
      selectedExternalMailboxIds.value.length > 0
        ? selectedExternalMailboxIds.value[selectedExternalMailboxIds.value.length - 1]
        : null
    mobileActivePane.value = 'main'
    return
  }
  if (currentView.value === 'outbox') {
    mobileActivePane.value = 'middle'
    const mailboxId = Number(account.id)
    selectedOutboxMailboxId.value =
      selectedOutboxMailboxId.value === mailboxId ? null : mailboxId
    await nextTick()
    await outboxListRef.value?.loadSentEmails?.()
    return
  }
  mobileActivePane.value = 'middle'
  selectedExternalMailboxId.value = account.id
  const authType = String(
    account?.auth_type || externalMailboxAuthTypeMap.value[account.id] || 'password'
  ).toLowerCase()
  selectedExternalAuthType.value = authType
  externalMailboxAuthTypeMap.value[account.id] = authType
  if (Object.prototype.hasOwnProperty.call(account || {}, 'email')) {
    externalMailboxEmailMap.value[account.id] = normalizeMailboxEmail(account.email || '')
  }
  if (Object.prototype.hasOwnProperty.call(account || {}, 'relay_fetch_enabled')) {
    externalMailboxRelayFetchMap.value[account.id] = account.relay_fetch_enabled === true
  }
  externalEmailPage.value = 1
  currentView.value = 'emails'
  externalEmails.value = []
  externalEmailTotal.value = 0
  selectedExternalEmailId.value = null
  mailStore.clearSelectedEmail()
  await loadExternalMailboxEmails()
  renewRelayForeground()
  externalEmailListRef.value?.scrollToTop?.()
}

const handleReeditSentEmail = async (record: any) => {
  const mailboxId = Number(record?.external_mailbox_id || 0)
  if (mailboxId > 0) {
    selectedExternalMailboxIds.value = [mailboxId]
    selectedExternalMailboxId.value = mailboxId
  }
  currentView.value = 'send-email'
  mobileActivePane.value = 'main'
  await nextTick()
  await externalMailboxListRef.value?.ensureAccountVisible?.(mailboxId)
  const panel = await ensureSendEmailPanel()
  await panel?.loadData?.()
  panel?.loadDraftFromSent?.(record)
}

const openOutboxView = async () => {
  currentView.value = 'outbox'
  mobileActivePane.value = 'middle'
  await nextTick()
  await outboxListRef.value?.loadSentEmails?.()
}

const handleSelectOutboxRecord = (record: any) => {
  selectedOutboxRecord.value = record
  mobileActivePane.value = 'right'
}

const handleSelectHostedEmail = async (email: any) => {
  mobileActivePane.value = 'right'
  selectedHostedEmailId.value = Number(email.id)
  mailStore.selectedEmail = email

  const result = await mailStore.fetchEmailDetail(email.id, 'hosted')
  if (result.error === 'stale') return
  if (!result.success) {
    showMessage(result.error || t('home.emailNotFoundOrNoPermission'), 'error')
    selectedHostedEmailId.value = null
    mailStore.clearSelectedEmail()
    return
  }

  if (!email.is_read) {
    try {
      await unifiedAPI.markEmailRead(email.id, 'hosted')
      email.is_read = true
    } catch (error) {
      console.error('标记域名邮箱邮件已读失败:', error)
    }
  }
}

const handleRecoveredMailboxEvent = (event: Event) => {
  const customEvent = event as CustomEvent<{ mailboxId?: number }>
  const mailboxId = Number(customEvent?.detail?.mailboxId || 0)
  if (!mailboxId) return
  externalMailboxAuthTypeMap.value[mailboxId] = 'password'
  if (selectedExternalMailboxId.value === mailboxId) {
    selectedExternalAuthType.value = 'password'
  }
}

const handleDesktopMailboxSynced = (event: Event) => {
  const mailboxId = Number((event as CustomEvent<{ mailboxId?: number }>)?.detail?.mailboxId || 0)
  if (!mailboxId) return
  // Collection completion updates this client directly; no owner WS echo needed.
  void refreshFromMailEvent('external', 0, true, mailboxId)
}

const handleOAuthMailboxReauthorize = async (account: any) => {
  try {
    await openOAuthReauthorizeModal(account)
  } catch (error: any) {
    showMessage(error?.message || t('common.operationFailed'), 'error')
  }
}

// 移除 SendEmailPanel 中的账号
const handleRemoveAccountFromPanel = (id: number) => {
  if (externalMailboxListRef.value?.isBatchMode) {
    if (externalMailboxListRef.value?.toggleSelection) {
      externalMailboxListRef.value.toggleSelection(id)
    }
  } else {
    if (selectedExternalMailboxId.value === id) {
      selectedExternalMailboxId.value = null
    }
  }
}

// 加载外部邮箱邮件列表（带分页）
const queryExternalMailPage = (mailboxId: number | null) => {
  if (externalSearchKeyword.value || showOnlyUnreadExternal.value) {
    return emailAPI.getUserEmails({
      type: 'external', page: externalEmailPage.value, page_size: externalEmailPageSize.value,
      ...(mailboxId ? { mailbox_id: mailboxId } : {}),
      ...(externalSearchKeyword.value ? { search: externalSearchKeyword.value } : {}),
      ...(showOnlyUnreadExternal.value ? { unread: true } : {})
    })
  }
  return batchLoginAPI.getExternalEmails(externalEmailPage.value, externalEmailPageSize.value, mailboxId)
}

const queryExternalMailboxEmails = async () => {
  if (!selectedExternalMailboxId.value) return

  const requestSeq = ++externalEmailListRequestSeq.value
  try {
    const mailboxId = Number(selectedExternalMailboxId.value)
    const response: any = await queryExternalMailPage(mailboxId)
    if (requestSeq !== externalEmailListRequestSeq.value) return

    if (response.code === 0 && response.data) {
      externalEmails.value = response.data.emails || []
      externalEmailTotal.value = response.data.pagination?.total || 0

      // 空列表不弹 toast，避免和邮箱收取失败的红色错误同时出现造成误导
    } else {
      const msg = response.message || t('home.loadEmailsFailed')
      // 仅在邮箱不存在/无权限时清空，其他错误保留已有列表
      if (msg.includes('邮箱不存在') || msg.includes('无权限')) {
        externalEmails.value = []
        externalEmailTotal.value = 0
        selectedExternalMailboxId.value = null
        selectedExternalAuthType.value = 'password'
        selectedExternalEmailId.value = null
        clearSavedSelectedEmails(
          (email) => isExternalEmailRecord(email) && Number(email?.mailbox_id) === Number(mailboxId)
        )
        await queryAllExternalEmails()
      }
      showMessage(msg, 'error')
      return false
    }
  } catch (error) {
    if (requestSeq !== externalEmailListRequestSeq.value) return
    console.error('❌ 获取外部邮箱邮件失败:', error)
    // 请求失败时保留已有邮件列表，不清空
    showMessage(t('home.loadEmailsFailed'), 'error')
    return false
  }
}

// 外部邮件分页切换
const handleExternalEmailPageChange = async (page: number) => {
  externalEmailPage.value = page

  // 根据是否选中邮箱决定加载方式
  if (selectedExternalMailboxId.value) {
    await loadExternalMailboxEmails()
  } else {
    await loadAllExternalEmails()
  }
}

// 手动收取外部邮箱邮件
const fetchExternalMailboxEmails = async () => {
  if (fetchingExternalEmails.value || fetchingSelectedExternalMailboxId.value !== null) return
  if (!selectedExternalMailboxId.value) {
    showMessage(t('externalMailbox.selectMailboxFirst'), 'warning')
    return
  }

  clearRelayForeground()
  fetchingSelectedExternalMailboxId.value = selectedExternalMailboxId.value
  try {
    if (!isTauri()) {
      setExternalMailboxFetchingIds([selectedExternalMailboxId.value])
      const response = await batchLoginAPI.fetchExternalMailboxOnline(selectedExternalMailboxId.value)
      if (response.code !== 0) {
        showMessage(mailboxConnectionMessage(response.message || t('home.fetchFailed')), 'error')
        if (isOutlookImapDisconnected(response.message)) await externalMailboxListRef.value?.loadAccounts?.()
        return
      }
      showMessage(response.message || t('externalMailbox.fetchSuccess'), 'success')
      externalEmailPage.value = 1
      await loadExternalMailboxEmails()
      await externalMailboxListRef.value?.loadAccounts?.()
      return
    }

    showMessage(t('externalMailbox.fetchingMailNow'), 'primary', 0)

    // 桌面端：统一走本地 Tauri 收取；OAuth2 只向后端拿 token
    const mailboxId = selectedExternalMailboxId.value
    let newCount = 0
    setExternalMailboxFetchingIds([mailboxId])

    if (selectedExternalAuthType.value === 'oauth2') {
      // OAuth2 邮箱：先获取 token，再走本地 IMAP XOAUTH2
      const tauriInvoke = await getTauriInvoke()
      if (!tauriInvoke) {
        showMessage(t('home.desktopNotReady'), 'error')
        return
      }

      try {
        const account = await loadExternalMailboxAccountById(mailboxId)
        newCount = await fetchOAuthMailboxOnceById(tauriInvoke, mailboxId, {
          account,
          allowInteractiveReauth: true
        })
      } catch (e: any) {
        const rawMsg = normalizeOAuthRecoveryErrorMessage(
          typeof e === 'string' ? e : e?.message || t('home.fetchFailed')
        )
        if (rawMsg === '__oauth_reauthorizing__') {
          return
        }
        await batchLoginAPI.updateMailboxStatus(mailboxId, 'failed', rawMsg)
        showMessage(t('home.fetchFailedWithReason', { reason: rawMsg }), 'error')
        if (externalMailboxListRef.value?.loadAccounts) {
          externalMailboxListRef.value.loadAccounts()
        }
        return
      }
    } else {
      // 非 OAuth2 邮箱：走本地 Tauri
      const tauriInvoke = await getTauriInvoke()
      if (!tauriInvoke) {
        showMessage(t('home.desktopNotReady'), 'error')
        return
      }

      // 获取选中邮箱的详细信息
      const account = await loadExternalMailboxAccountById(mailboxId)
      if (!account) {
        showMessage(t('home.mailboxNotFound'), 'error')
        return
      }

      const host = account.protocol === 'imap' ? account.imap_host : account.pop3_host
      const port = account.protocol === 'imap' ? account.imap_port : account.pop3_port
      const token = localStorage.getItem('token') || ''
      const serverUrl = getServerUrl()

      try {
        const fetchResult = await runExternalMailboxWithRelayFallback<number>({
          email: account.email,
          preferRelay: account?.relay_fetch_enabled === true,
          localAction: async () => {
            const result: any = await invokeDesktopMailboxFetch(tauriInvoke, {
              forceStatusSync: account.status !== 'active',
              mailboxId: account.id,
              email: account.email,
              password: account.password,
              protocol: account.protocol,
              host: host || null,
              port: port || null,
              token,
              serverUrl,
              proxy: await loadMailboxRuntimeProxy(account.id)
            })
            return Number(result?.count || 0)
          },
          relayAction: () => fetchExternalMailboxThroughRelay(account)
        })
        newCount = fetchResult.result
        if (fetchResult.source === 'local') {
          if (account.status !== 'active') await batchLoginAPI.updateMailboxStatus(mailboxId, 'active')
        } else if (account?.relay_fetch_enabled !== true) {
          await enableExternalMailboxRelayFetch(mailboxId)
        }
      } catch (e: any) {
        const rawMsg = typeof e === 'string' ? e : e?.message || t('home.fetchFailed')
        await batchLoginAPI.updateMailboxStatus(mailboxId, 'failed', rawMsg)
        showMessage(t('home.fetchFailedWithReason', { reason: rawMsg }), 'error')
        if (externalMailboxListRef.value?.loadAccounts) {
          externalMailboxListRef.value.loadAccounts()
        }
        return
      }
    }

    // 收取成功，刷新列表
    externalEmailPage.value = 1
    await requestExternalMailRefresh(true)
    showMessage(t('home.fetchSuccessNewCount', { count: newCount }), 'success')
  } catch (error: any) {
    console.error('❌ 收取邮件失败:', error)
    const errorMsg = error.response?.data?.message || error.message || t('common.operationFailed')
    showMessage(t('home.fetchFailedWithReason', { reason: errorMsg }), 'error')

    if (externalMailboxListRef.value?.loadAccounts) {
      externalMailboxListRef.value.loadAccounts()
    }
  } finally {
    fetchingSelectedExternalMailboxId.value = null
    clearExternalMailboxFetchingIds()
    renewRelayForeground()
  }
}

// 选择外部邮件
const handleSelectExternalEmail = async (email: any) => {
  mobileActivePane.value = 'right'
  selectedExternalEmailId.value = email.id
  mailStore.selectEmail(email)

  // 获取完整详情（含附件）
  const result = await mailStore.fetchEmailDetail(email.id, 'external')
  if (result.error === 'stale') return
  if (!result.success) {
    showMessage(result.error || t('home.emailNotFoundOrNoPermission'), 'error')
    selectedExternalEmailId.value = null
    mailStore.clearSelectedEmail()
    return
  }

  // 标记为已读
  if (!email.is_read) {
    try {
      await unifiedAPI.markEmailRead(email.id, 'external')
      email.is_read = true
    } catch (error) {
      console.error('标记已读失败:', error)
    }
  }
}

const handleReplyExternalEmail = async (email: any) => {
  const mailboxId = Number(email?.mailbox_id || selectedExternalMailboxId.value || 0)
  const replyTo = String(email?.from_addr || '').trim()

  if (!mailboxId || !replyTo) {
    showMessage(t('home.loadEmailDetailFailed'), 'error')
    return
  }

  mailboxType.value = 'external'
  currentView.value = 'send-email'
  mobileActivePane.value = 'main'
  selectedExternalMailboxId.value = mailboxId
  selectedExternalMailboxIds.value = [mailboxId]
  selectedExternalAuthType.value =
    externalMailboxAuthTypeMap.value[mailboxId] || selectedExternalAuthType.value

  const panel = await ensureSendEmailPanel()
  panel?.loadReplyDraft?.({
    to: replyTo,
    subject: String(email?.subject || '')
  })
}

// 切换外部邮件未读筛选
const toggleExternalUnread = () => {
  showOnlyUnreadExternal.value = !showOnlyUnreadExternal.value
  // 重新加载邮件
  if (selectedExternalMailboxId.value) {
    handleSelectExternalMailbox({ id: selectedExternalMailboxId.value })
  } else {
    loadAllExternalEmails()
  }
}

// 加载所有外部邮箱的所有邮件
const queryAllExternalEmails = async () => {
  // 已选中具体邮箱时，不能被“全部外部邮件”请求覆盖当前列表。
  // 返回全部邮件的唯一入口是 backToAllExternalEmails，它会先清空选中邮箱。
  if (selectedExternalMailboxId.value) {
    return queryExternalMailboxEmails()
  }

  const requestSeq = ++externalEmailListRequestSeq.value
  try {
    const response: any = await queryExternalMailPage(null)
    if (requestSeq !== externalEmailListRequestSeq.value) return

    if (response.code !== 0) return false
    if (response.code === 0 && response.data) {
      externalEmails.value = response.data.emails || []
      externalEmailTotal.value = response.data.pagination?.total || 0
    }
  } catch (error) {
    if (requestSeq !== externalEmailListRequestSeq.value) return
    console.error('❌ 加载所有外部邮件失败:', error)
    return false
    // 请求失败时保留已有邮件列表，不清空
  }
}

// 显式“收取全部”统一交给后台全历史任务，普通收件仍走桌面本地线路。
const fetchAllExternalEmails = async () => {
  clearRelayForeground()
  await fetchAllExternalEmailsOnline()
}

const refreshExternalEmailsAfterHistoryFetch = () => requestExternalMailRefresh(true)
const scheduleExternalHistoryRefresh = () => {
  externalAccountsDirty = true
  externalMailRefresh.invalidate()
}

const refreshExternalEmailsWhenHistoryProgresses = async (progress: any) => {
  const jobId = Number(progress?.id || 0) || null
  if (jobId !== lastExternalHistoryFetchJobId) {
    lastExternalHistoryFetchJobId = jobId
    lastExternalHistoryFetchNewEmailCount = 0
  }

  const newEmailCount = Number(progress?.new_email_count || 0)
  if (newEmailCount <= lastExternalHistoryFetchNewEmailCount) return

  // 后端逐封提交后才增加该数；这里立即重载列表，不等待整箱历史收取完成。
  lastExternalHistoryFetchNewEmailCount = newEmailCount
  scheduleExternalHistoryRefresh()
}

const handleExternalHistoryFetchSocketProgress = async (event: Event) => {
  const payload = (event as CustomEvent)?.detail
  if (payload?.type !== 'history_progress') return

  const jobId = Number(payload.job_id || 0) || null
  const newEmailCount = Number(payload.new_email_count || 0)
  externalHistoryFetchProgress.value = {
    ...(externalHistoryFetchProgress.value || {}),
    id: jobId,
    status: payload.job_status || externalHistoryFetchProgress.value?.status || 'running',
    new_email_count: Math.max(
      Number(externalHistoryFetchProgress.value?.new_email_count || 0),
      newEmailCount
    )
  }

  void refreshExternalEmailsWhenHistoryProgresses({
    id: jobId,
    new_email_count: newEmailCount
  })

  // 邮箱完成或失败时立即拉一次最终状态；单封入库事件不再触发状态轮询。
  if (
    payload.status === 'mailbox_completed' ||
    payload.status === 'mailbox_failed' ||
    payload.status === 'history_cancelled' ||
    payload.job_status === 'cancelled'
  ) {
    return refreshExternalHistoryFetchStatus()
  }
}

const finishExternalHistoryFetch = async (progress: any) => {
  fetchingExternalEmails.value = false
  clearExternalMailboxFetchingIds()
  renewRelayForeground()

  const jobId = Number(progress?.id || 0)
  if (jobId && completedExternalHistoryFetchJobId === jobId) return
  completedExternalHistoryFetchJobId = jobId || null

  await refreshExternalEmailsAfterHistoryFetch()
  lastExternalHistoryFetchJobId = null
  lastExternalHistoryFetchNewEmailCount = 0
  const failedCount = Number(progress?.failed_mailbox_count || 0)
  const completedCount = Number(progress?.completed_mailbox_count || 0)
  const newEmailCount = Number(progress?.new_email_count || 0)
  if (progress?.status === 'cancelled') {
    showMessage(
      t('externalMailbox.historyFetchCancelled', {
        count: newEmailCount
      }),
      'success'
    )
    return
  }
  if (progress?.status === 'completed' && failedCount === 0) {
    showMessage(
      t('externalMailbox.historyFetchCompleted', {
        success: completedCount,
        count: newEmailCount
      }),
      'success'
    )
    return
  }

  showMessage(
    progress?.error_message ||
      t('externalMailbox.historyFetchCompletedWithFailures', {
        success: completedCount,
        failed: failedCount,
        count: newEmailCount
      }),
    'error'
  )
}

const refreshExternalHistoryFetchStatus = async () => {
  try {
    const response = await batchLoginAPI.getExternalMailFetchAllStatus()
    if (response.code !== 0) {
      throw new Error(response.message || t('home.fetchFailed'))
    }

    const progress = response.data
    externalHistoryFetchProgress.value = progress || null
    if (!progress || !['queued', 'running'].includes(String(progress.status || ''))) {
      if (progress) {
        await finishExternalHistoryFetch(progress)
      } else {
        fetchingExternalEmails.value = false
        clearExternalMailboxFetchingIds()
        renewRelayForeground()
      }
      return
    }

    await refreshExternalEmailsWhenHistoryProgresses(progress)
    fetchingExternalEmails.value = true
    setExternalMailboxFetchingIds(
      externalMailboxListRef.value?.getOnlineFetchSupportedIds?.() || []
    )
  } catch (error: any) {
    fetchingExternalEmails.value = false
    clearExternalMailboxFetchingIds()
    renewRelayForeground()
    showMessage(error?.message || t('home.fetchFailed'), 'error')
    return false
  }
}

const cancelExternalHistoryFetch = async () => {
  try {
    const response = await batchLoginAPI.cancelExternalMailFetchAll()
    if (response.code !== 0) {
      throw new Error(response.message || t('externalMailbox.historyFetchCancelFailed'))
    }

    const progress = response.data
    externalHistoryFetchProgress.value = progress || externalHistoryFetchProgress.value
    if (progress) {
      await finishExternalHistoryFetch(progress)
    } else {
      fetchingExternalEmails.value = false
      clearExternalMailboxFetchingIds()
      renewRelayForeground()
      showMessage(response.message || t('externalMailbox.historyFetchCancelled', { count: 0 }), 'success')
    }
  } catch (error: any) {
    showMessage(error?.message || t('externalMailbox.historyFetchCancelFailed'), 'error')
  }
}

// 页面进入/重连时补查一次；运行进度与完成状态由 Socket.IO 推送。
const resumeExternalHistoryFetchStatus = async () => {
  try {
    const response = await batchLoginAPI.getExternalMailFetchAllStatus()
    if (response.code !== 0) return false

    const progress = response.data
    if (!progress || !['queued', 'running'].includes(String(progress.status || ''))) {
      if (fetchingExternalEmails.value) {
        if (progress) await finishExternalHistoryFetch(progress)
        else {
          fetchingExternalEmails.value = false
          clearExternalMailboxFetchingIds()
        }
      }
      return
    }

    externalHistoryFetchProgress.value = progress
    lastExternalHistoryFetchJobId = Number(progress?.id || 0) || null
    lastExternalHistoryFetchNewEmailCount = 0
    fetchingExternalEmails.value = true
    setExternalMailboxFetchingIds(
      externalMailboxListRef.value?.getOnlineFetchSupportedIds?.() || []
    )
    await refreshExternalEmailsWhenHistoryProgresses(progress)
  } catch (error) {
    console.warn('恢复第三方邮箱历史收取状态失败', error)
    return false
  }
}

const fetchAllExternalEmailsOnline = async () => {
  if (fetchingExternalEmails.value || fetchingSelectedExternalMailboxId.value !== null) return
  fetchingExternalEmails.value = true
  setExternalMailboxFetchingIds(
    externalMailboxListRef.value?.getOnlineFetchSupportedIds?.() || []
  )
  try {
    const response = await batchLoginAPI.fetchAllExternalMailboxesOnline()
    if (response.code !== 0) {
      throw new Error(response.message || t('home.fetchFailed'))
    }

    const progress = response.data
    externalHistoryFetchProgress.value = progress || null
    if (progress?.no_accounts) {
      fetchingExternalEmails.value = false
      clearExternalMailboxFetchingIds()
      renewRelayForeground()
      showMessage(response.message || t('externalMailbox.fetchSuccess'), 'success')
      return
    }

    completedExternalHistoryFetchJobId = null
    lastExternalHistoryFetchJobId = Number(progress?.id || 0) || null
    lastExternalHistoryFetchNewEmailCount = 0
    showMessage(response.message || t('externalMailbox.historyFetchStarted'), 'success')
    await refreshExternalHistoryFetchStatus()
  } catch (error: any) {
    fetchingExternalEmails.value = false
    clearExternalMailboxFetchingIds()
    renewRelayForeground()
    showMessage(error?.message || t('home.fetchFailed'), 'error')
  }
}

// 返回全部外部邮件
const backToAllExternalEmails = async () => {
  selectedExternalMailboxId.value = null
  selectedExternalAuthType.value = 'password'
  externalEmailPage.value = 1
  await loadAllExternalEmails()
  externalEmailListRef.value?.scrollToTop?.()
}

const backToAllHostedEmails = async () => {
  selectedHostedMailboxId.value = null
  hostedEmailPage.value = 1
  await loadHostedEmails(1)
  hostedEmailListRef.value?.scrollToTop?.()
}

// 处理外部邮件刷新（单个邮箱收取成功后调用）
const handleRefreshExternalEmails = async (payload?: { mailboxId?: number } | number) => {
  const mailboxId = Number(
    typeof payload === 'number' ? payload : payload?.mailboxId || 0
  )

  if (mailboxId > 0) {
    selectedExternalMailboxId.value = mailboxId
    selectedExternalMailboxIds.value = []
    selectedExternalAuthType.value =
      externalMailboxAuthTypeMap.value[mailboxId] || 'password'
    externalEmailPage.value = 1
    currentView.value = 'emails'
    externalEmails.value = []
    externalEmailTotal.value = 0
    selectedExternalEmailId.value = null
    mailStore.clearSelectedEmail()
    await loadExternalMailboxEmails()
    renewRelayForeground()
    externalEmailListRef.value?.scrollToTop?.()
    return
  }

  if (selectedExternalMailboxId.value) {
    externalEmailPage.value = 1
    await loadExternalMailboxEmails()
  } else {
    await loadAllExternalEmails()
  }
}

// 返回全部邮件
const backToAllEmails = async () => {
  selectedMailboxId.value = null
  showOnlyUnread.value = false
  await mailStore.fetchUserEmails(1, 20, false, undefined)
}

// 切换仅显示未读
const toggleUnreadFilter = async () => {
  showOnlyUnread.value = !showOnlyUnread.value
  mailStore.currentPage = 1 // 重置页码
  const params = {
    page: 1,
    page_size: 20,
    ...(showOnlyUnread.value ? { unread: true } : {})
  }

  if (selectedMailboxId.value) {
    await mailStore.fetchMailboxEmails(selectedMailboxId.value, params)
  } else {
    await mailStore.fetchUserEmails(1, 20, false, showOnlyUnread.value || undefined)
  }
}

const toggleHostedUnread = async () => {
  showOnlyUnreadHosted.value = !showOnlyUnreadHosted.value
  hostedEmailPage.value = 1
  await loadHostedEmails(1)
}

// 打开邮件内容弹窗
const openEmailModal = (email: any) => {
  modalEmail.value = email
  showEmailModal.value = true
}

// 格式化日期
const formatDate = (date: string) => {
  return new Date(date).toLocaleString(getCurrentLocale())
}

// 搜索系统邮件
const handleSearchEmails = async (keyword: string) => {
  mailStore.searchKeyword = keyword
  const params: any = { page: 1, page_size: 20 }
  if (showOnlyUnread.value) params.unread = true
  if (keyword) params.search = keyword
  if (selectedMailboxId.value) {
    await mailStore.fetchMailboxEmails(selectedMailboxId.value, params)
  } else {
    await mailStore.fetchUserEmails(
      1,
      20,
      false,
      showOnlyUnread.value || undefined,
      keyword || undefined
    )
  }
}

const handleSearchHostedEmails = async (keyword: string) => {
  hostedSearchKeyword.value = keyword
  hostedEmailPage.value = 1
  await loadHostedEmails(1)
}

// 搜索外部邮件
const handleSearchExternalEmails = async (keyword: string) => {
  externalSearchKeyword.value = keyword
  externalEmailPage.value = 1
  return requestExternalMailRefresh()
}

// 切换分页
const handlePageChange = async (page: number) => {
  mailStore.currentPage = page
  const params: any = {
    page,
    page_size: 20,
    ...(showOnlyUnread.value ? { unread: true } : {})
  }
  if (mailStore.searchKeyword) params.search = mailStore.searchKeyword
  if (selectedMailboxId.value) {
    await mailStore.fetchMailboxEmails(selectedMailboxId.value, params)
  } else {
    await mailStore.fetchUserEmails(
      page,
      20,
      false,
      showOnlyUnread.value || undefined,
      mailStore.searchKeyword || undefined
    )
  }
}

const handleHostedEmailPageChange = async (page: number) => {
  hostedEmailPage.value = page
  await loadHostedEmails(page)
}

// 删除单个邮件
const handleDeleteEmail = (id: number) => {
  deletingIds.value = [id]
  deletingBatch.value = false
  showDeleteConfirm.value = true
}

// 批量删除邮件
const handleBatchDeleteEmails = (ids: number[]) => {
  console.log('🟢 系统邮件批量删除，ids:', ids)
  deletingIds.value = ids
  deletingBatch.value = true
  showDeleteConfirm.value = true
}

// 批量删除外部邮件
const handleBatchDeleteExternalEmails = (ids: number[]) => {
  console.log('🟢 外部邮件批量删除，ids:', ids)
  deletingIds.value = ids
  deletingBatch.value = true
  showDeleteConfirm.value = true
}

const handleBatchDeleteHostedEmails = (ids: number[]) => {
  console.log('🟢 域名邮箱邮件批量删除，ids:', ids)
  deletingIds.value = ids
  deletingBatch.value = true
  showDeleteConfirm.value = true
}

// 确认删除
const confirmDeleteEmails = async () => {
  deleting.value = true
  try {
    const targetIds = resolvePendingEmailDeleteIds()
    if (!targetIds.length) {
      showMessage(t('home.selectDeleteWarning'), 'warning')
      return
    }

    const emailType =
      mailboxType.value === 'system'
        ? 'system'
        : mailboxType.value === 'hosted'
          ? 'hosted'
          : 'external'

    if (deletingBatch.value) {
      // 使用批量删除接口
      if (!userStore.isAuthenticated && emailType === 'system') {
        for (const id of targetIds) {
          const result = await emailAPI.deleteEmail(id,emailType,spamGuestToken.value)
          if (result.code !== 0) throw new Error(result.message || t('home.deleteFailed'))
        }
      } else {
        const result = await unifiedAPI.batchDeleteEmails(targetIds, emailType)
        if (result.code !== 0) throw new Error(result.message || t('home.deleteFailed'))
      }
      showMessage(t('mailTrash.moved'), 'success')
    } else {
      const result = await emailAPI.deleteEmail(targetIds[0], emailType,spamGuestToken.value)
      if (result.data?.code === 0 || result.code === 0) {
        showMessage(t('mailTrash.moved'), 'success')
      } else {
        throw new Error(result.data?.message || result.message || t('home.deleteFailed'))
      }
    }

    if (emailType === 'external') {
      handleExternalEmailsDeleted(targetIds)
    } else if (emailType === 'hosted') {
      handleHostedEmailsDeleted(targetIds)
    } else {
      handleSystemEmailsDeleted(targetIds)
    }

    // 刷新当前页列表，保持页码不变
    if (emailType === 'system') {
      const params = {
        page: mailStore.currentPage,
        page_size: 20,
        ...(showOnlyUnread.value ? { unread: true } : {})
      }
      if (selectedMailboxId.value) {
        await mailStore.fetchMailboxEmails(selectedMailboxId.value, params)
      } else {
        await mailStore.fetchUserEmails(
          mailStore.currentPage,
          20,
          false,
          showOnlyUnread.value || undefined
        )
      }
    } else if (emailType === 'hosted') {
      await loadHostedEmails(hostedEmailPage.value || 1)
    } else {
      // 外部邮件：根据是否选中邮箱决定加载方式
      if (selectedExternalMailboxId.value) {
        await loadExternalMailboxEmails()
      } else {
        await loadAllExternalEmails()
      }
    }

    // 批量删除成功后，退出批量模式
    if (deletingBatch.value) {
      if (mailboxType.value === 'system') {
        if (systemEmailListRef.value?.cancelBatchMode) {
          systemEmailListRef.value.cancelBatchMode()
        }
      } else if (mailboxType.value === 'hosted') {
        if (hostedEmailListRef.value?.cancelBatchMode) {
          hostedEmailListRef.value.cancelBatchMode()
        }
      } else {
        if (externalEmailListRef.value?.cancelBatchMode) {
          externalEmailListRef.value.cancelBatchMode()
        }
      }
    }
  } catch (error: any) {
    console.error('❌ 删除邮件失败:', error)
    showMessage(
      `${t('home.deleteFailed')}: ${error.response?.data?.message || error.message || t('common.operationFailed')}`,
      'error'
    )
  } finally {
    deleting.value = false
    closeDeleteEmailConfirm()
  }
}

// 复制验证码
const copyVerificationCode = (code: string) => {
  navigator.clipboard.writeText(code)
  showMessage(t('home.copyCodeSuccess'), 'success')
}

// 选择邮件（获取详情并自动标记已读）
const handleSelectEmail = async (email: any) => {
  bindingInfo.value = undefined
  mobileActivePane.value = 'right'
  // 先设置选中状态（显示基本信息）
  mailStore.selectEmail(email)

  // 然后获取完整详情
  const result = await mailStore.fetchEmailDetail(email.id)
  if (result.error === 'stale') return
  if (!result.success) {
    showMessage(result.error || t('home.emailNotFoundOrNoPermission'), 'error')
    mailStore.clearSelectedEmail()
    return
  }

  // 标记已读
  if (!email.is_read) {
    await mailStore.markAsRead(email.id)
  }
}
</script>

<style scoped>
.guest-mailbox-header {
  container: mailbox-header / inline-size;
}

.btn-primary {
  @apply bg-primary-600 hover:bg-primary-700 text-white rounded;
}
</style>
