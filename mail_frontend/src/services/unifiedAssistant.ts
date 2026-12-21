import { ref, shallowRef, type Ref } from 'vue'

export type AssistantActivity = {
  id: string; tool: string; status: 'running' | 'completed' | 'failed' | 'stopped'; error?: string
}
export type ChatLine = { role: string; text: string }
export type AuthoringMessage = ChatLine & { tools?: AssistantActivity[]; created_at_ms?: number; source_request_id?: string }
export type WorkflowTurn = { requestId: string; history: ChatLine[] }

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
