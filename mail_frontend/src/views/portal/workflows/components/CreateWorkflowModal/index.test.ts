import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CreateWorkflowModal from './index.vue'
import PluginConfigCard from '../PluginConfigCard/index.vue'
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
  it.each([false, true])('shows the capabilities returned for the current customer, browser=%s', async browser => {
    mocks.getBuiltinActions.mockResolvedValue(catalog(browser))
    const wrapper = shallowMount(CreateWorkflowModal, { props: { workflow } })
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text() === 'workflowEditor.addPlugin')!.trigger('click')
    const card = wrapper.getComponent(PluginConfigCard)
    expect(card.props('pluginOptions').map((option: { value: string }) => option.value)).toEqual([
      'builtin', 'email_content_extractor', ...(browser ? ['web_crawler'] : [])
    ])
    expect(mocks.getBuiltinActions).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('uses email extraction immediately and keeps the existing step identifier', async () => {
    const wrapper = shallowMount(CreateWorkflowModal, { props: { workflow } })
    await flushPromises()
    await wrapper.findAll('button').find(button => button.text() === 'workflowEditor.addPlugin')!.trigger('click')
    const card = wrapper.getComponent(PluginConfigCard)
    const group = card.props('group')
    group.plugin_id = 'email_content_extractor'
    group.steps[0].action_key = 'extract_urls_from_email'
    group.steps[0].parameters = { source: 'subject' }
    expect(card.props('getPluginActionOptions')(group.plugin_id)).toEqual([
      { value: 'extract_urls_from_email', label: '从邮件提取URL' }
    ])
    expect(card.props('getSelectedActionSchema')(group, group.steps[0])).toEqual(emailCapability.actions[0].parameters_schema)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.updateWorkflow).toHaveBeenCalledWith('existing', expect.objectContaining({
      steps: [expect.objectContaining({
        plugin_id: 'email_content_extractor', action: 'extract_urls_from_email', parameters: { source: 'subject' }
      })]
    }))
    wrapper.unmount()
  })

  it('preserves legacy step order, aliases, configuration, dependencies and zero-valued parameters', async () => {
    mocks.getBuiltinActions.mockResolvedValue(catalog(true))
    const steps = [
      { step_id: 'email-1', plugin_id: 'email_content_extractor', action: 'extract_urls_from_email',
        parameters: { source: 'subject' }, config: { old: true }, timeout: 19, depends_on: [], retry_count: 2 },
      { step_id: 'browser', plugin_id: 'web_crawler_plugin', action: 'navigate_to_url',
        parameters: { url: 'https://example.invalid' }, config: { headless: false }, timeout: 33, depends_on: ['email-1'] },
      { step_id: 'email-2', plugin_id: 'email_content_extractor', action: 'extract_urls_from_email',
        parameters: { source: 'body' }, config: { old: false }, depends_on: ['browser'] },
      { step_id: 'delay', plugin_id: 'builtin:delay', action: 'delay', parameters: { seconds: 0 }, config: {} }
    ]
    const variables = { target: 'saved-value' }
    const wrapper = shallowMount(CreateWorkflowModal, { props: { workflow: { ...workflow, steps, variables } } })
    await flushPromises()
    const cards = wrapper.findAllComponents(PluginConfigCard)
    expect(cards).toHaveLength(4)
    expect(cards[1].props('pluginOptions')).toContainEqual({ label: '网页助手', value: 'web_crawler_plugin' })
    expect(cards[1].props('getPluginActionOptions')('web_crawler_plugin')[0].value).toBe('navigate_to_url')
    expect(cards[3].props('getSelectedActionSchema')(cards[3].props('group'), cards[3].props('group').steps[0]))
      .toHaveProperty('seconds.type', 'number')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    const saved = mocks.updateWorkflow.mock.calls[0][1]
    expect(saved.variables).toEqual(variables)
    expect(saved.steps.map((step: { step_id: string }) => step.step_id)).toEqual(steps.map(step => step.step_id))
    steps.forEach((step, index) => expect(saved.steps[index]).toMatchObject(step))
    expect(saved.steps[0]).not.toHaveProperty('action_key')
    wrapper.unmount()
  })

  it('reports catalog failures through the existing error feedback', async () => {
    mocks.getBuiltinActions.mockResolvedValue({ code: 1, message: 'failed' })
    const wrapper = shallowMount(CreateWorkflowModal)
    await flushPromises()
    expect(mocks.message).toHaveBeenCalledWith('workflowEditor.fetchPluginsFailed', 'error')
    wrapper.unmount()
  })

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
