import { clone, type Draft } from './model'

export type WorkflowTrigger = {
  id: string | number; name: string; trigger_type: string; trigger_config: Record<string, any>; is_enabled: boolean
  [key: string]: any
}
export const triggerTypes = ['email', 'schedule'] as const
export const triggersOf = (draft: Draft): WorkflowTrigger[] => draft.settings.workflow_triggers?.items || draft.triggers || []
export const scheduleOf = (trigger: WorkflowTrigger) => {
  const value = ['execution_schedule', 'delivery_schedule', 'run_schedule'].map(key => trigger.trigger_config[key])
    .find(value => value && typeof value === 'object' && value.enabled)
  return value ? { ...value, mode: value.mode || 'fixed_times' } : null
}
export function managedTriggers(draft: Draft) {
  if (!draft.settings.workflow_triggers) {
    const items = clone(triggersOf(draft))
    draft.settings.workflow_triggers = {
      managed: true, items,
      ...(items.every(item => typeof item.id !== 'number' || item.updated_at !== undefined) ? {
        expected: Object.fromEntries(items.filter(item => typeof item.id === 'number').map(item => [String(item.id), item.updated_at]))
      } : {})
    }
  }
  const managed = draft.settings.workflow_triggers
  managed.managed = true
  managed.dirty = true
  return managed as { managed: boolean; dirty: boolean; items: WorkflowTrigger[]; [key: string]: any }
}
export function triggerDefaults(kind: string) {
  if (kind === 'email') return { match_type: 'subject_contains', match_content: '' }
  if (kind === 'schedule') return { cron_expression: '0 9 * * *', timezone: 'Asia/Shanghai' }
  return {}
}
export function addDraftTrigger(draft: Draft, kind: string, name: string) {
  if (!(triggerTypes as readonly string[]).includes(kind)) throw new Error('触发方式无效')
  if (triggersOf(draft).length >= 20) throw new Error('最多配置 20 个触发器')
  const trigger: WorkflowTrigger = {
    id: `trigger_${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`,
    name, trigger_type: kind, trigger_config: triggerDefaults(kind), is_enabled: true
  }
  managedTriggers(draft).items.push(trigger)
  return trigger
}
export function updateDraftTrigger(draft: Draft, id: string | number, patch: Partial<WorkflowTrigger>) {
  const item = managedTriggers(draft).items.find(item => item.id === id)
  if (!item) return
  Object.assign(item, clone(patch))
}
export function removeDraftTrigger(draft: Draft, id: string | number) {
  const managed = managedTriggers(draft)
  managed.items = managed.items.filter(item => item.id !== id)
}
