import type { PaletteStep } from './platformNodes'
import { hasExpression } from './configuration'

export const isMailExtractor = (tool?: { plugin_id?: string }) => tool?.plugin_id === 'email_content_extractor'
const typeLabels: Record<string, string> = {
  extract_urls_from_email: 'links',
  extract_emails_from_email: 'addresses',
  extract_phones_from_email: 'phones',
  extract_text_between: 'custom',
  extract_verification_codes_from_email: 'codes'
}
export function extractionLabel(tool: PaletteStep, t: (key: string) => string) {
  const key = typeLabels[tool.action || '']
  return key ? t('workflowCanvas.extraction.' + key) : tool.title
}

// Legacy steps store the return choice in different fields. Reading must not rewrite the draft.
export function resultMode(parameters: Record<string, any> = {}) {
  if (parameters.result_mode) return parameters.result_mode
  if (parameters.filter_conditions?.custom_regex || parameters.return_first === false) return 'all'
  return parameters.return_index ? 'index' : 'first'
}

export function switchExtraction(step: Record<string, any>, tool: Record<string, any>) {
  const previous = step.parameters || {}
  const fields = tool.inputSchema?.properties || {}
  const next: Record<string, any> = {}
  for (const [name, field] of Object.entries<any>(fields)) {
    if (name === 'result_mode') next[name] = resultMode(previous)
    else if (name === 'return_first' && fields.result_mode) continue
    else if (name === 'return_index' && resultMode(previous) !== 'index') continue
    else if (Object.prototype.hasOwnProperty.call(previous, name)) {
      const value = previous[name]
      if (!field.enum || field.enum.includes(value) || hasExpression(String(value))) next[name] = value
    } else if (field.default !== undefined) next[name] = field.default
  }
  step.action = tool.action
  if ('action_key' in step) step.action_key = tool.action
  step.parameters = next
}
