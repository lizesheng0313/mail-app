import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import SpamMailPanel from './SpamMailPanel.vue'

const mocks = vi.hoisted(() => ({ getSpam: vi.fn(), classifySpam: vi.fn(), unsubscribe: vi.fn() }))
vi.mock('@/api/email', () => ({ emailAPI: mocks }))
vi.mock('@/services/realtimeClient', () => ({ subscribeRealtime: () => mocks.unsubscribe }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
beforeEach(() => {
  vi.resetAllMocks()
  mocks.getSpam.mockResolvedValue({ code: 0, data: { emails: [{ id: 17, mailbox_id: 7, subject: '垃圾样例', from_addr: 'sender@example.invalid' }], pagination: { total: 21, total_pages: 2 } } })
  mocks.classifySpam.mockResolvedValue({ code: 0 })
})
it('keeps mailbox scope, opens details and restores locally without a dead batch action', async () => {
  const wrapper = mount(SpamMailPanel, { props: { type: 'system', mailboxId: 7, guestToken: 'claim' } })
  await flushPromises()
  expect(mocks.getSpam).toHaveBeenCalledWith(expect.objectContaining({ mailbox_id: 7, type: 'system', page: 1 }), 'claim')
  expect(wrapper.text()).not.toContain('mail.batchAction')
  const button = wrapper.findAll('button').find(b => b.text().includes('垃圾样例'))!
  await button.trigger('click')
  expect(wrapper.emitted('select')?.[0][0]).toMatchObject({ id: 17 })
  await wrapper.get('button[title="pagination.nextPage"]').trigger('click'); await flushPromises()
  expect(mocks.getSpam).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), 'claim')
  await wrapper.findAll('button').find(b => b.text() === 'mailSpam.notSpam')!.trigger('click'); await flushPromises()
  expect(mocks.classifySpam).toHaveBeenCalledWith(17, { type: 'system', mailbox_id: 7, is_spam: false }, 'claim')
  expect(wrapper.emitted('changed')).toHaveLength(1)
  wrapper.unmount(); expect(mocks.unsubscribe).toHaveBeenCalled()
})
it('clears the old scope immediately and ignores a late list response', async () => {
  let finish!: (value: any) => void
  mocks.getSpam.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const wrapper = mount(SpamMailPanel, { props: { type: 'system', mailboxId: 7 } })
  await wrapper.setProps({ type: 'external', mailboxId: 9 }); await flushPromises()
  finish({ code: 0, data: { emails: [{ id: 99, subject: '旧邮件' }], pagination: { total: 1 } } }); await flushPromises()
  expect(wrapper.text()).not.toContain('旧邮件')
  expect(mocks.getSpam).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'external', mailbox_id: 9, page: 1 }), '')
  wrapper.unmount()
})
