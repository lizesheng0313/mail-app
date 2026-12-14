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

const response = (id: number, email: string) => ({ code: 0, data: {
  accounts: [{ id, email, status: 'active', protocol: 'pop3' }],
  pagination: { page: 1, total_pages: 1, total: 1 }
} })
const open = () => mount(ExternalMailboxList, {
  global: { stubs: { MailboxTags: true, Pagination: true, ConfirmDialog: true } }
})
afterEach(() => { platform.android = false; vi.restoreAllMocks(); mocks.getAccounts.mockReset(); mocks.unsubscribe.mockReset() })

describe('external mailbox configuration delivery', () => {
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
      const more = wrapper.findAll('button').filter(button => button.attributes('title') === 'externalMailbox.moreActions')
      await more.find(button => button.text() === 'externalMailbox.moreActions')!.trigger('click')
      const history = wrapper.findAll('button').find(button => button.text() === 'home.fetchAll')!
      await history.trigger('click')
      expect(wrapper.emitted('fetch-all')).toHaveLength(1)
      await more.find(button => button.text() !== 'externalMailbox.moreActions')!.trigger('click')
      expect(wrapper.text()).toContain('externalMailbox.copyMailbox')
      expect(wrapper.text()).toContain('externalMailbox.shareMailbox')
      expect(wrapper.text()).toContain('externalMailbox.deleteAccount')
      expect(wrapper.text()).not.toContain('externalMailbox.fetchMail')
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
