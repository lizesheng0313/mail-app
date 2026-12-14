import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import { chooseOption } from '@/components/CustomSelect/testUtils'
import RechargeMonitor from './RechargeMonitor.vue'

const load = vi.hoisted(() => vi.fn())
vi.mock('@/api/monitoring', () => ({ monitoringAPI: { getRechargeStats: load } }))

const week = { start_date: '2026-12-14', end_date: '2026-12-16', orders: 2, milk_coins: '0.30' }
const month = { start_date: '2026-12-01', end_date: '2026-12-16', orders: 5, milk_coins: '15.05' }
const year = { start_date: '2026-01-01', end_date: '2026-12-16', orders: 11, milk_coins: '298.00' }

beforeEach(() => {
  load.mockReset().mockResolvedValue({ code: 0, data: {
    summary: { week, month, year, total: { orders: 1234, milk_coins: '1234567.80' } },
    history: {
      week: Array.from({ length: 11 }, (_, i) => ({
        ...week, start_date: new Date(Date.UTC(2026, 11, 14 - 7 * i)).toISOString().slice(0, 10)
      })),
      month: [month], year: [year]
    }
  } })
})

it('renders paid orders and precise credits, switches history units and resets pagination locally', async () => {
  const wrapper = mount(RechargeMonitor)
  await flushPromises()
  expect(wrapper.findAll('.monitoring-metrics > div').map(item => item.text())).toEqual([
    '本周（奶片）0.30成功 2 笔', '本月（奶片）15.05成功 5 笔',
    '本年（奶片）298.00成功 11 笔', '累计（奶片）1,234,567.80成功 1,234 笔'
  ])
  expect(wrapper.find('table').exists()).toBe(false)
  await wrapper.get('button[aria-expanded]').trigger('click')
  expect(wrapper.findAll('tbody tr')).toHaveLength(10)
  expect(wrapper.get('tbody tr').text()).toContain('2026-12-14至 2026-12-16')
  await wrapper.findAll('button').find(item => item.text() === '下一页')!.trigger('click')
  expect(wrapper.findAll('tbody tr')).toHaveLength(1)
  expect(wrapper.get('tbody tr').text()).toContain('2026-10-05')
  const control = wrapper.get('[aria-label="充值统计周期"]')
  await chooseOption(control, '按月')
  expect(wrapper.findAll('tbody td').map(cell => cell.text())).toEqual(['2026-12', '5', '15.05'])
  await chooseOption(control, '按年')
  expect(wrapper.findAll('tbody td').map(cell => cell.text())).toEqual(['2026', '11', '298.00'])
  expect(load).toHaveBeenCalledTimes(1)
  wrapper.unmount()
})

it('shows a report failure without inventing a zero balance and retries independently', async () => {
  load.mockRejectedValueOnce(new Error('offline'))
  const wrapper = mount(RechargeMonitor)
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('加载失败')
  expect(wrapper.find('.monitoring-metric').exists()).toBe(false)
  await wrapper.get('[aria-label="刷新奶片充值统计"]').trigger('click')
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  expect(wrapper.text()).toContain('1,234,567.80')
  wrapper.unmount()
})
