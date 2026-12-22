import type { Group } from './groups'

export function groupTree(list: Group[], prefix = '') {
  const ids = new Set(list.map(group => group.id))
  const children = new Map<number, Group[]>()
  for (const group of list) {
    const parent = ids.has(group.parent_id) ? group.parent_id : 0
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent)!.push(group)
  }

  const result: (Group & { parents: number[]; path: string })[] = []
  const seen = new Set<number>()
  function visit(parent: number, parents: number[], path: string) {
    for (const group of children.get(parent) ?? []) {
      if (seen.has(group.id)) continue
      seen.add(group.id)
      const label = path ? path + ' / ' + group.name : group.name
      result.push({ ...group, parents, path: label })
      visit(group.id, [...parents, group.id], label)
    }
  }
  visit(0, [], prefix)
  return result
}
