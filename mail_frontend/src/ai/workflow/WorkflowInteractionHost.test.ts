import { flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { routeLocationKey } from 'vue-router'
import { afterEach, expect, it, vi } from 'vitest'
import Host from './WorkflowInteractionHost.vue'
import Interaction from './WorkflowInteraction.vue'
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), remove: vi.fn(), user: null as any }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get, post: mocks.post, delete: mocks.remove } }))
vi.mock('@/stores/user', () => ({ useUserStore: () => mocks.user }))
vi.mock('./WorkflowInteraction.vue', () => ({ default: { props: ['prompt', 'execution'], template: '<div />' } }))
afterEach(() => vi.useRealTimers())
it('keeps a paused quote pending while the user visits finance and shows it again on return', async () => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.user = reactive({ user: { id: 41 } })
  const route = reactive({ path: '/user/finance' })
  const prompt = { kind: 'temporary_purchase', request_id: 'b'.repeat(32), insufficient: true }
  mocks.get.mockResolvedValueOnce({ code: 0, data: { execution: 20, prompt } })
  const wrapper = mount(Host, { global: { provide: { [routeLocationKey as symbol]: route }, stubs: { teleport: true } } })
  try {
    await flushPromises()
    expect(wrapper.findComponent(Interaction).exists()).toBe(false)
    route.path = '/user/workflows'
    await flushPromises()
    expect(wrapper.getComponent(Interaction).props('prompt')).toEqual(prompt)
    expect(mocks.post).not.toHaveBeenCalled()
  } finally { wrapper.unmount() }
})
it('keeps one global interaction across page changes and clears private prompts on account change', async () => {
  vi.useFakeTimers(); vi.clearAllMocks(); mocks.user = reactive({ user: { id: 41 } })
  const prompt = { kind: 'mailboxes', request_id: 'a'.repeat(32), title: '选择邮箱', step_id: 'choose' }
  mocks.get.mockResolvedValueOnce({ code: 0, data: { execution: 20, prompt } })
  const wrapper = mount(Host, { global: { stubs: { teleport: true } } }); await flushPromises()
  expect(wrapper.getComponent(Interaction).props('execution')).toBe(20)
  let finish!: (value: any) => void
  mocks.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await vi.advanceTimersByTimeAsync(1500)
  const oldSignal = mocks.get.mock.lastCall![1].signal
  mocks.get.mockResolvedValue({ code: 0, data: null })
  mocks.user.user.id = 42; await flushPromises()
  expect(oldSignal.aborted).toBe(true)
  finish({ code: 0, data: { execution: 20, prompt } }); await flushPromises()
  expect(wrapper.findComponent(Interaction).exists()).toBe(false)
  wrapper.unmount()
  expect(mocks.post).not.toHaveBeenCalled(); expect(mocks.remove).not.toHaveBeenCalled()
})
