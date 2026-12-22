import { groupTree } from '../MailboxGroups/tree'
import type { AddressSource, Mailbox, PickerGroups } from './api'

export type Section = {
  key: string
  id: number
  type?: AddressSource
  title: string
  path: string
  parents: string[]
  items: Mailbox[]
  subtree: Mailbox[]
}

const keyFor = (type: AddressSource, id: number) => type + ':' + id

export function mailboxSections(rows: Mailbox[], groups: PickerGroups, filter: number,
  typeName: (source: AddressSource) => string, none: string) {
  const filters: { value: number; label: string }[] = []
  const nodes = new Map<string, Section>()
  const ungrouped: Section = { key: 'none', id: 0, title: none, path: none, parents: [], items: [], subtree: [] }

  for (const type of ['system', 'hosted', 'external'] as const) {
    const list = groups[type]?.items
    if (!list?.length) continue
    for (const group of groupTree(list, typeName(type))) {
      const key = keyFor(type, group.id)
      const parents = group.parents.map(id => keyFor(type, id))
      nodes.set(key, { key, type, id: group.id, title: parents.length ? group.name : group.path,
        path: group.path, parents, items: [], subtree: [] })
      filters.push({ value: group.id, label: group.path })
    }
  }

  for (const mail of rows) {
    // A legacy mailbox can belong to multiple groups. In the full list, show it once.
    const membership = groups[mail.type]?.members[mail.id] ?? []
    const id = filter >= 0 ? filter : membership[0]
    const node = nodes.get(keyFor(mail.type, id)) ?? ungrouped
    node.items.push(mail)
    node.subtree.push(mail)
    for (const key of node.parents) nodes.get(key)!.subtree.push(mail)
  }
  return { filters, sections: [...nodes.values(), ungrouped].filter(node => node.subtree.length) }
}
