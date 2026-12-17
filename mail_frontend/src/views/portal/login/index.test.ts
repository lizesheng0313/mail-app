import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearPasswordCooldown } from '@/services/passwordCooldown'

const mocks = vi.hoisted(() => ({
  auth: { getWechatMiniappLoginQr: vi.fn(), pollWechatMiniappLogin: vi.fn() },
  user: {
    loading: false, verificationCodeSent: false, verificationEmail: '',
    login: vi.fn(), completeLogin: vi.fn()
  }
}))
vi.mock('@/stores/user', () => ({ useUserStore: () => mocks.user }))
vi.mock('@/api/auth', () => ({ default: mocks.auth }))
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
  mocks.user.completeLogin.mockReset().mockResolvedValue({ success: true })
  mocks.auth.getWechatMiniappLoginQr.mockReset().mockResolvedValue(qr('first'))
  mocks.auth.pollWechatMiniappLogin.mockReset().mockResolvedValue({ code: 0, data: { status: 'pending' } })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.restoreAllMocks()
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
  return router
}

function qr(state: string, lifetime = 300_000) {
  return { code: 0, data: { state, qr_code: 'data:image/png;base64,AA==', expires_at: Date.now() + lifetime } }
}

const confirmed = { code: 0, data: { status: 'success', access_token: 'fixture' } }
async function clickLoginButton(key: string) {
  await wrapper!.findAll('button').find(button => button.text() === 'login.' + key)!.trigger('click')
  await flushPromises()
}

async function verifyStopped() {
  const count = mocks.auth.pollWechatMiniappLogin.mock.calls.length
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(310_000)
  expect(mocks.auth.pollWechatMiniappLogin).toHaveBeenCalledTimes(count)
}

it('expires an unattended QR after at most five minutes and restarts only on manual refresh', async () => {
  await open()
  const baseline = vi.getTimerCount()
  mocks.auth.getWechatMiniappLoginQr.mockResolvedValueOnce(qr('first', 600_000))
  await clickLoginButton('wechatAuthAction')
  expect(mocks.auth.pollWechatMiniappLogin).toHaveBeenCalledOnce()
  expect(wrapper!.text()).not.toContain('login.wechatCheckStatus')
  await vi.advanceTimersByTimeAsync(299_999)
  expect(wrapper!.find('img').exists()).toBe(true)
  await vi.advanceTimersByTimeAsync(1)
  expect(wrapper!.text()).toContain('login.wechatQrExpired')
  expect(wrapper!.find('img').exists()).toBe(false)
  expect(vi.getTimerCount()).toBe(baseline)
  await verifyStopped()
  expect(mocks.auth.getWechatMiniappLoginQr).toHaveBeenCalledOnce()
  mocks.auth.getWechatMiniappLoginQr.mockResolvedValueOnce(qr('fresh'))
  await clickLoginButton('wechatRefreshQr')
  expect(mocks.auth.pollWechatMiniappLogin.mock.lastCall?.[0]).toBe('fresh')
})

it('stops all QR timers before account initialization and completes login once', async () => {
  const router = await open()
  const push = vi.spyOn(router, 'push')
  const baseline = vi.getTimerCount()
  let complete!: () => void
  mocks.user.completeLogin.mockImplementation(() => new Promise(resolve => {
    complete = () => resolve({ success: true })
  }))
  await clickLoginButton('wechatAuthAction')
  mocks.auth.pollWechatMiniappLogin.mockResolvedValueOnce(confirmed)
  await vi.advanceTimersByTimeAsync(2000)
  expect(vi.getTimerCount()).toBe(baseline)
  expect(mocks.user.completeLogin).toHaveBeenCalledWith('fixture', 'wechat')
  await verifyStopped()
  complete()
  await flushPromises()
  expect(push).toHaveBeenCalledExactlyOnceWith('/user')
  expect(mocks.user.completeLogin).toHaveBeenCalledOnce()
})

it.each([
  [{ code: 0, data: { status: 'choose' } }, 'login.wechatAccountChoiceTitle'],
  [{ code: 1, message: '二维码无效' }, '二维码无效']
])('stops on account choice or a definitive failure (%s)', async (result, label) => {
  await open()
  const baseline = vi.getTimerCount()
  mocks.auth.pollWechatMiniappLogin.mockResolvedValueOnce(result)
  await clickLoginButton('wechatAuthAction')
  expect(vi.getTimerCount()).toBe(baseline)
  await verifyStopped()
  expect(wrapper!.text()).toContain(label)
  expect(mocks.user.completeLogin).not.toHaveBeenCalled()
})

it.each(['cancel', 'expire', 'unmount', 'switch'])('aborts an in-flight poll on %s and ignores late success', async action => {
  await open()
  const baseline = vi.getTimerCount()
  let resolvePoll!: (data: unknown) => void
  mocks.auth.getWechatMiniappLoginQr.mockResolvedValueOnce(qr('old', 9000))
  mocks.auth.pollWechatMiniappLogin.mockImplementationOnce(() => new Promise(resolve => { resolvePoll = resolve }))
  await clickLoginButton('wechatAuthAction')
  const signal = mocks.auth.pollWechatMiniappLogin.mock.calls[0][1]
  window.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(8000)
  expect(mocks.auth.pollWechatMiniappLogin).toHaveBeenCalledOnce()
  if (action === 'unmount') {
    wrapper!.unmount()
    wrapper = undefined
  } else if (action === 'expire') {
    await vi.advanceTimersByTimeAsync(1000)
  } else {
    await clickLoginButton(action === 'cancel' ? 'wechatQrCancel' : 'forgotPassword')
  }
  expect(signal.aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(action === 'unmount' ? 0 : baseline)
  if (action === 'cancel') await clickLoginButton('wechatAuthAction')
  resolvePoll(confirmed)
  await flushPromises()
  if (action === 'cancel') {
    await vi.advanceTimersByTimeAsync(2000)
    expect(mocks.auth.pollWechatMiniappLogin.mock.lastCall?.[0]).toBe('first')
    await clickLoginButton('wechatQrCancel')
  }
  await verifyStopped()
  expect(mocks.user.completeLogin).not.toHaveBeenCalled()
})

it('does not start polling when the QR response arrives after unmount', async () => {
  await open()
  let resolveQr!: (data: unknown) => void
  mocks.auth.getWechatMiniappLoginQr.mockImplementationOnce(() => new Promise(resolve => { resolveQr = resolve }))
  await clickLoginButton('wechatAuthAction')
  wrapper!.unmount()
  wrapper = undefined
  expect(mocks.auth.getWechatMiniappLoginQr.mock.calls[0][0].aborted).toBe(true)
  resolveQr(qr('old'))
  await flushPromises()
  expect(vi.getTimerCount()).toBe(0)
  expect(mocks.auth.pollWechatMiniappLogin).not.toHaveBeenCalled()
})

it('slows down in the background, retries network errors and checks immediately on return', async () => {
  await open()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  const poll = mocks.auth.pollWechatMiniappLogin
  await clickLoginButton('wechatAuthAction')
  await vi.advanceTimersByTimeAsync(4999)
  expect(poll).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(1)
  expect(poll).toHaveBeenCalledTimes(2)
  hidden.mockReturnValue(false)
  poll.mockRejectedValue(new Error('offline'))
  document.dispatchEvent(new Event('visibilitychange'))
  await flushPromises()
  expect(wrapper!.text()).toContain('login.wechatReconnecting')
  for (const delay of [2000, 4000, 8000, 8000]) {
    const count = poll.mock.calls.length
    await vi.advanceTimersByTimeAsync(delay - 1)
    expect(poll).toHaveBeenCalledTimes(count)
    await vi.advanceTimersByTimeAsync(1)
    expect(poll).toHaveBeenCalledTimes(count + 1)
  }
  poll.mockResolvedValueOnce(confirmed)
  window.dispatchEvent(new Event('online'))
  await flushPromises()
  expect(mocks.user.completeLogin).toHaveBeenCalledOnce()
  await verifyStopped()
})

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
