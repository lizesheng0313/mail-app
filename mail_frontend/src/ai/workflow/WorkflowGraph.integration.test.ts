import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Graph from './WorkflowGraph.vue'
import { taskTemplates, templateDraft } from './taskTemplates'
import { VueFlow, useVueFlow } from '@vue-flow/core'
import { graphOf, normalizeDraft } from './model'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

afterEach(() => {
  vi.unstubAllGlobals()
  delete (SVGElement.prototype as any).getBBox
})

describe('workflow graph synchronization with Vue Flow', () => {
  it('forks at the mailbox source and rejoins before the account loop', async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0 })
    })
    const draft = templateDraft(taskTemplates[0], key => key)
    const wrapper = mount(Graph, { props: { draft } })
    await flushPromises()
    expect(wrapper.get('[data-id="start"]').text()).toContain('开始')
    expect(wrapper.text()).not.toContain('workflowCanvas.triggers')
    expect(wrapper.text()).not.toContain('workflowCanvas.triggerManualExecution')
    expect(wrapper.findAll('.vue-flow__node-container')).toHaveLength(1)
    const toggle = () => wrapper.get('[data-frame="step:processAccounts"] button[aria-expanded]')
    expect(toggle().attributes('aria-expanded')).toBe('false')
    expect(wrapper.findAll('.vue-flow__node-action')).toHaveLength(draft.steps.length - 1)
    expect(wrapper.findAll('.vue-flow__edge-path')).toHaveLength(9)
    await toggle().trigger('click')
    expect(wrapper.emitted('fold')).toEqual([['step:processAccounts', false]])
    const expanded = normalizeDraft(draft)
    graphOf(expanded).nodes.find(n => n.step_id === 'processAccounts')!.folded = false
    await wrapper.setProps({ draft: expanded })
    await flushPromises()
    expect(toggle().attributes('aria-expanded')).toBe('true')
    expect(wrapper.findAll('.vue-flow__node-action')).toHaveLength(draft.steps.length - 1 + 15)
    expect(wrapper.get('[data-id="step:processAccounts/step%3Aopen"]').text()).toContain('workflowCanvas.bindingSteps.open')
    expect(wrapper.findAll('.vue-flow__edge-path')).toHaveLength(9 + 17)
    const store = useVueFlow(wrapper.getComponent(VueFlow).props('id'))
    const arrival = 'step:processAccounts/step%3Aarrival'
    expect(wrapper.get('[data-id="' + arrival + '"]').text()).toContain('workflowCanvas.bindingSteps.auxInbox')
    expect(store.getEdges.value.filter(edge => edge.source === arrival || edge.target === arrival)
      .map(edge => [edge.source, edge.target])).toEqual([
      ['step:processAccounts/step%3ArequestCode', arrival],
      [arrival, 'step:processAccounts/step%3AwaitCode']
    ])
    expect(wrapper.get('[data-id="step:processAccounts/step%3AwaitCode"]').text()).toContain('workflowCanvas.extraction.codes')
    expect(store.getEdges.value.filter(edge => edge.source === 'step:choice')
      .map(edge => [edge.sourceHandle, edge.target])).toEqual([['true', 'step:plan'], ['false', 'step:pairs']])
    await wrapper.setProps({ selectedId: 'step:addresses', activeEdges: ['choice-pairs'] })
    await flushPromises()
    expect(wrapper.findAll('.vue-flow__edge-path')).toHaveLength(9 + 17)
    const flow = wrapper.getComponent(VueFlow)
    expect(flow.props('nodesConnectable')).toBe(true)
    flow.vm.$emit('connect', { source: 'step:choice', sourceHandle: 'true', target: 'step:processAccounts/step%3Aopen' })
    expect(wrapper.emitted('connect')).toBeUndefined()
    flow.vm.$emit('connect', { source: 'step:choice', sourceHandle: 'true', target: 'step:processAccounts' })
    expect(wrapper.emitted('connect')).toEqual([[{ source: 'step:choice', branch: 'true', target: 'step:processAccounts' }]])
    await wrapper.setProps({ disabled: true, draft, results: { 'step:processAccounts': 'running' } })
    await flushPromises()
    expect(wrapper.get('[data-frame="step:processAccounts"]').attributes('data-run-status')).toBe('running')
    await toggle().trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.vue-flow__edge-path')).toHaveLength(26)
    await toggle().trigger('click')
    await flushPromises()
    expect(wrapper.findAll('.vue-flow__edge-path')).toHaveLength(9)
    expect(wrapper.emitted('fold')).toHaveLength(1)
    expect(graphOf(draft).nodes.find(n => n.step_id === 'processAccounts')?.folded).toBeUndefined()
    wrapper.unmount()
  })

  it('keeps every edge when AI replaces an empty draft with nodes and branches', async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0 })
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = mount(Graph, { props: { draft: normalizeDraft() } })
    await flushPromises()
    await wrapper.setProps({ disabled: true })

    const generated = normalizeDraft({
      steps: [
        { step_id: 'condition', plugin_id: 'builtin:condition', name: '主题匹配判断' },
        { step_id: 'notify', plugin_id: 'mail:group_notify', name: '钉钉群通知', parameters: { provider: 'dingtalk' } }
      ]
    })
    const graph = graphOf(generated)
    graph.execution = 'graph'
    graph.edges = [
      { id: 'start-condition', source: 'start', target: 'step:condition', branch: 'always' },
      { id: 'condition-notify', source: 'step:condition', target: 'step:notify', branch: 'true' },
      { id: 'condition-end', source: 'step:condition', target: 'end', branch: 'false' },
      { id: 'notify-end', source: 'step:notify', target: 'end', branch: 'always' }
    ]
    await wrapper.setProps({ draft: generated })
    await flushPromises()

    const flow = wrapper.getComponent(VueFlow)
    const store = useVueFlow(flow.props('id'))
    expect(store.getNodes.value.map(node => node.id)).toEqual(['start', 'step:condition', 'step:notify', 'end'])
    expect(store.getEdges.value.map(edge => [edge.id, edge.sourceHandle, edge.targetHandle])).toEqual([
      ['start-condition', 'always', 'input'],
      ['condition-notify', 'true', 'input'],
      ['condition-end', 'false', 'input'],
      ['notify-end', 'always', 'input']
    ])
    expect(wrapper.findAll('.vue-flow__edge-path')).toHaveLength(4)
    expect(wrapper.find('.workflow-icon [data-notification="dingtalk"]').exists()).toBe(true)
    flow.vm.$emit('connect', { source: 'start', target: 'step:notify', sourceHandle: 'always' })
    expect(wrapper.emitted('connect')).toBeUndefined()
    await wrapper.setProps({ disabled: false, now: 3000, results: {
      'step:condition': { status: 'success', duration_ms: 0 },
      'step:notify': { status: 'running', started_at: 1000 }
    } })
    expect(wrapper.get('[data-node-duration="step:condition"]').text()).toBe('0 ms')
    expect(wrapper.get('[data-run-status="success"]').classes()).toContain('run-success')
    expect(wrapper.get('[data-node-duration="step:notify"]').text()).toBe('2.00 s')
    expect(wrapper.get('[data-run-status="running"]').classes()).toContain('run-running')
    await wrapper.setProps({ now: 5000, results: { 'step:notify': { status: 'success', duration_ms: 2500 } } })
    expect(wrapper.get('[data-node-duration="step:notify"]').text()).toBe('2.50 s')
    await wrapper.setProps({ now: 9000, results: {
      'step:notify': { status: 'failed', duration_ms: 2500, error: '通知失败' },
      'step:condition': { status: 'skipped' }
    } })
    expect(wrapper.get('[data-node-duration="step:notify"]').text()).toBe('2.50 s')
    expect(wrapper.find('[data-node-duration="step:condition"]').exists()).toBe(false)
    const failed = wrapper.get('[data-run-status="failed"]')
    expect(failed.classes()).toContain('run-failed')
    expect(failed.text()).toContain('通知失败')
    await failed.get('button').trigger('click')
    expect(wrapper.emitted('logs')?.slice(-1)[0]).toEqual(['step:notify'])
    expect(wrapper.get('[data-run-status="skipped"]').classes()).toContain('run-inactive')
    expect(store.getEdges.value).toHaveLength(4)
    expect(wrapper.findAll('.vue-flow__edge-path')).toHaveLength(4)
    expect(warn.mock.calls.flat().join(' ')).not.toContain('An edge needs a source and a target')
    wrapper.unmount()
    warn.mockRestore()
  })
})
