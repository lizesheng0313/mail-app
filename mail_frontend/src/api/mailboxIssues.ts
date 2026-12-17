import api from '@/services/api'
import type { AxiosRequestConfig } from 'axios'
const silent: AxiosRequestConfig & { suppressErrorMessage: boolean } = { suppressErrorMessage: true }

export const mailboxIssues = {
  create: (payload: Record<string, any>, files: File[]) => {
    const form = new FormData()
    form.append('payload', JSON.stringify(payload))
    for (const file of files) form.append('images', file)
    return api.post('/mailbox-issue-reports', form, { ...silent, headers: { 'Content-Type': undefined } }) as Promise<any>
  },
  list: (admin = false, page = 1, status = '') => api.get(`${admin ? '/admin' : ''}/mailbox-issue-reports`, { ...silent, params: { page, ...(status ? { status } : {}) } }) as Promise<any>,
  detail: (id: number, admin = false) => api.get(`${admin ? '/admin' : ''}/mailbox-issue-reports/${id}`, silent) as Promise<any>,
  update: (id: number, payload: Record<string, any>, admin = false) => admin
    ? api.patch(`/admin/mailbox-issue-reports/${id}`, payload, silent) as Promise<any>
    : api.post(`/mailbox-issue-reports/${id}/messages`, payload, silent) as Promise<any>,
  image: (id: string, admin = false) => api.get<Blob, Blob>(`${admin ? '/admin' : ''}/mailbox-issue-reports/images/${id}`, { ...silent, responseType: 'blob' }),
}
