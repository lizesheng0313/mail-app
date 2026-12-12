import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import SpamMailPanel from './SpamMailPanel.vue'
import { folderMessages } from './folderMessages'

const mocks = vi.hoisted(() => ({ getSpam: vi.fn(), getTrash: vi.fn(), restoreEmail: vi.fn(), deleteEmail: vi.fn(), classifySpam: vi.fn(), unsubscribe: vi.fn() }))
vi.mock('@/api/email', () => ({ emailAPI: mocks }))
vi.mock('@/api/mailTrash', () => ({ trashAPI: mocks }))
vi.mock('@/services/realtimeClient', () => ({ subscribeRealtime: () => mocks.unsubscribe }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({
  t: (key: string, params?: { date?: string }) => key === 'folderStatus.deletedAt' ? `删除时间：${params?.date}`
    : key === 'folderStatus.deletedAtUnknown' ? '删除时间未知' : key,
  locale: 'zh-CN'
}) }))
const mountPanel = (props: any) => mount(SpamMailPanel, { props, global: { stubs: { Teleport: true } } })
const confirmButton = (wrapper: ReturnType<typeof mountPanel>) => wrapper.get('[role="alertdialog"]').findAll('button').find(button => button.text() === 'mailTrash.restore')!
beforeEach(() => {
  vi.resetAllMocks()
  mocks.getSpam.mockResolvedValue({ code: 0, data: { emails: [{ id: 17, mailbox_id: 7, subject: '垃圾样例', from_addr: 'sender@example.invalid' }], pagination: { total: 21, total_pages: 2 } } })
  mocks.classifySpam.mockResolvedValue({ code: 0 })
  mocks.getTrash.mockImplementation(mocks.getSpam)
  mocks.restoreEmail.mockResolvedValue({ code: 0 })
  mocks.deleteEmail.mockResolvedValue({ code: 0 })
})
it('loads trash separately, restores with scope and never classifies or permanently deletes it', async () => {
  const wrapper = mountPanel({ type: 'hosted', folder: 'trash', mailboxId: 7 })
  await flushPromises()
  expect(mocks.getTrash).toHaveBeenCalledWith(expect.objectContaining({ type: 'hosted', mailbox_id: 7 }), '')
  expect(wrapper.findAll('button').some(b => b.text() === 'mailSpam.notSpam')).toBe(false)
  expect(wrapper.findAll('button').some(b => b.text() === 'mailTrash.move')).toBe(false)
  const restore=wrapper.get('button[aria-label="mailTrash.restore"]')
  expect(restore.text()).toBe('')
  expect(restore.find('svg').exists()).toBe(true)
  await restore.trigger('click'); await flushPromises()
  expect(mocks.restoreEmail).not.toHaveBeenCalled()
  expect(wrapper.get('[role="alertdialog"]').text()).toContain('垃圾样例')
  await confirmButton(wrapper).trigger('click'); await flushPromises()
  expect(mocks.restoreEmail).toHaveBeenCalledWith(17, { type: 'hosted', mailbox_id: 7 }, '')
  expect(mocks.classifySpam).not.toHaveBeenCalled()
  expect(mocks.deleteEmail).not.toHaveBeenCalled()
  wrapper.unmount()
})
it.each(['spam', 'trash'] as const)('loads all mailboxes in %s and restores each message to its own mailbox', async (folder) => {
  const response = { code: 0, data: { emails: [
    { id: 17, mailbox_id: 7, mailbox_email: 'first@example.invalid', subject: 'First mailbox message' },
    { id: 18, mailbox_id: 8, mailbox_email: 'second@example.invalid', subject: 'Second mailbox message' }
  ], pagination: { total: 22, total_pages: 2 } } }
  mocks.getSpam.mockResolvedValue(response)
  mocks.getTrash.mockResolvedValue(response)
  const wrapper = mountPanel({ type: 'external', folder })
  await flushPromises()
  const api = folder === 'trash' ? mocks.getTrash : mocks.getSpam
  expect(api).toHaveBeenCalledWith(expect.objectContaining({ type: 'external', mailbox_id: undefined, page: 1 }), '')
  expect(wrapper.text()).toContain('first@example.invalid')
  expect(wrapper.text()).toContain('second@example.invalid')
  await wrapper.get('button[title="pagination.nextPage"]').trigger('click'); await flushPromises()
  expect(api).toHaveBeenLastCalledWith(expect.objectContaining({ mailbox_id: undefined, page: 2 }), '')
  const action = folder === 'trash' ? 'mailTrash.restore' : 'mailSpam.notSpam'
  await wrapper.findAll('button').filter(b => folder === 'trash' ? b.attributes('aria-label') === action : b.text() === action)[1].trigger('click'); await flushPromises()
  if (folder === 'trash') {
    expect(mocks.restoreEmail).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alertdialog"]').text()).toContain('second@example.invalid')
    await confirmButton(wrapper).trigger('click'); await flushPromises()
  }
  if (folder === 'trash') expect(mocks.restoreEmail).toHaveBeenCalledWith(18, { type: 'external', mailbox_id: 8 }, '')
  else expect(mocks.classifySpam).toHaveBeenCalledWith(18, { type: 'external', mailbox_id: 8, is_spam: false }, '')
  wrapper.unmount()
})
it('moves spam into trash and reports a failed restore without removing its row', async () => {
  const wrapper = mountPanel({ type: 'system', mailboxId: 7, guestToken: 'claim' })
  await flushPromises()
  await wrapper.findAll('button').find(b => b.text() === 'mailTrash.move')!.trigger('click'); await flushPromises()
  expect(mocks.deleteEmail).toHaveBeenCalledWith(17, 'system', 'claim')
  await wrapper.setProps({ folder: 'trash' }); await flushPromises()
  mocks.restoreEmail.mockRejectedValueOnce(new Error('无权访问'))
  await wrapper.get('button[aria-label="mailTrash.restore"]').trigger('click'); await flushPromises()
  await confirmButton(wrapper).trigger('click'); await flushPromises()
  expect(wrapper.text()).toContain('无权访问')
  expect(wrapper.text()).toContain('垃圾样例')
  wrapper.unmount()
})
it('keeps mailbox scope, opens details and restores locally without a dead batch action', async () => {
  const wrapper = mountPanel({ type: 'system', mailboxId: 7, guestToken: 'claim' })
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
  const wrapper = mountPanel({ type: 'system', mailboxId: 7 })
  await wrapper.setProps({ type: 'external', mailboxId: 9 }); await flushPromises()
  finish({ code: 0, data: { emails: [{ id: 99, subject: '旧邮件' }], pagination: { total: 1 } } }); await flushPromises()
  expect(wrapper.text()).not.toContain('旧邮件')
  expect(mocks.getSpam).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'external', mailbox_id: 9, page: 1 }), '')
  wrapper.unmount()
})
it('shows the restore tooltip and cancels without restoring or selecting the mail', async () => {
  const wrapper=mountPanel({type:'system',folder:'trash'})
  await flushPromises()
  expect(wrapper.get('[role="note"]').text()).toBe('mailTrash.retentionNotice')
  const restore=wrapper.get('button[aria-label="mailTrash.restore"]')
  const trigger=restore.element.parentElement!
  trigger.dispatchEvent(new MouseEvent('mouseenter'))
  await flushPromises()
  expect(wrapper.get('[role="tooltip"]').text()).toBe('mailTrash.restore')
  trigger.dispatchEvent(new MouseEvent('mouseleave'))
  await flushPromises()
  expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
  await restore.trigger('click');await flushPromises()
  expect(wrapper.emitted('select')).toBeUndefined()
  expect(mocks.restoreEmail).not.toHaveBeenCalled()
  await wrapper.get('[role="alertdialog"]').findAll('button').find(button=>button.text()==='confirmDialog.cancel')!.trigger('click')
  await flushPromises()
  expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false)
  expect(mocks.restoreEmail).not.toHaveBeenCalled()
  expect(wrapper.text()).toContain('垃圾样例')
  wrapper.unmount()
})
it('submits a confirmed restore once and discards confirmation when the scope changes', async () => {
  const wrapper=mountPanel({type:'system',folder:'trash',mailboxId:7})
  await flushPromises()
  await wrapper.get('button[aria-label="mailTrash.restore"]').trigger('click')
  await wrapper.setProps({type:'external',mailboxId:8});await flushPromises()
  expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false)
  expect(mocks.restoreEmail).not.toHaveBeenCalled()
  let finish!: (value: any)=>void
  mocks.restoreEmail.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}))
  await wrapper.get('button[aria-label="mailTrash.restore"]').trigger('click');await flushPromises()
  const confirm=confirmButton(wrapper)
  await confirm.trigger('click');await confirm.trigger('click')
  expect(mocks.restoreEmail).toHaveBeenCalledTimes(1)
  expect(wrapper.get('[role="alertdialog"] button').attributes('disabled')).toBeDefined()
  finish({code:0});await flushPromises()
  expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false)
  expect(wrapper.emitted('changed')).toHaveLength(1)
  wrapper.unmount()
})
it('keeps the retention warning on an empty trash folder and off the spam folder', async () => {
  mocks.getTrash.mockResolvedValue({code:0,data:{emails:[],pagination:{total:0,total_pages:1}}})
  const wrapper=mountPanel({type:'hosted',folder:'trash'})
  await flushPromises()
  expect(wrapper.get('[role="note"]').text()).toBe('mailTrash.retentionNotice')
  await wrapper.setProps({folder:'spam'});await flushPromises()
  expect(wrapper.find('[role="note"]').exists()).toBe(false)
  expect(folderMessages['zh-CN'].mailTrash.retentionNotice).toContain('超过30天')
  expect(folderMessages['zh-CN'].mailTrash.retentionNotice).toContain('无法恢复')
  expect(Object.values(folderMessages).every(messages=>!!messages.mailTrash.retentionNotice)).toBe(true)
  wrapper.unmount()
})

it.each(['system', 'external', 'hosted'])('shows the deletion date rather than the thirty-day expiry date for %s', async type => {
  const deletedAt = Date.UTC(2026, 11, 12, 8)
  const purgeAt = deletedAt + 30 * 24 * 60 * 60 * 1000
  mocks.getTrash.mockResolvedValue({ code: 0, data: { emails: [{
    id: 17, mailbox_id: 7, subject: '已删除邮件', deleted_at_ms: deletedAt, purge_at_ms: purgeAt
  }], pagination: { total: 1, total_pages: 1 } } })
  const wrapper = mountPanel({ type, folder: 'trash' })
  await flushPromises()
  expect(wrapper.text()).toContain(`删除时间：${new Date(deletedAt).toLocaleDateString('zh-CN')}`)
  expect(wrapper.text()).not.toContain(new Date(purgeAt).toLocaleDateString('zh-CN'))
  wrapper.unmount()
})

it('shows unknown instead of substituting a retention start or expiry for the missing deletion time', async () => {
  mocks.getTrash.mockResolvedValue({ code: 0, data: { emails: [{
    id: 17, mailbox_id: 7, subject: '历史邮件', deleted_at_ms: null,
    retention_started_at_ms: Date.UTC(2026, 11, 12, 8), purge_at_ms: Date.UTC(2027, 0, 11, 8)
  }], pagination: { total: 1, total_pages: 1 } } })
  const wrapper = mountPanel({ type: 'system', folder: 'trash' })
  await flushPromises()
  expect(wrapper.text()).not.toContain('删除时间：')
  expect(wrapper.text()).toContain('删除时间未知')
  expect(Object.values(folderMessages).every(messages => !!messages.folderStatus.deletedAtUnknown)).toBe(true)
  expect(wrapper.text()).not.toContain('2027')
  wrapper.unmount()
})
