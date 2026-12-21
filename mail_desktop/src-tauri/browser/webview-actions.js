// Fixed DOM operations for native WebViews. The caller supplies JSON data only.
function workflowWebviewAction(action, p, frames) {
  const fail = code => { throw new Error(code) }
  const visible = n => Boolean(n && n.getClientRects().length &&
    n.ownerDocument.defaultView.getComputedStyle(n).visibility !== 'hidden')
  const nodes = (doc, selector) => {
    if (typeof selector !== 'string' || !selector || selector.length > 2000) fail('selector')
    try {
      if (selector.startsWith('/') || selector.startsWith('xpath=')) {
        const list = doc.evaluate(selector.replace(/^xpath=/, ''), doc, null, 7, null)
        return Array.from({ length: Math.min(list.snapshotLength, 256) }, (_, i) => list.snapshotItem(i))
      }
      return Array.from(doc.querySelectorAll(selector)).slice(0, 256)
    } catch { fail('selector') }
  }
  const lines = value => {
    if (!value) return []
    const list = typeof value === 'string' ? value.split(/\r?\n/) : value
    if (!Array.isArray(list) || list.length > 256 || list.some(v => typeof v !== 'string')) fail('parameters')
    return list.map(v => v.trim()).filter(Boolean)
  }
  try {
    let doc = document, offsetX = 0, offsetY = 0
    for (const frame of frames) {
      const node = nodes(doc, frame.selector)[0]
      if (!node || node.__fmmFrameId !== frame.id || !node.isConnected) fail('frame')
      try {
        if (!node.contentDocument || node.__fmmFrameDocument !== node.contentDocument) fail('frame')
        const rect = node.getBoundingClientRect(); offsetX += rect.x; offsetY += rect.y
        doc = node.contentDocument
      } catch { fail('frame') }
    }
    const view = doc.defaultView
    const event = name => new view.Event(name, { bubbles: true })
    const target = selector => nodes(doc, selector)[0]
    const control = selector => {
      const node = target(selector)
      if (!visible(node) || node.disabled) return null
      node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return node
    }
    const pending = () => ({ pending: true })
    let value
    switch (action) {
      case 'info': {
        const node = p.selector ? target(p.selector) : null
        if (node) node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        const rect = node?.getBoundingClientRect()
        document.__fmmDocumentId ||= String(Date.now()) + '-' + Math.random()
        value = { current_url: String(location.href), title: document.title, ready: document.readyState,
          document_id: document.__fmmDocumentId,
          pending: Number(window.__fmmPendingRequests || 0),
          width: document.documentElement.clientWidth, height: document.documentElement.scrollHeight,
          ...(rect ? { rect: { x: rect.x + offsetX, y: rect.y + offsetY, width: rect.width, height: rect.height } } : {}) }
        break
      }
      case 'get_element': {
        const node = target(p.selector)
        if (!node) return pending()
        value = { selector: p.selector, tag_name: node.tagName.toLowerCase(), text: node.textContent || '',
          attributes: Object.fromEntries(Array.from(node.attributes, item => [item.name, item.value])
            .filter(([name]) => !['value', 'nonce', 'srcdoc'].includes(name))) }
        break
      }
      case 'get_text': {
        const node = target(p.selector)
        if (!node) return pending()
        const text = node.textContent || ''
        value = { selector: p.selector, text, result: text }
        break
      }
      case 'input_text': {
        const node = control(p.selector)
        if (!node) return pending()
        const list = lines(p.text_list)
        const text = list.length ? list[Math.floor(Math.random() * list.length)] : p.text
        if (typeof text !== 'string') fail('parameters')
        node.focus()
        if (node.isContentEditable) node.textContent = text
        else {
          const prototype = node.tagName === 'TEXTAREA' ? view.HTMLTextAreaElement.prototype : view.HTMLInputElement.prototype
          if (!['INPUT', 'TEXTAREA'].includes(node.tagName) || ['file', 'checkbox', 'radio'].includes(node.type)) fail('control')
          Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, text)
        }
        node.dispatchEvent(event('input')); node.dispatchEvent(event('change'))
        value = { selector: p.selector, message: '已输入文本' }
        break
      }
      case 'click_element': {
        const node = control(p.selector)
        if (!node) return p.optional ? { value: { clicked_count: 0, clicked_selectors: [], skipped: true } } : pending()
        node.click()
        value = { clicked_count: 1, clicked_selectors: [p.selector], skipped: false }
        break
      }
      case 'click_if_element_exists': {
        if (!target(p.check_selector)) { value = { skipped: true }; break }
        const node = control(p.click_selector)
        if (!node) return pending()
        node.click()
        value = { skipped: false, check_selector: p.check_selector, click_selector: p.click_selector }
        break
      }
      case 'wait_element': {
        if (!['visible', 'attached', 'hidden', 'detached'].includes(p.state || 'visible')) fail('parameters')
        const node = target(p.selector), state = p.state || 'visible'
        const found = { visible: visible(node), attached: Boolean(node), hidden: !visible(node), detached: !node }[state]
        if (!found) return pending()
        value = { selector: p.selector, state, found: true }
        break
      }
      case 'select_dropdown': {
        const node = control(p.selector)
        if (!node) return pending()
        if (node.tagName !== 'SELECT') fail('control')
        const option = Array.from(node.options).find(o => o.value === p.value) ||
          Array.from(node.options).find(o => o.label === p.value)
        if (!option || option.disabled) fail('control')
        node.value = option.value; node.dispatchEvent(event('input')); node.dispatchEvent(event('change'))
        value = { selector: p.selector, selected: [option.value] }
        break
      }
      case 'scroll_page': {
        const pixels = p.pixels ?? 500
        if (!['up', 'down', 'left', 'right', 'top', 'bottom'].includes(p.direction) || !Number.isFinite(pixels) || pixels < 1) fail('parameters')
        if (p.direction === 'top' || p.direction === 'bottom') view.scrollTo(0, p.direction === 'top' ? 0 : doc.documentElement.scrollHeight)
        else view.scrollBy(({ left: -pixels, right: pixels })[p.direction] || 0, ({ up: -pixels, down: pixels })[p.direction] || 0)
        value = { direction: p.direction, scroll_x: view.scrollX, scroll_y: view.scrollY }
        break
      }
      case 'enter_frame': {
        const node = control(p.selector)
        if (!node) return pending()
        try { if (!node.contentDocument) fail('frame') } catch { fail('frame') }
        if (node.tagName !== 'IFRAME') fail('frame')
        if (node.contentDocument.readyState === 'loading' ||
          node.contentDocument.URL === 'about:blank' && (node.srcdoc || node.getAttribute('src') && node.getAttribute('src') !== 'about:blank')) return pending()
        node.__fmmFrameId = p.frame_id
        node.__fmmFrameDocument = node.contentDocument
        value = { selector: p.selector, frame_depth: frames.length + 1 }
        break
      }
      case 'press_key': {
        const keys = ['Enter', 'Tab', 'Shift+Tab', 'Escape', 'Space', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown',
          'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Shift+Enter', 'ControlOrMeta+A', 'ControlOrMeta+Enter']
        if (!keys.includes(p.key)) fail('parameters')
        const node = p.selector ? control(p.selector) : doc.activeElement
        if (!node) return pending()
        if (!p.selector && ['IFRAME', 'FRAME'].includes(node.tagName)) fail('control')
        node.focus()
        const key = p.key.split('+').at(-1), shiftKey = p.key.includes('Shift+'), meta = p.key.includes('ControlOrMeta+')
        const platformMac = /Mac/.test(navigator.platform)
        const options = { key: key === 'Space' ? ' ' : key, code: key === 'A' ? 'KeyA' : key, bubbles: true, cancelable: true, shiftKey,
          ctrlKey: meta && !platformMac, metaKey: meta && platformMac }
        if (node.dispatchEvent(new view.KeyboardEvent('keydown', options))) {
          if (key === 'Enter') {
            if (node.tagName === 'BUTTON' || node.type === 'submit' || node.tagName === 'A') node.click()
            else if (node.form && !shiftKey) node.form.requestSubmit()
            else if (node.tagName === 'TEXTAREA' && shiftKey) { node.setRangeText('\n', node.selectionStart, node.selectionEnd, 'end'); node.dispatchEvent(event('input')) }
          } else if (key === 'Tab') {
            const items = Array.from(doc.querySelectorAll('a[href],button,input,textarea,select,[tabindex]'))
              .filter(n => visible(n) && !n.disabled && n.tabIndex >= 0)
            const index = items.indexOf(node), next = (index + (shiftKey ? -1 : 1) + items.length) % items.length
            items[next]?.focus()
          } else if (key === 'Space' && (['checkbox', 'radio', 'button', 'submit'].includes(node.type) || node.tagName === 'BUTTON')) node.click()
          else if (key === 'A' && meta && node.select) node.select()
          else if (key === 'Space' && typeof node.selectionStart === 'number' && !node.readOnly) {
            node.setRangeText(' ', node.selectionStart, node.selectionEnd, 'end'); node.dispatchEvent(event('input'))
          } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key) && typeof node.selectionStart === 'number') {
            const position = key === 'Home' ? 0 : key === 'End' ? node.value.length :
              key === 'ArrowLeft' ? Math.max(0, node.selectionStart - 1) : Math.min(node.value.length, node.selectionEnd + 1)
            node.setSelectionRange(position, position)
          } else if (['ArrowUp', 'ArrowDown'].includes(key) && node.tagName === 'SELECT') {
            const options = Array.from(node.options).filter(option => !option.disabled)
            const current = options.findIndex(option => option.selected), index = Math.max(0, Math.min(options.length - 1, current + (key === 'ArrowUp' ? -1 : 1)))
            if (options[index]) { node.value = options[index].value; node.dispatchEvent(event('input')); node.dispatchEvent(event('change')) }
          } else if (['Backspace', 'Delete'].includes(key) && typeof node.selectionStart === 'number' && !node.readOnly) {
            let start = node.selectionStart, end = node.selectionEnd
            if (start === end) { if (key === 'Backspace') start = Math.max(0, start - 1); else end++ }
            node.setRangeText('', start, end, 'end'); node.dispatchEvent(event('input'))
          } else if (['PageUp', 'PageDown'].includes(key)) view.scrollBy(0, (key === 'PageUp' ? -1 : 1) * view.innerHeight)
          else if (['Home', 'End'].includes(key)) view.scrollTo(0, key === 'Home' ? 0 : doc.documentElement.scrollHeight)
          else if (key === 'Escape') { const dialog = node.closest('dialog[open]'); if (dialog) dialog.close() }
        }
        node.dispatchEvent(new view.KeyboardEvent('keyup', options))
        value = { key: p.key }
        break
      }
      case 'upload_file': {
        const node = target(p.selector)
        if (!node) return pending()
        if (node.type !== 'file' || node.disabled) fail('control')
        const raw = atob(p.file.base64), bytes = Uint8Array.from(raw, c => c.charCodeAt(0))
        const transfer = new view.DataTransfer()
        transfer.items.add(new view.File([bytes], p.file.filename, { type: p.file.content_type || 'application/octet-stream' }))
        node.files = transfer.files; node.dispatchEvent(event('input')); node.dispatchEvent(event('change'))
        value = { file_id: p.file_id, filename: p.file.filename, size: bytes.length }
        break
      }
      case 'inspect_page': {
        const sensitive = /pass(word|code)?|secret|token|one.time|otp|captcha|credit|card.number|cc-|cvc|cvv|密码|口令|验证码|安全码|密钥|银行卡/i
        const clean = value => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 60)
        const controls = []
        const scan = (page, path) => {
          for (const node of Array.from(page.querySelectorAll('button,input,textarea,select,[role="button"],a[href],iframe')).slice(0, 300)) {
            if (controls.length >= 50 || !visible(node)) continue
            const tag = node.localName, type = (node.type || '').toLowerCase()
            if (type === 'hidden' || sensitive.test([type, node.name, node.id, node.autocomplete].join(' '))) continue
            let selector
            if (/^[a-zA-Z_][a-zA-Z0-9_-]{0,35}$/.test(node.id) && !/\d{5}|[a-f0-9]{14}/i.test(node.id)) selector = '#' + node.id
            else {
              const parts = []
              for (let item = node; item && item !== page.body; item = item.parentElement) {
                let index = 1
                for (let other = item.previousElementSibling; other; other = other.previousElementSibling) if (other.localName === item.localName) index++
                parts.unshift(item.localName + ':nth-of-type(' + index + ')')
                if (parts.length > 18) break
              }
              selector = 'body > ' + parts.join(' > ')
            }
            if (tag === 'iframe') {
              if (path.length < 6) { try { if (node.contentDocument) scan(node.contentDocument, [...path, selector]) } catch {} }
              continue
            }
            const label = clean(node.getAttribute('aria-label') || (node.labels ? Array.from(node.labels, l => l.textContent).join(' ') : '') ||
              (['button', 'a'].includes(tag) || node.getAttribute('role') === 'button' ? node.textContent : node.getAttribute('placeholder')))
            if (!label || sensitive.test(label)) continue
            const kind = tag === 'a' ? 'link' : ['checkbox', 'radio'].includes(type) ? type :
              node.getAttribute('role') === 'button' ? 'button' : ['input', 'textarea', 'select', 'button'].includes(tag) ? tag : null
            if (kind) controls.push({ kind, label, selector, ...(path.length ? { frame_path: path } : {}) })
          }
        }
        scan(document, [])
        value = { controls }
        break
      }
      default: fail('action')
    }
    return { value }
  } catch (error) {
    const code = ['selector', 'parameters', 'control', 'frame', 'action'].includes(error?.message) ? error.message : 'operation'
    return { error: code }
  }
}
if (typeof module !== 'undefined') module.exports = { workflowWebviewAction }
