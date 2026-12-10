import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))
import AppUsageMonitor from './AppUsageMonitor.vue'

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockResolvedValue({ code: 0, data: { totals: {
    total_users: 18, today_new_users: 2, today_active_users: 7,
    online_users: 3, bound_installations: 4, bound_accounts: 2,
  }, daily: [{ date: '2026-12-09', active_users: 7 }] } })
})
describe('App usage monitoring', () => {
  it('keeps installation counts without repeating activity already shown in client usage', async () => {
    const wrapper = mount(AppUsageMonitor, { global: { stubs: { DailyTrendChart: true } } })
    try {
      await flushPromises()
      expect(wrapper.text()).toContain('累计使用人数')
      expect(wrapper.text()).toContain('18')
      expect(wrapper.text()).toContain('已绑定人数')
      expect(wrapper.text()).toContain('绑定账号数')
      expect(wrapper.text()).not.toContain('今日活跃人数')
      expect(wrapper.find('select').exists()).toBe(false)
      expect(wrapper.find('daily-trend-chart-stub').exists()).toBe(false)
      expect(api.get).toHaveBeenLastCalledWith('/monitoring/app-usage', expect.objectContaining({
        params: { days: 7 },
      }))
    } finally { wrapper.unmount() }
  })
  it('shows an API failure rather than a false zero count', async () => {
    api.get.mockRejectedValue(new Error('统计加载失败'))
    const wrapper = mount(AppUsageMonitor, { global: { stubs: { DailyTrendChart: true } } })
    try {
      await flushPromises()
      expect(wrapper.find('[role=alert]').text()).toBe('统计加载失败')
      expect(wrapper.find('.monitoring-metrics').exists()).toBe(false)
    } finally { wrapper.unmount() }
  })
})
