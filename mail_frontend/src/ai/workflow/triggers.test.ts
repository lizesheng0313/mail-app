import { describe, expect, it } from 'vitest'
import { normalizeDraft } from './model'
import { addDraftTrigger, removeDraftTrigger, triggersOf, updateDraftTrigger } from './triggers'

describe('canvas trigger migration', () => {
  it('preserves legacy bindings, optimistic versions and unknown configuration', () => {
    const original = {
      id: 12, updated_at: 99, name: '旧邮件', trigger_type: 'email', is_enabled: false,
      trigger_config: { match_type: 'subject_contains', match_content: 'code', legacy: { zero: 0, nil: null } }
    }
    const draft = normalizeDraft({ triggers: [original], settings: {} })
    expect(draft.settings.workflow_triggers).toBeUndefined()
    updateDraftTrigger(draft, 12, { name: '新名称' })
    expect(draft.settings.workflow_triggers).toMatchObject({
      managed: true, dirty: true, expected: { '12': 99 },
      items: [{ ...original, name: '新名称' }]
    })
    expect(original.name).toBe('旧邮件')
    expect(draft.triggers).toEqual([original])
  })
  it('adds and removes trigger bindings without changing steps or canvas edges', () => {
    const draft = normalizeDraft({ steps: [{ step_id: 'a', action: 'log' }] })
    const graph = JSON.stringify(draft.settings.workflow_canvas)
    const steps = JSON.stringify(draft.steps)
    const added = addDraftTrigger(draft, 'schedule', '定时')
    expect(triggersOf(draft)[0]).toMatchObject({
      is_enabled: true, trigger_type: 'schedule', trigger_config: { cron_expression: '0 9 * * *', timezone: 'Asia/Shanghai' }
    })
    expect(JSON.stringify(draft.settings.workflow_canvas)).toBe(graph)
    expect(JSON.stringify(draft.steps)).toBe(steps)
    removeDraftTrigger(draft, added.id)
    expect(triggersOf(draft)).toEqual([])
  })
  it('rejects more than 20 bindings and unsupported new trigger types', () => {
    const draft = normalizeDraft()
    for (let i = 0; i < 20; i++) addDraftTrigger(draft, 'schedule', String(i))
    expect(() => addDraftTrigger(draft, 'email', 'extra')).toThrow('20')
    expect(() => addDraftTrigger(normalizeDraft(), 'webhook', 'unsupported')).toThrow('无效')
    expect(() => addDraftTrigger(normalizeDraft(), 'manual', '手动')).toThrow('无效')
    expect(triggersOf(draft)).toHaveLength(20)
  })
})
