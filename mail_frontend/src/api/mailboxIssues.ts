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
  list: (admin = false, page = 1) => api.get(`${admin ? '/admin' : ''}/mailbox-issue-reports`, { ...silent, params: { page } }) as Promise<any>,
  detail: (id: number, admin = false) => api.get(`${admin ? '/admin' : ''}/mailbox-issue-reports/${id}`, silent) as Promise<any>,
  image: (id: string, admin = false) => api.get<Blob, Blob>(`${admin ? '/admin' : ''}/mailbox-issue-reports/images/${id}`, { ...silent, responseType: 'blob' }),
}
