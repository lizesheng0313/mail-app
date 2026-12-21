import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assistantVisible, registerWorkflowAssistant, workflowAssistant, assistantDock, assistantSupportHost } from '@/services/unifiedAssistant'
import Assistant from './index.vue'
import { clearMailDraft, mailComposer, registerMailComposer, takeMailDraft } from '@/services/mailComposeAssistant'

const mocks = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), put: vi.fn(), push: vi.fn(),
  user: { isAuthenticated: true, user: { id: 41, is_admin: false } },
  realtime: null as null | (() => unknown),
}))
vi.mock('@/services/api', () => ({
  default: { get: mocks.get, post: mocks.post, put: mocks.put },
  extractApiErrorMessage: (_data: unknown, fallback: string) => fallback,
}))
vi.mock('@/stores/user', () => ({ useUserStore: () => mocks.user }))
const route = vi.hoisted(() => ({ value: { name: '', path: '' } }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: mocks.push, currentRoute: route }), RouterLink: { props: ['to'], template: '<a><slot /></a>' } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, te: () => true, locale: { value: 'zh-CN' } }) }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
vi.mock('@/services/realtimeClient', () => ({
  registerRealtimeScope: vi.fn(() => vi.fn()),
  subscribeRealtime: (_events: unknown, callback: () => unknown) => { mocks.realtime = callback; return vi.fn() },
}))
vi.mock('@/ai/workflow/WorkflowCanvasEditor.vue', () => ({
  default: { name: 'WorkflowCanvasEditor', props: { workflow: Object, initialPrompt: String, initialTurn: Object, unified: Boolean, autoSave: Boolean }, emits: ['saved', 'close'], template: '<div data-testid="created-canvas" />' },
}))

const wrappers: ReturnType<typeof mount>[] = []
const pointer = (target: EventTarget, name: string, x: number, y: number, pointerId = 1) => {
  const event = new MouseEvent(name, { bubbles: true, button: 0, clientX: x, clientY: y })
  Object.defineProperty(event, 'pointerId', { value: pointerId })
  target.dispatchEvent(event)
}
const mountAssistant = () => {
  const wrapper = mount(Assistant, { attachTo: document.body, global: { stubs: { Teleport: true } } })
  wrappers.push(wrapper)
  return wrapper
}
let state: any
beforeEach(() => {
  route.value = { name: '', path: '' }
  mailComposer.value = null; clearMailDraft()
  vi.clearAllMocks()
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
  localStorage.clear(); sessionStorage.clear()
  assistantDock.value = null; assistantVisible.value = false; workflowAssistant.value = null
  state = { mode: 'ai', items: [], unread_count: 0 }
  mocks.get.mockImplementation(async () => ({ code: 0, data: state }))
  mocks.post.mockImplementation(async (path: string, body: any) => {
    if (path === '/assistant/mode') {
      state = { ...state, mode: body.mode }
      return { code: 0, data: { mode: body.mode } }
    }
    if (path === '/assistant/messages') {
      state = { ...state, items: [
        { id: 'ai:1', request_id: body.request_id, role: 'user', content: body.content, created_at_ms: 1 },
        { id: 'ai:2', request_id: body.request_id, role: 'assistant', content: '使用 465 端口。', created_at_ms: 2, sources: [{ key: 'smtp', title: 'SMTP 配置' }] },
      ] }
      return { code: 0, data: { mode: 'ai', text: '使用 465 端口。', action: null } }
    }
    return { code: 0 }
  })
  mocks.put.mockResolvedValue({ code: 0 })
})
it('keeps the assistant in the narrow landing header without covering product links', async () => {
  vi.useFakeTimers()
  route.value = { name: 'mail-landing', path: '/mail-client/' }
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
  const wrapper = mountAssistant()
  await vi.advanceTimersByTimeAsync(21000)
  expect(wrapper.get('.unified-assistant').classes()).toContain('assistant-on-landing')
  expect(wrapper.find('.assistant-greeting').exists()).toBe(false)
  await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
  expect(assistantVisible.value).toBe(true)
})

afterEach(() => {
  mailComposer.value = null; clearMailDraft()
  for (const wrapper of wrappers.splice(0)) wrapper.unmount()
  document.body.innerHTML = ''
  vi.useRealTimers()
  assistantDock.value = null; assistantVisible.value = false; workflowAssistant.value = null
})

describe('one assistant entry', () => {
  it('never shows unrelated general tools in an empty, active or restored conversation', async () => {
    const wrapper = mountAssistant(); assistantVisible.value = true
    await flushPromises()
    expect(wrapper.find('.assistant-suggestions').exists()).toBe(false)
    await wrapper.get('textarea').setValue('帮我写封申请邮件')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.find('.assistant-suggestions').exists()).toBe(false)
    await flushPromises()
    expect(wrapper.find('.assistant-suggestions').exists()).toBe(false)
    wrapper.unmount()
    const restored = mountAssistant(); await flushPromises()
    expect(restored.find('.assistant-suggestions').exists()).toBe(false)
  })

  it('uses the current draft as context, auto fills only an empty editor and offers related draft actions', async () => {
    const apply = vi.fn(() => true)
    registerMailComposer({ ownerId: 41, read: () => ({ subject: '', body: '' }), apply })
    const action = { type: 'email_draft', subject: '申请 GLM API 试用', body: '您好，希望申请 API 试用。' }
    mocks.post.mockImplementation(async (path: string) => {
      if (path === '/assistant/messages') {
        state.items = [{ id: 'mail-draft', role: 'assistant', content: '已起草。', action, created_at_ms: 1 }]
        return { code: 0, data: { mode: 'ai', action } }
      }
      return { code: 0 }
    })
    const wrapper = mountAssistant(); assistantVisible.value = true; await flushPromises()
    expect(wrapper.find('.assistant-suggestions').exists()).toBe(false)
    await wrapper.get('textarea').setValue('帮我申请 GLM API 试用')
    await wrapper.get('form').trigger('submit'); await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith('/assistant/messages', expect.objectContaining({ mail_draft: { subject: '', body: '' } }), expect.anything())
    expect(apply).toHaveBeenCalledWith({ subject: action.subject, body: action.body }, true)
    await vi.waitFor(() => expect(wrapper.find('.mail-draft-card').exists()).toBe(true))
    const card = wrapper.get('.mail-draft-card')
    expect(card.text()).toContain(action.body)
    await card.findAll('button').find(item => item.text() === 'mailWriting.shorten')!.trigger('click')
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('mailWriting.shortenPrompt')
  })

  it('hands a chosen draft to the writing page for this account only', async () => {
    state.items = [{ id: 'mail-draft', role: 'assistant', content: '已起草。',
      action: { type: 'email_draft', subject: '申请', body: '邮件正文' }, created_at_ms: 1 }]
    const wrapper = mountAssistant(); assistantVisible.value = true; await flushPromises()
    await vi.waitFor(() => expect(wrapper.find('.mail-draft-card').exists()).toBe(true))
    await wrapper.get('.mail-draft-card').findAll('button')[0].trigger('click')
    expect(mocks.push).toHaveBeenCalledWith('/user/external-bulk-send')
    expect(takeMailDraft(41)).toEqual({ subject: '申请', body: '邮件正文' })
  })

  it('does not write a delayed response into a different editor on the same account', async () => {
    const previous = vi.fn(() => true), next = vi.fn(() => true)
    registerMailComposer({ ownerId: 41, read: () => ({ subject: '', body: '' }), apply: previous })
    let finish!: (value: unknown) => void
    mocks.post.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const wrapper = mountAssistant(); assistantVisible.value = true; await flushPromises()
    await wrapper.get('textarea').setValue('起草申请邮件')
    await wrapper.get('form').trigger('submit')
    registerMailComposer({ ownerId: 41, read: () => ({ subject: '', body: '' }), apply: next })
    finish({ code: 0, data: { mode: 'ai', action: { type: 'email_draft', subject: '申请', body: '迟到的草稿' } } })
    await flushPromises()
    expect(previous).not.toHaveBeenCalled()
    expect(next).not.toHaveBeenCalled()
  })
  it('uses the supplied cat and answers product questions with help links without creating a canvas', async () => {
    const wrapper = mountAssistant()
    await flushPromises()
    expect(wrapper.get('img').attributes('src')).toBe('/assistant-cat.png')
    expect(wrapper.findAll('[data-testid="assistant-launcher"]')).toHaveLength(1)
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('textarea').setValue('SMTP 发件端口是多少')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith('/assistant/messages', expect.objectContaining({
      content: 'SMTP 发件端口是多少', canvas_open: false, locale: 'zh-CN',
    }), expect.anything())
    expect(wrapper.text()).toContain('使用 465 端口。')
    expect(wrapper.text()).toContain('SMTP 配置')
    expect(wrapper.find('[data-testid="created-canvas"]').exists()).toBe(false)
  })

  it('requests human support through the conversation and receives a real-time reply without header switches', async () => {
    mocks.post.mockImplementation(async (path: string, body: any) => {
      if (path === '/assistant/messages') {
        state = { ...state, mode: 'human', items: [
          { id: 'ai:1', role: 'user', content: body.content, created_at_ms: 1 },
          { id: 'ai:2', role: 'assistant', content: '已转人工，客服会在这里回复。', created_at_ms: 2 },
        ] }
        return { code: 0, data: { mode: 'human', action: null } }
      }
      return { code: 0 }
    })
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="assistant-mode"]').exists()).toBe(false)
    expect(wrapper.get('header').text()).not.toContain('unifiedAssistant.transfer')
    await wrapper.get('textarea').setValue('请转人工')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith('/assistant/messages', expect.objectContaining({ content: '请转人工' }), expect.anything())
    expect(mocks.post.mock.calls.some(([path]) => path === '/assistant/mode')).toBe(false)
    expect(wrapper.get('header').text()).not.toContain('unifiedAssistant.backToAi')
    expect(wrapper.get('header').findAll('button')).toHaveLength(1)
    state.items = [{ id: 'human:12', role: 'human', human_id: 12, content: '我来帮你处理', created_at_ms: 3 }]
    await mocks.realtime?.()
    await flushPromises()
    expect(wrapper.text()).toContain('我来帮你处理')
    expect(mocks.post).toHaveBeenCalledWith('/live-chat/read', { last_read_message_id: 12 }, expect.anything())
  })

  it.each([true, false])('offers a handoff after an unresolved answer and preserves the draft for authenticated=%s', async (authenticated) => {
    mocks.user.isAuthenticated = authenticated
    state.items = [{ id: 'unresolved', role: 'assistant', content: '暂时无法确认，建议转人工客服核查。',
      action: { type: 'suggest_handoff' }, created_at_ms: 1 }]
    try {
      const wrapper = mountAssistant(); assistantVisible.value = true; await flushPromises()
      expect(wrapper.get('[data-testid="assistant-handoff"]').text()).toBe('unifiedAssistant.transfer')
      expect(mocks.post).not.toHaveBeenCalled()
      await wrapper.get('textarea').setValue('补充的问题描述')
      const images = authenticated ? [{ type: 'image', url: '/synthetic.png', filename: 'synthetic.png' }] : []
      ;(wrapper.vm as any).$.setupState.attachments = images
      let finish!: (value: unknown) => void
      mocks.post.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      await wrapper.get('[data-testid="assistant-handoff"]').trigger('click')
      expect(wrapper.get('[data-testid="assistant-handoff"]').attributes('disabled')).toBeDefined()
      await wrapper.get('[data-testid="assistant-handoff"]').trigger('click')
      expect(mocks.post).toHaveBeenCalledTimes(1)
      const [path, body, options] = mocks.post.mock.calls[0]
      expect(path).toBe('/assistant/mode')
      expect(body).toEqual({ mode: 'human', request_id: expect.any(String) })
      if (!authenticated) expect(options.headers['X-Guest-Chat-Token']).toBeTruthy()
      state.mode = 'human'
      finish({ code: 0, data: { mode: 'human' } }); await flushPromises()
      expect(wrapper.find('[data-testid="assistant-handoff"]').exists()).toBe(false)
      expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('补充的问题描述')
      expect((wrapper.vm as any).$.setupState.attachments).toEqual(images)
      expect(wrapper.get('header').text()).toContain('unifiedAssistant.human')
    } finally { mocks.user.isAuthenticated = true }
  })

  it('keeps a failed handoff available and retries with the original request id', async () => {
    state.items = [{ id: 'unresolved', role: 'assistant', content: '建议转人工。',
      action: { type: 'suggest_handoff' }, created_at_ms: 1 }]
    const wrapper = mountAssistant(); assistantVisible.value = true; await flushPromises()
    mocks.post.mockRejectedValueOnce(new Error('断线'))
    await wrapper.get('[data-testid="assistant-handoff"]').trigger('click'); await flushPromises()
    expect(wrapper.text()).toContain('断线')
    expect(wrapper.get('[data-testid="assistant-handoff"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('[data-testid="assistant-handoff"]').trigger('click'); await flushPromises()
    const requests = mocks.post.mock.calls.filter(([path]) => path === '/assistant/mode')
    expect(requests).toHaveLength(2)
    expect(requests[0][1].request_id).toBe(requests[1][1].request_id)
    expect(wrapper.find('[data-testid="assistant-handoff"]').exists()).toBe(false)
  })

  it('hides an older handoff suggestion when a new conversation message arrives', async () => {
    state.items = [{ id: 'unresolved', role: 'assistant', content: '建议转人工。',
      action: { type: 'suggest_handoff' }, created_at_ms: 1 }]
    const wrapper = mountAssistant(); assistantVisible.value = true; await flushPromises()
    expect(wrapper.find('[data-testid="assistant-handoff"]').exists()).toBe(true)
    state.items.push({ id: 'resolved', role: 'assistant', content: '已解决。', created_at_ms: 2 })
    await mocks.realtime?.(); await flushPromises()
    expect(wrapper.find('[data-testid="assistant-handoff"]').exists()).toBe(false)
  })

  it('creates a new handoff request when a later suggestion replaces a failed attempt', async () => {
    state.items = [{ id: 'unresolved', role: 'assistant', content: '建议转人工。',
      action: { type: 'suggest_handoff' }, created_at_ms: 1 }]
    const wrapper = mountAssistant(); assistantVisible.value = true; await flushPromises()
    mocks.post.mockRejectedValueOnce(new Error('断线'))
    await wrapper.get('[data-testid="assistant-handoff"]').trigger('click'); await flushPromises()
    state.items.push({ id: 'new-unresolved', role: 'assistant', content: '仍然失败，建议转人工。',
      action: { type: 'suggest_handoff' }, created_at_ms: 2 })
    await mocks.realtime?.(); await flushPromises()
    await wrapper.get('[data-testid="assistant-handoff"]').trigger('click'); await flushPromises()
    const requests = mocks.post.mock.calls.filter(([path]) => path === '/assistant/mode')
    expect(requests).toHaveLength(2)
    expect(requests[0][1].request_id).not.toBe(requests[1][1].request_id)
  })

  it('opens a new canvas from a short request using the existing generator', async () => {
    mocks.post.mockResolvedValue({ code: 0, data: { mode: 'ai', action: {
      type: 'workflow', message: '收到广告邮件就通知我', request_id: 'request_workflow_1',
    } } })
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('textarea').setValue('收到广告邮件就通知我')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await vi.dynamicImportSettled()
    await flushPromises()
    const canvas = wrapper.getComponent({ name: 'WorkflowCanvasEditor' })
    expect(canvas.props()).toMatchObject({ workflow: null, initialPrompt: '收到广告邮件就通知我', unified: true, autoSave: true })
    expect(wrapper.findAll('[data-testid="assistant-launcher"]')).toHaveLength(1)
  })

  it('edits the current canvas through the shared context and separates activities from answers', async () => {
    const messages = ref<any[]>([])
    const submit = vi.fn(async (text: string) => {
      messages.value.push({ role: 'user', text, created_at_ms: 4 }, {
        role: 'assistant', text: '已修改。', created_at_ms: 5,
        tools: [{ id: 'apply', tool: 'workflow_apply', status: 'completed' }],
      })
    })
    registerWorkflowAssistant({ name: ref('广告提醒'), messages, busy: ref(false), ready: ref(true), errors: ref([]), submit, stop: vi.fn() })
    mocks.post.mockImplementation(async (_path: string, body: any) => {
      state.items = [
        { id: 'ai:1', request_id: body.request_id, role: 'user', content: body.content, created_at_ms: 1 },
        { id: 'ai:2', request_id: body.request_id, role: 'assistant', content: '好，我来编排。', action: { type: 'workflow' }, created_at_ms: 2 },
      ]
      return { code: 0, data: { mode: 'ai', action: { type: 'workflow', message: body.content } } }
    })
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('textarea').setValue('再加一个归档')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(submit).toHaveBeenCalledWith('再加一个归档', { requestId: mocks.post.mock.calls[0][1].request_id, history: [] })
    expect(wrapper.findAll('[data-message-role="user"]')).toHaveLength(1)
    expect(wrapper.get('details').text()).toContain('workflowCanvas.activity_workflow_apply')
    expect(wrapper.text()).toContain('已修改。')
    expect(wrapper.find('[data-testid="created-canvas"]').exists()).toBe(false)
    expect(mocks.post.mock.calls[0][1].canvas_open).toBe(true)
  })

  it.each([true, false])('carries a clarification and its original goal into the next two editor requests (open=%s)', async open => {
    const goal = '帮我编排网站流程，目标是 https://example.invalid/form'
    const question = '要使用哪种邮箱接收通知？'
    const choice = '本站临时邮箱'
    const reply = '还需要填写哪些字段？'
    const history = [{ role: 'user', text: goal }, { role: 'assistant', text: question }]
    const authoring = ref<any[]>([])
    const submit = vi.fn(async (text: string, turn: any) => {
      authoring.value.push({ role: 'user', text, source_request_id: turn.requestId, created_at_ms: 5 },
        { role: 'assistant', text: reply, tools: [{ id: 'private', tool: 'workflow_read', status: 'completed' }], created_at_ms: 6 })
    })
    const editor = () => registerWorkflowAssistant({ name: ref('流程'), messages: authoring, busy: ref(false),
      ready: ref(true), errors: ref([]), submit, stop: vi.fn() })
    if (open) editor()
    mocks.post.mockImplementation(async (_path: string, body: any) => {
      const action = body.content === goal ? null : { type: 'workflow', message: body.content, request_id: body.request_id }
      const n = state.items.length
      state.items.push(
        { id: 'u' + n, request_id: body.request_id, role: 'user', content: body.content, canvas_session_id: body.canvas_session_id, created_at_ms: n + 1 },
        { id: 'a' + n, request_id: body.request_id, role: 'assistant', content: action ? '好，我来编排。' : question,
          action, clarification: !action, created_at_ms: n + 2 })
      return { code: 0, data: { mode: 'ai', action } }
    })
    const wrapper = mountAssistant(); assistantVisible.value = true; await flushPromises()
    const send = async (text: string) => {
      await wrapper.get('textarea').setValue(text)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
    }
    await send(goal)
    expect(submit).not.toHaveBeenCalled()
    await send(choice)
    const requestId = mocks.post.mock.calls[1][1].request_id
    if (!open) {
      await vi.dynamicImportSettled()
      const props = wrapper.getComponent({ name: 'WorkflowCanvasEditor' }).props()
      expect(props).toMatchObject({ initialPrompt: choice, initialTurn: { requestId, history } })
      editor()
      await submit(props.initialPrompt, props.initialTurn)
    }
    expect(submit).toHaveBeenCalledWith(choice, { requestId, history })
    expect(wrapper.findAll('[data-message-role="user"]').map(item => item.text().includes(choice)).filter(Boolean)).toHaveLength(1)
    await send('还要继续完成原来的流程')
    const previous = [{ role: 'user', text: choice }, { role: 'assistant', text: reply }]
    expect(mocks.post.mock.calls[2][1].canvas_history).toEqual([...history, ...previous])
    expect(submit.mock.calls[1][1].history).toEqual([...history, ...previous])
  })

  it('does not send a delayed request to a replacement canvas', async () => {
    let finish!: (value: unknown) => void
    mocks.post.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const submit = vi.fn()
    const editor = () => registerWorkflowAssistant({ name: ref('任务'), messages: ref([]), busy: ref(false),
      ready: ref(true), errors: ref([]), submit, stop: vi.fn() })
    editor()
    const wrapper = mountAssistant(); assistantVisible.value = true; await flushPromises()
    await wrapper.get('textarea').setValue('更新当前任务')
    await wrapper.get('form').trigger('submit')
    editor()
    finish({ code: 0, data: { mode: 'ai', action: { type: 'workflow', message: '更新当前任务' } } })
    await flushPromises()
    expect(submit).not.toHaveBeenCalled()
  })

  it('keeps the same request id when retrying a failed submission', async () => {
    mocks.post.mockRejectedValueOnce(new Error('断线'))
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('textarea').setValue('怎么添加邮箱')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('断线')
    expect(wrapper.findAll('[data-message-role="user"]')).toHaveLength(1)
    expect(wrapper.find('.assistant-pending').exists()).toBe(false)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const requests = mocks.post.mock.calls.filter(([path]) => path === '/assistant/messages')
    expect(requests).toHaveLength(2)
    expect(requests[0][1].request_id).toBe(requests[1][1].request_id)
    expect(wrapper.findAll('[data-message-role="user"]')).toHaveLength(1)
  })

  it('shows the user bubble before a slow reply and merges realtime confirmation without duplicates', async () => {
    let complete!: (value: unknown) => void
    mocks.post.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('textarea').setValue('在干吗')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[data-message-role="user"]').text()).toContain('在干吗')
    expect(wrapper.find('.assistant-pending').exists()).toBe(true)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('')
    await mocks.realtime?.()
    await flushPromises()
    expect(wrapper.get('[data-message-role="user"]').text()).toContain('在干吗')
    const requestId = mocks.post.mock.calls[0][1].request_id
    state.items = [{ id: 'ai:1', request_id: requestId, role: 'user', content: '在干吗', created_at_ms: Date.now() }]
    await mocks.realtime?.()
    await flushPromises()
    expect(wrapper.findAll('[data-message-role="user"]')).toHaveLength(1)
    await wrapper.get('textarea').setValue('下一条草稿')
    state.items.push({ id: 'ai:2', request_id: requestId, role: 'assistant', content: '我在', created_at_ms: Date.now() + 1 })
    complete({ code: 0, data: { mode: 'ai', action: null } })
    await flushPromises()
    expect(wrapper.findAll('[data-message-role="user"]')).toHaveLength(1)
    expect(wrapper.find('.assistant-pending').exists()).toBe(false)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('下一条草稿')
  })

  it('shows outgoing images immediately and keeps a new draft after a request fails', async () => {
    let reject!: (cause: Error) => void
    mocks.post.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    const image = { type: 'image', url: '/synthetic.png', filename: 'synthetic.png' }
    ;(wrapper.vm as any).$.setupState.attachments = [image]
    await nextTick()
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[data-message-role="user"] img').attributes('src')).toBe('/synthetic.png')
    expect(wrapper.find('.assistant-pending').exists()).toBe(true)
    expect(mocks.post.mock.calls[0][1].attachments).toEqual([image])
    await wrapper.get('textarea').setValue('保留这条新草稿')
    reject(new Error('断线'))
    await flushPromises()
    expect(wrapper.find('[data-message-role="user"] img').exists()).toBe(true)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('保留这条新草稿')
  })

  it('merges human message receipts even when the server omits the request id', async () => {
    state.mode = 'human'
    mocks.post.mockImplementationOnce(async (_path: string, body: any) => {
      state.items = [{ id: 'human:15', human_id: 15, role: 'user', content: body.content, created_at_ms: Date.now() }]
      return { code: 0, data: { mode: 'human', action: null } }
    })
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('textarea').setValue('还有一个问题')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.findAll('[data-message-role="user"]')).toHaveLength(1)
    await mocks.realtime?.()
    await flushPromises()
    expect(wrapper.findAll('[data-message-role="user"]')).toHaveLength(1)
  })

  it('refreshes an open human conversation at its idle deadline and removes the human status', async () => {
    vi.useFakeTimers()
    state.mode = 'human'
    state.human_idle_expires_at_ms = Date.now() + 900000
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('header').text()).toContain('unifiedAssistant.human')
    const requests = mocks.get.mock.calls.length
    await vi.advanceTimersByTimeAsync(899999)
    expect(mocks.get).toHaveBeenCalledTimes(requests)
    state = { ...state, mode: 'ai', human_idle_expires_at_ms: null }
    await vi.advanceTimersByTimeAsync(1)
    await flushPromises()
    expect(mocks.get).toHaveBeenCalledTimes(requests + 1)
    expect(wrapper.get('header').text()).not.toContain('unifiedAssistant.human')
    await vi.advanceTimersByTimeAsync(900000)
    expect(mocks.get).toHaveBeenCalledTimes(requests + 1)
  })

  it('does not send when an IME is composing', async () => {
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('textarea').setValue('收邮件')
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter', isComposing: true })
    expect(mocks.post).not.toHaveBeenCalled()
  })

  it('opens the image picker from the image button', async () => {
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    const picker = wrapper.get('input[type="file"]')
    const click = vi.spyOn(picker.element as HTMLInputElement, 'click').mockImplementation(() => {})
    await wrapper.get('button[aria-label="unifiedAssistant.image"]').trigger('click')
    expect(click).toHaveBeenCalledOnce()
    click.mockRestore()
  })

  it('loads the selected saved workflow when opening another conversation result', async () => {
    state.items = ['first', 'second'].map((id, index) => ({
      id, content: '流程已创建。', role: 'assistant', created_at_ms: index,
      action: { type: 'workflow', workflow_id: id, request_id: `request_${id}` },
    }))
    mocks.get.mockImplementation(async (path: string) => path.startsWith('/workflows/')
      ? { code: 0, data: { workflow_id: path.split('/').pop(), name: path.split('/').pop() } }
      : { code: 0, data: state })
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.findAll('button').find(item => item.text() === 'unifiedAssistant.openWorkflow')!.trigger('click')
    await vi.dynamicImportSettled()
    await flushPromises()
    const first = wrapper.getComponent({ name: 'WorkflowCanvasEditor' })
    expect(first.props('workflow').workflow_id).toBe('first')
    await wrapper.findAll('button').filter(item => item.text() === 'unifiedAssistant.openWorkflow')[1].trigger('click')
    await flushPromises()
    const second = wrapper.getComponent({ name: 'WorkflowCanvasEditor' })
    expect(second.props('workflow').workflow_id).toBe('second')
    expect((second.vm as any).$.uid).not.toBe((first.vm as any).$.uid)
  })
})

describe('cat launcher', () => {
  it('avoids node properties on the left while the palette is on the right', async () => {
    const saved = JSON.stringify({ x: 180, y: 260 })
    localStorage.setItem('unified_assistant_position', saved)
    const wrapper = mountAssistant()
    const propertiesSide = ref<'left' | 'right' | ''>('left')
    const unregister = registerWorkflowAssistant({ paletteRight: ref(true), propertiesSide, name: ref('任务'),
      messages: ref([]), busy: ref(false), ready: ref(true), errors: ref([]), submit: vi.fn(), stop: vi.fn() })
    await flushPromises()
    expect(wrapper.get('.unified-assistant').attributes('style')).toContain('left: 680px')
    propertiesSide.value = ''
    await nextTick()
    expect(wrapper.get('.unified-assistant').attributes('style')).toContain('left: 180px')
    expect(localStorage.getItem('unified_assistant_position')).toBe(saved)
    unregister()
  })

  it('keeps the default launcher clear of an expanded right node panel', async () => {
    const wrapper = mountAssistant()
    const paletteRight = ref(true)
    const unregister = registerWorkflowAssistant({ paletteRight, name: ref('任务'), messages: ref([]), busy: ref(false),
      ready: ref(true), errors: ref([]), submit: vi.fn(), stop: vi.fn() })
    await flushPromises()
    expect(wrapper.get('.unified-assistant').attributes('style')).toContain('left: 680px')
    paletteRight.value = false
    await nextTick()
    expect(wrapper.get('.unified-assistant').attributes('style')).toContain('right: 24px')
    unregister()
  })

  it.each([{ x: 18, y: 78 }, { x: 182, y: 262 }])('keeps the node column clear without changing the saved position %o', async point => {
    const saved = JSON.stringify(point)
    localStorage.setItem('unified_assistant_position', saved)
    const wrapper = mountAssistant()
    const unregister = registerWorkflowAssistant({ name: ref('任务'), messages: ref([]), busy: ref(false),
      ready: ref(true), errors: ref([]), submit: vi.fn(), stop: vi.fn() })
    await flushPromises()
    expect(wrapper.get('.unified-assistant').attributes('style')).toContain('right: 24px')
    unregister()
    await nextTick()
    expect(wrapper.get('.unified-assistant').attributes('style')).toContain('left: ' + point.x + 'px')
    expect(localStorage.getItem('unified_assistant_position')).toBe(saved)
  })

  it('greets once after a delay and dismisses without repeating', async () => {
    vi.useFakeTimers()
    const wrapper = mountAssistant()
    await flushPromises()
    await vi.advanceTimersByTimeAsync(19999)
    expect(wrapper.find('.assistant-greeting').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(wrapper.find('.assistant-greeting').exists()).toBe(true)
    await vi.advanceTimersByTimeAsync(8000)
    expect(wrapper.find('.assistant-greeting').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(60000)
    expect(wrapper.find('.assistant-greeting').exists()).toBe(false)
  })

  it('clamps a saved position and keeps the panel inside a narrow viewport', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 760 })
    localStorage.setItem('unified_assistant_position', '{"x":9999,"y":-500}')
    const wrapper = mountAssistant()
    await flushPromises()
    expect(wrapper.get('.unified-assistant').attributes('style')).toContain('left: 314px')
    expect(wrapper.get('.unified-assistant').attributes('style')).toContain('top: 12px')
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    const panel = wrapper.get('.unified-panel')
    expect(panel.attributes('style')).toContain('width: 366px')
    expect(panel.attributes('style')).toContain('left: 12px')
    expect(panel.attributes('style')).toContain('top: 12px')
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
  })

  it('drags and persists position without opening on the resulting click', async () => {
    const wrapper = mountAssistant()
    await flushPromises()
    const launcher = wrapper.get('[data-testid="assistant-launcher"]')
    pointer(launcher.element, 'pointerdown', 20, 20)
    pointer(window, 'pointermove', 110, 100)
    pointer(window, 'pointerup', 110, 100)
    await launcher.trigger('click')
    await nextTick()
    expect(assistantVisible.value).toBe(false)
    expect(JSON.parse(localStorage.getItem('unified_assistant_position') || '{}')).toEqual({ x: 90, y: 80 })
    await launcher.trigger('click')
    expect(assistantVisible.value).toBe(true)
  })

  it('drags the open panel from its header and restores its position after reopening and remounting', async () => {
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    const panel = wrapper.get('.unified-panel')
    vi.spyOn(panel.element, 'getBoundingClientRect').mockReturnValue({ left: 600, top: 144 } as DOMRect)
    pointer(wrapper.get('header h2').element, 'pointerdown', 650, 170)
    pointer(window, 'pointermove', 350, 90)
    pointer(window, 'pointerup', 350, 90)
    await flushPromises()
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('left: 300px')
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('top: 64px')
    expect(JSON.parse(localStorage.getItem('unified_assistant_panel_position') || '{}')).toEqual({ x: 300, y: 64 })
    await wrapper.get('header button').trigger('click')
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('left: 300px')
    wrapper.unmount()
    assistantVisible.value = false
    const restored = mountAssistant()
    await restored.get('[data-testid="assistant-launcher"]').trigger('click')
    expect(restored.get('.unified-panel').attributes('style')).toContain('left: 300px')
    expect(restored.get('.unified-panel').attributes('style')).toContain('top: 64px')
  })

  it('clamps panel dragging and resizing, ignores other pointers and cancels an interrupted drag', async () => {
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    const panel = wrapper.get('.unified-panel')
    vi.spyOn(panel.element, 'getBoundingClientRect').mockReturnValue({ left: 600, top: 144 } as DOMRect)
    pointer(wrapper.get('header').element, 'pointerdown', 650, 170)
    pointer(window, 'pointermove', 950, 500, 2)
    await nextTick()
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('left: 600px')
    pointer(window, 'pointermove', -1000, -1000)
    await nextTick()
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('left: 12px')
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('top: 12px')
    pointer(window, 'pointercancel', -1000, -1000)
    await nextTick()
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('left: 600px')
    expect(localStorage.getItem('unified_assistant_panel_position')).toBeNull()
    vi.spyOn(wrapper.get('.unified-panel').element, 'getBoundingClientRect').mockReturnValue({ left: 600, top: 144 } as DOMRect)
    pointer(wrapper.get('header').element, 'pointerdown', 650, 170)
    pointer(window, 'pointermove', 5000, 5000)
    pointer(window, 'pointerup', 5000, 5000)
    await nextTick()
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('left: 612px')
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('top: 156px')
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 700 })
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('left: 12px')
    expect(wrapper.get('.unified-panel').attributes('style')).toContain('top: 88px')
  })

  it('keeps the minimize button clickable without starting a panel drag', async () => {
    const wrapper = mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    await flushPromises()
    const button = wrapper.get('header button')
    pointer(button.element, 'pointerdown', 980, 160)
    pointer(window, 'pointermove', 500, 300)
    pointer(window, 'pointerup', 500, 300)
    await button.trigger('click')
    expect(assistantVisible.value).toBe(false)
    expect(localStorage.getItem('unified_assistant_panel_position')).toBeNull()
  })
})

describe('workspace assistant dock', () => {
  it('waits for a visible pane before reading messages and respects a reader who scrolled up', async () => {
    let resize!: () => void
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback }
      observe() {}
      disconnect = disconnect
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    assistantDock.value = { element: host, detailOpen: false }
    state = { mode: 'human', unread_count: 1, items: [
      { id: 'human:22', human_id: 22, role: 'human', content: '客服回复', created_at_ms: 1 }
    ] }
    const wrapper = mountAssistant()
    try {
      await flushPromises()
      const list = wrapper.get('.assistant-messages')
      const area = list.element as HTMLElement
      let height = 0
      Object.defineProperties(area, {
        clientHeight: { get: () => height },
        scrollHeight: { get: () => height ? 900 : 0 },
      })
      resize()
      expect(mocks.post).not.toHaveBeenCalled()
      height = 300
      resize()
      await flushPromises()
      expect(area.scrollTop).toBeGreaterThanOrEqual(600)
      expect(mocks.post).toHaveBeenCalledWith('/live-chat/read', { last_read_message_id: 22 }, expect.anything())
      area.scrollTop = 110
      await list.trigger('scroll')
      height = 200
      resize()
      expect(area.scrollTop).toBe(110)
      await wrapper.get('header button').trigger('click')
      expect(disconnect).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps automatic dock visibility from opening a floating panel on another page', async () => {
    const host=document.createElement('div');document.body.appendChild(host)
    assistantDock.value={element:host,detailOpen:false}
    const wrapper=mountAssistant();await flushPromises()
    expect(wrapper.get('.unified-panel').classes()).toContain('assistant-docked')
    assistantDock.value=null;await nextTick()
    expect(assistantVisible.value).toBe(false)
    expect(wrapper.find('.unified-panel').exists()).toBe(false)
    expect(localStorage.getItem('unified_assistant_minimized')).toBeNull()
    assistantDock.value={element:host,detailOpen:false};await nextTick()
    expect(wrapper.get('.unified-panel').classes()).toContain('assistant-docked')
  })

  it('persists an explicit collapse across page changes and remounts until manually reopened', async () => {
    const wrapper=mountAssistant()
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click');await flushPromises()
    await wrapper.get('header button').trigger('click')
    expect(localStorage.getItem('unified_assistant_minimized')).toBe('1')
    wrapper.unmount()
    assistantVisible.value=true
    const restored=mountAssistant();await flushPromises()
    expect(restored.find('.unified-panel').exists()).toBe(false)
    const host=document.createElement('div');document.body.appendChild(host)
    assistantDock.value={element:host,detailOpen:false};await nextTick()
    expect(restored.find('.unified-panel').exists()).toBe(false)
    expect(restored.get('.assistant-dock-reopen').text()).toContain('workflowCanvas.frames.expand')
    await restored.get('.assistant-dock-reopen').trigger('click');await flushPromises()
    expect(localStorage.getItem('unified_assistant_minimized')).toBe('0')
    expect(restored.get('.unified-panel').classes()).toContain('assistant-docked')
    await restored.get('.unified-panel').trigger('keydown',{key:'Escape'});await nextTick()
    expect(localStorage.getItem('unified_assistant_minimized')).toBe('1')
    assistantDock.value=null;await nextTick()
    expect(restored.find('.unified-panel').exists()).toBe(false)
    await restored.get('[data-testid="assistant-launcher"]').trigger('click');await flushPromises()
    expect(localStorage.getItem('unified_assistant_minimized')).toBe('0')
    expect(restored.get('.unified-panel').classes()).not.toContain('assistant-docked')
  })

  it('keeps the assistant available when the user opens workflow authoring from the dock', async () => {
    const host=document.createElement('div');document.body.appendChild(host)
    assistantDock.value={element:host,detailOpen:false}
    const wrapper=mountAssistant();await flushPromises()
    registerWorkflowAssistant({name:ref('Workflow'),messages:ref([]),busy:ref(false),ready:ref(true),errors:ref([]),submit:vi.fn(),stop:vi.fn()})
    await nextTick()
    expect(assistantVisible.value).toBe(true)
    expect(wrapper.get('.unified-panel').classes()).not.toContain('assistant-docked')
  })

  it('opens in the empty detail column without unrelated tools and yields to selected mail', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    assistantDock.value = { element: host, detailOpen: false }
    const wrapper = mountAssistant()
    await flushPromises()
    expect(wrapper.get('.unified-panel').classes()).toContain('assistant-docked')
    expect(wrapper.find('.assistant-suggestions').exists()).toBe(false)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('')
    expect(mocks.post).not.toHaveBeenCalled()
    assistantDock.value = { element: host, detailOpen: true }
    await nextTick()
    expect(assistantVisible.value).toBe(false)
    expect(wrapper.find('.unified-panel').exists()).toBe(false)
    await wrapper.get('[data-testid="assistant-launcher"]').trigger('click')
    expect(wrapper.get('.unified-panel').classes()).not.toContain('assistant-docked')
    assistantDock.value = { element: host, detailOpen: false }
    await nextTick()
    expect(wrapper.get('.unified-panel').classes()).toContain('assistant-docked')
    await wrapper.get('header button').trigger('click')
    expect(wrapper.find('.unified-panel').exists()).toBe(false)
    await wrapper.get('.assistant-dock-reopen').trigger('click')
    expect(wrapper.find('.unified-panel').exists()).toBe(true)
  })
})

it('hosts admin support in the header and releases it when minimized or undocked', async () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  assistantDock.value = { element: host, detailOpen: false }
  mocks.user.user.is_admin = true
  try {
    const wrapper = mountAssistant()
    await flushPromises()
    expect(assistantSupportHost.value).toBe(wrapper.get('.assistant-header .assistant-support-host').element)
    await wrapper.get('.assistant-header button').trigger('click')
    expect(assistantSupportHost.value).toBeNull()
    await wrapper.get('.assistant-dock-reopen').trigger('click')
    expect(assistantSupportHost.value).toBe(wrapper.get('.assistant-header .assistant-support-host').element)
    assistantDock.value = null
    await nextTick()
    expect(assistantSupportHost.value).toBeNull()
  } finally {
    mocks.user.user.is_admin = false
    host.remove()
  }
})
