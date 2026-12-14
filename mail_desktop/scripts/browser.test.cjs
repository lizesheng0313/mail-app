const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { createSession, run, allowed } = require('../src-tauri/browser/worker.cjs')

test('browser only accepts web URLs, never workstation paths or local services', async () => {
  await assert.rejects(allowed('file:///tmp/workflow.txt'))
  assert.equal(await allowed('http://127.0.0.1:8081/'), false)
  assert.equal(await allowed('https://[::1]/'), false)
  assert.equal(await allowed('http://192.168.0.1/'), false)
})

test('all browser actions share one Chrome window; uploads use owned bytes', async t => {
  const s = await createSession('chrome', true)
  t.after(() => s.browser.close())
  const execute = (action, p = {}) => run(s, action, p)
  await s.page.route('**/*', route => route.fulfill({ contentType: 'text/html', body:
    '<title>Inbox</title><input id="subject"><input type="file" id="attachment"><select id="folder"><option value="work">Work</option></select>' +
    '<button id="show" onclick="document.querySelector(\'h1\').textContent=document.querySelector(\'#subject\').value">Show</button><h1></h1><div style="height:3000px"></div>' }))
  assert.equal((await execute('open_browser')).browser, 'chrome')
  await execute('open_browser', { viewport_width: 1100, viewport_height: 750, timeout_seconds: 8 })
  assert.deepEqual(s.page.viewportSize(), { width: 1100, height: 750 })
  assert.equal(s.timeout, 8000)
  await assert.rejects(execute('open_browser', { viewport_width: 10000 }))
  await execute('replace_page_resource', { original_url: 'https://assets.example/a', replacement_url: 'https://assets.example/b' })
  assert.equal(s.replacements.get('https://assets.example/a'), 'https://assets.example/b')
  assert.equal((await execute('navigate_to_url', { url: 'https://mail.example/' })).title, 'Inbox')
  await execute('wait_element', { selector: '#subject' })
  await execute('input_text', { selector: '#subject', text: 'Receipt 300' })
  await execute('click_element', { selector: '#show' })
  assert.equal((await execute('get_text', { selector: 'h1' })).text, 'Receipt 300')
  assert.equal((await execute('get_element', { selector: '//h1' })).tag_name, 'h1')
  assert.deepEqual((await execute('select_dropdown', { selector: '#folder', value: 'Work' })).selected, ['work'])
  assert.equal((await execute('click_if_element_exists', { check_selector: '#unknown', click_selector: '#show' })).skipped, true)
  const data = Buffer.from('invoice')
  await execute('upload_file', { selector: '#attachment', file: { filename: 'invoice.txt', content_type: 'text/plain',
    base64: data.toString('base64'), size: data.length, sha256: createHash('sha256').update(data).digest('hex') } })
  assert.equal(await s.page.locator('#attachment').evaluate(el => el.files.item(0).name), 'invoice.txt')
  assert.ok((await execute('scroll_page', { direction: 'down' })).scroll_y > 0)
  await execute('wait_delay', { seconds: 0.1 })
  assert.match((await execute('capture_screenshot', { selector: 'h1' })).image, /^iVBOR/)
  await assert.rejects(execute('unregistered'))
})

test('inspection identifies visible form controls only and cannot submit or read values', async t => {
  const origin = 'https://orders.example'
  const s = await createSession('chrome', true, { inspectionOrigin: origin })
  t.after(() => s.browser.close())
  await s.page.route('**/*', route => route.fulfill({ contentType: 'text/html', body:
    '<p>Private document</p><label for="order">Order number</label><input id="order" value="private-order">' +
    '<button id="search">Search</button><button hidden>Private control</button><input type="hidden" value="secret">' +
    '<input type="password" placeholder="Sign in"><input name="otp" value="123456"><textarea>Private message</textarea>' +
    '<select aria-label="City"><option>Private city</option></select><a href="/?token=secret">Help</a>' }))
  const result = await run(s, 'inspect_page', { url: origin + '/' })
  assert.deepEqual(result.controls.map(row => row.kind), ['input', 'button', 'textarea', 'select', 'link'])
  assert.deepEqual(result.controls[0], { kind: 'input', label: 'Order number', selector: '#order' })
  assert.equal(result.controls[1].selector, '#search')
  assert.doesNotMatch(JSON.stringify(result), /private|secret|123456|sign in|otp/i)
  await assert.rejects(run(s, 'click_element', { selector: '#search' }))
  await assert.rejects(run(s, 'inspect_page', { url: 'https://other.example/' }))
})

test('tabs, delayed popup, nested frames, keys and a real browser download compose in Chrome', async t => {
  const s = await createSession('chrome', true)
  t.after(() => s.browser.close())
  const act = (action, p = {}) => run(s, action, p)
  const pages = {
    '/': '<h1>Home</h1>',
    '/orders': '<h1>Orders</h1><button id="details" onclick="setTimeout(()=>window.open(\'/details\'),150)">Details</button>',
    '/details': '<h1>Details</h1><iframe id="outer" src="/outer"></iframe>',
    '/outer': '<h1>Outer</h1><iframe id="inner" src="/inner"></iframe>',
    '/inner': '<h1>Inner</h1><input id="name"><input id="next" onkeydown="if(event.key===\'Enter\')document.querySelector(\'h1\').textContent=document.querySelector(\'#name\').value">' +
      '<a id="download" download="invoice.txt" href="data:text/plain,Invoice%20300">Download</a><div style="height:2000px"></div>'
  }
  await s.context.route('**/*', route => route.fulfill({ contentType: 'text/html', body: pages[new URL(route.request().url()).pathname] || '' }))
  await act('open_browser', { url: 'https://orders.example/', viewport_width: 1000, timeout_seconds: 4 })
  await assert.rejects(act('close_tab'), /最后/)
  await assert.rejects(act('open_tab', { url: 'file:///tmp/secret' }))
  await assert.rejects(act('switch_tab', { tab_index: 0 }))
  assert.deepEqual(await act('open_tab', { url: 'https://orders.example/orders' }), { tab_count: 2, tab_index: 2 })
  assert.equal(s.page.viewportSize().width, 1000)
  await act('click_element', { selector: '#details' })
  assert.deepEqual(await act('switch_tab'), { tab_count: 3, tab_index: 3 })
  const heading = async () => (await act('get_text', { selector: 'h1' })).text
  assert.equal(await heading(), 'Details')
  await assert.rejects(act('enter_frame', { selector: 'h1' }), /内嵌页面/)
  await act('enter_frame', { selector: '#outer' })
  await act('enter_frame', { selector: '#inner' })
  assert.equal(await heading(), 'Inner')
  await act('input_text', { selector: '#name', text: 'Invoice 300' })
  await act('press_key', { selector: '#name', key: 'Tab' })
  await act('press_key', { key: 'Enter' })
  assert.equal(await heading(), 'Invoice 300')
  await assert.rejects(act('press_key', { key: 'Control+V' }), /按键/)
  assert.ok((await act('scroll_page', { direction: 'down' })).scroll_y > 0)
  const { download } = await act('download_file', { selector: '#download' })
  assert.equal(download.filename, 'invoice.txt')
  assert.equal(Buffer.from(download.content_base64, 'base64').toString(), 'Invoice 300')
  assert.equal(download.sha256, createHash('sha256').update('Invoice 300').digest('hex'))
  await act('exit_frame', { target: 'parent' })
  assert.equal(await heading(), 'Outer')
  await act('exit_frame')
  assert.equal(await heading(), 'Details')
  await act('enter_frame', { selector: '#outer' })
  await act('switch_tab', { tab_index: 1 })
  assert.equal(await heading(), 'Home')
  await act('switch_tab')
  assert.equal(await heading(), 'Details')
  assert.deepEqual(await act('close_tab'), { tab_index: 1, tab_count: 2 })
  assert.equal(await heading(), 'Home')
  await act('switch_tab')
  assert.equal(await heading(), 'Orders')
  await act('navigate_to_url', { url: 'https://orders.example/details' })
  await act('enter_frame', { selector: '#outer', timeout: 3 })
  assert.equal(await heading(), 'Outer')
  await act('navigate_to_url', { url: 'https://orders.example/' })
  assert.equal(await heading(), 'Home')
  assert.deepEqual(await act('switch_tab'), { tab_index: 2, tab_count: 2 })
  for (let i = 3; i <= 8; i++) {
    assert.equal((await act('open_tab', { url: 'https://orders.example/' })).tab_index, i)
  }
  await assert.rejects(act('open_tab', { url: 'https://orders.example/' }), /8 个标签页/)
})

test('stale frames never fall through, and oversized or unsolicited downloads are discarded', async t => {
  const s = await createSession('chrome', true)
  t.after(() => s.browser.close())
  const act = (action, p = {}) => run(s, action, p)
  await s.page.setContent('<h1>Top</h1><iframe srcdoc="<h1>Child</h1>"></iframe>' +
    '<a id="small" download="small.txt" href="data:text/plain,Small">Small</a><a id="large" download="large.txt">Large</a>')
  await act('enter_frame', { selector: 'iframe' })
  await s.page.locator('iframe').evaluate(el => el.remove())
  await assert.rejects(act('get_text', { selector: 'h1' }), /失效/)
  await act('exit_frame')
  const unexpected = s.page.waitForEvent('download')
  await act('click_element', { selector: '#small' })
  const file = await unexpected
  await s.page.locator('#large').evaluate(el => { el.href = URL.createObjectURL(new Blob([new Uint8Array(10485761)])) })
  await assert.rejects(act('download_file', { selector: '#large' }), /10 MB/)
  assert.equal(s.pendingDownload, null)
  await assert.rejects(file.path())
})

test('inspection returns same-origin frame paths only, without hidden frames or values', async t => {
  const origin = 'https://orders.example'
  const s = await createSession('chrome', true, { inspectionOrigin: origin })
  t.after(() => s.browser.close())
  await s.context.route('**/*', route => {
    const url = new URL(route.request().url())
    const body = url.pathname === '/' ?
      '<iframe id="form" src="/form"></iframe><iframe hidden src="/hidden"></iframe><iframe src="https://other.example/private"></iframe>' :
      url.pathname === '/form' ? '<iframe id="detail" srcdoc="<input id=order value=private><input type=password>"></iframe>' :
        '<button>Private</button>'
    return route.fulfill({ contentType: 'text/html', body })
  })
  const result = await run(s, 'inspect_page', { url: origin })
  assert.deepEqual(result.controls, [{ kind: 'input', label: '', selector: '#order', frame_path: ['#form', '#detail'] }])
  await assert.rejects(run(s, 'download_file', { selector: 'button' }))
})
