import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import WorkflowDetailModal from '../WorkflowDetailModal/index.vue'
import StepConfigCard from '../StepConfigCard/index.vue'

const mocks = vi.hoisted(() => ({
  getBuiltinActions: vi.fn(),
  createWorkflow: vi.fn(),
  updateWorkflow: vi.fn(),
  message: vi.fn()
}))
vi.mock('@/api/workflow', () => ({ workflowApi: mocks }))
vi.mock('@/utils/message', () => ({ showMessage: mocks.message }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key })
}))

const emailCapability = {
  plugin_id: 'email_content_extractor',
  name: '邮件内容提取',
  actions: [{
    key: 'extract_urls_from_email', name: '从邮件提取URL',
    parameters_schema: { source: { type: 'string', default: 'html_body' } }
  }]
}
const browserCapability = {
  plugin_id: 'web_crawler', name: '网页助手',
  actions: [{ key: 'navigate_to_url', name: '打开网页', parameters_schema: { url: { type: 'string' } } }]
}
const coreActions = [{
  id: 'delay', name: '延时等待', params: { seconds: { type: 'number', required: true, default: 1 } }
}]
const catalog = (browser = false) => ({
  code: 0, data: {
    actions: coreActions,
    capabilities: [emailCapability, ...(browser ? [browserCapability] : [])]
  }
})
const workflow = {
  workflow_id: 'existing', name: '邮件处理', description: '', variables: {}, steps: [], settings: {}
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getBuiltinActions.mockResolvedValue(catalog())
  mocks.createWorkflow.mockResolvedValue({ code: 0 })
  mocks.updateWorkflow.mockResolvedValue({ code: 0 })
})

describe('built-in workflow capabilities', () => {
  it('edits JSON action parameters and rejects malformed JSON', async () => {
    const step = { action_key: 'http_request', parameters: { body: { saved: true } } }
    const wrapper = mount(StepConfigCard, { props: {
      step, group: { plugin_id: 'builtin', steps: [step] }, stepIndex: 0, totalSteps: 1,
      getPluginActionOptions: () => [{ value: 'http_request', label: 'HTTP请求' }],
      getSelectedActionSchema: () => ({ body: { type: 'json', description: '请求体' } })
    } })
    const input = wrapper.get('textarea')
    expect(JSON.parse((input.element as HTMLTextAreaElement).value)).toEqual({ saved: true })
    await input.setValue('{"enabled": false, "count": 0}')
    await input.trigger('change')
    expect(step.parameters.body).toEqual({ enabled: false, count: 0 })
    await input.setValue('{')
    await input.trigger('change')
    expect((input.element as HTMLTextAreaElement).validationMessage).toBe('workflowEditor.invalidJson')
    expect(step.parameters.body).toEqual({ enabled: false, count: 0 })
    await input.setValue('[]')
    await input.trigger('change')
    expect(step.parameters.body).toEqual([])
    expect((input.element as HTMLTextAreaElement).validationMessage).toBe('')
    wrapper.unmount()
  })

  it('shows built-in capability names in existing workflow details', async () => {
    mocks.getBuiltinActions.mockResolvedValue(catalog(true))
    const wrapper = shallowMount(WorkflowDetailModal, { props: {
      workflow: { ...workflow, steps: [
        { step_id: 'email', plugin_id: 'email_content_extractor' },
        { step_id: 'browser', plugin_id: 'web_crawler_plugin' },
        { step_id: 'delay', plugin_id: 'builtin:delay' }
      ] }
    } })
    await flushPromises()
    expect(wrapper.text()).toContain('邮件内容提取')
    expect(wrapper.text()).toContain('网页助手')
    expect(wrapper.text()).toContain('延时等待')
    wrapper.unmount()
  })
})
