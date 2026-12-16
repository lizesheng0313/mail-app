import { shallowRef } from 'vue'

export type MailDraft = { subject: string; body: string }
export type MailComposer = {
  ownerId: number
  read: () => MailDraft
  apply: (draft: MailDraft, onlyEmpty?: boolean) => boolean
}

export const mailComposer = shallowRef<MailComposer | null>(null)
let pending: { ownerId: number; draft: MailDraft } | null = null

export function mailDraft(value: unknown): MailDraft | null {
  const draft = value as MailDraft | null
  if (!draft || typeof draft.subject !== 'string' || typeof draft.body !== 'string' ||
      draft.subject.length > 200 || draft.body.length > 12000 || !draft.body.trim() || /[\r\n]/.test(draft.subject)) return null
  return { subject: draft.subject, body: draft.body }
}

export function registerMailComposer(context: MailComposer) {
  mailComposer.value = context
  return () => { if (mailComposer.value === context) mailComposer.value = null }
}

export function queueMailDraft(ownerId: number, draft: MailDraft) {
  pending = { ownerId, draft: { ...draft } }
}

export function takeMailDraft(ownerId: number) {
  const item = pending
  pending = null
  return item?.ownerId === ownerId ? item.draft : null
}

export function clearMailDraft() { pending = null }
