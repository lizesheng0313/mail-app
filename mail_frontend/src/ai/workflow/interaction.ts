import type { AddressSource, MailboxRef } from '@/components/Mail/MailboxPicker/api'

export type RunPrompt = { request_id: string; title: string; step_id: string } & (
  | { kind: 'mailboxes'; source: AddressSource | 'all' | 'microsoft'; mode: 'multiple' | 'single'; allow_generate: boolean; binding_groups?: boolean }
  | { kind: 'create'; source: 'hosted' | 'system' | 'choose'; domain_id?: number; count: number; created: number; error?: string }
  | { kind: 'review'; primary: MailboxRef[]; auxiliary: MailboxRef[]; binding?: boolean }
  | { kind: 'auxiliary_binding'; task_id: string; index: number; total: number }
)
