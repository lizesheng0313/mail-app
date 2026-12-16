import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, expect, it, vi } from 'vitest'
import Page from './index.vue'
import HistoryModal from '../components/ExecutionHistoryModal/index.vue'
import zhCN from '@/i18n/messages/zh-CN'

const record = { id: 20, workflow_id: 'wf-own', execution_id: 'exec-own', status: 'completed', duration: 500 }
const mocks = vi.hoisted(() => ({ history: vi.fn(), workflows: vi.fn() }))
vi.mock('@/api/workflow', () => ({ workflowApi: { getExecutionHistory: mocks.history, getWorkflows: mocks.workflows } }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
const wrappers: ReturnType<typeof mount>[] = []
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

it.each([false, true])('opens the same read-only execution viewer from history entry (modal=%s)', async modal => {
  mocks.workflows.mockResolvedValue({ code: 0, data: { workflows: [{ workflow_id: 'wf-own', name: '任务', is_owner: true, id: 3 }] } })
  mocks.history.mockResolvedValue({ code: 0, data: { executions: [record], total: 1 } })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/user/automation/execution-history', component: Page }] })
  await router.push('/user/automation/execution-history?workflow_id=wf-own')
  const wrapper = mount(modal ? HistoryModal : Page, { props: modal ? { workflowId: 'wf-own' } : {}, global: {
    plugins: [router, createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': zhCN } })],
    stubs: {
      WorkflowExecutionViewer: { props: ['execution'], template: '<section data-testid="readonly-viewer">{{ execution.id }}<button @click="$emit(\'close\')">close</button></section>' },
      AdminDataTable: { template: '<table><thead><slot name="thead" /></thead><tbody><slot name="tbody" /></tbody></table>' },
      ActionButton: { props: ['icon'], template: '<button :data-icon="icon" @click="$emit(\'click\')" />' },
      PageHeader: true, ExecutionResultModal: true
    }
  } })
  wrappers.push(wrapper); await flushPromises()
  await wrapper.get('[data-icon=view]').trigger('click'); await flushPromises()
  expect(wrapper.get('[data-testid=readonly-viewer]').text()).toContain('20')
  await wrapper.get('[data-testid=readonly-viewer] button').trigger('click')
  expect(wrapper.find('[data-testid=readonly-viewer]').exists()).toBe(false)
})
