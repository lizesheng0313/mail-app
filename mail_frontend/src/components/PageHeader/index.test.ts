import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ isAuthenticated: false, user: { email_reach_visible: false } }))

const locale = vi.hoisted(() => ({ value: 'zh-CN' }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale, t: (key: string) => key }) }))
vi.mock('@/stores/user', () => ({ useUserStore: () => auth }))
vi.mock('@/services/api', () => ({ isTauri: () => false }))
vi.mock('@/components/AccountActions/index.vue', () => ({ default: { template: '<div />' } }))

import PageHeader from './index.vue'

const mountHeader = async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/user', component: { template: '<div />' } },
      { path: '/user/mailboxes/system', component: { template: '<div />' } },
      { path: '/user/mailboxes/hosted', component: { template: '<div />' } },
      { path: '/user/mailboxes/external', component: { template: '<div />' } },
      { path: '/user/automation/workflows', component: { template: '<div />' } },
      { path: '/share-links', component: { template: '<div />' } },
      { path: '/workspace', component: { template: '<div />' } },
      { path: '/download', component: { template: '<div />' } },
      { path: '/open-platform', component: { template: '<div />' } },
      { path: '/about', component: { template: '<div />' } }
    ]
  })
  await router.push('/about')
  await router.isReady()
  const wrapper = mount(PageHeader, { global: { plugins: [router] } })
  return { router, wrapper }
}

describe('public page workbench entry', () => {
  beforeEach(() => {
    locale.value = 'zh-CN'
    auth.isAuthenticated = false
    auth.user.email_reach_visible = false
  })

  it('stays visible on public pages and opens the guest mailbox for visitors', async () => {
    const { router, wrapper } = await mountHeader()
    expect(wrapper.findAllComponents({ name: 'AccountActions' })).toHaveLength(1)
    expect(wrapper.get('.page-header-shell > div').classes()).toContain('h-[54px]')
    expect(wrapper.get('.page-header-shell').classes()).toContain('site-header-inline-padding')
    expect(wrapper.findAll('.h-\\[54px\\]')).toHaveLength(2)
    expect(wrapper.get('nav h1').classes()).toEqual(
      expect.arrayContaining(['text-base', 'font-semibold', 'text-black'])
    )
    const workbench = wrapper.get('a[href="/workspace"][class*="whitespace-nowrap"]')
    expect(workbench.text()).toBe('pageHeader.workspace')
    expect(wrapper.findAll('a[href="/workspace"]')).toHaveLength(2)
    expect(wrapper.get('nav button[aria-label="pageHeader.navigationMenu"]').element.parentElement?.children[0].tagName).toBe('BUTTON')
    expect(wrapper.find('nav a[aria-label="pageHeader.workspace"] svg').exists()).toBe(true)
    expect(wrapper.find('a[href="/market"]').exists()).toBe(false)
    expect(wrapper.get('nav h1').element.parentElement?.parentElement?.classList.contains('hidden')).toBe(true)

    await router.push('/download')
    await flushPromises()
    expect(wrapper.get('a[href="/workspace"][class*="whitespace-nowrap"]').text()).toBe('pageHeader.workspace')
    wrapper.unmount()
  })

  it('opens the signed-in workspace from public pages', async () => {
    auth.isAuthenticated = true
    const { wrapper } = await mountHeader()
    expect(wrapper.get('a[href="/user"] h1').text()).toBe('pageHeader.siteName')
    expect(wrapper.get('a[href="/user"][class*="whitespace-nowrap"]').text()).toBe('pageHeader.workspace')
    expect(wrapper.find('a[href="/market"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it.each([true, false])('keeps the public links in view beside home, signed in = %s', async signedIn => {
    auth.isAuthenticated = signedIn
    const { wrapper } = await mountHeader()
    const nav = wrapper.get('.page-header-shell nav')
    expect(nav.classes()).toContain('md:flex')
    expect(nav.element.parentElement?.classList.contains('overflow-x-auto')).toBe(false)
    expect(nav.findAll('a').map(link => link.attributes('href'))).toEqual(
      signedIn ? ['/open-platform', '/download', '/about'] : ['/download', '/about']
    )
    wrapper.unmount()
  })

  it.each(['zh-CN', 'zh-TW', 'en'])('keeps the open platform active without a product link in %s', async language => {
    locale.value = language
    auth.isAuthenticated = true
    const { router, wrapper } = await mountHeader()
    await router.push('/open-platform')
    await flushPromises()
    const nav = wrapper.get('.page-header-shell nav')
    expect(nav.find('a[href="/"]').exists()).toBe(false)
    expect(nav.get('a[aria-current="page"]').attributes('href')).toBe('/open-platform')
    wrapper.unmount()
  })

  it('keeps long navigation labels in a mobile menu', async () => {
    auth.isAuthenticated = true
    const { wrapper } = await mountHeader()
    expect(wrapper.find('.page-header-shell .hidden.md\\:flex').exists()).toBe(true)
    const menuButton = wrapper.get('button[aria-label="pageHeader.navigationMenu"]')
    expect(menuButton.attributes('aria-expanded')).toBe('false')

    await menuButton.trigger('click')
    expect(menuButton.attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('[role="dialog"] a[href="/user/mailboxes/system"]').exists()).toBe(true)
    expect(wrapper.get('[role="dialog"] a[href="/share-links"]').text()).toBe('shareMailbox.managedTitle')
    expect(wrapper.get('[role="dialog"] a[href="/about"]').text()).toBe('pageHeader.about')
    expect(wrapper.find('[role="dialog"] nav a[href="/"]').exists()).toBe(false)

    await wrapper.get('[role="dialog"] a[href="/about"]').trigger('click')
    expect(menuButton.attributes('aria-expanded')).toBe('false')
    wrapper.unmount()
  })

  it.each([false, true])('uses email reach eligibility in the public mobile menu, eligible=%s', async (eligible) => {
    auth.isAuthenticated = true
    auth.user.email_reach_visible = eligible
    const { wrapper } = await mountHeader()
    await wrapper.get('button[aria-label="pageHeader.navigationMenu"]').trigger('click')
    expect(wrapper.get('[role="dialog"]').text().includes('userLayout.emailReach')).toBe(eligible)
    wrapper.unmount()
  })
})
