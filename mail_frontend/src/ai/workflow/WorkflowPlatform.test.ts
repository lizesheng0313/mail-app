import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { describe, expect, it, vi } from 'vitest'
import zhCN from '@/i18n/messages/zh-CN'
import WorkflowNodePicker from './WorkflowNodePicker.vue'
import { paletteSteps, type PaletteStep } from './platformNodes'
import { fieldId, fieldKind, fieldValue, parameterFields, parseField, setFieldValue } from './configuration'

vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))

const api = (title: string, method: string, path: string, overrides: Partial<PaletteStep> = {}): PaletteStep => ({
  title, name: 'platform_' + title, plugin_id: 'platform:' + title, workflow_visible: false, canvas_mode: 'node',
  _meta: { method, path: '/open/v1/' + path }, ...overrides
})
const translate = api('翻译整封邮件', 'POST', 'email-actions/translate', { workflow_visible: true, action: 'translate_whole_email' })
const tools: PaletteStep[] = [
  translate, { ...translate, name: 'duplicate' }, api('创建邮箱账号', 'POST', 'mailboxes'),
  api('查询邮箱', 'GET', 'mailboxes'), api('查询密钥', 'GET', 'api-keys', { canvas_mode: 'interactive' }),
  api('保存到本地硬盘', 'POST', 'files/save-local', { desktop_only: true, workflow_visible: true }),
  { name: 'send', title: '发送邮件', plugin_id: 'mail:send_email', category: 'email', workflow_visible: true },
  { name: 'extract', title: '从邮件提取URL', category: 'data', workflow_visible: true, plugin_id: 'email_content_extractor', action: 'extract_urls_from_email' },
  { name: 'hidden', title: '隐藏动作', plugin_id: 'platform:hidden', workflow_visible: false }
]
function picker(desktop = false) {
  return mount(WorkflowNodePicker, {
    global: { plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })] },
    props: { steps: paletteSteps(tools, desktop), desktop, locked: false, startCollapsed: false, previous: 0, otherDevice: false }
  })
}

describe('platform palette', () => {
  it('keeps folder authorization in collapsed local actions, searchable only on desktop', async () => {
    const wrapper = picker(true)
    const local = '[data-category="local"]'
    const heading = () => wrapper.get(local + ' > button[aria-expanded]')
    const search = wrapper.get('input[type=search]')
    try {
      expect(heading().text()).toContain('本地操作')
      expect(heading().attributes('aria-expanded')).toBe('false')
      expect(wrapper.text()).not.toContain('保存文件夹')
      await heading().trigger('click')
      const manage = wrapper.get(local + ' button:not([aria-expanded])')
      expect(manage.text()).toContain('管理保存文件夹')
      expect(manage.attributes('draggable')).toBeUndefined()
      await manage.trigger('click')
      expect(wrapper.emitted('directories')).toHaveLength(1)
      expect(wrapper.emitted('add')).toBeUndefined()
      await heading().trigger('click')
      for (const term of ['保存文件夹', '本地操作', '本地 文件夹']) {
        await search.setValue(term)
        expect(wrapper.get(local).text()).toContain('管理保存文件夹')
        expect(wrapper.text()).not.toContain('暂无匹配')
      }
      await wrapper.setProps({ locked: true })
      expect(wrapper.get(local + ' button:not([aria-expanded])').attributes('disabled')).toBeDefined()
      await search.setValue('')
      expect(heading().attributes('aria-expanded')).toBe('false')
      await wrapper.setProps({ desktop: false })
      await search.setValue('保存文件夹')
      expect(wrapper.find(local).exists()).toBe(false)
      expect(wrapper.text()).not.toContain('管理保存文件夹')
    } finally { wrapper.unmount() }
  })

  it('uses hover and focus tips for both dock directions and collapse, also in fullscreen', async () => {
    const wrapper = picker()
    const fullscreen = document.createElement('div')
    document.body.appendChild(fullscreen)
    const original = Object.getOwnPropertyDescriptor(document, 'fullscreenElement')
    const tip = () => document.querySelector('[role="tooltip"]')
    try {
      const right = wrapper.get('button[aria-label="节点栏移到右侧"]')
      expect(right.attributes('title')).toBeUndefined()
      right.element.parentElement!.dispatchEvent(new MouseEvent('mouseenter'))
      await flushPromises()
      expect(tip()?.textContent).toBe('节点栏移到右侧')
      await right.trigger('click')
      expect(tip()).toBeNull()
      const left = wrapper.get('button[aria-label="节点栏移到左侧"]')
      await left.trigger('focusin')
      expect(tip()?.textContent).toBe('节点栏移到左侧')
      await left.trigger('focusout')
      expect(tip()).toBeNull()
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: fullscreen })
      const collapse = wrapper.get('button[aria-label="收起节点栏"]')
      expect(collapse.attributes('title')).toBeUndefined()
      await collapse.trigger('focusin')
      expect(fullscreen.querySelector('[role="tooltip"]')?.textContent).toBe('收起节点栏')
      await collapse.trigger('click')
      expect(tip()).toBeNull()
      expect(wrapper.find('aside').exists()).toBe(false)
    } finally {
      wrapper.unmount()
      fullscreen.remove()
      if (original) Object.defineProperty(document, 'fullscreenElement', original)
      else Reflect.deleteProperty(document, 'fullscreenElement')
      localStorage.removeItem('workflow_node_panel_side')
    }
  })

  it('opens only templates initially and restores the chosen groups after clearing search', async () => {
    const wrapper = picker()
    const heading = (key: string) => wrapper.get(`[data-category="${key}"] > button`)
    expect(heading('templates').attributes('aria-expanded')).toBe('true')
    expect(wrapper.findAll('[data-category] > button[aria-expanded="true"]')).toHaveLength(1)
    expect(wrapper.findAll('.palette-tile')).toHaveLength(0)
    await heading('templates').trigger('click')
    await heading('mail').trigger('click')
    const search = wrapper.get('input[type=search]')
    await search.setValue('翻译整封邮件')
    expect(heading('platform').attributes('aria-expanded')).toBe('true')
    expect(wrapper.text()).toContain('翻译整封邮件')
    await search.setValue('')
    expect(heading('platform').attributes('aria-expanded')).toBe('false')
    expect(heading('templates').attributes('aria-expanded')).toBe('false')
    expect(heading('mail').attributes('aria-expanded')).toBe('true')
    expect(wrapper.text()).toContain('发送邮件')
    wrapper.unmount()
  })

  it('shows searchable notification cards only for visible actions and keeps the ordinary HTTP and subscription tools', async () => {
    const wrapper = picker()
    const group = { name: 'notify', title: '发送群通知', plugin_id: 'mail:group_notify', action: 'group_notify',
      category: 'notification', workflow_visible: true }
    const http = { name: 'http', title: 'HTTP请求', plugin_id: 'builtin:http_request', action: 'http_request',
      category: 'network', workflow_visible: true }
    const subscription = api('查询新邮件订阅', 'GET', 'webhooks')
    await wrapper.setProps({ steps: paletteSteps([http, group, subscription], false) })
    const cards = () => wrapper.findAll('[data-category=notification] .palette-tile')
    await wrapper.get('[data-category=notification] > button').trigger('click')
    await wrapper.get('[data-category=network] > button').trigger('click')
    expect(cards().map(node => node.text())).toEqual(['钉钉机器人', '飞书机器人', '企业微信机器人', '自定义 Webhook'])
    expect(cards().map(node => node.get('svg').attributes('data-notification'))).toEqual(['dingtalk', 'feishu', 'wecom', 'webhook'])
    expect(wrapper.get('[data-category=network]').text()).toContain('HTTP请求')
    const search = wrapper.get('input[type=search]')
    await wrapper.get('[data-category=notification] button[aria-expanded]').trigger('click')
    expect(cards()).toHaveLength(0)
    for (const [term, id] of [['钉钉', 'dingtalk'], ['DingTalk', 'dingtalk'], ['飞书', 'feishu'], ['Lark', 'feishu'],
      ['企业微信', 'wecom'], ['企微', 'wecom'], ['WeCom', 'wecom'], ['webhooks', 'webhook']]) {
      await search.setValue(term)
      expect(cards()).toHaveLength(1)
      await cards()[0].trigger('click')
      expect(wrapper.emitted('add')!.slice(-1)).toEqual([['notification:' + id]])
      const transfer = { setData: vi.fn() }
      await cards()[0].trigger('dragstart', { dataTransfer: transfer })
      expect(transfer.setData).toHaveBeenCalledWith('application/x-workflow-tool', 'notification:' + id)
    }
    expect(wrapper.get('[data-category=platform]').text()).toContain('查询新邮件订阅')
    await search.setValue('群通知')
    expect(cards()).toHaveLength(3)
    await search.setValue('')
    expect(cards()).toHaveLength(0)
    expect(paletteSteps([group, http].map(tool => ({ ...tool, workflow_visible: false })), false)).toEqual([])
    expect(paletteSteps([http], false).map(step => step.name)).toEqual(['http', 'notification:webhook'])
    wrapper.unmount()
  })

  it('shows one extraction card and resolves a matching type on click or drag', async () => {
    const wrapper = picker()
    const base = tools.find(item => item.name === 'extract')!
    const steps = [
      base,
      { ...base, name: 'phone', action: 'extract_phones_from_email', title: '从邮件提取电话' },
      { ...base, name: 'address', action: 'extract_emails_from_email', title: '从邮件提取邮箱' },
      { ...base, name: 'text', action: 'extract_text_between', title: '从邮件提取自定义文本' },
      { ...base, name: 'private', action: 'private', title: '不可用项', workflow_visible: false }
    ]
    await wrapper.setProps({ steps: paletteSteps(steps, false) })
    const input = wrapper.get('input[type=search]')
    const cards = () => wrapper.findAll('.palette-tile')
    await wrapper.get('[data-category=mail] > button').trigger('click')
    expect(cards().map(item => item.text())).toEqual(['提取邮件内容'])
    await input.setValue('邮件处理 电话号码')
    await cards()[0].trigger('click')
    expect(wrapper.emitted('add')).toEqual([['phone']])
    await input.setValue('从邮件提取邮箱')
    const transfer = { setData: vi.fn() }
    await cards()[0].trigger('dragstart', { dataTransfer: transfer })
    expect(transfer.setData).toHaveBeenCalledWith('application/x-workflow-tool', 'address')
    await input.setValue('自定义文本')
    expect(cards().map(item => item.text())).toEqual(['提取邮件内容'])
    await input.setValue('不可用项')
    expect(cards()).toHaveLength(0)
    wrapper.unmount()
  })

  it('uses icon cards for both sources, keeps original search terms and remembers the dock side', async () => {
    const wrapper = picker()
    await wrapper.get('[aria-label="节点栏移到右侧"]').trigger('click')
    expect(wrapper.get('aside').classes()).toContain('order-last')
    await wrapper.get('[aria-label="收起节点栏"]').trigger('click')
    expect(wrapper.get('button').classes()).toContain('right-3')
    wrapper.unmount()
    const reopened = picker()
    expect(reopened.get('aside').classes()).toContain('order-last')
    await reopened.get('[aria-label="节点栏移到左侧"]').trigger('click')
    expect(reopened.get('aside').classes()).not.toContain('order-last')
    const input = reopened.get('input[type=search]')
    await input.setValue('邮件')
    for (const category of ['mail', 'platform']) {
      const card = reopened.get('[data-category="' + category + '"] .palette-tile')
      expect(card.find('.palette-icon svg').exists()).toBe(true)
      expect(card.classes()).not.toContain('!flex-col')
    }
    await input.setValue('提取URL')
    const cards = reopened.findAll('.palette-tile')
    expect(cards.map(card => card.text())).toEqual(['提取邮件内容'])
    await cards[0].trigger('click')
    expect(reopened.emitted('add')).toEqual([['extract']])
    reopened.unmount()
    localStorage.removeItem('workflow_node_panel_side')
  })

  it('places title matches ahead of category matches when searching for attachments', async () => {
    const wrapper = picker()
    await wrapper.setProps({ steps: [
      api('导出文本', 'POST', 'files/export'),
      api('读取附件', 'POST', 'files/attachments')
    ] })
    await wrapper.get('input[type=search]').setValue('附件')
    expect(wrapper.findAll('.palette-tile').map(item => item.text())).toEqual(['读取附件', '导出文本'])
    wrapper.unmount()
  })

  it('deduplicates routes, searches across folded groups and restores the original state', async () => {
    const wrapper = picker()
    const search = wrapper.get('input[type=search]')
    const heading = () => wrapper.get('[data-category=platform] > button')
    expect(heading().text()).toContain('开放平台')
    expect(heading().text()).toContain('5')
    expect(heading().attributes('aria-expanded')).toBe('false')
    await heading().trigger('click')
    await wrapper.get('[data-api-group="api-mailboxes"] > button').trigger('click')
    expect(wrapper.text()).toContain('创建邮箱账号')
    expect(wrapper.text()).toContain('查询邮箱')
    await heading().trigger('click')
    await search.setValue('POST /open/v1/mailboxes')
    expect(wrapper.text()).toContain('创建邮箱账号')
    expect(wrapper.text()).not.toContain('查询邮箱')
    await heading().trigger('click')
    await search.setValue('translate_whole_email')
    expect(wrapper.text()).toContain('翻译整封邮件')
    await search.setValue('邮件')
    expect(wrapper.text()).toContain('提取邮件内容')
    expect(wrapper.text()).toContain('发送邮件')
    expect(wrapper.text()).toContain('翻译整封邮件')
    await search.setValue('隐藏动作')
    expect(wrapper.text()).not.toContain('隐藏动作')
    await search.setValue('')
    expect(heading().attributes('aria-expanded')).toBe('false')
    await heading().trigger('click')
    expect(wrapper.get('[data-api-group="api-mailboxes"] > button').attributes('aria-expanded')).toBe('true')
    wrapper.unmount()
  })

  it.each([false, true])('respects desktop and interactive restrictions, desktop=%s', async desktop => {
    const wrapper = picker(desktop)
    await wrapper.get('input[type=search]').setValue('开放平台')
    const card = (label: string) => wrapper.findAll('[data-category=platform] .palette-tile').find(item => item.text().includes(label))!
    expect(card('查询密钥').attributes('disabled')).toBeDefined()
    expect(card('保存到本地硬盘').attributes('draggable')).toBe(String(desktop))
    await card('查询密钥').trigger('click')
    await card('保存到本地硬盘').trigger('click')
    expect(wrapper.emitted('add')?.length || 0).toBe(desktop ? 1 : 0)
    const transfer = { setData: vi.fn() }
    await card('翻译整封邮件').trigger('dragstart', { dataTransfer: transfer })
    expect(transfer.setData).toHaveBeenCalledWith('application/x-workflow-tool', translate.name)
    await wrapper.setProps({ locked: true })
    expect(card('翻译整封邮件').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('keeps nested inputs, defaults, nullable fields and existing expressions separate', () => {
    const step = { plugin_id: translate.plugin_id, parameters: { path: { id: 3 }, body: { id: 1, legacy: false } } }
    const tool = { inputSchema: { properties: {
      path: { properties: { id: { type: 'integer' } } },
      body: { required: ['id'], properties: { id: { type: 'integer' }, type: { type: 'string', enum: ['system', 'external'] } } },
      query: { properties: { page: { anyOf: [{ type: 'integer' }, { type: 'null' }] } } }
    } } }
    const fields = parameterFields(step, tool)
    const get = (name: string) => fields.find(f => fieldId(f) === 'parameters:' + name)!
    expect(fieldKind(get('body.type'), '')).toBe('select')
    expect(get('body.id').required).toBe(true)
    expect(fieldValue(step, get('path.id'))).toBe(3)
    setFieldValue(step, get('body.id'), 8)
    setFieldValue(step, get('query.page'), parseField('2', get('query.page')).value)
    expect(step.parameters).toEqual({ body: { id: 8, legacy: false }, path: { id: 3 }, query: { page: 2 } })
    expect(parameterFields({ ...step, parameters: { body: '${payload}' } }, tool).some(field => field.key === 'body')).toBe(true)
  })
})
