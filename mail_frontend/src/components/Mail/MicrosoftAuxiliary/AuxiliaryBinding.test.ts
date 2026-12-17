import { chooseOption } from '@/components/CustomSelect/testUtils'
import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Binding from './AuxiliaryBinding.vue'
import zhCN from '@/i18n/messages/zh-CN'
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), remove: vi.fn(), desktop: vi.fn() }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get, post: mocks.post, delete: mocks.remove } }))
vi.mock('@/services/clientPlatform', () => ({ isTauri: mocks.desktop }))
vi.mock('@/services/workflowDevice', () => ({ browserDeviceId: () => 'd'.repeat(32) }))
beforeEach(() => {
  vi.clearAllMocks()
  mocks.desktop.mockReturnValue(true)
  mocks.get.mockImplementation((url: string) => Promise.resolve(url.endsWith('/candidates') ? { code: 0, data: { items: [{ id: 11, email: 'aux@example.test' }] } } : { code: 0, data: { task_id: 'a'.repeat(32), status: 'failed' } }))
  mocks.post.mockResolvedValue({ code: 0, data: { task_id: 'a'.repeat(32), status: 'starting' } })
})
describe('recovery email choice', () => {
  it.each(['system', 'hosted', 'external'])('starts the selected %s mailbox on the current desktop', async kind => {
    const wrapper = mount(Binding, { props: { mailboxId: 7, mailboxEmail: 'main@outlook.com' }, global: { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] } })
    await flushPromises()
    const labels = new Map([['system', '临时邮箱'], ['hosted', '域名邮箱'], ['external', '第三方邮箱']])
    await chooseOption(wrapper.get('[role="combobox"][aria-label="邮箱类型"]'), labels.get(kind)!)
    await flushPromises()
    expect(mocks.get).toHaveBeenCalledWith('/unified-emails/microsoft-auxiliary/candidates', expect.objectContaining({ params: { type: kind, search: '' } }))
    await wrapper.findAll('button').find(b => b.text() === '绑定辅助邮箱')!.trigger('click')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith('/unified-emails/external-mailboxes/7/auxiliary', { auxiliary_type: kind, auxiliary_mailbox_id: 11, browser_device: 'd'.repeat(32) }, expect.any(Object))
    wrapper.unmount()
  })
})

it('only shows the desktop restriction on the web and never loads or starts accounts', async () => {
  mocks.desktop.mockReturnValue(false)
  const wrapper = mount(Binding, { props: { mailboxId: 7, mailboxEmail: 'main@outlook.com' }, global: { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] } })
  await flushPromises()
  expect(wrapper.text()).toBe('仅支持桌面端')
  expect(mocks.get).not.toHaveBeenCalled(); expect(mocks.post).not.toHaveBeenCalled()
  wrapper.unmount()
})

it('does not cancel a started task when the user navigates before its initial response arrives', async () => {
  let finish!: (value: any) => void
  mocks.post.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const wrapper = mount(Binding, { props: { mailboxId: 7, mailboxEmail: 'main@outlook.com' }, global: { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] } })
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === '绑定辅助邮箱')!.trigger('click')
  wrapper.unmount()
  finish({ code: 0, data: { task_id: 'a'.repeat(32), status: 'starting' } }); await flushPromises()
  expect(mocks.remove).not.toHaveBeenCalled()
})

it('passes optional pending and linked group ids to a single desktop task', async () => {
  const wrapper = mount(Binding, { props: { mailboxId: 7, mailboxEmail: 'main@outlook.com' }, global: {
    plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })], stubs: { GroupOptions: true }
  } })
  try {
    await flushPromises()
    const grouping = { pending: 34, bound: 51, auxiliary: 0 }
    wrapper.findAllComponents({ name: 'GroupOptions' }).find(g => g.props('binding'))!.vm.$emit('update:grouping', grouping)
    await wrapper.findAll('button').find(b => b.text() === '绑定辅助邮箱')!.trigger('click')
    expect(mocks.post).toHaveBeenCalledWith('/unified-emails/external-mailboxes/7/auxiliary',
      expect.objectContaining({ grouping }), expect.any(Object))
  } finally { wrapper.unmount() }
})
