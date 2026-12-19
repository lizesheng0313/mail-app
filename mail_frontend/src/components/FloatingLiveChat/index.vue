<template>
  <div v-show="active" class="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col items-end gap-3 sm:bottom-6 sm:right-6">
    <Transition name="floating-panel">
      <div
        v-if="visible"
        class="pointer-events-auto flex h-[min(78vh,760px)] flex-col overflow-hidden rounded-[28px] border border-primary-100 bg-white shadow-[0_24px_80px_rgba(15,23,42,0.18)]"
        :class="isAdmin ? 'w-[min(720px,calc(100vw-2rem))]' : 'w-[min(420px,calc(100vw-2rem))]'"
      >
        <div class="border-b border-primary-200 bg-gradient-to-r from-primary-800 via-primary-700 to-primary-500 px-4 py-3 text-white">
          <div class="flex items-center justify-between gap-3">
            <div>
              <p class="text-sm font-semibold">在线客服</p>
            </div>
            <div class="flex items-center gap-3">
              <div class="rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
                {{ onlineCount }} 在线
              </div>
              <button
                type="button"
                aria-label="关闭在线客服"
                class="rounded-lg p-2 text-primary-100 transition-colors hover:bg-white/10 hover:text-white"
                @click="visible = false"
              >
                <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
          <div class="mt-3 flex items-center gap-2 text-xs text-primary-50/90">
            <span class="inline-block h-2 w-2 rounded-full" :class="statusDotClass"></span>
            <span>{{ statusText }}</span>
          </div>
        </div>

        <div
          class="min-h-0 flex-1"
          :class="isAdmin ? 'flex sm:grid sm:grid-cols-[220px_minmax(0,1fr)]' : 'flex'"
        >
          <aside
            v-if="isAdmin"
            data-testid="admin-conversation-list"
            class="min-h-0 w-full shrink-0 flex-col border-r border-gray-200 bg-gray-50/90 sm:w-[220px]"
            :class="mobileShowConversation ? 'hidden sm:flex' : 'flex'"
          >
            <div class="flex shrink-0 items-center justify-between border-b border-gray-200 px-4 py-3">
              <div>
                <p class="text-sm font-semibold text-gray-800">客户会话</p>
                <p class="mt-0.5 text-[11px] text-gray-400">有过消息的客户</p>
              </div>
              <span class="rounded-full bg-primary-50 px-2 py-1 text-[11px] font-medium text-primary-700">
                {{ conversationItems.length }} 个
              </span>
            </div>

            <div class="shrink-0 border-b border-gray-200 px-3 py-3">
              <div class="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2">
                <svg class="h-4 w-4 shrink-0 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="m21 21-4.35-4.35m1.35-5.15a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z" />
                </svg>
                <input
                  v-model.trim="userSearchKeyword"
                  data-testid="admin-user-search-input"
                  type="search"
                  class="min-w-0 flex-1 border-0 bg-transparent p-0 text-xs text-gray-700 outline-none focus:ring-0 placeholder:text-gray-400"
                  placeholder="搜索用户名、邮箱或用户ID"
                  @keydown.enter.exact.prevent="searchUsers"
                />
                <button
                  type="button"
                  data-testid="admin-user-search-button"
                  class="shrink-0 rounded-lg bg-primary-600 px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
                  :disabled="searchingUsers || !userSearchKeyword"
                  @click="searchUsers"
                >
                  {{ searchingUsers ? '搜索中' : '搜索' }}
                </button>
              </div>
              <div v-if="userSearchPerformed" class="mt-2 max-h-48 overflow-y-auto rounded-xl border border-primary-100 bg-white shadow-sm">
                <button
                  v-for="result in userSearchResults"
                  :key="result.user.id"
                  type="button"
                  data-testid="admin-user-search-result"
                  class="flex w-full items-center gap-2 px-3 py-2.5 text-left transition hover:bg-primary-50"
                  @click="startPrivateConversation(result)"
                >
                  <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-100 text-xs font-semibold text-primary-700">
                    {{ result.user.avatar_text }}
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-xs font-semibold text-gray-800">{{ result.user.display_name }}</span>
                    <span class="block truncate text-[10px] text-gray-400">{{ result.user.email || `用户ID：${result.user.id}` }}</span>
                  </span>
                  <span class="shrink-0 text-[10px]" :class="result.is_online ? 'text-emerald-600' : 'text-gray-400'">
                    {{ result.is_online ? '在线' : '离线' }}
                  </span>
                </button>
                <div v-if="!searchingUsers && userSearchResults.length === 0" class="px-3 py-4 text-center text-xs text-gray-400">
                  没有找到匹配的用户
                </div>
              </div>
            </div>

            <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2 pt-2">
              <div
                v-for="conversation in conversationItems"
                :key="conversation.user.id"
                :data-testid="`admin-conversation-item-${conversation.user.id}`"
                role="button"
                tabindex="0"
                class="group mb-1.5 flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left transition-colors"
                :class="(conversation.is_guest ? activeGuestConversationId === conversation.guest_id : activeConversationUserId === conversation.user.id) ? 'bg-white shadow-sm ring-1 ring-primary-100' : 'hover:bg-white/75'"
                @click="selectConversation(conversation)"
                @keydown.enter="selectConversation(conversation)"
              >
                <span
                  class="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-100 text-sm font-semibold text-primary-700"
                >
                  {{ conversation.user.avatar_text }}
                  <span
                    class="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-white"
                    :class="conversation.is_online ? 'bg-emerald-500' : 'bg-gray-300'"
                  ></span>
                </span>
                <span class="min-w-0 flex-1">
                  <span class="flex items-center justify-between gap-2">
                    <span class="truncate text-sm font-semibold text-gray-800">
                      {{ conversation.user.display_name }}
                    </span>
                    <span v-if="conversation.is_guest" class="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">游客</span>
                    <span
                      v-if="conversation.unread_count"
                      :data-testid="`admin-conversation-unread-${conversation.user.id}`"
                      class="shrink-0 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-semibold text-white"
                    >
                      {{ conversation.unread_count > 99 ? '99+' : conversation.unread_count }}
                    </span>
                  </span>
                  <span class="mt-1 flex items-center justify-between gap-2">
                    <span class="truncate text-[11px] text-gray-500">
                      {{ conversation.last_message.content || '暂无消息' }}
                    </span>
                    <span class="shrink-0 text-[10px] text-gray-400">
                      {{ conversation.is_guest ? '游客' : conversation.is_online ? '在线' : '最近联系' }}
                    </span>
                  </span>
                </span>
                <button
                  v-if="!conversation.is_guest"
                  type="button"
                  :data-testid="`admin-remove-conversation-${conversation.user.id}`"
                  class="mt-1 shrink-0 rounded-lg p-1.5 text-gray-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-500 group-hover:opacity-100 focus:opacity-100"
                  aria-label="移除客户会话"
                  title="移除联系人（保留聊天记录）"
                  @click.stop="removeConversation(conversation)"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M6 7h12m-10 0v10m4-10v10m4-10v10M9 7V4h6v3m-8 0h10" />
                  </svg>
                </button>
              </div>

              <div
                v-if="conversationItems.length === 0"
                class="rounded-2xl border border-dashed border-gray-300 bg-white/70 px-3 py-6 text-center text-xs text-gray-500"
              >
                暂无客户会话
              </div>
            </div>
          </aside>

          <section
            :data-testid="isAdmin ? 'admin-chat-pane' : undefined"
            class="min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            :class="isAdmin && !mobileShowConversation ? 'hidden sm:flex' : 'flex'"
          >
            <div
              v-if="isAdmin"
              class="flex shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-4 py-3"
            >
              <button
                data-testid="admin-chat-back"
                type="button"
                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 sm:hidden"
                aria-label="返回客户列表"
                @click="backToConversationList"
              >
                <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold text-gray-800">
                  {{ activeConversation?.user.display_name || '选择客户会话' }}
                </p>
                <p class="mt-0.5 text-[11px] text-gray-400">
                  {{ activeConversation ? (activeConversation.is_guest ? '游客会话' : activeConversation.is_online ? '在线' : '最近联系') : '从左侧选择一位客户开始聊天' }}
                </p>
              </div>
            </div>

            <div
              ref="messageContainerRef"
              data-testid="chat-message-container"
              class="scrollbar-stable min-h-0 flex-1 overflow-y-auto bg-gray-50 px-4 py-4"
              @scroll="handleMessageScroll"
            >
          <div
            v-if="loadingMoreHistory"
            class="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-center text-sm text-gray-500"
          >
            正在加载更早聊天记录...
          </div>

          <div
            v-else-if="hasMoreHistory && messages.length > 0"
            class="text-center text-xs text-gray-400"
          >
            上滑加载更早消息
          </div>

          <div
            v-if="!userStore.isAuthenticated"
            class="rounded-2xl border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm leading-6 text-yellow-800"
          >
            登录后才能查看你的客服会话。
          </div>

          <div v-if="loadingHistory" class="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-500">
            聊天记录加载中...
          </div>

          <div
            v-for="{ message: item, showTimeSeparator, isContinuation } in messageTimeline"
            :key="item.id"
            :data-testid="`chat-message-${item.id}`"
            class="w-full"
            :class="showTimeSeparator ? 'mt-7 first:mt-0' : isContinuation ? 'mt-1.5' : 'mt-4'"
          >
            <div v-if="showTimeSeparator" class="mb-4 flex items-center gap-3 px-1">
              <span aria-hidden="true" class="h-px flex-1 bg-gray-200"></span>
              <time
                data-testid="chat-time-separator"
                :datetime="new Date(item.created_at_ms).toISOString()"
                class="shrink-0 text-[11px] font-medium text-gray-500"
              >{{ formatMessageTime(item.created_at_ms) }}</time>
              <span aria-hidden="true" class="h-px flex-1 bg-gray-200"></span>
            </div>
            <div class="flex w-full" :class="isSelf(item) ? 'justify-end' : 'justify-start'">
              <div
                class="flex min-w-0 w-fit max-w-[88%] items-start gap-2.5"
                :class="isSelf(item) ? 'flex-row-reverse' : ''"
              >
                <div
                  v-if="!isContinuation"
                  data-testid="chat-message-avatar"
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                  :class="isSelf(item) ? 'bg-primary-600 text-white' : getOtherAvatarClass(item)"
                >
                  {{ item.user.avatar_text }}
                </div>
                <div v-else aria-hidden="true" class="w-8 shrink-0"></div>

                <div
                  class="flex min-w-0 flex-col gap-1.5"
                  :class="isSelf(item) ? 'items-end' : 'items-start'"
                >
                  <div
                    v-if="!isContinuation"
                    data-testid="chat-message-sender"
                    class="flex max-w-full items-center gap-2 text-[11px] text-gray-500"
                    :class="isSelf(item) ? 'justify-end' : 'justify-start'"
                  >
                    <span class="truncate font-medium">{{ item.user.display_name }}</span>
                    <span
                    v-if="item.user.is_admin"
                    class="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700"
                    >
                      管理员
                    </span>
                  </div>

                  <div
                    v-if="item.attachments?.length"
                    class="flex w-full"
                    :class="isSelf(item) ? 'justify-end' : 'justify-start'"
                  >
                    <div
                      :class="getAttachmentListClass(item.attachments?.length || 0)"
                    >
                      <button
                        v-for="attachment in item.attachments"
                        :key="attachment.url"
                        type="button"
                        class="overflow-hidden rounded-2xl border border-black/5 bg-white shadow-sm"
                        :class="getAttachmentItemClass(item.attachments?.length || 0)"
                        @click="openImagePreview(attachment.url)"
                      >
                        <img
                          :src="attachment.url"
                          :alt="attachment.filename || 'chat-image'"
                          class="h-full w-full object-cover"
                        />
                      </button>
                    </div>
                  </div>

                  <div
                    v-if="item.content"
                    class="max-w-full rounded-2xl border px-3.5 py-2.5 text-sm leading-6"
                    :class="isSelf(item)
                      ? ['border-transparent bg-primary-600 text-white', !isContinuation && 'rounded-tr-sm']
                      : ['border-gray-200 bg-white text-gray-800', !isContinuation && 'rounded-tl-sm']"
                  >
                    <p class="whitespace-pre-wrap break-words text-left [overflow-wrap:anywhere]">{{ item.content }}</p>
                  </div>
                  <span
                    v-if="isSelf(item)"
                    :data-testid="`chat-read-status-${item.id}`"
                    class="text-[10px]"
                    :class="item.is_read || item.id <= peerReadMessageId ? 'text-primary-600' : 'text-gray-400'"
                  >{{ item.is_read || item.id <= peerReadMessageId ? '已读' : '未读' }}</span>
                </div>
              </div>
            </div>
          </div>

          <div
            v-if="!loadingHistory && messages.length === 0"
            class="rounded-2xl border border-dashed border-gray-300 bg-white/70 px-4 py-6 text-center text-sm text-gray-500"
          >
            {{ isAdmin && !activeConversationUserId && !activeGuestConversationId ? '请先在左侧选择客户会话。' : '还没有客服消息。' }}
          </div>
        </div>

        <div class="border-t border-gray-200 px-4 py-4">
          <div
            v-if="pendingAttachments.length"
            class="mb-3 flex flex-wrap gap-3"
          >
            <div
              v-for="attachment in pendingAttachments"
              :key="attachment.url"
              class="relative overflow-hidden rounded-2xl border border-gray-200 bg-gray-50"
            >
              <img
                :src="attachment.url"
                :alt="attachment.filename || 'pending-image'"
                class="h-20 w-20 object-cover"
              />
              <button
                type="button"
                class="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white transition-colors hover:bg-black/70"
                @click="removePendingAttachment(attachment.url)"
              >
                <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          <div class="flex items-center gap-3 rounded-2xl border border-primary-100 bg-white px-3 py-3 shadow-sm">
            <input
              ref="imageInputRef"
              type="file"
              accept="image/*"
              multiple
              class="hidden"
              @change="handleImageSelection"
            />
            <button
              v-if="userStore.isAuthenticated && !activeGuestConversationId"
              type="button"
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary-100 text-primary-600 transition-colors hover:border-primary-200 hover:bg-primary-50 disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="!canSend || imageUploading"
              title="添加图片"
              @click="openImagePicker"
            >
              <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2 1.586-1.586a2 2 0 012.828 0L20 14m-6-8h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            </button>
            <textarea
              v-model="draft"
              rows="1"
              class="min-h-[24px] min-w-0 flex-1 resize-none border-0 bg-transparent p-0 text-sm leading-10 text-gray-800 outline-none focus:ring-0 placeholder:text-gray-400"
              :disabled="!canSend || (isAdmin && !activeConversationUserId && !activeGuestConversationId)"
              :placeholder="userStore.isAuthenticated ? (isAdmin ? '输入回复，消息会发给当前客户' : 'Enter 发送，Shift+Enter 换行') : '登录后查看客服会话'"
              @keydown.enter.exact.prevent="submitMessage"
              @paste="handleTextareaPaste"
            />
            <button
              v-if="userStore.isAuthenticated"
              data-testid="chat-send-button"
              class="min-w-[72px] shrink-0 whitespace-nowrap rounded-xl bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700"
              :class="{ 'cursor-not-allowed opacity-60': !canSubmit }"
              :disabled="!canSubmit"
              @click="submitMessage"
            >
              {{ imageUploading ? '上传中...' : '发送' }}
            </button>
            <button
              v-else
              class="min-w-[72px] shrink-0 whitespace-nowrap rounded-xl bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700"
              @click="goToLogin"
            >
              去登录
            </button>
          </div>
        </div>
          </section>
        </div>
      </div>
    </Transition>

    <Teleport :to="assistantSupportHost || 'body'" :disabled="!assistantSupportHost">
      <button
        v-if="!visible && showLauncher"
        data-testid="chat-launcher"
        type="button"
        aria-label="打开在线客服"
        :style="assistantSupportHost ? undefined : launcherStyle"
        class="pointer-events-auto group relative flex touch-none select-none items-center justify-center bg-primary-600 text-white transition-colors duration-300 hover:bg-primary-700"
        :class="assistantSupportHost ? 'h-9 w-9 cursor-pointer rounded-xl' : ['h-16 w-16 rounded-full shadow-[0_18px_40px_rgba(37,99,235,0.32)]', launcherDragging ? 'cursor-grabbing' : 'cursor-grab']"
        @pointerdown="startLauncherDrag"
        @click="handleLauncherClick"
      >
        <span
          v-if="totalUnreadCount > 0"
          data-testid="chat-launcher-unread"
          class="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-500 px-1.5 py-0.5 text-center text-[10px] font-semibold leading-4 text-white ring-2 ring-white/85"
        >
          {{ totalUnreadCount > 99 ? '99+' : totalUnreadCount }}
        </span>
        <svg :class="assistantSupportHost ? 'h-5 w-5' : 'h-7 w-7'" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="1.8"
            d="M8 10h.01M12 10h.01M16 10h.01M5 17l-1 4 4-1h10a3 3 0 003-3V7a3 3 0 00-3-3H6a3 3 0 00-3 3v10a3 3 0 002 2z"
          />
        </svg>
        <div v-if="!assistantSupportHost" class="pointer-events-none absolute right-full mr-3 whitespace-nowrap rounded-lg bg-gray-900 px-3 py-2 text-sm text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100">
          {{ visible ? '收起在线客服' : '打开在线客服' }}
          <div class="absolute left-full top-1/2 h-0 w-0 -translate-y-1/2 border-b-4 border-l-4 border-t-4 border-b-transparent border-l-gray-900 border-t-transparent"></div>
        </div>
      </button>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { onRealtimeEvent, subscribeRealtime, emitRealtime, setRealtimeIdentity } from '@/services/realtimeClient'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { assistantSupportHost } from '@/services/unifiedAssistant'

const props = withDefaults(defineProps<{ showLauncher?: boolean; active?: boolean }>(), {
  showLauncher: true,
  active: true
})

import api from '@/services/api'
import { useUserStore } from '@/stores/user'
import { uploadImageFile } from '@/utils/imageUpload'
import { showMessage } from '@/utils/message'
import { buildMessageTimeline, formatMessageTime } from './messageTimeline'

type LiveChatUser = {
  id: number
  display_name: string
  email: string
  is_admin: boolean
  avatar_text: string
}

type LiveChatMessage = {
  id: number
  is_read?: boolean
  content: string
  attachments?: Array<{
    url: string
    filename?: string
    size?: number
  }>
  created_at_ms: number
  recipient_user_id?: number | null
  user: LiveChatUser
}

type LiveChatConversation = {
  peer_last_read_message_id?: number
  is_guest?: boolean
  guest_id?: number
  user: LiveChatUser
  is_online: boolean
  unread_count: number
  last_message: {
    content: string
    created_at_ms: number
  }
}

type LiveChatUserSearchResult = {
  user: LiveChatUser
  is_online: boolean
}

const getAttachmentListClass = (count: number) => {
  return count > 1 ? 'grid max-w-[240px] grid-cols-2 gap-2' : 'w-24'
}

const getAttachmentItemClass = (count: number) => {
  return count > 1 ? 'h-24 w-[116px]' : 'block h-24 w-24'
}

type SocketPayload =
  | { type: 'connected'; online_count?: number; user?: LiveChatUser | null }
  | { type: 'online_count'; online_count?: number }
  | { type: 'message'; message?: LiveChatMessage; online_count?: number }
  | { type: 'error'; message?: string }
  | { type: 'pong' }

const router = useRouter()
const userStore = useUserStore()

const visible = ref(false)
const launcherDragging = ref(false)
const launcherOffset = ref({ x: 0, y: 0 })
const draft = ref('')
const messages = ref<LiveChatMessage[]>([])
const messageTimeline = computed(() => buildMessageTimeline(
  messages.value,
  item => `${item.user.is_admin ? 'admin' : 'user'}:${item.user.id}`,
))
const conversations = ref<LiveChatConversation[]>([])
const guestConversations = ref<LiveChatConversation[]>([])
const activeConversationUserId = ref(0)
const activeGuestConversationId = ref(0)
const selectedSearchTarget = ref<LiveChatUserSearchResult | null>(null)
const removingConversationUserId = ref(0)
const mobileShowConversation = ref(false)
const loadingHistory = ref(false)
const loadingMoreHistory = ref(false)
const onlineCount = ref(0)
const unreadCount = ref(0)
const peerReadMessageId = ref(0)
const guestUnreadCount = ref(0)
const connectionStatus = ref<'idle' | 'connecting' | 'connected' | 'error'>('idle')
const messageContainerRef = ref<HTMLElement | null>(null)
const imageInputRef = ref<HTMLInputElement | null>(null)
const hasMoreHistory = ref(false)
const imageUploading = ref(false)
const sendingGuestReply = ref(false)
const pendingAttachments = ref<Array<{ url: string; filename: string; size: number }>>([])
const socketUserId = ref(0)
const userSearchKeyword = ref('')
const userSearchResults = ref<LiveChatUserSearchResult[]>([])
const searchingUsers = ref(false)
const userSearchPerformed = ref(false)

let socketSubscriptions: Array<() => void> = []
let historyLoaded = false
let historyRequest: Promise<unknown> | null = null
let historyRequestVersion = 0
let conversationsRequest: Promise<unknown> | null = null
let historyCursor = 0
let summaryRequest: Promise<unknown> | null = null
let chatStateRequest: Promise<unknown> | null = null
const readMessageIds = new Map<string, number>()
const pendingReadKeys = new Set<string>()
const receivedSocketMessageIds = new Set<number>()
const MAX_CHAT_IMAGES = 4
const MESSAGE_BOTTOM_THRESHOLD_PX = 48
const LAUNCHER_POSITION_KEY = 'live_chat_launcher_position'
const LAUNCHER_SIZE = 64
const LAUNCHER_EDGE_GAP = 8
const DRAG_THRESHOLD = 4

let launcherDragStart: {
  pointerId: number
  clientX: number
  clientY: number
  offsetX: number
  offsetY: number
} | null = null
let launcherDragMoved = false
let suppressLauncherClick = false

const launcherStyle = computed(() => ({
  transform: `translate3d(${launcherOffset.value.x}px, ${launcherOffset.value.y}px, 0)`
}))

const clampLauncherOffset = (offset: { x: number; y: number }) => {
  if (typeof window === 'undefined') return offset
  const compact = window.matchMedia('(max-width: 639px)').matches
  const baseRight = compact ? 16 : 24
  const baseBottom = compact ? 16 : 24
  const baseLeft = window.innerWidth - baseRight - LAUNCHER_SIZE
  const baseTop = window.innerHeight - baseBottom - LAUNCHER_SIZE
  const minX = LAUNCHER_EDGE_GAP - baseLeft
  const maxX = window.innerWidth - LAUNCHER_EDGE_GAP - LAUNCHER_SIZE - baseLeft
  const minY = LAUNCHER_EDGE_GAP - baseTop
  const maxY = window.innerHeight - LAUNCHER_EDGE_GAP - LAUNCHER_SIZE - baseTop

  return {
    x: Math.min(Math.max(Math.round(offset.x), minX), maxX),
    y: Math.min(Math.max(Math.round(offset.y), minY), maxY)
  }
}

const saveLauncherPosition = () => {
  try {
    localStorage.setItem(LAUNCHER_POSITION_KEY, JSON.stringify(launcherOffset.value))
  } catch {}
}

const loadLauncherPosition = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(LAUNCHER_POSITION_KEY) || '{}')
    launcherOffset.value = clampLauncherOffset({
      x: Number(stored.x || 0),
      y: Number(stored.y || 0)
    })
  } catch {
    launcherOffset.value = { x: 0, y: 0 }
  }
}

const handleLauncherDragMove = (event: PointerEvent) => {
  if (!launcherDragStart || event.pointerId !== launcherDragStart.pointerId) return
  const deltaX = event.clientX - launcherDragStart.clientX
  const deltaY = event.clientY - launcherDragStart.clientY
  if (Math.hypot(deltaX, deltaY) >= DRAG_THRESHOLD) launcherDragMoved = true
  launcherOffset.value = clampLauncherOffset({
    x: launcherDragStart.offsetX + deltaX,
    y: launcherDragStart.offsetY + deltaY
  })
}

const stopLauncherDrag = (event?: PointerEvent) => {
  if (!launcherDragStart || (event && event.pointerId !== launcherDragStart.pointerId)) return
  launcherDragging.value = false
  launcherDragStart = null
  window.removeEventListener('pointermove', handleLauncherDragMove)
  window.removeEventListener('pointerup', stopLauncherDrag)
  window.removeEventListener('pointercancel', stopLauncherDrag)
  if (!launcherDragMoved) return
  suppressLauncherClick = true
  saveLauncherPosition()
  window.setTimeout(() => {
    suppressLauncherClick = false
  }, 0)
}

const startLauncherDrag = (event: PointerEvent) => {
  if (assistantSupportHost.value || event.button !== 0) return
  launcherDragStart = {
    pointerId: event.pointerId,
    clientX: event.clientX,
    clientY: event.clientY,
    offsetX: launcherOffset.value.x,
    offsetY: launcherOffset.value.y
  }
  launcherDragMoved = false
  launcherDragging.value = true
  ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
  window.addEventListener('pointermove', handleLauncherDragMove)
  window.addEventListener('pointerup', stopLauncherDrag)
  window.addEventListener('pointercancel', stopLauncherDrag)
}

const handleLauncherClick = () => {
  if (suppressLauncherClick) return
  toggleVisible()
}

const keepLauncherInViewport = () => {
  launcherOffset.value = clampLauncherOffset(launcherOffset.value)
  saveLauncherPosition()
}

const normalizeUserId = (value: unknown) => {
  const normalized = Number(value || 0)
  return Number.isFinite(normalized) ? normalized : 0
}

const isCompactViewport = () => (
  typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches
)

const selfUserId = computed(() => normalizeUserId(socketUserId.value || userStore.user?.id))
const canSend = computed(() => userStore.isAuthenticated && (
  activeGuestConversationId.value > 0 || connectionStatus.value === 'connected'
))
const isAdmin = computed(() => Boolean(userStore.user?.is_admin))
const totalUnreadCount = computed(() => unreadCount.value + (isAdmin.value ? guestUnreadCount.value : 0))
const conversationItems = computed(() => [...conversations.value, ...guestConversations.value]
  .sort((a, b) => Number(b.last_message?.created_at_ms || 0) - Number(a.last_message?.created_at_ms || 0)))
const activeConversation = computed<LiveChatConversation | undefined>(() => {
  const existingConversation = activeGuestConversationId.value
    ? guestConversations.value.find((conversation) => conversation.guest_id === activeGuestConversationId.value)
    : conversations.value.find((conversation) => conversation.user.id === activeConversationUserId.value)
  if (existingConversation) return existingConversation

  if (
    selectedSearchTarget.value &&
    selectedSearchTarget.value.user.id === activeConversationUserId.value
  ) {
    return {
      user: selectedSearchTarget.value.user,
      is_online: selectedSearchTarget.value.is_online,
      unread_count: 0,
      last_message: {
        content: '',
        created_at_ms: 0,
      },
    }
  }

  return undefined
})
const canSubmit = computed(() =>
  canSend.value &&
  (!isAdmin.value || activeConversationUserId.value > 0 || activeGuestConversationId.value > 0) &&
  !imageUploading.value &&
  !sendingGuestReply.value &&
  (Boolean(draft.value.trim()) || (!activeGuestConversationId.value && pendingAttachments.value.length > 0))
)

const statusText = computed(() => {
  if (!userStore.isAuthenticated) return '登录后可加入'
  if (connectionStatus.value === 'connected') return '实时连接中'
  if (connectionStatus.value === 'connecting') return '连接中...'
  if (connectionStatus.value === 'error') return '连接异常，重试中'
  return '准备连接'
})

const statusDotClass = computed(() => {
  if (!userStore.isAuthenticated) return 'bg-yellow-300'
  if (connectionStatus.value === 'connected') return 'bg-emerald-300'
  if (connectionStatus.value === 'connecting') return 'bg-yellow-300'
  if (connectionStatus.value === 'error') return 'bg-red-300'
  return 'bg-primary-200'
})

const isSelf = (item: LiveChatMessage) => normalizeUserId(item.user?.id) === selfUserId.value

const getMessageConversationUserId = (message: LiveChatMessage) => (
  message.user.is_admin
    ? normalizeUserId(message.recipient_user_id)
    : normalizeUserId(message.user.id)
)

const OTHER_AVATAR_STYLES = [
  'border border-sky-200 bg-sky-50 text-sky-700',
  'border border-violet-200 bg-violet-50 text-violet-700',
  'border border-amber-200 bg-amber-50 text-amber-700',
  'border border-emerald-200 bg-emerald-50 text-emerald-700',
  'border border-rose-200 bg-rose-50 text-rose-700',
  'border border-cyan-200 bg-cyan-50 text-cyan-700'
]

const getOtherStyleIndex = (item: LiveChatMessage) => {
  const userId = Number(item.user?.id || 0)
  return Math.abs(userId) % OTHER_AVATAR_STYLES.length
}

const getOtherAvatarClass = (item: LiveChatMessage) => {
  return OTHER_AVATAR_STYLES[getOtherStyleIndex(item)]
}

const searchUsers = async () => {
  if (!isAdmin.value || searchingUsers.value) return

  const keyword = userSearchKeyword.value.trim()
  userSearchPerformed.value = Boolean(keyword)
  if (!keyword) {
    userSearchResults.value = []
    return
  }

  searchingUsers.value = true
  try {
    const response: any = await api.get('/live-chat/users/search', {
      params: { keyword },
      suppressErrorMessage: true, timeout: 15000,
    } as any)
    if (response?.code === 0) {
      userSearchResults.value = Array.isArray(response.data?.items)
        ? response.data.items
        : []
    } else {
      userSearchResults.value = []
    }
  } catch (error: any) {
    userSearchResults.value = []
    showMessage(error?.message || '搜索用户失败', 'error')
  } finally {
    searchingUsers.value = false
  }
}

const startPrivateConversation = async (result: LiveChatUserSearchResult) => {
  if (!isAdmin.value) return
  const userId = normalizeUserId(result?.user?.id)
  if (userId <= 0) return

  const existingConversation = conversations.value.find(
    (conversation) => normalizeUserId(conversation.user.id) === userId,
  )
  if (existingConversation) {
    await selectConversation(existingConversation)
    return
  }

  selectedSearchTarget.value = result
  activeConversationUserId.value = userId
  activeGuestConversationId.value = 0
  peerReadMessageId.value = 0
  mobileShowConversation.value = true
  userSearchKeyword.value = ''
  userSearchResults.value = []
  userSearchPerformed.value = false
  messages.value = []
  historyLoaded = false
  historyCursor = 0
  hasMoreHistory.value = false
  await loadHistory(true)
  await scrollToBottom()
}

const selectConversation = async (conversation: LiveChatConversation) => {
  if (!isAdmin.value) return
  const nextGuestId = Number(conversation.guest_id || 0)
  const nextUserId = normalizeUserId(conversation.user.id)
  if (conversation.is_guest ? nextGuestId <= 0 : nextUserId <= 0) return

  selectedSearchTarget.value = null
  activeConversationUserId.value = conversation.is_guest ? 0 : nextUserId
  activeGuestConversationId.value = conversation.is_guest ? nextGuestId : 0
  peerReadMessageId.value = 0
  mobileShowConversation.value = true
  messages.value = []
  pendingAttachments.value = []
  historyLoaded = false
  historyCursor = 0
  hasMoreHistory.value = false
  await loadHistory(true)
  await scrollToBottom()
  if (visible.value && (!conversation.is_guest || historyLoaded)) {
    await markMessagesRead()
  }
}

const removeConversation = async (conversation: LiveChatConversation) => {
  if (!isAdmin.value) return
  const customerUserId = normalizeUserId(conversation.user.id)
  if (customerUserId <= 0 || removingConversationUserId.value > 0) return

  removingConversationUserId.value = customerUserId
  try {
    const response: any = await api.delete(`/live-chat/conversations/${customerUserId}`)
    if (response?.code !== 0) {
      showMessage(response?.message || '移除联系人失败', 'error')
      return
    }

    unreadCount.value = Math.max(0, unreadCount.value - Number(conversation.unread_count || 0))
    conversations.value = conversations.value.filter(
      (item) => normalizeUserId(item.user.id) !== customerUserId,
    )
    if (selectedSearchTarget.value?.user.id === customerUserId) {
      selectedSearchTarget.value = null
    }
    if (activeConversationUserId.value === customerUserId) {
      activeConversationUserId.value = 0
      mobileShowConversation.value = false
      messages.value = []
      historyLoaded = false
      historyCursor = 0
      hasMoreHistory.value = false
    }
  } catch (error: any) {
    showMessage(error?.message || '移除联系人失败', 'error')
  } finally {
    removingConversationUserId.value = 0
  }
}

const loadConversations = async () => {
  if (!isAdmin.value) return
  // Socket.IO 触发的刷新也复用正在进行的请求，避免多条新消息同时打爆列表接口。
  if (conversationsRequest) return conversationsRequest

  conversationsRequest = (async () => {
    try {
      const [response, guestResponse]: any[] = await Promise.all([
        api.get('/live-chat/conversations', { suppressErrorMessage: true, timeout: 15000 } as any).catch(() => null),
        api.get('/live-chat/guest/conversations', { suppressErrorMessage: true, timeout: 15000 } as any).catch(() => null),
      ])
      if (response?.code !== 0 || guestResponse?.code !== 0) return false
      if (response?.code === 0) {
        conversations.value = Array.isArray(response.data?.items) ? response.data.items : []
        unreadCount.value = Number(response.data?.unread_count ?? conversations.value.reduce(
          (total, item) => total + Number(item.unread_count || 0), 0,
        ))
      }
      if (guestResponse?.code === 0) {
        const guestItems = Array.isArray(guestResponse.data?.items) ? guestResponse.data.items : []
        guestUnreadCount.value = Number(guestResponse.data?.unread_count || 0)
        guestConversations.value = guestItems.map((item: any) => {
          const guestId = Number(item.id)
          return {
            is_guest: true,
            guest_id: guestId,
            user: {
              id: -guestId,
              display_name: `游客 #${guestId}`,
              email: '',
              is_admin: false,
              avatar_text: '游',
            },
            is_online: false,
            unread_count: Number(item.unread_count || 0),
            peer_last_read_message_id: Number(item.peer_last_read_message_id || 0),
            last_message: {
              content: String(item.last_message || ''),
              created_at_ms: Number(item.updated_at_ms || 0),
            },
          } as LiveChatConversation
        })
      }
      const activeStillExists = activeGuestConversationId.value
        ? guestConversations.value.some((conversation) => conversation.guest_id === activeGuestConversationId.value)
        : conversations.value.some((conversation) => conversation.user.id === activeConversationUserId.value)
      if (activeStillExists) {
        selectedSearchTarget.value = null
        peerReadMessageId.value = Math.max(peerReadMessageId.value, Number(activeConversation.value?.peer_last_read_message_id || 0))
      }
      if (!activeStillExists) {
        const isSearchTargetActive = selectedSearchTarget.value?.user.id === activeConversationUserId.value
        if (!isSearchTargetActive) {
          activeConversationUserId.value = 0
          activeGuestConversationId.value = 0
          mobileShowConversation.value = false
          messages.value = []
          historyLoaded = false
        }
      }

    } catch (error) {
      console.error('加载客服会话失败:', error)
      return false
    } finally {
      conversationsRequest = null
    }
  })()

  return conversationsRequest
}

const toggleVisible = async () => {
  visible.value = !visible.value
  if (visible.value) {
    if (isAdmin.value) {
      mobileShowConversation.value = false
      await loadConversations()
      if (activeGuestConversationId.value || (activeConversationUserId.value && !historyLoaded)) {
        await loadHistory(true)
      }
    } else {
      await loadHistory(!historyLoaded)
    }
    await scrollToBottom()
    if (userStore.isAuthenticated && (!activeGuestConversationId.value || historyLoaded)) {
      await markMessagesRead()
    }
  }
}

defineExpose({ open: () => visible.value ? undefined : toggleVisible() })

watch(() => router.currentRoute?.value?.query, async query => {
  if (!isAdmin.value || !query) return
  const userId = Number(query.support_user || 0)
  const guestId = Number(query.support_guest || 0)
  if (!(Number.isSafeInteger(userId) && userId > 0) && !(Number.isSafeInteger(guestId) && guestId > 0)) return
  if (!visible.value) await toggleVisible()
  else await loadConversations()
  const target = conversationItems.value.find(item => guestId
    ? item.is_guest && item.guest_id === guestId
    : !item.is_guest && item.user.id === userId)
  if (target) await selectConversation(target)
  const remaining = { ...query }
  delete remaining.support_user; delete remaining.support_guest
  await router.replace?.({ query: remaining })
}, { immediate: true })

const backToConversationList = () => {
  if (!isAdmin.value) return
  mobileShowConversation.value = false
}

const goToLogin = () => {
  router.push('/login')
}

const openImagePreview = (url: string) => {
  window.open(url, '_blank', 'noopener,noreferrer')
}

const openImagePicker = () => {
  imageInputRef.value?.click()
}

const removePendingAttachment = (url: string) => {
  pendingAttachments.value = pendingAttachments.value.filter((item) => item.url !== url)
}

const uploadImages = async (files: File[]) => {
  if (activeGuestConversationId.value) {
    showMessage('游客会话暂不支持发送图片', 'warning')
    return
  }
  const availableSlots = MAX_CHAT_IMAGES - pendingAttachments.value.length
  if (availableSlots <= 0) {
    showMessage(`最多只能发送 ${MAX_CHAT_IMAGES} 张图片`, 'warning')
    return
  }

  const selectedFiles = files.slice(0, availableSlots)
  if (!selectedFiles.length) return

  imageUploading.value = true
  try {
    for (const file of selectedFiles) {
      const uploaded = await uploadImageFile(file)
      pendingAttachments.value.push({
        url: uploaded.url,
        filename: uploaded.filename || file.name || '',
        size: Number(uploaded.size || file.size || 0),
      })
    }
  } catch (error: any) {
    showMessage(error?.message || '图片上传失败', 'error')
  } finally {
    imageUploading.value = false
  }
}

const extractImageFiles = (fileList: FileList | null | undefined) => {
  return Array.from(fileList || []).filter((file) => file.type.startsWith('image/'))
}

const handleImageSelection = async (event: Event) => {
  const target = event.target as HTMLInputElement | null
  const imageFiles = extractImageFiles(target?.files)
  if (target) {
    target.value = ''
  }
  await uploadImages(imageFiles)
}

const handleTextareaPaste = async (event: ClipboardEvent) => {
  const items = Array.from(event.clipboardData?.items || [])
  const files = items
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file))

  if (!files.length) return
  event.preventDefault()
  await uploadImages(files)
}

const upsertMessage = (message: LiveChatMessage) => {
  const existingIndex = messages.value.findIndex((item) => item.id === message.id)
  if (existingIndex >= 0) {
    messages.value.splice(existingIndex, 1, message)
    return
  }
  messages.value.push(message)
  hasMoreHistory.value = hasMoreHistory.value || messages.value.length >= 60
}

const scrollToBottom = async () => {
  await nextTick()
  const element = messageContainerRef.value
  if (!element) return
  element.scrollTop = element.scrollHeight
}

const isMessageNearBottom = () => {
  const element = messageContainerRef.value
  if (!element) return true
  return element.scrollHeight - element.scrollTop - element.clientHeight <= MESSAGE_BOTTOM_THRESHOLD_PX
}

const loadSummary = async () => {
  if (summaryRequest) return summaryRequest

  summaryRequest = (async () => {
    try {
      const response: any = await api.get('/live-chat/summary', {
        suppressErrorMessage: true, timeout: 15000
      } as any)
      if (response.code !== 0) return false
      if (response.code === 0) {
        onlineCount.value = Number(response.data?.online_count || 0)
        peerReadMessageId.value = Math.max(peerReadMessageId.value, Number(response.data?.peer_last_read_message_id || 0))
        unreadCount.value = userStore.isAuthenticated
          ? Number(response.data?.unread_count || 0)
          : 0
      }
    } catch (error) {
      console.error('加载聊天室摘要失败:', error)
      return false
    } finally {
      summaryRequest = null
    }
  })()

  return summaryRequest
}

const markMessagesRead = async (messageId?: number) => {
  if (!userStore.isAuthenticated || !historyLoaded || !isChatPaneVisible() || !isMessageNearBottom()) return
  const lastMessageId = Number(messageId || messages.value[messages.value.length - 1]?.id || 0)
  if (lastMessageId <= 0) return
  const guestId = activeGuestConversationId.value
  const customerId = activeConversationUserId.value
  const readKey = guestId ? `guest:${guestId}` : `user:${isAdmin.value ? customerId : selfUserId.value}`
  if (lastMessageId <= (readMessageIds.get(readKey) || 0) || pendingReadKeys.has(readKey)) return
  pendingReadKeys.add(readKey)

  if (guestId) {
    let succeeded = false
    try {
      const response: any = await api.post(
        `/live-chat/guest/conversations/${guestId}/read`,
        { last_read_message_id: lastMessageId },
        { suppressErrorMessage: true, timeout: 15000 } as any,
      )
      if (response?.code !== 0) return
      readMessageIds.set(readKey, lastMessageId)
      succeeded = true
      const active = guestConversations.value.find((conversation) => conversation.guest_id === guestId)
      if (active) {
        guestUnreadCount.value = Math.max(0, guestUnreadCount.value - Number(active.unread_count || 0))
        active.unread_count = 0
      }
    } catch {} finally {
      pendingReadKeys.delete(readKey)
      if (succeeded && activeGuestConversationId.value === guestId &&
          Number(messages.value.at(-1)?.id || 0) > lastMessageId) void markMessagesRead()
    }
    return
  }

  let succeeded = false
  try {
    const response: any = await api.post(
      '/live-chat/read',
      {
        last_read_message_id: lastMessageId,
        ...(isAdmin.value && customerId
          ? { conversation_user_id: customerId }
          : {}),
      },
      { suppressErrorMessage: true, timeout: 15000 } as any
    )
    if (response?.code !== 0) return
    readMessageIds.set(readKey, lastMessageId)
    succeeded = true
    const active = conversations.value.find(
      (conversation) => conversation.user.id === customerId,
    )
    unreadCount.value = Number(response.data?.unread_count ?? (
      isAdmin.value ? Math.max(0, unreadCount.value - Number(active?.unread_count || 0)) : 0
    ))
    if (active) active.unread_count = 0
  } catch {} finally {
    pendingReadKeys.delete(readKey)
    if (succeeded && !activeGuestConversationId.value && customerId === activeConversationUserId.value &&
        Number(messages.value.at(-1)?.id || 0) > lastMessageId) void markMessagesRead()
  }
}

const cleanupSocket = () => {
  for (const unsubscribe of socketSubscriptions) unsubscribe()
  socketSubscriptions = []
  socketUserId.value = 0
  connectionStatus.value = 'idle'
}

const loadHistory = async (force = false) => {
  if (historyLoaded && !force) return
  if (historyRequest && !force) return historyRequest

  const requestVersion = ++historyRequestVersion
  const requestedGuestId = activeGuestConversationId.value
  const requestedUserId = activeConversationUserId.value
  if (isAdmin.value && !requestedGuestId && !requestedUserId) return
  historyRequest = (async () => {
    loadingHistory.value = true
    try {
      const guestId = requestedGuestId
      if (guestId) {
        const response: any = await api.get(`/live-chat/guest/conversations/${guestId}/messages`, {
          suppressErrorMessage: true, timeout: 15000,
        } as any)
        if (requestVersion !== historyRequestVersion || guestId !== activeGuestConversationId.value) return
        if (response?.code !== 0) return false
        if (response?.code === 0) {
          const guestItems = Array.isArray(response.data?.items) ? response.data.items : []
          messages.value = guestItems.map((item: any) => ({
            id: Number(item.id),
            is_read: Boolean(item.is_read),
            content: String(item.content || ''),
            created_at_ms: Number(item.created_at_ms || 0),
            user: item.sender_type === 'admin'
              ? { id: selfUserId.value, display_name: '客服', email: '', is_admin: true, avatar_text: '客' }
              : { id: -guestId, display_name: `游客 #${guestId}`, email: '', is_admin: false, avatar_text: '游' },
          }))
          hasMoreHistory.value = false
          historyLoaded = true
        }
        return
      }
      const response: any = await api.get('/live-chat/messages', {
        params: {
          limit: 60,
          ...(isAdmin.value && activeConversationUserId.value
            ? { conversation_user_id: activeConversationUserId.value }
            : {}),
        },
        suppressErrorMessage: true, timeout: 15000
      } as any)
      if (requestVersion !== historyRequestVersion || requestedUserId !== activeConversationUserId.value || activeGuestConversationId.value) return
      if (response.code !== 0) return false
      if (response.code === 0) {
        messages.value = Array.isArray(response.data?.items) ? response.data.items : []
        peerReadMessageId.value = Math.max(peerReadMessageId.value, Number(response.data?.peer_last_read_message_id || 0))
        historyCursor = Number(response.data?.next_before_message_id || messages.value[0]?.id || 0)
        hasMoreHistory.value = Boolean(response.data?.has_more)
        onlineCount.value = Number(response.data?.online_count || 0)
        unreadCount.value = userStore.isAuthenticated
          ? Number(response.data?.unread_count || 0)
          : 0
        historyLoaded = true
      }
    } catch (error) {
      console.error('加载聊天室历史失败:', error)
      return false
    } finally {
      if (requestVersion === historyRequestVersion) {
        loadingHistory.value = false
        historyRequest = null
      }
    }
  })()

  return historyRequest
}

const loadOlderHistory = async () => {
  if (activeGuestConversationId.value) return
  if (isAdmin.value && !activeConversationUserId.value) return
  if (loadingMoreHistory.value || loadingHistory.value || !hasMoreHistory.value) return
  const beforeMessageId = Number(historyCursor || messages.value[0]?.id || 0)
  if (beforeMessageId <= 0) return

  const element = messageContainerRef.value
  const previousScrollHeight = element?.scrollHeight || 0
  const previousScrollTop = element?.scrollTop || 0

  loadingMoreHistory.value = true
  try {
    const response: any = await api.get('/live-chat/messages', {
      params: {
        limit: 60,
        before_message_id: beforeMessageId,
        ...(isAdmin.value && activeConversationUserId.value
          ? { conversation_user_id: activeConversationUserId.value }
          : {}),
      },
      suppressErrorMessage: true, timeout: 15000
    } as any)
    if (response.code === 0) {
      const olderItems = Array.isArray(response.data?.items) ? response.data.items : []
      if (olderItems.length > 0) {
        const existingIds = new Set(messages.value.map((item) => item.id))
        const mergedItems = olderItems.filter((item: LiveChatMessage) => !existingIds.has(item.id))
        messages.value = [...mergedItems, ...messages.value]
      }
      historyCursor = Number(response.data?.next_before_message_id || messages.value[0]?.id || 0)
      hasMoreHistory.value = Boolean(response.data?.has_more)

      await nextTick()
      if (element) {
        const nextScrollHeight = element.scrollHeight
        element.scrollTop = nextScrollHeight - previousScrollHeight + previousScrollTop
      }
    }
  } finally {
    loadingMoreHistory.value = false
  }
}

const handleMessageScroll = () => {
  const element = messageContainerRef.value
  if (!element || !visible.value) return
  if (element.scrollTop <= 60) {
    void loadOlderHistory()
  }
  if (isMessageNearBottom()) void markMessagesRead()
}

const isChatPaneVisible = () => props.active && visible.value && document.visibilityState !== 'hidden' && (
  !isAdmin.value || ((!isCompactViewport() || mobileShowConversation.value) && (
    activeConversationUserId.value > 0 || activeGuestConversationId.value > 0
  ))
)

const refreshChatState = async (refreshHistory = true) => {
  if (!userStore.isAuthenticated || document.visibilityState === 'hidden') return
  if (chatStateRequest) return chatStateRequest

  chatStateRequest = (async () => {
    const summary = isAdmin.value ? await loadConversations() : await loadSummary()
    if (summary === false) return false
    if (refreshHistory && isChatPaneVisible() && isMessageNearBottom()) {
      if (loadingHistory.value) return false
      if (await loadHistory(true) === false) return false
      await scrollToBottom()
      await markMessagesRead()
    }
  })().finally(() => {
    chatStateRequest = null
  })

  return chatStateRequest
}

const handleSocketPayload = async (payload: SocketPayload) => {
  if ('online_count' in payload && typeof payload.online_count === 'number') {
    onlineCount.value = payload.online_count
  }

  if (payload.type === 'connected') {
    socketUserId.value = normalizeUserId(payload.user?.id || userStore.user?.id)
    return
  }

  if (payload.type === 'message' && payload.message) {
    if (receivedSocketMessageIds.has(payload.message.id)) return
    receivedSocketMessageIds.add(payload.message.id)
    if (receivedSocketMessageIds.size > 500) receivedSocketMessageIds.delete(receivedSocketMessageIds.values().next().value!)
    const conversationUserId = getMessageConversationUserId(payload.message)
    if (isAdmin.value && conversationUserId !== activeConversationUserId.value) {
      void loadConversations()
      return
    }
    const shouldFollowNewMessage = isMessageNearBottom()
    upsertMessage(payload.message)
    if (isChatPaneVisible()) {
      if (shouldFollowNewMessage) {
        await scrollToBottom()
        if (userStore.isAuthenticated) {
          await markMessagesRead(payload.message.id)
        }
      }
    }
    if (isAdmin.value) {
      await loadConversations()
    }
    return
  }

  if (payload.type === 'error' && payload.message) {
    showMessage(payload.message, 'error')
  }
}

const connectSocket = async () => {
  cleanupSocket()
  connectionStatus.value = 'connecting'
  setRealtimeIdentity(localStorage.getItem('token') || '', normalizeUserId(userStore.user?.id))
  socketSubscriptions = [
    onRealtimeEvent('connect', () => { connectionStatus.value = 'connected' }),
    onRealtimeEvent('disconnect', () => { connectionStatus.value = 'error' }),
    onRealtimeEvent('chat_event', (payload: SocketPayload) => { void handleSocketPayload(payload) }),
    subscribeRealtime(['chat_state_changed'], (payload, event) => {
      if (event !== 'realtime_reset' && payload?.type === 'read_receipt') {
        const isActiveConversation = activeGuestConversationId.value
          ? Number(payload.guest_conversation_id) === activeGuestConversationId.value
          : !payload.guest_conversation_id && Number(payload.conversation_user_id) === (
            isAdmin.value ? activeConversationUserId.value : selfUserId.value
          )
        const isPeer = isAdmin.value ? payload.reader_type !== 'admin' : payload.reader_type === 'admin'
        if (isActiveConversation && isPeer) {
          peerReadMessageId.value = Math.max(peerReadMessageId.value, Number(payload.last_read_message_id || 0))
        }
        return
      }
      return refreshChatState(
        event === 'realtime_reset' || !payload || !('message_id' in payload) || Number(payload.message_id) > 0
      )
    }),
  ]
}

const sendGuestReply = async (guestId: number, content: string) => {
  if (sendingGuestReply.value) return
  sendingGuestReply.value = true
  try {
    const response: any = await api.post(
      `/live-chat/guest/conversations/${guestId}/reply`,
      { content },
      { suppressErrorMessage: true, timeout: 15000 } as any,
    )
    if (response?.code !== 0) {
      showMessage(response?.message || '回复游客失败', 'error')
      return
    }
    if (guestId === activeGuestConversationId.value) {
      draft.value = ''
      await loadHistory(true)
      await scrollToBottom()
    }
    await loadConversations()
  } catch (error: any) {
    showMessage(error?.response?.data?.detail || error?.message || '回复游客失败', 'error')
  } finally {
    sendingGuestReply.value = false
  }
}

const submitMessage = () => {
  const content = draft.value.trim()
  const attachments = pendingAttachments.value.map((item) => ({
    url: item.url,
    filename: item.filename,
    size: item.size,
  }))
  if (!content && !attachments.length) return

  if (!userStore.isAuthenticated) {
    showMessage('请先登录后再发言', 'warning')
    return
  }

  if (isAdmin.value && activeGuestConversationId.value) {
    if (!content || sendingGuestReply.value) return
    void sendGuestReply(activeGuestConversationId.value, content)
    return
  }

  if (isAdmin.value && !activeConversationUserId.value) {
    showMessage('请先选择客户会话', 'warning')
    return
  }

  if (connectionStatus.value !== 'connected') {
    showMessage('聊天室连接中，请稍后再试', 'warning')
    void connectSocket()
    return
  }

  emitRealtime('chat_event', {
    type: 'message',
    content,
    attachments,
    ...(isAdmin.value && activeConversationUserId.value
      ? { recipient_user_id: activeConversationUserId.value }
      : {}),
  })
  draft.value = ''
  pendingAttachments.value = []
}

watch(
  () => [userStore.isAuthenticated, normalizeUserId(userStore.user?.id)] as const,
  ([isAuthenticated, userId], previousValue) => {
    if (isAuthenticated === previousValue?.[0] && userId === previousValue?.[1] && historyLoaded) return
    cleanupSocket()
    historyLoaded = false
    historyRequest = null
    conversationsRequest = null
    summaryRequest = null
    historyCursor = 0
    hasMoreHistory.value = false
    unreadCount.value = 0
    peerReadMessageId.value = 0
    readMessageIds.clear()
    pendingReadKeys.clear()
    receivedSocketMessageIds.clear()
    guestUnreadCount.value = 0
    conversations.value = []
    guestConversations.value = []
    activeConversationUserId.value = 0
    activeGuestConversationId.value = 0
    selectedSearchTarget.value = null
    userSearchKeyword.value = ''
    userSearchResults.value = []
    userSearchPerformed.value = false
    mobileShowConversation.value = false
    if (visible.value) {
      if (isAdmin.value) {
        void loadConversations()
      } else {
        void loadHistory(true)
      }
    } else {
      if (isAdmin.value) void loadConversations()
      else void loadSummary()
    }
    void connectSocket()
  },
  { immediate: true }
)

onMounted(() => {
  loadLauncherPosition()
  window.addEventListener('resize', keepLauncherInViewport)
  document.addEventListener('visibilitychange', handleReadVisibility)
})

const handleReadVisibility = () => { void markMessagesRead() }

onBeforeUnmount(() => {
  stopLauncherDrag()
  window.removeEventListener('resize', keepLauncherInViewport)
  document.removeEventListener('visibilitychange', handleReadVisibility)
  cleanupSocket()
})
</script>

<style scoped>
.floating-panel-enter-active,
.floating-panel-leave-active {
  transition: all 0.24s ease;
}

.floating-panel-enter-from,
.floating-panel-leave-to {
  opacity: 0;
  transform: translateY(12px) scale(0.98);
}
</style>
