import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import WorkflowTest from './WorkflowTest.vue'
import { normalizeDraft } from './model'

const mocks = vi.hoisted(() => ({ getUserEmails: vi.fn(), getSpam: vi.fn(), getEmail: vi.fn(), sampleEmail: vi.fn(), preview: vi.fn() }))
vi.mock('@/api/email', () => ({ emailAPI: mocks }))
vi.mock('./api', () => ({ authoringApi: mocks }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, te: () => true, locale: { value: 'zh-CN' } }) }))
const draft = () => normalizeDraft({ name: '当前草稿', steps: [{ step_id: 'read', name: '处理正文', plugin_id: 'builtin:text_process', action: 'text_process', parameters: { input: '${email.body}', operation: 'upper' } }] })
const button = (w: any, key: string) => w.findAll('button').find((b: any) => b.text() === key)!
beforeEach(() => {
  vi.resetAllMocks()
  mocks.getUserEmails.mockResolvedValue({ code: 0, data: { emails: [{ id: 17, mailbox_id: 7, subject: '已有邮件' }], pagination: { total_pages: 2 } } })
  mocks.getSpam.mockResolvedValue({ code: 0, data: { emails: [], pagination: { total_pages: 1 } } })
  mocks.getEmail.mockResolvedValue({ code: 0, data: { id: 17, mailbox_id: 7, subject: '已有邮件', content: '原正文', attachments: [{ id: 9, filename: 'invoice.pdf', download_url: 'private' }] } })
  mocks.sampleEmail.mockResolvedValue({ code: 0, data: { subject: 'AI 样例', content_text: '合成内容', attachments: [] } })
  mocks.preview.mockResolvedValue({ code: 0, data: { status: 'not_triggered', trigger: { mode: 'email', matched: false, items: [] }, nodes: [], traversed_edges: [] } })
})
describe('workflow mail testing', () => {
  it('chooses and edits a copied mail before explicitly testing the current draft', async () => {
    const current = draft(), wrapper = mount(WorkflowTest, { props: { draft: current } })
    expect(mocks.getUserEmails).not.toHaveBeenCalled()
    await button(wrapper, 'workflowTest.existing').trigger('click'); await flushPromises()
    await button(wrapper, '已有邮件 →').trigger('click'); await flushPromises()
    expect(mocks.preview).not.toHaveBeenCalled()
    expect(mocks.getEmail).toHaveBeenCalledWith(17, 'system')
    await wrapper.get('[data-testid="test-subject"]').setValue('编辑后的标题')
    await wrapper.get('[data-testid="test-body"]').setValue('编辑后的正文')
    await wrapper.get('form').trigger('submit'); await flushPromises()
    expect(mocks.preview).toHaveBeenCalledWith(current, expect.objectContaining({ subject: '编辑后的标题', content_text: '编辑后的正文', mailbox_id: 7, attachments: [{ filename: 'invoice.pdf', content_type: 'text/plain', content_text: '' }] }), true)
    expect(mocks.preview.mock.calls[0][1]).not.toHaveProperty('id')
    expect(mocks.getEmail.mock.results[0].value).resolves.toMatchObject({ data: { subject: '已有邮件', content: '原正文' } })
    expect(wrapper.emitted('result')?.[0][0]).toMatchObject({ status: 'not_triggered' })
    wrapper.unmount()
  })
  it('generates, regenerates the requested scenario and does not auto-run', async () => {
    const wrapper = mount(WorkflowTest, { props: { draft: draft() } })
    await button(wrapper, 'workflowTest.generate').trigger('click'); await flushPromises()
    expect(mocks.sampleEmail).toHaveBeenCalledWith(draft(), 'match', 'zh-CN')
    await wrapper.get('select[aria-label="workflowTest.scenario"]').setValue('miss')
    await button(wrapper, 'workflowTest.regenerate').trigger('click'); await flushPromises()
    expect(mocks.sampleEmail).toHaveBeenLastCalledWith(draft(), 'miss', 'zh-CN')
    expect(wrapper.get('[data-testid="test-subject"]').element).toHaveProperty('value', 'AI 样例')
    expect(mocks.preview).not.toHaveBeenCalled()
    wrapper.unmount()
  })
  it('can select spam and ignores a late AI response after changing source', async () => {
    let finish!: (value: any) => void
    mocks.sampleEmail.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const wrapper = mount(WorkflowTest, { props: { draft: draft() } })
    await button(wrapper, 'workflowTest.generate').trigger('click')
    await button(wrapper, 'workflowTest.existing').trigger('click'); await flushPromises()
    finish({ code: 0, data: { subject: '过期样例' } }); await flushPromises()
    expect(wrapper.find('form').exists()).toBe(false)
    await wrapper.get('select[aria-label="workflowTest.folder"]').setValue('spam'); await flushPromises()
    expect(mocks.getSpam).toHaveBeenCalledWith(expect.objectContaining({ type: 'system', page: 1 }))
    wrapper.unmount()
  })
})
