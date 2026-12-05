import { flushPromises, shallowMount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), message: vi.fn() }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get, post: mocks.post } }))
vi.mock('@/utils/message', () => ({ showMessage: mocks.message }))
import OutlookInventory from './index.vue'

const group = { id: 17, workflow_id: 'existing-outlook', name: 'Outlook', inventory_type: 'outlook', inventory_count: 8, total_count: 10 }
const mountPage = () => shallowMount(OutlookInventory, {
  global: {
    stubs: {
      AdminDataTable: { template: '<table><thead><slot name="thead" /></thead><tbody><slot name="tbody" /></tbody></table>' }
    }
  }
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.get.mockResolvedValue({ code: 0, data: { items: [group] } })
})

describe('administrator Outlook inventory', () => {
  it('opens existing inventory with administrator controls', async () => {
    const wrapper = mountPage()
    await flushPromises()
    const manage = wrapper.findAll('button').find(button => button.text() === '管理库存')
    await manage!.trigger('click')
    const modal = wrapper.findComponent({ name: 'InventoryManagementModal' })
    expect(modal.props('workflow')).toMatchObject(group)
    expect(modal.props('adminMode')).toBe(true)
    wrapper.unmount()
  })

  it('creates an inventory group through the independent administrator API', async () => {
    mocks.post.mockResolvedValue({ code: 0, data: group })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('input').setValue('Outlook')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith('/admin/outlook-inventory/groups', { name: 'Outlook' })
    expect(wrapper.findComponent({ name: 'InventoryManagementModal' }).props('workflow')).toMatchObject(group)
    wrapper.unmount()
  })
})
