import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from 'vue-i18n'
import zhCN from '@/i18n/messages/zh-CN'

const auth = vi.hoisted(() => ({
  isAuthenticated: false,
  user: null as { id: number; is_admin?: boolean } | null,
  checkAuth: vi.fn()
}))

vi.mock('@/stores/user', () => ({ useUserStore: () => auth }))

import router from './index'
import { resolveRouteSeo } from '@/seo'
import { samples, topics } from '@/views/portal/landing/content'

beforeEach(async () => {
  auth.isAuthenticated = false
  auth.user = null
  auth.checkAuth.mockClear()
  await router.replace('/')
})

describe('product entry routes', () => {
  it('keeps existing translated titles, canonical paths and login restrictions', () => {
    const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })
    for (const [path, key] of [
      ['/', 'dashboard'], ['/login', 'login'], ['/download', 'download'], ['/about', 'about'],
      ['/privacy-policy', 'privacyPolicy'], ['/terms-of-service', 'termsOfService'], ['/open-platform/api', 'openPlatform']
    ] as const) {
      const seo = resolveRouteSeo(router.resolve(path), i18n)
      expect(seo).toMatchObject(zhCN.seo.routes[key])
      expect(seo.canonicalPath).toBe(key === 'openPlatform' ? '/open-platform' : path)
      expect(seo.robots).toBe(key === 'login' ? 'noindex, nofollow' : 'index, follow')
    }
  })

  it.each(Object.entries(topics))('opens %s publicly and preserves its action through login', async (slug, page) => {
    for (const ending of ['', '/', '/index.html']) {
      await router.push('/' + slug + ending + '?utm_source=wechat')
      const route = router.currentRoute.value
      expect(route.name).toBe('mail-landing')
      expect(route.meta.landingSource).toBe('wechat')
      expect(resolveRouteSeo(route)).toMatchObject({ title: page.seo, canonicalPath: '/' + slug + '/', lang: 'zh-CN' })
    }
    const path = samples[page.example].target
    await router.push(path)
    if (page.example === 'temp-mail') {
      expect(router.currentRoute.value.path).toBe('/')
    } else {
      expect(router.currentRoute.value.path).toBe('/login')
      expect(router.currentRoute.value.query.redirect).toBe(path)
      auth.isAuthenticated = true
      auth.user = { id: 1 }
      await router.push(path)
      expect(router.currentRoute.value.path).toBe(path)
    }
    expect(router.currentRoute.value.meta.landingSource).toBeUndefined()
  })
})

describe('monitoring routes', () => {
  it('redirects old third-party monitoring bookmarks to the admin business dashboard', async () => {
    auth.isAuthenticated = true
    auth.user = { id: 1, is_admin: true }
    await router.push('/admin/monitoring/external-mailboxes')
    expect(router.currentRoute.value.path).toBe('/admin/monitoring/business')
    expect(router.currentRoute.value.meta.monitoringSection).toBe('business')
    expect(router.currentRoute.value.meta.requiresAdmin).toBe(true)
  })

  it('keeps the old bookmark inaccessible to non-admin accounts', async () => {
    auth.isAuthenticated = true
    auth.user = { id: 1 }
    await router.push('/admin/monitoring/external-mailboxes')
    expect(router.currentRoute.value.path).toBe('/')
  })
})

describe('mailbox entry routes', () => {
  it('removes independent browser workflows and plugin store routes', () => {
    const paths = router.getRoutes().map((route) => route.path)
    expect(paths.some((path) => path.includes('browser-workflow'))).toBe(false)
    expect(paths.some((path) => path.includes('plugin-store') || path.endsWith('/plugins/store'))).toBe(false)
    expect(paths).toContain('/user/automation/workflows')
    expect(paths.some((path) => path.includes('/plugins'))).toBe(false)
  })
  it.each(['/automation', '/automation/triggers', '/automation/workflows', '/user/automation', '/user/automation/triggers'])(
    'redirects the previous automation entry %s to workflows', async path => {
      auth.isAuthenticated = true
      auth.user = { id: 1 }
      await router.push(path)
      expect(router.currentRoute.value.path).toBe('/user/automation/workflows')
    }
  )

  it('keeps the temporary mailbox public for guests', async () => {
    expect(router.currentRoute.value.path).toBe('/')
    expect(router.currentRoute.value.meta.mailboxType).toBe('system')
    expect(router.currentRoute.value.meta.requiresAuth).not.toBe(true)

    await router.push('/user/mailboxes/system')
    expect(router.currentRoute.value.path).toBe('/')

    await router.push('/?mailbox=system')
    expect(router.currentRoute.value.fullPath).toBe('/')
  })

  it('opens share management as a public workspace page', async () => {
    await router.push('/share-links')
    expect(router.currentRoute.value.path).toBe('/share-links')
    expect(router.currentRoute.value.meta.requiresAuth).not.toBe(true)
  })

  it.each(['hosted', 'external'])('asks guests to log in for %s, then returns to that mailbox', async (type) => {
    await router.push(`/user/mailboxes/${type}`)
    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query.redirect).toBe(`/user/mailboxes/${type}`)

    auth.isAuthenticated = true
    auth.user = { id: 1 }
    await router.push(String(router.currentRoute.value.query.redirect))
    expect(router.currentRoute.value.path).toBe(`/user/mailboxes/${type}`)
  })

  it.each(['hosted', 'external'])('preserves old %s mailbox links through login', async (type) => {
    await router.push(`/?mailbox=${type}`)
    expect(router.currentRoute.value.path).toBe('/login')
    expect(router.currentRoute.value.query.redirect).toBe(`/user/mailboxes/${type}`)
  })
})
