import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Session from './AuxiliaryBindingSession.vue'
import zhCN from '@/i18n/messages/zh-CN'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))
const wrappers: ReturnType<typeof mount>[] = []
const taskId = 'a'.repeat(32)
function render(compact = false) {
  const wrapper = mount(Session, { props: { taskId, compact }, global: {
    plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })]
  } })
  wrappers.push(wrapper)
  return wrapper
}
beforeEach(() => {
  vi.useFakeTimers(); vi.resetAllMocks()
  api.get.mockResolvedValue({ code: 0, data: { status: 'waiting_code', auxiliary_address: 'aux@example.test' } })
  api.delete.mockResolvedValue({ code: 0, data: { status: 'cancelled' } })
})
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.useRealTimers() })

it('waits for the server result and reports completion once, without a manual success control', async () => {
  const wrapper = render(); await flushPromises()
  expect(wrapper.text()).toContain('等待验证邮件')
  expect(wrapper.text()).toContain('aux@example.test')
  expect(wrapper.emitted('settled')).toBeUndefined()
  expect(wrapper.find('select').exists()).toBe(false)
  api.get.mockResolvedValue({ code: 0, data: { status: 'succeeded' } })
  await vi.advanceTimersByTimeAsync(3000); await flushPromises()
  expect(wrapper.text()).toContain('绑定成功')
  expect(wrapper.emitted('settled')).toEqual([['succeeded']])
  await vi.advanceTimersByTimeAsync(9000)
  expect(api.get).toHaveBeenCalledTimes(2)
  wrapper.unmount()
  expect(api.delete).not.toHaveBeenCalled()
})

it('does not turn a network failure into success and lets the user retry or cancel', async () => {
  api.get.mockRejectedValueOnce(new Error('暂时无法连接'))
  const wrapper = render(); await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('暂时无法连接')
  expect(wrapper.emitted('settled')).toBeUndefined()
  await wrapper.get('button[aria-label="取消任务"]').trigger('click')
  await flushPromises()
  expect(api.delete).toHaveBeenCalledExactlyOnceWith('/unified-emails/microsoft-auxiliary/' + taskId, expect.anything())
  expect(wrapper.emitted('settled')).toEqual([['cancelled']])
})

it('hides automatic progress and opens the actual local browser only when verification is required', async () => {
  let current = 'binding'
  api.get.mockImplementation(async () => ({ code: 0, data: { status: current, microsoft_email: 'main@outlook.com', auxiliary_address: 'aux@example.test', local_browser: true } }))
  api.post.mockResolvedValue({ code: 0 })
  const wrapper = render(true); await flushPromises()
  expect(wrapper.isVisible()).toBe(false)
  expect(wrapper.find('img').exists()).toBe(false)
  current = 'verification'; await vi.advanceTimersByTimeAsync(3000); await flushPromises()
  expect(wrapper.attributes('style')).not.toContain('display: none')
  expect(wrapper.emitted('visibility')).toContainEqual([true])
  await wrapper.findAll('button').find(button => button.text() === '微软本人验证')!.trigger('click'); await flushPromises()
  expect(api.post).toHaveBeenCalledWith('/unified-emails/microsoft-auxiliary/' + taskId + '/input', { action: 'focus' }, expect.anything())
  expect(api.get.mock.calls.some(([url]) => url.endsWith('/screen'))).toBe(false)
  expect(wrapper.find('input').exists()).toBe(false)
})

it('keeps the task running when leaving and discards its late response', async () => {
  let finish!: (value: any) => void
  api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const wrapper = render()
  wrapper.unmount()
  finish({ code: 0, data: { status: 'succeeded' } }); await flushPromises()
  expect(api.delete).not.toHaveBeenCalled()
  expect(wrapper.emitted('settled')).toBeUndefined()
})
