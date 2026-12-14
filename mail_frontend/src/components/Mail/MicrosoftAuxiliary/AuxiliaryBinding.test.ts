import { chooseOption } from '@/components/CustomSelect/testUtils'
import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Binding from './AuxiliaryBinding.vue'
import zhCN from '@/i18n/messages/zh-CN'
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), remove: vi.fn() }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get, post: mocks.post, delete: mocks.remove } }))
const stub = { props: ['modelValue'], emits: ['confirm'], template: '<div v-if="modelValue" role="dialog"><slot/><button @click="$emit(\'confirm\')">确认绑定</button></div>' }
beforeEach(() => {
  vi.clearAllMocks()
  mocks.get.mockImplementation((url: string) => Promise.resolve(url.endsWith('/candidates') ? { code: 0, data: { items: [{ id: 11, email: 'aux@example.test' }] } } : { code: 0, data: { task_id: 'a'.repeat(32), status: 'failed' } }))
  mocks.post.mockResolvedValue({ code: 0, data: { task_id: 'a'.repeat(32), status: 'starting' } })
})
describe('recovery email choice', () => {
  it.each(['system', 'hosted', 'external'])('confirms before starting with the selected %s mailbox', async kind => {
    const wrapper = mount(Binding, { props: { mailboxId: 7, mailboxEmail: 'main@outlook.com' }, global: { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })], stubs: { BaseModal: stub } } })
    await flushPromises()
    const labels = new Map([['system', '临时邮箱'], ['hosted', '域名邮箱'], ['external', '第三方邮箱']])
    await chooseOption(wrapper.get('[role="combobox"][aria-label="邮箱类型"]'), labels.get(kind)!)
    await flushPromises()
    expect(mocks.get).toHaveBeenCalledWith('/unified-emails/microsoft-auxiliary/candidates', expect.objectContaining({ params: { type: kind, search: '' } }))
    await wrapper.findAll('button').find(b => b.text() === '绑定辅助邮箱')!.trigger('click')
    expect(mocks.post).not.toHaveBeenCalled()
    expect(wrapper.find('[role="dialog"]').text()).toContain('main@outlook.com')
    expect(wrapper.find('[role="dialog"]').text()).toContain('aux@example.test')
    await wrapper.find('[role="dialog"] button').trigger('click')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith('/unified-emails/external-mailboxes/7/auxiliary', { auxiliary_type: kind, auxiliary_mailbox_id: 11 }, expect.any(Object))
    wrapper.unmount()
  })
})
