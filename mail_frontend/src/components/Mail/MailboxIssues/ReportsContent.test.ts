import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), image: vi.fn() }))
vi.mock('@/api/mailboxIssues', () => ({ mailboxIssues: mocks }))
import ReportsContent from './ReportsContent.vue'

const report = {
  id: 1, report_no: 'RPT-00000001', email: 'inbox@example.test', summary: '收信失败',
  description: '收不到验证码', created_at_ms: 1, occurrence_count: 2,
  // A server running the previous version may still include the retired fields.
  status: 'pending', assignee: 12, events: [{ id: 1, content: '历史操作' }],
  images: [], diagnostic: { source: 'server', request_id: 'private-request',
    logs: [{ time_ms: 1, level: 'ERROR', message: 'real-server-error' }] }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.list.mockResolvedValue({ code: 0, data: { items: [report], total: 1, total_pages: 1 } })
  mocks.detail.mockResolvedValue({ code: 0, data: report })
})

describe('read-only reports', () => {
  it.each([false, true])('shows only submitted content, with logs restricted to admins (admin=%s)', async admin => {
    const wrapper = mount(ReportsContent, { props: { admin } })
    try {
      await flushPromises()
      expect(mocks.list).toHaveBeenCalledExactlyOnceWith(admin, 1)
      expect(wrapper.text()).toContain(report.description)
      expect(wrapper.text()).toContain(report.summary)
      expect(wrapper.text()).toContain(report.email)
      expect(wrapper.text().includes('上报 2 次')).toBe(admin)
      for (const label of ['real-server-error', 'private-request', '后台诊断日志']) {
        expect(wrapper.text().includes(label)).toBe(admin)
      }
      expect(wrapper.find('textarea, input, [role="combobox"], section button').exists()).toBe(false)
      expect(wrapper.text()).not.toMatch(/处理记录|历史操作|认领|待处理|回复|内部备注|补充|解决|关闭问题/)
      await wrapper.get('button').trigger('click')
      await flushPromises()
      expect(mocks.list).toHaveBeenCalledTimes(2)
    } finally { wrapper.unmount() }
  })

  it('selects a report on the new page instead of retaining another page’s detail', async () => {
    mocks.list.mockResolvedValueOnce({ code: 0, data: { items: [report], total: 21, total_pages: 2 } })
      .mockResolvedValueOnce({ code: 0, data: { items: [{ ...report, id: 2 }], total: 21, total_pages: 2 } })
    const wrapper = mount(ReportsContent, { props: { admin: true }, global: { stubs: {
      Pagination: { template: '<button data-next @click="$emit(\'page-change\', 2)">下一页</button>' }
    } } })
    try {
      await flushPromises()
      await wrapper.get('[data-next]').trigger('click')
      await flushPromises()
      expect(mocks.list).toHaveBeenLastCalledWith(true, 2)
      expect(mocks.detail).toHaveBeenLastCalledWith(2, true)
    } finally { wrapper.unmount() }
  })
})
