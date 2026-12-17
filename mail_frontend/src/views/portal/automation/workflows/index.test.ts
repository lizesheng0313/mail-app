import { chooseOption } from '@/components/CustomSelect/testUtils'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import zhCN from '@/i18n/messages/zh-CN'
import Page from './index.vue'
import WorkflowGraph from '@/ai/workflow/WorkflowGraph.vue'
import { assistantVisible, workflowAssistant } from '@/services/unifiedAssistant'
import WorkflowInteraction from '@/ai/workflow/WorkflowInteraction.vue'
import WorkflowCanvasEditor from '@/ai/workflow/WorkflowCanvasEditor.vue'

const mocks = vi.hoisted(() => ({
  getWorkflows: vi.fn(), getWorkflow: vi.fn(), importWorkflow: vi.fn(),
  get: vi.fn(), post: vi.fn(), remove: vi.fn(), chat: vi.fn(), answer: vi.fn(), validate: vi.fn(),
  createWorkflow: vi.fn(), executeWorkflow: vi.fn(), stream: vi.fn(), preview: vi.fn(), run: vi.fn(),
  registerBrowser: vi.fn()
}))
vi.mock('@/services/realtimeClient', () => ({ ensureDesktopBrowser: mocks.registerBrowser }))
vi.mock('@/api/workflow', () => ({ workflowApi: mocks }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get, post: mocks.post, delete: mocks.remove } }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
vi.mock('@/ai/workflow/api', () => ({
  authoringApi: { run: mocks.run, answer: mocks.answer, preview: mocks.preview, validate: mocks.validate, catalog: async () => ({ code: 0, data: { tools: [], agent_ready: true } }) },
  streamChat: mocks.chat, streamRun: mocks.stream
}))

vi.mock('@/services/clientPlatform', () => ({ isTauri: () => true, isAndroidApp: () => false }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => 'Chrome' }))
let page: VueWrapper
const button = (label: string) => page.findAll('button').find(item => item.text().trim() === label)!
const owned = [{ id: 7, email: 'one@outlook.com' }, { id: 8, email: 'two@outlook.com' }]
async function open(path = '/user/automation/workflows') {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/user/automation/workflows', component: Page }] })
  await router.push(path)
  page = mount(Page, { global: {
    plugins: [router, createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })],
    stubs: { teleport: true, WorkflowGraph: true, PageHeader: true }
  } })
  await flushPromises()
  return router
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.registerBrowser.mockResolvedValue('ready')
  mocks.stream.mockResolvedValue(undefined)
  mocks.getWorkflows.mockResolvedValue({ code: 0, data: { workflows: [] } })
  mocks.get.mockImplementation((_url, config) => Promise.resolve({ code: 0, data: {
    items: config.params.provider === 'microsoft' ? owned.map(row => ({ ...row, type: 'external' }))
      : [{ id: 12, email: 'alt@example.test', type: config.params.type }]
  } }))
})
afterEach(() => page?.unmount())

it('keeps task filters and actions at the same height when searching and changing status', async () => {
  await open()
  const search = page.get('input[placeholder="搜索任务"]')
  const status = page.get('[role="combobox"]')
  expect(status.text()).toBe('所有状态')
  for (const control of [search, status, button('查询'), button('从文件导入'), button('新建任务')]) {
    expect(control.classes().filter(name => name.startsWith('h-'))).toEqual(['h-10'])
  }
  await search.setValue('邮件')
  await chooseOption(status, '活跃')
  expect(status.text()).toBe('活跃')
  await search.trigger('keyup', { key: 'Enter' })
  await flushPromises()
  expect(mocks.getWorkflows).toHaveBeenCalledTimes(2)
  expect(status.classes()).toContain('h-10')
})

it('imports an existing workflow file through the renamed control without opening a new task', async () => {
  mocks.importWorkflow.mockResolvedValue({ code: 0 })
  await open()
  const input = page.get('input[type="file"]')
  const chooser = vi.spyOn(input.element as HTMLInputElement, 'click')
  await button('从文件导入').trigger('click')
  expect(chooser).toHaveBeenCalledOnce()
  const existing = { name: '旧任务', steps: [{ plugin_id: 'builtin:delay', parameters: { seconds: 1 } }] }
  Object.defineProperty(input.element, 'files', { value: [{ text: async () => JSON.stringify(existing) }] })
  await input.trigger('change')
  await flushPromises()
  expect(mocks.importWorkflow).toHaveBeenCalledExactlyOnceWith(existing, expect.any(String))
  expect(mocks.getWorkflows).toHaveBeenCalledTimes(2)
  expect(page.find('[role="dialog"]').exists()).toBe(false)
})

it('opens one blank canvas immediately, ready for chat and manual editing, without sending or saving', async () => {
  await open()
  assistantVisible.value = false
  await button('新建任务').trigger('click')
  await flushPromises()
  expect(page.get('[role="dialog"]').attributes('aria-label')).toBe('任务画布')
  expect(page.findAll('[role="dialog"]')).toHaveLength(1)
  expect(page.get('aside').text()).toContain('选择节点')
  expect(page.getComponent(WorkflowGraph).props('draft').steps).toEqual([])
  expect(assistantVisible.value).toBe(false)
  expect(workflowAssistant.value?.blankCanvas?.value).toBe(true)
  expect(mocks.chat).not.toHaveBeenCalled()
  expect(mocks.post).not.toHaveBeenCalled()
  await page.get('input[aria-label="任务名称"]').setValue('我自己的任务')
  expect(page.text()).not.toContain('常用任务')
  expect(page.get('[data-category]').attributes('data-category')).toBe('templates')
  expect(page.get('[data-category=templates]').text()).toContain('微软邮箱辅助绑定')
  expect(page.find('[data-category=mail]').exists()).toBe(false)
  await workflowAssistant.value!.submit('收到邮件后提取附件')
  expect(mocks.chat.mock.calls[0][0].name).toBe('我自己的任务')
  expect(page.findAllComponents(WorkflowCanvasEditor)).toHaveLength(1)
  page.getComponent(WorkflowCanvasEditor).vm.$emit('close')
  await flushPromises()
  expect(workflowAssistant.value).toBeNull()
  await button('新建任务').trigger('click')
  expect(page.getComponent(WorkflowGraph).props('draft').name).toBe('')
})

it('opens a connected, paused email template without running anything', async () => {
  await open('/user/automation/workflows?template=links')
  const draft = page.getComponent(WorkflowGraph).props('draft')
  expect(draft.settings.workflow_triggers.items[0]).toMatchObject({ trigger_type: 'email', is_enabled: false })
  expect(draft.settings.workflow_canvas.edges).toHaveLength(2)
  expect(draft.steps[0].action).toBe('extract_urls_from_email')
  expect(workflowAssistant.value?.name.value).toBe('提取邮件链接')
  await page.get('button[aria-label="撤销"]').trigger('click')
  expect(page.getComponent(WorkflowGraph).props('draft').steps).toEqual([])
  expect(mocks.chat).not.toHaveBeenCalled()
  expect(mocks.post).not.toHaveBeenCalled()
})

it('opens the template as editable user-owned graph data without loading mailboxes or accepting URL inputs', async () => {
  const router = await open('/user/automation/workflows?template=auxiliary&mailbox_id=8')
  const graph = page.getComponent(WorkflowGraph)
  const draft = graph.props('draft')
  expect(router.currentRoute.value.query.template).toBeUndefined()
  expect(draft.steps.map(step => step.plugin_id)).toEqual([
    'mail:request_mailboxes', 'mail:request_mailboxes', 'builtin:condition',
    'mail:pair_mailboxes', 'mail:generate_mailboxes', 'mail:pair_mailboxes', 'builtin:loop'
  ])
  expect(draft.settings.workflow_canvas.execution).toBe('graph')
  expect(draft.settings.workflow_canvas.direction).toBe('horizontal')
  expect(page.find('.subflows').exists()).toBe(false)
  const projection = graph.props('projection')!
  expect(projection.nodes.get('step:processAccounts')?.node.title).toBe('逐个处理微软邮箱')
  expect(projection.nodes.get('step:processAccounts/step%3Aopen')?.step?.action).toBe('open_browser')
  expect(draft.settings.workflow_canvas.edges).toHaveLength(9)
  expect(draft.steps[2].parameters).toEqual({ condition: '${auxiliary.generate}', operator: '==', value: true })
  expect(draft.steps[4].parameters.count).toBe('${plan.missing}')
  expect(draft.steps[3].parameters.require_complete).toBeUndefined()
  expect(draft.steps[5].parameters.require_complete).toBe(true)
  expect(draft.settings.workflow_triggers).toBeUndefined()
  graph.vm.$emit('select', 'node', 'start')
  await flushPromises()
  expect(page.find('.workflow-triggers').exists()).toBe(false)
  expect(JSON.stringify(draft)).not.toContain('mailbox_id')
  expect(mocks.get).not.toHaveBeenCalled()
  expect(mocks.post).not.toHaveBeenCalled()
  graph.vm.$emit('select', 'node', 'step:choice')
  await flushPromises()
  expect(page.find('[data-field="parameters:condition"]').exists()).toBe(true)
  await workflowAssistant.value!.submit('把条件反过来')
  expect(mocks.chat.mock.calls[0][0].steps[2].plugin_id).toBe('builtin:condition')
})

it('edits a loop action on the main canvas without changing scope or opening a second editor', async () => {
  await open('/user/automation/workflows?template=auxiliary')
  const graph = page.getComponent(WorkflowGraph)
  const id = 'step:processAccounts/step%3Aopen'
  graph.vm.$emit('select', 'node', id)
  await flushPromises()
  expect(graph.props('selectedId')).toBe(id)
  expect(page.get('input[aria-label="名称"]').element).toHaveProperty('value', '打开微软网页')
  expect(button('运行')).toBeDefined()
  expect(page.findAllComponents(WorkflowGraph)).toHaveLength(1)
  const child = () => graph.props('draft').steps[6].parameters.workflow
  await page.get('input[aria-label="名称"]').setValue('打开指定网页')
  expect(child().settings.workflow_canvas.nodes.find((n: any) => n.id === 'step:open').title).toBe('打开指定网页')
  graph.vm.$emit('select', 'node', 'step:processAccounts/start')
  await flushPromises()
  expect(page.find('.workflow-triggers').exists()).toBe(false)
  expect(graph.props('draft').steps).toHaveLength(7)
  expect(mocks.run).not.toHaveBeenCalled()
  expect(mocks.executeWorkflow).not.toHaveBeenCalled()
})

it('does not start an auxiliary run or ask for mailboxes before the desktop is registered', async () => {
  mocks.registerBrowser.mockResolvedValueOnce('loginRequired')
  await open('/user/automation/workflows?template=auxiliary')
  await button('运行').trigger('click')
  await flushPromises()
  expect(page.text()).toContain('当前登录未关联本机，请退出后重新登录')
  expect(mocks.run).not.toHaveBeenCalled()
  expect(mocks.executeWorkflow).not.toHaveBeenCalled()
  expect(mocks.get).not.toHaveBeenCalled()
  expect(page.findComponent(WorkflowInteraction).exists()).toBe(false)
})

async function startRun() {
  await open()
  await button('新建任务').trigger('click')
  await flushPromises()
  await page.get('[data-category=templates] button[draggable]').trigger('click')
  await flushPromises()
  let receive!: (event: any) => void
  mocks.validate.mockResolvedValue({ code: 0, data: { errors: [] } })
  mocks.createWorkflow.mockResolvedValue({ code: 0, data: { workflow_id: 'new' } })
  mocks.getWorkflow.mockImplementation(async () => ({ code: 0, data: {
    ...mocks.createWorkflow.mock.calls[0][0], workflow_id: 'new'
  } }))
  mocks.run.mockResolvedValue({ code: 0, data: { execution_id: 71, status: 'executing', created: true, workflow_id: 'new' } })
  mocks.answer.mockResolvedValue({ code: 0 })
  mocks.stream.mockImplementation(async (_id, _cursor, _signal, callback) => { receive = callback })
  expect(button('测试')).toBeUndefined()
  expect(button('执行')).toBeUndefined()
  await button('运行').trigger('click')
  await flushPromises()
  expect(mocks.run).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: '微软邮箱辅助绑定' }), undefined)
  expect(mocks.executeWorkflow).not.toHaveBeenCalled()
  return async (interaction: Record<string, any> | null) => {
    receive({ type: 'run', data: { status: interaction ? 'running' : 'completed', interaction } })
    await flushPromises()
  }
}
const choose = { kind: 'mailboxes', request_id: 'a', step_id: 'addresses', title: '选择辅助邮箱',
  mode: 'multiple', source: 'all', allow_generate: true }

it('shows only the requested interaction, submits ordered references once and does not mutate the workflow', async () => {
  const receive = await startRun()
  await receive({ ...choose, request_id: 'b', title: '选择微软邮箱', source: 'microsoft', allow_generate: false })
  expect(mocks.get.mock.lastCall?.[1].params).toMatchObject({ type: 'external', provider: 'microsoft' })
  const panel = () => page.getComponent(WorkflowInteraction)
  await panel().get('input[type=checkbox]').setValue(true)
  expect(panel().text()).toContain('已选 2 个邮箱')
  await panel().findAll('button').find(item => item.text() === '确认')!.trigger('click')
  expect(mocks.answer).toHaveBeenCalledWith(71, 'b', {
    mailboxes: [{ id: 7, type: 'external' }, { id: 8, type: 'external' }], generate: false
  })
  await receive(choose)
  await panel().get('input[type=checkbox]').setValue(true)
  const generate = panel().findAll('button').find(item => item.text() === '生成邮箱')!
  expect(generate.attributes('aria-pressed')).toBe('false')
  await panel().findAll('button').find(item => item.text() === '确认')!.trigger('click')
  await receive(choose)
  expect(mocks.answer).toHaveBeenLastCalledWith(71, 'a', { mailboxes: [{ type: 'hosted', id: 12 }], generate: false })
  expect(mocks.answer).toHaveBeenCalledTimes(2)
  expect(mocks.post).not.toHaveBeenCalled()
  expect(JSON.stringify(page.getComponent(WorkflowGraph).props('draft'))).not.toContain('@')
  await receive(null)
  expect(page.findComponent(WorkflowInteraction).exists()).toBe(false)
})

it('carries the explicitly chosen generation source to the engine without creating mailboxes in the view', async () => {
  const receive = await startRun()
  await receive(choose)
  mocks.get.mockResolvedValueOnce({ code: 0, data: { items: [
    { id: 11, domain_name: 'mine.test', verification_status: 'verified' },
    { id: 12, domain_name: 'expired.test', verification_status: 'verified', expires_at: 1 }
  ] } })
  const panel = () => page.getComponent(WorkflowInteraction)
  await panel().findAll('button').find(item => item.text() === '生成邮箱')!.trigger('click'); await flushPromises()
  expect(mocks.answer).not.toHaveBeenCalled()
  expect(panel().text()).toContain('mine.test')
  const confirm = panel().findAll('button').find(item => item.text() === '确认')!
  await Promise.all([confirm.trigger('click'), confirm.trigger('click')])
  expect(mocks.answer).toHaveBeenCalledExactlyOnceWith(71, 'a', { mailboxes: [], generate: true, generation: { source: 'hosted', domain_id: 11 } })
  expect(mocks.post).not.toHaveBeenCalled()
  await receive({ kind: 'create', title: '生成邮箱', request_id: 'd', count: 1, created: 1, source: 'system', error: '额度不足' })
  expect(panel().text()).toContain('已生成 1 个邮箱'); expect(panel().text()).toContain('额度不足')
  await panel().findAll('button').find(item => item.text() === '确认生成')!.trigger('click')
  expect(mocks.answer).toHaveBeenLastCalledWith(71, 'd', { source: 'system' })
})

it('rechecks owned addresses and keeps the final review manual', async () => {
  const receive = await startRun()
  mocks.post.mockResolvedValue({ code: 0, data: { excluded: 0, items: [
    { ...owned[0], status: 'existing', auxiliary: null },
    { ...owned[1], status: 'pending', auxiliary: { id: 12, email: 'alt@example.test' } }
  ] } })
  await receive({ kind: 'review', title: '本人确认', request_id: 'r',
    primary: owned.map(item => ({ type: 'external', id: item.id })), auxiliary: [{ type: 'hosted', id: 12 }] })
  const panel = page.getComponent(WorkflowInteraction)
  expect(mocks.post).toHaveBeenCalledExactlyOnceWith('/unified-emails/microsoft-auxiliary/review',
    { primary_ids: [7, 8], auxiliary_type: 'hosted', auxiliary_ids: [12] }, expect.anything())
  expect(panel.get('a').attributes('href')).toBe('https://account.microsoft.com/security')
  await chooseOption(panel.get('[role=combobox]'), '本人已确认')
  expect(panel.get('[role=status]').text()).toContain('本人已确认 1')
  expect(mocks.answer).not.toHaveBeenCalled()
  await panel.findAll('button').find(item => item.text() === '确认')!.trigger('click')
  expect(mocks.answer).toHaveBeenCalledWith(71, 'r', { confirmed: true })
  expect(mocks.chat).not.toHaveBeenCalled()
})

it('confirms actual binding without manual success marks or an unrelated security-page link', async () => {
  const receive = await startRun()
  mocks.post.mockResolvedValue({ code: 0, data: { excluded: 0, items: [
    { ...owned[0], status: 'pending', auxiliary: { id: 12, email: 'alt@example.test' } }
  ] } })
  await receive({ kind: 'review', binding: true, title: '绑定辅助邮箱', request_id: 'bind-review',
    primary: [{ type: 'external', id: 7 }], auxiliary: [{ type: 'hosted', id: 12 }] })
  const panel = page.getComponent(WorkflowInteraction)
  expect(panel.find('a').exists()).toBe(false)
  expect(panel.find('[role=combobox]').exists()).toBe(false)
  expect(mocks.answer).not.toHaveBeenCalled()
  await panel.findAll('button').find(button => button.text() === '绑定辅助邮箱')!.trigger('click')
  expect(mocks.answer).toHaveBeenLastCalledWith(71, 'bind-review', { confirmed: true })
})

it('shows the verified binding result without sending a client success claim', async () => {
  const receive = await startRun()
  mocks.get.mockResolvedValue({ code: 0, data: { status: 'succeeded' } })
  await receive({ kind: 'auxiliary_binding', title: '绑定辅助邮箱', request_id: 'binding',
    task_id: 'a'.repeat(32), index: 1, total: 2 })
  await flushPromises()
  expect(mocks.get).toHaveBeenCalledWith('/unified-emails/microsoft-auxiliary/' + 'a'.repeat(32), expect.anything())
  expect(mocks.answer).not.toHaveBeenCalled()
  expect(page.text()).toContain('绑定成功')
})

it('leaves an interactive template without sending a stop request or keeping the old view locked', async () => {
  const receive = await startRun()
  await receive(choose)
  await page.get('button[aria-label="关闭"]').trigger('click'); await flushPromises()
  expect(page.getComponent(WorkflowGraph).props('draft').steps).toEqual([])
  expect(page.findComponent(WorkflowInteraction).exists()).toBe(false)
  expect(button('运行').attributes('disabled')).toBeUndefined()
  expect(mocks.post).not.toHaveBeenCalled(); expect(mocks.remove).not.toHaveBeenCalled()
})


it('keeps a new run inside the same canvas while the first runtime input is requested', async () => {
  mocks.run.mockResolvedValue({ code: 0, data: { execution_id: 93, status: 'executing', created: true, workflow_id: 'new_real_test', updated_at: 100 } })
  let onRun: (event: any) => void
  mocks.stream.mockImplementation((_id, _cursor, _signal, callback) => {
    onRun = callback
    return new Promise(() => {})
  })
  await open()
  await button('新建任务').trigger('click')
  await flushPromises()
  await page.findAll('button').find(item => item.text().includes('微软邮箱辅助绑定'))!.trigger('click')
  await flushPromises()
  expect(button('测试')).toBeUndefined()
  expect(button('执行')).toBeUndefined()
  await button('运行').trigger('click')
  await flushPromises()
  const editor = page.getComponent(WorkflowCanvasEditor)
  expect(page.find('[aria-label="任务画布"]').exists()).toBe(true)
  expect(page.getComponent(WorkflowGraph).props('draft').workflow_id).toBe('new_real_test')
  expect(mocks.getWorkflows).toHaveBeenCalledTimes(1)
  onRun!({ type: 'run', data: { status: 'running', node_details: { 'step:accounts': { status: 'running' } },
    interaction: { kind: 'mailboxes', request_id: 'real_select', step_id: 'accounts', title: '选择微软邮箱', source: 'microsoft', mode: 'multiple' }, logs: [] } })
  await flushPromises()
  expect(page.find('[aria-label="任务画布"]').exists()).toBe(true)
  expect(page.getComponent(WorkflowCanvasEditor).element).toBe(editor.element)
  expect(page.getComponent(WorkflowInteraction).props('execution')).toBe(93)
  editor.vm.$emit('close')
  await flushPromises()
  expect(mocks.getWorkflows).toHaveBeenCalledTimes(2)
})
