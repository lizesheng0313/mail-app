import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  isAuthenticated: true,
  getMyShareBatches: vi.fn(),
  deleteShare: vi.fn(),
  deleteShareBatches: vi.fn(),
  updateBatchNote: vi.fn(),
  updateLinkNote: vi.fn(),
  writeText: vi.fn()
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string, params?: { count?: number }) => params?.count !== undefined ? `${key}:${params.count}` : key }) }))
vi.mock('@/stores/user', () => ({ useUserStore: () => mocks }))
vi.mock('@/services/api', () => ({ isTauri: () => false }))
vi.mock('@/utils/message', () => ({ showMessage: vi.fn() }))
vi.mock('@/api/mailboxShare', () => ({ mailboxShareAPI: mocks }))

import ShareLinksPage from './index.vue'
import AdminDataTable from '@/components/AdminDataTable/index.vue'
import AdminPagination from '@/components/AdminPagination/index.vue'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import HoverTooltip from '@/components/HoverTooltip/index.vue'

const link = {
  id: 42, mailbox_emails: ['sample@example.com'], mailbox_ids: '1', status: 'active',
  expire_mode: 'permanent', expire_at: null, open_count: 2,
  last_opened_at: '2026-09-28T11:30:00', share_url: '/share/example-token'
}
const batch = {
  ...link, batch_key: 'a'.repeat(32), batch_title: '客户交付第一批',
  link_count: 1, active_count: 1, awaiting_count: 0, shares: [link]
}
const response = (batches: any[], total = batches.length) => ({ code: 0, data: { batches: structuredClone(batches), pagination: { total } } })
const mountPage = () => mount(ShareLinksPage, { global: { stubs: {
  Teleport: true,
  Dialog: { props: ['open'], template: '<div v-if="open" role="dialog"><slot /></div>' },
  DialogPanel: { template: '<div><slot /></div>' },
  DialogTitle: { template: '<h2><slot /></h2>' }
} } })

describe('share creation batches', () => {
  beforeEach(() => {
    mocks.isAuthenticated = true
    mocks.getMyShareBatches.mockReset()
    mocks.deleteShare.mockReset()
    mocks.deleteShareBatches.mockReset()
    mocks.updateBatchNote.mockReset()
    mocks.updateLinkNote.mockReset()
    mocks.writeText.mockReset().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: mocks.writeText } })
  })

  it('shows one row per creation batch and confirms deletion of the entire batch', async () => {
    mocks.getMyShareBatches.mockResolvedValueOnce(response([batch])).mockResolvedValueOnce(response([]))
    mocks.deleteShareBatches.mockResolvedValue({ code: 0 })
    const nativeConfirm = vi.spyOn(window, 'confirm')
    const wrapper = mountPage()
    await flushPromises()
    expect(mocks.getMyShareBatches).toHaveBeenCalledWith(1, 20, false, '')
    expect(wrapper.findComponent(AdminDataTable).exists()).toBe(true)
    expect(wrapper.get('thead').findAll('th')).toHaveLength(8)
    expect(wrapper.get('thead').text()).not.toContain('shareMailbox.openCountColumn')
    expect(wrapper.get('tbody').findAll('tr')).toHaveLength(1)
    expect(wrapper.text()).toContain('客户交付第一批')
    expect(wrapper.get('tbody tr').findAll('td')[3].text()).toBe('1')
    const row = wrapper.get('tbody tr')
    const actions = row.findAll('td').at(-1)!
    expect(actions.findAll('button')).toHaveLength(3)
    expect(row.findAll('button').every(button => actions.element.contains(button.element))).toBe(true)
    await wrapper.get('button[aria-label="shareMailbox.deleteBatch"]').trigger('click')
    const dialog = wrapper.getComponent(ConfirmDialog)
    expect(dialog.props('visible')).toBe(true)
    expect(dialog.props('message')).toBe('shareMailbox.deleteBatchesConfirm:1')
    dialog.vm.$emit('confirm')
    await flushPromises()
    expect(nativeConfirm).not.toHaveBeenCalled()
    expect(mocks.deleteShareBatches).toHaveBeenCalledWith([batch.batch_key], false)
    expect(mocks.deleteShare).not.toHaveBeenCalled()
    wrapper.unmount()
    nativeConfirm.mockRestore()
  })

  it('loads and paginates batches with the guest ownership flag', async () => {
    mocks.isAuthenticated = false
    mocks.getMyShareBatches.mockResolvedValue(response([batch], 21))
    const wrapper = mountPage()
    await flushPromises()
    expect(mocks.getMyShareBatches).toHaveBeenCalledWith(1, 20, true, '')
    expect(wrapper.getComponent(AdminPagination).props('totalPages')).toBe(2)
    wrapper.getComponent(AdminPagination).vm.$emit('page-change', 2)
    await flushPromises()
    expect(mocks.getMyShareBatches).toHaveBeenLastCalledWith(2, 20, true, '')
    wrapper.unmount()
  })

  it('shows and copies every link in batch order, including expired links', async () => {
    const shares = [{ ...link, open_count: 0, link_note: '仅管理者可见' }, { ...link, id: 43, open_count: 2, status: 'expired', share_url: '/share/expired' }, { ...link, id: 44, open_count: 7, share_url: '/share/third' }]
    mocks.getMyShareBatches.mockResolvedValue(response([{ ...batch, link_count: 3, active_count: 2, open_count: 9, shares }]))
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
    const preview = wrapper.get('[role="dialog"]')
    expect(preview.findAll('input[readonly]')).toHaveLength(3)
    expect(preview.findAll('output').map(counter => counter.text())).toEqual(['0', '2', '7'])
    expect(preview.get('output[aria-label="shareMailbox.openCountColumn 3"]').text()).toBe('7')
    expect(preview.findAll('button[aria-label="shareMailbox.deleteRecord"]')).toHaveLength(3)
    expect(preview.find('button[aria-label="shareMailbox.revoke"]').exists()).toBe(false)
    expect(preview.findAll('a').map((anchor) => anchor.attributes('href'))).toEqual([
      `${window.location.origin}/share/example-token`, `${window.location.origin}/share/expired`, `${window.location.origin}/share/third`
    ])
    const perLinkCopies = preview.findAll('button[aria-label="shareMailbox.copyLink"]')
    expect(perLinkCopies).toHaveLength(3)
    await perLinkCopies[1].trigger('click')
    expect(mocks.writeText).toHaveBeenLastCalledWith(`${window.location.origin}/share/expired`)
    await preview.findAll('button').find((button) => button.text() === 'shareMailbox.copyBatchCount:3')!.trigger('click')
    expect(mocks.writeText).toHaveBeenCalledWith(`${window.location.origin}/share/example-token\n${window.location.origin}/share/expired\n${window.location.origin}/share/third`)
    wrapper.unmount()
  })

  it.each(['web', 'miniapp'])('keeps all-expired %s batches viewable and batch-copyable', async (source) => {
    const shares = [
      { ...link, id: 42, status: 'expired', share_url: '/share/expired-one' },
      { ...link, id: 43, status: 'active', expire_at: '2020-01-01T00:00:00', share_url: '/share/expired-two' }
    ].map((share, index) => source === 'miniapp' ? { ...share, share_url: null, miniapp_path: `/pages/shared-mailbox/index?token=expired-${index + 1}` } : share)
    mocks.getMyShareBatches.mockResolvedValue(response([{ ...batch, link_count: 2, active_count: 0, shares }]))
    const wrapper = mountPage()
    try {
      await flushPromises()
      expect(wrapper.get('tbody').text()).toContain('shareMailbox.expired')
      await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
      const dialog = wrapper.get('[role="dialog"]')
      expect(dialog.findAll('input[readonly]')).toHaveLength(2)
      expect(dialog.findAll('.share-row-status').every(row => row.text().includes('shareMailbox.expired'))).toBe(true)
      expect(dialog.findAll('a[aria-label="shareMailbox.openLink"]')).toHaveLength(source === 'web' ? 2 : 0)
      expect(dialog.findAll(`button[aria-label="shareMailbox.${source === 'web' ? 'copyLink' : 'copyPath'}"]`)).toHaveLength(2)
      const copy = dialog.findAll('button').find(button => button.text() === 'shareMailbox.copyBatchCount:2')!
      expect(copy.attributes('disabled')).toBeUndefined()
      await copy.trigger('click')
      expect(mocks.writeText).toHaveBeenLastCalledWith(shares.map(share => share.miniapp_path || `${window.location.origin}${share.share_url}`).join('\n'))
    } finally { wrapper.unmount() }
  })

  it('copies Mini Program paths and keeps separate batches with the same title', async () => {
    const wx = { ...link, share_url: null, miniapp_path: '/pages/shared-mailbox/index?token=wx' }
    mocks.getMyShareBatches.mockResolvedValue(response([batch, { ...batch, batch_key: 'b'.repeat(32), miniapp_path: wx.miniapp_path, shares: [wx] }]))
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.get('tbody').findAll('tr')).toHaveLength(2)
    expect(wrapper.get('tbody').findAll('button[aria-label="shareMailbox.copyActiveLinks"]')).toHaveLength(0)
    await wrapper.findAll('button[aria-label="shareMailbox.viewBatchLinks"]')[1].trigger('click')
    await wrapper.get('[role="dialog"]').findAll('button').find(button => button.text() === 'shareMailbox.copyBatchCount:1')!.trigger('click')
    expect(mocks.writeText).toHaveBeenCalledWith(wx.miniapp_path)
    wrapper.unmount()
  })

  it('shows the open-link tooltip on hover and keyboard focus while preserving the link', async () => {
    mocks.getMyShareBatches.mockResolvedValue(response([batch]))
    const wrapper = mountPage()
    try {
      await flushPromises()
      await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
      const anchor = wrapper.get('a[aria-label="shareMailbox.openLink"]')
      expect(anchor.attributes('href')).toBe(`${window.location.origin}/share/example-token`)
      expect(anchor.attributes('target')).toBe('_blank')
      expect(anchor.attributes('title')).toBeUndefined()
      const trigger = wrapper.findAllComponents(HoverTooltip).find(tip => tip.props('text') === 'shareMailbox.openLink')!.get('div')
      expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
      await trigger.trigger('mouseenter')
      await flushPromises()
      expect(wrapper.get('[role="tooltip"]').text()).toBe('shareMailbox.openLink')
      await trigger.trigger('mouseleave')
      expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
      await anchor.trigger('focusin')
      await flushPromises()
      expect(wrapper.get('[role="tooltip"]').text()).toBe('shareMailbox.openLink')
      await anchor.trigger('focusout')
      expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
    } finally { wrapper.unmount() }
  })

  it('deletes one link and returns to the remaining links in that batch', async () => {
    const second = { ...link, id: 43, share_url: '/share/second' }
    mocks.getMyShareBatches.mockResolvedValueOnce(response([{ ...batch, link_count: 2, active_count: 2, shares: [link, second] }])).mockResolvedValueOnce(response([{ ...batch, shares: [second] }]))
    mocks.deleteShare.mockResolvedValue({ code: 0 })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
    await wrapper.findAll('button[aria-label="shareMailbox.deleteRecord"]')[0].trigger('click')
    const confirmation = wrapper.getComponent(ConfirmDialog)
    expect(confirmation.props('title')).toBe('shareMailbox.deleteRecord')
    expect(confirmation.props('message')).toBe('shareMailbox.deleteRecordConfirm')
    confirmation.vm.$emit('confirm')
    await flushPromises()
    expect(mocks.deleteShare).toHaveBeenCalledWith(42, false)
    expect(mocks.deleteShareBatches).not.toHaveBeenCalled()
    expect(wrapper.get('[role="dialog"]').findAll('input[readonly]')).toHaveLength(1)
    expect((wrapper.get('input[readonly]').element as HTMLInputElement).value).toContain('/share/second')
    wrapper.unmount()
  })

  it('searches titles and mailboxes and deletes multiple complete batches', async () => {
    const second = { ...batch, batch_key: 'b'.repeat(32), link_count: 100 }
    mocks.getMyShareBatches.mockResolvedValue(response([batch, second]))
    mocks.deleteShareBatches.mockResolvedValue({ code: 0 })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('input[type="search"]').setValue(' 客户交付 ')
    await wrapper.findAll('button').find((button) => button.text() === 'shareMailbox.search')!.trigger('click')
    await flushPromises()
    expect(mocks.getMyShareBatches).toHaveBeenLastCalledWith(1, 20, false, '客户交付')
    await wrapper.get('input[aria-label="shareMailbox.selectBatchPage"]').setValue(true)
    await wrapper.findAll('button').find((button) => button.text() === 'shareMailbox.batchDelete')!.trigger('click')
    wrapper.getComponent(ConfirmDialog).vm.$emit('confirm')
    await flushPromises()
    expect(mocks.deleteShareBatches).toHaveBeenCalledWith([batch.batch_key, second.batch_key], false)
    wrapper.unmount()
  })

  it('edits notes independently and keeps only the creation time in details', async () => {
    mocks.isAuthenticated = false
    mocks.getMyShareBatches.mockResolvedValue(response([{ ...batch, created_at: '2026-10-25T12:30:00', link_count: 2, shares: [link, { ...link, id: 43 }] }]))
    mocks.updateBatchNote.mockResolvedValue({ code: 0, data: { batch_title: '第二批交付' } })
    mocks.updateLinkNote.mockResolvedValue({ code: 0, data: { link_note: '已发给小李' } })
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.get('tbody').text()).not.toContain('shareMailbox.lastOpened')
    await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('12:30')
    expect(dialog.text()).not.toContain('shareMailbox.lastOpened')
    await dialog.get('button[aria-label="shareMailbox.editNote · shareMailbox.batchNote"]').trigger('click')
    await dialog.get('textarea[aria-label="shareMailbox.batchNote"]').setValue(' 第二批交付 ')
    await dialog.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.updateBatchNote).toHaveBeenCalledWith(batch.batch_key, '第二批交付', true)
    expect(wrapper.get('tbody').text()).toContain('第二批交付')
    expect(dialog.text()).toContain('第二批交付')
    await dialog.findAll('button[aria-label="shareMailbox.addNote · shareMailbox.linkNote"]')[0].trigger('click')
    await dialog.get('textarea[aria-label="shareMailbox.linkNote"]').setValue(' 已发给小李 ')
    await dialog.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.updateLinkNote).toHaveBeenCalledWith(42, '已发给小李', true)
    expect(dialog.text()).toContain('已发给小李')
    expect(dialog.findAll('button[aria-label="shareMailbox.addNote · shareMailbox.linkNote"]')).toHaveLength(1)
    expect(dialog.findAll('input[readonly]')).toHaveLength(2)
    wrapper.unmount()
  })

  it('preserves a failed note draft for retry and allows cancelling without saving', async () => {
    mocks.getMyShareBatches.mockResolvedValue(response([batch]))
    mocks.updateLinkNote.mockRejectedValueOnce(new Error('保存失败')).mockResolvedValueOnce({ code: 0, data: { link_note: '客户甲' } })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
    const dialog = wrapper.get('[role="dialog"]')
    await dialog.get('button[aria-label="shareMailbox.addNote · shareMailbox.linkNote"]').trigger('click')
    await dialog.get('textarea[aria-label="shareMailbox.linkNote"]').setValue('客户甲')
    await dialog.get('form').trigger('submit')
    await flushPromises()
    expect(dialog.get('[role="alert"]').text()).toBe('保存失败')
    expect((dialog.get('textarea[aria-label="shareMailbox.linkNote"]').element as HTMLTextAreaElement).value).toBe('客户甲')
    await dialog.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.updateLinkNote).toHaveBeenCalledTimes(2)
    await dialog.get('button[aria-label="shareMailbox.editNote · shareMailbox.linkNote"]').trigger('click')
    await dialog.get('textarea[aria-label="shareMailbox.linkNote"]').setValue('放弃修改')
    await dialog.get('form').findAll('button').find((button) => button.text() === 'common.cancel')!.trigger('click')
    expect(dialog.text()).toContain('客户甲')
    expect(dialog.text()).not.toContain('放弃修改')
    expect(mocks.updateLinkNote).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('keeps mailbox viewing in the main list without repeating it inside link details', async () => {
    const mailboxes = ['first@example.com', 'second@example.com']
    mocks.getMyShareBatches.mockResolvedValue(response([{ ...batch, mailbox_emails: mailboxes, link_count: 2, shares: [
      { ...link, mailbox_emails: mailboxes },
      { ...link, id: 43, mailbox_emails: [mailboxes[1]] }
    ] }]))
    const wrapper = mountPage()
    try {
      await flushPromises()
      expect(wrapper.get('tbody').findAll('button[aria-label="shareMailbox.batchMailboxes"]')).toHaveLength(1)
      expect(wrapper.get('tbody').find('button[aria-label="shareMailbox.copyActiveLinks"]').exists()).toBe(false)
      await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
      const dialog = wrapper.get('[role="dialog"]')
      expect(dialog.find('button[aria-label="shareMailbox.linkMailboxes"]').exists()).toBe(false)
      expect(dialog.find('button[aria-label="shareMailbox.batchMailboxes"]').exists()).toBe(false)
      expect(dialog.findAll('button[aria-label="shareMailbox.copyLink"]')).toHaveLength(2)
    } finally { wrapper.unmount() }
  })

  it.each([10, 50])('opens %i mailboxes separately from the link list', async (count) => {
    const mailboxes = Array.from({ length: count }, (_, index) => `mailbox${index + 1}@example.com`)
    mocks.getMyShareBatches.mockResolvedValue(response([{ ...batch,
      mailbox_emails: mailboxes, mailbox_ids: mailboxes.map((_, index) => index + 1).join(','),
      link_count: 2, shares: [{ ...link, mailbox_emails: mailboxes }, { ...link, id: 43, mailbox_emails: mailboxes }]
    }]))
    const wrapper = mountPage()
    try {
      await flushPromises()
      await wrapper.get('tbody button[aria-label="shareMailbox.batchMailboxes"]').trigger('click')
      expect(wrapper.findAll('[role="dialog"]')).toHaveLength(1)
      const list = wrapper.get('[role="dialog"]')
      expect(list.find('input[readonly]').exists()).toBe(false)
      expect(list.findAll('li p:first-child').map(item => item.text())).toEqual(mailboxes)
      await list.get('input[type="search"]').setValue(mailboxes[count - 1].toUpperCase())
      expect(list.findAll('li p:first-child').map(item => item.text())).toEqual([mailboxes[count - 1]])
      await list.get('input[type="search"]').setValue('absent@example.com')
      expect(list.text()).toContain('shareMailbox.noMatchingMailboxes')
      await list.get('button[aria-label="common.close"]').trigger('click')
      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      expect(mocks.getMyShareBatches).toHaveBeenCalledTimes(1)
    } finally { wrapper.unmount() }
  })

  it('explains unavailable original addresses instead of treating IDs as emails', async () => {
    const ids = Array.from({ length: 50 }, (_, index) => 2682 + index)
    mocks.getMyShareBatches.mockResolvedValue(response([{ ...batch, mailbox_emails: [], mailbox_ids: ids.join(',') }]))
    const wrapper = mountPage()
    try {
      await flushPromises()
      await wrapper.get('tbody button[aria-label="shareMailbox.batchMailboxes"]').trigger('click')
      const list = wrapper.get('[role="dialog"]')
      expect(list.findAll('li')).toHaveLength(0)
      expect(list.get('[role="status"]').text()).toBe('shareMailbox.unavailableMailboxHint:50')
      expect(list.text()).toContain('shareMailbox.unavailableMailboxAddress')
      expect(list.text()).not.toContain('#2682')
    } finally { wrapper.unmount() }
  })

  it('opens mailboxes directly from the batch row and retains saved addresses for removed mailboxes', async () => {
    mocks.getMyShareBatches.mockResolvedValue(response([{ ...batch, mailboxes: [{ id: 1, email: 'saved@example.com', available: false }] }]))
    const wrapper = mountPage()
    try {
      await flushPromises()
      expect(wrapper.get('tbody').text()).not.toContain('saved@example.com')
      await wrapper.get('tbody button[aria-label="shareMailbox.batchMailboxes"]').trigger('click')
      expect(wrapper.get('[role="dialog"] h2').text()).toBe('shareMailbox.mailboxListTitle')
      expect(wrapper.get('[role="dialog"]').text()).toContain('saved@example.com')
      expect(wrapper.get('[role="dialog"]').text()).toContain('shareMailbox.mailboxRemoved')
      await wrapper.get('[role="dialog"] button[aria-label="common.close"]').trigger('click')
      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    } finally { wrapper.unmount() }
  })

  it('uses share details as the unnamed title and shows each link creation source in the table', async () => {
    const wx = { ...link, id: 43, share_url: null, miniapp_path: '/pages/shared-mailbox/index?token=wx' }
    mocks.getMyShareBatches.mockResolvedValue(response([{ ...batch, batch_title: '', batch_key: 'legacy-42', created_at: '2026-10-25T12:30:00', link_count: 2, shares: [link, wx] }]))
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.get('tbody').text()).toContain('shareMailbox.untitledBatch')
    expect(wrapper.get('tbody').text()).not.toContain('shareMailbox.legacyShare')
    await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
    const dialog = wrapper.get('[role="dialog"]')
    const header = dialog.get('header')
    expect(header.text()).toContain('shareMailbox.untitledBatch')
    expect(header.text()).toContain('shareMailbox.createdAtColumn')
    expect(header.text()).toContain('12:30')
    expect(header.text()).not.toMatch(/miniappShare|webShare|batchLinkCount|linkMailboxCount|lastOpened/)
    expect(header.find('button[aria-label="shareMailbox.batchMailboxes"]').exists()).toBe(false)
    expect(dialog.findAll('.share-row-source').map(source => source.text())).toEqual([
      'shareMailbox.sourceColumnshareMailbox.webShare',
      'shareMailbox.sourceColumnshareMailbox.miniappShare'
    ])
    wrapper.unmount()
  })

  it('paginates batch links, keeps absolute row labels, edits the correct link and copies the whole batch', async () => {
    const shares = Array.from({ length: 21 }, (_, index) => ({ ...link, id: 42 + index, share_url: `/share/token-${index + 1}`, status: index === 4 ? 'expired' : 'active' }))
    mocks.getMyShareBatches.mockResolvedValue(response([{ ...batch, link_count: 21, active_count: 20, shares }]))
    mocks.updateLinkNote.mockResolvedValue({ code: 0, data: { link_note: '第十一条备注' } })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
    const dialog = wrapper.get('[role="dialog"]')
    const pagination = dialog.getComponent(AdminPagination)
    expect(pagination.props()).toMatchObject({ currentPage: 1, totalPages: 3, total: 21, pageSize: 10 })
    expect(dialog.findAll('input[readonly]')).toHaveLength(10)
    pagination.vm.$emit('page-change', 2)
    await flushPromises()
    expect(dialog.findAll('input[readonly]')).toHaveLength(10)
    expect(dialog.findAll('.share-row-number').map(number => number.text())).toEqual(['11', '12', '13', '14', '15', '16', '17', '18', '19', '20'])
    expect(dialog.get('input[aria-label="shareMailbox.linkAddress 11"]').attributes('title')).toContain('/share/token-11')
    await dialog.findAll('button[aria-label="shareMailbox.addNote · shareMailbox.linkNote"]')[0].trigger('click')
    await dialog.get('textarea').setValue('第十一条备注')
    await dialog.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.updateLinkNote).toHaveBeenCalledWith(52, '第十一条备注', false)
    await dialog.findAll('button').find(button => button.text() === 'shareMailbox.copyBatchCount:21')!.trigger('click')
    expect(mocks.writeText).toHaveBeenCalledWith(shares.map(share => `${window.location.origin}${share.share_url}`).join('\n'))
    pagination.vm.$emit('page-change', 3)
    await flushPromises()
    expect(dialog.findAll('input[readonly]')).toHaveLength(1)
    expect(dialog.get('.share-row-number').text()).toBe('21')
    await dialog.get('button[aria-label="common.close"]').trigger('click')
    await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
    expect(wrapper.get('[role="dialog"]').getComponent(AdminPagination).props('currentPage')).toBe(1)
    wrapper.unmount()
  })

  it('returns to a valid detail page after deleting the last link on the last page', async () => {
    const shares = Array.from({ length: 11 }, (_, index) => ({ ...link, id: 42 + index, share_url: `/share/token-${index + 1}` }))
    mocks.getMyShareBatches.mockResolvedValueOnce(response([{ ...batch, link_count: 11, shares }]))
      .mockResolvedValueOnce(response([{ ...batch, link_count: 10, shares: shares.slice(0, 10) }]))
    mocks.deleteShare.mockResolvedValue({ code: 0 })
    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('button[aria-label="shareMailbox.viewBatchLinks"]').trigger('click')
    wrapper.get('[role="dialog"]').getComponent(AdminPagination).vm.$emit('page-change', 2)
    await flushPromises()
    await wrapper.get('[role="dialog"] button[aria-label="shareMailbox.deleteRecord"]').trigger('click')
    wrapper.getComponent(ConfirmDialog).vm.$emit('confirm')
    await flushPromises()
    expect(mocks.deleteShare).toHaveBeenCalledWith(52, false)
    const restored = wrapper.get('[role="dialog"]')
    expect(restored.getComponent(AdminPagination).props()).toMatchObject({ currentPage: 1, totalPages: 1, total: 10 })
    expect(restored.findAll('input[readonly]')).toHaveLength(10)
    expect(restored.get('.share-row-number').text()).toBe('01')
    wrapper.unmount()
  })
})
