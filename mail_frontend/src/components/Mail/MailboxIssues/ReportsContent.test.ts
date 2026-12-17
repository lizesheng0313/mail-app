import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), image: vi.fn(), update: vi.fn() }))
vi.mock('@/api/mailboxIssues', () => ({ mailboxIssues: mocks }))
import ReportsContent from './ReportsContent.vue'

describe('diagnostic visibility', () => {
  it.each([false, true])('renders logs only for an admin (%s)', async admin => {
    mocks.list.mockResolvedValue({ code: 0, data: { items: [{ id: 1 }], total: 1, total_pages: 1 } })
    mocks.detail.mockResolvedValue({ code: 0, data: { id: 1, status: 'pending', events: [], images: [], diagnostic: { source: 'server', request_id: 'private-request', logs: [{ time_ms: 1, level: 'ERROR', message: 'real-server-error' }] } } })
    const wrapper = mount(ReportsContent, { props: { admin }, global: { stubs: { CustomSelect: true, Pagination: true } } })
    try {
      await flushPromises()
      expect(wrapper.text().includes('real-server-error')).toBe(admin)
      expect(wrapper.text().includes('private-request')).toBe(admin)
      expect(wrapper.text().includes('后台诊断日志')).toBe(admin)
    } finally { wrapper.unmount() }
  })
})
