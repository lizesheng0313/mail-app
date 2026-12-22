import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import vue from '@vitejs/plugin-vue'
import { createServer } from 'vite'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'

const html = readFileSync('dist/index.html', 'utf8')
const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'))
const sitemap = readFileSync('dist/sitemap.xml', 'utf8')
const styles = manifest['src/views/portal/landing/index.vue'].css
if (!styles?.length) throw new Error('Missing landing page styles')

// Render the same public component as the SPA, without starting stores or making requests.
const server = await createServer({
  configFile: false,
  plugins: [vue()],
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom'
})

try {
  const { default: LandingView } = await server.ssrLoadModule('/src/views/portal/landing/LandingView.vue')
  const { topics, samples, topicSeo } = await server.ssrLoadModule('/src/views/portal/landing/content.ts')
  const titles = new Set()
  for (const [topic, page] of Object.entries(topics)) {
    const seo = topicSeo(topic)
    const canonical = 'https://zjkdongao.cn' + seo.canonicalPath
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: LandingView }]
    })
    const app = createSSRApp(LandingView, { topic, signedIn: false })
    app.use(router)
    await router.push(seo.canonicalPath)
    await router.isReady()

    const dom = new JSDOM(html)
    const doc = dom.window.document
    doc.querySelector('noscript')?.remove()
    doc.querySelector('#app').innerHTML = await renderToString(app)
    const homepage = topic === 'mail-client'
    if (homepage) {
      doc.querySelector('.mail-landing').setAttribute('data-static-home', '')
      const style = doc.createElement('style')
      style.textContent = 'html[data-skip-home] [data-static-home]{display:none}'
      doc.head.append(style)
    }
    doc.title = seo.title
    doc.querySelector('link[rel=canonical]').href = canonical
    doc.querySelector('meta[property="og:url"]').content = canonical
    doc.querySelector('meta[name=keywords]').content = seo.keywords
    doc.querySelector('meta[name=description]').content = seo.description
    for (const key of ['title', 'description']) {
      doc.querySelector('meta[property="og:' + key + '"]').content = seo[key]
      doc.querySelector('meta[name="twitter:' + key + '"]').content = seo[key]
    }
    for (const file of styles) {
      const link = doc.createElement('link')
      link.rel = 'stylesheet'
      link.crossOrigin = ''
      link.href = '/' + file
      doc.head.append(link)
    }

    if (!sitemap.includes('<loc>' + canonical + '</loc>') || titles.has(doc.title) ||
        (homepage && seo.canonicalPath !== '/') ||
        doc.querySelector('.landing-brand')?.getAttribute('href') !== '/' ||
        doc.querySelector('.landing-workspace')?.getAttribute('href') !== '/workspace' ||
        !doc.querySelector('h1')?.textContent.includes(page.focus) || !seo.description ||
        doc.querySelector('.landing-action')?.getAttribute('href') !== samples[page.example].target ||
        doc.querySelectorAll('nav[aria-label="产品专题"] a').length !== Object.keys(topics).length - 1) {
      throw new Error('Invalid landing page: ' + topic)
    }
    titles.add(doc.title)
    mkdirSync('dist/' + topic, { recursive: true })
    const output = dom.serialize()
    writeFileSync('dist/' + topic + '/index.html', output)
    if (homepage) writeFileSync('dist/index.html', output)
    dom.window.close()
  }
  console.log('Rendered and checked ' + titles.size + ' landing pages.')
} finally {
  await server.close()
}
