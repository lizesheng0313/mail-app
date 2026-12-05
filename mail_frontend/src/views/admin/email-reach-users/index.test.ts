import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getAdminAccounts: vi.fn(),
  getAdminDeliveryConfig: vi.fn(),
  getAdminAuthVerificationConfig: vi.fn(),
  activateAdminAccount: vi.fn(),
  deactivateAdminAccount: vi.fn(),
  message: vi.fn(),
}))
vi.mock('@/api/emailReach', () => ({ default: mocks }))
vi.mock('@/utils/message', () => ({ showMessage: mocks.message }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

import EmailReachUsers from './index.vue'

const pendingUser = {
  id: null,
  user_id: 42,
  email: 'registered@example.test',
  username: 'registered',
  status: 'pending',
  menu_visible: false,
  sent_count: 0,
  failed_count: 0,
  remaining_quota: 0,
}
const approvedUser = { ...pendingUser, id: 10, status: 'approved', menu_visible: true }
const rowsResponse = (items = [pendingUser]) => ({
  code: 0,
  data: { items, page: 1, limit: 20, total: items.length, pages: 1 },
})
const mountPage = () => mount(EmailReachUsers, {
  global: {
    stubs: {
      AdminDataTable: {
        template: '<table><thead><slot name="thead" /></thead><tbody><slot name="tbody" /></tbody></table>',
      },
      CustomSelect: {
        props: ['modelValue', 'options'],
        emits: ['update:modelValue'],
        template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="option in options" :value="option.value">{{ option.label }}</option></select>',
      },
      BaseModal: true,
    },
  },
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getAdminAccounts.mockResolvedValue(rowsResponse())
  mocks.getAdminDeliveryConfig.mockResolvedValue({ code: 0, data: { smtp_accounts: [] } })
  mocks.getAdminAuthVerificationConfig.mockResolvedValue({ code: 0, data: {} })
})

describe('administrator email reach menu activation', () => {
  it('searches registered users with the unopened account filter', async () => {
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('input[placeholder="邮箱 / 用户名"]').setValue('registered@example.test')
    await wrapper.get('select').setValue('pending')
    await wrapper.findAll('button').find(button => button.text() === '查询')!.trigger('click')
    await flushPromises()
    expect(mocks.getAdminAccounts).toHaveBeenLastCalledWith({
      page: 1, limit: 20, search: 'registered@example.test', status: 'pending',
    })
    expect(wrapper.text()).toContain('未开通')
    const activate = wrapper.get('button[aria-label="开通菜单"]')
    expect(activate.text()).toBe('')
    expect(activate.find('svg').exists()).toBe(true)
    wrapper.unmount()
  })

  it('opens the menu once and refreshes the account status', async () => {
    let complete!: (value: unknown) => void
    mocks.activateAdminAccount.mockImplementation(() => new Promise(resolve => { complete = resolve }))
    mocks.getAdminAccounts.mockResolvedValueOnce(rowsResponse()).mockResolvedValue(rowsResponse([approvedUser]))
    const wrapper = mountPage()
    await flushPromises()
    const activate = wrapper.get('button[aria-label="开通菜单"]')
    await activate.trigger('click')
    expect(activate.attributes('disabled')).toBeDefined()
    await activate.trigger('click')
    expect(mocks.activateAdminAccount).toHaveBeenCalledTimes(1)
    expect(mocks.activateAdminAccount).toHaveBeenCalledWith(42)
    complete({ code: 0, data: approvedUser })
    await flushPromises()
    expect(wrapper.find('button[aria-label="开通菜单"]').exists()).toBe(false)
    const close = wrapper.get('button[aria-label="关闭菜单"]')
    expect(close.text()).toBe('')
    expect(close.find('svg').exists()).toBe(true)
    expect(wrapper.text()).toContain('正常')
    expect(mocks.message).toHaveBeenCalledWith('邮件触达菜单已开通', 'success')
    expect(mocks.getAdminAccounts).toHaveBeenLastCalledWith({
      page: 1, limit: 20, search: '', status: '',
    })
    wrapper.unmount()
  })

  it('shows activation errors and keeps the user available for retry', async () => {
    mocks.activateAdminAccount.mockResolvedValue({ code: 1, message: '注册用户不存在' })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="开通菜单"]').trigger('click')
    await flushPromises()
    expect(mocks.message).toHaveBeenCalledWith('注册用户不存在', 'error')
    expect(mocks.message).not.toHaveBeenCalledWith('邮件触达菜单已开通', 'success')
    expect(wrapper.get('button[aria-label="开通菜单"]').attributes('disabled')).toBeUndefined()
    expect(mocks.getAdminAccounts).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('closes an existing menu once and offers the opening icon again', async () => {
    let complete!: (value: unknown) => void
    mocks.deactivateAdminAccount.mockImplementation(() => new Promise(resolve => { complete = resolve }))
    mocks.getAdminAccounts
      .mockResolvedValueOnce(rowsResponse([approvedUser]))
      .mockResolvedValue(rowsResponse([{ ...approvedUser, menu_visible: false }]))
    const wrapper = mountPage()
    await flushPromises()
    const close = wrapper.get('button[aria-label="关闭菜单"]')
    await close.trigger('click')
    expect(close.attributes('disabled')).toBeDefined()
    await close.trigger('click')
    expect(mocks.deactivateAdminAccount).toHaveBeenCalledTimes(1)
    expect(mocks.deactivateAdminAccount).toHaveBeenCalledWith(42)
    complete({ code: 0, data: { user_id: 42, menu_visible: false } })
    await flushPromises()
    expect(wrapper.find('button[aria-label="关闭菜单"]').exists()).toBe(false)
    expect(wrapper.get('button[aria-label="开通菜单"]').find('svg').exists()).toBe(true)
    expect(mocks.message).toHaveBeenCalledWith('邮件触达菜单已关闭', 'success')
    expect(mocks.activateAdminAccount).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('keeps the closing icon available when closing fails', async () => {
    mocks.getAdminAccounts.mockResolvedValue(rowsResponse([approvedUser]))
    mocks.deactivateAdminAccount.mockResolvedValue({ code: 1, message: '关闭失败' })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="关闭菜单"]').trigger('click')
    await flushPromises()
    expect(mocks.message).toHaveBeenCalledWith('关闭失败', 'error')
    expect(wrapper.get('button[aria-label="关闭菜单"]').attributes('disabled')).toBeUndefined()
    expect(mocks.getAdminAccounts).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('offers the menu control independently of the sending status', async () => {
    mocks.getAdminAccounts.mockResolvedValue(rowsResponse([{
      ...approvedUser, status: 'disabled', menu_visible: false,
    }]))
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.get('button[aria-label="开通菜单"]').exists()).toBe(true)
    expect(wrapper.get('button[aria-label="启用发信"]').exists()).toBe(true)
    wrapper.unmount()
  })
})
