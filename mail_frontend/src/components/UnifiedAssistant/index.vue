<template>
  <WorkflowCanvasEditor v-if="ownedWorkflow" :key="ownedWorkflow.requestId" :workflow="ownedWorkflow.workflow" :initial-prompt="ownedWorkflow.prompt"
                        :initial-turn="ownedWorkflow.turn" unified auto-save @saved="workflowSaved" @close="ownedWorkflow = null" />
  <Teleport :to="docked ? assistantDock!.element : portalTarget">
    <div v-show="!docked" class="unified-assistant fixed z-[3600]"
         :class="{ 'assistant-on-landing': landingHeader }" :style="landingHeader ? undefined : launcher.style.value">
      <div v-if="launcher.greeting.value && !visible && !onLanding" class="assistant-greeting" :style="greetingStyle" role="status">
        {{ t('unifiedAssistant.greeting') }}
        <button type="button" :aria-label="t('common.close')" @click.stop="launcher.interact">×</button>
      </div>
      <button v-show="!visible" type="button" class="assistant-cat-button" :aria-label="t('unifiedAssistant.open')"
              :aria-expanded="visible" data-testid="assistant-launcher" @pointerdown="launcher.start" @click="launcher.toggle">
        <CatAvatar />
        <span v-if="unread" class="assistant-unread">{{ unread > 99 ? '99+' : unread }}</span>
      </button>
    </div>
    <button v-if="docked && !visible" type="button" class="assistant-dock-reopen" aria-expanded="false" @click="rememberMinimized(false); visible = true">
      <span class="assistant-header-avatar"><CatAvatar /></span>{{ t('unifiedAssistant.title') }} AI
      <span class="ml-auto rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">{{ t('workflowCanvas.frames.expand') }}</span>
    </button>
    <section v-if="visible" class="unified-panel flex flex-col overflow-hidden"
             :class="docked ? 'assistant-docked' : 'fixed z-[3601]'"
             :style="docked ? undefined : panelStyle" role="dialog" :aria-label="t('unifiedAssistant.title')" @keydown.esc.stop="minimize">
      <header class="assistant-header" @pointerdown="!docked && launcher.startPanel($event)">
        <span class="assistant-header-avatar"><CatAvatar /><span class="assistant-online-dot" /></span>
        <div class="min-w-0 flex-1">
          <h2 class="assistant-title">{{ t('unifiedAssistant.title') }}</h2>
          <p v-if="mode === 'human' || workflow?.name.value" class="assistant-subtitle">
            {{ mode === 'human' ? t('unifiedAssistant.human') : workflow?.name.value }}
          </p>
        </div>
        <span v-if="isAdmin && docked && !mailComposer && !executionAssistantContext" ref="assistantSupportHost" class="assistant-support-host" />
        <button type="button" class="assistant-icon-button" :aria-label="t('unifiedAssistant.minimize')" @click="minimize"><MinusIcon class="h-5 w-5" /></button>
      </header>
      <div ref="scrollArea" class="assistant-messages min-h-0 flex-1 overflow-y-auto" @scroll="markRead">
        <p v-if="loading" role="status" class="py-4 text-center text-xs text-gray-400">{{ t('common.loading') }}</p>
        <div v-else-if="!timeline.length" class="assistant-message">
          <span class="assistant-message-avatar"><CatAvatar /></span>
          <div class="assistant-bubble">{{ t(mailComposer ? 'mailWriting.introduction' : 'unifiedAssistant.introduction') }}</div>
        </div>
        <article v-for="item in timeline" :key="item.id" class="assistant-message" :class="{ 'is-user': item.role === 'user' }"
                 :data-message-role="item.role">
          <span v-if="item.role !== 'user'" class="assistant-message-avatar"><CatAvatar /></span>
          <div class="assistant-message-body">
            <details v-if="item.tools?.length" class="mb-2 overflow-hidden rounded-xl border border-gray-200 text-xs" :open="busy && item.id === lastMessage?.id">
              <summary class="cursor-pointer px-3 py-2 text-gray-500">{{ t('unifiedAssistant.activities') }} · {{ item.tools.length }}</summary>
              <div v-for="tool in item.tools" :key="tool.id" class="flex items-center gap-2 px-3 py-1.5 text-gray-500">
                <span class="h-1.5 w-1.5 shrink-0 rounded-full" :class="tool.status === 'failed' ? 'bg-red-500' : tool.status === 'running' ? 'animate-pulse bg-amber-400' : 'bg-green-500'" />
                <span class="flex-1">{{ toolLabel(tool.tool) }}</span>
                <span>{{ t(`workflowCanvas.status_${tool.status}`) }}</span>
              </div>
              <p v-for="tool in item.tools.filter(activity => activity.error)" :key="`${tool.id}:error`" class="px-3 pb-2 text-red-600">{{ tool.error }}</p>
            </details>
            <div v-if="item.content || item.attachments?.length" class="assistant-bubble">
              <p v-if="item.content" class="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{{ item.content }}</p>
              <a v-for="image in item.attachments || []" :key="image.url" :href="image.url" target="_blank" rel="noopener noreferrer">
                <img :src="image.url" :alt="image.filename || image.name || ''" class="mt-2 max-h-44 max-w-full rounded-xl" />
              </a>
            </div>
            <div v-if="item.sources?.length" class="mt-2 flex flex-wrap gap-2">
              <RouterLink v-for="source in item.sources" :key="source.key" :to="{ path: '/about', query: { help: source.key } }"
                          class="assistant-source">{{ source.title }}<ArrowUpRightIcon class="h-3 w-3" /></RouterLink>
            </div>
            <button v-if="item.action?.type === 'login'" type="button" class="assistant-text-button mt-2" @click="router.push('/login')">{{ t('unifiedAssistant.login') }}</button>
            <button v-if="item.action?.type === 'suggest_handoff' && item.id === lastMessage?.id && mode === 'ai'"
                    type="button" class="assistant-text-button mt-2" data-testid="assistant-handoff" :disabled="busy || uploading" @click="requestHumanSupport">
              {{ t('unifiedAssistant.transfer') }}
            </button>
            <button v-if="item.action?.workflow_id" type="button" class="assistant-text-button mt-2" @click="openWorkflow(item.action)">{{ t('unifiedAssistant.openWorkflow') }}</button>
            <AccountActionCard v-for="card in item.cards || []" :key="card.id || card.path" :card="card" @changed="updateAccountCard(item, $event)" />
            <MailDraftCard v-if="item.action?.type === 'email_draft' && mailDraft(item.action)" :draft="mailDraft(item.action)!" :disabled="busy"
              @apply="useMailDraft" @refine="prompt => { refineTarget = mailDraft(item.action); draft = prompt; input?.focus() }" />
            <div v-if="item.created_at_ms || item.human_id" class="assistant-message-meta">
              <span v-if="item.role === 'human'">{{ t('unifiedAssistant.human') }}</span>
              <time v-if="item.created_at_ms">{{ messageTime(item.created_at_ms) }}</time>
              <span v-if="item.role === 'user' && item.human_id">{{ t(item.is_read ? 'unifiedAssistant.read' : 'unifiedAssistant.unread') }}</span>
            </div>
          </div>
        </article>
        <div v-if="sending || (workflow?.busy.value && !lastMessage?.content)" role="status" class="assistant-message assistant-pending">
          <span class="assistant-message-avatar"><CatAvatar /></span>
          <span class="assistant-bubble assistant-typing"><i /><i /><i /><span class="sr-only">{{ t('unifiedAssistant.working') }}</span></span>
        </div>
      </div>
      <div v-if="error || workflow?.errors.value.length" role="alert" class="max-h-24 overflow-y-auto px-4 pb-2 text-xs text-red-600">
        {{ error || workflow?.errors.value.join('；') }}
      </div>
      <form class="assistant-footer" @submit.prevent="send">
        <div class="assistant-composer">
        <div v-if="refineTarget" class="flex items-center gap-2 px-1 pb-2 text-xs text-emerald-800">
          <span class="min-w-0 flex-1 truncate">{{ t('mailWriting.editingDraft') }} · {{ refineTarget.subject }}</span>
          <button type="button" :aria-label="t('common.close')" @click="refineTarget = null">×</button>
        </div>
        <div v-if="attachments.length" class="mb-2 flex gap-2 px-1 pt-1">
          <div v-for="(image, index) in attachments" :key="image.url" class="relative h-12 w-12">
            <img :src="image.url" alt="" class="h-full w-full rounded-lg object-cover" />
            <button type="button" class="absolute -right-1 -top-1 rounded-full bg-white px-1 text-xs" :aria-label="t('common.delete')" @click="attachments.splice(index, 1)">×</button>
          </div>
        </div>
        <textarea ref="input" v-model="draft" rows="2" maxlength="1000" :aria-label="t('unifiedAssistant.message')"
                  :placeholder="t('unifiedAssistant.message')" class="assistant-input"
                  @keydown.enter.exact="onEnter" />
        <div class="assistant-composer-actions">
          <div>
            <button v-if="userStore.isAuthenticated && !isAdmin" type="button" class="assistant-icon-button"
                    :aria-label="t('unifiedAssistant.image')" :disabled="busy || uploading || attachments.length >= 4" @click="imageInput?.click()"><PhotoIcon class="h-5 w-5" /></button>
            <input ref="imageInput" type="file" accept="image/*" multiple class="hidden" @change="upload" />
          </div>
          <button v-if="workflow?.busy.value" type="button" class="assistant-text-button" @click="workflow.stop">{{ t('workflowCanvas.stop') }}</button>
          <button v-else type="submit" class="assistant-send"
                  :disabled="busy || uploading || (!draft.trim() && !attachments.length)" data-testid="assistant-send">
            {{ t('unifiedAssistant.send') }}<ArrowUpIcon class="h-3.5 w-3.5" />
          </button>
        </div>
        </div>
      </form>
    </section>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { ArrowUpIcon, ArrowUpRightIcon, MinusIcon, PhotoIcon } from '@heroicons/vue/24/outline'
import { useUserStore } from '@/stores/user'
import api, { extractApiErrorMessage } from '@/services/api'
import { workflowApi } from '@/api/workflow'
import { assistantVisible as visible, workflowAssistant as workflow, assistantDock, assistantSupportHost, executionAssistantContext, type WorkflowTurn, type AssistantActivity } from '@/services/unifiedAssistant'
import { getGuestVisitorId } from '@/utils/guestIdentity'
import { registerRealtimeScope, subscribeRealtime } from '@/services/realtimeClient'
import { mailComposer, mailDraft, queueMailDraft, clearMailDraft, type MailDraft } from '@/services/mailComposeAssistant'
import { uploadImageFile } from '@/utils/imageUpload'
import CatAvatar from './CatAvatar.vue'
import { useAssistantLauncher } from './launcher'
import { workflowHistory } from './workflowHistory'
const AccountActionCard = defineAsyncComponent(() => import('./AccountActionCard.vue'))
const MailDraftCard = defineAsyncComponent(() => import('./MailDraftCard.vue'))

type Message = {
  id: string; role: string; content: string; created_at_ms: number; request_id?: string; human_id?: number; is_read?: boolean
  human_after_id?: number; clarification?: boolean; canvas_session_id?: string
  tools?: AssistantActivity[]; sources?: { key: string; title: string }[]; action?: any; attachments?: any[]
  cards?: any[]
}
const WorkflowCanvasEditor = defineAsyncComponent(async () => (await import('@/ai/workflow/WorkflowCanvasEditor.vue')).default)
const { t, te, locale } = useI18n()
const router = useRouter()
const userStore = useUserStore()
const isAdmin = computed(() => !!userStore.user?.is_admin)
const launcher = useAssistantLauncher(visible, opened => rememberMinimized(!opened))
const onLanding = computed(() => router.currentRoute?.value.name === 'mail-landing')
const landingHeader = computed(() => onLanding.value && !launcher.position.value && launcher.viewport.value.width <= 720)
const docked = computed(() => !!assistantDock.value && !assistantDock.value.detailOpen && !workflow.value)
const MINIMIZED_KEY = 'unified_assistant_minimized'
const minimized = ref(false)
try { minimized.value = localStorage.getItem(MINIMIZED_KEY) === '1' } catch {}
if (minimized.value) { visible.value = false; launcher.interact() }
function rememberMinimized(value: boolean) {
  minimized.value = value
  try { localStorage.setItem(MINIMIZED_KEY, value ? '1' : '0') } catch {}
}
watch(docked, (value, previous) => {
  if (value) visible.value = !minimized.value
  else if (previous && !workflow.value) visible.value = false
}, { immediate: true })
const messages = ref<Message[]>([])
const outgoing = ref<Message[]>([])
const mode = ref('ai')
const draft = ref('')
const refineTarget = ref<MailDraft | null>(null)
const loading = ref(false)
const sending = ref(false)
const uploading = ref(false)
const error = ref('')
const unread = ref(0)
const input = ref<HTMLTextAreaElement>()
const imageInput = ref<HTMLInputElement>()
const scrollArea = ref<HTMLElement>()
const attachments = ref<any[]>([])
const portalTarget = ref<Element | string>('body')
const ownedWorkflow = ref<{ workflow: any; prompt: string; requestId: string; turn?: WorkflowTurn } | null>(null)
const busy = computed(() => sending.value || !!workflow.value?.busy.value || !!workflow.value?.loadingTools?.value)
let disposed = false
let generation = 0
let loadAgain = false
let request: Promise<void> | undefined
let pending: { id: string; content: string; attachments: string } | null = null
let handoffRequest: { id: string; messageId: string } | null = null
let unsubscribe: (() => void) | undefined
let unsubscribeScope: (() => void) | undefined
let readThrough = 0
let markingRead = false
let humanIdleTimer: ReturnType<typeof setTimeout> | undefined
const activeWorkflowRequests = new Set<string>()
const canvasSessions = new WeakMap<object, string>()
const greetingStyle = computed(() => ({
  ...(launcher.position.value && launcher.position.value.x < 240 ? { left: '0', right: 'auto' } : {}),
  ...(launcher.position.value && launcher.position.value.y < 100 ? { top: '76px', bottom: 'auto' } : {}),
}))

const timeline = computed<Message[]>(() => {
  const authoring = workflow.value?.messages.value || []
  const represented = new Set(authoring.flatMap(item => item.source_request_id ? [item.source_request_id] : []))
  const workflowRequests = new Set(messages.value.filter(item =>
    item.action?.type === 'workflow' && (represented.has(item.request_id || '') || activeWorkflowRequests.has(item.request_id || '') ||
      authoring.length && item.request_id === ownedWorkflow.value?.requestId)).map(item => item.request_id))
  const confirmed = new Set(messages.value.filter(item => item.role === 'user').map(item => item.request_id))
  const own = [...messages.value, ...outgoing.value.filter(item => !confirmed.has(item.request_id))].filter(item => !(workflowRequests.has(item.request_id) &&
    (item.role === 'user' || item.action?.type === 'workflow')))
  const combined = [...own, ...authoring.map((item, index) => ({
    id: `workflow:${index}`, role: item.role, content: item.text, tools: item.tools,
    created_at_ms: item.created_at_ms || index,
  }))]
  return combined.sort((a, b) => a.created_at_ms - b.created_at_ms)
})
const lastMessage = computed(() => timeline.value[timeline.value.length - 1])
const panelStyle = computed(() => launcher.panelStyle.value)
const options = () => ({
  ...(userStore.isAuthenticated ? {} : { headers: { 'X-Guest-Chat-Token': getGuestVisitorId() }, skipAuth: true }),
  silentErrorMessage: true, suppressErrorMessage: true, timeout: 75000,
})
const toolLabel = (name: string) => te(`workflowCanvas.activity_${name}`) ? t(`workflowCanvas.activity_${name}`) : name
const messageError = (cause: any) => extractApiErrorMessage(cause?.response?.data, cause?.message || t('unifiedAssistant.failed'))
const messageTime = (value: number) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
const atBottom = () => !scrollArea.value || scrollArea.value.scrollHeight - scrollArea.value.scrollTop - scrollArea.value.clientHeight < 48
const follow = async () => { await nextTick(); if (scrollArea.value) scrollArea.value.scrollTop = scrollArea.value.scrollHeight }
// The mobile mail tabs mount the conversation before its pane has a visible height.
watch([scrollArea, docked], ([area, embedded], _previous, onCleanup) => {
  if (!area || !embedded || typeof ResizeObserver === 'undefined') return
  let pinned = true
  const rememberPosition = () => { if (area.clientHeight) pinned = atBottom() }
  const observer = new ResizeObserver(() => {
    if (area !== scrollArea.value || !area.clientHeight || !pinned) return
    area.scrollTop = area.scrollHeight
    void markRead()
  })
  area.addEventListener('scroll', rememberPosition)
  observer.observe(area)
  onCleanup(() => {
    observer.disconnect()
    area.removeEventListener('scroll', rememberPosition)
  })
})
function minimize() { rememberMinimized(true); visible.value = false; launcher.interact() }
function fullscreenChange() { portalTarget.value = document.fullscreenElement || 'body' }

function reconcileMessages(items: Message[]) {
  const humanRequests = new Map(messages.value.filter(item => item.human_id && item.request_id)
    .map(item => [item.human_id, item.request_id]))
  const assigned = new Set([...humanRequests.values(), ...items.filter(item => item.role === 'user').map(item => item.request_id)])
  return items.map(item => {
    if (item.role !== 'user' || !item.human_id || item.request_id) return item
    let requestId = humanRequests.get(item.human_id)
    if (!requestId) {
      requestId = outgoing.value.find(local => !assigned.has(local.request_id) &&
        item.human_id! > (local.human_after_id || 0) && item.content === local.content &&
        JSON.stringify((item.attachments || []).map(image => image.url)) ===
          JSON.stringify((local.attachments || []).map(image => image.url)))?.request_id
    }
    if (requestId) assigned.add(requestId)
    return requestId ? { ...item, request_id: requestId } : item
  })
}

async function load() {
  if (disposed || document.visibilityState === 'hidden') return
  if (request) { loadAgain = true; return request }
  const current = generation
  const shouldFollow = atBottom()
  request = (async () => {
    try {
      const response: any = await api.get('/assistant/state', options())
      if (response.code !== 0) throw new Error(response.message || t('unifiedAssistant.failed'))
      if (disposed || current !== generation) return
      messages.value = reconcileMessages(response.data.items || [])
      const confirmed = new Set(messages.value.filter(item => item.role === 'user').map(item => item.request_id))
      outgoing.value = outgoing.value.filter(item => !confirmed.has(item.request_id))
      mode.value = response.data.mode || 'ai'
      clearTimeout(humanIdleTimer)
      const expiresAt = Number(response.data.human_idle_expires_at_ms)
      if (mode.value === 'human' && expiresAt > 0) {
        humanIdleTimer = setTimeout(() => {
          if (!disposed && visible.value) void load()
        }, Math.max(1000, expiresAt - Date.now()))
      }
      unread.value = response.data.unread_count || 0
      if (shouldFollow) await follow()
      await markRead()
    } catch (cause) { if (visible.value && current === generation) error.value = messageError(cause) }
    finally {
      loading.value = false; request = undefined
      if (loadAgain) { loadAgain = false; void load() }
    }
  })()
  return request
}

async function markRead() {
  if (disposed || markingRead || !visible.value || document.visibilityState === 'hidden' || !atBottom()) return
  if (docked.value && !scrollArea.value?.clientHeight) return
  const latest = messages.value.filter(item => item.role === 'human').reduce((max, item) => Math.max(max, item.human_id || 0), 0)
  if (!latest || latest <= readThrough) return
  markingRead = true
  try {
    const response: any = await api.post(userStore.isAuthenticated ? '/live-chat/read' : '/live-chat/guest/read',
      { last_read_message_id: latest }, options())
    if (response.code === 0) { readThrough = latest; unread.value = 0 }
  } catch {} finally { markingRead = false }
}

async function send() {
  const content = draft.value.trim()
  if ((!content && !attachments.value.length) || busy.value || uploading.value) return
  launcher.interact()
  const images = JSON.stringify(attachments.value)
  if (!pending || pending.content !== content || pending.attachments !== images) {
    pending = { id: crypto.randomUUID(), content, attachments: images }
  }
  sending.value = true; error.value = ''
  const current = generation
  const id = pending.id
  const canvas = workflow.value
  const authoring = canvas?.messages.value
  const beforeSend = messages.value
  // Each blank, nested or restored editor has its own message collection.
  const canvasSession = authoring && (canvasSessions.get(authoring) || crypto.randomUUID())
  if (authoring && canvasSession) canvasSessions.set(authoring, canvasSession)
  const canvasHistory = authoring && workflowHistory(beforeSend, authoring).slice(-8)
    .map(({ role, text }) => ({ role, text: Array.from(text).slice(0, 1200).join('') }))
  const sentImages = JSON.parse(images)
  const composer = mailComposer.value?.ownerId === Number(userStore.user?.id) ? mailComposer.value : null
  if (!outgoing.value.some(item => item.request_id === id)) {
    outgoing.value.push({ id: `outgoing:${id}`, request_id: id, role: 'user', content,
      attachments: sentImages, created_at_ms: Date.now(),
      human_after_id: messages.value.reduce((max, item) => Math.max(max, item.human_id || 0), 0) })
  }
  draft.value = ''; attachments.value = []
  void follow()
  try {
    const currentDraft = refineTarget.value || composer?.read()
    if (currentDraft && (currentDraft.subject.length > 200 || currentDraft.body.length > 12000)) {
      throw new Error(t('mailWriting.tooLong'))
    }
    const response: any = await api.post('/assistant/messages', {
      content, request_id: id, locale: locale.value, canvas_open: !!canvas, attachments: sentImages,
      ...(canvasSession ? { canvas_session_id: canvasSession } : {}),
      ...(canvasHistory?.length ? { canvas_history: canvasHistory } : {}),
      page: { path: router.currentRoute?.value.path || '', ...assistantDock.value?.context },
      ...(currentDraft ? { mail_draft: currentDraft } : {}),
    }, options())
    if (response.code !== 0) throw new Error(response.message)
    if (current !== generation || disposed) return
    pending = null
    refineTarget.value = null
    mode.value = response.data.mode
    await load()
    if (current !== generation || disposed) return
    const action = response.data.action
    const emailDraft = action?.type === 'email_draft' && mailDraft(action)
    if (emailDraft && composer && mailComposer.value === composer) composer.apply(emailDraft, true)
    if (action?.type === 'workflow') {
      if (canvas !== workflow.value || authoring !== canvas?.messages.value) return
      const items = messages.value.some(item => item.request_id === id && item.role === 'user')
        ? messages.value
        : [...beforeSend, { role: 'user', content, request_id: id, canvas_session_id: canvasSession, created_at_ms: Date.now() }]
      const turn = { requestId: id, history: workflowHistory(items, authoring || [], id) }
      activeWorkflowRequests.add(id)
      if (canvas) await canvas.submit(action.message, turn)
      else ownedWorkflow.value = { workflow: null, prompt: action.message, requestId: id, turn }
    }
    await follow()
  } catch (cause) {
    if (current === generation && !disposed) {
      error.value = messageError(cause)
      if (!draft.value && !attachments.value.length) { draft.value = content; attachments.value = sentImages }
    }
  } finally { sending.value = false }
}
async function requestHumanSupport() {
  const message = lastMessage.value
  if (mode.value !== 'ai' || busy.value || uploading.value || message?.action?.type !== 'suggest_handoff') return
  launcher.interact()
  if (!handoffRequest || handoffRequest.messageId !== message.id) {
    handoffRequest = { id: crypto.randomUUID(), messageId: message.id }
  }
  sending.value = true; error.value = ''
  const current = generation
  try {
    const response: any = await api.post('/assistant/mode', { mode: 'human', request_id: handoffRequest.id }, options())
    if (response.code !== 0) throw new Error(response.message)
    if (current !== generation || disposed) return
    handoffRequest = null
    mode.value = response.data.mode
    await load()
    await follow()
  } catch (cause) {
    if (current === generation && !disposed) error.value = messageError(cause)
  } finally {
    if (current === generation && !disposed) sending.value = false
  }
}
async function useMailDraft(draft: MailDraft) {
  const ownerId = Number(userStore.user?.id)
  if (!userStore.isAuthenticated || !ownerId) { await router.push('/login'); return }
  if (mailComposer.value?.ownerId === ownerId) {
    if (!mailComposer.value.apply(draft)) error.value = t('mailWriting.editorBusy')
    return
  }
  queueMailDraft(ownerId, draft)
  await router.push('/user/external-bulk-send')
}
function onEnter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault(); void send()
}
async function upload(event: Event) {
  const element = event.target as HTMLInputElement
  const files = Array.from(element.files || []).slice(0, 4 - attachments.value.length)
  element.value = ''; uploading.value = true; error.value = ''
  try {
    for (const file of files) {
      const image = await uploadImageFile(file, { purpose: 'live_chat' })
      attachments.value.push({ type: 'image', url: image.url, filename: file.name, size: image.size })
    }
  } catch (cause) { error.value = messageError(cause) } finally { uploading.value = false }
}
async function workflowSaved(value: any) {
  if (!ownedWorkflow.value || !value.workflow_id) return
  try {
    const response: any = await api.put(`/assistant/workflows/${ownedWorkflow.value.requestId}`, { workflow_id: value.workflow_id }, options())
    if (response.code !== 0) throw new Error(response.message)
    window.dispatchEvent(new CustomEvent('assistant-workflow-saved'))
    await load()
  } catch (cause) { error.value = messageError(cause) }
}
async function openWorkflow(action: any) {
  if (busy.value) return
  try {
    const response: any = await workflowApi.getWorkflow(action.workflow_id)
    if (response.code !== 0) throw new Error(response.message)
    ownedWorkflow.value = { workflow: response.data, prompt: '', requestId: action.request_id }
  } catch (cause) { error.value = messageError(cause) }
}
function updateAccountCard(item: Message, card: any) {
  item.cards = (item.cards || []).map(current => current.id === card.id ? card : current)
  if (card.status === 'succeeded') window.dispatchEvent(new CustomEvent('assistant-account-updated'))
}
watch(visible, async value => {
  if (!value) return
  rememberMinimized(false)
  launcher.interact(); loading.value = true
  await load(); await nextTick(); input.value?.focus()
})
watch(timeline, () => { if (visible.value && atBottom()) void follow() }, { deep: true })
watch(workflow, value => { if (!value) activeWorkflowRequests.clear() })
watch(() => userStore.user?.id, () => {
  clearMailDraft()
  refineTarget.value = null
  clearTimeout(humanIdleTimer)
  generation++; messages.value = []; outgoing.value = []; attachments.value = []; error.value = ''; draft.value = ''; pending = null
  sending.value = false; handoffRequest = null
  ownedWorkflow.value = null; activeWorkflowRequests.clear(); unread.value = 0; readThrough = 0
  unsubscribeScope?.()
  unsubscribeScope = !userStore.isAuthenticated ? registerRealtimeScope('unified-assistant', { guest_chat_token: getGuestVisitorId() }) : undefined
  void load()
})
function resume() { if (document.visibilityState !== 'hidden') void load() }
onMounted(() => {
  if (!userStore.isAuthenticated) unsubscribeScope = registerRealtimeScope('unified-assistant', { guest_chat_token: getGuestVisitorId() })
  unsubscribe = subscribeRealtime(['chat_state_changed', 'guest_chat_changed'], () => load())
  document.addEventListener('visibilitychange', resume)
  document.addEventListener('fullscreenchange', fullscreenChange)
  void load()
})
onBeforeUnmount(() => {
  clearTimeout(humanIdleTimer)
  disposed = true; generation++; unsubscribe?.(); unsubscribeScope?.()
  document.removeEventListener('visibilitychange', resume)
  document.removeEventListener('fullscreenchange', fullscreenChange)
})
</script>

<style scoped>
.unified-panel { border: 1px solid #e4ebe6; border-radius: 24px; background: white; box-shadow: 0 20px 64px #16382424, 0 3px 12px #1638240a; isolation: isolate; animation: assistant-open .18s ease-out; }
.assistant-docked { width: 100%; height: 100%; min-height: 0; border: 0; border-radius: 0; box-shadow: none; animation: none; }
.assistant-docked .assistant-header { padding: 7px 12px; cursor: default; touch-action: auto; }
.assistant-docked .assistant-title { font-size: 16px; }
.assistant-docked .assistant-message { margin-bottom: 14px; }
.assistant-support-host { display: inline-flex; flex-shrink: 0; }
.assistant-dock-reopen { display: flex; align-items: center; gap: 12px; padding: 16px; width: 100%; color: #24392b; font-weight: 600; }
.assistant-header { cursor: grab; touch-action: none; user-select: none; display: flex; flex-shrink: 0; align-items: center; gap: 12px; padding: 17px 18px; border-bottom: 1px solid #edf1ee; background: linear-gradient(110deg, #f4faf5, white 75%); }
.assistant-header:active { cursor: grabbing; }
.assistant-header-avatar { position: relative; width: 42px; height: 42px; flex-shrink: 0; border: 2px solid white; border-radius: 50%; box-shadow: 0 2px 6px #1838250a; }
.assistant-online-dot { position: absolute; right: -1px; bottom: 0; width: 10px; height: 10px; border: 2px solid white; border-radius: 50%; background: theme('colors.primary.500'); }
.assistant-title { margin: 0; color: #24392b; font-size: 15px; font-weight: 650; letter-spacing: .02em; }
.assistant-subtitle { overflow: hidden; margin-top: 3px; color: #819087; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.assistant-messages { padding: 20px 16px 8px; background: linear-gradient(180deg, #f3f8f4, #f8faf9 160px); scrollbar-width: thin; scrollbar-color: #d6dfd9 transparent; overscroll-behavior: contain; }
.assistant-message { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 18px; }
.assistant-message.is-user { justify-content: flex-end; padding-left: 28px; }
.assistant-message-avatar { width: 28px; height: 28px; margin-top: 3px; flex-shrink: 0; border: 1px solid white; border-radius: 50%; }
.assistant-message-body { min-width: 0; max-width: calc(100% - 36px); }
.is-user .assistant-message-body { max-width: 100%; }
.assistant-bubble { min-width: 0; padding: 10px 13px; border: 1px solid #e9eeea; border-radius: 6px 18px 18px; background: white; box-shadow: 0 2px 3px #1a392504; color: #34443a; font-size: 13px; line-height: 1.75; overflow-wrap: anywhere; }
.is-user .assistant-bubble { border-color: transparent; border-radius: 18px 6px 18px 18px; background: linear-gradient(135deg, theme('colors.primary.600'), theme('colors.primary.700')); box-shadow: 0 3px 8px #15803d14; color: white; }
.assistant-message-meta { display: flex; gap: 7px; margin: 5px 3px 0; color: #9aa89f; font-size: 10px; line-height: 1.4; }
.is-user .assistant-message-meta { justify-content: flex-end; }
.assistant-source { display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border: 1px solid #e1eae3; border-radius: 8px; background: #ffffffb3; color: #63826c; font-size: 11px; transition: background .15s; }
.assistant-source:hover { background: theme('colors.primary.50'); color: theme('colors.primary.700'); }
.assistant-footer { flex-shrink: 0; padding: 10px 16px 12px; background: white; }
.assistant-docked .assistant-footer { padding: 0; }
.assistant-docked .assistant-composer { padding: 12px 16px; border-width: 1px 0 0; border-radius: 0; }
.assistant-dock-reopen:hover { background: #f8faf9; }
.assistant-composer { padding: 8px; border: 1px solid #e6ece8; border-radius: 17px; background: #f9fbfa; transition: border-color .15s, box-shadow .15s; }
.assistant-composer:focus-within { border-color: #a8d7b9; background: white; box-shadow: 0 0 0 3px #16a34a08; }
.unified-panel .assistant-input, .unified-panel .assistant-input:focus { display: block; width: 100%; min-height: 54px; max-height: 130px; margin: 0; padding: 4px 6px; resize: none; border: 0; border-radius: 0; outline: 0; background: transparent; box-shadow: none; color: #34443a; font-size: 13px; line-height: 23px; -webkit-appearance: none; }
.assistant-input::placeholder { color: #a0ada5; }
.assistant-composer-actions { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; }
.assistant-send { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 34px; padding: 7px 12px; border-radius: 11px; background: theme('colors.primary.600'); color: white; font-size: 12px; font-weight: 500; transition: background .15s, transform .15s; }
.assistant-send:hover:enabled { background: theme('colors.primary.700'); }
.assistant-send:active:enabled { transform: scale(.97); }
.assistant-send:disabled { background: #e6ece8; color: #a1afa6; }
.assistant-typing { display: inline-flex; align-items: center; gap: 4px; min-height: 38px; padding: 13px 15px; }
.assistant-typing i { width: 5px; height: 5px; border-radius: 50%; background: #99b6a2; animation: assistant-dot 1.2s ease-in-out infinite; }
.assistant-typing i:nth-child(2) { animation-delay: .15s; }
.assistant-typing i:nth-child(3) { animation-delay: .3s; }
.assistant-cat-button { position: relative; display: block; width: 64px; height: 64px; border: 2px solid white; border-radius: 50%; box-shadow: 0 5px 22px #5a38262b, 0 1px 3px #5a38261a; cursor: grab; touch-action: none; user-select: none; }
.assistant-cat-button:active { cursor: grabbing; }
.unified-assistant.assistant-on-landing { position: absolute; right: 4%; top: 9px; }
.assistant-on-landing .assistant-cat-button { width: 42px; height: 42px; }
.assistant-cat-button:focus-visible { outline: 3px solid #86efac; outline-offset: 3px; }
.assistant-unread { position: absolute; top: -3px; right: -3px; display: grid; min-width: 19px; height: 19px; place-items: center; padding: 0 4px; border: 2px solid white; border-radius: 12px; background: #ef4444; color: white; font-size: 10px; }
.assistant-greeting { position: absolute; bottom: 76px; right: 0; width: max-content; max-width: min(240px, calc(100vw - 30px)); border: 1px solid #ede6dc; border-radius: 16px 16px 4px 16px; padding: 11px 12px; background: white; box-shadow: 0 4px 18px #0f172a0c; color: #57534e; font-size: 12px; }
.assistant-greeting button { margin-left: 10px; color: #a8a29e; }
.assistant-icon-button { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 11px; color: #8c9e92; transition: background .15s, color .15s; }
.assistant-icon-button:hover { background: #edf5ef; color: #456d51; }
.assistant-icon-button:focus-visible, .assistant-send:focus-visible, .assistant-text-button:focus-visible { outline: 2px solid theme('colors.primary.400'); outline-offset: 2px; }
.assistant-text-button { padding: 5px 8px; border-radius: 8px; color: #6b7280; font-size: 11px; }
.assistant-text-button:hover { background: #f0fdf4; color: #15803d; }
.assistant-text-button:disabled, .assistant-icon-button:disabled { opacity: .4; }
@keyframes assistant-open { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
@keyframes assistant-dot { 0%, 70%, 100% { opacity: .4; transform: translateY(0); } 35% { opacity: 1; transform: translateY(-3px); } }
@media (prefers-reduced-motion: reduce) { .unified-panel, .assistant-typing i, .animate-pulse { animation: none; } }
</style>
