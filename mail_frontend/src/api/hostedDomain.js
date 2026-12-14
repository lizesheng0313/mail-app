import api from '@/services/api'

export const hostedDomainAPI = {
  listDomains: (params = {}) => api.get('/hosted-domains', { params }),
  listAllDomains: async () => {
    const items = []
    let page = 1
    let response
    do {
      response = await api.get('/hosted-domains', { params: { page, limit: 100 } })
      if (response.code !== 0) return response
      items.push(...(response.data?.items || []))
      page += 1
    } while (page <= Number(response.data?.pagination?.pages || 0))
    return { ...response, data: { ...response.data, items } }
  },
  getDomainDetail: (domainId) => api.get(`/hosted-domains/${domainId}`),
  createAdminQuickBindSession: (data) => api.post('/hosted-domains/admin-quick-bind-session', data),
  getSharedEarningsSummary: () =>
    api.get('/hosted-domains/shared-earnings/summary', { suppressErrorMessage: true }),
  createDomain: (data) => api.post('/hosted-domains', data, { timeout: 55000 }),
  dnsGrants: () => api.get('/hosted-dns-authorizations', { suppressErrorMessage: true }),
  saveDnsGrant: (provider, data) => api.put(`/hosted-dns-authorizations/${provider}`, data, { suppressErrorMessage: true }),
  revokeDnsGrant: (provider) => api.delete(`/hosted-dns-authorizations/${provider}`, { suppressErrorMessage: true }),
  updateDomain: (domainId, data) => api.put(`/hosted-domains/${domainId}`, data),
  deleteDomain: (domainId) => api.delete(`/hosted-domains/${domainId}`),
  transferToAdmin: (data) => api.post('/hosted-domains/transfer-to-admin', data),
  refreshDns: (domainId) => api.post(`/hosted-domains/${domainId}/refresh-dns`),
  autoDns: (domainId, data, signal) => api.post(`/hosted-domains/${domainId}/auto-dns`, data,
    { signal, timeout: 55000, suppressErrorMessage: true }),
  diagnoseDns: (domainId) => api.post(`/hosted-domains/${domainId}/diagnose-dns`, {}, { timeout: 45000, suppressErrorMessage: true }),
  createMailbox: (domainId, data) => api.post(`/hosted-domains/${domainId}/mailboxes`, data),
  updateMailbox: (domainId, mailboxId, data) =>
    api.put(`/hosted-domains/${domainId}/mailboxes/${mailboxId}`, data),
  deleteMailbox: (domainId, mailboxId) =>
    api.delete(`/hosted-domains/${domainId}/mailboxes/${mailboxId}`)
}

export default hostedDomainAPI
