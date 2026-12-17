import { flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Viewer from './WorkflowExecutionViewer.vue'
import Graph from './WorkflowGraph.vue'
import LogPanel from './WorkflowRunLog.vue'
import BottomPanel from './WorkflowRunLogPanel.vue'
import { executionAssistantContext, workflowAssistant } from '@/services/unifiedAssistant'

const mocks = vi.hoisted(() => ({ canvas: vi.fn(), stream: vi.fn(), legacy: vi.fn(), user: null as any }))
vi.mock('./api', () => ({ authoringApi: { runCanvas: mocks.canvas }, streamRun: mocks.stream }))
vi.mock('@/api/workflow', () => ({ workflowApi: { getExecutionLogs: mocks.legacy } }))
vi.mock('@/stores/user', () => ({ useUserStore: () => mocks.user }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'zh-CN' } }) }))
const record = { id: 20, workflow_id: 'wf-own', execution_id: 'exec-own', status: 'completed', duration: 500 }
const frozen = { name: '执行时的任务', steps: [{ step_id: 'read', name: '读取邮件', plugin_id: 'builtin:delay', action: 'delay', parameters: { seconds: 1 } }] }
const wrappers: ReturnType<typeof mount>[] = []
const render = () => {
  const wrapper = mount(Viewer, { props: { execution: record, name: '当前改名后的任务' }, global: { stubs: { WorkflowGraph: true, WorkflowRunLog: true } } })
  wrappers.push(wrapper); return wrapper
}
beforeEach(() => {
  vi.resetAllMocks(); mocks.user = reactive({ user: { id: 41, is_admin: false } })
  mocks.canvas.mockResolvedValue({ code: 0, data: { draft: frozen, tools: [] } })
  mocks.stream.mockImplementation(() => new Promise(() => {}))
  executionAssistantContext.value = null; workflowAssistant.value = null
})
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.useRealTimers() })

it('uses the frozen graph with no editor controls or local assistant and keeps one global assistant context', async () => {
  const original = JSON.stringify(frozen)
  const wrapper = render(); await flushPromises()
  expect(wrapper.get('header h2').text()).toBe('执行时的任务')
  expect(wrapper.get('header').findAll('button')).toHaveLength(1)
  expect(wrapper.get('header button').attributes('aria-label')).toBe('common.close')
  expect(wrapper.find('input').exists()).toBe(false)
  expect(wrapper.find('.assistant-panel').exists()).toBe(false)
  expect(wrapper.find('.assistant-launcher').exists()).toBe(false)
  expect(wrapper.getComponent(Graph).props('disabled')).toBe(true)
  wrapper.getComponent(Graph).vm.$emit('move', 'step:read', { x: 900, y: 900 })
  wrapper.getComponent(Graph).vm.$emit('connect', { source: 'start', target: 'end' })
  expect(JSON.stringify(frozen)).toBe(original)
  expect(workflowAssistant.value).toBeNull()
  expect(executionAssistantContext.value).toMatchObject({ executionId: 20, name: '执行时的任务' })
  const signal = mocks.stream.mock.calls[0][2]
  wrapper.unmount()
  expect(signal.aborted).toBe(true)
  expect(executionAssistantContext.value).toBeNull()
})

it('shares node colors and filters logs in the same bottom panel', async () => {
  const wrapper = render(); await flushPromises()
  const receive = mocks.stream.mock.calls[0][3]
  receive({ type: 'run', data: { status: 'failed', started_at: 100, duration_ms: 450,
    node_details: { 'step:read': { status: 'failed', duration_ms: 400 } }, last_log_id: 2,
    logs: [{ id: 1, message: '开始执行', level: 'INFO' }, { id: 2, node_id: 'step:read', message: '读取失败', level: 'ERROR' }] } })
  await flushPromises()
  expect(wrapper.getComponent(Graph).props('results')).toMatchObject({ 'step:read': { status: 'failed' } })
  expect(wrapper.getComponent(BottomPanel).props('logs')).toHaveLength(2)
  wrapper.getComponent(Graph).vm.$emit('select', 'node', 'step:read'); await flushPromises()
  expect(wrapper.getComponent(BottomPanel).props('nodeId')).toBe('step:read')
  wrapper.getComponent(Graph).vm.$emit('logs', ''); await flushPromises()
  expect(wrapper.getComponent(BottomPanel).props('nodeId')).toBe('')
  expect(wrapper.getComponent(BottomPanel).props('open')).toBe(true)
  expect(wrapper.find('[data-testid="canvas-bottom-logs"]').exists()).toBe(false)
  expect(mocks.legacy).not.toHaveBeenCalled()
})

it('discards an old record response and stream after switching records', async () => {
  let finish!: (value: any) => void
  mocks.canvas.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const wrapper = render()
  await wrapper.setProps({ execution: { ...record, id: 21, execution_id: 'exec-new' } }); await flushPromises()
  expect(mocks.stream).toHaveBeenCalledWith(21, 0, expect.any(AbortSignal), expect.any(Function))
  finish({ code: 0, data: { draft: { ...frozen, name: '旧记录迟到响应' } } }); await flushPromises()
  expect(wrapper.text()).not.toContain('旧记录迟到响应')
  expect(mocks.stream).toHaveBeenCalledTimes(1)
})

it('does not substitute the current workflow for a missing snapshot or change legacy log permissions', async () => {
  mocks.canvas.mockRejectedValue({ response: { status: 404 } })
  mocks.legacy.mockResolvedValue({ code: 0, data: { logs: [{ log_message: '历史日志', log_level: 'INFO', created_at: 100 }] } })
  const wrapper = render(); await flushPromises()
  expect(wrapper.text()).toContain('workflowCanvas.snapshotUnavailable')
  expect(wrapper.findComponent(Graph).exists()).toBe(false)
  expect(mocks.legacy).toHaveBeenCalledExactlyOnceWith('wf-own', 'exec-own')
  expect(wrapper.getComponent(LogPanel).props('logs')[0].message).toBe('历史日志')
  expect(mocks.stream).not.toHaveBeenCalled()
})

it('clears a private run and ignores its pending response on account change', async () => {
  let finish!: (value: any) => void
  mocks.canvas.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const wrapper = render()
  mocks.user.user.id = 42; await flushPromises()
  expect(wrapper.emitted('close')).toHaveLength(1)
  expect(executionAssistantContext.value).toBeNull()
  finish({ code: 0, data: { draft: frozen } }); await flushPromises()
  expect(wrapper.findComponent(Graph).exists()).toBe(false)
  expect(mocks.stream).not.toHaveBeenCalled()
})
