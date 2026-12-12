import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MicrosoftMail from './index.vue'

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), accounts: vi.fn() }))
vi.mock('@/services/api', () => ({ default: { get: mocks.get, post: mocks.post, defaults: { baseURL: '/mail-api/v1' } }, isTauri: () => false }))
vi.mock('@/api/batchLogin', () => ({ batchLoginAPI: { getAccounts: mocks.accounts } }))
vi.mock('@/utils/openExternalAuthUrl', () => ({ openExternalAuthUrl: vi.fn() }))
const mountPage = () => mount(MicrosoftMail, { global: { plugins: [createI18n({ legacy: false, locale: 'zh-CN' })] } })
const accounts = [{ id: 7, email: 'one@outlook.com' }, { id: 8, email: 'two@outlook.com' }, { id: 9, email: 'other@gmail.com' }]

beforeEach(() => {
  vi.clearAllMocks()
  mocks.accounts.mockResolvedValue({ code: 0, data: { accounts } })
  mocks.get.mockResolvedValue({ code: 0, data: { authorized: false, can_try_existing: true } })
})

describe('Microsoft Graph trial', () => {
  it('reads only the selected mailbox and renders untrusted preview as text', async () => {
    mocks.post.mockResolvedValue({ code: 0, data: { messages: [{ id: '1', subject: 'Synthetic', preview: '<script>bad()</script>', received_at: '2026-12-12T02:00:00Z' }] } })
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('select').findAll('option')).toHaveLength(2)
    await wrapper.findAll('button').find(b => b.text() === '读取邮件')!.trigger('click')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith('/unified-emails/external-mailboxes/7/graph/test', { folder: 'inbox', limit: 10 }, expect.any(Object))
    expect(wrapper.text()).toContain('<script>bad()</script>')
    expect(wrapper.find('article script').exists()).toBe(false)
    wrapper.unmount()
  })
  it('drops an old mailbox response after switching the selected mailbox', async () => {
    let resolve: (value: any) => void = () => {}
    mocks.post.mockImplementation(() => new Promise(r => { resolve = r }))
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === '读取邮件')!.trigger('click')
    // Account changes through a fresh search can happen during a request.
    mocks.accounts.mockResolvedValue({ code: 0, data: { accounts: [accounts[1]] } })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    resolve({ code: 0, data: { messages: [{ id: 'old', subject: 'Old mailbox private result' }] } })
    await flushPromises()
    expect(wrapper.text()).not.toContain('Old mailbox private result')
    expect(wrapper.find('select').element.value).toBe('8')
    wrapper.unmount()
  })
  it('offers reauthorization after insufficient Graph permissions', async () => {
    mocks.post.mockResolvedValue({ code: 1, message: '需要微软 Graph 授权', data: { authorization_required: true } })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === '测试连接')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toBe('需要微软 Graph 授权')
    expect(wrapper.find('[data-testid="authorization-status"]').text()).toBe('待授权')
    wrapper.unmount()
  })
})
