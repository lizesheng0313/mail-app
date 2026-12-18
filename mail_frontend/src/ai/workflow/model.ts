export type CanvasNode = {
  id: string; kind: 'start' | 'action' | 'end'; title: string; step_id?: string
  position: { x: number; y: number }; color?: string; icon?: string; note?: string; group?: string; failure_output?: boolean
  folded?: boolean; reverse?: boolean
}
export type CanvasEdge = { id: string; source: string; target: string; branch?: string; title?: string; color?: string; line?: string }
export type Draft = {
  name: string; description: string; steps: Record<string, any>[]; variables: Record<string, any>
  settings: Record<string, any>; workflow_id?: string; updated_at?: number; [key: string]: any
}
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export const palette: Record<string, string> = {
  blue: '#2563eb', green: '#16a34a', violet: '#7c3aed', orange: '#ea580c', rose: '#e11d48', slate: '#64748b'
}
export const graphOf = (draft: Draft) => draft.settings.workflow_canvas as {
  version: number; execution: string; revision: number; nodes: CanvasNode[]; edges: CanvasEdge[]
  direction?: 'vertical' | 'horizontal'
  manualLayout?: boolean
  groups?: { id: string; title: string; color?: string; collapsed?: boolean }[]
}
export function normalizeDraft(value: Partial<Draft> = {}, depth = 0): Draft {
  const draft = clone({ name: '', description: '', steps: [], variables: {}, settings: {}, ...value }) as Draft
  draft.description ??= ''
  draft.steps.forEach((step, index) => {
    step.step_id = String(step.step_id || step.id || `legacy_${index + 1}`)
    if (!step.action && step.action_key) step.action = step.action_key
    if (step.plugin_id === 'local_browser' && step.action === 'open_browser' &&
      step.parameters?.display != null && !['embedded', 'external'].includes(step.parameters.display)) {
      delete step.parameters.display
    }
    step.name ??= step.action || `步骤 ${index + 1}`
    if (depth < 6 && ['builtin:loop', 'builtin:subworkflow'].includes(step.plugin_id) &&
      Array.isArray(step.parameters?.workflow?.steps)) {
      step.parameters.workflow = normalizeDraft(step.parameters.workflow, depth + 1)
    }
  })
  if (draft.settings.workflow_canvas?.version === 1) return draft
  const nodes: CanvasNode[] = [
    { id: 'start', kind: 'start', title: '开始', position: { x: 100, y: 160 } },
    ...draft.steps.map((step, index): CanvasNode => ({
      id: `step:${step.step_id}`, kind: 'action', step_id: step.step_id,
      title: step.name || step.action || `步骤 ${index + 1}`, color: 'blue', icon: 'action',
      note: step.note || '', group: step.group_id, position: { x: 400 + index * 320, y: 160 }
    })),
    { id: 'end', kind: 'end', title: '结束', position: { x: 400 + draft.steps.length * 320, y: 160 } }
  ]
  const newBlank = !draft.workflow_id && draft.steps.length === 0
  draft.settings.workflow_canvas = {
    version: 1, execution: newBlank ? 'graph' : 'legacy', revision: 0, nodes,
    groups: [...new Set(draft.steps.map(step => step.group_id).filter(Boolean))].map(id => ({
      id, title: draft.steps.find(step => step.group_id === id && step.group_name)?.group_name || '分组',
      color: 'slate', collapsed: false
    })),
    edges: newBlank ? [] : nodes.slice(1).map((node, index) => ({
      id: `edge:${nodes[index].id}:${node.id}`, source: nodes[index].id, target: node.id, branch: 'always'
    }))
  }
  return draft
}
export const savePayload = (draft: Draft) => ({
  name: draft.name.trim(), description: draft.description, steps: clone(draft.steps),
  variables: clone(draft.variables), settings: clone(draft.settings),
  ...(draft.updated_at !== undefined ? { expected_updated_at: draft.updated_at } : {})
})
export function findInsertionPosition(
  draft: Draft, center: { x: number; y: number },
  viewport?: { left: number; top: number; right: number; bottom: number }
) {
  const desired = { x: center.x - 122, y: center.y - 42 }
  if (!viewport) return desired
  const maxX = Math.max(viewport.left, viewport.right - 244)
  const maxY = Math.max(viewport.top, viewport.bottom - 84)
  const origin = {
    x: Math.max(viewport.left, Math.min(desired.x, maxX)),
    y: Math.max(viewport.top, Math.min(desired.y, maxY))
  }
  const xs = new Set([origin.x, viewport.left, maxX])
  const ys = new Set([origin.y, viewport.top, maxY])
  for (let x = viewport.left; x <= maxX; x += 268) xs.add(x)
  for (let y = viewport.top; y <= maxY; y += 110) ys.add(y)
  const candidates = [...xs].flatMap(x => [...ys].map(y => ({ x, y })))
    .sort((a, b) => Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y))
  return candidates.find(point => !graphOf(draft).nodes.some(node => {
    const width = node.kind === 'action' ? 244 : 136
    const height = node.kind === 'action' ? 84 : 64
    return point.x < node.position.x + width + 16 && point.x + 260 > node.position.x &&
      point.y < node.position.y + height + 16 && point.y + 100 > node.position.y
  })) || origin
}
export function arrange(draft: Draft) {
  const graph = graphOf(draft)
  delete graph.manualLayout
  const rank = new Map<string, number>()
  const start = graph.nodes.find(node => node.kind === 'start')
  if (start) rank.set(start.id, 0)
  for (let iteration = 0; iteration < graph.nodes.length; iteration++) {
    let changed = false
    for (const edge of graph.edges) {
      const source = rank.get(edge.source)
      if (source !== undefined && (rank.get(edge.target) ?? -1) < source + 1) {
        rank.set(edge.target, source + 1); changed = true
      }
    }
    if (!changed) break
  }
  const rows = new Map<number, number>()
  const bypassed = new Map<number, number>()
  for (const edge of graph.edges) {
    const start = rank.get(edge.source), end = rank.get(edge.target)
    if (start === undefined || end === undefined) continue
    // Leave a clear lane for the branch that bypasses intermediate nodes.
    for (let i = start + 1; i < end; i++) bypassed.set(i, edge.branch === 'true' ? 180 : -180)
  }
  graph.nodes.forEach((node, index) => {
    const column = rank.get(node.id) ?? index
    const row = rows.get(column) || 0
    rows.set(column, row + 1)
    node.position = graph.direction === 'vertical'
      ? { x: (node.kind === 'action' ? 0 : 54) + (bypassed.get(column) || 0) + row * 300, y: 100 + column * 148 }
      : { x: 100 + column * 320, y: 100 + (bypassed.get(column) || 0) + row * 190 }
  })
}
