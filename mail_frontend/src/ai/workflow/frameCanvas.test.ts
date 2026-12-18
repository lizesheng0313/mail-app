import { describe, expect, it } from 'vitest'
import { appendable, blankFrame, frameRuns, frameTree, freeRootPosition, keepLayout, makeRoom, moveInFrame, scopedId } from './frameCanvas'
import { graphOf, normalizeDraft, savePayload } from './model'
import { taskTemplates, templateDraft } from './taskTemplates'

const child = (name: string) => normalizeDraft({
  name, steps: [{ step_id: 'log', plugin_id: 'builtin:log', name: '内容', action: 'log', parameters: { message: name } }]
})
const box = (step_id: string, loop = false) => ({
  step_id, name: step_id, plugin_id: loop ? 'builtin:loop' : 'builtin:subworkflow',
  action: loop ? 'loop' : 'subworkflow', parameters: { workflow: child(step_id), ...(loop ? { count: 2 } : {}) }
})

describe('single canvas frames', () => {
  it('folds populated subflows by default while respecting saved and temporary overrides', () => {
    const draft = normalizeDraft({ steps: [box('a'), box('b', true)] })
    const before = JSON.stringify(draft)
    const tree = frameTree(draft)
    expect([...tree.nodes.keys()].filter(id => !tree.hidden.has(id))).toEqual(['start', 'step:a', 'step:b', 'end'])
    expect(tree.nodes.get('step:a')?.folded).toBe(true)
    expect(tree.nodes.get('step:b')?.folded).toBe(true)
    const opened = frameTree(draft, { 'step:a': false })
    expect(opened.hidden.has(scopedId('step:a', 'step:log'))).toBe(false)
    expect(opened.hidden.has(scopedId('step:b', 'step:log'))).toBe(true)
    expect(JSON.stringify(draft)).toBe(before)
    tree.nodes.get('step:b')!.node.folded = false
    const saved = normalizeDraft(savePayload(draft))
    expect(frameTree(saved).nodes.get('step:b')?.folded).toBe(false)
    expect(frameTree(saved, { 'step:b': true }).nodes.get('step:b')?.folded).toBe(true)
    expect(frameTree(saved).nodes.get('step:b')?.folded).toBe(false)
  })

  it('separates siblings with the same local IDs and serializes only the original graph IDs', () => {
    const draft = normalizeDraft({ steps: [box('a'), box('b', true)] })
    for (const node of graphOf(draft).nodes) if (node.kind === 'action') node.folded = false
    const stored = JSON.stringify(draft)
    const first = scopedId('step:a', 'step:log'), second = scopedId('step:b', 'step:log')
    const tree = frameTree(draft)
    expect(tree.nodes.get(first)?.step?.parameters.message).toBe('a')
    expect(tree.nodes.get(second)?.step?.parameters.message).toBe('b')
    expect(tree.hidden.size).toBe(0)
    expect(JSON.stringify(draft)).toEqual(stored)
    moveInFrame(tree, first, { x: 370, y: 211 })
    tree.nodes.get('step:a')!.node.folded = true
    const restored = frameTree(normalizeDraft(savePayload(draft)))
    expect(restored.hidden.has(first)).toBe(true)
    expect(restored.hidden.has(second)).toBe(false)
    expect(restored.nodes.get(first)?.position).toEqual({ x: 370, y: 211 })
    expect(restored.nodes.get(second)?.position).not.toEqual({ x: 370, y: 211 })
    expect(JSON.stringify(savePayload(draft))).not.toContain('step%3Alog')
  })

  it('finds the innermost expanded frame and preserves nested execution settings when moved', () => {
    const nested = box('root')
    nested.parameters.workflow = normalizeDraft({ steps: [box('inner', true)] })
    const draft = normalizeDraft({ steps: [nested] })
    const innerId = scopedId('step:root', 'step:inner')
    const tree = frameTree(draft, { 'step:root': false, [innerId]: false })
    const inner = tree.nodes.get(innerId)!
    const point = { x: inner.absolute.x + 15, y: inner.absolute.y + 40 }
    expect(tree.hit(point)?.id).toBe(inner.id)
    expect(frameTree(draft, { 'step:root': true }).hit(point)).toBeUndefined()
    moveInFrame(tree, 'step:root', { x: 0, y: 0 })
    const after = frameTree(draft).nodes.get(inner.id)!
    expect(after.absolute).toEqual(after.position)
    expect(after.step?.parameters.count).toBe(2)
    expect(graphOf(after.child!).edges).toHaveLength(2)
  })

  it('keeps the return arrow visual and preserves all actual conditional links', () => {
    const draft = templateDraft(taskTemplates[0], key => key)
    const tree = frameTree(draft)
    const loop = tree.nodes.get('step:processAccounts')!
    expect(tree.entries.get(loop.id)).toHaveLength(17)
    expect(loop.wrapInput).toBe(true)
    expect(tree.hidden.size).toBe(17)
    expect(loop.folded).toBe(true)
    const expanded = frameTree(draft, { [loop.id]: false })
    expect(expanded.nodes.get(loop.id)?.position).toEqual(loop.position)
    expect(expanded.nodes.get(loop.id)?.wrapInput).toBe(true)
    expect(expanded.hidden.size).toBe(0)
    expect(appendable(loop.child!)).toBe(false)
    expect(appendable(blankFrame('框'))).toBe(true)
    expect(graphOf(loop.child!).edges.filter(e => e.source === 'step:eligible').map(e => e.branch)).toEqual(['true','false'])
    expect([...tree.edges.values()].some(e => e.edge.target === 'start')).toBe(false)
  })

  it('preserves visible positions for main-line additions without changing the original graph', () => {
    const draft = templateDraft(taskTemplates[0], key => key)
    const tree = frameTree(draft)
    const next = normalizeDraft(draft)
    const loop = tree.nodes.get('step:processAccounts')!
    const newFrame = freeRootPosition(tree, loop.position, true)
    expect(newFrame.y).toBeGreaterThan(loop.position.y + loop.size.height)
    keepLayout(tree, next)
    graphOf(next).nodes.push({ id: 'added', kind: 'action', title: '新增', position: { x: -200, y: -100 } })
    const changed = frameTree(next)
    for (const [id, entry] of tree.nodes) expect(changed.nodes.get(id)?.absolute).toEqual(entry.absolute)
    expect(graphOf(draft).manualLayout).toBeUndefined()
  })

  it('makes space for a growing frame after a manual move and leaves the upstream node alone', () => {
    const draft = normalizeDraft({ steps: [box('a')] })
    graphOf(draft).nodes.find(node => node.step_id === 'a')!.folded = false
    keepLayout(frameTree(draft), draft)
    const before = frameTree(draft)
    const start = before.nodes.get('start')!.position
    const frame = before.nodes.get('step:a')!
    moveInFrame(before, scopedId(frame.id, 'step:log'), { x: 1200, y: 80 })
    makeRoom(before, () => frameTree(draft), frame.id)
    const after = frameTree(draft)
    expect(after.nodes.get('start')!.position).toEqual(start)
    expect(after.nodes.get('end')!.position.x).toBeGreaterThan(frame.position.x + after.nodes.get(frame.id)!.size.width)
  })

  it('does not rewire branched, disconnected or non-standard graphs on add', () => {
    const draft = child('one')
    expect(appendable(draft)).toBe(true)
    const graph = graphOf(draft)
    graph.edges.push({ id: 'no', source: 'start', target: 'step:log', branch: 'false' })
    expect(appendable(draft)).toBe(false)
    graph.edges.shift()
    expect(appendable(draft)).toBe(false)
    graph.edges.pop()
    expect(appendable(draft)).toBe(false)
    graph.nodes[0].id = 'different'
    expect(appendable(draft)).toBe(false)
  })

  it('maps status, failures and clicked logs to the requested loop round only', () => {
    const tree = frameTree(normalizeDraft({ steps: [box('a', true), box('b', true)] }))
    const id = scopedId('step:a', 'step:log')
    const events = [0,1,10].map(i => ({ id: i + 1, level: 'INFO', message: String(i),
      node_id: 'step:a', scope: 'root/a/' + i, child_node_id: 'step:log' }))
    const results = { 'root/a/0::step:log': 'failed', 'root/a/10::step:log': 'running', 'root/b/0::step:log': 'success' }
    const live = frameRuns(tree, results, events, {})
    expect(live.current[id]).toBe('running')
    expect(live.forNode(id).map(l => l.message)).toEqual(['10'])
    expect(live.forNode('step:a')).toBe(events)
    const review = frameRuns(tree, results, events, { 'step:a': 'root/a/0' })
    expect(review.current[id]).toBe('failed')
    expect(review.forNode(id).map(l => l.message)).toEqual(['0'])
    expect(review.current[scopedId('step:b','step:log')]).toBe('success')
  })
})
