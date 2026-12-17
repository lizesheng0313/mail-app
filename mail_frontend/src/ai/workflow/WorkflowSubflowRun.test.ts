import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import View from './WorkflowSubflowRun.vue'
import Graph from './WorkflowGraph.vue'
import Panel from './WorkflowRunLogPanel.vue'
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
it('shows actual child nodes and isolates logs and status by loop iteration', async () => {
  const workflow = { name: '真实绑定', steps: [{ step_id: 'open', name: '打开网页', plugin_id: 'local_browser', action: 'open_browser', parameters: {} }] }
  const wrapper = mount(View, { props: { workflow, parentId: 'step:batch', tools: [], now: 100, status: 'running',
    bindings: [0, 1].map(i => ({ scope: 'root/batch/' + i, primary_address: 'owner' + i + '@example.test', auxiliary_address: 'aux' + i + '@example.test', bound_at: 100 })),
    nodes: { 'root/batch/0::step:open': { status: 'success' }, 'root/batch/1::step:open': { status: 'running' } },
    logs: [{ id: 1, node_id: 'step:batch', scope: 'root/batch/0', child_node_id: 'step:open', level: 'INFO', message: '第一项' },
      { id: 2, node_id: 'step:batch', scope: 'root/batch/1', child_node_id: 'step:open', level: 'INFO', message: '第二项' }] },
    global: { stubs: { WorkflowGraph: true, WorkflowRunLogPanel: true, CustomSelect: true } } })
  await flushPromises()
  expect(wrapper.getComponent(Graph).props('disabled')).toBe(true)
  expect(wrapper.getComponent(Graph).props('results')?.['step:open']).toMatchObject({ status: 'running' })
  expect(wrapper.getComponent(Panel).props('logs')).toEqual([expect.objectContaining({ id: 2, node_id: 'step:open' })])
  expect(wrapper.getComponent(Panel).props('bindings')).toEqual([expect.objectContaining({ primary_address: 'owner1@example.test' })])
  wrapper.getComponent(Graph).vm.$emit('select', 'node', 'step:open'); await flushPromises()
  expect(wrapper.getComponent(Panel).props('nodeId')).toBe('step:open')
  expect(wrapper.find('input').exists()).toBe(false)
  wrapper.unmount()
})
