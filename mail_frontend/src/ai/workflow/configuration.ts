export type ConfigField = {
  key: string; scope: 'parameters' | 'step'; schema: Record<string, any>; required?: boolean
}
export const fieldId = (field: ConfigField) => `${field.scope}:${field.key}`
export const hasExpression = (value: unknown) => typeof value === 'string' && (value.includes('${') || value.includes('{{'))
const isExpressionValue = (value: string) => /^\s*(\$\{[^}]+\}|\{\{[\s\S]+?\}\})\s*$/.test(value)
const fieldType = (schema: Record<string, any>) => {
  const types = Array.isArray(schema.type) ? schema.type.filter((type: string) => type !== 'null') : []
  return types.length === 1 ? types[0] : schema.type
}
export function findActionTool(step: Record<string, any> | undefined, tools: any[]) {
  if (!step) return undefined
  const plugin = step.plugin_id === 'web_crawler_plugin' || step.plugin_id?.startsWith('browser:') ? 'web_crawler' : step.plugin_id
  const aliases: Record<string, string> = {
    navigate: 'navigate_to_url', fill: 'input_text', click: 'click_element', screenshot: 'capture_screenshot',
    wait_for: 'wait_element', select: 'select_dropdown', select_option: 'select_dropdown'
  }
  const action = plugin === 'web_crawler' ? aliases[step.action] || step.action : step.action
  return tools.find(tool => tool.plugin_id === plugin && tool.action === action)
}
export function parameterFields(step: Record<string, any>, tool?: any): ConfigField[] {
  const properties = tool?.inputSchema?.properties || {}
  return [...new Set([...Object.keys(properties), ...Object.keys(step.parameters || {})])]
    .map(key => {
      // browser:fill used "value" before the crawler renamed it to "text".
      const schemaKey = step.plugin_id === 'browser:fill' && key === 'value' ? 'text' : key
      const value = step.parameters?.[key]
      const inferred = value === null || value === undefined ? {} : {
        type: Array.isArray(value) ? 'array' : typeof value === 'object' ? 'object' : typeof value
      }
      return { key, scope: 'parameters' as const, schema: properties[schemaKey] || inferred,
        required: tool?.inputSchema?.required?.includes(schemaKey) || false }
    })
    .filter(field => !(step.plugin_id === 'browser:fill' && field.key === 'text' && 'value' in (step.parameters || {}) && !('text' in step.parameters)))
    .sort((a, b) => (a.schema.order ?? 100) - (b.schema.order ?? 100))
}
export const runtimeFields: ConfigField[] = [
  { key: 'output_name', scope: 'step', schema: { type: 'string' } },
  { key: 'timeout', scope: 'step', schema: { type: 'integer', default: 300, minimum: 1, maximum: 300 } },
  { key: 'retry_count', scope: 'step', schema: { type: 'integer', default: 0, minimum: 0, maximum: 5 } },
  { key: 'config', scope: 'step', schema: { type: 'object', default: {} } }
]
export const fieldValue = (step: Record<string, any>, field: ConfigField) =>
  field.scope === 'parameters' ? step.parameters?.[field.key] : step[field.key]
export function formatField(value: any, schema: Record<string, any>) {
  if (value === undefined) value = schema.default
  if (value === undefined) return ''
  return typeof value === 'string' && (schema.type === 'string' || schema.enum || isExpressionValue(value) ||
    ['number', 'integer', 'boolean'].includes(schema.type) && hasExpression(value) ||
    Array.isArray(schema.type) && schema.type.includes('string')) ? value : JSON.stringify(value, null, 2)
}
export function fieldKind(field: ConfigField, text: string) {
  const schema = field.schema
  const type = fieldType(schema)
  if (isExpressionValue(text) && type !== 'string') return 'text'
  if (schema.enum) return 'select'
  if (type === 'boolean') return 'boolean'
  if (type === 'number' || type === 'integer') return 'number'
  if (type === 'string') return ['json_string', 'input', 'message', 'text', 'condition', 'content', 'note', 'remark'].includes(field.key) ? 'textarea' : 'text'
  return 'json'
}
export function parseField(raw: string, field: ConfigField): { value?: any; error?: string } {
  const schema = field.schema
  const type = fieldType(schema)
  if (raw === '' || type !== 'string' && !raw.trim()) return field.required ? { value: '', error: 'required' } : { value: undefined }
  if (raw === 'null' && Array.isArray(schema.type) && schema.type.includes('null')) return { value: null }
  if (field.scope === 'parameters' && (isExpressionValue(raw) ||
      ['string', 'number', 'integer', 'boolean'].includes(type) && hasExpression(raw))) return { value: raw }
  let value: any = raw
  if (schema.enum) {
    value = schema.enum.find((item: any) => String(item) === raw)
    if (value === undefined) return { error: 'invalidValue' }
  } else if (type === 'boolean') {
    if (!['true', 'false'].includes(raw)) return { error: 'invalidValue' }
    value = raw === 'true'
  } else if (type === 'number' || type === 'integer') {
    value = Number(raw)
    if (!Number.isFinite(value) || type === 'integer' && !Number.isInteger(value)) return { error: 'invalidNumber' }
    if (schema.minimum !== undefined && value < schema.minimum || schema.maximum !== undefined && value > schema.maximum ||
        schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) return { error: 'outOfRange' }
  } else if (type !== 'string') {
    const acceptsString = Array.isArray(schema.type) && schema.type.includes('string')
    if (acceptsString && !/^\s*[\[{"]/.test(raw)) return { value: raw }
    try { value = JSON.parse(raw) } catch { return { error: 'invalidJson' } }
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
    if (schema.type && !types.includes(actual)) return { error: 'invalidType' }
  }
  return { value }
}
