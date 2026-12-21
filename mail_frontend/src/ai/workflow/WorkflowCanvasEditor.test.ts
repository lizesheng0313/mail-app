import { chooseOption } from '@/components/CustomSelect/testUtils'
import { flushPromises, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Editor from './WorkflowCanvasEditor.vue'
import WorkflowGraph from './WorkflowGraph.vue'
import WorkflowBrowser from './WorkflowBrowser.vue'
import WorkflowNodeConfig from './WorkflowNodeConfig.vue'
import MailboxPicker from '@/components/Mail/MailboxPicker/index.vue'
import WorkflowTriggers from './WorkflowTriggers.vue'
import WorkflowTriggerInput from './WorkflowTriggerInput.vue'
import WorkflowRunLog from './WorkflowRunLog.vue'
import WorkflowRunLogPanel from './WorkflowRunLogPanel.vue'
import { normalizeDraft, savePayload } from './model'
import { blankFrame, frameTree } from './frameCanvas'
import { workflowAssistant } from '@/services/unifiedAssistant'
import { workflowHistory } from '@/components/UnifiedAssistant/workflowHistory'

const mocks = vi.hoisted(() => ({
  catalog: vi.fn(), apply: vi.fn(), validate: vi.fn(), preview: vi.fn(), run: vi.fn(), versions: vi.fn(), version: vi.fn(),
  createWorkflow: vi.fn(), updateWorkflow: vi.fn(), getWorkflow: vi.fn(), executeWorkflow: vi.fn(), exportWorkflow: vi.fn(), streamChat: vi.fn(), streamRun: vi.fn(),
  message: vi.fn(), get: vi.fn(), post: vi.fn(), desktop: vi.fn(), registerBrowser: vi.fn()
}))
vi.mock('@/services/realtimeClient', () => ({ ensureDesktopBrowser: mocks.registerBrowser }))
vi.mock('./api', () => ({ authoringApi: mocks, streamChat: mocks.streamChat, streamRun: mocks.streamRun }))
vi.mock('@/api/workflow', () => ({ workflowApi: mocks }))
vi.mock('@/utils/message', () => ({ showMessage: mocks.message }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get, post: mocks.post } }))
vi.mock('@/services/clientPlatform', () => ({ isTauri: mocks.desktop }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => 'Chrome' }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'zh-CN' } }) }))

const legacy = {
  workflow_id: 'existing', name: '旧工作流', description: '备注', updated_at: 123,
  steps: [
    { step_id: 'email', plugin_id: 'email_content_extractor', action: 'extract_urls_from_email',
      name: '链接', config: { enabled: false }, parameters: { return_index: 0, flag: false, missing: null },
      output_name: 'link', group_id: 'first', conditions: [{ type: 'exists', field: 'email' }] },
    { step_id: 'browser', plugin_id: 'web_crawler_plugin', action: 'navigate_to_url',
      name: '打开网页', config: { headless: false }, parameters: { url: '${link}' }, depends_on: ['email'] },
    { step_id: 'again', plugin_id: 'email_content_extractor', action: 'extract_urls_from_email',
      name: '再提取', config: { enabled: true }, parameters: { source: 'subject' } }
  ],
  variables: { unchanged: [0, false] }, settings: { other: { flag: false } }
}
const button = (wrapper: any, label: string) => wrapper.findAll('button').find((item: any) => item.text() === label)!
beforeEach(() => {
  vi.resetAllMocks()
  mocks.desktop.mockReturnValue(false)
  mocks.registerBrowser.mockResolvedValue('ready')
  mocks.catalog.mockResolvedValue({ code: 0, data: {
    tools: [{ name: 'extract', title: '邮件提取', plugin_id: 'email_content_extractor', action: 'extract_urls_from_email' }],
    skills: [], agent_ready: true
  } })
  mocks.streamRun.mockResolvedValue(undefined)
  mocks.validate.mockResolvedValue({ code: 0, data: { errors: [] } })
  mocks.updateWorkflow.mockResolvedValue({ code: 0, data: { workflow_id: 'existing' } })
  mocks.getWorkflow.mockResolvedValue({ code: 0, data: { ...legacy, updated_at: 124 } })
})

describe('canvas workflow migration', () => {
  it('blocks save and run on rejected registration, then submits once when the desktop recovers', async () => {
    mocks.desktop.mockReturnValue(true)
    const workflow = { name: '桌面流程', steps: [{ step_id: 'open', name: '打开网址',
      plugin_id: 'local_browser', action: 'open_browser', parameters: {} }] }
    mocks.registerBrowser.mockResolvedValueOnce('loginRequired').mockResolvedValueOnce('offline')
    mocks.run.mockResolvedValue({ code: 0, data: { status: 'executing', execution_id: 20 } })
    const wrapper = shallowMount(Editor, { props: { workflow } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('workflowBrowser.loginRequired')
    expect(mocks.createWorkflow).not.toHaveBeenCalled()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('workflowBrowser.offline')
    expect(mocks.run).not.toHaveBeenCalled()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    expect(mocks.run).toHaveBeenCalledOnce()
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('adds only available steps in the manual editor without asking the assistant or running the task', async () => {
    mocks.catalog.mockResolvedValue({ code: 0, data: { agent_ready: false, tools: [
      { name: 'extract', title: '提取邮件链接', workflow_visible: true, plugin_id: 'email_content_extractor', action: 'extract_urls_from_email' },
      { name: 'hidden', title: '隐藏能力', workflow_visible: false },
      { name: 'browser', title: '浏览器', category: 'browser', workflow_visible: true },
      { name: 'desktop', title: '桌面端', desktop_only: true, workflow_visible: true }
    ] } })
    const draft = normalizeDraft({ steps: [legacy.steps[0]] })
    mocks.apply.mockResolvedValue({ code: 0, data: draft })
    const wrapper = shallowMount(Editor, { props: { unified: true }, global: { stubs: { WorkflowNodePicker: false, WorkflowNodeCard: false } } })
    await flushPromises()
    const picker = wrapper.get('aside')
    expect(wrapper.get('header').find('select, [role="combobox"]').exists()).toBe(false)
    expect(wrapper.get('header').text()).not.toContain('workflowBrowser.title')
    expect(picker.text()).not.toMatch(/隐藏能力|桌面端|浏览器/)
    expect(wrapper.findComponent(WorkflowBrowser).exists()).toBe(false)
    await picker.get('input[type=search]').setValue('附件')
    expect(picker.text()).not.toContain('workflowCanvas.extraction.title')
    await picker.get('input[type=search]').setValue('链接')
    await button(picker, 'workflowCanvas.extraction.title').trigger('click')
    await flushPromises()
    expect(mocks.apply).toHaveBeenCalledWith(expect.objectContaining({ steps: [] }), [
      { op: 'add_action', tool: 'extract', parameters: {}, title: 'workflowCanvas.extraction.title' }
    ], false)
    expect(wrapper.getComponent(WorkflowGraph).props('draft').steps).toHaveLength(1)
    expect(mocks.streamChat).not.toHaveBeenCalled()
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('builds a loop from the palette, protects main-only actions and appends an inner node on the same canvas', async () => {
    const loop = { name: 'repeat', title: '循环', plugin_id: 'builtin:loop', action: 'loop', workflow_visible: true }
    const log = { name: 'print', title: '日志输出', plugin_id: 'builtin:log', action: 'log', workflow_visible: true }
    const input = { name: 'prompt', title: '输入', plugin_id: 'mail:request_mailboxes', action: 'request_mailboxes',
      workflow_visible: true, interactive: true, _meta: { root_only: true } }
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [loop, log, input] } })
    mocks.apply.mockImplementationOnce((_, [op]) => ({ code: 0, data: normalizeDraft({ steps: [
      { step_id: 'batch', plugin_id: loop.plugin_id, action: loop.action, name: op.title, parameters: op.parameters }
    ] }) })).mockResolvedValueOnce({ code: 0, data: normalizeDraft({ steps: [
      { step_id: 'inside', plugin_id: log.plugin_id, action: log.action, name: log.title, parameters: {} }
    ] }) })
    const wrapper = shallowMount(Editor, { global: { stubs: { WorkflowNodePicker: false, WorkflowNodeCard: false } } })
    try {
      await flushPromises()
      const graph = wrapper.getComponent(WorkflowGraph)
      expect(wrapper.get('[data-category=frames] > button').attributes('aria-expanded')).toBe('false')
      await wrapper.get('[data-category=frames] > button').trigger('click')
      expect(wrapper.find('[data-tool-name="frame:group"]').exists()).toBe(false)
      await wrapper.get('[data-category=frames] [data-tool-name=repeat]').trigger('click')
      await flushPromises()
      expect(mocks.apply.mock.calls[0][1][0].parameters).toMatchObject({ count: 1, workflow: { steps: [] } })
      expect(mocks.apply.mock.calls[0][2]).toBe(true)
      await button(wrapper, 'workflowCanvas.run').trigger('click')
      expect(wrapper.text()).toContain('workflowCanvas.frames.empty')
      expect(mocks.run).not.toHaveBeenCalled()
      await wrapper.get('[data-category=utility] > button').trigger('click')
      await wrapper.get('[data-tool-name=prompt]').trigger('click')
      expect(wrapper.text()).toContain('workflowCanvas.frames.mainOnly')
      expect(mocks.apply).toHaveBeenCalledOnce()
      const inner = graph.props('draft').steps[0].parameters.workflow
      expect(inner.steps).toHaveLength(0)
      await wrapper.get('[data-tool-name=print]').trigger('click')
      await flushPromises()
      expect(mocks.apply.mock.calls[1][0]).toBe(inner)
      expect(mocks.apply.mock.calls[1][2]).toBe(true)
      expect(graph.props('selectedId')).toBe('step:batch/step%3Ainside')
      expect(frameTree(graph.props('draft')).hidden.size).toBe(0)
      expect(graph.props('draft').steps).toHaveLength(1)
      expect(graph.props('draft').steps[0].parameters.workflow.steps[0].action).toBe('log')
      expect(wrapper.findAllComponents(WorkflowGraph)).toHaveLength(1)
      await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
      expect(graph.props('draft').steps[0].parameters.workflow.steps).toEqual([])
      await wrapper.get('button[aria-label="workflowCanvas.redo"]').trigger('click')
      expect(graph.props('draft').steps[0].parameters.workflow.steps).toHaveLength(1)
    } finally { wrapper.unmount() }
  })

  it('reveals a nested empty frame when validation directs the user to it', async () => {
    const frame = (step_id: string, workflow: ReturnType<typeof normalizeDraft>) => ({
      step_id, plugin_id: 'builtin:subworkflow', action: 'subworkflow', parameters: { workflow }
    })
    const workflow = normalizeDraft({ name: '外层任务', steps: [
      frame('outer', normalizeDraft({ steps: [frame('inner', blankFrame('子流程'))] }))
    ] })
    const wrapper = shallowMount(Editor, { props: { workflow } })
    try {
      await flushPromises()
      const graph = wrapper.getComponent(WorkflowGraph)
      const inner = 'step:outer/step%3Ainner'
      expect(frameTree(graph.props('draft')).hidden.has(inner)).toBe(true)
      await button(wrapper, 'workflowCanvas.run').trigger('click')
      await flushPromises()
      expect(frameTree(graph.props('draft')).hidden.has(inner)).toBe(false)
      expect(graph.props('selectedId')).toBe(inner)
      expect(mocks.run).not.toHaveBeenCalled()
    } finally { wrapper.unmount() }
  })

  it('drops a palette card into the pointed frame once even when a native drag and click follow', async () => {
    const workflow = normalizeDraft({ steps: ['first', 'second'].map(step_id => ({
      step_id, plugin_id: 'builtin:subworkflow', action: 'subworkflow', parameters: { workflow: blankFrame(step_id) }
    })) })
    const entry = frameTree(workflow).nodes.get('step:second')!
    const log = { name: 'print', title: '日志输出', plugin_id: 'builtin:log', action: 'log', workflow_visible: true }
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [log] } })
    mocks.apply.mockResolvedValue({ code: 0, data: normalizeDraft({ name: 'second', steps: [
      { step_id: 'inside', plugin_id: log.plugin_id, action: log.action, name: log.title, parameters: {} }
    ] }) })
    const project = () => ({ x: entry.absolute.x + 80, y: entry.absolute.y + 100 })
    const wrapper = shallowMount(Editor, { props: { workflow }, global: { stubs: {
      WorkflowNodePicker: false, WorkflowNodeCard: false,
      WorkflowGraph: { name: 'WorkflowGraph', props: ['draft'], template: '<div />', methods: { project } }
    } } })
    const previous = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => wrapper.get('main').element })
    try {
      await flushPromises()
      await wrapper.get('[data-category=utility] > button').trigger('click')
      const card = wrapper.get('[data-tool-name=print]')
      const pointer = (name: string, x: number) => new MouseEvent(name, { clientX: x, clientY: 120, bubbles: true, cancelable: true })
      card.element.dispatchEvent(pointer('pointerdown', 40))
      const transfer = { setData: vi.fn() }
      await card.trigger('dragstart', { dataTransfer: transfer })
      expect(transfer.setData).not.toHaveBeenCalled()
      window.dispatchEvent(pointer('pointermove', 550))
      window.dispatchEvent(pointer('pointerup', 550))
      window.dispatchEvent(pointer('click', 550))
      await flushPromises()
      expect(mocks.apply).toHaveBeenCalledOnce()
      expect(mocks.apply.mock.calls[0][0].name).toBe('second')
      const steps = wrapper.getComponent({ name: 'WorkflowGraph' }).props('draft').steps
      expect(steps[0].parameters.workflow.steps).toHaveLength(0)
      expect(steps[1].parameters.workflow.steps).toHaveLength(1)
    } finally {
      if (previous) Object.defineProperty(document, 'elementFromPoint', previous)
      else Reflect.deleteProperty(document, 'elementFromPoint')
      wrapper.unmount()
    }
  })

  it('adds an independent arrival node with a single owned mailbox reference and retains its wait settings', async () => {
    const item = { name: 'wait', title: '等待邮件', category: 'email', plugin_id: 'mail:wait_email',
      action: 'wait_email', workflow_visible: true, inputSchema: { properties: {
        mailbox: { type: 'object' }, timeout: { type: 'integer', default: 60 }, since: { type: 'string', default: 'start' }
      } } }
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [item] } })
    mocks.apply.mockImplementationOnce((_, [op]) => ({ code: 0, data: normalizeDraft({ steps: [
      { step_id: 'arrival', plugin_id: item.plugin_id, action: item.action, name: item.title, parameters: op.parameters }
    ] }) }))
    const wrapper = shallowMount(Editor, { global: { stubs: {
      WorkflowNodePicker: false, WorkflowNodeCard: false, WorkflowNodeConfig: false
    } } })
    try {
      await flushPromises()
      await wrapper.get('[data-category=mail] > button').trigger('click')
      await wrapper.get('[data-tool-name=wait]').trigger('click')
      await flushPromises()
      const picker = wrapper.getComponent(MailboxPicker)
      expect(picker.props('single')).toBe(true)
      picker.vm.$emit('update:modelValue', [{ type: 'hosted', id: 9, email: 'private@example.test' }])
      await flushPromises()
      const draft = wrapper.getComponent(WorkflowGraph).props('draft')
      expect(draft.steps[0].parameters).toEqual({ mailbox: { type: 'hosted', id: 9 }, timeout: 60, since: 'start' })
      expect(JSON.stringify(draft)).not.toContain('private@example.test')
      expect(wrapper.find('[data-field="parameters:mailbox"]').exists()).toBe(false)
      expect(mocks.run).not.toHaveBeenCalled()
    } finally { wrapper.unmount() }
  })

  it('finds the reusable mailbox node, keeps only references and undoes edits', async () => {
    const item = { name: 'mail_select_mailboxes__select_mailboxes', title: '选择邮箱', category: 'email',
      plugin_id: 'mail:select_mailboxes', action: 'select_mailboxes', workflow_visible: true,
      inputSchema: { properties: { mode: { default: 'multiple' }, mailboxes: { type: 'array' } } } }
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [item] } })
    mocks.apply.mockResolvedValue({ code: 0, data: normalizeDraft({ steps: [
      { step_id: 'pick', name: item.title, plugin_id: item.plugin_id, action: item.action, parameters: { mode: 'multiple' } }
    ] }) })
    const wrapper = shallowMount(Editor, { global: { stubs: { WorkflowNodePicker: false, WorkflowNodeCard: false } } })
    await flushPromises()
    await wrapper.get('aside input[type=search]').setValue('Outlook')
    const card = wrapper.get('[data-category=mail] [draggable=true]')
    await card.trigger('click')
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    expect(graph.props('selectedId')).toBe('step:pick')
    const ref = { type: 'external', id: 7 }
    wrapper.getComponent(WorkflowNodeConfig).vm.$emit('mailboxes', { mode: 'single', mailboxes: [{ ...ref, email: 'private@example.test' }] })
    await flushPromises()
    expect(graph.props('draft').steps[0].parameters).toEqual({ mode: 'single', mailboxes: [ref] })
    expect(JSON.stringify(savePayload(graph.props('draft')))).not.toContain('private@example.test')
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(graph.props('draft').steps[0].parameters).toEqual({ mode: 'multiple' })
    wrapper.unmount()
  })

  it('inserts a local browser card directly into the draft and undoes both the node and device binding', async () => {
    mocks.desktop.mockReturnValue(true)
    const item = { name: 'local_browser__open_browser', title: '打开网址', category: 'browser',
      plugin_id: 'local_browser', action: 'open_browser', workflow_visible: true,
      inputSchema: { properties: { url: { type: 'string' }, viewport_width: { default: 1280 } } } }
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [item], agent_ready: false } })
    mocks.apply.mockResolvedValue({ code: 0, data: normalizeDraft({ steps: [
      { step_id: 'open', name: item.title, plugin_id: item.plugin_id, action: item.action }
    ] }) })
    const wrapper = shallowMount(Editor, { global: { stubs: { WorkflowNodePicker: false, WorkflowNodeCard: false } } })
    await vi.dynamicImportSettled()
    await flushPromises()
    await wrapper.get('[data-category=browser] > button').trigger('click')
    await wrapper.get('[data-category=browser] .palette-grid button').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(WorkflowBrowser).exists()).toBe(false)
    expect(mocks.apply).toHaveBeenCalledWith(expect.anything(), [
      { op: 'add_action', tool: item.name, parameters: { viewport_width: 1280 } }
    ], false)
    const graph = wrapper.getComponent(WorkflowGraph)
    expect(graph.props('selectedId')).toBe('step:open')
    expect(graph.props('draft').settings.local_browser_device).toMatch(/^[a-f0-9]{32}$/)
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(graph.props('draft').steps).toEqual([])
    expect(graph.props('draft').settings.local_browser_device).toBeUndefined()
    wrapper.unmount()
  })

  it('drops a node card at the projected cursor without disturbing existing nodes or links, then undoes it', async () => {
    const workflow = normalizeDraft(legacy)
    workflow.settings.workflow_canvas.nodes[1].position = { x: -150, y: 825 }
    const updated = normalizeDraft(workflow)
    updated.steps.push({ step_id: 'new', name: '邮件提取' })
    updated.settings.workflow_canvas.nodes.push({
      id: 'step:new', kind: 'action', step_id: 'new', title: '邮件提取', position: { x: 0, y: 0 }
    })
    mocks.apply.mockResolvedValue({ code: 0, data: updated })
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [
      { name: 'extract', title: '邮件提取', workflow_visible: true, category: 'email' }
    ] } })
    const project = vi.fn(({ x, y }) => ({ x: x - 256, y: y - 44 }))
    const wrapper = shallowMount(Editor, { props: { workflow }, global: { stubs: {
      WorkflowNodePicker: false, WorkflowNodeCard: false, WorkflowGraph: { name: 'WorkflowGraph', props: ['draft'], template: '<div />', methods: { project } }
    } } })
    await flushPromises()
    await wrapper.get('[data-category=mail] > button').trigger('click')
    const card = button(wrapper.get('aside'), '邮件提取')
    const transfer = { setData: vi.fn(), getData: () => 'extract' }
    const drop = () => wrapper.get('main').trigger('drop', { dataTransfer: transfer, clientX: 800, clientY: 350 })
    await drop()
    expect(mocks.apply).not.toHaveBeenCalled()
    await card.trigger('dragstart', { dataTransfer: transfer })
    await drop()
    await flushPromises()
    expect(project).toHaveBeenCalledWith({ x: 800, y: 350 })
    const graph = wrapper.getComponent({ name: 'WorkflowGraph' })
    const current = graph.props('draft').settings.workflow_canvas
    expect(current.nodes.slice(0, -1)).toEqual(workflow.settings.workflow_canvas.nodes)
    expect(current.nodes[current.nodes.length - 1].position).toEqual({ x: 422, y: 264 })
    expect(current.edges).toEqual(workflow.settings.workflow_canvas.edges)
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(graph.props('draft').steps).toEqual(workflow.steps)
    wrapper.unmount()
  })

  it('opens the full template from the right and returns to the original draft and history', async () => {
    const workflow = normalizeDraft(legacy)
    const wrapper = shallowMount(Editor, { props: { workflow, unified: true }, global: { stubs: {
      WorkflowNodePicker: false, WorkflowNodeCard: false, HoverTooltip: false
    } } })
    try {
      await flushPromises()
      wrapper.getComponent(WorkflowGraph).vm.$emit('move', 'step:email', { x: 31, y: 82 })
      await wrapper.get('[aria-label="workflowCanvas.dockRight"]').trigger('click')
      expect(wrapper.get('aside').classes()).toContain('order-last')
      const card = wrapper.get('[data-category="templates"] button[draggable="true"]')
      const transfer = { setData: vi.fn(), getData: () => 'template:auxiliary' }
      await card.trigger('dragstart', { dataTransfer: transfer })
      await wrapper.get('main').trigger('drop', { dataTransfer: transfer, clientX: 600, clientY: 444 })
      const template = wrapper.getComponent(WorkflowGraph).props('draft')
      expect(template.steps).toHaveLength(7)
      expect(template.workflow_id).toBeUndefined()
      expect(template.steps.some(step => step.plugin_id === 'builtin:condition')).toBe(true)
      expect(wrapper.get('aside').text()).toContain('workflowCanvas.pickNode')
      await wrapper.get('button[aria-label="workflowCanvas.templates.back"]').trigger('click')
      await flushPromises()
      const graph = wrapper.getComponent(WorkflowGraph)
      expect(graph.props('draft').settings.workflow_canvas.nodes[1].position).toEqual({ x: 31, y: 82 })
      await wrapper.get('[aria-label="workflowCanvas.undo"]').trigger('click')
      expect(graph.props('draft')).toEqual(workflow)
      expect(mocks.apply).not.toHaveBeenCalled()
      expect(mocks.streamChat).not.toHaveBeenCalled()
      expect(mocks.post).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
      localStorage.removeItem('workflow_node_panel_side')
    }
  })

  it('reports an unavailable model through the shared assistant without saving an empty workflow', async () => {
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [], skills: [], agent_ready: false } })
    const wrapper = shallowMount(Editor, { props: { unified: true, autoSave: true, initialPrompt: '收到邮件就归档' } })
    await flushPromises()
    expect(workflowAssistant.value?.errors.value).toEqual(['workflowCanvas.agentUnavailable'])
    expect(mocks.streamChat).not.toHaveBeenCalled()
    expect(mocks.createWorkflow).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('forwards private context to the editor and restores it by request id without copying it into saved steps', async () => {
    const goal = '处理 https://example.invalid/order 的订单通知'
    const items = [
      { role: 'user', content: goal, request_id: 'ask_goal', created_at_ms: 1 },
      { role: 'assistant', content: '请选择邮箱类型', request_id: 'ask_goal', clarification: true, created_at_ms: 2 },
      { role: 'user', content: '本站临时邮箱', request_id: 'use_mail', created_at_ms: 3 },
      { role: 'assistant', content: '好，我来创建流程。', request_id: 'use_mail', action: { type: 'workflow' }, created_at_ms: 4 },
    ]
    const initialTurn = { requestId: 'use_mail', history: workflowHistory(items, [], 'use_mail') }
    const generated = normalizeDraft({ name: '订单通知', steps: [legacy.steps[0]] })
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => {
      event({ type: 'draft', draft: generated })
      event({ type: 'text', text: '还有哪些条件？' })
    })
    mocks.createWorkflow.mockResolvedValue({ code: 0, data: { workflow_id: 'created' } })
    mocks.getWorkflow.mockResolvedValue({ code: 0, data: { ...generated, workflow_id: 'created', updated_at: 1 } })
    const wrapper = shallowMount(Editor, { props: { unified: true, autoSave: true, initialPrompt: '本站临时邮箱', initialTurn } })
    await flushPromises()
    const history = [{ role: 'user', text: goal }, { role: 'assistant', text: '请选择邮箱类型' }]
    expect(mocks.streamChat.mock.calls[0].slice(1, 3)).toEqual(['本站临时邮箱', history])
    const saved = mocks.createWorkflow.mock.calls[0][0]
    expect(JSON.stringify(saved)).not.toContain(goal)
    expect(saved.settings.workflow_assistant.messages).toHaveLength(2)
    expect(saved.settings.workflow_assistant.messages[0].source_request_id).toBe('use_mail')
    wrapper.unmount()

    const reopened = shallowMount(Editor, { props: { workflow: saved, unified: true } })
    await flushPromises()
    const active = workflowAssistant.value!
    const turn = { requestId: 'follow_up', history: workflowHistory(items, active.messages.value, 'follow_up') }
    await active.submit('只处理今天的', turn)
    expect(mocks.streamChat.mock.calls[1].slice(1, 3)).toEqual(['只处理今天的', [
      ...history, { role: 'user', text: '本站临时邮箱' }, { role: 'assistant', text: '还有哪些条件？' },
    ]])
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    reopened.unmount()
  })

  it('shares one assistant with the global panel and automatically saves an AI-generated flow with triggers paused', async () => {
    const generated = normalizeDraft({ name: '广告提醒', steps: [legacy.steps[0]] })
    generated.settings.workflow_canvas.execution = 'graph'
    generated.settings.workflow_triggers = { managed: true, dirty: true, items: [{
      id: 'new_trigger', name: '广告邮件', trigger_type: 'email', is_enabled: true,
      trigger_config: { match_type: 'subject_contains', match_content: '广告' },
    }] }
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => {
      event({ type: 'draft', draft: generated })
      event({ type: 'text', text: '已生成流程。' })
    })
    mocks.createWorkflow.mockResolvedValue({ code: 0, data: { workflow_id: 'created' } })
    mocks.getWorkflow.mockResolvedValue({ code: 0, data: { ...generated, workflow_id: 'created', updated_at: 1 } })
    const wrapper = shallowMount(Editor, { props: { unified: true, autoSave: true, initialPrompt: '收到广告邮件就提醒我' } })
    await flushPromises()
    expect(wrapper.find('.assistant-launcher').exists()).toBe(false)
    expect(wrapper.find('.assistant-panel').exists()).toBe(false)
    expect(workflowAssistant.value?.name.value).toBe('广告提醒')
    expect(mocks.streamChat.mock.calls[0][1]).toBe('收到广告邮件就提醒我')
    expect(mocks.createWorkflow).toHaveBeenCalledTimes(1)
    expect(mocks.createWorkflow.mock.calls[0][0].settings.workflow_triggers.items[0].is_enabled).toBe(false)
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    expect(wrapper.emitted('saved')?.[0][0]).toMatchObject({ workflow_id: 'created' })
    wrapper.unmount()
    expect(workflowAssistant.value).toBeNull()
  })

  it('starts a new blank canvas without prewired terminals and preserves existing inventory-only flows', () => {
    expect(normalizeDraft().settings.workflow_canvas.edges).toEqual([])
    expect(normalizeDraft({ workflow_id: 'inventory', inventory_enabled: true }).settings.workflow_canvas.edges)
      .toEqual([{ id: 'edge:start:end', source: 'start', target: 'end', branch: 'always' }])
  })

  it('automatically renders legacy steps without mutating source data when editing appearance', async () => {
    const original = JSON.stringify(legacy)
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    const draft = wrapper.getComponent(WorkflowGraph).props('draft')
    expect(draft.steps).toEqual(legacy.steps)
    expect(draft.settings.workflow_canvas.nodes.filter((node: any) => node.kind === 'action')).toHaveLength(3)
    expect(draft.settings.workflow_canvas.edges.map((edge: any) => [edge.source, edge.target])).toEqual([
      ['start', 'step:email'], ['step:email', 'step:browser'], ['step:browser', 'step:again'], ['step:again', 'end']
    ])
    wrapper.getComponent(WorkflowGraph).vm.$emit('select', 'node', 'step:email')
    await flushPromises()
    await wrapper.get('input[aria-label="workflowCanvas.name"]').setValue('新的显示名称')
    await wrapper.get('input[aria-label="workflowCanvas.name"]').trigger('blur')
    expect(wrapper.getComponent(WorkflowGraph).props('draft').steps).toEqual(legacy.steps)
    expect(wrapper.find('input[type="number"]').exists()).toBe(false)
    expect(wrapper.find('select, [role="combobox"]').exists()).toBe(false)
    expect(wrapper.find('textarea[aria-label="workflowCanvas.note"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="workflowCanvas.color_blue"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="workflowCanvas.icon_action"]').exists()).toBe(false)
    expect(JSON.stringify(legacy)).toBe(original)
    wrapper.unmount()
  })

  it('saves aliases, action configuration, dependencies, variables and false/zero/null values unchanged', async () => {
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(mocks.updateWorkflow).toHaveBeenCalledWith('existing', expect.objectContaining({
      steps: legacy.steps, variables: legacy.variables, expected_updated_at: 123,
      settings: expect.objectContaining({ other: { flag: false } })
    }))
    expect(wrapper.emitted('saved')).toHaveLength(1)
    expect(wrapper.emitted('close')).toBeUndefined()
    wrapper.unmount()
  })

  it('does not report a failed save as successful or close the editor', async () => {
    mocks.updateWorkflow.mockResolvedValue({ code: 409, message: 'concurrent update' })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('saved')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
    wrapper.unmount()
  })

  it('blocks saving an invalid graph and shows actual validation errors', async () => {
    mocks.validate.mockResolvedValue({ code: 0, data: { errors: ['存在未连接的节点'] } })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('存在未连接的节点')
    expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('uses the permission-filtered catalog and keeps a single undoable AI change', async () => {
    const changed = normalizeDraft(legacy)
    changed.name = 'AI 修改后的名称'
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => {
      event({ type: 'draft', draft: changed })
      event({ type: 'text', text: '已修改' })
      event({ type: 'done' })
    })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    expect(wrapper.getComponent(WorkflowGraph).props('tools')).toEqual([
      expect.objectContaining({ name: 'extract', title: '邮件提取' })
    ])
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('改个流程名称')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.getComponent(WorkflowGraph).props('draft').name).toBe('AI 修改后的名称')
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(wrapper.getComponent(WorkflowGraph).props('draft').name).toBe('旧工作流')
    wrapper.unmount()
  })

  it('responds immediately and separates tool statuses from the final AI reply', async () => {
    let sendEvent!: (event: any) => void
    let finish!: () => void
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => {
      sendEvent = event
      await new Promise<void>(resolve => { finish = resolve })
    })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('生成邮件通知流程')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-message-role="assistant"] [role="status"]').text()).toContain('workflowCanvas.processing')
    sendEvent({ type: 'activity', id: 'edit', tool: 'workflow_apply', status: 'running' })
    await flushPromises()
    expect(wrapper.get('[data-tool-status="running"]').text()).toContain('workflowCanvas.activity_workflow_apply')
    expect(wrapper.get('details').attributes('open')).toBeDefined()
    sendEvent({ type: 'activity', id: 'edit', tool: 'workflow_apply', status: 'failed', error: '缺少必填参数' })
    sendEvent({ type: 'activity', id: 'check', tool: 'workflow_validate', status: 'running' })
    sendEvent({ type: 'activity', id: 'check', tool: 'workflow_validate', status: 'completed' })
    sendEvent({ type: 'text', text: '请补充机器人地址。' })
    finish()
    await flushPromises()
    const reply = wrapper.get('[data-message-role="assistant"]')
    expect(reply.findAll('[data-tool-status]')).toHaveLength(2)
    expect(reply.get('[data-tool-status="failed"]').text()).toContain('缺少必填参数')
    expect(reply.get('[data-tool-status="completed"]').text()).toContain('workflowCanvas.activity_workflow_validate')
    expect(reply.get('details').attributes('open')).toBeUndefined()
    expect(reply.text()).toContain('请补充机器人地址。')
    mocks.streamChat.mockResolvedValue(undefined)
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('继续')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.streamChat.mock.calls[1][2]).toEqual([
      { role: 'user', text: '生成邮件通知流程' }, { role: 'assistant', text: '请补充机器人地址。' }
    ])
    wrapper.unmount()
  })

  it('labels restored tool calls as history while keeping their actual results and new calls separate', async () => {
    const stored = normalizeDraft(legacy)
    stored.settings.workflow_assistant = { messages: [
      { role: 'user', text: '生成流程' },
      { role: 'assistant', text: '已生成，校验通过。', tools: [
        { id: 'old-edit', tool: 'workflow_apply', status: 'failed', error: '触发器不存在' },
        { id: 'old-check', tool: 'workflow_validate', status: 'completed' }
      ] }
    ] }
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => {
      event({ type: 'activity', id: 'new-check', tool: 'workflow_validate', status: 'completed' })
      event({ type: 'text', text: '当前流程校验通过。' })
    })
    const wrapper = shallowMount(Editor, { props: { workflow: stored } })
    await flushPromises()
    const restored = wrapper.get('details[aria-label="workflowCanvas.historicalToolCalls"]')
    expect(restored.attributes('open')).toBeUndefined()
    expect(restored.get('[data-tool-status="failed"]').text()).toContain('触发器不存在')
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('检查当前流程')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const current = wrapper.get('details[aria-label="workflowCanvas.toolCalls"]')
    expect(current.find('[data-tool-status="failed"]').exists()).toBe(false)
    expect(current.get('[data-tool-status="completed"]').text()).toContain('workflowCanvas.activity_workflow_validate')
    expect(wrapper.findAll('details[aria-label="workflowCanvas.historicalToolCalls"]')).toHaveLength(1)
    const saved = wrapper.getComponent(WorkflowGraph).props('draft')
    expect(saved.settings.workflow_assistant.messages[1].tools).toEqual(stored.settings.workflow_assistant.messages[1].tools)
    await wrapper.setProps({ workflow: JSON.parse(JSON.stringify(saved)) })
    await flushPromises()
    expect(wrapper.findAll('details[aria-label="workflowCanvas.historicalToolCalls"]')).toHaveLength(2)
    expect(wrapper.find('details[aria-label="workflowCanvas.toolCalls"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('aborts an active agent request when the editor closes', async () => {
    let aborted = false
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => { aborted = true; reject(new DOMException('Aborted', 'AbortError')) })
    }))
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('修改流程')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    wrapper.unmount()
    await flushPromises()
    expect(aborted).toBe(true)
  })

  it('keeps node positions and unrelated settings when reopening and saving', () => {
    const draft = normalizeDraft(legacy)
    draft.settings.workflow_canvas.nodes[1].position = { x: -500, y: 900 }
    const reopened = normalizeDraft(draft)
    expect(reopened.settings.workflow_canvas.nodes[1].position).toEqual({ x: -500, y: 900 })
    expect(savePayload(reopened).settings.other).toEqual(legacy.settings.other)
  })

  it('does not submit an unfinished Chinese IME composition', async () => {
    mocks.streamChat.mockResolvedValue(undefined)
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    const input = wrapper.get('textarea[aria-label="workflowCanvas.message"]')
    await input.setValue('修改节点')
    await input.trigger('keydown', { key: 'Enter', isComposing: true })
    expect(mocks.streamChat).not.toHaveBeenCalled()
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(mocks.streamChat).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('keeps manual node positions after an AI appearance change', async () => {
    const positioned = normalizeDraft(legacy)
    positioned.settings.workflow_canvas.nodes[1].position = { x: 860, y: -300 }
    const changed = normalizeDraft(positioned)
    changed.settings.workflow_canvas.nodes[1].title = '新显示名称'
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => {
      event({ type: 'draft', draft: changed })
      event({ type: 'done' })
    })
    const wrapper = shallowMount(Editor, { props: { workflow: positioned } })
    await flushPromises()
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('改显示名称')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const node = wrapper.getComponent(WorkflowGraph).props('draft').settings.workflow_canvas.nodes[1]
    expect(node.position).toEqual({ x: 860, y: -300 })
    wrapper.unmount()
  })

  it('restores the persisted stopped status from the SSE snapshot', async () => {
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { execution_id: 20, status: 'executing' } })
    mocks.streamRun.mockImplementation(async (_id, _cursor, _signal, event) =>
      event({ type: 'run', data: { status: 'failed', stopped: true, nodes: {} } }))
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    expect(wrapper.getComponent(WorkflowRunLogPanel).props('status')).toBe('stopped')
    expect(button(wrapper, 'workflowCanvas.run')).toBeDefined()
    wrapper.unmount()
  })

  it('shows appearance only after selecting an object and closes it on the canvas background', async () => {
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    expect(wrapper.find('.appearance-panel').exists()).toBe(false)
    const graph = wrapper.getComponent(WorkflowGraph)
    graph.vm.$emit('select', 'node', 'step:email')
    await flushPromises()
    expect(wrapper.get('.appearance-panel').attributes('aria-label')).toBe('workflowCanvas.nodeAppearance')
    await wrapper.get('button[aria-label="workflowCanvas.closeAppearance"]').trigger('click')
    expect(wrapper.find('.appearance-panel').exists()).toBe(false)
    expect(graph.props('selectedId')).toBe('step:email')
    graph.vm.$emit('select', 'node', 'step:browser')
    await flushPromises()
    expect(wrapper.get<HTMLInputElement>('input[aria-label="workflowCanvas.name"]').element.value).toBe('打开网页')
    graph.vm.$emit('select', '', '')
    await flushPromises()
    expect(wrapper.find('.appearance-panel').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="workflowCanvas.workflowAppearance"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="workflowCanvas.versions"]').exists()).toBe(false)
    expect(button(wrapper, 'workflowCanvas.preview')).toBeUndefined()
    expect(wrapper.get('button[aria-label="workflowList.export"]').text()).toBe('workflowCanvas.export')
    expect(wrapper.get<HTMLInputElement>('input[aria-label="workflowEditor.name"]').element.value).toBe('旧工作流')
    wrapper.unmount()
  })

  it.each([false, true])('groups allowed nodes on the left without the old tool tabs: unified=%s', async unified => {
    const catalog = [
      { name: 'http', title: 'HTTP 请求', plugin_id: 'builtin:http_request', action: 'http_request', source: 'builtin', workflow_visible: true },
      { name: 'send', title: '发送邮件', plugin_id: 'mail:send_email', action: 'send_email', source: 'platform', workflow_visible: true },
      { name: 'config', title: '代收配置', plugin_id: 'platform:config', action: 'config', source: 'platform', workflow_visible: false }
    ]
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: catalog, skills: [], agent_ready: true } })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy, unified }, global: { stubs: { WorkflowNodePicker: false, WorkflowNodeCard: false, HoverTooltip: false } } })
    await flushPromises()
    const picker = wrapper.get('aside')
    expect(picker.text()).not.toContain('发送邮件')
    await picker.get('[data-category=utility] > button').trigger('click')
    expect(picker.text()).toContain('HTTP 请求')
    expect(picker.text()).toContain('发送邮件')
    expect(picker.text()).not.toContain('代收配置')
    await picker.get('button[aria-label="workflowCanvas.collapseNodes"]').trigger('click')
    expect(wrapper.find('aside').exists()).toBe(false)
    await button(wrapper, 'workflowCanvas.pickNode').trigger('click')
    expect(wrapper.get('aside').text()).toContain('发送邮件')
    expect(button(wrapper, 'workflowCanvas.tools')).toBeUndefined()
    expect(button(wrapper, 'workflowCanvas.platformCapabilities')).toBeUndefined()
    expect(button(wrapper, 'workflowCanvas.triggers')).toBeUndefined()
    expect(wrapper.getComponent(WorkflowGraph).props('tools')).toEqual(catalog)
    expect(wrapper.getComponent(WorkflowGraph).props('draft').steps).toEqual(legacy.steps)
    expect(mocks.apply).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each([false, true])('keeps online browser actions out of the regular node list: %s', async authorized => {
    const tools = [{ name: 'extract', title: '邮件提取', plugin_id: 'email_content_extractor', action: 'extract_urls_from_email' }]
    if (authorized) tools.push({ name: 'navigate', title: '打开网页', plugin_id: 'web_crawler', action: 'navigate_to_url' })
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools, skills: [], agent_ready: false } })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy }, global: { stubs: { WorkflowNodePicker: false, WorkflowNodeCard: false } } })
    await flushPromises()
    expect(wrapper.getComponent(WorkflowGraph).props('tools')).toEqual(tools)
    expect(wrapper.getComponent(WorkflowGraph).props('draft').steps).toEqual(legacy.steps)
    expect(wrapper.get('aside').text()).not.toContain('打开网页')
    wrapper.unmount()
  })

  it.each([false, true])('checks the client before manually running an existing local-save workflow: desktop=%s', async desktop => {
    const action = 'platform_save_local_files_post_0123456789'
    const tool = { name: action, title: '保存到本地硬盘', plugin_id: 'platform:' + action, action,
      source: 'builtin', category: 'file', _meta: { desktop_only: true, path: '/open/v1/files/save-local' } }
    const stored = { ...legacy, steps: [{ step_id: 'save', name: tool.title, plugin_id: tool.plugin_id,
      action, parameters: { body: { directory_id: 'a'.repeat(32), file_ids: [`file_${'b'.repeat(32)}`] } } }] }
    mocks.desktop.mockReturnValue(desktop)
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [tool], skills: [], agent_ready: true } })
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { status: 'completed' } })
    const wrapper = shallowMount(Editor, { props: { workflow: stored } })
    await flushPromises()
    expect(wrapper.getComponent(WorkflowGraph).props('draft').steps).toEqual(stored.steps)
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    if (desktop) expect(mocks.executeWorkflow).toHaveBeenCalledWith('existing', {})
    else {
      expect(mocks.message).toHaveBeenCalledWith('workflowCanvas.desktopRequired', 'info')
      expect(mocks.executeWorkflow).not.toHaveBeenCalled()
      expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    }
    wrapper.unmount()
  })

  it('minimizes the floating assistant without clearing the draft prompt or aborting its request', async () => {
    let signal!: AbortSignal
    let finish!: () => void
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, currentSignal) => {
      signal = currentSignal
      await new Promise<void>(resolve => { finish = resolve })
    })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    const open = wrapper.get('button[aria-label="workflowCanvas.openAssistant"]')
    await open.trigger('click')
    const input = wrapper.get<HTMLTextAreaElement>('textarea[aria-label="workflowCanvas.message"]')
    await input.setValue('保留这段需求')
    await wrapper.get('button[aria-label="workflowCanvas.minimizeAssistant"]').trigger('click')
    await open.trigger('click')
    expect(input.element.value).toBe('保留这段需求')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('button[aria-label="workflowCanvas.minimizeAssistant"]').trigger('click')
    expect(signal.aborted).toBe(false)
    await open.trigger('click')
    finish()
    await flushPromises()
    expect(wrapper.text()).toContain('保留这段需求')
    wrapper.unmount()
  })

  it('keeps the assistant anchored outside the canvas when selecting and moving nodes', async () => {
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await wrapper.get('button[aria-label="workflowCanvas.openAssistant"]').trigger('click')
    const panel = wrapper.get('.assistant-panel')
    const placement = { style: panel.attributes('style'), classes: panel.attributes('class') }
    expect(wrapper.get('main').element.contains(panel.element)).toBe(false)
    expect(wrapper.element.contains(panel.element)).toBe(true)
    const graph = wrapper.getComponent(WorkflowGraph)
    graph.vm.$emit('select', 'node', 'step:email')
    await flushPromises()
    expect(panel.isVisible()).toBe(true)
    expect(wrapper.find('.appearance-panel').exists()).toBe(true)
    expect(panel.text()).toContain('链接')
    expect({ style: panel.attributes('style'), classes: panel.attributes('class') }).toEqual(placement)
    graph.vm.$emit('select', 'node', 'step:browser')
    graph.vm.$emit('move', 'step:browser', { x: 1800, y: -700 })
    graph.vm.$emit('zoom', 0.75)
    await flushPromises()
    expect({ style: panel.attributes('style'), classes: panel.attributes('class') }).toEqual(placement)
    await wrapper.get('button[aria-label="workflowCanvas.closeAppearance"]').trigger('click')
    expect(panel.isVisible()).toBe(true)
    expect({ style: panel.attributes('style'), classes: panel.attributes('class') }).toEqual(placement)
    graph.vm.$emit('select', '', '')
    await flushPromises()
    expect({ style: panel.attributes('style'), classes: panel.attributes('class') }).toEqual(placement)
    wrapper.unmount()
  })

  it('moves the assistant only after a deliberate header drag and retains the chosen position', async () => {
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await wrapper.get('button[aria-label="workflowCanvas.openAssistant"]').trigger('click')
    const panel = wrapper.get('.assistant-panel')
    const workspace = panel.element.parentElement!
    Object.defineProperties(workspace, { clientWidth: { value: 1200 }, clientHeight: { value: 700 } })
    Object.defineProperties(panel.element, { offsetWidth: { value: 380 }, offsetHeight: { value: 520 } })
    vi.spyOn(workspace, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 64 } as DOMRect)
    vi.spyOn(panel.element, 'getBoundingClientRect').mockReturnValue({ left: 800, top: 220 } as DOMRect)
    const handle = wrapper.get('.assistant-handle').element
    const before = panel.attributes('style')
    handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 820, clientY: 240 }))
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 821, clientY: 241 }))
    window.dispatchEvent(new MouseEvent('pointerup'))
    await flushPromises()
    expect(panel.attributes('style')).toBe(before)
    handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 820, clientY: 240 }))
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 700, clientY: 160 }))
    window.dispatchEvent(new MouseEvent('pointerup'))
    await flushPromises()
    expect(panel.attributes('style')).toContain('left: 680px')
    expect(panel.attributes('style')).toContain('top: 76px')
    const moved = panel.attributes('style')
    wrapper.getComponent(WorkflowGraph).vm.$emit('select', 'node', 'step:email')
    await flushPromises()
    expect(panel.attributes('style')).toBe(moved)
    await wrapper.get('button[aria-label="workflowCanvas.minimizeAssistant"]').trigger('click')
    await wrapper.get('button[aria-label="workflowCanvas.openAssistant"]').trigger('click')
    expect(panel.attributes('style')).toBe(moved)
    wrapper.unmount()
  })

  it('adds an authorized business node through the shared AI and preserves its editable parameters and undo', async () => {
    const tool = { name: 'mail_send', title: '发送邮件', plugin_id: 'mail:send_email', action: 'send_email',
      source: 'platform', workflow_visible: true, inputSchema: { type: 'object', properties: {
        to: { type: 'string' }, subject: { type: 'string' }
      } } }
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [tool], skills: [], agent_ready: true } })
    const generated = normalizeDraft({ name: '邮件通知', steps: [{ step_id: 'notify', plugin_id: tool.plugin_id,
      action: tool.action, name: tool.title, parameters: { to: 'owner@example.invalid', subject: '新邮件' } }] })
    generated.settings.workflow_canvas.execution = 'graph'
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => {
      event({ type: 'draft', draft: generated })
      event({ type: 'text', text: '已添加邮件通知。' })
    })
    const wrapper = shallowMount(Editor, { props: { unified: true } })
    await flushPromises()
    await workflowAssistant.value!.submit('添加邮件通知')
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    expect(graph.props('draft').steps).toEqual(generated.steps)
    expect(graph.props('draft').settings.workflow_canvas.edges).toHaveLength(2)
    graph.vm.$emit('select', 'node', 'step:notify')
    await flushPromises()
    expect(wrapper.getComponent(WorkflowNodeConfig).props('tool')).toEqual(tool)
    expect(wrapper.getComponent(WorkflowNodeConfig).props('step').parameters).toEqual({
      to: 'owner@example.invalid', subject: '新邮件'
    })
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(graph.props('draft').steps).toEqual([])
    await wrapper.get('button[aria-label="workflowCanvas.redo"]').trigger('click')
    expect(graph.props('draft').steps).toEqual(generated.steps)
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('applies explicit connections atomically and keeps undo history on failures', async () => {
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    const before = normalizeDraft(graph.props('draft'))
    const connection = { source: 'step:email', target: 'step:again', branch: 'always' }
    const selectedEdge = before.settings.workflow_canvas.edges.find((edge: any) => edge.source === connection.source)
    graph.vm.$emit('select', 'edge', selectedEdge.id)
    await flushPromises()
    mocks.apply.mockRejectedValueOnce(new Error('连线无效'))
    graph.vm.$emit('connect', connection)
    await flushPromises()
    expect(graph.props('draft')).toEqual(before)
    expect(wrapper.text()).toContain('连线无效')
    const updated = normalizeDraft(before)
    updated.settings.workflow_canvas.edges = updated.settings.workflow_canvas.edges
      .filter((edge: any) => edge.source !== connection.source)
    updated.settings.workflow_canvas.edges.push({ id: 'manual', ...connection })
    mocks.apply.mockResolvedValueOnce({ code: 0, data: updated })
    graph.vm.$emit('connect', connection)
    await flushPromises()
    expect(mocks.apply).toHaveBeenLastCalledWith(expect.anything(), [{ op: 'connect', ...connection }], true)
    expect(graph.props('draft').settings.workflow_canvas.edges).toContainEqual({ id: 'manual', ...connection })
    expect(wrapper.find('.appearance-panel').exists()).toBe(false)
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(graph.props('draft')).toEqual(before)
    wrapper.unmount()
  })

  it('deletes a selected node without reconnecting neighbors and ignores Delete inside fields', async () => {
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    graph.vm.$emit('select', 'node', 'step:email')
    await flushPromises()
    await wrapper.get('input[aria-label="workflowCanvas.name"]').trigger('keydown', { key: 'Delete' })
    expect(mocks.apply).not.toHaveBeenCalled()
    const updated = normalizeDraft(legacy)
    updated.steps = updated.steps.filter(step => step.step_id !== 'email')
    updated.settings.workflow_canvas.nodes = updated.settings.workflow_canvas.nodes.filter((node: any) => node.id !== 'step:email')
    updated.settings.workflow_canvas.edges = updated.settings.workflow_canvas.edges.filter((edge: any) => edge.source !== 'step:email' && edge.target !== 'step:email')
    mocks.apply.mockResolvedValueOnce({ code: 0, data: updated })
    await wrapper.get('button[aria-label="workflowCanvas.removeNode"]').trigger('click')
    await flushPromises()
    expect(mocks.apply).toHaveBeenCalledWith(expect.anything(), [{ op: 'remove_node', node_id: 'step:email', reconnect: false }], true)
    expect(graph.props('draft').steps).toHaveLength(2)
    expect(wrapper.find('.appearance-panel').exists()).toBe(false)
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(graph.props('draft').steps).toEqual(legacy.steps)
    wrapper.unmount()
  })

  it('deletes only the selected connection', async () => {
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    const updated = normalizeDraft(legacy)
    const removed = updated.settings.workflow_canvas.edges.shift()
    graph.vm.$emit('select', 'edge', removed.id)
    await flushPromises()
    mocks.apply.mockResolvedValueOnce({ code: 0, data: updated })
    await wrapper.get('button[aria-label="workflowCanvas.removeEdge"]').trigger('click')
    await flushPromises()
    expect(mocks.apply).toHaveBeenCalledWith(expect.anything(), [{ op: 'disconnect', edge_id: removed.id }], true)
    expect(graph.props('draft').settings.workflow_canvas.edges).toEqual(updated.settings.workflow_canvas.edges)
    expect(graph.props('draft').steps).toEqual(legacy.steps)
    wrapper.unmount()
  })
})

const httpTool = {
  name: 'http', title: 'HTTP 请求', plugin_id: 'builtin:http_request', action: 'http_request', category: 'network',
  inputSchema: { required: ['url', 'method'], properties: {
    url: { type: 'string' }, method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
    headers: { default: {} }, query: { type: 'object', default: {} }, body: {},
    timeout: { type: 'number', default: 30 }
  } }
}
const httpWorkflow = {
  workflow_id: 'http', name: 'HTTP 流程', settings: {}, variables: { token: 'keep' }, steps: [
    { step_id: 'request', name: '接口', plugin_id: 'builtin:http_request', action: 'http_request',
      parameters: { url: 'https://example.invalid/old', method: 'POST',
        headers: { Authorization: '${token}', Old: 'remove' }, body: { old: true },
        flag: false, zero: 0, nullable: null },
      output_name: 'response', config: { headless: false }, retry_count: 0, timeout: 60 }
  ]
}
const selectStubs = { CustomSelect: false, teleport: true, transition: { template: '<slot />' } } as const
const mountConfigEditor = async () => {
  mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [httpTool], skills: [], agent_ready: true } })
  const wrapper = shallowMount(Editor, { props: { workflow: httpWorkflow }, global: { stubs: { WorkflowNodeConfig: false, ...selectStubs } } })
  await flushPromises()
  wrapper.getComponent(WorkflowGraph).vm.$emit('select', 'node', 'step:request')
  await flushPromises()
  return wrapper
}
const changeConfig = async (wrapper: any, field: string, value: string) => {
  const input = wrapper.get(`[data-field="${field}"] input, [data-field="${field}"] textarea, [data-field="${field}"] [role="combobox"]`)
  await input.trigger('focus')
  if (input.attributes('role') === 'combobox') await chooseOption(input, value)
  else await input.setValue(value)
  await input.trigger('blur')
}

describe('node configuration', () => {
  const group = { name: 'notify', title: '发送群通知', plugin_id: 'mail:group_notify', action: 'group_notify',
    category: 'notification', workflow_visible: true, inputSchema: { properties: {
      provider: { type: 'string', enum: ['dingtalk', 'feishu', 'wecom'] },
      webhook_url: { type: 'string' }, content: { type: 'string' }, secret: { type: 'string', format: 'password' }
    }, required: ['provider', 'webhook_url', 'content'] } }

  it.each(['dingtalk', 'feishu', 'wecom', 'webhook'])('adds %s using the original catalog contract and undoes cleanly', async kind => {
    const http = { ...httpTool, workflow_visible: true }
    const tool = kind === 'webhook' ? http : group
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [group, http] } })
    mocks.apply.mockImplementation(async (_, [op]) => ({ code: 0, data: normalizeDraft({ steps: [
      { step_id: 'n', name: op.title, plugin_id: tool.plugin_id, action: tool.action, parameters: op.parameters }
    ] }) }))
    const wrapper = shallowMount(Editor, { global: { stubs: {
      WorkflowNodePicker: false, WorkflowNodeCard: false, WorkflowNodeConfig: false, ...selectStubs
    } } })
    await flushPromises()
    const title = 'workflowCanvas.notifications.' + kind
    await wrapper.get('[data-category=notification] > button').trigger('click')
    const card = button(wrapper.get('aside'), title)
    if (kind === 'wecom' || kind === 'webhook') {
      const transfer = { setData: vi.fn(), getData: () => 'notification:' + kind }
      await card.trigger('dragstart', { dataTransfer: transfer })
      await wrapper.get('main').trigger('drop', { dataTransfer: transfer, clientX: 400, clientY: 300 })
    } else await card.trigger('click')
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    const draft = graph.props('draft')
    const parameters = kind === 'webhook'
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, query: {}, body: {}, timeout: 30 }
      : { provider: kind }
    expect(mocks.apply).toHaveBeenCalledWith(expect.anything(), [{ op: 'add_action', tool: tool.name, title, parameters }], false)
    expect(draft.steps[0]).toMatchObject({ plugin_id: tool.plugin_id, action: tool.action, parameters })
    expect(graph.props('selectedId')).toBe('step:n')
    expect(JSON.stringify(savePayload(draft))).not.toContain('notification:')
    if (kind === 'webhook') {
      expect(draft.settings.workflow_canvas.nodes[1].icon).toBe('webhook')
      expect(wrapper.get('[data-field="parameters:method"]').text()).toContain('POST')
      expect(http.inputSchema.properties.headers.default).toEqual({})
    } else {
      expect(wrapper.get('[data-field="parameters:provider"]').text()).toContain('workflowCanvas.notifications.platforms.' + kind)
      expect(wrapper.get('[data-field="parameters:secret"] input').attributes('type')).toBe('password')
    }
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(graph.props('draft').steps).toHaveLength(0)
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('syncs only preset titles with the robot provider and preserves custom names and old settings', async () => {
    const workflow = normalizeDraft({ steps: [{
      step_id: 'n', name: 'workflowCanvas.notifications.dingtalk', plugin_id: group.plugin_id, action: group.action,
      parameters: { provider: 'dingtalk', content: 'test' }
    }] })
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [group] } })
    const wrapper = shallowMount(Editor, { props: { workflow }, global: { stubs: { WorkflowNodeConfig: false, ...selectStubs } } })
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    graph.vm.$emit('select', 'node', 'step:n')
    await flushPromises()
    await changeConfig(wrapper, 'parameters:provider', 'workflowCanvas.notifications.platforms.feishu')
    const draft = graph.props('draft')
    expect(draft.settings.workflow_canvas.nodes[1].title).toBe('workflowCanvas.notifications.feishu')
    await wrapper.get('input[aria-label="workflowCanvas.name"]').setValue('工作日报')
    await changeConfig(wrapper, 'parameters:provider', 'workflowCanvas.notifications.platforms.wecom')
    expect(draft.settings.workflow_canvas.nodes[1].title).toBe('工作日报')
    expect(draft.steps[0].parameters).toEqual({ provider: 'wecom', content: 'test' })
    wrapper.unmount()
  })

  it('changes extraction type in place, restores legacy data on undo and persists the underlying action', async () => {
    const base = { plugin_id: 'email_content_extractor', workflow_visible: true }
    const common = {
      source: { type: 'string', enum: ['body', 'all'] },
      result_mode: { type: 'string', enum: ['first', 'all', 'index'] },
      return_index: { type: 'integer', minimum: 1, maximum: 50 }
    }
    const email = { ...base, name: 'address', title: '从邮件提取邮箱', action: 'extract_emails_from_email',
      inputSchema: { properties: { ...common, return_first: { type: 'boolean' }, exclude_sender: { type: 'boolean' } } } }
    const text = { ...base, name: 'text', title: '从邮件提取自定义文本', action: 'extract_text_between',
      inputSchema: { properties: { ...common, start_text: { type: 'string' }, end_text: { type: 'string' } } } }
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [email, text, { ...text, name: 'other', action: 'other', workflow_visible: false }] } })
    const original = normalizeDraft({ workflow_id: 'existing', name: '测试', steps: [{
      name: '客户资料', step_id: 'contact', plugin_id: email.plugin_id, action: email.action, output_name: 'contact',
      parameters: { return_first: false, exclude_sender: true, source: 'body' }, config: { enabled: true }
    }] })
    const wrapper = shallowMount(Editor, { props: { workflow: original }, global: { stubs: { WorkflowNodeConfig: false, ...selectStubs } } })
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    graph.vm.$emit('select', 'node', 'step:contact')
    await flushPromises()
    const step = () => graph.props('draft').steps[0]
    const type = () => wrapper.get('[aria-label="workflowCanvas.extraction.type"]')
    expect(wrapper.get('[data-field="parameters:result_mode"]').text()).toContain('all')
    expect(step()).toEqual(original.steps[0])
    await chooseOption(type(), 'workflowCanvas.extraction.custom')
    expect(step()).toMatchObject({ action: text.action, name: '客户资料', config: { enabled: true }, output_name: 'contact' })
    expect(step().parameters).toEqual({ result_mode: 'all', source: 'body' })
    expect(graph.props('draft').settings.workflow_canvas).toEqual(original.settings.workflow_canvas)
    await wrapper.get('[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(step()).toEqual(original.steps[0])
    await wrapper.get('[aria-label="workflowCanvas.redo"]').trigger('click')
    await changeConfig(wrapper, 'parameters:start_text', 'ID[')
    await changeConfig(wrapper, 'parameters:end_text', ']')
    await changeConfig(wrapper, 'parameters:result_mode', 'index')
    await changeConfig(wrapper, 'parameters:return_index', '2')
    expect(step().parameters.return_index).toBe(2)
    await changeConfig(wrapper, 'parameters:result_mode', 'all')
    expect(step().parameters.return_index).toBeUndefined()
    expect(wrapper.find('[data-field="parameters:return_index"]').exists()).toBe(false)
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(mocks.updateWorkflow.mock.calls[0][1].steps[0]).toMatchObject({
      action: text.action, parameters: { start_text: 'ID[', end_text: ']', result_mode: 'all' }
    })
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('uses the bounded child action when a workflow is called from the API group', async () => {
    const child = { name: 'builtin_subworkflow__subworkflow', title: '调用子流程', plugin_id: 'builtin:subworkflow', workflow_visible: true }
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [child, {
      name: 'platform_execute', title: '调用子流程', plugin_id: 'platform:platform_execute',
      canvas_mode: 'subworkflow', workflow_visible: false, _meta: { method: 'POST', path: '/open/v1/workflow-executions' }
    }] } })
    mocks.apply.mockResolvedValue({ code: 0, data: normalizeDraft({ steps: [] }) })
    const wrapper = shallowMount(Editor, { global: { stubs: { WorkflowNodePicker: false, WorkflowNodeCard: false } } })
    await flushPromises()
    await wrapper.get('input[type=search]').setValue('workflow-executions')
    await wrapper.get('[data-category=platform] .palette-tile').trigger('click')
    await flushPromises()
    expect(mocks.apply).toHaveBeenCalledWith(expect.anything(), [
      { op: 'add_action', tool: child.name, parameters: {} }
    ], false)
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('adds a manual platform action, edits its nested parameters and undoes the edit without executing it', async () => {
    const tool = {
      name: 'platform_translate', action: 'platform_translate', title: '翻译整封邮件', plugin_id: 'platform:platform_translate',
      canvas_mode: 'node', workflow_visible: false, _meta: { path: '/open/v1/email-actions/translate', method: 'POST' },
      inputSchema: { required: ['body'], properties: { body: { type: 'object', required: ['email_id'], properties: {
        email_id: { type: 'integer', title: '邮件 ID' }, type: { type: 'string', enum: ['system', 'hosted'], default: 'system' }
      } } } }
    }
    mocks.catalog.mockResolvedValue({ code: 0, data: { tools: [tool] } })
    mocks.apply.mockResolvedValue({ code: 0, data: normalizeDraft({ steps: [
      { step_id: 'translate', name: tool.title, plugin_id: tool.plugin_id, action: tool.action, parameters: { body: {} } }
    ] }) })
    const wrapper = shallowMount(Editor, { global: { stubs: { WorkflowNodePicker: false, WorkflowNodeCard: false, WorkflowNodeConfig: false, ...selectStubs } } })
    await flushPromises()
    await wrapper.get('input[type=search]').setValue('翻译')
    await wrapper.get('[data-category=platform] .palette-tile').trigger('click')
    await flushPromises()
    expect(mocks.apply).toHaveBeenCalledWith(expect.anything(), [
      { op: 'add_action', tool: tool.name, parameters: { body: {} } }
    ], false)
    await changeConfig(wrapper, 'parameters:body.email_id', '12')
    await changeConfig(wrapper, 'parameters:body.type', 'developerWebhook.type_hosted')
    const body = () => wrapper.getComponent(WorkflowGraph).props('draft').steps[0].parameters.body
    expect(body()).toEqual({ email_id: 12, type: 'hosted' })
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(body()).toEqual({ email_id: 12 })
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    expect(mocks.streamChat).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('restores the previous enum choice on undo', async () => {
    const wrapper = await mountConfigEditor()
    await changeConfig(wrapper, 'parameters:method', 'PUT')
    const method = () => wrapper.getComponent(WorkflowGraph).props('draft').steps[0].parameters.method
    expect(method()).toBe('PUT')
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(method()).toBe('POST')
    wrapper.unmount()
  })

  it('edits and saves actual HTTP parameters while preserving unknown fields and old execution behavior', async () => {
    const source = JSON.stringify(httpWorkflow)
    const wrapper = await mountConfigEditor()
    await changeConfig(wrapper, 'parameters:url', 'https://example.invalid/new')
    await changeConfig(wrapper, 'parameters:headers', '{"Authorization":"${token}","Accept":"application/json"}')
    await changeConfig(wrapper, 'parameters:query', '{"page":0,"active":false}')
    await changeConfig(wrapper, 'parameters:body', '{"token":"${token}","active":false,"items":[0,null]}')
    await changeConfig(wrapper, 'step:output_name', 'result')
    const draft = wrapper.getComponent(WorkflowGraph).props('draft')
    expect(draft.steps[0].parameters).toEqual({
      url: 'https://example.invalid/new', method: 'POST', headers: { Authorization: '${token}', Accept: 'application/json' },
      query: { page: 0, active: false }, body: { token: '${token}', active: false, items: [0, null] },
      flag: false, zero: 0, nullable: null
    })
    expect(draft.settings.workflow_canvas.execution).toBe('legacy')
    expect(draft.steps[0].config).toEqual({ headless: false })
    expect(draft.steps[0].retry_count).toBe(0)
    expect(JSON.stringify(httpWorkflow)).toBe(source)
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(mocks.updateWorkflow).toHaveBeenCalledWith('http', expect.objectContaining({
      steps: [expect.objectContaining({ output_name: 'result', parameters: draft.steps[0].parameters })]
    }))
    wrapper.unmount()
  })

  it('keeps invalid JSON across selections and blocks save, preview, run and AI until corrected', async () => {
    const wrapper = await mountConfigEditor()
    await changeConfig(wrapper, 'parameters:headers', '{"broken":')
    const graph = wrapper.getComponent(WorkflowGraph)
    graph.vm.$emit('select', '', '')
    await flushPromises()
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('修改请求')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get<HTMLTextAreaElement>('[data-field="parameters:headers"] textarea').element.value).toBe('{"broken":')
    expect(wrapper.get('[data-field="parameters:headers"] textarea').attributes('aria-invalid')).toBe('true')
    expect(mocks.validate).not.toHaveBeenCalled()
    expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    expect(mocks.preview).not.toHaveBeenCalled()
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    expect(mocks.streamChat).not.toHaveBeenCalled()
    expect(graph.props('draft').steps[0].parameters.headers).toEqual(httpWorkflow.steps[0].parameters.headers)
    await changeConfig(wrapper, 'parameters:headers', '{}')
    expect(wrapper.text()).not.toContain('workflowEditor.invalidJson')
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(mocks.updateWorkflow).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('refreshes selected fields after AI changes and makes subsequent manual edits undoable', async () => {
    const wrapper = await mountConfigEditor()
    const changed = normalizeDraft(httpWorkflow)
    changed.steps[0].parameters.url = 'https://example.invalid/from-ai'
    changed.steps[0].parameters.method = 'GET'
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => event({ type: 'draft', draft: changed }))
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('改接口')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get<HTMLInputElement>('[data-field="parameters:url"] input').element.value).toBe('https://example.invalid/from-ai')
    expect(wrapper.get('[data-field="parameters:method"] [role="combobox"]').text()).toBe('GET')
    await changeConfig(wrapper, 'parameters:url', 'https://example.invalid/manual')
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(wrapper.get<HTMLInputElement>('[data-field="parameters:url"] input').element.value).toBe('https://example.invalid/from-ai')
    await wrapper.get('button[aria-label="workflowCanvas.redo"]').trigger('click')
    expect(wrapper.get<HTMLInputElement>('[data-field="parameters:url"] input').element.value).toBe('https://example.invalid/manual')
    wrapper.unmount()
  })

  it('validates runtime settings, keeps false and zero, and clears optional parameters', async () => {
    const wrapper = await mountConfigEditor()
    await changeConfig(wrapper, 'parameters:zero', '0')
    await changeConfig(wrapper, 'parameters:nullable', 'null')
    await changeConfig(wrapper, 'step:retry_count', '6')
    expect(wrapper.get('[data-field="step:retry_count"] input').attributes('aria-invalid')).toBe('true')
    await changeConfig(wrapper, 'step:retry_count', '0')
    await changeConfig(wrapper, 'step:timeout', '0')
    expect(wrapper.get('[data-field="step:timeout"] input').attributes('aria-invalid')).toBe('true')
    await changeConfig(wrapper, 'step:timeout', '120')
    await changeConfig(wrapper, 'parameters:body', '')
    const step = wrapper.getComponent(WorkflowGraph).props('draft').steps[0]
    expect(step).toMatchObject({ retry_count: 0, timeout: 120, parameters: { zero: 0, flag: false, nullable: null } })
    expect('body' in step.parameters).toBe(false)
    wrapper.unmount()
  })

  it('gives legacy browser steps the same editable schema without rewriting their stored action', async () => {
    mocks.catalog.mockResolvedValue({ code: 0, data: {
      tools: [{ name: 'navigate', title: '导航到 URL', plugin_id: 'web_crawler', action: 'navigate_to_url', inputSchema: {
        properties: { url: { type: 'string' }, max_retries: { type: 'integer', default: 3 } }
      } }], skills: [], agent_ready: false
    } })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy }, global: { stubs: { WorkflowNodeConfig: false, ...selectStubs } } })
    await flushPromises()
    wrapper.getComponent(WorkflowGraph).vm.$emit('select', 'node', 'step:browser')
    await flushPromises()
    expect(wrapper.getComponent(WorkflowNodeConfig).props('tool').plugin_id).toBe('web_crawler')
    await changeConfig(wrapper, 'parameters:max_retries', '5')
    expect(wrapper.getComponent(WorkflowGraph).props('draft').steps[1]).toMatchObject({
      plugin_id: 'web_crawler_plugin', action: 'navigate_to_url', parameters: { url: '${link}', max_retries: 5 }
    })
    wrapper.unmount()
  })
})

describe('canvas export', () => {
  const NativeUrl = globalThis.URL
  const createUrl = vi.fn(() => 'blob:workflow-export')
  const revokeUrl = vi.fn()
  let downloadClick: any
  beforeEach(() => {
    vi.stubGlobal('URL', class extends NativeUrl {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    downloadClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    mocks.exportWorkflow.mockResolvedValue({ code: 0, data: {
      filename: '流程.workflow.json',
      content: { export_type: 'workflow', schema_version: '1.0', workflow: { name: '旧工作流', config: { steps: legacy.steps } } }
    } })
  })
  afterEach(() => { downloadClick.mockRestore(); vi.unstubAllGlobals() })

  it('downloads the existing export format from the canvas without rewriting unchanged workflows', async () => {
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await wrapper.get('button[aria-label="workflowList.export"]').trigger('click')
    await flushPromises()
    expect(mocks.exportWorkflow).toHaveBeenCalledWith('existing')
    expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    expect(createUrl).toHaveBeenCalledWith(expect.any(Blob))
    expect(downloadClick).toHaveBeenCalledTimes(1)
    expect(downloadClick.mock.instances[0].download).toBe('流程.workflow.json')
    expect(revokeUrl).toHaveBeenCalledWith('blob:workflow-export')
    expect(document.querySelector('a[download]')).toBeNull()
    wrapper.unmount()
  })

  it('saves current canvas changes before requesting an export', async () => {
    mocks.getWorkflow.mockResolvedValue({ code: 0, data: { ...legacy, name: '当前名称', updated_at: 124 } })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await wrapper.get('input[aria-label="workflowEditor.name"]').setValue('当前名称')
    await wrapper.get('button[aria-label="workflowList.export"]').trigger('click')
    await flushPromises()
    expect(mocks.updateWorkflow).toHaveBeenCalledWith('existing', expect.objectContaining({ name: '当前名称' }))
    expect(mocks.exportWorkflow).toHaveBeenCalledWith('existing')
    expect(mocks.updateWorkflow.mock.invocationCallOrder[0]).toBeLessThan(mocks.exportWorkflow.mock.invocationCallOrder[0])
    expect(downloadClick).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('does not export when saving fails or when the workflow uses inventory', async () => {
    mocks.updateWorkflow.mockResolvedValue({ code: 409, message: 'concurrent update' })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await wrapper.get('input[aria-label="workflowEditor.name"]').setValue('未保存名称')
    await wrapper.get('button[aria-label="workflowList.export"]').trigger('click')
    await flushPromises()
    expect(mocks.exportWorkflow).not.toHaveBeenCalled()
    expect(downloadClick).not.toHaveBeenCalled()
    await wrapper.setProps({ workflow: { ...legacy, inventory_enabled: true } })
    expect(wrapper.find('button[aria-label="workflowList.export"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('blocks export with invalid node parameters and prevents duplicate downloads while exporting', async () => {
    const wrapper = await mountConfigEditor()
    await changeConfig(wrapper, 'parameters:headers', '{broken')
    await wrapper.get('button[aria-label="workflowList.export"]').trigger('click')
    await flushPromises()
    expect(mocks.exportWorkflow).not.toHaveBeenCalled()
    await changeConfig(wrapper, 'parameters:headers', '{"Accept":"application/json"}')
    mocks.getWorkflow.mockResolvedValue({ code: 0, data: normalizeDraft(httpWorkflow) })
    let finish!: (value: any) => void
    mocks.exportWorkflow.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    await wrapper.get('button[aria-label="workflowList.export"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('button[aria-label="workflowList.export"]').attributes('disabled')).toBeDefined()
    await wrapper.get('button[aria-label="workflowList.export"]').trigger('click')
    expect(mocks.exportWorkflow).toHaveBeenCalledTimes(1)
    finish({ code: 0, data: { filename: 'workflow.json', content: { workflow: {} } } })
    await flushPromises()
    expect(downloadClick).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})

describe('node execution logs over SSE', () => {
  afterEach(() => { vi.useRealTimers() })

  const log = { id: 1, created_at: 1000, node_id: 'step:email', level: 'INFO', message: '提取邮件链接', status: 'running' }

  it('keeps node colors and filters real logs in the bottom panel', async () => {
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { execution_id: 20, status: 'executing' } })
    let receive!: (event: any) => void
    mocks.streamRun.mockImplementation((_id, _cursor, _signal, event) => { receive = event; return new Promise(() => {}) })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click'); await flushPromises()
    receive({ type: 'run', data: { status: 'failed', node_details: {
      'step:email': { status: 'success' }, 'step:browser': { status: 'failed' }
    }, logs: [log, { ...log, id: 2, node_id: 'step:browser', status: 'failed' }], last_log_id: 2 } })
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    expect(wrapper.getComponent(WorkflowRunLogPanel).props('logs')).toHaveLength(2)
    graph.vm.$emit('select', 'node', 'step:browser'); await flushPromises()
    expect(wrapper.getComponent(WorkflowRunLogPanel).props('nodeId')).toBe('step:browser')
    expect(wrapper.find('.appearance-panel').exists()).toBe(false)
    graph.vm.$emit('logs', ''); await flushPromises()
    expect(wrapper.getComponent(WorkflowRunLogPanel).props('nodeId')).toBe('')
    expect(wrapper.getComponent(WorkflowRunLogPanel).props('open')).toBe(true)
    expect(graph.props('results')).toMatchObject({ 'step:email': { status: 'success' }, 'step:browser': { status: 'failed' } })
    graph.vm.$emit('configure', 'step:email'); await flushPromises()
    expect(wrapper.find('.appearance-panel').exists()).toBe(true)
    expect(wrapper.getComponent(WorkflowRunLogPanel).props('nodeId')).toBe('')
    wrapper.unmount()
  })

  it('keeps live node timers on the graph and freezes their completion time', async () => {
    vi.useFakeTimers()
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { execution_id: 20, status: 'executing' } })
    let receive!: (event: any) => void
    mocks.streamRun.mockImplementation((_id, _cursor, _signal, event) => { receive = event; return new Promise(() => {}) })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } }); await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click'); await flushPromises()
    expect(mocks.streamRun).toHaveBeenCalledWith(20, 0, expect.any(AbortSignal), expect.any(Function))
    expect(mocks.get).not.toHaveBeenCalled()
    receive({ type: 'run', data: { status: 'running', server_time: 1500, started_at: 1000,
      node_details: { 'step:email': { status: 'running', started_at: 1000 } }, logs: [log] } })
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    expect(graph.props('now')).toBe(1500)
    await vi.advanceTimersByTimeAsync(750)
    expect(graph.props('now')).toBe(2250)
    receive({ type: 'run', data: { status: 'completed', duration_ms: 3000,
      node_details: { 'step:email': { status: 'success', duration_ms: 2500 } }, logs: [log] } })
    await flushPromises(); await vi.advanceTimersByTimeAsync(5000)
    expect(graph.props('results')?.['step:email']).toMatchObject({ status: 'success', duration_ms: 2500 })
    expect(wrapper.getComponent(WorkflowRunLogPanel).props('logs')).toHaveLength(1)
    wrapper.unmount()
  })

  it('keeps running during reconnect, deduplicates replay, and resets for a new execution', async () => {
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { execution_id: 20, status: 'executing' } })
    const receivers: ((event: any) => void)[] = []
    const signals: AbortSignal[] = []
    mocks.streamRun.mockImplementation((_id, _cursor, signal, event) => {
      signals.push(signal); receivers.push(event); return new Promise(() => {})
    })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    receivers[0]({ type: 'connection', status: 'reconnecting' })
    await flushPromises()
    expect(button(wrapper, 'workflowCanvas.stop')).toBeDefined()
    expect(wrapper.getComponent(WorkflowRunLogPanel).props('error')).toContain('workflowCanvas.reconnecting')
    const event = { type: 'run', data: { status: 'completed', node_details: { 'step:email': { status: 'success' } }, logs: [log], last_log_id: 1 } }
    receivers[0](event); receivers[0](event)
    wrapper.getComponent(WorkflowGraph).vm.$emit('select', 'node', 'step:email')
    await flushPromises()
    expect(wrapper.getComponent(WorkflowRunLogPanel).props('logs')).toHaveLength(1)
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { execution_id: 21, status: 'pending' } })
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    expect(signals[0].aborted).toBe(true)
    expect(mocks.streamRun).toHaveBeenLastCalledWith(21, 0, expect.any(AbortSignal), expect.any(Function))
    receivers[0](event)
    await flushPromises()
    expect(wrapper.getComponent(WorkflowGraph).props('results')?.['step:email']).toBeUndefined()
    await wrapper.get('button[aria-label="common.close"]').trigger('click')
    expect(signals[1].aborted).toBe(true)
    expect(mocks.post).not.toHaveBeenCalled()
    wrapper.unmount()
    expect(signals[1].aborted).toBe(true)
  })

  it('aborts subscriptions on workflow changes and ignores late events without cancelling the task', async () => {
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { execution_id: 20, status: 'executing' } })
    let receive!: (event: any) => void
    let signal!: AbortSignal
    mocks.streamRun.mockImplementation((_id, _cursor, current, event) => { signal = current; receive = event; return new Promise(() => {}) })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    await wrapper.setProps({ workflow: { ...legacy, workflow_id: 'another' } })
    receive({ type: 'run', data: { status: 'failed', logs: [log], node_details: { 'step:email': { status: 'failed' } } } })
    await flushPromises()
    expect(signal.aborted).toBe(true)
    expect(wrapper.getComponent(WorkflowGraph).props('results')).toEqual({})
    expect(wrapper.findComponent(WorkflowRunLog).exists()).toBe(false)
    expect(mocks.post).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('receives stop tail logs over the existing SSE connection', async () => {
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { execution_id: 20, status: 'executing' } })
    mocks.post.mockResolvedValue({ code: 0, data: { status: 'failed', stopped: true } })
    let receive!: (event: any) => void
    mocks.streamRun.mockImplementation((_id, _cursor, _signal, event) => { receive = event; return new Promise(() => {}) })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    await button(wrapper, 'workflowCanvas.stop').trigger('click')
    receive({ type: 'run', data: { status: 'failed', stopped: true, duration_ms: 1200,
      node_details: { 'step:email': { status: 'interrupted', duration_ms: 1000 } },
      logs: [{ ...log, status: 'interrupted', message: '已中断' }], last_log_id: 1 } })
    wrapper.getComponent(WorkflowGraph).vm.$emit('select', 'node', 'step:email')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith('/ai/workflows/runs/20/stop')
    expect(mocks.get).not.toHaveBeenCalled()
    expect(wrapper.getComponent(WorkflowGraph).props('results')?.['step:email']).toMatchObject({ status: 'interrupted', duration_ms: 1000 })
    wrapper.unmount()
  })

  it('clears the real SSE subscription and logs before showing an AI preview', async () => {
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { execution_id: 20, status: 'executing' } })
    let signal!: AbortSignal
    mocks.streamRun.mockImplementation((_id, _cursor, current, event) => {
      signal = current
      event({ type: 'run', data: { status: 'completed', duration_ms: 2000,
        node_details: { 'step:email': { status: 'success', duration_ms: 2000 } }, logs: [log], last_log_id: 1 } })
      return new Promise(() => {})
    })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => {
      event({ type: 'preview', result: { status: 'success', nodes: [{ node_id: 'step:email', status: 'simulated', duration_ms: 0 }] } })
    })
    await wrapper.get('button[aria-label="workflowCanvas.openAssistant"]').trigger('click')
    await wrapper.get('textarea').setValue('换个样例试跑')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(signal.aborted).toBe(true)
    expect(wrapper.findComponent(WorkflowRunLog).exists()).toBe(false)
    expect(wrapper.getComponent(WorkflowGraph).props('results')?.['step:email']).toMatchObject({ status: 'simulated' })
    wrapper.unmount()
  })
})

const triggerBinding = {
  id: 14, updated_at: 70, name: '订单邮件', trigger_type: 'email', is_enabled: false,
  trigger_config: {
    match_type: 'subject_contains', match_content: '订单', unknown: { flag: false, zero: 0, nil: null },
    delivery_schedule: { enabled: true, mode: 'fixed_times', time_points: ['09:00', '18:30'], timezone: 'Asia/Shanghai' }
  }
}
const workflowWithTriggers = () => normalizeDraft({
  ...legacy, triggers: [triggerBinding], settings: {
    ...legacy.settings, workflow_triggers: { managed: true, dirty: false, items: [triggerBinding], expected: { '14': 70 } }
  }
})
const mountTriggers = async () => {
  const wrapper = shallowMount(Editor, {
    props: { workflow: workflowWithTriggers() },
    global: { stubs: { WorkflowTriggers: false, ...selectStubs } }
  })
  await flushPromises()
  wrapper.getComponent(WorkflowGraph).vm.$emit('select', 'node', 'start')
  await flushPromises()
  return wrapper
}
const editTriggerField = async (wrapper: any, label: string, value: string) => {
  const field = wrapper.get(`[aria-label="workflowCanvas.${label}"]`)
  await field.trigger('focusin')
  if (field.attributes('role') === 'combobox') await chooseOption(field, value)
  else await field.setValue(value)
  await field.trigger('focusout')
}
describe('canvas trigger configuration', () => {
  it('switches the current trigger type without adding bindings and restores each type configuration', async () => {
    const wrapper = await mountTriggers()
    const graph = wrapper.getComponent(WorkflowGraph)
    const tab = (kind: string) => wrapper.findAll('[role="tab"]').find(item => item.text() === `workflowCanvas.trigger_${kind}`)!
    expect(wrapper.findAll('[role="tab"]').map(item => item.text())).toEqual([
      'workflowCanvas.trigger_email', 'workflowCanvas.trigger_schedule'
    ])
    await tab('email').trigger('click')
    await tab('email').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers).toMatchObject({
      dirty: false, expected: { '14': 70 }, items: [triggerBinding]
    })
    await tab('schedule').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers.items).toEqual([{
      ...triggerBinding, trigger_type: 'schedule',
      trigger_config: { cron_expression: '0 9 * * *', timezone: 'Asia/Shanghai' }
    }])
    expect(tab('schedule').attributes('aria-selected')).toBe('true')
    await editTriggerField(wrapper, 'triggerCron', '*/15 * * * *')
    await tab('email').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers.items).toEqual([triggerBinding])
    await tab('schedule').trigger('click')
    expect(wrapper.get<HTMLInputElement>('input[aria-label="workflowCanvas.triggerCron"]').element.value).toBe('*/15 * * * *')
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers.items).toEqual([triggerBinding])
    await wrapper.get('button[aria-label="workflowCanvas.redo"]').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers.items[0].trigger_config.cron_expression).toBe('*/15 * * * *')
    expect(graph.props('draft').settings.workflow_triggers.expected).toEqual({ '14': 70 })
    wrapper.unmount()
  })

  it('only shows trigger types after opting in and switches only the active binding at the limit', async () => {
    const initial = normalizeDraft(legacy)
    const wrapper = shallowMount(Editor, {
      props: { workflow: initial }, global: { stubs: { WorkflowTriggers: false, ...selectStubs } }
    })
    await flushPromises()
    const graph = wrapper.getComponent(WorkflowGraph)
    graph.vm.$emit('select', 'node', 'start')
    await flushPromises()
    const tab = (kind: string) => wrapper.findAll('[role="tab"]').find(item => item.text() === `workflowCanvas.trigger_${kind}`)!
    expect(tab('schedule')).toBeUndefined()
    expect(tab('email')).toBeUndefined()
    await button(wrapper, 'workflowCanvas.addTrigger').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers).toBeUndefined()
    await tab('email').trigger('click')
    await tab('email').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers.items).toHaveLength(1)
    await tab('schedule').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers.items).toHaveLength(1)
    await wrapper.get('[aria-label="workflowCanvas.removeTrigger"]').trigger('click')
    expect(tab('schedule')).toBeUndefined()
    expect(graph.props('draft').settings.workflow_triggers.items).toEqual([])
    const many = workflowWithTriggers()
    many.triggers = Array.from({ length: 20 }, (_, index) => ({ ...triggerBinding, id: index + 1 }))
    many.settings.workflow_triggers.items = many.triggers
    many.settings.workflow_triggers.expected = Object.fromEntries(many.triggers.map((item: any) => [String(item.id), 70]))
    await wrapper.setProps({ workflow: many })
    await flushPromises()
    graph.vm.$emit('select', 'node', 'start')
    await flushPromises()
    const before = JSON.parse(JSON.stringify(graph.props('draft').settings.workflow_triggers.items))
    expect(tab('schedule').attributes('disabled')).toBeUndefined()
    const activeId = wrapper.getComponent(WorkflowTriggers).find('section button[aria-expanded="true"]')
    expect(activeId.exists()).toBe(true)
    await tab('schedule').trigger('click')
    const after = graph.props('draft').settings.workflow_triggers.items
    expect(after).toHaveLength(20)
    expect(after.filter((item: any) => item.trigger_type === 'schedule')).toHaveLength(1)
    expect(after.filter((item: any) => item.trigger_type !== 'schedule')).toEqual(
      before.filter((item: any) => item.id !== after.find((value: any) => value.trigger_type === 'schedule').id)
    )
    wrapper.unmount()
  })

  it('runs directly without creating a manual trigger and preserves historical manual bindings', async () => {
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { status: 'completed' } })
    const wrapper = await mountTriggers()
    await wrapper.setProps({ workflow: legacy })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    expect(mocks.executeWorkflow).toHaveBeenCalledWith('existing', {})
    expect(wrapper.getComponent(WorkflowGraph).props('draft').settings.workflow_triggers).toBeUndefined()
    expect(mocks.apply).not.toHaveBeenCalled()
    expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    const historical = workflowWithTriggers()
    historical.settings.workflow_triggers.items[0].trigger_type = 'manual'
    historical.settings.workflow_triggers.items[0].trigger_config = { legacy: false }
    await wrapper.setProps({ workflow: historical })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(mocks.updateWorkflow.mock.calls[0][1].settings.workflow_triggers.items)
      .toEqual(historical.settings.workflow_triggers.items)
    wrapper.unmount()
  })

  it('does not switch a trigger type while AI is editing', async () => {
    const wrapper = await mountTriggers()
    let finish!: () => void
    mocks.streamChat.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('修改触发条件')
    await wrapper.get('form').trigger('submit')
    const schedule = wrapper.findAll('[role="tab"]').find(item => item.text() === 'workflowCanvas.trigger_schedule')!
    expect(schedule.attributes('disabled')).toBeDefined()
    await schedule.trigger('click')
    expect(wrapper.getComponent(WorkflowGraph).props('draft').settings.workflow_triggers.items).toEqual([triggerBinding])
    finish()
    await flushPromises()
    wrapper.unmount()
  })

  it('updates the match field and timing without replacing the match content', async () => {
    const wrapper = await mountTriggers()
    await editTriggerField(wrapper, 'triggerMatchField', 'workflowCanvas.match_sender_contains')
    await editTriggerField(wrapper, 'triggerTiming', 'workflowCanvas.timing_random_window')
    const trigger = wrapper.getComponent(WorkflowGraph).props('draft').settings.workflow_triggers.items[0]
    expect(trigger.trigger_config).toMatchObject({
      match_type: 'sender_contains', match_content: '订单',
      execution_schedule: { mode: 'random_window', timezone: 'Asia/Shanghai' }
    })
    expect(trigger.trigger_config.delivery_schedule).toBeUndefined()
    wrapper.unmount()
  })

  it('switches to filtering before receipt, removes delayed execution, and restores the original schedule on undo', async () => {
    const wrapper = await mountTriggers()
    const graph = wrapper.getComponent(WorkflowGraph)
    await editTriggerField(wrapper, 'triggerPhase', 'workflowCanvas.phase_before_receive')
    let trigger = graph.props('draft').settings.workflow_triggers.items[0]
    expect(trigger.trigger_config.phase).toBe('before_receive')
    expect(trigger.trigger_config.delivery_schedule).toBeUndefined()
    expect(trigger.trigger_config.unknown).toEqual({ flag: false, zero: 0, nil: null })
    expect(wrapper.find('[aria-label="workflowCanvas.triggerTiming"]').exists()).toBe(false)
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    trigger = graph.props('draft').settings.workflow_triggers.items[0]
    expect(trigger.trigger_config).toEqual(triggerBinding.trigger_config)
    wrapper.unmount()
  })

  it('edits original trigger bindings in the start node and saves their identifiers and concurrency versions', async () => {
    const wrapper = await mountTriggers()
    expect(wrapper.getComponent(WorkflowTriggers).props('items')).toEqual([triggerBinding])
    expect(wrapper.get('.appearance-panel').attributes('aria-label')).toBe('workflowCanvas.triggers')
    expect(wrapper.find('input[aria-label="workflowCanvas.name"]').exists()).toBe(false)
    await editTriggerField(wrapper, 'triggerName', '新订单邮件')
    const graph = wrapper.getComponent(WorkflowGraph)
    const managed = graph.props('draft').settings.workflow_triggers
    expect(managed).toMatchObject({
      managed: true, dirty: true, expected: { '14': 70 }, items: [{ ...triggerBinding, name: '新订单邮件' }]
    })
    expect(triggerBinding.name).toBe('订单邮件')
    expect(managed.items[0].trigger_config.delivery_schedule.time_points).toEqual(['09:00', '18:30'])
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(mocks.updateWorkflow).toHaveBeenCalledWith('existing', expect.objectContaining({
      settings: expect.objectContaining({ workflow_triggers: managed })
    }))
    wrapper.unmount()
  })

  it('adds a trigger through AI without inserting an action and keeps its settings editable and undoable', async () => {
    const wrapper = await mountTriggers()
    const graph = wrapper.getComponent(WorkflowGraph)
    const before = normalizeDraft(graph.props('draft'))
    const generated = normalizeDraft(before)
    generated.settings.workflow_triggers.items.push({ id: 'new_schedule', name: '定时邮件', trigger_type: 'schedule',
      is_enabled: false, trigger_config: { cron_expression: '0 9 * * *', timezone: 'Asia/Shanghai' } })
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => {
      event({ type: 'draft', draft: generated })
    })
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('增加一个每天九点的定时触发器')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(graph.props('draft').steps).toEqual(before.steps)
    expect(graph.props('draft').settings.workflow_canvas.edges).toEqual(before.settings.workflow_canvas.edges)
    expect(graph.props('draft').settings.workflow_triggers.items).toHaveLength(2)
    expect(mocks.apply).not.toHaveBeenCalled()
    const triggerPanel = wrapper.getComponent(WorkflowTriggers)
    const scheduleHeader = triggerPanel.findAll('section button[aria-expanded]').find(item => item.text().includes('定时邮件'))!
    if (scheduleHeader.attributes('aria-expanded') !== 'true') await scheduleHeader.trigger('click')
    expect(wrapper.get<HTMLInputElement>('input[aria-label="workflowCanvas.triggerCron"]').element.value).toBe('0 9 * * *')
    await editTriggerField(wrapper, 'triggerCron', '*/15 * * * *')
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(wrapper.get<HTMLInputElement>('input[aria-label="workflowCanvas.triggerCron"]').element.value).toBe('0 9 * * *')
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers.items).toEqual([triggerBinding])
    await wrapper.get('button[aria-label="workflowCanvas.redo"]').trigger('click')
    expect(graph.props('draft').settings.workflow_triggers.items).toHaveLength(2)
    wrapper.unmount()
  })

  it('keeps invalid rule and time input visible and blocks saving or execution until fixed', async () => {
    const wrapper = await mountTriggers()
    await editTriggerField(wrapper, 'triggerTimes', '99:99')
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    expect(mocks.executeWorkflow).not.toHaveBeenCalled()
    expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    await editTriggerField(wrapper, 'triggerTimes', '08:00, 20:30')
    await editTriggerField(wrapper, 'triggerMatchMode', 'workflowCanvas.triggerRules')
    await editTriggerField(wrapper, 'triggerRules', '{"broken":')
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    expect(wrapper.get<HTMLTextAreaElement>('textarea[aria-label="workflowCanvas.triggerRules"]').element.value).toBe('{"broken":')
    await editTriggerField(wrapper, 'triggerRules', '{"logic":"or","conditions":[{"field":"email.subject","operator":"contains","value":"订单"}]}')
    await button(wrapper, 'workflowCanvas.save').trigger('click')
    await flushPromises()
    const saved = mocks.updateWorkflow.mock.calls[0][1].settings.workflow_triggers.items[0]
    expect(saved.trigger_config.execution_schedule.time_points).toEqual(['08:00', '20:30'])
    expect(saved.trigger_config.rules.logic).toBe('or')
    expect(saved.trigger_config.unknown).toEqual({ flag: false, zero: 0, nil: null })
    wrapper.unmount()
  })

  it('shows AI trigger changes in the selected inspector and restores the previous values on undo', async () => {
    const wrapper = await mountTriggers()
    const changed = workflowWithTriggers()
    changed.settings.workflow_triggers.items[0].trigger_config.match_content = 'AI 订单'
    changed.settings.workflow_triggers.dirty = true
    mocks.streamChat.mockImplementation(async (_draft, _message, _history, _signal, event) => event({ type: 'draft', draft: changed }))
    await wrapper.get('textarea[aria-label="workflowCanvas.message"]').setValue('修改触发条件')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get<HTMLInputElement>('input[aria-label="workflowCanvas.triggerMatchContent"]').element.value).toBe('AI 订单')
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    expect(wrapper.get<HTMLInputElement>('input[aria-label="workflowCanvas.triggerMatchContent"]').element.value).toBe('订单')
    wrapper.unmount()
  })

  it('deletes only the selected trigger in the draft and retains its original binding when undone', async () => {
    const wrapper = await mountTriggers()
    await wrapper.get('button[aria-label="workflowCanvas.removeTrigger"]').trigger('click')
    expect(wrapper.getComponent(WorkflowGraph).props('draft').settings.workflow_triggers.items).toEqual([])
    expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    await wrapper.get('button[aria-label="workflowCanvas.undo"]').trigger('click')
    const restored = wrapper.getComponent(WorkflowGraph).props('draft').settings.workflow_triggers
    expect(restored.items).toEqual([triggerBinding])
    expect(restored.expected).toEqual({ '14': 70 })
    wrapper.unmount()
  })
})


describe('canvas runs', () => {
  it('starts a manual task immediately, without a test dialog, saving or a preview', async () => {
    mocks.executeWorkflow.mockResolvedValue({ code: 0, data: { execution_id: 91, status: 'executing' } })
    mocks.streamRun.mockImplementation(async (_id, _cursor, _signal, event) => {
      event({ type: 'run', data: { status: 'completed', node_details: { 'step:email': { status: 'success', duration_ms: 12 } }, logs: [] } })
    })
    const wrapper = shallowMount(Editor, { props: { workflow: legacy } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(WorkflowTriggerInput).exists()).toBe(false)
    expect(mocks.executeWorkflow).toHaveBeenCalledExactlyOnceWith('existing', {})
    expect(mocks.run).not.toHaveBeenCalled()
    expect(button(wrapper, 'workflowTest.title')).toBeUndefined()
    expect(mocks.streamRun).toHaveBeenCalledWith(91, 0, expect.any(AbortSignal), expect.any(Function))
    expect(wrapper.getComponent(WorkflowGraph).props('results')?.['step:email']).toMatchObject({ status: 'success', duration_ms: 12 })
    expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    expect(mocks.preview).not.toHaveBeenCalled()
    wrapper.unmount()
  })
  it('prepares an email trigger once, then closes the dialog and follows the real run', async () => {
    mocks.run.mockResolvedValue({ code: 0, data: { execution_id: 92, status: 'executing' } })
    const wrapper = shallowMount(Editor, { props: { workflow: workflowWithTriggers() } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    expect(mocks.run).not.toHaveBeenCalled()
    const event = { trigger_type: 'email', sample: { subject: '订单' } }
    wrapper.getComponent(WorkflowTriggerInput).vm.$emit('start', event)
    await flushPromises()
    expect(mocks.run).toHaveBeenCalledWith(expect.objectContaining({ workflow_id: 'existing' }), event)
    expect(wrapper.findComponent(WorkflowTriggerInput).exists()).toBe(false)
    expect(mocks.streamRun).toHaveBeenCalledWith(92, 0, expect.any(AbortSignal), expect.any(Function))
    expect(mocks.updateWorkflow).not.toHaveBeenCalled()
    wrapper.unmount()
  })
  it('keeps unmatched trigger data editable without submitting a run or displaying fake node success', async () => {
    const outcome = { status: 'not_triggered', trigger: { matched: false, mode: 'email', items: [] } }
    mocks.run.mockResolvedValue({ code: 0, data: outcome })
    const wrapper = shallowMount(Editor, { props: { workflow: workflowWithTriggers() } })
    await flushPromises()
    await button(wrapper, 'workflowCanvas.run').trigger('click')
    wrapper.getComponent(WorkflowTriggerInput).vm.$emit('start', { trigger_type: 'email', sample: { subject: '问候' } })
    await flushPromises()
    expect(wrapper.getComponent(WorkflowTriggerInput).props('outcome')).toEqual(outcome)
    expect(mocks.streamRun).not.toHaveBeenCalled()
    expect(wrapper.getComponent(WorkflowGraph).props('results')).toEqual({})
    wrapper.unmount()
  })
})
