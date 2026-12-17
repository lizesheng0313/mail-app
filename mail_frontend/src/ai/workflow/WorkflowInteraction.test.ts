import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { chooseOption } from '@/components/CustomSelect/testUtils'
import MailboxPicker from '@/components/Mail/MailboxPicker/index.vue'
import Interaction from './WorkflowInteraction.vue'
const mocks = vi.hoisted(() => ({ answer: vi.fn(), domains: vi.fn() }))
vi.mock('./api', () => ({ authoringApi: { answer: mocks.answer } }))
vi.mock('@/api/hostedDomain', () => ({ hostedDomainAPI: { listAllDomains: mocks.domains } }))
vi.mock('@/services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
vi.mock('@/utils/openExternalAuthUrl', () => ({ openExternalAuthUrl: vi.fn() }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
const prompt = { kind: 'mailboxes' as const, title: '辅助邮箱', request_id: 'a'.repeat(32), step_id: 'addresses', source: 'all' as const, mode: 'multiple' as const, allow_generate: true }
const render = () => mount(Interaction, { props: { execution: 20, prompt }, global: { stubs: { MailboxPicker: true, AuxiliaryBindingSession: true, teleport: true } } })
beforeEach(() => {
  vi.clearAllMocks()
  mocks.answer.mockResolvedValue({ code: 0 })
  mocks.domains.mockResolvedValue({ code: 0, data: { items: [{ id: 8, domain_name: 'owned.test', verification_status: 'verified' }] } })
})
it('uses one source selector and confirms temporary generation once', async () => {
  const wrapper = render(); await flushPromises()
  await chooseOption(wrapper.get('[aria-label="workflowCanvas.mailboxPicker.type"]'), 'developerWebhook.type_system')
  await wrapper.findAll('button').find(button => button.text() === 'workflowCanvas.templates.generate')!.trigger('click')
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
    wrapper.getComponent(MailboxPicker).vm.$emit('update:modelValue', addresses)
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
    expect(groups().props()).toMatchObject({ type: 'hosted', auxiliary: true })
    groups().vm.$emit('update:grouping', { auxiliary: 3 })
    await chooseOption(wrapper.get('[aria-label="workflowCanvas.mailboxPicker.type"]'), 'developerWebhook.type_system')
    expect(groups().props()).toMatchObject({ type: 'system', grouping: {} })
    expect(groups().props('grouping')).not.toHaveProperty('auxiliary')
    groups().vm.$emit('update:grouping', { auxiliary: 9 })
    await wrapper.findAll('button').find(button => button.text() === 'workflowCanvas.templates.generate')!.trigger('click')
    await wrapper.findAll('button').find(button => button.text() === 'common.confirm')!.trigger('click')
    expect(mocks.answer).toHaveBeenCalledExactlyOnceWith(20, item.request_id,
      { mailboxes: [], generate: true, generation: { source: 'system' }, grouping: { auxiliary: 9 } })
  } finally { wrapper.unmount() }
})
