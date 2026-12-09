<template>
  <WorkflowCanvasEditor v-if="ownedWorkflow" :key="ownedWorkflow.requestId" :workflow="ownedWorkflow.workflow" :initial-prompt="ownedWorkflow.prompt"
                        unified auto-save @saved="workflowSaved" @close="ownedWorkflow = null" />
  <Teleport :to="portalTarget">
    <div class="unified-assistant fixed z-[3600]" :style="launcher.style.value">
      <div v-if="launcher.greeting.value && !visible" class="assistant-greeting" :style="greetingStyle" role="status">
        {{ t('unifiedAssistant.greeting') }}
        <button type="button" :aria-label="t('common.close')" @click.stop="launcher.interact">×</button>
      </div>
      <button v-show="!visible" type="button" class="assistant-cat-button" :aria-label="t('unifiedAssistant.open')"
              :aria-expanded="visible" data-testid="assistant-launcher" @pointerdown="launcher.start" @click="launcher.toggle">
        <CatAvatar />
        <span v-if="unread" class="assistant-unread">{{ unread > 99 ? '99+' : unread }}</span>
      </button>
    </div>
    <section v-if="visible" class="unified-panel fixed z-[3601] flex flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl"
             :style="panelStyle" role="dialog" :aria-label="t('unifiedAssistant.title')" @keydown.esc.stop="minimize">
      <header class="flex shrink-0 items-center gap-3 border-b border-gray-100 px-4 py-3">
        <span class="h-10 w-10 shrink-0"><CatAvatar /></span>
        <div class="min-w-0 flex-1">
          <h2 class="text-sm font-semibold text-gray-900">{{ t('unifiedAssistant.title') }}</h2>
          <p class="mt-0.5 truncate text-xs text-gray-500">{{ mode === 'human' ? t('unifiedAssistant.human') : workflow?.name.value || 'AI' }}</p>
        </div>
        <button v-if="!isAdmin" type="button" class="assistant-text-button" :disabled="busy"
                data-testid="assistant-mode" @click="setMode(mode === 'human' ? 'ai' : 'human')">
          {{ t(mode === 'human' ? 'unifiedAssistant.backToAi' : 'unifiedAssistant.transfer') }}
        </button>
        <button type="button" class="assistant-icon-button" :aria-label="t('unifiedAssistant.minimize')" @click="minimize"><MinusIcon class="h-5 w-5" /></button>
      </header>
      <div ref="scrollArea" class="assistant-messages min-h-0 flex-1 overflow-y-auto px-4 py-4" @scroll="markRead">
        <p v-if="loading" role="status" class="py-4 text-center text-xs text-gray-400">{{ t('common.loading') }}</p>
        <p v-else-if="!timeline.length" class="my-3 text-sm text-gray-600">{{ t('unifiedAssistant.greeting') }}</p>
        <article v-for="item in timeline" :key="item.id" class="mb-4 flex flex-col" :class="item.role === 'user' ? 'items-end' : 'items-start'"
                 :data-message-role="item.role">
          <span class="mb-1 px-1 text-[10px] text-gray-400">{{ item.role === 'user' ? t('unifiedAssistant.me') : item.role === 'human' ? t('unifiedAssistant.human') : 'AI' }}</span>
          <div class="max-w-[94%] min-w-0">
            <details v-if="item.tools?.length" class="mb-2 overflow-hidden rounded-xl border border-gray-200 text-xs" :open="busy && item.id === lastMessage?.id">
              <summary class="cursor-pointer px-3 py-2 text-gray-500">{{ t('unifiedAssistant.activities') }} · {{ item.tools.length }}</summary>
              <div v-for="tool in item.tools" :key="tool.id" class="flex items-center gap-2 px-3 py-1.5 text-gray-500">
                <span class="h-1.5 w-1.5 shrink-0 rounded-full" :class="tool.status === 'failed' ? 'bg-red-500' : tool.status === 'running' ? 'animate-pulse bg-amber-400' : 'bg-green-500'" />
                <span class="flex-1">{{ toolLabel(tool.tool) }}</span>
                <span>{{ t(`workflowCanvas.status_${tool.status}`) }}</span>
              </div>
              <p v-for="tool in item.tools.filter(activity => activity.error)" :key="`${tool.id}:error`" class="px-3 pb-2 text-red-600">{{ tool.error }}</p>
            </details>
            <div v-if="item.content || item.attachments?.length" class="rounded-2xl px-3.5 py-2.5 text-[13px] leading-6"
                 :class="item.role === 'user' ? 'rounded-tr-md bg-primary-600 text-white' : 'rounded-tl-md bg-gray-50 text-gray-800'">
              <p v-if="item.content" class="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{{ item.content }}</p>
              <a v-for="image in item.attachments || []" :key="image.url" :href="image.url" target="_blank" rel="noopener noreferrer">
                <img :src="image.url" :alt="image.filename || image.name || ''" class="mt-2 max-h-44 max-w-full rounded-xl" />
              </a>
            </div>
            <div v-if="item.sources?.length" class="mt-2 flex flex-wrap gap-2">
              <RouterLink v-for="source in item.sources" :key="source.key" :to="{ path: '/about', query: { help: source.key } }"
                          class="rounded-lg border border-gray-200 px-2 py-1 text-[11px] text-gray-500">{{ source.title }}</RouterLink>
            </div>
            <button v-if="item.action?.type === 'login'" type="button" class="assistant-text-button mt-2" @click="router.push('/login')">{{ t('unifiedAssistant.login') }}</button>
            <button v-if="item.action?.workflow_id" type="button" class="assistant-text-button mt-2" @click="openWorkflow(item.action)">{{ t('unifiedAssistant.openWorkflow') }}</button>
          </div>
          <span v-if="item.role === 'user' && item.human_id" class="mt-1 text-[10px] text-gray-400">{{ t(item.is_read ? 'unifiedAssistant.read' : 'unifiedAssistant.unread') }}</span>
        </article>
        <p v-if="sending || (workflow?.busy.value && !lastMessage?.content)" role="status" class="flex items-center gap-2 px-1 text-xs text-gray-400">
          <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-primary-500" />{{ t('unifiedAssistant.working') }}
        </p>
      </div>
      <div v-if="error || workflow?.errors.value.length" role="alert" class="max-h-24 overflow-y-auto px-4 pb-2 text-xs text-red-600">
        {{ error || workflow?.errors.value.join('；') }}
      </div>
      <form class="shrink-0 border-t border-gray-100 p-3" @submit.prevent="send">
        <div v-if="attachments.length" class="mb-2 flex gap-2">
          <div v-for="(image, index) in attachments" :key="image.url" class="relative h-12 w-12">
            <img :src="image.url" alt="" class="h-full w-full rounded-lg object-cover" />
            <button type="button" class="absolute -right-1 -top-1 rounded-full bg-white px-1 text-xs" :aria-label="t('common.delete')" @click="attachments.splice(index, 1)">×</button>
          </div>
        </div>
        <textarea ref="input" v-model="draft" rows="2" maxlength="1000" :aria-label="t('unifiedAssistant.message')"
                  :placeholder="t('unifiedAssistant.message')" class="w-full resize-none border-0 bg-transparent px-1 text-[13px] leading-6 text-gray-800 outline-none"
                  @keydown.enter.exact="onEnter" />
        <div class="mt-1 flex items-center justify-between">
          <div>
            <button v-if="userStore.isAuthenticated && !isAdmin" type="button" class="assistant-icon-button"
                    :aria-label="t('unifiedAssistant.image')" :disabled="busy || uploading || attachments.length >= 4" @click="imageInput?.click()"><PhotoIcon class="h-5 w-5" /></button>
            <input ref="imageInput" type="file" accept="image/*" multiple class="hidden" @change="upload" />
          </div>
          <button v-if="workflow?.busy.value" type="button" class="assistant-text-button" @click="workflow.stop">{{ t('workflowCanvas.stop') }}</button>
          <button v-else type="submit" class="rounded-xl bg-primary-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
                  :disabled="busy || uploading || (!draft.trim() && !attachments.length)" data-testid="assistant-send">
            {{ t('unifiedAssistant.send') }}
          </button>
        </div>
      </form>
    </section>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { MinusIcon, PhotoIcon } from '@heroicons/vue/24/outline'
import { useUserStore } from '@/stores/user'
import api, { extractApiErrorMessage } from '@/services/api'
import { workflowApi } from '@/api/workflow'
import { assistantVisible as visible, workflowAssistant as workflow, type AssistantActivity } from '@/services/unifiedAssistant'
import { getGuestVisitorId } from '@/utils/guestIdentity'
import { registerRealtimeScope, subscribeRealtime } from '@/services/realtimeClient'
import { uploadImageFile } from '@/utils/imageUpload'
import CatAvatar from './CatAvatar.vue'
import { useAssistantLauncher } from './launcher'

type Message = {
  id: string; role: string; content: string; created_at_ms: number; request_id?: string; human_id?: number; is_read?: boolean
  tools?: AssistantActivity[]; sources?: { key: string; title: string }[]; action?: any; attachments?: any[]
}
const WorkflowCanvasEditor = defineAsyncComponent(async () => (await import('@/ai/workflow/WorkflowCanvasEditor.vue')).default)
const { t, te, locale } = useI18n()
const router = useRouter()
const userStore = useUserStore()
const isAdmin = computed(() => !!userStore.user?.is_admin)
const launcher = useAssistantLauncher(visible)
const messages = ref<Message[]>([])
const mode = ref('ai')
const draft = ref('')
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
const ownedWorkflow = ref<{ workflow: any; prompt: string; requestId: string } | null>(null)
const busy = computed(() => sending.value || !!workflow.value?.busy.value)
let disposed = false
let generation = 0
let loadAgain = false
let request: Promise<void> | undefined
let pending: { id: string; content: string; attachments: string } | null = null
let unsubscribe: (() => void) | undefined
let unsubscribeScope: (() => void) | undefined
let readThrough = 0
let markingRead = false
const activeWorkflowRequests = new Set<string>()
const greetingStyle = computed(() => ({
  ...(launcher.position.value && launcher.position.value.x < 240 ? { left: '0', right: 'auto' } : {}),
  ...(launcher.position.value && launcher.position.value.y < 100 ? { top: '76px', bottom: 'auto' } : {}),
}))

const timeline = computed<Message[]>(() => {
  const authoring = workflow.value?.messages.value || []
  const workflowRequests = new Set(messages.value.filter(item =>
    item.action?.type === 'workflow' && (activeWorkflowRequests.has(item.request_id || '') ||
      authoring.length && item.request_id === ownedWorkflow.value?.requestId)).map(item => item.request_id))
  const own = messages.value.filter(item => !(workflowRequests.has(item.request_id) &&
    (item.role === 'user' || item.action?.type === 'workflow')))
  const combined = [...own, ...authoring.map((item, index) => ({
    id: `workflow:${index}`, role: item.role, content: item.text, tools: item.tools,
    created_at_ms: item.created_at_ms || index,
  }))]
  return combined.sort((a, b) => a.created_at_ms - b.created_at_ms)
})
const lastMessage = computed(() => timeline.value[timeline.value.length - 1])
const panelStyle = computed(() => {
  const viewport = launcher.viewport.value
  const width = Math.min(400, viewport.width - 24)
  const height = Math.min(600, viewport.height - 32)
  const x = launcher.position.value?.x ?? viewport.width - 88
  const y = launcher.position.value?.y ?? viewport.height - 88
  return { left: `${Math.max(12, Math.min(x - width + 64, viewport.width - width - 12))}px`,
    top: `${Math.max(12, Math.min(y + 64 - height, viewport.height - height - 12))}px`,
    width: `${width}px`, height: `${height}px` }
})
const options = () => ({
  ...(userStore.isAuthenticated ? {} : { headers: { 'X-Guest-Chat-Token': getGuestVisitorId() }, skipAuth: true }),
  silentErrorMessage: true, suppressErrorMessage: true, timeout: 75000,
})
const toolLabel = (name: string) => te(`workflowCanvas.activity_${name}`) ? t(`workflowCanvas.activity_${name}`) : name
const messageError = (cause: any) => extractApiErrorMessage(cause?.response?.data, cause?.message || t('unifiedAssistant.failed'))
const atBottom = () => !scrollArea.value || scrollArea.value.scrollHeight - scrollArea.value.scrollTop - scrollArea.value.clientHeight < 48
const follow = async () => { await nextTick(); if (scrollArea.value) scrollArea.value.scrollTop = scrollArea.value.scrollHeight }
function minimize() { visible.value = false; launcher.interact() }
function fullscreenChange() { portalTarget.value = document.fullscreenElement || 'body' }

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
      messages.value = response.data.items || []
      mode.value = response.data.mode || 'ai'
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
  const latest = messages.value.filter(item => item.role === 'human').reduce((max, item) => Math.max(max, item.human_id || 0), 0)
  if (!latest || latest <= readThrough) return
  markingRead = true
  try {
    const response: any = await api.post(userStore.isAuthenticated ? '/live-chat/read' : '/live-chat/guest/read',
      { last_read_message_id: latest }, options())
    if (response.code === 0) { readThrough = latest; unread.value = 0 }
  } catch {} finally { markingRead = false }
}

async function setMode(next: string) {
  if (busy.value) return
  sending.value = true; error.value = ''
  try {
    const response: any = await api.post('/assistant/mode', { mode: next, request_id: crypto.randomUUID() }, options())
    if (response.code !== 0) throw new Error(response.message)
    mode.value = response.data.mode
    await load()
  } catch (cause) { error.value = messageError(cause) } finally { sending.value = false }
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
  try {
    const response: any = await api.post('/assistant/messages', {
      content, request_id: id, locale: locale.value, canvas_open: !!workflow.value, attachments: attachments.value,
    }, options())
    if (response.code !== 0) throw new Error(response.message)
    if (current !== generation || disposed) return
    draft.value = ''; attachments.value = []; pending = null
    mode.value = response.data.mode
    await load()
    const action = response.data.action
    if (action?.type === 'workflow') {
      activeWorkflowRequests.add(id)
      if (workflow.value) await workflow.value.submit(action.message)
      else ownedWorkflow.value = { workflow: null, prompt: action.message, requestId: id }
    }
    await follow()
  } catch (cause) { if (current === generation) error.value = messageError(cause) } finally { sending.value = false }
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
watch(visible, async value => {
  if (!value) return
  launcher.interact(); loading.value = true
  await load(); await nextTick(); input.value?.focus()
})
watch(timeline, () => { if (visible.value && atBottom()) void follow() }, { deep: true })
watch(workflow, value => { if (!value) activeWorkflowRequests.clear() })
watch(() => userStore.user?.id, () => {
  generation++; messages.value = []; attachments.value = []; error.value = ''; draft.value = ''; pending = null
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
  disposed = true; generation++; unsubscribe?.(); unsubscribeScope?.()
  document.removeEventListener('visibilitychange', resume)
  document.removeEventListener('fullscreenchange', fullscreenChange)
})
</script>

<style scoped>
.assistant-cat-button { position: relative; display: block; width: 64px; height: 64px; border: 2px solid white; border-radius: 50%; box-shadow: 0 5px 22px #5a38262b, 0 1px 3px #5a38261a; cursor: grab; touch-action: none; user-select: none; }
.assistant-cat-button:active { cursor: grabbing; }
.assistant-cat-button:focus-visible { outline: 3px solid #86efac; outline-offset: 3px; }
.assistant-unread { position: absolute; top: -3px; right: -3px; display: grid; min-width: 19px; height: 19px; place-items: center; padding: 0 4px; border: 2px solid white; border-radius: 12px; background: #ef4444; color: white; font-size: 10px; }
.assistant-greeting { position: absolute; bottom: 76px; right: 0; width: max-content; max-width: min(240px, calc(100vw - 30px)); border: 1px solid #ede6dc; border-radius: 16px 16px 4px 16px; padding: 11px 12px; background: white; box-shadow: 0 4px 18px #0f172a0c; color: #57534e; font-size: 12px; }
.assistant-greeting button { margin-left: 10px; color: #a8a29e; }
.assistant-icon-button { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 9px; color: #9ca3af; }
.assistant-icon-button:hover { background: #f3f4f6; color: #4b5563; }
.assistant-text-button { padding: 5px 8px; border-radius: 8px; color: #6b7280; font-size: 11px; }
.assistant-text-button:hover { background: #f0fdf4; color: #15803d; }
.assistant-text-button:disabled, .assistant-icon-button:disabled { opacity: .4; }
.assistant-messages { scrollbar-width: thin; }
@media (prefers-reduced-motion: reduce) { .animate-pulse { animation: none; } }
</style>
