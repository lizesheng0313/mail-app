import { graphOf, normalizeDraft, type Draft, type CanvasNode, type CanvasEdge } from './model'
import type { NodeRun, RunLog } from './execution'

export type Point = { x: number; y: number }
type Box = { width: number; height: number }
export const groupTool = 'frame:group'
export const isFrame = (step?: Record<string, any>) =>
  (step?.plugin_id === 'builtin:loop' || step?.plugin_id === 'builtin:subworkflow') &&
  Array.isArray(step.parameters?.workflow?.steps)
export const isLoop = (step?: Record<string, any>) => step?.plugin_id === 'builtin:loop'
export const scopedId = (scope: string, id: string) => scope ? scope + '/' + encodeURIComponent(id) : id

export function blankFrame(title: string) {
  const child = normalizeDraft({ name: title })
  graphOf(child).execution = 'graph'
  return child
}

export type FrameEntry = {
  id: string; scope: string; depth: number; draft: Draft
  node: CanvasNode; step?: Record<string, any>; child?: Draft
  position: Point; absolute: Point; size: Box; reverse: boolean; folded: boolean
  wrapInput?: boolean; wrapOutput?: boolean
}
type FrameEdge = { id: string; scope: string; draft: Draft; edge: CanvasEdge }
export type FrameTree = ReturnType<typeof frameTree>

// Render IDs are namespaced only in Vue Flow. Stored IDs and references stay local to each workflow.
export function frameTree(root: Draft, folds: Record<string, boolean> = {}) {
  const compact = root.steps.some(isFrame)
  const nodes = new Map<string, FrameEntry>(), edges = new Map<string, FrameEdge>()
  const scopes = new Map<string, Draft>([['', root]])
  const entries = new Map<string, FrameEntry[]>()
  function visit(draft: Draft, scope: string, depth: number): Box {
    const graph = graphOf(draft)
    const steps = new Map(draft.steps.map(step => [step.step_id, step]))
    const items: FrameEntry[] = []
    entries.set(scope, items)
    for (const node of graph.nodes) {
      const id = scopedId(scope, node.id)
      const step = steps.get(node.step_id)
      const child: Draft | undefined = isFrame(step) && depth < 6 ? step!.parameters.workflow : undefined
      const folded = !!child && (folds[id] ?? node.folded ?? (child.steps.length > 0))
      const entry: FrameEntry = {
        id, scope, draft, step, node, depth, child, folded, reverse: !!node.reverse,
        position: { ...node.position }, absolute: { x: 0, y: 0 },
        size: node.kind === 'action' ? { width: compact ? 184 : 244, height: compact ? 72 : 84 } :
          { width: compact ? 104 : 136, height: 48 }
      }
      nodes.set(id, entry)
      items.push(entry)
      if (child) {
        scopes.set(id, child)
        const dimensions = visit(child, id, depth + 1)
        entry.size = folded ? { width: 322, height: 64 } : dimensions
      }
    }
    for (const edge of graph.edges) {
      const id = scopedId(scope, edge.id)
      edges.set(id, { id, scope, draft, edge })
    }
    // A new frame flows in alternating rows. The first drag preserves the displayed
    // coordinates and switches that frame to freely positioned nodes.
    if (scope && !graph.manualLayout) {
      const ordered = [...items.filter(x => x.node.kind === 'start'), ...items.filter(x => x.node.kind === 'action'),
        ...items.filter(x => x.node.kind === 'end')]
      if (!draft.steps.length && ordered.length === 2) {
        ordered[0].position = { x: 34, y: 76 }
        ordered[1].position = { x: 374, y: 76 }
        return { width: 512, height: 182 }
      }
      const cols = Math.min(ordered.length > 16 ? 5 : 4, ordered.length)
      const widths = Array(cols).fill(0)
      const heights: number[] = []
      const column = (i: number) => Math.floor(i / cols) % 2 ? cols - 1 - i % cols : i % cols
      ordered.forEach((item, i) => {
        const c = column(i), r = Math.floor(i / cols)
        widths[c] = Math.max(widths[c], item.size.width)
        heights[r] = Math.max(heights[r] || 0, item.size.height)
      })
      const before = (values: number[], n: number, gap: number) => values.slice(0, n).reduce((a, b) => a + b + gap, 0)
      ordered.forEach((item, i) => {
        const c = column(i), r = Math.floor(i / cols)
        item.reverse = !!(r % 2)
        item.position = { x: 44 + before(widths, c, 56) + (widths[c] - item.size.width) / 2,
          y: 66 + before(heights, r, 56) + (heights[r] - item.size.height) / 2 }
      })
    } else if (!scope && compact && !graph.manualLayout && graph.direction !== 'vertical' &&
      items.every(item => item.position.x >= 100 && (item.position.x - 100) % 320 === 0)) {
      // The automatic layout uses ranks. A wide frame starts a new row; a manual
      // move materializes the computed positions before leaving automatic mode.
      const ordered = items.slice().sort((a, b) => a.node.position.x - b.node.position.x)
      let x = 60, y = 80, bottom = y, last: FrameEntry | undefined
      for (const entry of ordered) {
        if (entry.child && x > 450) {
          x = 60; y = bottom + 68
        }
        const offset = (entry.node.position.y - 100) * .72
        const baseline = entry.child ? y + entry.size.height / 2 : y + 36
        if (entry.child && last?.node.kind === 'start') last.position.y = baseline - last.size.height / 2
        entry.position = { x, y: baseline + offset - entry.size.height / 2 }
        x += entry.size.width + 55
        bottom = Math.max(bottom, entry.position.y + entry.size.height)
        if (entry.child) y = baseline - 36
        last = entry
      }
    } else if (!scope && !graph.manualLayout) {
      // Reserve view space for expanded boxes without moving the user's saved coordinates.
      for (const frame of items.filter(n => n.child)) {
        for (const other of items) {
          if (frame === other) continue
          const dx = other.node.position.x - frame.node.position.x
          const dy = other.node.position.y - frame.node.position.y
          if (dx >= 200) other.position.x += frame.size.width - 244
          else if (dx > -244 && dy > 0) other.position.y += frame.size.height - 84
        }
      }
    }
    if (!scope && compact && graph.direction !== 'vertical') {
      for (const edge of graph.edges) {
        const source = nodes.get(edge.source), target = nodes.get(edge.target)
        if (source && target?.child && target.position.x < source.position.x &&
            target.position.y >= source.position.y + source.size.height) {
          target.wrapInput = true
          source.wrapOutput = true
        }
      }
    }
    return { width: Math.max(512, ...items.map(n => n.position.x + n.size.width + 44)),
      height: Math.max(212, ...items.map(n => n.position.y + n.size.height + 66)) }
  }
  visit(root, '', 0)
  const hidden = new Set<string>()
  for (const item of nodes.values()) {
    const parent = nodes.get(item.scope)
    item.absolute = { x: item.position.x + (parent?.absolute.x || 0), y: item.position.y + (parent?.absolute.y || 0) }
    if (parent && (parent.folded || hidden.has(parent.id))) hidden.add(item.id)
  }
  function hit(point: Point) {
    let best: FrameEntry | undefined
    for (const n of nodes.values()) {
      if (!n.child || hidden.has(n.id) || n.folded || (best && best.depth > n.depth)) continue
      const x = point.x - n.absolute.x, y = point.y - n.absolute.y
      if (x >= 0 && x <= n.size.width && y >= 0 && y <= n.size.height) best = n
    }
    return best
  }
  return { nodes, edges, scopes, entries, hidden, hit, compact }
}

// A click has no chosen drop point. Keep the new card outside existing frames.
export function freeRootPosition(tree: FrameTree, wanted: Point, isBox: boolean) {
  const size = isBox ? { width: 512, height: 182 } : { width: 184, height: 72 }
  const peers = tree.entries.get('') || []
  const at = { ...wanted }
  for (const { position, size: box } of [...peers].sort((a, b) => a.position.y - b.position.y)) {
    if (at.x < position.x + box.width + 20 && at.x + size.width + 20 > position.x &&
        at.y < position.y + box.height + 20 && at.y + size.height + 20 > position.y) {
      at.y = position.y + box.height + 36
    }
  }
  return at
}

export function keepLayout(tree: FrameTree, draft: Draft, scope = '') {
  const graph = graphOf(draft)
  if (graph.manualLayout) return
  for (const node of graph.nodes) {
    const entry = tree.nodes.get(scopedId(scope, node.id))
    if (!entry) continue
    node.position = { ...entry.position }
    if (entry.reverse) node.reverse = true
    else delete node.reverse
  }
  graph.manualLayout = true
}

// Only move neighbours if a growing frame would cover them in a hand-placed layout.
// Work outwards because making space in a nested frame can enlarge its parent.
export function makeRoom(before: FrameTree, current: () => FrameTree, scope: string) {
  while (scope) {
    const old = before.nodes.get(scope)
    if (!old) break
    scope = old.scope
    if (!graphOf(old.draft).manualLayout) continue
    const tree = current()
    const frame = tree.nodes.get(old.id)
    if (!frame) break
    const right = old.position.x + old.size.width, bottom = old.position.y + old.size.height
    const dx = frame.size.width - old.size.width, dy = frame.size.height - old.size.height
    if (dx <= 0 && dy <= 0) continue
    const others = (tree.entries.get(scope) || []).filter(n => n.id !== old.id)
    const covered = others.filter(n => n.position.x < right + dx + 12 && n.position.y < bottom + dy + 12 &&
      n.position.x + n.size.width > old.position.x && n.position.y + n.size.height > old.position.y)
    const shiftX = dx > 0 && covered.some(n => n.position.x >= right)
    const shiftY = dy > 0 && covered.some(n => n.position.y >= bottom)
    for (const n of others) {
      if (shiftX && n.position.x >= right && n.position.y + n.size.height > old.position.y &&
          n.position.y < bottom + dy + 12) n.node.position.x += dx
      if (shiftY && n.position.y >= bottom && n.position.x + n.size.width > old.position.x &&
          n.position.x < right + dx + 12) n.node.position.y += dy
    }
  }
}

export function moveInFrame(tree: FrameTree, id: string, position: Point) {
  const entry = tree.nodes.get(id)
  if (!entry) return
  if (tree.compact) keepLayout(tree, entry.draft, entry.scope)
  entry.node.position = !entry.scope ? position : { x: Math.max(28, position.x), y: Math.max(56, position.y) }
}

// Only a single, unbranched path can be extended automatically. Preserve hand-wired branches.
export function appendable(draft: Draft) {
  const graph = graphOf(draft)
  if (!graph.nodes.some(n => n.id === 'start' && n.kind === 'start') ||
    !graph.nodes.some(n => n.id === 'end' && n.kind === 'end')) return false
  if (!draft.steps.length && !graph.edges.length) return true
  if (graph.edges.length !== graph.nodes.length - 1) return false
  const next = new Map<string, string>()
  for (const edge of graph.edges) {
    if (next.has(edge.source) || (edge.branch || 'always') !== 'always') return false
    next.set(edge.source, edge.target)
  }
  let id = 'start'
  while (next.has(id)) {
    const target = next.get(id)!
    next.delete(id)
    id = target
  }
  return id === 'end' && next.size === 0
}

export function frameRuns(tree: FrameTree, results: Record<string, NodeRun | string>, logs: RunLog[], picked: Record<string, string>) {
  const scopes = new Map<string, string>([['', 'root']])
  const rounds = new Map<string, string[]>()
  const current: Record<string, NodeRun | string> = { ...results }
  const seen = new Set(logs.map(l => l.scope).filter((v): v is string => !!v))
  for (const key of Object.keys(results)) if (key.includes('::')) seen.add(key.split('::')[0])
  const byFrame = new Map<string, string[]>()
  for (const scope of seen) {
    const end = scope.lastIndexOf('/')
    if (end < 0) continue
    const key = scope.slice(0, end)
    if (!byFrame.has(key)) byFrame.set(key, [])
    byFrame.get(key)!.push(scope)
  }
  for (const n of tree.nodes.values()) {
    const parent = scopes.get(n.scope)
    if (!parent) continue
    if (n.scope && results[parent + '::' + n.node.id]) current[n.id] = results[parent + '::' + n.node.id]
    if (!n.child) continue
    const matches = byFrame.get(parent + '/' + n.node.step_id)
    if (matches?.length) {
      matches.sort((a, b) => Number(a.slice(a.lastIndexOf('/') + 1)) - Number(b.slice(b.lastIndexOf('/') + 1)))
      rounds.set(n.id, matches)
      scopes.set(n.id, matches.includes(picked[n.id]) ? picked[n.id] : matches[matches.length - 1])
    }
  }
  function forNode(id: string) {
    const n = tree.nodes.get(id)
    if (!n?.scope) return logs
    const scope = scopes.get(n.scope)
    if (!scope) return []
    return logs.filter(l => l.scope === scope && l.child_node_id === n.node.id).map(l => ({ ...l, node_id: id }))
  }
  return { current, scopes, rounds, forNode }
}
