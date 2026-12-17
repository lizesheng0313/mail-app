import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import zhCN from '@/i18n/messages/zh-CN'

const mocks = vi.hoisted(() => ({
  userStore: {
    isAuthenticated: true,
    user: { id: 81, email: 'user@example.com', is_admin: false },
    logout: vi.fn()
  },
  apiPost: vi.fn(),
  message: vi.fn(),
  apiGet: vi.fn(async (_path: string, _config?: unknown) => ({ code: 0, data: { count: 0, items: [] } }))
}))
vi.mock('@/stores/user', () => ({ useUserStore: () => mocks.userStore }))
vi.mock('@/services/api', () => ({ default: { get: mocks.apiGet, post: mocks.apiPost } }))
vi.mock('@/utils/message', () => ({ showMessage: mocks.message }))
vi.mock('@/components/LanguageSwitcher/index.vue', () => ({ default: { template: '<div />' } }))

import AccountActions from './index.vue'
import { dispatchAccountState } from '@/services/accountRealtime'

const cleanups: Array<() => void> = []
beforeEach(() => {
  mocks.apiGet.mockClear()
  mocks.apiPost.mockReset().mockResolvedValue({ code: 0 })
  mocks.message.mockReset()
  localStorage.setItem('token', 'test-session')
  mocks.userStore.isAuthenticated = true
  mocks.userStore.user.is_admin = false
})
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  vi.useRealTimers()
  localStorage.clear()
  sessionStorage.clear()
})

const renderActions = async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }]
  })
  await router.push('/')
  const wrapper = mount(AccountActions, {
    global: {
      plugins: [router, createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })]
    }
  })
  cleanups.push(() => wrapper.unmount())
  await flushPromises()
  return wrapper
}

describe('Shared header account and notification entries', () => {
  it('puts one reset action above logout and closes the menu after success', async () => {
    const wrapper = await renderActions()
    await wrapper.setProps({ guidePage: 'external' })
    expect(wrapper.text()).not.toContain('新人引导')
    await wrapper.get('[aria-label="账户菜单"]').trigger('click')
    await vi.dynamicImportSettled()
    const buttons = wrapper.findAll('button').filter(button => ['新人引导', '退出登录'].includes(button.text()))
    expect(buttons.map(button => button.text())).toEqual(['新人引导', '退出登录'])
    await buttons[0].trigger('click')
    await flushPromises()
    expect(mocks.apiPost).toHaveBeenCalledWith('/users/me/workspace-guides/reset', null,
      expect.objectContaining({ params: { current_page: 'external' } }))
    expect(wrapper.emitted('guides-reset')).toHaveLength(1)
    expect(wrapper.get('[aria-label="账户菜单"]').attributes('aria-expanded')).toBe('false')
    expect(sessionStorage.getItem('workspace-guide:81:external')).toBe('add')
  })

  it('keeps progress after failure and allows a retry outside a guided page', async () => {
    const wrapper = await renderActions()
    sessionStorage.setItem('workspace-guide:81:domains', 'domainGrants')
    mocks.apiPost.mockRejectedValueOnce(new Error('offline'))
    await wrapper.get('[aria-label="账户菜单"]').trigger('click')
    await vi.dynamicImportSettled()
    const reset = wrapper.findAll('button').find(button => button.text() === '新人引导')!
    await reset.trigger('click')
    await flushPromises()
    expect(wrapper.emitted('guides-reset')).toBeUndefined()
    expect(sessionStorage.getItem('workspace-guide:81:domains')).toBe('domainGrants')
    expect(mocks.message).toHaveBeenCalledWith('操作失败', 'error')
    await reset.trigger('click')
    await flushPromises()
    expect(sessionStorage.getItem('workspace-guide:81:domains')).toBeNull()
    expect(mocks.message).toHaveBeenCalledWith('新人引导已开启', 'success')
  })

  it('shows login and registration for guests', async () => {
    mocks.userStore.isAuthenticated = false
    const wrapper = await renderActions()
    expect(wrapper.get('a[href="/login"]').text()).toBe('登录')
    expect(wrapper.get('a[href="/login?mode=register"]').text()).toBe('注册')
    expect(wrapper.find('[aria-label="账户菜单"]').exists()).toBe(false)
  })

  it('keeps account pages in the sidebar and hides the admin entry from members', async () => {
    const wrapper = await renderActions()
    await wrapper.get('[aria-label="账户菜单"]').trigger('click')
    for (const path of ['/user/settings', '/user/finance', '/user/purchases', '/profile']) {
      expect(wrapper.find(`a[href="${path}"]`).exists(), path).toBe(false)
    }
    expect(wrapper.find('a[href="/admin/domains"]').exists()).toBe(false)
  })

  it('keeps the admin entry for administrators', async () => {
    mocks.userStore.user.is_admin = true
    const wrapper = await renderActions()
    await wrapper.get('[aria-label="账户菜单"]').trigger('click')
    expect(wrapper.get('a[href="/admin/domains"]').text()).toContain('管理')
  })

  it('provides both personal notifications and system announcements', async () => {
    const wrapper = await renderActions()
    await wrapper.get('button[title="公告通知"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('a[href="/user/notifications?tab=personal"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/user/announcements"]').exists()).toBe(true)
  })
  it('updates unread counts on pushed changes without polling', async () => {
    vi.useFakeTimers()
    localStorage.setItem('token', 'test-session')
    await renderActions()
    const initial = mocks.apiGet.mock.calls.length
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect(mocks.apiGet).toHaveBeenCalledTimes(initial)
    dispatchAccountState('notifications')
    await flushPromises()
    expect(mocks.apiGet).toHaveBeenCalledTimes(initial + 1)
  })

  it('shares unread snapshots across mounted headers and refreshes only the changed resource', async () => {
    await renderActions()
    await renderActions()
    expect(mocks.apiGet.mock.calls.filter(([path]) => path === '/notifications/unread-count')).toHaveLength(1)
    expect(mocks.apiGet.mock.calls.filter(([path]) => path === '/announcements/unread/count')).toHaveLength(1)
    dispatchAccountState('notifications')
    await flushPromises()
    expect(mocks.apiGet.mock.calls.filter(([path]) => path === '/notifications/unread-count')).toHaveLength(2)
    expect(mocks.apiGet.mock.calls.filter(([path]) => path === '/announcements/unread/count')).toHaveLength(1)
    dispatchAccountState('announcements')
    await flushPromises()
    expect(mocks.apiGet.mock.calls.filter(([path]) => path === '/announcements/unread/count')).toHaveLength(2)
  })

})
