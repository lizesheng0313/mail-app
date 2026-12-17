import type { AxiosRequestConfig } from 'axios'
import type { ApiResponse } from '@/types'
import api from '@/services/api'
import type { AddressSource, MailboxRef } from '../MailboxPicker/api'

export type Mailbox = { id: number; email: string }
export type AddressReview = Mailbox & {
  auxiliary: Mailbox | null
  status: 'pending' | 'existing' | 'duplicate' | 'missing'
}
export type Preview = { items: AddressReview[]; excluded: number }
export const quiet: AxiosRequestConfig & { suppressErrorMessage: boolean } = { suppressErrorMessage: true }

export async function candidates(type: string, search: string, group = -1) {
  const response = await api.get<unknown, ApiResponse<{ items: Mailbox[] }>>('/unified-emails/microsoft-auxiliary/candidates', {
    ...quiet, params: { type, search: search.trim(), ...(group >= 0 ? { group_id: group } : {}) }
  })
  if (response.code !== 0 || !response.data) throw new Error(response.message)
  return response.data.items
}

export async function reviewAddresses(primary: MailboxRef[], type: AddressSource, auxiliary: MailboxRef[]) {
  const response = await api.post<unknown, ApiResponse<Preview>>('/unified-emails/microsoft-auxiliary/review', {
    primary_ids: primary.map(item => item.id), auxiliary_type: type, auxiliary_ids: auxiliary.map(item => item.id)
  }, quiet)
  if (response.code !== 0 || !response.data) throw new Error(response.message)
  return response.data
}
