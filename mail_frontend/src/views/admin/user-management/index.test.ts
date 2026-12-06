import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getUserList: vi.fn(),
  updateUserBrowserAccess: vi.fn(),
  updateUserProxyPermission: vi.fn(),
  message: vi.fn()
}))
vi.mock('@/api/adminUsers', () => ({ adminUsersApi: mocks }))
vi.mock('@/utils/message', () => ({ showMessage: mocks.message }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key })
}))

import UserManagement from './index.vue'

const customer = {
  id: 7, username: 'customer', email: 'customer@example.test', is_admin: false,
  is_active: true, proxy_enabled: false, proxy_quota: 0, proxy_used_today: 0,
  web_crawler_authorized: false, created_at: 1
}

const mountPage = () => mount(UserManagement, {
  global: {
    stubs: {
      AdminDataTable: {
        props: ['columnCount'],
        template: '<table :data-column-count="columnCount"><thead><slot name="thead" /></thead><tbody><slot name="tbody" /></tbody></table>'
      },
      CustomSelect: true,
      UserDetailModal: true,
      ConfirmDialog: true
    }
  }
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getUserList.mockResolvedValue({
    code: 0, data: { users: [{ ...customer }], total: 1, pages: 1 }
  })
  mocks.updateUserProxyPermission.mockResolvedValue({ code: 0 })
})

describe('administrator browser assistant access', () => {
  it('moves browser assistant controls from the table into user editing', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.get('table').attributes('data-column-count')).toBe('8')
    expect(wrapper.get('table').text()).not.toContain('网页助手')
    expect(wrapper.find('button[aria-label="开通网页助手"]').exists()).toBe(false)
    await wrapper.get('button[aria-label="编辑"]').trigger('click')
    expect(wrapper.text()).toContain('编辑用户')
    expect(wrapper.text()).toContain('网页助手')
    expect(wrapper.text()).toContain('未开通')
    const button = wrapper.get('button[aria-label="开通网页助手"]')
    expect(button.find('svg').exists()).toBe(true)
    expect(button.text()).toBe('')
    wrapper.unmount()
  })

  it('opens access for the selected customer and blocks duplicate requests', async () => {
    let finish!: (value: unknown) => void
    mocks.updateUserBrowserAccess.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="编辑"]').trigger('click')
    const button = wrapper.get('button[aria-label="开通网页助手"]')
    await button.trigger('click')
    expect(button.attributes('disabled')).toBeDefined()
    await button.trigger('click')
    expect(mocks.updateUserBrowserAccess).toHaveBeenCalledTimes(1)
    expect(mocks.updateUserBrowserAccess).toHaveBeenCalledWith(7, true)
    finish({ code: 0, message: '网页助手已开通', data: { web_crawler_authorized: true } })
    await flushPromises()
    expect(wrapper.text()).toContain('已开通')
    expect(wrapper.find('button[aria-label="开通网页助手"]').exists()).toBe(false)
    expect(wrapper.get('button[aria-label="关闭网页助手"]').find('svg').exists()).toBe(true)
    expect(mocks.message).toHaveBeenCalledWith('网页助手已开通', 'success')
    wrapper.unmount()
  })

  it('closes existing customer access', async () => {
    mocks.getUserList.mockResolvedValue({
      code: 0, data: { users: [{ ...customer, web_crawler_authorized: true }], total: 1, pages: 1 }
    })
    mocks.updateUserBrowserAccess.mockResolvedValue({
      code: 0, message: '网页助手已关闭', data: { web_crawler_authorized: false }
    })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="编辑"]').trigger('click')
    await wrapper.get('button[aria-label="关闭网页助手"]').trigger('click')
    await flushPromises()
    expect(mocks.updateUserBrowserAccess).toHaveBeenCalledWith(7, false)
    expect(wrapper.text()).toContain('未开通')
    expect(wrapper.get('button[aria-label="开通网页助手"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('updates the current row if the user list refreshes during the request', async () => {
    let finish!: (value: unknown) => void
    mocks.updateUserBrowserAccess.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="编辑"]').trigger('click')
    await wrapper.get('button[aria-label="开通网页助手"]').trigger('click')
    mocks.getUserList.mockResolvedValue({
      code: 0, data: { users: [{ ...customer }], total: 1, pages: 1 }
    })
    await wrapper.findAll('button').find(button => button.text() === '查询')!.trigger('click')
    await flushPromises()
    finish({ code: 0, message: '网页助手已开通', data: { web_crawler_authorized: true } })
    await flushPromises()
    expect(wrapper.get('button[aria-label="关闭网页助手"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('已开通')
    wrapper.unmount()
  })

  it('retains the previous status when the request is rejected', async () => {
    mocks.updateUserBrowserAccess.mockResolvedValue({ code: 1, message: '网页助手未启用' })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="编辑"]').trigger('click')
    await wrapper.get('button[aria-label="开通网页助手"]').trigger('click')
    await flushPromises()
    expect(mocks.message).toHaveBeenCalledWith('网页助手未启用', 'error')
    expect(wrapper.get('button[aria-label="开通网页助手"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('未开通')
    wrapper.unmount()
  })

  it('reenables the action after a network error', async () => {
    mocks.updateUserBrowserAccess.mockRejectedValue(new Error('network'))
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="编辑"]').trigger('click')
    await wrapper.get('button[aria-label="开通网页助手"]').trigger('click')
    await flushPromises()
    expect(mocks.message).toHaveBeenCalledWith('操作失败', 'error')
    expect(wrapper.get('button[aria-label="开通网页助手"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('continues saving proxy settings from the edit dialog', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="编辑"]').trigger('click')
    await wrapper.findAll('button').find(button => button.text() === '保存')!.trigger('click')
    await flushPromises()
    expect(mocks.updateUserProxyPermission).toHaveBeenCalledWith(7, {
      proxy_enabled: false, proxy_quota: 0
    })
    expect(mocks.updateUserBrowserAccess).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('编辑用户')
    wrapper.unmount()
  })

  it('keeps the pending customer update separate from another open user editor', async () => {
    let finish!: (value: unknown) => void
    mocks.updateUserBrowserAccess.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    mocks.getUserList.mockResolvedValue({
      code: 0, data: { users: [{ ...customer }, { ...customer, id: 8, username: 'another' }], total: 2, pages: 1 }
    })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.findAll('button[aria-label="编辑"]')[0].trigger('click')
    await wrapper.get('button[aria-label="开通网页助手"]').trigger('click')
    await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click')
    await wrapper.findAll('button[aria-label="编辑"]')[1].trigger('click')
    finish({ code: 0, message: '网页助手已开通', data: { web_crawler_authorized: true } })
    await flushPromises()
    expect(wrapper.get('button[aria-label="开通网页助手"]').exists()).toBe(true)
    await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click')
    await wrapper.findAll('button[aria-label="编辑"]')[0].trigger('click')
    expect(wrapper.get('button[aria-label="关闭网页助手"]').exists()).toBe(true)
    wrapper.unmount()
  })
})
