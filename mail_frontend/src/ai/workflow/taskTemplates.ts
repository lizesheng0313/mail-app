import { arrange, graphOf, normalizeDraft } from './model'

export type TaskTemplate = {
  id: string
  title: string
  aliases: string[]
  steps: Array<{
    id: string; plugin_id: string; action: string; output_name: string; parameters: Record<string, unknown>
    icon?: string; color?: string
  }>
  connections: Array<[string, string, ('true' | 'false' | 'always')?, string?]>
}

export const taskTemplates: TaskTemplate[] = [{
  id: 'auxiliary',
  title: 'workflowCanvas.templates.microsoft',
  aliases: ['Outlook', 'Hotmail', 'automationWorkflows.auxiliary'],
  steps: [
    { id: 'accounts', plugin_id: 'mail:request_mailboxes', action: 'request_mailboxes', output_name: 'accounts',
      parameters: { source: 'microsoft', mode: 'multiple', allow_generate: false }, icon: 'mail', color: 'green' },
    { id: 'addresses', plugin_id: 'mail:request_mailboxes', action: 'request_mailboxes', output_name: 'auxiliary',
      parameters: { source: 'all', mode: 'multiple', allow_generate: true }, icon: 'mail', color: 'green' },
    { id: 'choice', plugin_id: 'builtin:condition', action: 'condition', output_name: 'create',
      parameters: { condition: '${auxiliary.generate}', operator: '==', value: true }, icon: 'condition', color: 'orange' },
    { id: 'plan', plugin_id: 'mail:pair_mailboxes', action: 'pair_mailboxes', output_name: 'plan',
      parameters: { primary: '${accounts.items}', auxiliary: '${auxiliary.items}' }, icon: 'file' },
    { id: 'generate', plugin_id: 'mail:generate_mailboxes', action: 'generate_mailboxes', output_name: 'auxiliary',
      parameters: { count: '${plan.missing}', plan: '${plan}', source: 'choose', generation: '${auxiliary.generation}' }, icon: 'create' },
    { id: 'pairs', plugin_id: 'mail:pair_mailboxes', action: 'pair_mailboxes', output_name: 'pairs',
      parameters: { primary: '${accounts.items}', auxiliary: '${auxiliary.items}' }, icon: 'file' },
    { id: 'review', plugin_id: 'mail:bind_auxiliary', action: 'bind_auxiliary', output_name: 'binding',
      parameters: { pairs: '${pairs}' }, icon: 'star', color: 'violet' }
  ],
  connections: [
    ['start', 'accounts'], ['accounts', 'addresses'], ['addresses', 'choice'],
    ['choice', 'plan', 'true', 'newSource'], ['choice', 'pairs', 'false', 'existingSource'],
    ['plan', 'generate'], ['generate', 'pairs'], ['pairs', 'review'], ['review', 'end']
  ]
}]

export function templateDraft(template: TaskTemplate, t: (key: string) => string) {
  const label = (name: string) => t('workflowCanvas.templates.' + name)
  const draft = normalizeDraft({
    name: t(template.title),
    steps: template.steps.map(({ id, icon, color, ...step }) => ({ ...step, step_id: id,
      name: step.action === 'bind_auxiliary' ? t('automationWorkflows.auxiliary') : label(id) }))
  })
  const graph = graphOf(draft)
  graph.execution = 'graph'
  graph.direction = 'vertical'
  const nodeId = (id: string) => ['start', 'end'].includes(id) ? id : 'step:' + id
  graph.edges = template.connections.map(([source, target, branch = 'always', title]) => ({
    id: source + '-' + target, source: nodeId(source), target: nodeId(target), branch,
    ...(title ? { title: label(title) } : {})
  }))
  for (const node of graph.nodes) {
    const step = template.steps.find(item => node.step_id === item.id)
    if (step?.icon) node.icon = step.icon
    if (step?.color) node.color = step.color
  }
  arrange(draft)
  return draft
}
