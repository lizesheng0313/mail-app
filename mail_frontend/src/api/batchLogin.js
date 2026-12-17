/**
 * 批量登录API接口
 */

import api from '@/services/api'
import { collectMailbox } from '@/services/mailboxCollection'
import { isAndroidApp } from '@/services/clientPlatform'

export const batchLoginAPI = {
  // 添加邮箱账号
  addAccount: (accountData, requestConfig = {}) =>
    api.post('/unified-emails/external-mailboxes', accountData, requestConfig),

  // 使用国内服务端线路验证 189 邮箱，不保存账号
  verifyExternalMailboxOnline: (accountData, requestConfig = {}) =>
    api.post('/unified-emails/external-mailboxes/verify-online', accountData, requestConfig),

  // 获取邮箱账号列表
  getAccounts: (page = 1, pageSize = 20, requestConfig = {}) => {
    const { search, group_id, ...restConfig } = requestConfig
    return api.get('/unified-emails/external-mailboxes', {
      params: {
        page,
        page_size: pageSize,
        ...(group_id != null ? { group_id } : {}),
        ...(search ? { search } : {})
      },
      ...restConfig
    })
  },

  // 获取全部邮箱账号（自动翻页）
  getAllAccounts: async (pageSize = 100, requestConfig = {}) => {
    const accounts = []
    let page = 1
    let totalPages = 1

    while (page <= totalPages) {
      const response = await batchLoginAPI.getAccounts(page, pageSize, requestConfig)
      if (response.code !== 0) {
        return response
      }

      const data = response.data || {}
      const list = Array.isArray(data) ? data : data.accounts || []
      accounts.push(...list)

      const pagination = Array.isArray(data) ? null : data.pagination
      if (pagination?.total_pages) {
        totalPages = Number(pagination.total_pages || 1)
      } else if (list.length < pageSize) {
        totalPages = page
      } else {
        totalPages = page + 1
      }

      page += 1
    }

    return {
      code: 0,
      message: '获取成功',
      data: {
        accounts
      }
    }
  },

  // 导出全部邮箱账号
  exportAccounts: (requestConfig = {}) =>
    api.get('/unified-emails/external-mailboxes/export', requestConfig),

  // 批量登录
  batchLogin: (accountIds = []) =>
    api.post('/batch-login/login', { account_ids: accountIds }),

  // 获取外部邮件列表（统一接口）
  // mailboxId 可选，传入则获取该邮箱的邮件，不传则获取所有外部邮件
  /** @param {number | null} mailboxId */
  getExternalEmails: (page = 1, pageSize = 20, mailboxId = null) => {
    const params = { page, page_size: pageSize }
    if (mailboxId) {
      params.mailbox_id = mailboxId
    }
    return api.get('/unified-emails/external-emails', { params, timeout: 15000 })
  },

  // 服务端在线收取全部外部邮箱
  fetchAllExternalMailboxesOnline: () =>
    isAndroidApp()
      ? import('@/services/mobileMailSync').then(service => service.fetchAllMobileMailboxes())
      : api.post('/unified-emails/external-mailboxes/fetch-all'),

  // 停止服务端全历史收取任务
  cancelExternalMailFetchAll: () =>
    isAndroidApp()
      ? import('@/services/mobileMailSync').then(service => { service.cancelMobileCollection(); return { code: 0 } })
      : api.post('/unified-emails/external-mailboxes/fetch-all/cancel'),

  // 获取服务端全历史收取任务状态
  getExternalMailFetchAllStatus: () =>
    isAndroidApp()
      ? import('@/services/mobileMailSync').then(service => service.mobileCollectionStatus())
      : api.get('/unified-emails/external-mailboxes/fetch-all/status', { timeout: 15000 }),

  // 服务端在线收取单个外部邮箱
  fetchExternalMailboxOnline: (mailboxId, requestConfig = {}) =>
    isAndroidApp()
      ? import('@/services/mobileMailSync').then(service => service.fetchMobileMailbox(mailboxId))
      : collectMailbox(mailboxId, 'relay', () =>
      api.post(`/unified-emails/external-mailboxes/${mailboxId}/fetch`, {}, requestConfig)),

  // 记录桌面端账号是否固定使用国内服务端收信
  updateExternalMailboxRelayFetchMode: (mailboxId, enabled) =>
    api.post(
      `/unified-emails/external-mailboxes/${mailboxId}/relay-fetch-mode`,
      { enabled },
      { suppressErrorMessage: true }
    ),

  // 获取统计信息
  getStats: () =>
    api.get('/batch-login/stats'),

  // 删除邮箱账号
  deleteAccount: (accountId) =>
    api.delete(`/unified-emails/mailboxes/${accountId}`, { params: { type: 'external' } }),

  // 更新邮箱状态（桌面端收取后调用）
  /** @param {number} mailboxId @param {string} status @param {string|null} [errorMessage] */
  updateMailboxStatus: (mailboxId, status, errorMessage = null) =>
    api.post('/unified-emails/external-emails/update-status', {
      mailbox_id: mailboxId,
      status,
      error_message: errorMessage
    }),

  // ========== OAuth2 相关 ==========

  // 批量导入 OAuth2 账号（桌面端可先本地刷新 token，再交给后端入库）
  /** @returns {Promise<{ code: number, message?: string, data?: { results: any[] }, results?: any[] }>} */
  batchImportOAuth2: (accounts) =>
    api.post('/oauth2/batch-import', { accounts }),

  // 获取支持的 OAuth2 平台列表
  getOAuth2Providers: () =>
    api.get('/oauth2/providers'),

  /**
   * @param {string} provider
   * @param {boolean} [isDesktop]
   * @param {string|null} [email]
   * @param {string} [protocol]
   * @returns {Promise<{ code: number, data?: { auth_url?: string, message?: string }, auth_url?: string, message?: string }>}
   */
  getOAuth2AuthUrl: (provider, isDesktop = false, email = null, protocol = 'imap') => {
    const params = { is_desktop: isDesktop }
    if (protocol === 'graph') params.protocol = 'graph'
    if (isAndroidApp()) params.is_mobile = true
    if (email) {
      params.email = email
    }
    return api.get(`/oauth2/${provider}/auth-url`, { params })
  },

  // 手动刷新 OAuth2 token
  refreshOAuth2Token: (mailboxId, requestConfig = {}) =>
    api.post(`/oauth2/mailboxes/${mailboxId}/refresh`, null, requestConfig),

  // 获取 OAuth2 access_token（桌面端本地 IMAP XOAUTH2 用）
  getOAuth2AccessToken: (mailboxId, requestConfig = {}) =>
    api.post(`/oauth2/mailboxes/${mailboxId}/access-token`, null, requestConfig),
}

export default batchLoginAPI
