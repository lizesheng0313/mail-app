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

const submit = '#idSIButton9, #iNext, input[type="submit"], button[type="submit"]'
const auxiliaryInput = 'input[name="EmailAddress"], #EmailAddress, input[name="ProofEmail"], input[autocomplete="email"], input[type="email"]:not([name="loginfmt"]):not([autocomplete="username"]), input[type="text"]:not([name="loginfmt"]):not([autocomplete="username"])'
const session = '${binding.session}'
const browser = (id: string, action: string, parameters: Record<string, unknown>) => ({
  step_id: id, name: 'workflowCanvas.bindingSteps.' + id, plugin_id: 'local_browser', action,
  output_name: id, parameters: { binding_session: session, ...parameters }
})
const bindingWorkflow = {
  name: 'workflowCanvas.templates.microsoft',
  steps: [
    { step_id: 'eligible', name: 'workflowCanvas.bindingSteps.eligible', plugin_id: 'builtin:condition', action: 'condition', parameters: { condition: '${item.status}', operator: '==', value: 'pending' } },
    { step_id: 'prepare', name: 'workflowCanvas.bindingSteps.prepare', plugin_id: 'mail:prepare_auxiliary_binding', action: 'prepare_auxiliary_binding', output_name: 'binding', parameters: { pair: '${item}' } },
    browser('open', 'open_browser', { url: 'https://account.live.com/proofs/Add?mkt=zh-CN&apt=2', display: 'embedded' }),
    browser('account', 'input_text', { selector: 'input[name="loginfmt"], #usernameEntry, input[autocomplete="username"]', value_source: 'primary_email' }),
    browser('submitAccount', 'click_element', { selector: submit }),
    browser('password', 'input_text', { selector: 'input[name="passwd"], input[autocomplete="current-password"], input[type="password"]:not([autocomplete="new-password"])', value_source: 'password' }),
    browser('submitPassword', 'click_element', { selector: submit }),
    browser('addAddress', 'click_element', { selector: 'button, input[type="submit"], [role="button"]', button_name: '^(添加电子邮件|添加电子邮件地址|Add email|Add an email)$', optional: true, until_selector: auxiliaryInput }),
    browser('address', 'input_text', { selector: auxiliaryInput, value_source: 'auxiliary_address' }),
    browser('requestCode', 'click_element', { selector: submit }),
    { step_id: 'arrival', name: 'workflowCanvas.bindingSteps.arrival', plugin_id: 'mail:wait_email', action: 'wait_email',
      output_name: 'arrival', parameters: { mailbox: '${item.auxiliary}', since: 'previous', timeout: 240, sync_external: true } },
    { step_id: 'waitCode', name: 'workflowCanvas.extraction.title', plugin_id: 'mail:wait_verification_code', action: 'wait_verification_code', output_name: 'code', parameters: { session, timeout: 240 } },
    browser('code', 'input_text', { selector: '#iOttText, input[name="otc"], input[name="code"], input[name="VerificationCode"], input[autocomplete="one-time-code"], input[inputmode="numeric"], input[type="tel"]', value_source: 'verification_code' }),
    browser('submitCode', 'click_element', { selector: submit, optional: true }),
    { step_id: 'verify', name: 'workflowCanvas.bindingSteps.verify', plugin_id: 'mail:check_auxiliary_binding', action: 'check_auxiliary_binding', output_name: 'bound', parameters: { session, timeout: 60 } },
  ]
}

export const taskTemplates: TaskTemplate[] = [{
  id: 'auxiliary',
  title: 'workflowCanvas.templates.microsoft',
  aliases: ['Outlook', 'Hotmail', 'automationWorkflows.auxiliary'],
  steps: [
    { id: 'accounts', plugin_id: 'mail:request_mailboxes', action: 'request_mailboxes', output_name: 'accounts',
      parameters: { source: 'microsoft', mode: 'multiple', allow_generate: false, binding_groups: true }, icon: 'mail', color: 'green' },
    { id: 'addresses', plugin_id: 'mail:request_mailboxes', action: 'request_mailboxes', output_name: 'auxiliary',
      parameters: { source: 'all', mode: 'multiple', allow_generate: true, binding_groups: true }, icon: 'mail', color: 'green' },
    { id: 'choice', plugin_id: 'builtin:condition', action: 'condition', output_name: 'create',
      parameters: { condition: '${auxiliary.generate}', operator: '==', value: true }, icon: 'condition', color: 'orange' },
    { id: 'plan', plugin_id: 'mail:pair_mailboxes', action: 'pair_mailboxes', output_name: 'plan',
      parameters: { primary: '${accounts.items}', auxiliary: '${auxiliary.items}' }, icon: 'file' },
    { id: 'generate', plugin_id: 'mail:generate_mailboxes', action: 'generate_mailboxes', output_name: 'auxiliary',
      parameters: { count: '${plan.missing}', plan: '${plan}', source: 'choose', generation: '${auxiliary.generation}', grouping: '${auxiliary.grouping}' }, icon: 'create' },
    { id: 'pairs', plugin_id: 'mail:pair_mailboxes', action: 'pair_mailboxes', output_name: 'pairs',
      parameters: { primary: '${accounts.items}', auxiliary: '${auxiliary.items}', require_complete: true,
        grouping: '${accounts.grouping}', auxiliary_grouping: '${auxiliary.grouping}' }, icon: 'file' },
    { id: 'processAccounts', plugin_id: 'builtin:loop', action: 'loop', output_name: 'binding',
      parameters: { items: '${pairs.items}', workflow: bindingWorkflow, on_error: 'stop' }, icon: 'loop', color: 'violet' }
  ],
  connections: [
    ['start', 'accounts'], ['accounts', 'addresses'], ['addresses', 'choice'],
    ['choice', 'plan', 'true', 'newSource'], ['choice', 'pairs', 'false', 'existingSource'],
    ['plan', 'generate'], ['generate', 'pairs'], ['pairs', 'processAccounts'], ['processAccounts', 'end']
  ]
}]

export function templateDraft(template: TaskTemplate, t: (key: string) => string) {
  const label = (name: string) => t('workflowCanvas.templates.' + name)
  const draft = normalizeDraft({
    name: t(template.title),
    steps: template.steps.map(({ id, icon, color, ...step }) => ({ ...step, step_id: id,
      name: id === 'processAccounts' ? t('workflowCanvas.bindingSteps.processAccounts') : label(id) }))
  })
  const loop = draft.steps.find(step => step.step_id === 'processAccounts')
  if (loop?.parameters.workflow) {
    const workflow = normalizeDraft(loop.parameters.workflow)
    workflow.name = t(workflow.name)
    for (const step of workflow.steps) step.name = t(step.name)
    const graph = graphOf(workflow)
    for (const node of graph.nodes) if (node.step_id) node.title = workflow.steps.find(step => step.step_id === node.step_id)!.name
    graph.execution = 'graph'; graph.direction = 'horizontal'
    graph.edges = graph.edges.filter(edge => edge.source !== 'step:eligible')
    graph.edges.push({ id: 'eligible-prepare', source: 'step:eligible', target: 'step:prepare', branch: 'true' },
      { id: 'eligible-end', source: 'step:eligible', target: 'end', branch: 'false' })
    arrange(workflow)
    loop.parameters.workflow = workflow
  }
  const graph = graphOf(draft)
  graph.execution = 'graph'
  graph.direction = 'horizontal'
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
