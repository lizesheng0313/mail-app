import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getAccounts: vi.fn(), refresh: null as any, unsubscribe: vi.fn() }))
const platform = vi.hoisted(() => ({ android: false }))
vi.mock('@/services/clientPlatform', () => ({ isAndroidApp: () => platform.android, isTauri: () => false, getClientPlatform: () => platform.android ? 'android' : 'web' }))
vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key })
}))
vi.mock('@/api/batchLogin', () => ({ batchLoginAPI: { getAccounts: mocks.getAccounts } }))
vi.mock('@/api/mailboxTags', () => ({ mailboxTagsAPI: { getBatchMailboxTags: vi.fn().mockResolvedValue({ data: {} }) } }))
vi.mock('@/services/realtimeClient', () => ({
  subscribeRealtime: (_events: string[], refresh: unknown) => {
    mocks.refresh = refresh
    return mocks.unsubscribe
  }
}))
import ExternalMailboxList from './MailboxList.vue'
import { notifyAuxiliaryBindingCompleted } from '@/services/mailboxChanges'
import { formatTimestamp } from '@/utils/timeUtils'

const response = (id: number, email: string) => ({ code: 0, data: {
  accounts: [{ id, email, status: 'active', protocol: 'pop3' }],
  pagination: { page: 1, total_pages: 1, total: 1 }
} })
const open = () => mount(ExternalMailboxList, {
  global: { stubs: { MailboxTags: true, Pagination: true, ConfirmDialog: true } }
})
afterEach(() => { platform.android = false; vi.restoreAllMocks(); mocks.getAccounts.mockReset(); mocks.unsubscribe.mockReset() })

describe('external mailbox configuration delivery', () => {
  it('shows the specific IMAP error on existing failed rows and keeps reporting available', async () => {
    mocks.getAccounts.mockResolvedValue({ code: 0, data: { accounts: [{
      id: 7, email: 'owner@outlook.com', status: 'failed', protocol: 'imap', auth_type: 'oauth2',
      error_message: 'IMAP OAuth2 认证失败: 微软 OAuth 已认证，但 Outlook IMAP 没有连接到邮箱。'
    }] } })
    const wrapper = open()
    try {
      await (wrapper.vm as any).loadAccounts()
      expect(wrapper.text()).toContain('Outlook IMAP 未连接到邮箱')
      expect(wrapper.text()).not.toContain('认证失败')
      expect(wrapper.text()).toContain('上报问题')
    } finally { wrapper.unmount() }
  })

  it('refreshes the current page after verification and only exposes the linked address on the owner card', async () => {
    const account = { id: 7, email: 'owner@outlook.com', status: 'active', protocol: 'imap' }
    const address = 'long-recovery-address@example.test'
    const bound_at = 1797483665677
    const page = (linked: boolean) => ({ code: 0, data: {
      accounts: [{ ...account, auxiliary_binding: linked ? { address, bound_at } : null }],
      pagination: { current_page: 2, total_pages: 2, total: 21 }
    } })
    mocks.getAccounts.mockResolvedValueOnce(page(false)).mockResolvedValue(page(true))
    const wrapper = open()
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) }
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
    try {
      await (wrapper.vm as any).loadAccounts(2)
      expect(wrapper.text()).not.toContain('externalMailbox.auxiliaryLinked')
      notifyAuxiliaryBindingCompleted()
      await flushPromises()
      expect(mocks.getAccounts).toHaveBeenLastCalledWith(2, 20, { search: '' })
      expect(wrapper.text()).toContain('mailGroups.linked')
      const linked = wrapper.get(`button[aria-label="externalMailbox.auxiliaryLinked ${address}"]`)
      expect(linked.attributes('title')).toContain(formatTimestamp(bound_at))
      expect(linked.text()).toContain(address)
      await linked.trigger('click')
      expect(wrapper.emitted('binding-info')).toEqual([[{ id: 7, email: account.email, address, bound_at }]])
      const copy = wrapper.get(`button[aria-label="common.copy ${address}"]`)
      await copy.trigger('click')
      expect(clipboard.writeText).toHaveBeenCalledWith(address)
      expect(wrapper.emitted('select')).toBeUndefined()
      await wrapper.findAll('button[title="externalMailbox.moreActions"]').find(b => !b.text())!.trigger('click')
      expect(wrapper.text()).not.toContain('automationWorkflows.auxiliary')
      await wrapper.setProps({ isSendEmailView: true })
      expect(wrapper.text()).not.toContain(address)
    } finally {
      wrapper.unmount()
      if (original) Object.defineProperty(navigator, 'clipboard', original)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('opens the preset for the chosen Microsoft row, not for unrelated accounts', async () => {
    mocks.getAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 7, email: 'personal@example.test', protocol: 'imap', status: 'active' },
      { id: 8, email: 'office@tenant.test', oauth_provider: 'microsoft', protocol: 'graph', status: 'active' }
    ], pagination: { total: 2 } } })
    const wrapper = mount(ExternalMailboxList, { global: {
      stubs: { MailboxTags: true, Pagination: true, ConfirmDialog: true, AuxiliaryTask: { props: ['primary'], template: '<p data-primary>{{ primary.email }}</p>' } }
    } })
    try {
      await (wrapper.vm as any).loadAccounts()
      await flushPromises()
      const rows = wrapper.findAll('button[title="externalMailbox.moreActions"]').filter(button => !button.text())
      await rows[0].trigger('click')
      expect(wrapper.text()).not.toContain('automationWorkflows.auxiliary')
      await rows[1].trigger('click')
      await wrapper.findAll('button').find(b => b.text() === 'automationWorkflows.auxiliary')!.trigger('click')
      expect(wrapper.get('[data-primary]').text()).toBe('office@tenant.test')
    } finally { wrapper.unmount() }
  })

  it('lets the Android device collect accounts that do not support server collection', async () => {
    platform.android = true
    mocks.getAccounts.mockResolvedValue({ code: 0, data: { accounts: [
      { id: 1, email: 'inbox@gmail.com', auth_type: 'oauth2', status: 'active', online_fetch_supported: false },
      { id: 2, email: 'custom@example.test', protocol: 'imap', status: 'active', online_fetch_supported: false },
      { id: 3, email: 'off@example.test', status: 'disabled', online_fetch_supported: false },
    ], pagination: { total: 3 } } })
    const wrapper = open()
    try {
      await (wrapper.vm as any).loadAccounts()
      expect((wrapper.vm as any).getOnlineFetchSupportedIds()).toEqual([1, 2])
    } finally { wrapper.unmount() }
  })
  it('keeps history collection in the header menu and removes the duplicate per-mailbox collection action', async () => {
    mocks.getAccounts.mockResolvedValue(response(1, 'inbox@example.test'))
    const wrapper = open()
    try {
      await (wrapper.vm as any).loadAccounts()
      await flushPromises()
      const more = wrapper.findAll('button').filter(button => button.attributes('title') === 'externalMailbox.moreActions' || button.attributes('aria-label') === 'externalMailbox.moreActions')
      await more.find(button => button.text() === 'externalMailbox.moreActions')!.trigger('click')
      expect(wrapper.text()).not.toContain('我的上报')
      const history = wrapper.findAll('button').find(button => button.text() === 'home.fetchAll')!
      await history.trigger('click')
      expect(wrapper.emitted('fetch-all')).toHaveLength(1)
      await more.find(button => button.text() !== 'externalMailbox.moreActions')!.trigger('click')
      expect(wrapper.text()).not.toContain('上报问题')
      expect(wrapper.text()).toContain('externalMailbox.copyMailbox')
      expect(wrapper.text()).toContain('externalMailbox.shareMailbox')
      expect(wrapper.text()).toContain('externalMailbox.deleteAccount')
      expect(wrapper.text()).not.toContain('externalMailbox.fetchMail')
    } finally { wrapper.unmount() }
  })

  it('only opens a report from a visible mailbox error and hides the action after recovery', async () => {
    mocks.getAccounts.mockResolvedValue(response(7, 'inbox@example.test'))
    const wrapper = mount(ExternalMailboxList, { global: { stubs: {
      MailboxTags: true, Pagination: true, ConfirmDialog: true,
      IssueReportDialog: { props: ['account'], template: '<button data-report @click="$emit(\'close\')">{{ account.email }}</button>' }
    } } })
    const status = async (status: string, error_message: string) => {
      window.dispatchEvent(new CustomEvent('external-mailbox-status', { detail: { mailboxId: 7, status, error_message } }))
      await flushPromises()
    }
    const reports = () => wrapper.findAll('button').filter(button => button.text() === '上报问题')
    try {
      await (wrapper.vm as any).loadAccounts()
      expect(reports()).toHaveLength(0)
      await status('failed', '   ')
      expect(reports()).toHaveLength(0)
      await status('failed', '连接超时')
      await wrapper.findAll('button[title="externalMailbox.moreActions"]').find(button => !button.text())!.trigger('click')
      expect(wrapper.text()).toContain('externalMailbox.copyMailbox')
      expect(reports()).toHaveLength(1)
      expect(reports()[0].element.parentElement?.textContent).toContain('连接超时')
      expect(wrapper.find('[data-report]').exists()).toBe(false)
      await reports()[0].trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-report]').text()).toBe('inbox@example.test')
      expect(wrapper.emitted('select')).toBeUndefined()
      await wrapper.get('[data-report]').trigger('click')
      await status('active', '连接超时')
      expect(reports()).toHaveLength(0)
    } finally { wrapper.unmount() }
  })

  it('shares concurrent reads of the same page and emits metadata from that response', async () => {
    let finish!: (value: unknown) => void
    mocks.getAccounts.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const wrapper = open()
    try {
      const first = (wrapper.vm as any).loadAccounts()
      const second = (wrapper.vm as any).loadAccounts()
      expect(mocks.getAccounts).toHaveBeenCalledTimes(1)
      finish(response(1, 'shared@example.test'))
      await Promise.all([first, second])
      expect(wrapper.emitted('accounts-loaded')).toHaveLength(1)
      expect(wrapper.text()).toContain('shared@example.test')
    } finally { wrapper.unmount() }
  })
  it('renders a manual reload and keeps existing rows on failure without a socket subscription', async () => {
    mocks.getAccounts.mockResolvedValueOnce(response(1, 'first@example.test'))
    const wrapper = open()
    try {
      await (wrapper.vm as any).loadAccounts()
      expect(wrapper.text()).toContain('first@example.test')
      const invalidations = vi.fn()
      window.addEventListener('external-mailboxes-changed', invalidations)
      try {
        mocks.getAccounts.mockResolvedValueOnce(response(2, 'second@example.test'))
        await (wrapper.vm as any).loadAccounts(1, true)
        await flushPromises()
        expect(wrapper.text()).toContain('second@example.test')
        expect(wrapper.text()).not.toContain('first@example.test')
        expect(invalidations).not.toHaveBeenCalled()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.getAccounts.mockRejectedValueOnce(new Error('temporary query failure'))
        expect(await (wrapper.vm as any).loadAccounts(1, true)).toBe(false)
        expect(wrapper.text()).toContain('second@example.test')
      } finally {
        window.removeEventListener('external-mailboxes-changed', invalidations)
      }
    } finally {
      wrapper.unmount()
    }
    expect(mocks.unsubscribe).not.toHaveBeenCalled()
  })

  it('does not overwrite a newer manual reload with an older pending query', async () => {
    let finish!: (value: unknown) => void
    mocks.getAccounts.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const wrapper = open()
    try {
      const older = (wrapper.vm as any).loadAccounts()
      mocks.getAccounts.mockResolvedValueOnce(response(2, 'newer@example.test'))
      await (wrapper.vm as any).loadAccounts(1, true)
      finish(response(1, 'older@example.test'))
      await older
      await flushPromises()
      expect(wrapper.text()).toContain('newer@example.test')
      expect(wrapper.text()).not.toContain('older@example.test')
    } finally {
      wrapper.unmount()
    }
  })
})
