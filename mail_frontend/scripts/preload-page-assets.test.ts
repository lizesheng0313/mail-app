import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPagePreloadScript } from './preload-page-assets.mjs'

const manifest = {
  'index.html': { file: 'assets/app.js', imports: ['shared'], css: ['assets/app.css'] },
  shared: { file: 'assets/shared.js' },
  list: { file: 'assets/list.js', imports: ['shared'] },
  dialog: { file: 'assets/dialog.js' },
  'src/views/portal/landing/index.vue': { file: 'assets/landing.js', css: ['assets/landing.css'] },
  'src/views/portal/home/index.vue': { file: 'assets/home.js', imports: ['list'], dynamicImports: ['dialog'], css: ['assets/home.css'] },
  'src/layouts/UserLayout.vue': { file: 'assets/layout.js', imports: ['list'] },
  'src/views/portal/login/index.vue': { file: 'assets/login.js' },
  'src/views/portal/share/index.vue': { file: 'assets/share.js' }
}

beforeEach(() => {
  document.head.innerHTML = '<script type="module" src="/assets/app.js"></script>'
})

const start = (pathname: string) => {
  new Function('document', 'location', createPagePreloadScript(manifest))(
    document, new URL(pathname, 'https://example.test')
  )
}
const entryLoaded = () => document.querySelector('script')!.dispatchEvent(new Event('load'))
const scripts = () => [...document.querySelectorAll('link[rel="modulepreload"]')].map(link => link.getAttribute('href'))
const prepareWorkspace = () => document.dispatchEvent(new Event('mail:preload-workspace'))
afterEach(() => { prepareWorkspace() })

describe('initial page resource discovery', () => {
  it('warms only static workspace dependencies once, without applying styles or executing scripts', () => {
    start('/')
    entryLoaded()
    expect(scripts()).toEqual(['/assets/landing.js'])
    prepareWorkspace()
    prepareWorkspace()
    expect(scripts()).toEqual(['/assets/landing.js', '/assets/home.js', '/assets/list.js', '/assets/layout.js'])
    expect(document.head.querySelectorAll('script')).toHaveLength(1)
    expect(document.head.querySelector('link[rel="stylesheet"]')).toBeNull()
    const style = document.head.querySelector<HTMLLinkElement>('link[href="/assets/home.css"]')!
    expect(style.getAttribute('as')).toBe('style')
    expect(style.fetchPriority).toBe('low')
    style.dispatchEvent(new Event('error'))
    expect(style.isConnected).toBe(false)
  })

  it.each(['/', '/?utm_source=wechat', '/index.html', '/mail-client/'])('preloads the brand homepage at %s', path => {
    start(path)
    expect(document.documentElement.hasAttribute('data-skip-home')).toBe(false)
    entryLoaded()
    expect(scripts()).toEqual(['/assets/landing.js'])
  })

  it.each(['/workspace', '/?folder=trash', '/?mailbox=system'])('preloads only the mailbox dependencies on %s', path => {
    start(path)
    expect(document.documentElement.hasAttribute('data-skip-home')).toBe(true)
    expect(scripts()).toEqual([])
    expect(document.querySelector('link[as="style"]')?.getAttribute('href')).toBe('/assets/home.css')
    entryLoaded()
    expect(scripts()).toEqual(['/assets/home.js', '/assets/list.js', '/assets/layout.js'])
    entryLoaded()
    expect(scripts()).toHaveLength(3)
  })

  it.each([
    ['/login?redirect=/user', '/assets/login.js'],
    ['/share/public-token/', '/assets/share.js']
  ])('preloads the current route without fetching other pages: %s', (pathname, expected) => {
    start(pathname)
    expect(document.documentElement.hasAttribute('data-skip-home')).toBe(true)
    entryLoaded()
    expect(scripts()).toEqual([expected])
  })

  it('leaves other routes to the router', () => {
    start('/user/settings')
    entryLoaded()
    expect(scripts()).toEqual([])
  })
})
