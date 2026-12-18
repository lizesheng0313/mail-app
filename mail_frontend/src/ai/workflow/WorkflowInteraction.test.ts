import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { chooseOption } from '@/components/CustomSelect/testUtils'
import MailboxPicker from '@/components/Mail/MailboxPicker/index.vue'
import Interaction from './WorkflowInteraction.vue'
const mocks = vi.hoisted(() => ({ answer: vi.fn(), domains: vi.fn(), get: vi.fn(), post: vi.fn(), profile: vi.fn() }))
vi.mock('@/api/user', () => ({ userAPI: { getProfile: mocks.profile } }))
vi.mock('./api', () => ({ authoringApi: { answer: mocks.answer } }))
vi.mock('@/api/hostedDomain', () => ({ hostedDomainAPI: { listAllDomains: mocks.domains } }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get, post: mocks.post } }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
vi.mock('@/utils/openExternalAuthUrl', () => ({ openExternalAuthUrl: vi.fn() }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
const prompt = { kind: 'mailboxes' as const, title: '辅助邮箱', request_id: 'a'.repeat(32), step_id: 'addresses', source: 'all' as const, mode: 'multiple' as const, allow_generate: true }
const render = () => mount(Interaction, { props: { execution: 20, prompt }, global: { stubs: { MailboxPicker: true, AuxiliaryBindingSession: true, teleport: true } } })
beforeEach(() => {
  vi.clearAllMocks()
  mocks.profile.mockResolvedValue({ code: 0, data: { daily_mailbox_limit: 100, remaining_mailboxes_today: 2 } })
  mocks.answer.mockResolvedValue({ code: 0 })
  mocks.get.mockImplementation(async (url, { params }) => ({ code: 0, data: { items: url.endsWith('/groups')
    ? [{ id: 3, name: '采购' }, { id: 9, name: '已绑定' }]
    : [{ id: 16, type: params.type, email: 'mail@example.test' }] } }))
  mocks.domains.mockResolvedValue({ code: 0, data: { items: [{ id: 8, domain_name: 'owned.test', verification_status: 'verified' }] } })
})
it('uses one source selector and confirms temporary generation once', async () => {
  const wrapper = render(); await flushPromises()
  await chooseOption(wrapper.get('[aria-label="workflowCanvas.mailboxPicker.type"]'), 'developerWebhook.type_system')
  expect(mocks.profile).not.toHaveBeenCalled()
  await wrapper.findAll('button').find(button => button.text() === 'workflowCanvas.templates.generate')!.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('workflowCanvas.freeToday')
  expect(wrapper.text()).toContain('2 / 100')
  expect(mocks.answer).not.toHaveBeenCalled()
  expect(wrapper.findComponent(MailboxPicker).exists()).toBe(false)
  expect(wrapper.findAll('[aria-label="workflowCanvas.mailboxPicker.type"]')).toHaveLength(1)
  await wrapper.findAll('button').find(button => button.text() === 'common.confirm')!.trigger('click'); await flushPromises()
  expect(mocks.answer).toHaveBeenCalledExactlyOnceWith(20, prompt.request_id, { mailboxes: [], generate: true, generation: { source: 'system' } })
  expect(mocks.domains).not.toHaveBeenCalled()
  wrapper.unmount()
})
it('keeps the selected domain for generation and clears generation when changing to third-party', async () => {
  const wrapper = render(); await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'workflowCanvas.templates.generate')!.trigger('click'); await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'common.confirm')!.trigger('click'); await flushPromises()
  expect(mocks.answer.mock.calls[0][2]).toEqual({ mailboxes: [], generate: true, generation: { source: 'hosted', domain_id: 8 } })
  wrapper.unmount()
  const external = render(); await flushPromises()
  external.getComponent(MailboxPicker).vm.$emit('update:modelValue', [{ type: 'hosted', id: 6 }]); await flushPromises()
  await chooseOption(external.get('[aria-label="workflowCanvas.mailboxPicker.type"]'), 'developerWebhook.type_external')
  expect(external.getComponent(MailboxPicker).props('modelValue')).toEqual([])
  expect(external.getComponent(MailboxPicker).props('initialSource')).toBe('external')
  expect(external.text()).not.toContain('workflowCanvas.templates.generate')
  external.getComponent(MailboxPicker).vm.$emit('update:modelValue', [{ type: 'external', id: 9 }]); await flushPromises()
  await external.findAll('button').find(button => button.text() === 'common.confirm')!.trigger('click'); await flushPromises()
  expect(mocks.answer.mock.lastCall![2]).toEqual({ mailboxes: [{ type: 'external', id: 9 }], generate: false })
  external.unmount()
})

it('only sends grouping choices in the current Microsoft selection answer', async () => {
  const item = { ...prompt, source: 'microsoft' as const, allow_generate: false, binding_groups: true }
  const wrapper = mount(Interaction, { props: { execution: 20, prompt: item }, global: { stubs: { MailboxPicker: true, GroupOptions: true, teleport: true } } })
  try {
    const addresses = [{ type: 'external', id: 7 }]
    expect(wrapper.findComponent({ name: 'GroupOptions' }).exists()).toBe(false)
    wrapper.getComponent(MailboxPicker).vm.$emit('update:modelValue', addresses)
    await flushPromises()
    const grouping = { pending: 1, bound: 2 }
    expect(wrapper.getComponent({ name: 'GroupOptions' }).props()).toMatchObject({ type: 'external', auxiliary: false })
    wrapper.getComponent({ name: 'GroupOptions' }).vm.$emit('update:grouping', grouping)
    await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === 'common.confirm')!.trigger('click')
    expect(mocks.answer).toHaveBeenCalledExactlyOnceWith(20, item.request_id, { mailboxes: addresses, generate: false, grouping })
    expect(item).not.toHaveProperty('grouping')
  } finally { wrapper.unmount() }
})

it('discards the previous auxiliary group when switching source before generation', async () => {
  const item = { ...prompt, binding_groups: true }
  const wrapper = mount(Interaction, { props: { execution: 20, prompt: item }, global: { stubs: { MailboxPicker: true, GroupOptions: true, teleport: true } } })
  try {
    const groups = () => wrapper.getComponent({ name: 'GroupOptions' })
    await wrapper.findAll('button').find(button => button.text() === 'workflowCanvas.templates.generate')!.trigger('click')
    expect(groups().props()).toMatchObject({ type: 'hosted', auxiliary: true })
    groups().vm.$emit('update:grouping', { auxiliary: 3 })
    await chooseOption(wrapper.get('[aria-label="workflowCanvas.mailboxPicker.type"]'), 'developerWebhook.type_system')
    expect(groups().props()).toMatchObject({ type: 'system', grouping: {} })
    expect(groups().props('grouping')).not.toHaveProperty('auxiliary')
    groups().vm.$emit('update:grouping', { auxiliary: 9 })
    await wrapper.findAll('button').find(button => button.text() === 'common.confirm')!.trigger('click')
    expect(mocks.answer).toHaveBeenCalledExactlyOnceWith(20, item.request_id,
      { mailboxes: [], generate: true, generation: { source: 'system' }, grouping: { auxiliary: 9 } })
  } finally { wrapper.unmount() }
})

it('keeps filters separate from assignment and reuses the available groups without creating any', async () => {
  const item = { ...prompt, binding_groups: true }
  const wrapper = mount(Interaction, { props: { execution: 20, prompt: item }, global: { stubs: { teleport: true } } })
  try {
    await flushPromises()
    const filter = '[role=combobox][aria-label="mailGroups.filter"]'
    const target = '[role=combobox][aria-label="mailGroups.bound"]'
    expect(wrapper.find(target).exists()).toBe(false)
    await chooseOption(wrapper.get(filter), '采购')
    await flushPromises()
    expect(mocks.get.mock.lastCall?.[1].params).toMatchObject({ group_id: 3, type: 'hosted' })
    await wrapper.get('input[type=checkbox]').setValue(true)
    await flushPromises()
    expect(wrapper.get('footer ' + target).text()).toBe('mailGroups.keep')
    expect(wrapper.text()).not.toContain('mailGroups.create')
    await chooseOption(wrapper.get(target), '已绑定')
    await wrapper.get('button[aria-pressed=true]').trigger('click')
    expect(wrapper.get(filter).text()).toBe('采购')
    expect(wrapper.get(target).text()).toBe('已绑定')
    expect(mocks.get.mock.calls.filter(([url]) => url.endsWith('/groups'))).toHaveLength(1)
    await wrapper.get('footer > button').trigger('click')
    expect(mocks.answer).toHaveBeenCalledExactlyOnceWith(20, item.request_id,
      { mailboxes: [{ type: 'hosted', id: 16 }], generate: false, grouping: { auxiliary: 9 } })
    expect(mocks.post).not.toHaveBeenCalled()
  } finally { wrapper.unmount() }
})

it('keeps the picker usable without a group list and submits no group assignment', async () => {
  mocks.get.mockResolvedValue({ code: 0, data: { items: [] } })
  const item = { ...prompt, source: 'system' as const, binding_groups: true }
  const wrapper = mount(Interaction, { props: { execution: 20, prompt: item }, global: { stubs: { teleport: true } } })
  try {
    await flushPromises()
    expect(wrapper.find('[aria-label="mailGroups.filter"]').exists()).toBe(false)
    expect(wrapper.find('input[type=search]').exists()).toBe(true)
    await wrapper.findAll('button').find(b => b.text() === 'workflowCanvas.templates.generate')!.trigger('click')
    expect(wrapper.find('footer [role=combobox]').exists()).toBe(false)
    await wrapper.get('footer > button').trigger('click')
    expect(mocks.answer).toHaveBeenCalledExactlyOnceWith(20, item.request_id,
      { mailboxes: [], generate: true, generation: { source: 'system' } })
  } finally { wrapper.unmount() }
})

const purchase = { kind: 'temporary_purchase' as const, request_id: 'p'.repeat(32), step_id: 'create',
  title: '生成邮箱', count: 3, created: 2, limit: 100, unit_price: '0.10', total: '0.30', balance: '4.15', insufficient: false }

it('pauses with a fixed overage quote and answers only once on explicit payment', async () => {
  const wrapper = mount(Interaction, { props: { execution: 24, prompt: purchase } })
  await flushPromises()
  expect(wrapper.find('[role=combobox]').exists()).toBe(false)
  expect(wrapper.text()).toContain('0.30')
  expect(wrapper.text()).toContain('4.15')
  expect(mocks.answer).not.toHaveBeenCalled()
  const pay = wrapper.findAll('button').find(b => b.text() === 'workflowCanvas.payAndContinue')!
  await pay.trigger('click')
  await pay.trigger('click')
  expect(mocks.answer).toHaveBeenCalledExactlyOnceWith(24, purchase.request_id, { action: 'pay_temporary', count: 3, total: '0.30' })
  wrapper.unmount()
})

it('offers recharge, stop or balance refresh only when funds are insufficient', async () => {
  const wrapper = mount(Interaction, { props: { execution: 24, prompt: { ...purchase, insufficient: true, balance: '0.04' } },
    global: { stubs: { RouterLink: RouterLinkStub } } })
  expect(wrapper.getComponent(RouterLinkStub).props('to')).toBe('/user/finance#recharge')
  expect(wrapper.text()).not.toContain('workflowCanvas.payAndContinue')
  expect(wrapper.get('[role=alert]').text()).toContain('home.customGenerateInsufficientTitle')
  await wrapper.findAll('button').find(b => b.text() === 'workflowCanvas.stop')!.trigger('click')
  expect(wrapper.emitted('stop')).toHaveLength(1)
  expect(mocks.answer).not.toHaveBeenCalled()
  await wrapper.findAll('button').find(b => b.text() === 'workflowCanvas.refreshBalance')!.trigger('click')
  expect(mocks.answer).toHaveBeenCalledExactlyOnceWith(24, purchase.request_id, { action: 'refresh' })
  wrapper.unmount()
})

it('shows the account quota for standalone temporary generation and discards a late response', async () => {
  const create = { kind: 'create' as const, source: 'choose' as const, title: '生成邮箱', step_id: 'create',
    request_id: 'c'.repeat(32), count: 5, created: 0 }
  let finish!: (result: any) => void
  mocks.profile.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const wrapper = mount(Interaction, { props: { execution: 24, prompt: create } })
  try {
    await flushPromises()
    const select = wrapper.get('[aria-label="workflowCanvas.mailboxPicker.type"]')
    await chooseOption(select, 'developerWebhook.type_system')
    await chooseOption(select, 'developerWebhook.type_hosted')
    finish({ code: 0, data: { daily_mailbox_limit: 100, remaining_mailboxes_today: 90 } })
    await flushPromises()
    expect(wrapper.text()).not.toContain('workflowCanvas.freeToday')
    await chooseOption(select, 'developerWebhook.type_system')
    await flushPromises()
    expect(wrapper.text()).toContain('2 / 100')
    expect(mocks.answer).not.toHaveBeenCalled()
  } finally { wrapper.unmount() }
})
