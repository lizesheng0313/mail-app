import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'
import { resolveRouteSeo } from '@/seo'
import { usePageTracking } from '@/composables/usePageTracking'
import { landingSource } from './source'
import { samples, topics, topicUrl, type Topic } from './content'
import LandingView from './LandingView.vue'

const track = vi.hoisted(() => vi.fn())
vi.mock('@/api/pageView', () => ({ postPageView: track }))

async function render(topic: Topic = 'mail-client', signedIn = false) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: LandingView }]
  })
  await router.push(topicUrl(topic))
  return mount(LandingView, { props: { topic, signedIn }, global: { plugins: [router] } })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('产品入口', () => {
  it('defers workspace preparation until idle and cancels it when leaving', async () => {
    const preload = vi.fn()
    const idle = vi.fn().mockReturnValue(2)
    const cancel = vi.fn()
    vi.stubGlobal('requestIdleCallback', idle)
    vi.stubGlobal('cancelIdleCallback', cancel)
    document.addEventListener('mail:preload-workspace', preload)
    try {
      const view = await render()
      expect(preload).not.toHaveBeenCalled()
      idle.mock.calls[0][0]()
      expect(preload).toHaveBeenCalledOnce()
      view.unmount()
      expect(cancel).toHaveBeenCalledWith(2)
    } finally { document.removeEventListener('mail:preload-workspace', preload) }
  })

  it.each([{ saveData: true }, { effectiveType: '2g' }, { effectiveType: '3g' }])(
    'skips speculative downloads on a limited connection %j', async connection => {
      const preload = vi.fn()
      vi.stubGlobal('navigator', { connection })
      vi.useFakeTimers()
      document.addEventListener('mail:preload-workspace', preload)
      const view = await render()
      try {
        vi.advanceTimersByTime(3000)
        expect(preload).not.toHaveBeenCalled()
        await view.get('.landing-workspace').trigger('focus')
        expect(preload).toHaveBeenCalledOnce()
      } finally {
        view.unmount()
        document.removeEventListener('mail:preload-workspace', preload)
      }
    })
  it('switches inboxes, clears open mail and links to the corresponding service', async () => {
    const view = await render()
    const cards = view.findAll('.landing-choices button')
    expect(cards.map(item => item.get('strong').text())).toEqual(['临时邮箱', '域名邮箱', '第三方邮箱'])
    for (const [index, path] of ['/workspace', '/user/domains', '/user/mailboxes/external'].entries()) {
      await cards[index].trigger('click')
      expect(view.get('.landing-action').attributes('href')).toBe(path)
      expect(view.findAll('[aria-pressed="true"]')).toHaveLength(1)
      const first = view.get('.landing-row button')
      expect(first.attributes('aria-expanded')).toBe('false')
      await first.trigger('click')
      expect(first.attributes('aria-expanded')).toBe('true')
    }
    expect(view.get('.landing-workspace').attributes('href')).toBe('/workspace')
    expect(view.get('.landing-brand').attributes('href')).toBe('/')
    expect(view.findAll('footer nav[aria-label="产品专题"] a')).toHaveLength(7)
    view.unmount()
  })

  it.each(Object.keys(topics) as Topic[])('renders %s with a matching action and fixed share link', async topic => {
    const view = await render(topic, true)
    const page = topics[topic]
    expect(view.get('h1').text()).toContain(page.focus)
    expect(view.find('svg [fill^="#"], svg [stroke^="#"]').exists()).toBe(false)
    expect(view.get('.landing-workspace').attributes('href')).toBe('/user')
    expect(view.get('.landing-action').attributes('href')).toBe(samples[page.example].target)
    const writeText = vi.fn().mockRejectedValueOnce(new Error())
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await view.get('.landing-share').trigger('click')
    await flushPromises()
    const url = 'https://zjkdongao.cn' + (topic === 'mail-client' ? '/' : '/' + topic + '/') + '?utm_source=share'
    expect(view.get<HTMLInputElement>('input').element.value).toBe(url)
    await view.get('.landing-share').trigger('click')
    expect(writeText).toHaveBeenCalledWith(url)
    expect(view.text()).toContain('链接已复制')
    view.unmount()
  })
})

describe('渠道统计', () => {
  it('only uses known sources and exact domains or subdomains', () => {
    expect(landingSource(' WeChat ', '', false)).toBe('wechat')
    expect(landingSource('constructor', '', false)).toBe('direct')
    expect(landingSource(['wechat'], 'https://www.baidu.com/s?wd=test', false)).toBe('baidu')
    expect(landingSource(null, 'https://fakebaidu.com', false)).toBe('other')
    expect(landingSource('secret', 'https://bing.com.example/', false)).toBe('other')
    expect(landingSource(null, 'https://google.com/', true)).toBe('internal')
    expect(landingSource(null, location.origin + '/a', false)).toBe('internal')
    expect(landingSource(null, 'https://linux.do/t/123', false)).toBe('linuxdo')
  })

  it('records a single immediate web view without raw query parameters or referrer', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/', component: LandingView, meta: { landingSource: 'wechat' } },
      { path: '/:topic/', component: LandingView, meta: { landingSource: 'partner' } }
    ] })
    await router.push('/temp-mail/?utm_source=partner&debug=private')
    const view = mount(defineComponent({ setup() { usePageTracking() }, template: '<div />' }), { global: { plugins: [router] } })
    expect(track).toHaveBeenCalledOnce()
    expect(track.mock.calls[0][0]).toMatchObject({ page: '/temp-mail/', landing_source: 'partner', client_platform: 'web' })
    expect(JSON.stringify(track.mock.calls)).not.toContain('private')
    await router.push('/163/')
    expect(track).toHaveBeenCalledTimes(2)
    expect(track.mock.calls[1][0].session_id).toBe(track.mock.calls[0][0].session_id)
    await router.push('/?utm_source=wechat')
    expect(track.mock.calls[2][0]).toMatchObject({ page: '/', landing_source: 'wechat' })
    const seo = resolveRouteSeo(router.currentRoute.value)
    expect(seo.robots).toBe('index, follow')
    view.unmount()
  })
})
