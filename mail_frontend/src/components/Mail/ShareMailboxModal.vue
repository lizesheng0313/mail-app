<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="app-dialog-overlay fixed inset-0 flex items-center justify-center bg-black bg-opacity-50 p-3 sm:p-4"
    >
      <div v-if="!shareUrls.length" role="dialog" aria-modal="true" :aria-label="t('shareMailbox.title')" class="app-dialog-panel flex w-full max-w-lg flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <!-- 标题栏 -->
        <div class="shrink-0 px-6 py-5 border-b border-gray-200 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 bg-primary-100 rounded-lg flex items-center justify-center">
              <svg
                class="w-6 h-6 text-primary-600"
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
            </div>
            <h3 class="text-xl font-semibold text-gray-900">{{ t('shareMailbox.title') }}</h3>
          </div>
          <button
            @click="$emit('close')"
            class="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <div class="min-h-0 overflow-y-auto p-6">
          <div class="space-y-6">
            <!-- 已选择的邮箱 -->
            <div>
              <div class="flex items-center gap-2 mb-3">
                <svg
                  class="w-5 h-5 text-gray-600"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M3 8l7.89 4.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                  ></path>
                </svg>
                <label class="text-sm font-semibold text-gray-700">
                  {{ t('shareMailbox.selectedMailboxes', { count: mailboxIds.length }) }}
                </label>
              </div>
              <div
                class="bg-gradient-to-br from-gray-50 to-gray-100 rounded-lg p-4 max-h-40 overflow-y-auto border border-gray-200"
              >
                <div
                  v-for="(mailbox, index) in selectedMailboxes"
                  :key="index"
                  class="flex items-center gap-2 py-2"
                >
                  <div class="w-2 h-2 rounded-full bg-primary-500 flex-shrink-0"></div>
                  <code class="min-w-0 break-all text-sm text-gray-700 font-medium">{{ mailbox.email }}</code>
                </div>
              </div>
            </div>

            <div>
              <label for="share-batch-title" class="block text-sm font-semibold text-gray-700">{{ t('shareMailbox.batchTitle') }}</label>
              <input id="share-batch-title" v-model="batchTitle" type="text" maxlength="100" class="mt-2 w-full rounded-lg border border-gray-300 px-3 h-10 text-sm" />
            </div>

            <!-- 有效期选择 -->
            <div v-if="guestMode" class="flex items-start gap-2 rounded-lg bg-primary-50 px-4 py-3 text-sm text-primary-800">
              <span>{{ t('shareMailbox.guestValidity') }}</span>
            </div>
            <div v-else>
              <div class="flex items-center gap-2 mb-3">
                <svg
                  class="w-5 h-5 text-gray-600"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                  ></path>
                </svg>
                <label class="text-sm font-semibold text-gray-700">
                  {{ t('shareMailbox.expireMode') }}
                </label>
              </div>
              <div class="grid grid-cols-3 gap-3">
                <div
                  v-for="option in expireModeOptions"
                  :key="option.value"
                  class="relative"
                >
                  <button
                    type="button"
                    @click="selectedExpireMode = option.value"
                    :class="[
                      'w-full rounded-lg border-2 px-3 py-3 text-sm font-medium transition-all duration-200',
                      selectedExpireMode === option.value
                        ? 'border-primary-600 bg-primary-600 text-white shadow-lg shadow-primary-200 scale-105'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-primary-400 hover:shadow-md'
                    ]"
                  >
                    {{ option.label }}
                  </button>
                </div>
              </div>
              <div v-if="selectedExpireMode === 'minutes'" class="mt-3 grid grid-cols-2 gap-3">
                <div class="text-sm text-gray-600">
                  <div class="flex items-center gap-1">
                    <label for="share-expire-minutes">{{ t('shareMailbox.minutes') }}</label>
                  </div>
                  <input
                    id="share-expire-minutes"
                    v-model.number="expireMinutes"
                    type="number"
                    min="1"
                    max="525600"
                    class="mt-1 w-full rounded-lg border border-gray-300 px-3 h-10"
                  />
                </div>
                <div class="text-sm text-gray-600">
                  <div class="flex items-center gap-1">
                    <span>{{ t('shareMailbox.startMode') }}</span>
                  </div>
                  <CustomSelect
                    size="sm"
                    v-model="expireStartMode"
                    class="mt-1"
                    :options="expireStartModeOptions"
                  />
                </div>
              </div>
              <div v-else-if="selectedExpireMode === 'days'" class="mt-3">
                <div class="flex items-center gap-1 text-sm text-gray-600">
                  <label for="share-expire-days">{{ t('shareMailbox.days') }}</label>
                </div>
                <input
                  id="share-expire-days"
                  v-model.number="selectedExpireDays"
                  type="number"
                  min="1"
                  class="mt-1 w-full rounded-lg border border-gray-300 px-3 h-10"
                />
              </div>
              <div class="mt-3 grid grid-cols-2 gap-3">
                <div class="text-sm text-gray-600">
                  <div class="flex items-center gap-1">
                    <label for="share-link-count">{{ t('shareMailbox.linkCount') }}</label>
                    <ShareHelpTip :text="t('shareMailbox.linkCountHelp')" />
                  </div>
                  <input
                    id="share-link-count"
                    v-model.number="shareCount"
                    type="number"
                    min="1"
                    max="100"
                    class="mt-1 w-full rounded-lg border border-gray-300 px-3 h-10"
                  />
                  <p class="mt-1 text-xs text-gray-500">{{ t('shareMailbox.linkCountSummary') }}</p>
                </div>
                <div class="flex items-start gap-1 self-end pb-2">
                  <label class="flex items-start gap-2 text-sm text-gray-600">
                    <input v-model="latestOnly" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{{ t('shareMailbox.latestOnly') }}</span>
                  </label>
                  <ShareHelpTip :text="t('shareMailbox.latestOnlyHelp')" />
                </div>
              </div>
            </div>

            <div v-if="effectiveShareCount > 1 || linkNoteDrafts[0]" class="space-y-2">
              <h4 class="text-sm font-semibold text-gray-700">{{ t('shareMailbox.noteColumn') }}</h4>
              <div class="max-h-48 space-y-2 overflow-y-auto pr-1">
                <div v-for="index in effectiveShareCount" :key="index" class="flex items-center gap-2">
                  <label :for="`share-link-note-${index}`" class="w-6 shrink-0 text-center text-xs text-gray-500">{{ index }}</label>
                  <input
                    :id="`share-link-note-${index}`"
                    v-model="linkNoteDrafts[index - 1]"
                    :aria-label="t('shareMailbox.linkNote', { index })"
                    :placeholder="t('shareMailbox.addNote')"
                    :disabled="creating"
                    type="text"
                    maxlength="500"
                    class="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 h-10 text-sm"
                  />
                </div>
              </div>
            </div>

            <!-- 分享链接（创建后显示） -->
            <div
              v-if="shareUrls.length"
              class="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200 rounded-xl p-5 animate-fade-in"
            >
              <div class="flex items-center gap-2 mb-3">
                <svg
                  class="w-5 h-5 text-green-600"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  ></path>
                </svg>
                <label class="text-sm font-semibold text-green-800">
                  {{ t('shareMailbox.linkGenerated') }}
                </label>
              </div>
              <div class="max-h-72 space-y-2 overflow-y-auto pr-1">
                <div
                  v-for="(url, index) in shareUrls"
                  :key="url"
                  class="flex min-w-0 items-center gap-2"
                >
                  <span class="w-6 shrink-0 text-center text-xs text-gray-500">{{
                    index + 1
                  }}</span>
                  <input
                    type="text"
                    :value="url"
                    readonly
                    class="min-w-0 flex-1 rounded-lg border border-green-300 bg-white px-3 py-2 text-xs text-gray-700 outline-none focus:ring-2 focus:ring-green-500"
                  />
                  <button
                    @click="copyText(url)"
                    :title="t('common.copy')"
                    class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-600 text-white hover:bg-primary-700"
                  >
                    <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                      ></path>
                    </svg>
                  </button>
                </div>
              </div>
              <div class="mt-2 flex justify-end">
                <button
                  @click="copyAllShareUrls"
                  class="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white"
                >
                  {{ t('shareMailbox.batchCopy') }}
                </button>
              </div>
            </div>

          </div>
        </div>
            <!-- 操作按钮 -->
            <div class="shrink-0 flex flex-wrap justify-end gap-3 px-4 py-3 sm:px-6 sm:py-4 border-t border-gray-200">
              <button
                @click="$emit('close')"
                class="px-5 py-2.5 text-sm font-medium text-gray-700 bg-white border-2 border-gray-300 rounded-lg hover:bg-gray-50 hover:border-gray-400 transition-all duration-200"
              >
                {{ shareUrls.length ? t('common.close') : t('common.cancel') }}
              </button>
              <div v-if="!shareUrls.length" class="flex items-center gap-2">
                <button
                  @click="handleCreateShare"
                  :disabled="creating"
                  class="px-6 py-2.5 text-sm font-medium text-white bg-primary-600 rounded-lg hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 flex items-center gap-2 shadow-lg hover:shadow-xl"
                >
                <svg
                  v-if="!creating"
                  class="w-4 h-4"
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
                <svg v-else class="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                  <circle
                    class="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    stroke-width="4"
                  ></circle>
                  <path
                    class="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  ></path>
                </svg>
                  {{ creating ? t('shareMailbox.creating') : t('shareMailbox.create') }}
                </button>
              </div>
            </div>
      </div>

      <div
        v-else
        role="dialog" aria-modal="true" :aria-label="t('shareMailbox.linkGenerated')"
        class="app-dialog-panel flex w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
      >
        <div class="shrink-0 flex items-center justify-between gap-3 border-b border-gray-200 px-4 py-3 sm:px-6 sm:py-5">
          <div>
            <div class="flex items-center gap-2">
              <h3 class="text-xl font-semibold text-gray-900">
                {{ t('shareMailbox.linkGenerated') }}
              </h3>
            </div>
            <p v-if="batchTitle.trim()" class="mt-2 break-all text-sm font-medium text-gray-700">{{ batchTitle.trim() }}</p>
            <p class="mt-1 text-sm text-gray-500">
              {{ t('shareMailbox.generatedCount', { count: shareUrls.length }) }}
            </p>
          </div>
          <button
            @click="$emit('close')"
            class="text-gray-400 transition-colors hover:text-gray-600"
            :aria-label="t('common.close')"
          >
            <svg class="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <div class="app-dialog-body flex-1 p-3 sm:p-5">
          <div class="max-h-[min(60vh,32rem)] space-y-2 overflow-y-auto rounded-lg bg-gray-50 p-3">
            <div
              v-for="(url, index) in shareUrls"
              :key="url"
              class="flex min-w-0 items-center gap-2"
            >
              <span class="w-7 shrink-0 text-center text-xs text-gray-500">{{ index + 1 }}</span>
              <div class="min-w-0 flex-1">
                <p v-if="createdLinkNotes[index]" :title="createdLinkNotes[index]" class="mb-1 line-clamp-2 break-words text-sm text-gray-700">{{ createdLinkNotes[index] }}</p>
                <input
                  type="text"
                  :value="url"
                  readonly
                  class="w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700 outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <button
                @click="copyText(url)"
                :title="t('common.copy')"
                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-600 text-white hover:bg-primary-700"
              >
                <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 002 2v8a2 2 0 002 2z"
                  ></path>
                </svg>
              </button>
            </div>
          </div>

          <div class="mt-4 flex items-center justify-between gap-3">
            <button
              @click="copyAllShareUrls"
              class="shrink-0 rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-700"
            >
              {{ t('shareMailbox.batchCopy') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { mailboxShareAPI } from '@/api/mailboxShare'
import { isTauri, extractApiErrorMessage } from '@/services/api'
import { showMessage } from '@/utils/message'
import { useUserStore } from '@/stores/user'
import CustomSelect from '@/components/CustomSelect/index.vue'
import ShareHelpTip from './ShareHelpTip.vue'
import { readSharePreferences, saveSharePreferences } from './sharePreferences'

const props = defineProps({
  visible: Boolean,
  mailboxIds: {
    type: Array,
    required: true
  },
  mailboxType: {
    type: String,
    required: true // 'system' or 'external'
  },
  selectedMailboxes: {
    type: Array,
    default: () => []
  }
})

const emit = defineEmits(['close', 'success'])
const { t } = useI18n()
const userStore = useUserStore()

// 有效期选项
const expireModeOptions = computed(() => [
  { label: t('shareMailbox.minutesMode'), value: 'minutes' },
  { label: t('shareMailbox.daysMode'), value: 'days' },
  { label: t('common.permanent'), value: 'permanent' }
])
const expireStartModeOptions = computed(() => [
  { label: t('shareMailbox.startAtCreated'), value: 'created' },
  { label: t('shareMailbox.startAtFirstOpened'), value: 'first_opened' }
])

const savedPreferences = readSharePreferences()
const selectedExpireMode = ref(savedPreferences.expireMode)
const selectedExpireDays = ref(savedPreferences.expireDays)
const expireMinutes = ref(savedPreferences.expireMinutes)
const expireStartMode = ref(savedPreferences.expireStartMode)
const shareCount = ref(savedPreferences.shareCount)
const latestOnly = ref(savedPreferences.latestOnly)
const creating = ref(false)
const batchTitle = ref('')
const linkNoteDrafts = ref([])
const createdLinkNotes = ref([])
const shareUrls = ref([])
const guestMode = computed(() => !userStore.isAuthenticated && Boolean(props.selectedMailboxes[0]?.claim_token))
const effectiveShareCount = computed(() => guestMode.value ? 1 : Math.max(1, Math.min(100, Math.trunc(Number(shareCount.value) || 1))))

// 完整分享链接
const fullShareUrl = computed(() => {
  if (!shareUrls.value.length) return ''
  // 桌面端用线上地址，保证分享链接可被外部访问
  const origin = isTauri() ? 'https://zjkdongao.cn' : window.location.origin
  return `${origin}${shareUrls.value[0]}`
})

// 创建分享
const handleCreateShare = async () => {
  if (props.mailboxIds.length === 0) {
    showMessage(t('shareMailbox.selectMailboxWarning'), 'warning')
    return
  }

  if (!guestMode.value && selectedExpireMode.value === 'days' && Number(selectedExpireDays.value) <= 0) {
    showMessage(t('shareMailbox.invalidDays'), 'warning')
    return
  }
  if (!guestMode.value && selectedExpireMode.value === 'minutes' && Number(expireMinutes.value) <= 0) {
    showMessage(t('shareMailbox.invalidMinutes'), 'warning')
    return
  }

  creating.value = true
  try {
    const res = await mailboxShareAPI.createShare({
      mailbox_ids: props.mailboxIds,
      mailbox_type: props.mailboxType,
      batch_title: batchTitle.value.trim(),
      share_count: effectiveShareCount.value,
      link_notes: Array.from({ length: effectiveShareCount.value }, (_, index) => (linkNoteDrafts.value[index] || '').trim()),
      expire_mode: guestMode.value ? 'days' : selectedExpireMode.value,
      expire_days: guestMode.value ? 1 : selectedExpireMode.value === 'days' ? selectedExpireDays.value : 0,
      expire_minutes: !guestMode.value && selectedExpireMode.value === 'minutes' ? Number(expireMinutes.value) : null,
      expire_start_mode: !guestMode.value && selectedExpireMode.value === 'minutes' ? expireStartMode.value : 'created',
      latest_only: guestMode.value ? false : latestOnly.value
    }, guestMode.value ? props.selectedMailboxes[0]?.claim_token : '')

    if (res.code === 0) {
      const shares = res.data.shares || [res.data]
      createdLinkNotes.value = shares.map((item) => item.link_note || '')
      shareUrls.value = shares.map(
        (item) => `${isTauri() ? 'https://zjkdongao.cn' : window.location.origin}${item.share_url}`
      )
      saveSharePreferences({
        expireMode: selectedExpireMode.value,
        expireDays: selectedExpireDays.value,
        expireMinutes: expireMinutes.value,
        expireStartMode: expireStartMode.value,
        shareCount: shareCount.value,
        latestOnly: latestOnly.value
      })
      showMessage(t('shareMailbox.createSuccess'), 'success')
      emit('success', res.data)
    } else {
      showMessage(res.message || t('shareMailbox.createFailed'), 'error')
    }
  } catch (error) {
    console.error('创建分享失败:', error)
    showMessage(extractApiErrorMessage(error?.response?.data, error?.message || t('shareMailbox.createFailed')), 'error')
  } finally {
    creating.value = false
  }
}

// 复制分享链接
const copyText = (text) => {
  navigator.clipboard.writeText(text)
  showMessage(t('shareMailbox.copied'), 'success')
}

const copyShareUrl = () => copyText(fullShareUrl.value)
const copyAllShareUrls = () => copyText(shareUrls.value.join('\n'))

const restoreSavedPreferences = () => {
  const preferences = readSharePreferences()
  selectedExpireMode.value = preferences.expireMode
  selectedExpireDays.value = preferences.expireDays
  expireMinutes.value = preferences.expireMinutes
  expireStartMode.value = preferences.expireStartMode
  shareCount.value = preferences.shareCount
  latestOnly.value = preferences.latestOnly
}

// 监听弹窗关闭，重置状态
watch(
  () => props.visible,
  (newVal, oldVal) => {
    if (!newVal && oldVal) {
      // 弹窗关闭时重置状态
      setTimeout(() => {
        if (props.visible) return
        restoreSavedPreferences()
        shareUrls.value = []
        batchTitle.value = ''
        linkNoteDrafts.value = []
        createdLinkNotes.value = []
        creating.value = false
      }, 300)
    }
  },
  { immediate: true }
)
</script>

<style scoped>
@keyframes fade-in {
  from {
    opacity: 0;
    transform: translateY(-10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.animate-fade-in {
  animation: fade-in 0.3s ease-out;
}
</style>
