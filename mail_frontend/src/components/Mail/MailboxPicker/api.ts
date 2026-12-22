import type { AxiosRequestConfig } from 'axios'
import api from '@/services/api'
import type { ApiResponse } from '@/types'
import type { Group } from '../MailboxGroups/groups'

export type AddressSource = 'system' | 'hosted' | 'external'
export type MailboxRef = { id: number; type: AddressSource }
export type Selection = { mode: 'single' | 'multiple'; mailboxes: MailboxRef[] }
export type Mailbox = MailboxRef & { email: string }
export const providers = [
  { value: 'microsoft', label: 'Microsoft Outlook' }, { value: 'google', label: 'Google / Gmail' },
  { value: 'qq', label: 'QQ / Foxmail' }, { value: '163', label: '163' }, { value: '126', label: '126' },
  { value: 'icloud', label: 'iCloud' }, { value: 'yahoo', label: 'Yahoo' }
] as const
export type Provider = typeof providers[number]['value']
export type Source = AddressSource | 'all'
export const limit = 1000
export type PickerGroups = Partial<Record<AddressSource, { items: Group[]; members: Record<number, number[]> }>>
type Page = { items: Mailbox[]; next_before?: string | null; groups?: PickerGroups }
const endpoint = '/unified-emails/mailbox-selection'
const quiet: AxiosRequestConfig & { suppressErrorMessage: boolean } = { suppressErrorMessage: true }

export async function addressPage(type: Source, provider: Provider | undefined, search: string, pageSize: number,
  before?: string, group = -1, options: { bulk?: boolean; includeDescendants?: boolean } = {}) {
  const response = await api.get<unknown, ApiResponse<Page>>(endpoint, {
    ...quiet, params: { type, provider, search: search.trim(), page_size: pageSize, before,
      ...(group >= 0 ? { group_id: group } : {}), ...(!options.bulk || options.includeDescendants ? { with_groups: true } : {}),
      ...(options.includeDescendants ? { include_descendants: true } : {}) }
  })
  if (response.code !== 0 || !response.data) throw new Error(response.message)
  return response.data
}

export async function resolveMailboxes(mailboxes: MailboxRef[]) {
  const response = await api.post<unknown, ApiResponse<Page>>(endpoint + '/resolve', { mailboxes }, {
    ...quiet, params: { with_groups: true }
  })
  if (response.code !== 0 || !response.data) throw new Error(response.message)
  return response.data
}
