import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearPasswordCooldown } from '@/services/passwordCooldown'

const mocks = vi.hoisted(() => ({
  user: {
    loading: false, verificationCodeSent: false, verificationEmail: '',
    login: vi.fn(), completeLogin: vi.fn()
  }
}))
vi.mock('@/stores/user', () => ({ useUserStore: () => mocks.user }))
vi.mock('@/api/auth', () => ({ default: {} }))
vi.mock('@/services/api', () => ({ isTauri: () => false }))
vi.mock('@/services/googleAuth', () => ({ beginGoogleAuth: vi.fn() }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
vi.mock('@/components/LanguageSwitcher/index.vue', () => ({ default: { template: '<span />' } }))
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, values?: any) => key === 'login.retryAfter'
      ? `${values.seconds} 秒后重试` : key
  })
}))
import Login from './index.vue'

let wrapper: ReturnType<typeof mount> | undefined

beforeEach(() => {
  sessionStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-30T00:00:00Z'))
  mocks.user.login.mockReset()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.useRealTimers()
})

async function open() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', component: Login },
      { path: '/user', component: { template: '<div />' } }
    ]
  })
  await router.push('/login')
  await router.isReady()
  wrapper = mount(Login, { global: { plugins: [router], stubs: { 'router-link': true } } })
  await wrapper.find('input[type="email"]').setValue('member@example.com')
  await wrapper.find('input[type="password"]').setValue('wrong-password')
}

it('disables password login during the returned cooldown and allows retry at its deadline', async () => {
  mocks.user.login.mockResolvedValue({ success: false, error: '密码错误', retryAfterSeconds: 30 })
  await open()
  await wrapper!.find('form').trigger('submit')
  await flushPromises()
  expect(wrapper!.find('button[type="submit"]').text()).toBe('30 秒后重试')
  expect(wrapper!.find('button[type="submit"]').attributes('disabled')).toBeDefined()
  await wrapper!.find('form').trigger('submit')
  expect(mocks.user.login).toHaveBeenCalledOnce()

  await vi.advanceTimersByTimeAsync(29_000)
  expect(wrapper!.find('button[type="submit"]').text()).toBe('1 秒后重试')
  await vi.advanceTimersByTimeAsync(1000)
  expect(wrapper!.find('button[type="submit"]').attributes('disabled')).toBeUndefined()
  await wrapper!.find('form').trigger('submit')
  expect(mocks.user.login).toHaveBeenCalledTimes(2)
})

it('restores the remaining wait after remount and keeps other accounts and password recovery available', async () => {
  mocks.user.login.mockResolvedValue({ success: false, error: '登录暂受限', retryAfterSeconds: 30 })
  await open()
  await wrapper!.find('form').trigger('submit')
  await flushPromises()
  wrapper!.unmount()
  wrapper = undefined
  vi.setSystemTime(new Date('2026-11-30T00:00:10Z'))
  await open()
  expect(wrapper!.find('button[type="submit"]').text()).toBe('20 秒后重试')
  await wrapper!.find('input[type="email"]').setValue('other@example.com')
  expect(wrapper!.find('button[type="submit"]').attributes('disabled')).toBeUndefined()
  await wrapper!.find('input[type="email"]').setValue('member@example.com')
  expect(wrapper!.find('button[type="submit"]').text()).toBe('20 秒后重试')

  const recovery = wrapper!.findAll('button').find(button => button.text() === 'login.forgotPassword')!
  expect(recovery.attributes('disabled')).toBeUndefined()
  await recovery.trigger('click')
  await wrapper!.find('input[type="email"]').setValue('member@example.com')
  expect(wrapper!.find('button[type="submit"]').attributes('disabled')).toBeUndefined()

  clearPasswordCooldown('member@example.com')
  await nextTick()
})
