'use strict'

// One private, visible window per workflow scope. Only named actions cross the IPC boundary.
const { chromium } = require('./driver/package')
const { createHash, randomInt } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { lookup } = require('node:dns/promises')
const { readFile, stat } = require('node:fs/promises')
const { BlockList, isIP } = require('node:net')
const { createInterface } = require('node:readline')
const { setTimeout: delay } = require('node:timers/promises')

const MAX_TABS = 8
const MAX_DOWNLOAD = 10 * 1024 * 1024
const KEYS = new Set(['Enter', 'Tab', 'Shift+Tab', 'Escape', 'Space', 'Backspace', 'Delete',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown',
  'Shift+Enter', 'ControlOrMeta+A', 'ControlOrMeta+Enter'])

class ActionError extends Error {}
function check(condition, message) {
  if (!condition) throw new ActionError(message)
}

function defaultChannel() {
  const command = (name, args) => execFileSync(name, args, {
    encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']
  }).trim().toLowerCase()
  let id = ''
  try {
    if (process.platform === 'darwin') {
      id = command('/usr/bin/osascript', ['-l', 'JavaScript', '-e',
        'ObjC.import("AppKit"); const a=$.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.URLWithString("https://example.com/")); $.NSBundle.bundleWithURL(a).bundleIdentifier.js'])
    } else if (process.platform === 'win32') {
      id = command(process.env.SystemRoot + '\\System32\\reg.exe', ['query',
        'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId']).split(/\s+/).pop()
    } else {
      id = command('/usr/bin/xdg-settings', ['get', 'default-web-browser'])
    }
  } catch { throw new ActionError('无法识别系统默认浏览器') }
  if (['com.google.chrome', 'google-chrome.desktop', 'chromehtml'].includes(id) || id.startsWith('chromehtml.')) return 'chrome'
  if (['com.microsoft.edgemac', 'microsoft-edge.desktop', 'msedgehtm'].includes(id)) return 'msedge'
  throw new ActionError('当前默认浏览器暂不支持，支持 Chrome 和 Edge')
}

const blocked = new BlockList()
for (const [address, bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',3]]) {
  blocked.addSubnet(address, bits)
}
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')
function webUrl(value) {
  let url
  try { url = new URL(value) } catch { throw new ActionError('网页地址无效') }
  check(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password, '仅支持 HTTP 和 HTTPS 网页')
  return url
}
async function allowed(url) {
  const host = webUrl(url).hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
  return addresses.length > 0 && addresses.every(({ address }) => isIP(address) === 4
    ? !blocked.check(address) : globalV6.check(address, 'ipv6'))
}

function lines(value) {
  if (!value) return []
  if (typeof value === 'string') value = value.split(/\r?\n/)
  check(Array.isArray(value) && value.length <= 256 && value.every(v => typeof v === 'string'), '列表格式无效')
  return value.map(v => v.trim()).filter(Boolean)
}

function dimensions(p) {
  const width = p.viewport_width ?? 1280, height = p.viewport_height ?? 720
  check(Number.isInteger(width) && width >= 320 && width <= 3840 &&
    Number.isInteger(height) && height >= 320 && height <= 2160, '浏览器窗口尺寸无效')
  return { width, height }
}

async function createSession(channel, headless = false, options = {}) {
  const size = dimensions(options)
  const browser = await chromium.launch({ channel, headless, chromiumSandbox: true, timeout: 20000,
    args: ['--window-size=' + size.width + ',' + size.height] })
  try {
    const inspect = options.inspectionOrigin
    const context = await browser.newContext({ acceptDownloads: !inspect, serviceWorkers: 'block', viewport: size })
    const replacements = new Map()
    const session = { browser, context, replacements, channel, inspect, size, timeout: 15000,
      tabs: [], history: [], frames: [], pendingDownload: null }
    context.setDefaultTimeout(session.timeout)
    context.on('page', page => {
      if (session.tabs.length >= (inspect ? 1 : MAX_TABS)) {
        void page.close().catch(() => {})
        return
      }
      session.tabs.push(page)
      page.once('close', () => {
        session.tabs = session.tabs.filter(tab => tab !== page)
        session.history = session.history.filter(tab => tab !== page)
      })
      page.on('framenavigated', frame => {
        if (page === session.page && frame === page.mainFrame()) session.frames = []
      })
      page.on('download', download => {
        const pending = session.pendingDownload
        if (!pending || page !== pending.page || pending.download) {
          void discardDownload(download)
          return
        }
        pending.download = download
        pending.resolve(download)
      })
    })
    await context.route('**/*', async route => {
      try {
        const request = route.request()
        const url = request.url()
        if (inspect) {
          const target = webUrl(url)
          if (request.method() !== 'GET' || !['', '80', '443'].includes(target.port) ||
              (request.isNavigationRequest() && target.origin !== inspect) || !await allowed(url)) {
            return await route.abort()
          }
          const response = await route.fetch({ maxRedirects: 0, timeout: 12000 })
          try {
            if (response.status() >= 300 && response.status() < 400) return await route.abort()
            return await route.fulfill({ response })
          } finally { await response.dispose() }
        }
        const replacement = !request.isNavigationRequest() && replacements.get(url)
        if (await allowed(url) && (!replacement || await allowed(replacement))) {
          return await route.continue(replacement ? { url: replacement } : {})
        }
      } catch { /* Block unresolvable or non-web targets. */ }
      await route.abort().catch(() => {})
    })
    await context.routeWebSocket('**/*', async socket => {
      if (inspect) return socket.close()
      const dest = socket.url().replace(/^ws/, 'http')
      if (await allowed(dest).catch(() => false)) socket.connectToServer()
      else await socket.close()
    })
    session.page = await context.newPage()
    session.history.push(session.page)
    return session
  } catch (error) { await browser.close(); throw error }
}

async function selectTab(session, page) {
  check(session.tabs.includes(page) && !page.isClosed(), '标签页已关闭')
  await page.bringToFront()
  const size = page.viewportSize()
  if (size?.width !== session.size.width || size?.height !== session.size.height) await page.setViewportSize(session.size)
  session.page = page
  session.history = [...session.history.filter(tab => tab !== page), page]
  session.frames = []
  return { tab_index: session.tabs.indexOf(page) + 1, tab_count: session.tabs.length }
}

async function switchTab(session, index) {
  check(index === undefined || (Number.isInteger(index) && index >= 1 && index <= MAX_TABS), '标签页序号无效')
  const target = () => index === undefined ? session.tabs.at(-1) : session.tabs[index - 1]
  const before = session.beforeInteraction
  session.beforeInteraction = null
  if (!target() || (index === undefined && target() === before)) {
    // A target=_blank click may complete before the popup is reported.
    await session.context.waitForEvent('page', {
      predicate: () => Boolean(target()) && (index !== undefined || target() !== before), timeout: session.timeout
    })
  }
  return selectTab(session, target())
}

async function discardDownload(download) {
  await download.cancel().catch(() => {})
  await download.delete().catch(() => {})
}

async function downloadFile(session, target) {
  await target.click({ trial: true })
  const pending = { page: session.page }
  const arrival = new Promise(resolve => { pending.resolve = resolve })
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ActionError('文件下载超时')), session.timeout)
  })
  try {
    // Arm only for this click. Unrelated tabs and subsequent downloads are discarded.
    session.pendingDownload = pending
    const [download] = await Promise.race([Promise.all([arrival, target.click()]), deadline])
    const filename = download.suggestedFilename()
    check(filename && filename.length <= 255 && !/[/\\:\0-\x1f]/.test(filename), '下载文件名无效')
    const path = await Promise.race([download.path(), deadline])
    const { size } = await stat(path)
    check(size > 0 && size <= MAX_DOWNLOAD, '下载文件为空或超过 10 MB')
    const data = await readFile(path)
    check(data.length === size, '下载文件大小不一致')
    return { download: { filename, size, content_base64: data.toString('base64'),
      sha256: createHash('sha256').update(data).digest('hex') } }
  } finally {
    clearTimeout(timer)
    session.pendingDownload = null
    if (pending.download) await discardDownload(pending.download)
  }
}

// This routine runs inside the temporary inspection page. Never copy values,
// arbitrary attributes, links, HTML or text outside the visible control label.
function visibleControls() {
  const sensitive = /pass(word|code)?|secret|token|one.time|otp|captcha|credit|card.number|cc-|cvc|cvv|密码|口令|验证码|安全码|密钥|银行卡/i
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 60)
  const controls = []
  function selector(el) {
    const doc = el.ownerDocument
    const safe = /^[a-zA-Z_][a-zA-Z0-9_-]{0,35}$/
    if (safe.test(el.id) && !/\d{5}|[a-f0-9]{14}/i.test(el.id) && doc.querySelectorAll('#' + el.id).length === 1) return '#' + el.id
    const path = []
    for (let node = el; node && node !== doc.body; node = node.parentElement) {
      if (!/^[a-z][a-z0-9-]*$/.test(node.localName)) return ''
      let index = 1
      for (let other = node.previousElementSibling; other; other = other.previousElementSibling) {
        if (other.localName === node.localName) index++
      }
      path.unshift(node.localName + ':nth-of-type(' + index + ')')
      if (path.length > 18) return ''
    }
    return 'body > ' + path.join(' > ')
  }
  let remaining = 600
  function scan(doc, framePath) {
    const matches = doc.querySelectorAll('button, input, textarea, select, [role="button"], a[href], iframe')
    for (const el of matches) {
      if (controls.length === 50 || remaining-- <= 0) break
      if (!el.getClientRects().length || el.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]') ||
          el.matches(':disabled') || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
      const type = el.type || ''
      if (['hidden','password','file'].includes(type)) continue
      const kind = el.matches('button,[role="button"],input[type="submit"],input[type="button"]') ? 'button'
        : el.matches('a') ? 'link' : ['checkbox', 'radio'].includes(type) ? type : el.localName
      const label = clean(el.getAttribute('aria-label') || el.labels?.[0]?.innerText ||
        (['button', 'link'].includes(kind) ? el.innerText : el.getAttribute('placeholder')))
      if (sensitive.test([el.id, el.name, el.autocomplete, label].join(' ')) ||
          /@|https?:|[0-9]{5}|[A-Za-z0-9_-]{25}/.test(label)) continue
      const locator = selector(el)
      if (!locator || locator.length > 512 || doc.querySelector(locator) !== el) continue
      if (kind === 'iframe') {
        // contentDocument is null for cross-origin or sandboxed frames.
        if (framePath.length < 6 && el.contentDocument?.body) scan(el.contentDocument, [...framePath, locator])
      } else {
        controls.push({ kind, label, selector: locator, ...(framePath.length ? { frame_path: framePath } : {}) })
      }
    }
  }
  scan(document, [])
  return controls
}

async function run(session, action, p) {
  const { page, replacements, context } = session
  check(!session.inspect || action === 'inspect_page', '识别窗口只支持读取页面控件')
  if (action === 'switch_tab') return switchTab(session, p.tab_index)
  check(!page.isClosed(), '当前标签页已关闭')
  session.beforeInteraction = ['click_element', 'click_if_element_exists', 'press_key'].includes(action)
    ? session.tabs.at(-1) : null
  const frame = session.frames.at(-1) || page.mainFrame()
  if (!['exit_frame', 'close_tab', 'open_tab', 'open_browser', 'navigate_to_url'].includes(action)) {
    check(!frame.isDetached(), '内嵌页面已失效')
  }
  const selector = p.selector
  const element = name => {
    check(typeof name === 'string' && name.length > 0 && name.length <= 4096, '网页元素无效')
    return frame.locator(name).first()
  }
  switch (action) {
    case 'inspect_page': {
      const url = webUrl(p.url)
      check(session.inspect === url.origin && !url.search && !url.hash, '识别地址无效')
      const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 20000 })
      check(response?.ok() && webUrl(page.url()).origin === session.inspect, '未能打开指定页面')
      await page.locator('button,input:not([type=hidden]),textarea,select,[role=button],a[href],iframe')
        .first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => {})
      await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {})
      check(webUrl(page.url()).origin === session.inspect, '页面已跳转')
      return { controls: await page.evaluate(visibleControls) }
    }
    case 'replace_page_resource': {
      const source = webUrl(p.original_url)
      const target = webUrl(p.replacement_url)
      check(source.protocol === target.protocol, '资源地址协议不一致')
      replacements.set(source.href, target.href)
      return { message: '已设置页面资源替换' }
    }
    case 'open_browser':
    case 'open_tab':
    case 'navigate_to_url': {
      if (action === 'open_browser') {
        session.size = dimensions(p)
        await page.setViewportSize(session.size)
        const seconds = p.timeout_seconds ?? 15
        check(Number.isInteger(seconds) && seconds > 0 && seconds <= 60, '操作超时范围为 1–60 秒')
        session.timeout = seconds * 1000
        context.setDefaultTimeout(session.timeout)
      }
      session.frames = []
      if (action === 'open_browser' && !p.url) return { browser: session.channel, message: '本地浏览器已打开' }
      const url = webUrl(p.url)
      let tab
      if (action === 'open_tab') {
        check(session.tabs.length < MAX_TABS, '最多同时打开 8 个标签页')
        tab = await selectTab(session, await context.newPage())
      }
      const attempts = Math.max(1, Math.min(p.max_retries || 1, 10))
      for (let i = 1; i <= attempts; i++) {
        try {
          await session.page.goto(url.href, { waitUntil: p.wait_until || 'load', timeout: session.timeout })
          break
        } catch {
          if (i === attempts) throw new ActionError('网页打开失败')
          await delay(Math.max(1, Math.min(p.retry_delay || 2, 30)) * 1000)
        }
      }
      if (tab) return tab
      return { current_url: page.url(), title: await page.title(), wait_until: p.wait_until || 'load' }
    }
    case 'close_tab': {
      check(session.tabs.length > 1, '不能关闭最后一个标签页')
      await page.close()
      return selectTab(session, session.history.at(-1) || session.tabs.at(-1))
    }
    case 'enter_frame': {
      check(session.frames.length < 6, '内嵌页面最多 6 层')
      check(p.timeout === undefined || (Number.isFinite(p.timeout) && p.timeout >= 1 && p.timeout <= 60), '等待超时范围为 1–60 秒')
      const handle = await element(selector).elementHandle({ timeout: p.timeout ? p.timeout * 1000 : session.timeout })
      try {
        const child = await handle.contentFrame()
        check(child && !child.isDetached() && child.parentFrame() === frame, '目标不是有效的内嵌页面')
        session.frames.push(child)
        return { selector, frame_depth: session.frames.length }
      } finally { await handle.dispose() }
    }
    case 'exit_frame': {
      check(p.target === undefined || ['main', 'parent'].includes(p.target), '返回位置无效')
      if (p.target === 'parent') session.frames.pop()
      else session.frames = []
      return { frame_depth: session.frames.length }
    }
    case 'press_key': {
      check(KEYS.has(p.key), '不支持该按键')
      if (selector !== undefined) await element(selector).press(p.key)
      else {
        check(await frame.evaluate(() => document.hasFocus() && !document.activeElement?.matches('iframe,frame')),
          '当前页面没有焦点，请指定目标元素')
        await page.keyboard.press(p.key)
      }
      return { key: p.key }
    }
    case 'download_file':
      return downloadFile(session, element(selector))
    case 'get_element':
      return { selector, ...await element(selector).evaluate(el => ({
        tag_name: el.tagName.toLowerCase(), text: el.textContent || '',
        attributes: Object.fromEntries(Array.from(el.attributes, item => [item.name, item.value])
          .filter(([name]) => !['value','nonce','srcdoc'].includes(name)))
      })) }
    case 'get_text': {
      const text = await element(selector).textContent() || ''
      return { selector, text, result: text }
    }
    case 'click_element': {
      const keys = lines(selector)
      check(keys.length, '缺少点击目标')
      const clicks = []
      const count = Math.min(p.random_count || keys.length, keys.length)
      for (let i = 0; i < count; i++) {
        const key = keys.splice(p.random_count ? randomInt(keys.length) : 0, 1)[0]
        const target = element(key)
        if (p.optional && !await target.isVisible()) continue
        await target.click()
        clicks.push(key)
      }
      return { clicked_count: clicks.length, clicked_selectors: clicks, skipped: !clicks.length }
    }
    case 'input_text': {
      const list = lines(p.text_list)
      const text = list.length ? list[randomInt(list.length)] : p.text
      check(typeof text === 'string', '缺少输入内容')
      await element(selector).fill(text)
      return { selector, message: '已输入文本' }
    }
    case 'select_dropdown': {
      const target = element(selector)
      const byValue = await target.evaluate((el, value) => [...el.options].some(opt => opt.value === value), p.value)
      return { selector, selected: await target.selectOption(byValue ? { value: p.value } : { label: p.value }) }
    }
    case 'scroll_page':
      return frame.evaluate(({direction, pixels = 500}) => {
        if (direction === 'top' || direction === 'bottom') {
          window.scrollTo(0, direction === 'top' ? 0 : document.documentElement.scrollHeight)
        } else {
          window.scrollBy(({ left: -pixels, right: pixels })[direction] || 0, ({ up: -pixels, down: pixels })[direction] || 0)
        }
        return { direction, scroll_x: window.scrollX, scroll_y: window.scrollY }
      }, p)
    case 'upload_file': {
      const data = Buffer.from(p.file?.base64 || '', 'base64')
      check(data.length && data.length <= 10485760 && data.length === p.file.size &&
        createHash('sha256').update(data).digest('hex') === p.file.sha256, '上传文件校验失败')
      check(typeof p.file.filename === 'string' && !/[/\\\0]/.test(p.file.filename), '文件名无效')
      await element(selector).setInputFiles({ name: p.file.filename, mimeType: p.file.content_type, buffer: data })
      return { file_id: p.file_id, filename: p.file.filename, size: data.length }
    }
    case 'click_if_element_exists': {
      const skipped = !await element(p.check_selector).count()
      if (!skipped) await element(p.click_selector).click()
      return { skipped, check_selector: p.check_selector, click_selector: p.click_selector }
    }
    case 'wait_element': {
      const state = p.state || 'visible'
      await element(selector).waitFor({ state, timeout: Math.max(100, Math.min(90000, (p.timeout || 10) * 1000)) })
      return { selector, state, found: true }
    }
    case 'capture_screenshot': {
      const image = selector ? await element(selector).screenshot() : await page.screenshot({ fullPage: p.full_page !== false })
      check(image.length <= 6 * 1024 * 1024, '截图超过 6 MB')
      return { image: image.toString('base64') }
    }
    case 'wait_delay': {
      const random = p.delay_type === 'random'
      const min = random ? p.min_seconds : p.seconds, max = random ? p.max_seconds : p.seconds
      check(Number.isFinite(min) && Number.isFinite(max) && min > 0 && max <= 300 && max >= min, '延迟范围无效')
      const seconds = min + Math.random() * (max - min)
      await delay(seconds * 1000)
      return { actual_delay: seconds, delay_type: p.delay_type || 'fixed' }
    }
    default: throw new ActionError('未知的本地浏览器动作')
  }
}

async function serve() {
  let session
  const stop = async () => {
    await session?.browser.close().catch(() => {})
    process.exit(0)
  }
  process.stdin.once('end', stop)
  process.once('SIGTERM', stop)
  setTimeout(stop, 315000).unref()
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let reply
    try {
      const { action, parameters } = JSON.parse(line)
      if (!session) {
        const options = action === 'inspect_page' ? { inspectionOrigin: webUrl(parameters.url).origin }
          : action === 'open_browser' ? { viewport_width: parameters.viewport_width, viewport_height: parameters.viewport_height } : {}
        session = await createSession(defaultChannel(), false, options)
      }
      const result = await run(session, action, parameters)
      reply = JSON.stringify({ ...result, success: true })
      check(result.image || result.download || Buffer.byteLength(reply) <= 96000, '网页结果过大')
    } catch (e) {
      reply = JSON.stringify({ success: false, error: e instanceof ActionError ? e.message :
        e.name === 'TimeoutError' ? '本地浏览器操作超时' : '本地浏览器操作失败，请检查浏览器和网页元素' })
    }
    process.stdout.write(reply + '\n')
  }
}

module.exports = { createSession, run, defaultChannel, allowed }
if (require.main === module) {
  if (process.argv[2] === '--identify') {
    try { process.stdout.write(defaultChannel()) }
    catch { process.stdout.write('unsupported') }
  } else serve().catch(() => process.exit(1))
}
