import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import Card from './AccountActionCard.vue'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), push: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api, extractApiErrorMessage: (_data: unknown, message: string) => message }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: api.push }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
const wrappers: ReturnType<typeof mount>[] = []
const pending = () => ({ id: 'own_action', type: 'account_action', title: '删除邮箱', status: 'pending',
  expires_at_ms: Date.now() + 60000, fields: [{ label: '邮箱', value: 'mine@example.invalid' }] })
const render = (card: any) => { const wrapper = mount(Card, { props: { card } }); wrappers.push(wrapper); return wrapper }
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.clearAllMocks(); vi.useRealTimers() })

it('shows the object and sends only the frozen action identifier when confirming once', async () => {
  let finish!: (value: any) => void
  api.post.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const wrapper = render(pending())
  expect(wrapper.text()).toContain('mine@example.invalid')
  expect(api.post).not.toHaveBeenCalled()
  const confirm = wrapper.findAll('button').find(button => button.text() === 'accountAction.confirm')!
  await confirm.trigger('click'); await confirm.trigger('click')
  expect(wrapper.get('section').attributes('aria-busy')).toBe('true')
  expect(wrapper.get('[role=status]').text()).toBe('accountAction.running')
  expect(api.post).toHaveBeenCalledTimes(1)
  expect(api.post).toHaveBeenCalledWith('/assistant/actions/own_action', { decision: 'confirm' }, expect.anything())
  finish({ code: 0, data: { ...pending(), status: 'succeeded' } })
  await flushPromises()
  expect(wrapper.emitted('changed')?.[0][0]).toMatchObject({ status: 'succeeded' })
})

it('cancels through the action endpoint and cannot execute an expired confirmation', async () => {
  api.post.mockResolvedValueOnce({ code: 0, data: { ...pending(), status: 'cancelled' } })
  const wrapper = render(pending())
  await wrapper.findAll('button').find(button => button.text() === 'accountAction.cancel')!.trigger('click')
  await flushPromises()
  expect(api.post).toHaveBeenLastCalledWith('/assistant/actions/own_action', { decision: 'cancel' }, expect.anything())
  await wrapper.setProps({ card: { ...pending(), expires_at_ms: 1 } })
  expect(wrapper.text()).toContain('accountAction.expired')
  expect(wrapper.findAll('button')).toHaveLength(0)
})

it('loads payment material from the owned action and refreshes to paid without the QR', async () => {
  api.get.mockResolvedValueOnce({ code: 0, data: { order_no: 'own_order', amount: 20, status: 'pending', qr_image_url: '/synthetic-qr.png' } })
  const wrapper = render({ ...pending(), status: 'succeeded', result: { payment: true } })
  await flushPromises()
  expect(api.get).toHaveBeenCalledWith('/assistant/actions/own_action/payment', expect.anything())
  expect(wrapper.get('img').attributes('src')).toBe('/synthetic-qr.png')
  expect(wrapper.text()).toContain('¥20')
  api.get.mockResolvedValueOnce({ code: 0, data: { order_no: 'own_order', amount: 20, status: 'paid', qr_image_url: null } })
  await wrapper.findAll('button').find(button => button.text() === 'accountAction.refresh')!.trigger('click')
  await flushPromises()
  expect(wrapper.find('img').exists()).toBe(false)
  expect(wrapper.text()).toContain('accountAction.paid')
})

it('discards a payment response after the card is unmounted on account switch', async () => {
  let finish!: (value: any) => void
  api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const wrapper = render({ ...pending(), status: 'succeeded', result: { payment: true } })
  wrapper.unmount()
  finish({ code: 0, data: { order_no: 'old_account_order', qr_image_url: '/old-qr.png' } })
  await flushPromises()
  expect(wrapper.emitted('changed')).toBeUndefined()
  expect(document.body.textContent).not.toContain('old_account_order')
})

it('shows the fixed all-mailbox counts and protected objects before confirmation', () => {
  const wrapper = render({ ...pending(), result: { mailbox_counts: { system: 201, hosted: 4, external: 8 },
    progress: { protected: 1, pending: 212 }, addresses: ['mine@example.invalid'] } })
  expect(wrapper.text()).toContain('201')
  expect(wrapper.text()).toContain('accountAction.protected')
  expect(wrapper.text()).toContain('mine@example.invalid')
  expect(api.post).not.toHaveBeenCalled()
})

it('expires an updated card at its own deadline and keeps the complete operation fields visible', async () => {
  vi.useFakeTimers()
  const card = { ...pending(), fields: [{ label: '正文', value: '完整的待发送正文\n第二行' }] }
  const wrapper = render(card)
  expect(wrapper.get('dd').text()).toContain('第二行')
  await wrapper.setProps({ card: { ...card, expires_at_ms: Date.now() + 1000 } })
  await vi.advanceTimersByTimeAsync(1000)
  expect(wrapper.get('[role=status]').text()).toBe('accountAction.expired')
  expect(wrapper.find('footer').exists()).toBe(false)
  expect(api.post).not.toHaveBeenCalled()
})
