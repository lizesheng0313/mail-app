import { afterEach, expect, it } from 'vitest'
import { clearMailDraft, mailComposer, mailDraft, queueMailDraft, registerMailComposer, takeMailDraft } from './mailComposeAssistant'

afterEach(() => { mailComposer.value = null; clearMailDraft() })
const draft = { subject: '申请', body: '您好，希望申请 API 试用。' }

it('does not expose a queued draft to another account or persist it', () => {
  localStorage.clear(); sessionStorage.clear()
  queueMailDraft(41, draft)
  expect(takeMailDraft(42)).toBeNull()
  expect(takeMailDraft(41)).toBeNull()
  queueMailDraft(41, draft)
  expect(takeMailDraft(41)).toEqual(draft)
  expect(takeMailDraft(41)).toBeNull()
  expect(localStorage.length + sessionStorage.length).toBe(0)
})

it('only unregisters the editor that actually owns the registration', () => {
  const context = { ownerId: 41, read: () => draft, apply: () => true }
  const release = registerMailComposer(context)
  const next = { ...context, ownerId: 42 }
  const closeNext = registerMailComposer(next)
  release()
  expect(mailComposer.value).toBe(next)
  closeNext()
  expect(mailComposer.value).toBeNull()
})

it('rejects invalid history cards and only exposes subject and text', () => {
  expect(mailDraft({ ...draft, to: 'other@example.test' })).toEqual(draft)
  for (const value of [null, { subject: 'A', body: '' }, { subject: 'A\nB', body: 'X' }, { subject: '', body: 'X'.repeat(12001) }]) {
    expect(mailDraft(value)).toBeNull()
  }
})
