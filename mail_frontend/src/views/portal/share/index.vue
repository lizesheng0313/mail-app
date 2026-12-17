<template>
  <div>
    <ThreeColumnLayout
      workspace-mode
      resizable-panels
      :mobile-panes="mobilePanes"
      v-model:mobile-active-pane="mobileActivePane"
      :mobile-navigation-label="t('workspace.mailboxTools')"
    >
      <template #toolbar>
        <div class="flex items-center justify-between pb-3">
          <div class="flex items-center gap-3">
            <svg
              class="w-5 h-5 text-primary-600"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
              ></path>
            </svg>
            <h1 class="text-lg font-semibold text-gray-900">{{ t('sharePage.title') }}</h1>
            <span v-if="mailboxCount > 0" class="text-sm text-gray-500"
              >({{ t('sharePage.mailboxCount', { count: mailboxCount }) }})</span
            >
          </div>
          <div v-if="shareState === 'expired'" class="text-sm text-red-600">
            {{ t('sharePage.shareExpired') }}
          </div>
          <div v-else-if="shareValidityText" class="flex items-center gap-2 text-sm text-gray-500">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
              ></path>
            </svg>
            <span>{{ shareValidityText }}</span>
          </div>
        </div>
      </template>

      <!-- 左栏：邮箱列表 -->
      <template #left>
        <div v-if="loading" class="flex items-center justify-center h-full">
          <div class="text-center">
            <div
              class="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600"
            ></div>
            <p class="mt-2 text-sm text-gray-600">{{ t('common.loading') }}</p>
          </div>
        </div>

        <div v-else-if="error" class="flex items-center justify-center h-full p-4">
          <div class="text-center">
            <svg
              class="w-12 h-12 text-red-500 mx-auto mb-3"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              ></path>
            </svg>
            <p class="text-red-800 font-medium">{{ error }}</p>
          </div>
        </div>

        <MailboxList
          v-else
          :title="t('sharePage.myMailboxes')"
          :mailboxes="mailboxes"
          :selectedId="selectedMailbox?.id"
          :emptyText="t('sharePage.noMailbox')"
          hide-batch-mode
          @select="handleSelectMailbox"
        >
          <template
            #content="{ mailboxes, selectedId, batchMode, selectedIds, toggleSelection, onSelect }"
          >
            <MailboxCard
              v-for="mailbox in mailboxes"
              :key="mailbox.id"
              :batch-mode="batchMode"
              :checked="selectedIds.includes(mailbox.id)"
              :card-class="[
                'cursor-pointer transition-colors',
                selectedId === mailbox.id
                  ? 'bg-primary-100 border-primary-200'
                  : 'bg-gray-50 hover:bg-primary-50'
              ]"
              @click="batchMode ? toggleSelection(mailbox.id) : onSelect(mailbox)"
              @toggle-check="toggleSelection(mailbox.id)"
            >
              <div class="flex items-center gap-2 min-w-0">
                <div class="w-2 h-2 rounded-full bg-green-500 flex-shrink-0"></div>
                <code class="block text-sm text-gray-900 truncate">{{
                  mailbox.email || mailbox.email_address
                }}</code>
              </div>
              <template #actions>
                <div
                  class="relative"
                  @mouseenter="handleActionMenuEnter(mailbox.id, $event)"
                  @mouseleave="handleActionMenuLeave(mailbox.id)"
                >
                  <button
                    type="button"
                    class="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-white hover:text-gray-700"
                    :title="t('externalMailbox.moreActions')"
                    @click.stop="openActionMenu(mailbox.id, $event)"
                  >
                    <BaseIcon name="more" size="sm" />
                  </button>
                  <div
                    v-if="openMenuId === mailbox.id"
                    :class="[
                      'absolute right-0 z-20 min-w-[128px] overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg',
                      openMenuPlacement === 'up' ? 'bottom-full' : 'top-full'
                    ]"
                    @click.stop
                  >
                    <button
                      type="button"
                      class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50"
                      @click.stop="copyMailboxAddress(mailbox.email || mailbox.email_address)"
                    >
                      <BaseIcon name="copy" size="sm" />
                      {{ t('externalMailbox.copyMailbox') }}
                    </button>
                    <button
                      v-if="mailboxType === 'external'"
                      type="button"
                      class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                      :disabled="fetchingShareEmailIds.includes(mailbox.id)"
                      @click.stop="handleFetchShareEmails(mailbox)"
                    >
                      <BaseIcon
                        name="refresh"
                        size="sm"
                        :class="{ 'animate-spin': fetchingShareEmailIds.includes(mailbox.id) }"
                      />
                      {{
                        fetchingShareEmailIds.includes(mailbox.id)
                          ? t('externalMailbox.fetching')
                          : t('externalMailbox.fetchMail')
                      }}
                    </button>
                  </div>
                </div>
              </template>
            </MailboxCard>
          </template>
        </MailboxList>
      </template>

      <!-- 中栏：邮件列表 -->
      <template #middle>
        <EmailList
          :title="t('mail.myEmails')"
          :emails="emails"
          :selectedId="selectedEmail?.id"
          :emptyText="shareEmptyText"
          :showPagination="totalPages > 1"
          :autoRefresh="false"
          @select="handleSelectEmail"
        >
          <template #title-extra>
            <EmailRefreshButton
              :loading="loadingEmails"
              :disabled="shareState === 'expired'"
              @refresh="loadEmails"
            />
            <button
              v-if="selectedMailbox"
              @click="handleSelectMailbox(null)"
              class="px-2 py-1 text-xs text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded transition-colors whitespace-nowrap"
            >
              {{ t('sharePage.viewAll') }}
            </button>
          </template>

          <template #content="{ emails, selectedId, onSelect }">
            <div v-if="loadingEmails" class="flex items-center justify-center h-full">
              <div class="text-center">
                <div
                  class="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600"
                ></div>
                <p class="mt-2 text-sm text-gray-600">{{ t('sharePage.loadingEmails') }}</p>
              </div>
            </div>
            <EmailItem
              v-else
              v-for="email in emails"
              :key="email.id"
              :email="{ ...email, is_read: email.is_read || readEmailIds.has(email.id) }"
              :isSelected="selectedId === email.id"
              @click="onSelect(email)"
            />
          </template>

          <template #pagination>
            <Pagination
              :currentPage="currentPage"
              :totalPages="totalPages"
              @update:currentPage="handlePageChange"
            />
          </template>
        </EmailList>
      </template>

      <template #right>
        <EmailDetail v-if="selectedEmail" :email="selectedEmail" @expand="openEmailModal" />
        <EmailDetailContainer v-else :title="t('emailDetail.title')" :empty-text="t('emailDetail.emptyText')" />
      </template>
    </ThreeColumnLayout>

    <!-- 邮件内容弹窗 -->
    <EmailContentModal
      v-if="showEmailModal"
      :visible="showEmailModal"
      :email="modalEmail"
      @update:visible="showEmailModal = $event"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import ThreeColumnLayout from '@/components/Mail/Layout/ThreeColumnLayout.vue'
import MailboxList from '@/components/Mail/MailboxList/MailboxList.vue'
import MailboxCard from '@/components/Mail/MailboxList/MailboxCard.vue'
import EmailList from '@/components/Mail/EmailList/EmailList.vue'
import EmailRefreshButton from '@/components/Mail/EmailList/EmailRefreshButton.vue'
import EmailItem from '@/components/Mail/EmailItem.vue'
import EmailDetailContainer from '@/components/Mail/EmailDetail/EmailDetailContainer.vue'
import Pagination from '@/components/Pagination/index.vue'
import BaseIcon from '@/components/BaseIcon/index.vue'
import { mailboxShareAPI } from '@/api/mailboxShare'
import { showMessage } from '@/utils/message'
import { getCurrentLocale } from '@/i18n'
import { registerRealtimeScope, subscribeRealtime } from '@/services/realtimeClient'
import { createRealtimeRefresh } from '@/services/realtimeRefresh'
import { isShareTerminalState, resolveShareValidity } from './shareDisplay'

const EmailDetail = defineAsyncComponent(() => import('@/components/Mail/EmailDetail/EmailDetail.vue'))
const EmailContentModal = defineAsyncComponent(() => import('@/components/Mail/EmailContentModal.vue'))

const route = useRoute()
const { t } = useI18n()
const mobileActivePane = ref('left')
const mobilePanes = computed(() => [
  { key: 'left', label: t('workspace.mailboxes') },
  { key: 'middle', label: t('mail.inbox') },
  { key: 'right', label: t('emailDetail.title') }
])

const loading = ref(true)
const error = ref('')
const mailboxType = ref('system')
const mailboxes = ref([])
const mailboxCount = ref(0)
const expireAt = ref(null)
const expireMode = ref(null)
const expireMinutes = ref(null)
const expireDays = ref(null)
const shareState = ref('ready')
const latestOnly = ref(false)
const selectedMailbox = ref(null)
const validityNow = ref(Date.now())
let validityCountdownTimer = null

const shareValidityText = computed(() => {
  if (expireMode.value === null && !expireAt.value) return ''
  return resolveShareValidity({
    expireAt: expireAt.value,
    expireMode: expireMode.value || (expireAt.value ? 'days' : 'permanent'),
    expireMinutes: expireMinutes.value,
    expireDays: expireDays.value,
    minuteShortUnit: t('shareMailbox.minuteShortUnit'),
    secondUnit: t('shareMailbox.secondUnit'),
    now: validityNow.value,
    locale: getCurrentLocale(),
    minuteUnit: t('shareMailbox.minuteUnit'),
    dayUnit: t('shareMailbox.dayUnit'),
    permanentValue: t('common.permanent'),
    validityText: (value) => t('sharePage.validitySummary', { value })
  })
})

const loadingEmails = ref(false)
let emailLoadRequestId = 0
const shareEmptyText = computed(() => {
  if (loadingEmails.value) return t('sharePage.loadingEmails')
  if (!latestOnly.value) return t('mail.noEmails')
  if (shareState.value === 'waiting') return t('sharePage.latestOnlyWaiting')
  if (shareState.value === 'completed') return t('sharePage.shareCompleted')
  return t('sharePage.latestOnlyEmpty')
})
const fetchingShareEmailIds = ref([])
const emails = ref([])
const currentPage = ref(1)
const pageSize = ref(20)
const emailTotal = ref(0)
const totalPages = ref(1)

const selectedEmail = ref(null)
const readEmailIds = ref(new Set()) // 本地记录已读的邮件ID

// 邮件弹窗相关
const showEmailModal = ref(false)
const modalEmail = ref(null)
const openMenuId = ref(null)
const openMenuPlacement = ref('down')
let closeMenuTimer = null

// 打开邮件弹窗
const openEmailModal = (email) => {
  modalEmail.value = email
  showEmailModal.value = true
}

let unsubscribeShareMail = null
let unsubscribeShareScope = null
let shareMailStopped = false
let shareGeneration = 0
let shareUnavailable = false
let shareInfoLoaded = false
let shareNeedsRecovery = false
let shareRecovery = null

const stopShareMailRealtime = () => {
  shareMailStopped = true
  unsubscribeShareMail?.()
  unsubscribeShareMail = null
  unsubscribeShareScope?.()
  unsubscribeShareScope = null
}

const connectShareMailRealtime = () => {
  if (shareMailStopped || unsubscribeShareMail || !['system', 'hosted', 'external'].includes(mailboxType.value)) return
  const shareToken = String(route.params.token || '')
  if (!shareToken) return
  unsubscribeShareScope = registerRealtimeScope('share-mail', { share_token: shareToken })
  unsubscribeShareMail = subscribeRealtime(['mail_changed'], () => loadEmails(), (payload) =>
    payload?.mailbox_type === mailboxType.value &&
    (!selectedMailbox.value || selectedMailbox.value.id === Number(payload.mailbox_id)))
}

const startValidityCountdown = () => {
  if (validityCountdownTimer) clearInterval(validityCountdownTimer)
  validityCountdownTimer = null

  if (!expireAt.value) return

  validityNow.value = Date.now()
  validityCountdownTimer = setInterval(() => {
    validityNow.value = Date.now()
    const expireAtMs =
      typeof expireAt.value === 'number' ? expireAt.value : new Date(expireAt.value).getTime()
    if (Number.isFinite(expireAtMs) && validityNow.value >= expireAtMs) {
      markShareExpired()
    }
  }, 1000)
}

const stopValidityCountdown = () => {
  if (validityCountdownTimer) {
    clearInterval(validityCountdownTimer)
    validityCountdownTimer = null
  }
}

const markShareExpired = () => {
  shareUnavailable = true
  shareGeneration++
  emailLoadRequestId++
  loading.value = false
  loadingEmails.value = false
  shareNeedsRecovery = false
  shareRecovery?.dispose()
  shareState.value = 'expired'
  emails.value = []
  emailTotal.value = 0
  totalPages.value = 1
  selectedEmail.value = null
  showEmailModal.value = false
  modalEmail.value = null
  stopShareMailRealtime()
  stopValidityCountdown()
}

const handleUnavailableShare = (err) => {
  const status = err.response?.status
  if (status !== 404 && status !== 410) return false
  markShareExpired()
  error.value = t(status === 404 ? 'sharePage.shareNotFound' : 'sharePage.shareExpired')
  if (status === 404) {
    shareState.value = 'revoked'
    mailboxes.value = []
    mailboxCount.value = 0
    selectedMailbox.value = null
  }
  return true
}

const loadShareInfo = async () => {
  const generation = shareGeneration
  const shareToken = String(route.params.token || '')
  if (!shareToken) {
    error.value = t('sharePage.invalidLink')
    loading.value = false
    return
  }
  try {
    const res = await mailboxShareAPI.getShareInfo(shareToken)
    if (generation !== shareGeneration || shareUnavailable) return
    if (res.code === 0) {
      error.value = ''
      shareInfoLoaded = true
      mailboxType.value = res.data.mailbox_type
      mailboxes.value = res.data.mailboxes || []
      mailboxCount.value = mailboxes.value.length
      expireAt.value = res.data.expire_at
      expireMode.value = res.data.expire_mode || (res.data.expire_at ? 'days' : 'permanent')
      expireMinutes.value = res.data.expire_minutes
      expireDays.value = res.data.expire_days
      shareState.value = res.data.share_state || 'ready'
      latestOnly.value = Boolean(res.data.latest_only)
      startValidityCountdown()
      // 默认不选中任何邮箱，显示全部邮件
      selectedMailbox.value = null
      // 邮箱信息已就绪，先显示列表；邮件列表单独展示加载状态。
      loading.value = false
      const result = await loadEmails()
      if (generation !== shareGeneration || shareUnavailable) return
      if (!isShareTerminalState(shareState.value) && ['system', 'hosted', 'external'].includes(mailboxType.value)) {
        shareMailStopped = false
        connectShareMailRealtime()
      }
      return result
    } else {
      error.value = res.message || t('sharePage.loadShareFailed')
      return false
    }
  } catch (err) {
    if (generation !== shareGeneration || shareUnavailable) return
    console.error('加载分享信息失败:', err)
    if (handleUnavailableShare(err)) return
    error.value = err.response?.data?.detail || t('sharePage.loadFailed')
    return false
  } finally {
    if (generation === shareGeneration) loading.value = false
  }
}

const loadEmails = async () => {
  if (shareUnavailable || isShareTerminalState(shareState.value)) return
  const shareToken = String(route.params.token || '')
  const requestId = ++emailLoadRequestId
  loadingEmails.value = true
  try {
    const res = await mailboxShareAPI.getShareEmails(shareToken, {
      mailbox_id: selectedMailbox.value?.id,
      page: currentPage.value,
      page_size: pageSize.value
    })
    if (String(route.params.token || '') !== shareToken || requestId !== emailLoadRequestId) return
    if (res.code === 0) {
      const nextShareState = res.data.share_state || shareState.value
      const nextEmails = res.data.emails || []
      emails.value = nextEmails
      shareState.value = nextShareState
      emailTotal.value = res.data.pagination?.total || 0
      totalPages.value = res.data.pagination?.total_pages || 1
      if (isShareTerminalState(shareState.value)) {
        stopShareMailRealtime()
        shareRecovery?.dispose()
        shareNeedsRecovery = false
      }
      // 不自动选中第一封邮件，保持空状态
    } else {
      showMessage(res.message || t('sharePage.loadEmailsFailed'), 'error')
      return false
    }
  } catch (err) {
    if (String(route.params.token || '') !== shareToken || requestId !== emailLoadRequestId) return
    console.error('加载邮件失败:', err)
    if (handleUnavailableShare(err)) return
    showMessage(t('sharePage.loadEmailsFailed'), 'error')
    return false
  } finally {
    if (requestId === emailLoadRequestId) loadingEmails.value = false
  }
}

const handleSelectMailbox = (mailbox) => {
  mobileActivePane.value = 'middle'
  selectedMailbox.value = mailbox
  currentPage.value = 1
  selectedEmail.value = null
  loadEmails()
}

const handleSelectEmail = async (email) => {
  if (shareUnavailable) return
  const generation = shareGeneration
  mobileActivePane.value = 'right'
  // 先设置选中状态（显示基本信息）
  selectedEmail.value = email

  // 标记为已读（仅前端本地）
  readEmailIds.value.add(email.id)

  // 获取完整邮件详情（包含 content_text 和 content_html）
  try {
    const shareToken = route.params.token
    const res = await mailboxShareAPI.getShareEmailDetail(shareToken, email.id, mailboxType.value)
    if (generation !== shareGeneration || selectedEmail.value?.id !== email.id) return
    if (res.code === 0 && res.data) {
      // 更新选中邮件的完整内容
      selectedEmail.value = {
        ...selectedEmail.value,
        content: res.data.content,
        content_text: res.data.content,
        contentHtml: res.data.contentHtml,
        content_html: res.data.contentHtml,
        from_addr: res.data.from_addr,
        to_addr: res.data.to_addr,
        received_at: res.data.received_at
      }
    }
  } catch (err) {
    if (generation !== shareGeneration) return
    console.error('获取邮件详情失败:', err)
    if (handleUnavailableShare(err)) return
    showMessage(t('sharePage.loadEmailDetailFailed'), 'error')
  }
}

const closeActionMenu = () => {
  if (closeMenuTimer) {
    clearTimeout(closeMenuTimer)
    closeMenuTimer = null
  }
  openMenuId.value = null
}

const openActionMenu = (mailboxId, event) => {
  if (closeMenuTimer) {
    clearTimeout(closeMenuTimer)
    closeMenuTimer = null
  }
  const rect = event?.currentTarget?.getBoundingClientRect?.()
  if (rect) {
    const spaceBelow = window.innerHeight - rect.bottom
    openMenuPlacement.value = spaceBelow < 120 && rect.top > spaceBelow ? 'up' : 'down'
  }
  openMenuId.value = openMenuId.value === mailboxId ? null : mailboxId
}

const handleActionMenuEnter = (mailboxId, event) => {
  if (closeMenuTimer) {
    clearTimeout(closeMenuTimer)
    closeMenuTimer = null
  }
  if (openMenuId.value === mailboxId) return
  openActionMenu(mailboxId, event)
}

const handleActionMenuLeave = (mailboxId) => {
  if (openMenuId.value !== mailboxId) return
  closeMenuTimer = setTimeout(() => {
    if (openMenuId.value === mailboxId) {
      openMenuId.value = null
    }
  }, 180)
}

const handleFetchShareEmails = async (mailbox) => {
  const targetMailboxId = mailbox?.id
  if (
    mailboxType.value !== 'external' ||
    !targetMailboxId ||
    fetchingShareEmailIds.value.includes(targetMailboxId)
  )
    return
  const shareToken = route.params.token
  const generation = shareGeneration
  fetchingShareEmailIds.value = [...fetchingShareEmailIds.value, targetMailboxId]
  closeActionMenu()
  try {
    const res = await mailboxShareAPI.fetchShareEmails(shareToken, {
      mailbox_id: targetMailboxId
    })
    if (generation !== shareGeneration) return
    if (res.code === 0) {
      const messageType =
        res.data?.success_count === 0 && res.data?.fail_count > 0 ? 'error' : 'success'
      showMessage(
        res.message || t('sharePage.fetchAllSuccess', { count: res.data?.new_email_count || 0 }),
        messageType
      )
      currentPage.value = 1
      selectedEmail.value = null
      await loadEmails()
    } else {
      showMessage(res.message || t('sharePage.loadEmailsFailed'), 'error')
    }
  } catch (err) {
    if (generation !== shareGeneration) return
    console.error('分享收取邮件失败:', err)
    if (handleUnavailableShare(err)) return
    showMessage(err.response?.data?.detail || t('sharePage.loadEmailsFailed'), 'error')
  } finally {
    fetchingShareEmailIds.value = fetchingShareEmailIds.value.filter((id) => id !== targetMailboxId)
  }
}

const handlePageChange = (page) => {
  if (page < 1 || page > totalPages.value) return
  currentPage.value = page
  selectedEmail.value = null
  loadEmails()
}

const copyMailboxAddress = (email) => {
  navigator.clipboard.writeText(email)
  closeActionMenu()
  showMessage(t('sharePage.copied'), 'success')
}

// 仅失败的请求进入退避重试；正常页面依靠既有实时推送。
const startShareRecovery = () => {
  shareRecovery?.dispose()
  const generation = shareGeneration
  shareRecovery = createRealtimeRefresh(async () => {
    shareNeedsRecovery = false
    const result = shareInfoLoaded ? await loadEmails() : await loadShareInfo()
    if (generation === shareGeneration && !shareUnavailable) shareNeedsRecovery = result === false
    return result
  })
  shareRecovery.invalidate()
}

const recoverShareOnOnline = () => {
  if (shareNeedsRecovery && !shareUnavailable) startShareRecovery()
}

watch(() => route.params.token, () => {
  shareGeneration++
  shareUnavailable = false
  shareInfoLoaded = false
  shareNeedsRecovery = false
  emailLoadRequestId++
  loadingEmails.value = false
  stopShareMailRealtime()
  stopValidityCountdown()
  shareMailStopped = false
  loading.value = true
  error.value = ''
  latestOnly.value = false
  mailboxes.value = []
  mailboxCount.value = 0
  emails.value = []
  selectedMailbox.value = null
  selectedEmail.value = null
  showEmailModal.value = false
  modalEmail.value = null
  emailTotal.value = 0
  totalPages.value = 1
  currentPage.value = 1
  readEmailIds.value = new Set()
  expireAt.value = null
  expireMode.value = null
  shareState.value = 'ready'
  startShareRecovery()
})

onMounted(() => {
  window.addEventListener('online', recoverShareOnOnline)
  startShareRecovery()
})

onUnmounted(() => {
  shareGeneration++
  emailLoadRequestId++
  shareUnavailable = true
  shareRecovery?.dispose()
  window.removeEventListener('online', recoverShareOnOnline)
  stopShareMailRealtime()
  stopValidityCountdown()
})
</script>
