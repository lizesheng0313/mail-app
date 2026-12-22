import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import api from '@/services/api'
import type { AddressSource } from '../MailboxPicker/api'
import { groupTree } from './tree'

export type Group = { id: number; name: string; parent_id: number }
export type BindingRecord = { id: number; email: string; address: string; type?: AddressSource; bound_at: number }
export type Grouping = Partial<Record<'pending' | 'bound' | 'auxiliary', number>>
type Edit = { type: AddressSource } & (
  | { operation: 'create'; name: string; parent_id?: number }
  | { operation: 'rename'; group_id: number; name: string }
  | { operation: 'delete'; group_id: number }
  | { operation: 'move'; group_id: number; ids: number[] }
)
const endpoint = '/unified-emails/mailbox-selection/groups'
const signal = 'mailbox-groups-changed'

export async function changeGroup(edit: Edit) {
  const token = localStorage.getItem('token')
  const res: any = await api.post(endpoint, edit, { suppressErrorMessage: true } as any)
  if (localStorage.getItem('token') !== token) throw new Error()
  if (res.code !== 0) throw new Error(res.message)
  window.dispatchEvent(new CustomEvent(signal, { detail: edit.type }))
  return res.data
}

export function useGroups(type: () => AddressSource, ids: () => number[], active: Ref<boolean>) {
  const groups = ref<Group[]>([])
  const members = ref<Record<number, number[]>>({})
  const failed = ref(false), loading = ref(false)
  const tree = computed(() => groupTree(groups.value))
  const options = computed(() => tree.value.map(g => ({ value: g.id, label: g.path })))
  let seq = 0
  async function load() {
    const current = ++seq
    if (!active.value) { loading.value = false; return }
    const source = type()
    const token = localStorage.getItem('token')
    const requested = [...new Set(ids())]
    loading.value = true
    failed.value = false
    try {
      const slices = Array.from({ length: Math.max(1, Math.ceil(requested.length / 100)) }, (_, i) => requested.slice(i * 100, i * 100 + 100))
      const responses = await Promise.all(slices.map(async slice => {
        const res: any = await api.get(endpoint, { params: { type: source, ids: slice.join(',') }, suppressErrorMessage: true } as any)
        if (res.code !== 0 || !Array.isArray(res.data?.items)) throw new Error()
        return res.data
      }))
      if (current !== seq || token !== localStorage.getItem('token')) return
      groups.value = responses[0].items
      members.value = Object.assign({}, ...responses.map(result => result.members))
    } catch {
      if (current === seq) failed.value = true
    } finally {
      if (current === seq) loading.value = false
    }
  }
  watch([active, type, () => ids().join(',')], ([, source], [, previous]) => {
    if (source !== previous) groups.value = []
    members.value = {}
    void load()
  }, { immediate: true })
  function onChanged(event: Event) {
    const source = (event as CustomEvent<AddressSource>).detail
    if (!source || source === type()) void load()
  }
  window.addEventListener(signal, onChanged)
  window.addEventListener('auxiliary-binding-completed', load)
  onBeforeUnmount(() => {
    seq++
    window.removeEventListener(signal, onChanged)
    window.removeEventListener('auxiliary-binding-completed', load)
  })
  return { groups, tree, members, options, failed, loading, load }
}
