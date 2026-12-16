import { shallowMount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Graph from './WorkflowGraph.vue'
import { normalizeDraft } from './model'
const mocks = vi.hoisted(() => ({ setViewport: vi.fn(), setCenter: vi.fn(), zoomTo: vi.fn(), fitView: vi.fn(), getViewport: vi.fn(), setNodes: vi.fn(), setEdges: vi.fn() }))
vi.mock('@vue-flow/core', () => ({
  VueFlow: { name: 'VueFlow', template: '<div><slot /></div>', props: ['minZoom', 'maxZoom', 'defaultViewport', 'fitViewOnInit'] },
  Handle: { template: '<span />' }, Position: { Left: 'left', Right: 'right' }, MarkerType: { ArrowClosed: 'closed' },
  useVueFlow: () => ({ ...mocks, dimensions: ref({ width: 1200, height: 800 }), screenToFlowCoordinate: vi.fn() })
}))
vi.mock('@vue-flow/background', () => ({ Background: { template: '<span />' } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
beforeEach(() => { vi.clearAllMocks(); mocks.getViewport.mockReturnValue({ x: 0, y: 0, zoom: 1.25 }) })
describe('readable canvas viewport', () => {
  it('opens execution viewers with the entire frozen graph in view', async () => {
    const wrapper = shallowMount(Graph, { props: { draft: normalizeDraft({ steps: [{ step_id: 'one' }] }), disabled: true, initialOverview: true } })
    wrapper.getComponent({ name: 'VueFlow' }).vm.$emit('nodes-initialized')
    await flushPromises()
    expect(mocks.fitView).toHaveBeenCalledWith(expect.objectContaining({ duration: 0, minZoom: 0.1 }))
    expect(mocks.setViewport).not.toHaveBeenCalled()
    wrapper.unmount()
  })
  it('reserves space for expanded node logs without changing saved positions or drag coordinates', async () => {
    const draft = normalizeDraft({ steps: [{ step_id: 'one' }, { step_id: 'two' }] })
    const original = JSON.stringify(draft.settings.workflow_canvas.nodes)
    const wrapper = shallowMount(Graph, { props: { draft } })
    const originalNodes = mocks.setNodes.mock.lastCall![0]
    await wrapper.setProps({ expandedLogId: 'step:one' }); await flushPromises()
    const rendered = mocks.setNodes.mock.lastCall![0]
    const two = rendered.find((node: any) => node.id === 'step:two')
    const before = originalNodes.find((node: any) => node.id === 'step:two')
    const shift = before.position.y > originalNodes.find((node: any) => node.id === 'step:one').position.y ? 240 : 0
    expect(two.position.y).toBe(before.position.y + shift)
    expect(JSON.stringify(draft.settings.workflow_canvas.nodes)).toBe(original)
    wrapper.getComponent({ name: 'VueFlow' }).vm.$emit('node-drag-stop', { node: { id: two.id, position: { x: two.position.x + 10, y: two.position.y + 20 } } })
    expect(wrapper.emitted('move')?.slice(-1)[0]).toEqual([two.id, { x: before.position.x + 10, y: before.position.y + 20 }])
    wrapper.unmount()
  })
  it('shows configured switch cases and an optional failure port', async () => {
    const draft = normalizeDraft({ steps: [{ step_id: 'switch', plugin_id: 'builtin:switch', parameters: { cases: ['paid', 'pending'] } }] })
    draft.settings.workflow_canvas.nodes.find((node: any) => node.step_id === 'switch').failure_output = true
    const wrapper = shallowMount(Graph, { props: { draft } })
    await flushPromises()
    const calls = mocks.setNodes.mock.calls
    const rendered = calls[calls.length - 1]?.[0].find((node: any) => node.id === 'step:switch')
    expect(rendered.data.outputs).toEqual(['always', 'case:paid', 'case:pending', 'failure'])
    wrapper.unmount()
  })
  it('opens long workflows at 125% and preserves the viewport on edits, insertion and resize', async () => {
    const draft = normalizeDraft({ steps: Array.from({ length: 20 }, (_, i) => ({ step_id: String(i), name: `节点 ${i}` })) })
    const wrapper = shallowMount(Graph, { props: { draft } })
    const flow = wrapper.getComponent({ name: 'VueFlow' })
    flow.vm.$emit('nodes-initialized')
    await flushPromises()
    expect(flow.props('fitViewOnInit')).toBeUndefined()
    expect(flow.props('defaultViewport')).toEqual({ zoom: 1.25 })
    expect(mocks.setViewport).toHaveBeenCalledWith({ x: -61, y: 56, zoom: 1.25 }, { duration: 0 })
    expect(mocks.fitView).not.toHaveBeenCalled()
    draft.steps[0].parameters = { url: 'https://example.invalid' }
    await wrapper.setProps({ draft: normalizeDraft(draft) })
    flow.vm.$emit('nodes-initialized')
    window.dispatchEvent(new Event('resize'))
    await flushPromises()
    expect(mocks.setViewport).toHaveBeenCalledTimes(1)
    expect(mocks.fitView).not.toHaveBeenCalled()
    wrapper.unmount()
  })
  it('uses 25 percentage point steps and offers both overview and readable focus', async () => {
    const wrapper = shallowMount(Graph, { props: { draft: normalizeDraft({ steps: [{ step_id: 'one' }] }), selectedId: 'step:one' } })
    wrapper.vm.zoomIn()
    expect(mocks.zoomTo).toHaveBeenLastCalledWith(1.5, { duration: 180 })
    wrapper.vm.zoomOut()
    expect(mocks.zoomTo).toHaveBeenLastCalledWith(1, { duration: 180 })
    mocks.getViewport.mockReturnValue({ zoom: 2.5 })
    wrapper.vm.zoomIn()
    expect(mocks.zoomTo).toHaveBeenLastCalledWith(2.5, { duration: 180 })
    mocks.getViewport.mockReturnValue({ zoom: .1 })
    wrapper.vm.zoomOut()
    expect(mocks.zoomTo).toHaveBeenLastCalledWith(.1, { duration: 180 })
    wrapper.vm.readable()
    expect(mocks.setCenter).toHaveBeenCalledWith(522, 202, { zoom: 1.25, duration: 180 })
    wrapper.vm.fit()
    expect(mocks.fitView).toHaveBeenCalledWith(expect.objectContaining({ minZoom: .1, maxZoom: 1.25 }))
    wrapper.unmount()
  })
})
