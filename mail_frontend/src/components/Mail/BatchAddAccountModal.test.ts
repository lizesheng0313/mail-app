import { chooseOption } from '@/components/CustomSelect/testUtils'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('@/services/api', () => ({ isTauri: () => false }))
vi.mock('@/api/batchLogin', () => ({ default: {} }))
vi.mock('@/api/mailboxProxy', () => ({ default: { getOptions: vi.fn() } }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))

import BatchAddAccountModal from './BatchAddAccountModal.vue'

const mountModal = () => mount(BatchAddAccountModal, {
  props: { visible: true },
  global: { stubs: { Teleport: true } }
})

describe('Batch add external mailbox input', () => {
  it('starts with automatic collection and only shows customize and add actions', async () => {
    const wrapper = mountModal()
    expect(wrapper.findAll('.batch-add-footer button').map(button => button.text())).toEqual([
      'batchAdd.customMode', 'batchAdd.startAdd'
    ])
    expect(wrapper.find('input[type="radio"]').exists()).toBe(false)
    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false)
    await wrapper.get('textarea').setValue('owner@example.test----fixture-only')
    await wrapper.find('.batch-add-actions button').trigger('click')
    expect(wrapper.emitted('submit')?.[0]?.[0]).toEqual([
      expect.objectContaining({ email: 'owner@example.test', protocol: 'auto', verify_smtp: true })
    ])
    wrapper.unmount()
  })

  it('saves custom settings in a separate dialog and returns to the unchanged account input', async () => {
    const wrapper = mountModal()
    await wrapper.get('textarea').setValue('owner@example.test----fixture-only')
    await wrapper.find('.batch-add-footer button').trigger('click')
    expect((wrapper.get('input[aria-label="端口"]').element as HTMLInputElement).value).toBe('993')
    await wrapper.get('input[aria-label="收信服务器"]').setValue('imap.fixture.test')
    await wrapper.get('input[aria-label="端口"]').setValue(993)
    await wrapper.get('input[type="checkbox"]').setValue(false)
    await wrapper.findAll('button').find(button => button.text() === 'common.save')!.trigger('click')
    expect(wrapper.find('input[aria-label="收信服务器"]').exists()).toBe(false)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('owner@example.test----fixture-only')
    await wrapper.find('.batch-add-actions button').trigger('click')
    expect(wrapper.emitted('submit')?.[0]?.[0]).toEqual([
      expect.objectContaining({ protocol: 'imap', imap_host: 'imap.fixture.test', imap_port: 993, verify_smtp: false })
    ])
    wrapper.unmount()
  })

  it('discards cancelled custom edits and preserves automatic addition', async () => {
    const wrapper = mountModal()
    await wrapper.get('textarea').setValue('owner@example.test----fixture-only')
    await wrapper.find('.batch-add-footer button').trigger('click')
    await wrapper.get('input[aria-label="收信服务器"]').setValue('unsaved.fixture.test')
    await wrapper.get('input[type="checkbox"]').setValue(false)
    await wrapper.findAll('button').find(button => button.text() === 'common.cancel')!.trigger('click')
    await wrapper.find('.batch-add-actions button').trigger('click')
    const [account] = wrapper.emitted('submit')?.[0]?.[0] as any[]
    expect(account.protocol).toBe('auto')
    expect(account.verify_smtp).toBe(true)
    expect(account.imap_host).toBeUndefined()
    wrapper.unmount()
  })

  it('rejects missing servers and invalid ports before applying settings', async () => {
    const wrapper = mountModal()
    await wrapper.find('.batch-add-footer button').trigger('click')
    const save = () => wrapper.findAll('button').find(button => button.text() === 'common.save')!.trigger('click')
    await save()
    expect(wrapper.get('[role="alert"]').text()).toBe('请填写收信服务器')
    await wrapper.get('input[aria-label="收信服务器"]').setValue('pop.fixture.test')
    await wrapper.get('input[aria-label="端口"]').setValue(70000)
    await save()
    expect(wrapper.get('[role="alert"]').text()).toContain('65535')
    wrapper.unmount()
  })

  it('accepts an OAuth mailbox address without requesting its web password', async () => {
    const wrapper = mountModal()
    await wrapper.get('textarea').setValue('owner@gmail.com\nowner@outlook.com')
    await wrapper.findAll('button').find((button) => button.text().includes('batchAdd.startAdd'))!.trigger('click')

    expect(wrapper.emitted('submit')?.[0]?.[0]).toEqual([
      expect.objectContaining({ email: 'owner@gmail.com', password: '', oauth_only: true }),
      expect.objectContaining({ email: 'owner@outlook.com', password: '', oauth_only: true })
    ])
    wrapper.unmount()
  })

  it('uses the third field as the NetEase client authorization code', async () => {
    const wrapper = mountModal()
    await wrapper.get('textarea').setValue('owner@163.com----web-only----client-code')
    await wrapper.get('.batch-add-actions button').trigger('click')
    expect(wrapper.emitted('submit')?.[0]?.[0]).toEqual([
      expect.objectContaining({ email: 'owner@163.com', password: 'client-code', protocol: 'auto' })
    ])
    wrapper.unmount()
  })

  it('still requires an authorization code for a regular mailbox', async () => {
    const wrapper = mountModal()
    await wrapper.get('textarea').setValue('owner@163.com')
    await wrapper.findAll('button').find((button) => button.text().includes('batchAdd.startAdd'))!.trigger('click')

    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(wrapper.text()).toContain('缺少密码或授权码')
    wrapper.unmount()
  })

  it('keeps invalid rows next to the input without opening results or offering a report', async () => {
    const wrapper = mountModal()
    const input = () => wrapper.get('textarea')
    const dialog = () => wrapper.get('[role="dialog"]')
    const initialWidth = dialog().classes().find(name => name.startsWith('max-w-'))
    expect(wrapper.text()).not.toContain('batchWorkbench.clearInput')
    await input().setValue('owner@gmail.com\nbad-address----fixture-only\nthird@163.com')
    expect(input().attributes('aria-invalid')).toBe('true')
    const errors = wrapper.get('ul')
    expect(errors.attributes('id')).toBe(input().attributes('aria-describedby'))
    expect(errors.text()).toContain('第 2 行：邮箱格式不对')
    expect(errors.text()).toContain('第 3 行：缺少密码或授权码')
    expect(errors.text()).not.toContain('fixture-only')
    expect(dialog().classes()).toContain(initialWidth)
    expect(dialog().text()).not.toContain('batchAdd.resultLabel')
    expect(dialog().text()).not.toContain('上报问题')
    await wrapper.findAll('button').find(button => button.text() === 'batchWorkbench.clearInput')!.trigger('click')
    expect(input().attributes('aria-invalid')).toBe('false')
    expect(wrapper.find('ul').exists()).toBe(false)
    expect(wrapper.get('.batch-add-actions button').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('shows progress and export with a report action only on failed results', async () => {
    const wrapper = mountModal()
    const rows = ['accepted@example.test', 'failed@example.test', 'skipped@example.test']
    await wrapper.get('textarea').setValue(rows.map(email => email + '----fixture-only').join('\n'))
    wrapper.vm.initResults(rows)
    await wrapper.setProps({ loading: true })
    expect(wrapper.get('[role="status"]').text()).toContain('添加中 0/3')
    expect(wrapper.text()).not.toContain('上报问题')
    wrapper.vm.updateResult(rows[0], 'success', 'home.smtpReceiveAndSend')
    wrapper.vm.updateResult(rows[1], 'error', '无法连接')
    wrapper.vm.updateResult(rows[2], 'skipped')
    await wrapper.setProps({ loading: false })
    expect(wrapper.get('[role="status"]').text()).toContain('完成 3/3')
    expect(wrapper.text()).toContain('导出结果')
    const results = wrapper.findAll('li')
    expect(results[0].text()).toContain('batchAdd.capabilitySend')
    expect(results[1].text()).toContain('无法连接')
    expect(results.filter(row => row.text().includes('上报问题'))).toEqual([results[1]])
    expect(wrapper.get('textarea').element.value).toBe('failed@example.test----fixture-only')
    wrapper.unmount()
  })

  it('keeps a single authorization action in the footer for Graph reauthorization', async () => {
    const wrapper = mountModal()
    wrapper.vm.addOAuthAccounts([{ email: 'owner@outlook.com', provider: 'microsoft', protocol: 'graph' }])
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('button').filter(button => button.text() === 'batchAdd.startAuthorize')).toHaveLength(1)
    expect(wrapper.get('.batch-add-actions button').text()).toBe('batchAdd.startAuthorize')
    expect(wrapper.get('[role="combobox"]').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).not.toContain('batchAdd.resultLabel')
    expect(wrapper.text()).toContain('batchAdd.authPending')
    wrapper.unmount()
  })

  it('selects Graph for Microsoft authorization and token import without submitting passwords', async () => {
    const wrapper = mountModal()
    const choice = wrapper.get('[data-testid="microsoft-receive"] [role="combobox"]')
    expect(choice.text()).toBe('batchAdd.autoMode')
    await chooseOption(choice, 'Microsoft Graph')
    await wrapper.get('textarea').setValue([
      'owner@outlook.com', 'user@hotmail.com----unused----demo-client----synthetic-token',
      'work@tenant.test', 'mail@gmail.com', 'owner@163.com----ordinary',
      'example@tenant.test--------demo-client----synthetic--token----end'
    ].join('\n'))
    await wrapper.get('.batch-add-actions button').trigger('click')
    const rows = wrapper.emitted('submit')![0][0] as any[]
    expect(rows[0]).toMatchObject({ protocol: 'graph', oauth_only: true, verify_smtp: false })
    expect(rows[1]).toMatchObject({ protocol: 'graph', oauth_client_id: 'demo-client', oauth_refresh_token: 'synthetic-token' })
    expect(JSON.stringify(rows)).not.toContain('unused')
    expect(rows[2]).toMatchObject({ protocol: 'graph', oauth_only: true })
    expect(rows[3]).toMatchObject({ protocol: 'auto', oauth_only: true })
    expect(rows[4]).toMatchObject({ protocol: 'auto', password: 'ordinary' })
    expect(rows[5]).toMatchObject({ protocol: 'graph', oauth_refresh_token: 'synthetic--token----end' })
    await wrapper.setProps({ visible: false })
    await wrapper.setProps({ visible: true })
    expect(wrapper.get('[data-testid="microsoft-receive"] [role="combobox"]').text()).toBe('batchAdd.autoMode')
    wrapper.unmount()
  })
})
