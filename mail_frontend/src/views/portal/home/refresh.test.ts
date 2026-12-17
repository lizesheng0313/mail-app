import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n, setI18nLocale } from '@/i18n'
import { useUserStore } from '@/stores/user'
import { useMailboxStore } from '@/stores/auth'
import { useMailStore } from '@/stores/mail'
import { emailAPI } from '@/api/email'
import { batchLoginAPI } from '@/api/batchLogin'
import { mailboxTagsAPI } from '@/api/mailboxTags'
import smtpAccountsAPI from '@/api/smtpAccounts'
import { showMessage } from '@/utils/message'
import { trashAPI } from '@/api/mailTrash'
import SpamMailPanel from '@/components/Mail/SpamMailPanel.vue'
import GroupSections from '@/components/Mail/MailboxGroups/GroupSections.vue'
import api from '@/services/api'

vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
vi.mock('@/services/realtimeClient', () => ({
  registerRealtimeScope: () => vi.fn(),
  subscribeRealtime: () => vi.fn()
}))
import HomePage from './index.vue'

afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('aggregate spam and trash folders', () => {
  it.each(['inbox', 'trash'])('shows actual external mailbox rows after returning from folders (initial %s)', async initial => {
    vi.useFakeTimers()
    localStorage.setItem('token', 'folder-test')
    await setI18nLocale('zh-CN')
    const pinia = createPinia()
    setActivePinia(pinia)
    useUserStore().isAuthenticated = true
    useUserStore().user = { id: 1 } as any
    const accounts = [{ id: 9, email: 'owner@example.test', status: 'active' }]
    vi.spyOn(api, 'get').mockResolvedValue({ code: 0, data: { items: [], members: {} } } as any)
    const list = vi.spyOn(batchLoginAPI, 'getAccounts').mockResolvedValue({ code: 0, data: { accounts } } as any)
    const mail = vi.spyOn(batchLoginAPI, 'getExternalEmails').mockResolvedValue({ code: 0, data: { emails: [] } } as any)
    vi.spyOn(batchLoginAPI, 'getExternalMailFetchAllStatus').mockResolvedValue({ code: 0, data: null } as any)
    vi.spyOn(smtpAccountsAPI, 'getAccounts').mockResolvedValue({ code: 0, data: { accounts: [] } } as any)
    vi.spyOn(mailboxTagsAPI, 'getBatchMailboxTags').mockResolvedValue({ code: 0, data: {} } as any)
    const path = '/user/mailboxes/external'
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path, component: HomePage }] })
    await router.push({ path, query: initial === 'trash' ? { folder: 'trash' } : {} })
    const wrapper = mount(HomePage, { shallow: true, props: { initialMailboxType: 'external' },
      global: { plugins: [pinia, router, i18n], stubs: {
        ThreeColumnLayout: false, ExternalMailboxList: false, MailboxList: false, MailboxCard: false, GroupSections, SpamMailPanel: true
      } }
    })
    try {
      await vi.advanceTimersByTimeAsync(150)
      await flushPromises()
      const row = '.mail-pane--left code[title="owner@example.test"]'
      if (initial === 'inbox') {
        expect(wrapper.get(row).text()).toBe(accounts[0].email)
        await wrapper.get(row).trigger('click')
        await vi.advanceTimersByTimeAsync(150)
        await router.push({ query: { folder: 'trash' } })
      }
      expect(wrapper.find('.mail-pane--left').exists()).toBe(false)
      list.mockClear()
      mail.mockClear()
      const returnToInbox = async () => {
        expect(list).not.toHaveBeenCalled()
        await router.push(path)
        await flushPromises()
        expect(wrapper.find(row).exists()).toBe(true)
        expect(list).toHaveBeenCalledTimes(1)
        if (initial === 'inbox') expect((wrapper.vm as any).$.setupState.selectedExternalMailboxId).toBe(9)
        list.mockClear()
      }
      await returnToInbox()
      await router.push({ query: { folder: 'trash' } })
      await router.push({ query: { folder: 'spam' } })
      await returnToInbox()
      await vi.advanceTimersByTimeAsync(150)
      expect(mail).not.toHaveBeenCalled()
    } finally { wrapper.unmount() }
  })

  it.each([
    ['system','spam'], ['system','trash'], ['hosted','spam'],
    ['hosted','trash'], ['external','spam'], ['external','trash']
  ] as const)('ignores inbox selection for %s %s and restores the inbox layout', async (type, folder) => {
    localStorage.setItem('token','folder-preview-session')
    vi.spyOn(document,'hidden','get').mockReturnValue(true)
    await setI18nLocale('zh-CN')
    const pinia=createPinia();setActivePinia(pinia)
    const user=useUserStore();user.isAuthenticated=true;user.user={ id: 1 } as any
    vi.spyOn(useMailboxStore(),'fetchMailboxes').mockResolvedValue({ success:true } as any)
    vi.spyOn(useMailStore(),'fetchUserEmails').mockResolvedValue({ success:true } as any)
    const empty={ code:0,data:{ emails:[],pagination:{total:0,total_pages:1} } }
    const spam=vi.spyOn(emailAPI,'getSpam').mockResolvedValue(empty as any)
    const trash=vi.spyOn(trashAPI,'getTrash').mockResolvedValue(empty as any)
    const read=vi.spyOn(emailAPI,'markAsRead').mockResolvedValue({code:0} as any)
    const detail={code:0,data:{id:55,content:'folder message',is_read:false,mailbox_type:type}}
    const inboxDetail=vi.spyOn(emailAPI,'getEmail').mockResolvedValue(detail as any)
    const trashDetail=vi.spyOn(trashAPI,'getTrashEmail').mockResolvedValue(detail as any)
    const router=createRouter({ history:createMemoryHistory(),routes:[{ path:'/:pathMatch(.*)*',component:{template:'<div />'} }] })
    await router.push('/')
    const wrapper=mount(HomePage,{ shallow:true,global:{plugins:[pinia,router,i18n],stubs:{
      ThreeColumnLayout:{ name:'ThreeColumnLayout',props:['hideLeft','mobilePanes','mobileActivePane'],template:'<div><slot name="middle" /><slot name="right" /></div>' },
      SpamMailPanel,
      EmailDetail:{name:'EmailDetail',props:['email'],template:'<section data-detail><slot name="actions" /></section>'}
    }} })
    try {
      await flushPromises()
      const page=(wrapper.vm as any).$.setupState
      page.mailboxType=type
      page.selectedMailboxId=7;page.selectedHostedMailboxId=8;page.selectedExternalMailboxId=9
      await flushPromises()
      await router.push({query:{folder}});await flushPromises()
      expect((folder==='trash'?trash:spam)).toHaveBeenLastCalledWith(
        expect.objectContaining({type,mailbox_id:undefined}),''
      )
      expect(page.mobilePanes.map((pane:any)=>pane.key)).toEqual(['middle','right'])
      expect(page.mobileActivePane).toBe('middle')
      expect(wrapper.findComponent({name:'ThreeColumnLayout'}).props('hideLeft')).toBe(true)
      await page.selectSpamEmail({id:55,mailbox_id:10,mailbox_type:type,is_read:false})
      await flushPromises()
      expect(useMailStore().selectedEmail).toMatchObject({id:55,content:'folder message',folder})
      if (folder==='trash') {
        expect(trashDetail).toHaveBeenCalledExactlyOnceWith(55,{type,mailbox_id:10},'')
        expect(inboxDetail).not.toHaveBeenCalled()
        expect(read).not.toHaveBeenCalled()
        expect(useMailStore().selectedEmail?.is_read).toBe(false)
        expect(wrapper.get('[data-detail]').findAll('button')).toHaveLength(0)
      } else {
        expect(read).toHaveBeenCalledExactlyOnceWith(55,type,'')
        expect(trashDetail).not.toHaveBeenCalled()
      }
      await router.push({query:{}});await flushPromises()
      expect(page.selectedMailboxId).toBe(7)
      expect(page.selectedHostedMailboxId).toBe(8)
      expect(page.selectedExternalMailboxId).toBe(9)
      expect(page.mobilePanes.map((pane:any)=>pane.key)).toEqual(['left','middle','right'])
    } finally {wrapper.unmount()}
  })
})

describe('manual inbox refresh', () => {
  it('collects the selected external mailbox once, refreshes its mail, and allows retry after failure', async () => {
    vi.useFakeTimers()
    localStorage.setItem('token', 'external-inbox-session')
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    await setI18nLocale('zh-CN')
    const pinia = createPinia()
    setActivePinia(pinia)
    const user = useUserStore()
    user.isAuthenticated = true
    user.user = { id: 1 } as any
    vi.spyOn(useMailboxStore(), 'fetchMailboxes').mockResolvedValue({ success: true } as any)
    vi.spyOn(useMailStore(), 'fetchUserEmails').mockResolvedValue({ success: true } as any)
    const query = vi.spyOn(batchLoginAPI, 'getExternalEmails').mockResolvedValue({
      code: 0, data: { emails: [{ id: 100, mailbox_id: 7 }], pagination: { total: 1 } }
    } as any)
    const history = vi.spyOn(batchLoginAPI, 'fetchAllExternalMailboxesOnline')
    let finish!: (value: any) => void
    const collect = vi.spyOn(batchLoginAPI, 'fetchExternalMailboxOnline')
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] })
    await router.push('/')
    const wrapper = mount(HomePage, { shallow: true, global: {
      plugins: [pinia, router, i18n],
      stubs: {
        ThreeColumnLayout: { template: '<div><slot name="middle" /></div>' },
        EmailList: { template: '<section><div data-region="title"><slot name="title-extra" /></div><div data-region="actions"><slot name="actions" /></div></section>' },
        EmailRefreshButton: false
      }
    } })
    try {
      await flushPromises()
      const page = (wrapper.vm as any).$.setupState
      page.mailboxType = 'external'
      await flushPromises()
      const button = wrapper.get('[data-region="title"] button[aria-label="立即刷新"]')
      expect(wrapper.get('[data-region="actions"]').text()).not.toContain('垃圾邮件')
      expect(button.text()).toBe('')
      await button.trigger('click')
      expect(showMessage).toHaveBeenCalledWith('请选择邮箱', 'warning')
      expect(collect).not.toHaveBeenCalled()
      expect(history).not.toHaveBeenCalled()
      page.selectedExternalMailboxId = 7
      await flushPromises()
      await button.trigger('click')
      await button.trigger('click')
      await page.fetchAllExternalEmailsOnline()
      expect(collect).toHaveBeenCalledExactlyOnceWith(7)
      expect(button.attributes('disabled')).toBeDefined()
      expect(button.attributes('aria-busy')).toBe('true')
      expect(page.fetchingExternalEmails).toBe(false)
      expect(history).not.toHaveBeenCalled()
      finish({ code: 0, message: '收取成功' })
      await flushPromises()
      await vi.advanceTimersByTimeAsync(150)
      await flushPromises()
      expect(query).toHaveBeenCalledExactlyOnceWith(1, 20, 7)
      expect(page.externalEmails).toEqual([{ id: 100, mailbox_id: 7 }])
      expect(button.attributes('disabled')).toBeUndefined()
      expect(button.attributes('aria-busy')).toBe('false')

      page.selectedExternalMailboxId = 8
      collect.mockResolvedValueOnce({ code: 1, message: '需要重新授权' } as any)
      await button.trigger('click')
      await flushPromises()
      expect(collect).toHaveBeenLastCalledWith(8)
      expect(showMessage).toHaveBeenCalledWith('需要重新授权', 'error')
      expect(button.attributes('disabled')).toBeUndefined()
      collect.mockResolvedValueOnce({ code: 0 } as any)
      query.mockResolvedValueOnce({
        code: 0, data: { emails: [{ id: 101, mailbox_id: 8 }], pagination: { total: 1 } }
      } as any)
      await button.trigger('click')
      await flushPromises()
      await vi.advanceTimersByTimeAsync(150)
      await flushPromises()
      expect(collect).toHaveBeenCalledTimes(3)
      expect(query).toHaveBeenLastCalledWith(1, 20, 8)
      expect(page.externalEmails).toEqual([{ id: 101, mailbox_id: 8 }])
      expect(button.attributes('disabled')).toBeUndefined()
      expect(history).not.toHaveBeenCalled()

      page.fetchingExternalEmails = true
      await flushPromises()
      await button.trigger('click')
      expect(collect).toHaveBeenCalledTimes(3)
      page.fetchingExternalEmails = false
      const loadAccounts = vi.fn()
      page.externalMailboxListRef = { loadAccounts }
      collect.mockResolvedValueOnce({ code: 1, message: 'NO User is authenticated but not connected.' } as any)
      await page.fetchExternalMailboxEmails()
      expect(showMessage).toHaveBeenCalledWith(expect.stringContaining('Outlook IMAP 未连接到邮箱'), 'error')
      expect(loadAccounts).toHaveBeenCalledOnce()
      const invoke = vi.fn()
      const failed = { message: '微软已授权，但 Outlook IMAP 未连接到邮箱。', failure_kind: 'mailbox' }
      const oauth = await import('@/services/desktopOAuthMailbox')
      const { default: proxy } = await import('@/api/mailboxProxy')
      vi.spyOn(proxy, 'getRuntimeProxy').mockResolvedValue({ code: 0, data: {} } as any)
      vi.spyOn(oauth, 'runDesktopOAuthMailboxAction').mockRejectedValue(failed)
      await expect(page.fetchOAuthMailboxOnceById(invoke, 8, {
        account: { id: 8, password: 'fixture' }, allowInteractiveReauth: true
      })).rejects.toBe(failed)
      expect(invoke).not.toHaveBeenCalled()
    } finally { wrapper.unmount() }
  })

  it.each(['system', 'hosted'] as const)('refreshes the current %s inbox without losing filters or the open mail', async (type) => {
    vi.useFakeTimers()
    localStorage.setItem('token', 'manual-refresh-session')
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    await setI18nLocale('zh-CN')
    const pinia = createPinia()
    setActivePinia(pinia)
    const user = useUserStore()
    user.isAuthenticated = true
    user.user = { id: 1 } as any
    const mail = useMailStore()
    vi.spyOn(useMailboxStore(), 'fetchMailboxes').mockResolvedValue({ success: true } as any)
    vi.spyOn(mail, 'fetchUserEmails').mockResolvedValue({ success: true } as any)
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] })
    await router.push('/')
    const wrapper = mount(HomePage, { shallow: true, global: {
      plugins: [pinia, router, i18n],
      stubs: {
        ThreeColumnLayout: { template: '<div><slot name="middle" /></div>' },
        EmailList: { template: '<section><slot name="title-extra" /></section>' },
        EmailRefreshButton: false
      }
    } })
    try {
      await flushPromises()
      const page = (wrapper.vm as any).$.setupState
      page.mailboxType = type
      mail.selectedEmail = { id: 99, mailbox_type: type, subject: 'Opened mail' } as any
      const selected = mail.selectedEmail
      let finish!: (value: any) => void
      const query = type === 'system'
        ? vi.spyOn(mail, 'fetchMailboxEmails')
        : vi.spyOn(emailAPI, 'getUserEmails')
      query.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      if (type === 'system') {
        page.selectedMailboxId = 7
        page.showOnlyUnread = true
        mail.currentPage = 3
        mail.searchKeyword = 'invoice'
      } else {
        page.selectedHostedMailboxId = 7
        page.showOnlyUnreadHosted = true
        page.hostedEmailPage = 3
        page.hostedSearchKeyword = 'invoice'
      }
      await flushPromises()
      const button = wrapper.get('button[aria-label="立即刷新"]')
      await button.trigger('click')
      expect(query).toHaveBeenCalledTimes(1)
      const params = { page: 3, page_size: 20, unread: true, search: 'invoice' }
      if (type === 'system') expect(query).toHaveBeenCalledWith(7, params, true)
      else expect(query).toHaveBeenCalledWith({ ...params, type: 'hosted', mailbox_id: 7 })
      expect(button.attributes('disabled')).toBeDefined()
      await button.trigger('click')
      expect(query).toHaveBeenCalledTimes(1)
      finish(type === 'system' ? { success: false } : { code: 1 })
      await flushPromises()
      await vi.advanceTimersByTimeAsync(1200)
      expect(button.attributes('disabled')).toBeUndefined()
      expect(mail.selectedEmail).toBe(selected)

      query.mockResolvedValueOnce(type === 'system' ? { success: true } : {
        code: 0, data: { emails: [{ id: 100 }], pagination: { page: 3, total: 41 } }
      })
      await button.trigger('click')
      await flushPromises()
      await vi.advanceTimersByTimeAsync(1200)
      expect(query).toHaveBeenCalledTimes(2)
      expect(button.attributes('disabled')).toBeUndefined()
      expect(mail.selectedEmail).toBe(selected)
      if (type === 'hosted') expect(page.hostedEmails).toEqual([{ id: 100, mailbox_type: 'hosted' }])
    } finally { wrapper.unmount() }
  })

})
