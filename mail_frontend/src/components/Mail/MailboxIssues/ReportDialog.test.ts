import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
const mocks = vi.hoisted(() => ({ create: vi.fn(), evidence: vi.fn() }))
vi.mock('@/api/mailboxIssues', () => ({ mailboxIssues: { create: mocks.create } }))
vi.mock('@/services/mailboxIssueEvidence', () => ({ mailboxEvidence: mocks.evidence }))
import ReportDialog from './ReportDialog.vue'

const open = () => mount(ReportDialog, { props: { account: { id: 7, email: 'own@example.com', error_message: 'failure' } }, global: { stubs: {
  BaseModal: { props: ['modelValue', 'title', 'confirmLoading'], emits: ['confirm', 'update:modelValue'], setup(props: any, { slots, emit }: any) { return () => h('div', [h('h2', props.title), slots.default?.(), h('button', { disabled: props.confirmLoading, onClick: () => emit('confirm') }, '提交上报')]) } },
} } })

describe('report submission', () => {
  it('shows only description, screenshots and submission; evidence stays in the request', async () => {
    mocks.evidence.mockReturnValue({ operation: 'receive', diagnostic_id: 'd'.repeat(32) })
    mocks.create.mockResolvedValue({ code: 0, data: { id: 8 } })
    const wrapper = open()
    try {
      expect(wrapper.text()).not.toMatch(/诊断|日志|请求标识|错误码|own@example.com/)
      expect(mocks.create).not.toHaveBeenCalled()
      await wrapper.get('textarea').setValue('收取邮件失败')
      await wrapper.get('button').trigger('click') // Add-image button does not submit.
      expect(mocks.create).not.toHaveBeenCalled()
      await wrapper.findAll('button').find(item => item.text() === '提交上报')!.trigger('click')
      await flushPromises()
      expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ mailbox_id: 7, diagnostic_id: 'd'.repeat(32), description: '收取邮件失败' }), [])
      expect(wrapper.emitted('submitted')?.[0]).toEqual([{ id: 8 }])
    } finally { wrapper.unmount(); mocks.create.mockReset() }
  })
  it('keeps the form and idempotency key after a failed submission', async () => {
    mocks.evidence.mockReturnValue(null)
    mocks.create.mockRejectedValue(new Error('网络异常'))
    const wrapper = open()
    try {
      await wrapper.get('textarea').setValue('一直无法收信')
      const submit = wrapper.findAll('button').find(item => item.text() === '提交上报')!
      await submit.trigger('click'); await flushPromises()
      expect(wrapper.get('textarea').element.value).toBe('一直无法收信')
      expect(wrapper.emitted('submitted')).toBeUndefined()
      const first = mocks.create.mock.calls[0][0].request_id
      await submit.trigger('click'); await flushPromises()
      expect(mocks.create.mock.calls[1][0].request_id).toBe(first)
      await wrapper.get('textarea').setValue('补充修改后的问题')
      await submit.trigger('click'); await flushPromises()
      expect(mocks.create.mock.calls[2][0].request_id).not.toBe(first)
    } finally { wrapper.unmount(); mocks.create.mockReset() }
  })
})
