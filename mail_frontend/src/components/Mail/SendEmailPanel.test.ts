import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import zhCN from '@/i18n/messages/zh-CN'
import HoverTooltip from '@/components/HoverTooltip/index.vue'
import { mailComposer } from '@/services/mailComposeAssistant'

const mocks = vi.hoisted(() => ({
  desktop: true,
  getExternal: vi.fn(),
  getSmtp: vi.fn(),
  invoke: vi.fn(),
  save: vi.fn(),
  proxy: vi.fn(),
  message: vi.fn(),
  post: vi.fn(),
  report: vi.fn()
}))
vi.mock('@/services/api', () => ({
  isTauri: () => mocks.desktop,
  getApiBaseURL: () => '/api',
  default: { post: mocks.post }
}))
vi.mock('@/api/batchLogin', () => ({ batchLoginAPI: { getAccounts: mocks.getExternal } }))
vi.mock('@/api/smtpAccounts', () => ({
  default: { getAccounts: mocks.getSmtp, saveSentEmails: mocks.save, reportSendFailure: mocks.report }
}))
vi.mock('@/api/mailboxProxy', () => ({ default: { previewRuntimeProxy: mocks.proxy } }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('@/utils/message', () => ({ showMessage: mocks.message }))
import SendEmailPanel from './SendEmailPanel.vue'

const wrappers: ReturnType<typeof mount>[] = []
const setup = async (props: Record<string, unknown> = {}) => {
  const wrapper = mount(SendEmailPanel, {
    props: { pageMode: true, selectedMailboxIds: [7], ...props },
    attachTo: document.body,
    global: {
      stubs: { Teleport: true },
      plugins: [createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })]
    }
  })
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.desktop = true
  mocks.getExternal.mockResolvedValue({
    code: 0,
    data: { accounts: [{ id: 7, email: 'sender@example.test' }] }
  })
  mocks.getSmtp.mockResolvedValue({
    code: 0,
    data: {
      accounts: [
        {
          id: 9,
          email: 'sender@example.test',
          password: 'fixture-only',
          smtp_host: 'smtp.example.test',
          smtp_port: 465,
          status: 'active'
        }
      ]
    }
  })
  mocks.proxy.mockResolvedValue({ code: 0, data: {} })
  mocks.invoke.mockResolvedValue({ response_code: 250 })
  mocks.save.mockResolvedValue({ code: 0 })
  mocks.report.mockResolvedValue({code:0})
  mocks.post.mockResolvedValue({ code: 0, data: { content: '润色后的内容' } })
})
afterEach(() => wrappers.splice(0).forEach((wrapper) => wrapper.unmount()))
const loadDraft = async (wrapper: ReturnType<typeof mount>) => {
  ;(wrapper.vm as any).loadDraftFromSent({
    id: 1,
    from_email: 'sender@example.test',
    to_email: 'recipient@example.test',
    subject: 'Table test',
    content_html:
      '<p style="text-align:center"><strong>Report</strong></p><table><tr><th><p>Name</p></th><th><p>Count</p></th></tr><tr><td><p>A</p></td><td><p>2</p></td></tr></table>',
    created_at: 0
  })
  await flushPromises()
}

describe('compact composer', () => {
  it('accepts an AI draft without a sender or recipient and supports undo', async () => {
    mocks.getSmtp.mockResolvedValue({ code: 0, data: { accounts: [] } })
    const wrapper = await setup({ ownerId: 41, selectedMailboxIds: [] })
    const composer = mailComposer.value!
    expect(composer.ownerId).toBe(41)
    expect(composer.apply({ subject: '试用申请', body: '您好，希望申请 API 试用。' }, true)).toBe(true)
    await flushPromises()
    expect(wrapper.get('input[aria-label="主题"]').element).toHaveProperty('value', '试用申请')
    expect(wrapper.get('.ProseMirror').text()).toContain('希望申请 API 试用')
    const send = wrapper.findAll('button').find(item => item.text() === '发送')!
    expect(send.attributes('disabled')).toBeDefined()
    expect(mocks.invoke).not.toHaveBeenCalled()
    await wrapper.findAll('button').find(item => item.text() === '撤销 AI 写入')!.trigger('click')
    expect(composer.read()).toEqual({ subject: '', body: '' })
  })

  it('protects a manual draft from automatic replacement and preserves its recipients on explicit apply', async () => {
    const wrapper = await setup({ ownerId: 41 })
    await loadDraft(wrapper)
    const composer = mailComposer.value!
    const before = composer.read()
    expect(composer.apply({ subject: 'AI subject', body: 'AI body' }, true)).toBe(false)
    expect(composer.read()).toEqual(before)
    expect(composer.apply({ subject: 'AI subject', body: 'AI body' })).toBe(true)
    await flushPromises()
    expect(wrapper.text()).toContain('recipient@example.test')
    await wrapper.get('input[aria-label="主题"]').setValue('My manual subject')
    expect(wrapper.findAll('button').some(item => item.text() === '撤销 AI 写入')).toBe(false)
    await wrapper.setProps({ ownerId: 42 })
    expect(mailComposer.value?.ownerId).toBe(42)
    expect(mailComposer.value?.read()).toEqual({ subject: '', body: '' })
  })

  it('ignores sending accounts returned after an account change', async () => {
    let finish!: (value: unknown) => void
    mocks.getSmtp.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const wrapper = await setup({ ownerId: 41 })
    await wrapper.setProps({ ownerId: 42 })
    await flushPromises()
    finish({ code: 0, data: { accounts: [{ id: 999, email: 'previous-owner@example.test', password: 'old-fixture' }] } })
    await flushPromises()
    expect((wrapper.vm as any).smtpAccounts.some((account: any) => account.email === 'previous-owner@example.test')).toBe(false)
    expect(mailComposer.value?.ownerId).toBe(42)
  })
  it('opens context menus in text and tables and closes them when switching to HTML', async () => {
    const wrapper = await setup()
    await loadDraft(wrapper)
    await wrapper.get('.ProseMirror p').trigger('contextmenu')
    await flushPromises()
    expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('正文')
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await flushPromises()
    expect(document.querySelector('[role="menu"]')).toBeNull()
    await wrapper.get('.ProseMirror th').trigger('contextmenu', { clientX: 200, clientY: 200 })
    expect(document.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('表格')
    await wrapper.get('button[aria-label="HTML 源码"]').trigger('click')
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })
  it('offers polish and translation in the context menu without an assistant sidebar', async () => {
    const wrapper = await setup()
    await wrapper.setProps({ pageMode: false })
    await loadDraft(wrapper)
    expect(wrapper.find('header button[aria-label="AI 辅助"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="全屏写信"]').exists()).toBe(false)
    await wrapper.get('.ProseMirror p').trigger('contextmenu')
    await flushPromises()
    const ai = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (button) => button.textContent?.trim() === '智能润色'
    )!
    ai.click()
    await flushPromises()
    expect(wrapper.find('aside').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('AI 辅助')
    expect(wrapper.text()).toContain('使用内容')
    expect(mocks.post).toHaveBeenCalledWith(
      '/ai/polish-email',
      expect.objectContaining({ content: 'Report\nName\nCount\nA\n2' }),
      expect.anything()
    )
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(wrapper.findAll('.ProseMirror tr')).toHaveLength(2)
    await wrapper.get('section[aria-label="智能润色"] button[aria-label="关闭"]').trigger('click')
    expect(wrapper.find('aside').exists()).toBe(false)
  })
  it('keeps the draft through HTML mode without taking over the document scroll state', async () => {
    const wrapper = await setup()
    expect(wrapper.text()).not.toContain('收件人、附件和正文都在这里一次处理完。')
    expect(wrapper.text()).not.toContain('未添加附件')
    await loadDraft(wrapper)
    await wrapper.get('button[aria-label="HTML 源码"]').trigger('click')
    expect(
      (wrapper.get('textarea[aria-label="HTML 源码"]').element as HTMLTextAreaElement).value
    ).toContain('<table')
    await wrapper.get('button[aria-label="富文本编辑"]').trigger('click')
    expect(wrapper.findAll('.ProseMirror tr')).toHaveLength(2)
    expect((wrapper.get('input[id$="subject"]').element as HTMLInputElement).value).toBe(
      'Table test'
    )
    expect(wrapper.get('section').classes()).not.toContain('fixed')
  })

  it('sends styled HTML plus readable table text to the mocked desktop command and sent records', async () => {
    const wrapper = await setup()
    await loadDraft(wrapper)
    const send = wrapper.findAll('button').find((button) => button.text() === '发送')!
    expect(send.attributes('disabled')).toBeUndefined()
    await send.trigger('click')
    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1))
    await flushPromises()
    expect(mocks.invoke).toHaveBeenCalledTimes(1)
    const [command, payload] = mocks.invoke.mock.calls[0]
    expect(command).toBe('send_smtp_email')
    expect(payload.content).toContain('Name\tCount\nA\t2')
    expect(payload.contentHtml).toContain('border-collapse: collapse')
    expect(payload.contentHtml).toContain('text-align: center')
    expect(payload.toEmail).toBe('recipient@example.test')
    expect(mocks.save.mock.calls[0][0].records[0].content_html).toBe(payload.contentHtml)
    expect(wrapper.get('.ProseMirror').text()).toBe('')
  })

  it('allows web editing while keeping desktop-only sending disabled', async () => {
    mocks.desktop = false
    const wrapper = await setup()
    await loadDraft(wrapper)
    expect(wrapper.text()).not.toContain('网页可编辑，发送请使用桌面端。')
    expect(wrapper.get('.ProseMirror').attributes('contenteditable')).toBe('true')
    expect(
      wrapper
        .findAll('button')
        .find((button) => button.text() === '发送')
        ?.attributes('disabled')
    ).toBeDefined()
    await wrapper.getComponent(HoverTooltip).get('div').trigger('mouseenter')
    await flushPromises()
    expect(document.body.textContent).toContain('批量发送邮件仅支持桌面端')
    await wrapper.getComponent(HoverTooltip).get('div').trigger('mouseleave')
    expect(document.body.textContent).not.toContain('批量发送邮件仅支持桌面端')
    expect(mocks.invoke).not.toHaveBeenCalled()
  })

  it('persists a rejected desktop result as a failed record and retains the draft', async () => {
    const wrapper = await setup()
    await loadDraft(wrapper)
    mocks.invoke.mockResolvedValueOnce({ success: false, response_code: 550, response_message: '550 User unknown' })
    await wrapper.findAll('button').find(button => button.text() === '发送')!.trigger('click')
    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1))
    await flushPromises()
    expect(mocks.save.mock.calls[0][0].records[0]).toMatchObject({ status: 'failed', error_message: '550 User unknown' })
    expect(wrapper.get('.ProseMirror').text()).toContain('Report')
  })

  it('records every remaining recipient after the sending account is blocked', async () => {
    const wrapper=await setup()
    ;(wrapper.vm as any).loadDraftFromSent({id:2,from_email:'sender@example.test',
      to_email:'first@example.test,second@example.test',subject:'Batch',content_text:'Body',created_at:1000})
    await flushPromises()
    mocks.invoke.mockRejectedValueOnce(new Error('SMTP 返回 543 suspected spams'))
    await wrapper.findAll('button').find(button=>button.text()==='发送')!.trigger('click')
    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalled())
    expect(mocks.invoke).toHaveBeenCalledTimes(1)
    const records=mocks.save.mock.calls[0][0].records
    expect(records).toHaveLength(2)
    expect(records.map((r:any)=>r.to_email)).toEqual(['first@example.test','second@example.test'])
    expect(records.every((r:any)=>r.status==='failed' && r.error_message)).toBe(true)
  })
})
