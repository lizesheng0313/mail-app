import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const apiGetMock = vi.hoisted(() => vi.fn())
const isTauri = vi.hoisted(() => vi.fn(() => false))
const userStoreState = vi.hoisted(() => ({
  user: { id: 1, email: 'user@example.com', is_admin: false } as any,
  isAuthenticated: true
}))

vi.mock('vue-i18n', () => ({ useI18n: () => ({ locale: { value: 'zh-CN' }, t: (key: string) => key }) }))
vi.mock('@/services/api', () => ({
  isTauri,
  default: {
    get: apiGetMock
  }
}))
vi.mock('@/stores/user', () => ({
  useUserStore: () => ({
    user: userStoreState.user,
    isAuthenticated: userStoreState.isAuthenticated,
    logout: vi.fn()
  })
}))
vi.mock('@/components/AccountActions/index.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/FloatingLiveChat/index.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/BaseModal/index.vue', () => ({ default: { template: '<div />' } }))

import UserLayout from './UserLayout.vue'
import WorkspaceGuide from '@/components/Mail/WorkspaceGuide/index.vue'

const cleanups: Array<() => void> = []
beforeEach(() => {
  isTauri.mockReturnValue(false)
  userStoreState.user = { id: 1, email: 'user@example.com', is_admin: false }
  userStoreState.isAuthenticated = true
  apiGetMock.mockReset().mockResolvedValue({ code: 0, data: { items: [] } })
})
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

const createWorkbench = async (path: string) => {
  const page = defineComponent({ template: '<div>Existing business page</div>' })
  const verification = defineComponent({
    setup() {
      return { count: ref(0) }
    },
    template: '<button data-testid="verification-progress" @click="count++">{{ count }}</button>'
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/user',
        component: UserLayout,
        children: [
          { path: 'automation/workflows', component: page },
          { path: 'mailboxes/system', component: page, meta: { mailboxType: 'system' } },
          { path: 'mailboxes/external', component: page, meta: { mailboxType: 'external' } },
          { path: 'mailboxes/hosted', component: page, meta: { mailboxType: 'hosted' } },
          { path: 'domains', component: page },
          { path: 'external-bulk-send', component: page },
          { path: 'external-outbox', component: page },
          { path: 'external-proxy-management', component: page },
          { path: 'tools/2fa-code', component: page },
          { path: 'external-batch-verify', component: verification, meta: { keepAlive: true } },
          { path: 'email-reach/templates/25/edit', component: page },
          { path: 'finance', component: page },
          { path: 'purchases', component: page }
        ]
      },
      { path: '/share-links', component: UserLayout, children: [{ path: '', component: page }] },
      { path: '/workspace', component: UserLayout, children: [{ path: '', component: page, meta: { mailboxType: 'system' } }] },
      { path: '/:pathMatch(.*)*', component: page }
    ]
  })
  await router.push(path)
  await router.isReady()
  const host = document.createElement('div')
  document.body.appendChild(host)
  const wrapper = mount(defineComponent({ template: '<router-view />' }), {
    attachTo: host,
    global: { plugins: [router] }
  })
  cleanups.push(() => { wrapper.unmount(); host.remove() })
  await flushPromises()
  if (path.startsWith('/user/external-') || path.startsWith('/user/mailboxes/external')) {
    await vi.waitFor(() => expect(wrapper.find('button[aria-haspopup="menu"]').exists()).toBe(true))
  }
  return { wrapper, router }
}

describe('User workspace navigation', () => {
  it.each(['system', 'hosted', 'external'])('keeps the initially open %s mailbox section when entering 2FA', async type => {
    const { wrapper, router } = await createWorkbench('/user/mailboxes/' + type)
    const sidebar = wrapper.get('.sidebar-shell')
    const mailboxLink = 'a[href="/user/mailboxes/' + type + '"]'
    expect(sidebar.get(mailboxLink).classes()).toContain('text-primary-700')
    await sidebar.findAll('button').find(button => button.text() === 'workspace.tools')!.trigger('click')
    await sidebar.get('a[href="/user/tools/2fa-code"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/user/tools/2fa-code')
    expect(sidebar.get('a[href="/user/tools/2fa-code"]').classes()).toContain('text-primary-700')
    expect(sidebar.find(mailboxLink).exists()).toBe(true)
    expect(sidebar.get(mailboxLink).classes()).not.toContain('text-primary-700')
    await sidebar.findAll('button').find(button => button.text() === 'workspace.mailboxes')!.trigger('click')
    await router.push('/user/automation/workflows')
    await flushPromises()
    expect(sidebar.find(mailboxLink).exists()).toBe(false)
  })

  it('starts a separate guide per mailbox or share page and skips secondary views', async () => {
    const { wrapper, router } = await createWorkbench('/user/mailboxes/system')
    await vi.dynamicImportSettled()
    expect(wrapper.getComponent(WorkspaceGuide).props()).toMatchObject({ page: 'system', userId: 1 })
    for (const path of ['/user/mailboxes/system?folder=trash', '/user/mailboxes/hosted?folder=spam',
      '/user/mailboxes/external?issue_report=3', '/user/external-bulk-send']) {
      await router.push(path)
      await flushPromises()
      expect(wrapper.findComponent(WorkspaceGuide).exists()).toBe(false)
    }
    for (const [path, page] of [['/workspace', 'system'], ['/user/mailboxes/hosted', 'hosted'],
      ['/user/domains', 'domains'], ['/user/mailboxes/external', 'external'], ['/share-links', 'share-links']]) {
      await router.push(path)
      await flushPromises()
      expect(wrapper.getComponent(WorkspaceGuide).props('page')).toBe(page)
      if (page === 'domains') {
        expect(wrapper.get('a[data-guide="domainInbox"]').attributes('href')).toBe('/user/mailboxes/hosted')
        expect(wrapper.find('[aria-label="workspaceGuide.replay"]').exists()).toBe(false)
      }
    }
  })

  it('leaves guest visits out of account guide history', async () => {
    userStoreState.isAuthenticated = false
    const { wrapper } = await createWorkbench('/workspace')
    await vi.dynamicImportSettled()
    expect(wrapper.findComponent(WorkspaceGuide).exists()).toBe(false)
  })

  it('does not request important notices without a registered account', async () => {
    userStoreState.user = { email: '', is_admin: false }
    userStoreState.isAuthenticated = false

    await createWorkbench('/user/automation/workflows')

    expect(apiGetMock).not.toHaveBeenCalled()
  })

  it('loads pending important notices for a registered account', async () => {
    await createWorkbench('/user/automation/workflows')

    expect(apiGetMock).toHaveBeenCalledWith('/notifications/important/pending')
  })

  it.each([
    { isAdmin: false, eligible: false },
    { isAdmin: true, eligible: false },
    { isAdmin: false, eligible: true }
  ])('uses existing email reach access for the personal menu, admin=$isAdmin eligible=$eligible', async ({ isAdmin, eligible }) => {
    userStoreState.user.is_admin = isAdmin
    userStoreState.user.email_reach_visible = eligible
    const { wrapper } = await createWorkbench('/user/automation/workflows')
    const entry = wrapper.findAll('button').find((button) => button.text() === 'userLayout.emailReach')
    expect(Boolean(entry)).toBe(eligible)
  })

  it('shows the brand as the home link without a duplicate mailbox title', async () => {
    const { wrapper } = await createWorkbench('/user/mailboxes/external')
    expect(wrapper.get('.workspace-content').classes()).toEqual(expect.arrayContaining(['pb-2', 'sm:pb-3']))
    expect(wrapper.get('header').attributes('style')).toContain('min-height: 54px')
    expect(wrapper.get('a[href="/"] h1').text()).toBe('pageHeader.siteName')
    expect(wrapper.get('a[href="/"]').element.parentElement?.classList.contains('site-header-inline-padding')).toBe(true)
    expect(wrapper.get('a[href="/"]').attributes('aria-label')).toBe('pageHeader.siteName')
    expect(wrapper.get('a[href="/"] h1').classes()).toEqual(
      expect.arrayContaining(['text-base', 'font-semibold', 'text-black'])
    )
    expect(wrapper.find('header h1').exists()).toBe(false)
    await wrapper.get('button[aria-label="收起菜单"]').trigger('click')
    const expandButton = wrapper.find('button[aria-label="展开菜单"]')
    expect(expandButton.exists()).toBe(true)
    expect(expandButton.element.parentElement?.classList.contains('justify-start')).toBe(true)
    expect(expandButton.classes()).toContain('ml-0')
    expect(wrapper.get('.sidebar-shell').classes()).toContain('sidebar-shell--collapsed')
    expect(wrapper.find('header button[aria-label="展开菜单"]').exists()).toBe(true)
  })

  it('hides duplicate mailbox headings but keeps titles on other workspace pages', async () => {
    const { wrapper, router } = await createWorkbench('/user/mailboxes/hosted')
    expect(wrapper.find('header h1').exists()).toBe(false)
    await router.push('/user/domains')
    await flushPromises()
    expect(wrapper.find('header h1').exists()).toBe(false)
    await router.push('/user/automation/workflows')
    await flushPromises()
    expect(wrapper.get('header h1').text()).toBe('userLayout.automation')
  })

  it.each([
    ['wechat', '/user/mailboxes/system'],
    ['password', '/user/mailboxes/hosted'],
    ['google', '/user/mailboxes/external'],
    ['guest', '/workspace']
  ])('shows the public links where the mobile menu ends for %s', async (provider, path) => {
    userStoreState.isAuthenticated = provider !== 'guest'
    userStoreState.user = provider === 'guest' ? null : {
      ...userStoreState.user, auth_provider: provider,
      email: provider === 'wechat' ? null : 'user@example.com'
    }
    const { wrapper } = await createWorkbench(path)
    const header = wrapper.get('header')
    expect(header.get('button[aria-label="展开菜单"]').classes()).toContain('md:hidden')
    const nav = header.get('nav')
    expect(nav.classes()).toEqual(expect.arrayContaining(['hidden', 'md:flex']))
    expect(nav.findAll('a').map(link => link.attributes('href'))).toEqual(['/open-platform', '/download', '/about'])
    expect(header.get('a[aria-current="page"]').attributes('href')).toBe(provider === 'guest' ? '/workspace' : '/user')
  })

  it('keeps the desktop header and its mobile menu free of the download link', async () => {
    isTauri.mockReturnValue(true)
    const { wrapper } = await createWorkbench('/user/automation/workflows')
    await wrapper.get('header button[aria-label="展开菜单"]').trigger('click')
    for (const area of [wrapper.get('header'), wrapper.get('[role="dialog"]')]) {
      expect(area.find('a[href="/download"]').exists()).toBe(false)
      expect(area.find('nav a[href="/"]').exists()).toBe(false)
      expect(area.find('a[href="/open-platform"]').exists()).toBe(true)
      expect(area.find('a[href="/about"]').exists()).toBe(true)
    }
  })

  it('keeps the workspace home link accessible in both header layouts', async () => {
    const { wrapper } = await createWorkbench('/user/automation/workflows')
    expect(wrapper.get('a[href="/user"][aria-current="page"] span.hidden').text()).toBe('pageHeader.workspace')
    expect(wrapper.get('a[href="/user"][aria-current="page"]').attributes('aria-label')).toBe('pageHeader.workspace')
    expect(wrapper.find('a[href="/user"][aria-current="page"] svg.md\\:hidden').exists()).toBe(true)
    expect(wrapper.find('a[href="/market"]').exists()).toBe(false)
  })

  it('uses the same mobile drawer for workspace and public links', async () => {
    const { wrapper } = await createWorkbench('/user/mailboxes/external')
    await wrapper.get('header button[aria-label="展开菜单"]').trigger('click')
    const drawer = wrapper.get('[role="dialog"]')
    expect(drawer.find('a[href="/user/mailboxes/external"]').exists()).toBe(true)
    expect(drawer.find('a[href="/market"]').exists()).toBe(false)
    expect(drawer.find('nav a[href="/"]').exists()).toBe(false)
    for (const path of ['/open-platform', '/download', '/about']) {
      expect(drawer.find(`a[href="${path}"]`).exists()).toBe(true)
    }

    await drawer.get('button[aria-label="pageHeader.closeNavigationMenu"]').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('keeps the workspace entry in place while moving between workspace pages', async () => {
    const { wrapper, router } = await createWorkbench('/user/mailboxes/external')
    await router.push('/user/automation/workflows')
    await flushPromises()
    expect(wrapper.get('a[href="/user"][aria-current="page"] span.hidden').text()).toBe('pageHeader.workspace')
  })

  it('shows personal workflows under automation', async () => {
    const { wrapper } = await createWorkbench('/user/automation/workflows')
    expect(wrapper.get('a[href="/user/automation/workflows"]').text()).toBe('userLayout.automation')
    expect(wrapper.find('a[href="/user/automation/triggers"]').exists()).toBe(false)
    expect(wrapper.findAll('button').some(button => button.text() === 'userLayout.automation')).toBe(false)
    expect(wrapper.find('a[href="/user/automation/browser-workflows"]').exists()).toBe(false)
    const account = wrapper
      .findAll('button')
      .find((button) => button.text() === 'workspace.account')!
    await account.trigger('click')
    expect(wrapper.find('a[href="/user/resource-orders"]').exists()).toBe(false)
    expect(wrapper.find('a[href="/user/finance"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/user/earnings"]').exists()).toBe(false)
    expect(wrapper.find('a[href="/user/purchases"]').exists()).toBe(false)
  })

  it('keeps compose separate from folder tabs while preserving the original route and parent menu', async () => {
    const { wrapper, router } = await createWorkbench('/user/external-bulk-send')
    expect(wrapper.find('a[href="/user/mailboxes/external"]').classes()).toContain(
      'text-primary-700'
    )
    const tools = wrapper.get('nav[aria-label="workspace.mailboxTools"]')
    expect(tools.find('a[aria-current="page"]').exists()).toBe(false)
    expect(tools.find('a[href="/user/external-bulk-send"]').exists()).toBe(false)
    expect(wrapper.get('a[href="/user/external-bulk-send"]').attributes('aria-current')).toBe('page')
    expect(tools.findAll('a').map(item => item.text())).toEqual(['mail.inbox','userLayout.outbox','mailSpam.title','mailTrash.title'])
    await router.push('/user/mailboxes/external')
    await flushPromises()
    expect(tools.get('a[aria-current="page"]').text()).toBe('mail.inbox')
  })

  it('keeps share management in the mailbox section', async () => {
    const { wrapper, router } = await createWorkbench('/user/mailboxes/external')
    const entry = wrapper.get('a[href="/share-links"]')
    expect(entry.text()).toBe('shareMailbox.managedTitle')
    await entry.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/share-links')
    expect(wrapper.get('a[href="/share-links"]').classes()).toContain('text-primary-700')
    expect(wrapper.get('header h1').text()).toBe('shareMailbox.managedTitle')
  })

  it('preserves verification progress while switching to the inbox and back', async () => {
    const { wrapper, router } = await createWorkbench('/user/external-batch-verify')
    await wrapper.get('[data-testid="verification-progress"]').trigger('click')
    await router.push('/user/mailboxes/external')
    await flushPromises()
    expect(wrapper.find('[data-testid="verification-progress"]').exists()).toBe(false)
    await router.push('/user/external-batch-verify')
    await flushPromises()
    expect(wrapper.get('[data-testid="verification-progress"]').text()).toBe('1')
  })

  it('opens the active section when navigating directly to a detail page', async () => {
    userStoreState.user.email_reach_visible = true
    const { wrapper, router } = await createWorkbench('/user/automation/workflows')
    await router.push('/user/email-reach/templates/25/edit')
    await flushPromises()
    expect(wrapper.get('a[href="/user/email-reach/templates"]').classes()).toContain(
      'text-primary-700'
    )
  })

  it('keeps the milk coin account selected for the old transaction URL', async () => {
    const { wrapper } = await createWorkbench('/user/purchases')
    expect(wrapper.get('a[href="/user/finance"]').classes()).toContain('text-primary-700')
  })
})

it.each(['system','external','hosted'])('keeps folder tabs distinct for %s while preserving the mailbox page', async (kind) => {
  const path = `/user/mailboxes/${kind}`
  const { wrapper, router } = await createWorkbench(path)
  const nav = wrapper.get('nav[aria-label="workspace.mailboxTools"]')
  expect(nav.get('a[aria-current="page"]').text()).toBe('mail.inbox')
  await nav.get(`a[href="${path}?folder=spam"]`).trigger('click'); await flushPromises()
  expect(nav.get('a[aria-current="page"]').text()).toBe('mailSpam.title')
  await nav.get(`a[href="${path}?folder=trash"]`).trigger('click'); await flushPromises()
  expect(nav.get('a[aria-current="page"]').text()).toBe('mailTrash.title')
  expect(router.currentRoute.value.path).toBe(path)
  await nav.get(`a[href="${path}"]`).trigger('click'); await flushPromises()
  expect(router.currentRoute.value.query.folder).toBeUndefined()
})
it('keeps guest temporary folders on the public workspace', async () => {
  userStoreState.isAuthenticated = false
  userStoreState.user = { email: '' }
  const { wrapper, router } = await createWorkbench('/workspace')
  const nav = wrapper.get('nav[aria-label="workspace.mailboxTools"]')
  expect(nav.get('a[aria-current="page"]').text()).toBe('mail.inbox')
  await nav.get('a[href="/workspace?folder=trash"]').trigger('click'); await flushPromises()
  expect(router.currentRoute.value.path).toBe('/workspace')
  expect(nav.get('a[aria-current="page"]').text()).toBe('mailTrash.title')
})

it('keeps mailbox tools in a keyboard-accessible dropdown and closes it after navigation', async () => {
  const { wrapper, router } = await createWorkbench('/user/mailboxes/external')
  const trigger = wrapper.findAll('button').find(button => button.text() === 'workspace.mailboxTools')!
  expect(trigger.attributes('aria-expanded')).toBe('false')
  expect(wrapper.find('[role="menu"]').exists()).toBe(false)
  await trigger.trigger('keydown', { key: 'ArrowDown' }); await flushPromises()
  const menu = wrapper.get('[role="menu"]')
  const items = menu.findAll('[role="menuitem"]')
  expect(items.map(item => item.text())).toEqual(['userLayout.batchVerify','userLayout.proxyManagement'])
  expect(document.activeElement).toBe(items[0].element)
  await items[0].trigger('keydown', { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items[1].element)
  await items[1].trigger('keydown', { key: 'Escape' }); await flushPromises()
  expect(wrapper.find('[role="menu"]').exists()).toBe(false)
  expect(document.activeElement).toBe(trigger.element)
  await trigger.trigger('click'); await flushPromises()
  await wrapper.get('[role="menuitem"][href="/user/external-batch-verify"]').trigger('click'); await flushPromises()
  expect(router.currentRoute.value.path).toBe('/user/external-batch-verify')
  expect(wrapper.find('[role="menu"]').exists()).toBe(false)
  expect(trigger.classes()).toContain('text-primary-700')
  expect(wrapper.get('a[href="/user/mailboxes/external"]').classes()).toContain('text-primary-700')
  await trigger.trigger('click'); await flushPromises()
  expect(wrapper.get('[role="menuitem"][aria-current="page"]').text()).toBe('userLayout.batchVerify')
  await wrapper.get('[role="menuitem"][href="/user/external-proxy-management"]').trigger('click'); await flushPromises()
  expect(router.currentRoute.value.path).toBe('/user/external-proxy-management')
})

it('closes mailbox tools on an outside pointer, focus change, and route change', async () => {
  const { wrapper, router } = await createWorkbench('/user/mailboxes/external')
  const trigger = wrapper.findAll('button').find(button => button.text() === 'workspace.mailboxTools')!
  await trigger.trigger('click'); await flushPromises()
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); await flushPromises()
  expect(trigger.attributes('aria-expanded')).toBe('false')
  await trigger.trigger('keydown', { key: 'ArrowUp' }); await flushPromises()
  expect(document.activeElement).toBe(wrapper.get('[role="menuitem"][href="/user/external-proxy-management"]').element)
  const outside = wrapper.get('a[href="/about"]').element as HTMLAnchorElement
  outside.focus(); await flushPromises()
  expect(trigger.attributes('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(outside)
  await trigger.trigger('click'); await flushPromises()
  await router.push('/user/external-outbox'); await flushPromises()
  expect(trigger.attributes('aria-expanded')).toBe('false')
  expect(wrapper.get('nav[aria-label="workspace.mailboxTools"] a[aria-current="page"]').text()).toBe('userLayout.outbox')
})

it.each(['/workspace','/user/mailboxes/system','/user/mailboxes/hosted','/user/domains'])('keeps third-party compose and tools out of %s', async (path) => {
  const { wrapper } = await createWorkbench(path)
  expect(wrapper.find('a[href="/user/external-bulk-send"]').exists()).toBe(false)
  expect(wrapper.findAll('button').some(button => button.text() === 'workspace.mailboxTools')).toBe(false)
})
