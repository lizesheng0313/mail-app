import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getInventoryList: vi.fn(),
  refreshOutlookInventoryAccountLines: vi.fn(),
  exportOutlookInventoryAccounts: vi.fn(),
  addInventory: vi.fn(),
}))
vi.mock('@/api/workflow', () => ({ workflowApi: mocks }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
vi.mock('@/utils/timeUtils', () => ({ formatTimestamp: (value: number) => String(value) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

import InventoryManagementModal from './index.vue'

const workflow = {
  workflow_id: 'existing-outlook',
  name: 'Outlook',
  inventory_type: 'outlook',
}
const account = 'mail@example.test----password----client-id----old-token'
const mountModal = () => mount(InventoryManagementModal, {
  props: { workflow, adminMode: true },
  global: {
    stubs: {
      teleport: true,
      ConfirmDialog: true,
      AdminDataTable: true,
    },
  },
})
const buttonByText = (wrapper: ReturnType<typeof mountModal>, text: string) => {
  const button = wrapper.findAll('button').find(item => item.text() === text)
  expect(button).toBeDefined()
  return button!
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getInventoryList.mockResolvedValue({
    code: 0,
    data: { inventories: [], total: 8, available: 8 },
  })
})

describe('administrator Outlook inventory operations', () => {
  it('refreshes account tokens and displays the updated output', async () => {
    const updated = account.replace('old-token', 'new-token')
    mocks.refreshOutlookInventoryAccountLines.mockResolvedValue({
      code: 0,
      data: { content: updated, results: [], success_count: 1, failed_count: 0 },
    })
    const wrapper = mountModal()
    await flushPromises()
    await buttonByText(wrapper, '更新 Outlook Token').trigger('click')
    await wrapper.get('textarea[aria-label="待更新账号"]').setValue(account)
    await buttonByText(wrapper, '开始更新').trigger('click')
    await flushPromises()
    expect(mocks.refreshOutlookInventoryAccountLines).toHaveBeenCalledWith(
      workflow.workflow_id, account,
    )
    expect((wrapper.get('textarea[readonly]').element as HTMLTextAreaElement).value).toBe(updated)
    wrapper.unmount()
  })

  it('exports inventory and updates the group counts', async () => {
    mocks.exportOutlookInventoryAccounts.mockResolvedValue({ code: 0, data: { count: 1 } })
    const wrapper = mountModal()
    await flushPromises()
    await buttonByText(wrapper, '导出账号').trigger('click')
    await flushPromises()
    expect(mocks.exportOutlookInventoryAccounts).toHaveBeenCalledWith(workflow.workflow_id, 1)
    expect(mocks.getInventoryList).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('updated')).toHaveLength(1)
    wrapper.unmount()
  })

  it('imports Outlook accounts with the Outlook inventory mode', async () => {
    mocks.addInventory.mockResolvedValue({ code: 0, data: { added_count: 1, results: [] } })
    const wrapper = mountModal()
    await flushPromises()
    await buttonByText(wrapper, 'inventoryModal.addBulk').trigger('click')
    await wrapper.get('textarea').setValue(account)
    await buttonByText(wrapper, 'inventoryModal.confirmAdd').trigger('click')
    await flushPromises()
    expect(mocks.addInventory).toHaveBeenCalledWith(workflow.workflow_id, {
      accounts: account, mode: 'outlook',
    })
    expect(wrapper.emitted('updated')).toHaveLength(1)
    wrapper.unmount()
  })
})
