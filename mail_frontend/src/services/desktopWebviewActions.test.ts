import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = readFileSync(resolve(process.cwd(), '../mail_desktop/src-tauri/browser/webview-actions.js'), 'utf8')
const run = new Function(source + '\nreturn workflowWebviewAction')() as
  (action: string, parameters: Record<string, unknown>, frames: unknown[]) => any

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return (this.style.display === 'none' ? [] : [{ width: 100, height: 20 }]) as any
  })
  HTMLElement.prototype.scrollIntoView = vi.fn()
})
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks() })

it('fills, clicks, waits and reads real controls without exposing an input value', () => {
  document.body.innerHTML = '<input id="query"><button id="go">查询</button><output id="result"></output>'
  const input = document.querySelector<HTMLInputElement>('#query')!
  document.querySelector<HTMLButtonElement>('#go')!.onclick = () => {
    document.querySelector('#result')!.textContent = input.value + ' · 已发货'
  }
  expect(run('wait_element', { selector: '#missing' }, [])).toEqual({ pending: true })
  expect(run('input_text', { selector: '#query', text: 'QA-18 "单号"' }, []).value.message).toBe('已输入文本')
  expect(run('click_element', { selector: '#go' }, []).value.clicked_count).toBe(1)
  expect(run('get_text', { selector: '#result' }, []).value.result).toBe('QA-18 "单号" · 已发货')
  expect(run('get_element', { selector: '#query' }, []).value.attributes).not.toHaveProperty('value')
  expect(run('click_element', { selector: '#absent', optional: true }, []).value.skipped).toBe(true)
})

it('supports XPath, selection and form submission with Enter', () => {
  document.body.innerHTML = '<form><input id="query"><button type="submit">提交</button></form><select id="choice"><option value="a">甲</option><option value="b">乙</option></select>'
  const submit = vi.fn((event: Event) => event.preventDefault())
  document.querySelector('form')!.addEventListener('submit', submit)
  expect(run('input_text', { selector: 'xpath=//*[@id="query"]', text: 'QA-18' }, []).value).toBeDefined()
  expect(run('select_dropdown', { selector: '#choice', value: '乙' }, []).value.selected).toEqual(['b'])
  expect(run('press_key', { selector: '#query', key: 'Enter' }, []).value.key).toBe('Enter')
  expect(submit).toHaveBeenCalledOnce()
  expect(run('press_key', { selector: '#query', key: 'ControlOrMeta+V' }, []).error).toBe('parameters')
})

it('keeps iframe identity and never falls back to the main document', () => {
  document.body.innerHTML = '<input id="query"><iframe id="frame"></iframe>'
  const frame = document.querySelector<HTMLIFrameElement>('#frame')!
  const framePrototype = (frame.contentWindow as any).HTMLElement.prototype
  vi.spyOn(framePrototype, 'getClientRects').mockReturnValue([{ width: 100, height: 20 }] as any)
  framePrototype.scrollIntoView = vi.fn()
  frame.contentDocument!.body.innerHTML = '<input id="query">'
  expect(run('enter_frame', { selector: '#frame', frame_id: 'frame-one' }, []).value.frame_depth).toBe(1)
  const path = [{ selector: '#frame', id: 'frame-one' }]
  run('input_text', { selector: '#query', text: 'inside' }, path)
  expect(frame.contentDocument!.querySelector<HTMLInputElement>('#query')!.value).toBe('inside')
  expect(document.querySelector<HTMLInputElement>('#query')!.value).toBe('')
  frame.remove()
  document.body.insertAdjacentHTML('beforeend', '<iframe id="frame"></iframe>')
  expect(run('input_text', { selector: '#query', text: 'wrong' }, path).error).toBe('frame')
})

it('inspects visible labels and excludes credentials and current input values', () => {
  document.body.innerHTML = '<label for="query">订单号</label><input id="query" value="private-order"><input id="password" type="password" value="secret"><button id="go">查询</button>'
  const result = run('inspect_page', {}, []).value
  expect(result.controls).toEqual([{ kind: 'input', label: '订单号', selector: '#query' }, { kind: 'button', label: '查询', selector: '#go' }])
  expect(JSON.stringify(result)).not.toMatch(/private-order|secret|password/)
})
