import { ref, shallowRef, type Ref } from 'vue'

export type AssistantActivity = {
  id: string; tool: string; status: 'running' | 'completed' | 'failed' | 'stopped'; error?: string
}
type ChatLine = { role: string; text: string }
export type AuthoringMessage = ChatLine & { tools?: AssistantActivity[]; created_at_ms?: number; source_request_id?: string }
export type WorkflowTurn = { requestId: string; history: ChatLine[] }
type ConversationItem = {
  role: string; content: string; created_at_ms: number; request_id?: string
  human_id?: number; action?: unknown; attachments?: unknown[]; cards?: unknown[]; clarification?: boolean; canvas_session_id?: string
}

// Only the request reference belongs in the saved draft. Resolve private clarifications
// against the current account's chat when the editor needs them.
export function workflowHistory(items: ConversationItem[], authoring: AuthoringMessage[], requestId?: string): ChatLine[] {
  const history: ChatLine[] = []
  const seen = new Set<string>()
  function appendClarifications(id: string) {
    const anchor = items.findIndex(item => item.role === 'user' && item.request_id === id)
    if (anchor < 0) return
    let next = items[anchor]
    const turns: ChatLine[] = []
    for (let i = anchor - 1; i >= 1 && turns.length < 8; i -= 2) {
      const question = items[i], user = items[i - 1]
      if (question.role !== 'assistant' || user.role !== 'user' || !user.request_id ||
          user.request_id !== question.request_id || seen.has(user.request_id) || user.canvas_session_id !== next.canvas_session_id ||
          user.human_id || user.attachments?.length || question.action || question.cards?.length ||
          !user.content || !question.content || next.created_at_ms - question.created_at_ms > 30 * 60_000 ||
          !(question.clarification || /[?？]/.test(question.content))) break
      seen.add(user.request_id)
      turns.unshift({ role: 'user', text: user.content }, { role: 'assistant', text: question.content })
      next = user
    }
    history.push(...turns)
  }
  for (const item of authoring.slice(-20)) {
    if (item.role === 'user' && item.source_request_id) appendClarifications(item.source_request_id)
    if (item.text && (item.role === 'assistant' || item.role === 'user')) history.push({ role: item.role, text: item.text })
  }
  if (requestId) appendClarifications(requestId)
  return history.slice(-20)
}

export type WorkflowAssistantContext = {
  paletteRight?: Ref<boolean>
  propertiesSide?: Ref<'left' | 'right' | ''>
  blankCanvas?: Ref<boolean>
  loadingTools?: Ref<boolean>
  name: Ref<string>; messages: Ref<AuthoringMessage[]>; busy: Ref<boolean>; ready: Ref<boolean>
  errors: Ref<string[]>; submit: (message: string, turn?: WorkflowTurn) => Promise<void>; stop: () => void
}

export const assistantVisible = ref(false)
export const assistantSupportHost = shallowRef<HTMLElement | null>(null)
export const workflowAssistant = shallowRef<WorkflowAssistantContext | null>(null)
export const executionAssistantContext = shallowRef<{ executionId: number; name: string } | null>(null)

export function registerWorkflowAssistant(context: WorkflowAssistantContext) {
  workflowAssistant.value = context
  return () => { if (workflowAssistant.value === context) workflowAssistant.value = null }
}

export const assistantDock = shallowRef<{
  element: HTMLElement; detailOpen: boolean
  context?: { mailbox_id?: number; mailbox_type?: string; email_id?: number }
} | null>(null)
