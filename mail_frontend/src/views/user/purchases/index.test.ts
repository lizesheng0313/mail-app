import { flushPromises, shallowMount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get } }))
vi.mock('@/i18n', () => ({ getCurrentLocale: () => 'zh-CN' }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
import Purchases from './index.vue'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.get.mockResolvedValue({ code: 0, data: { items: [], total: 0 } })
})

describe('mail service credit history', () => {
  it('loads credit history with recharge and consumption filters', async () => {
    const wrapper = shallowMount(Purchases)
    await flushPromises()
    expect(mocks.get).toHaveBeenCalledWith('/milk-coins/transactions', expect.any(Object))
    expect(wrapper.text()).toContain('purchasesPage.rechargeRecords')
    expect(wrapper.text()).toContain('purchasesPage.expenseRecords')
    expect(wrapper.text()).not.toContain('退款申请')
    expect(wrapper.text()).not.toContain('purchasesPage.incomeRecords')
    wrapper.unmount()
  })

  it('filters consumption without requesting marketplace records', async () => {
    const wrapper = shallowMount(Purchases)
    await flushPromises()
    await wrapper.findAll('button')[2].trigger('click')
    await flushPromises()
    expect(mocks.get).toHaveBeenLastCalledWith('/milk-coins/transactions', {
      params: { page: 1, page_size: 20, transaction_type: 'consume' }
    })
    wrapper.unmount()
  })
})
