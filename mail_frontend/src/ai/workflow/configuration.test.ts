import { describe, expect, it } from 'vitest'
import { upstreamOutputs } from './configuration'
import { normalizeDraft, graphOf } from './model'
import { fieldKind, findActionTool, formatField, parameterFields, parseField, runtimeFields, type ConfigField } from './configuration'
const field = (schema: any, required = false): ConfigField => ({ key: 'value', scope: 'parameters', schema, required })
describe('workflow parameter parsing', () => {
  it('uses the current edges and output names for reference choices', () => {
    const draft = normalizeDraft({ steps: [
      { step_id: 'a', name: '选择', plugin_id: 'mail:request_mailboxes', action: 'request_mailboxes', output_name: 'input' },
      { step_id: 'b', name: '判断', plugin_id: 'builtin:condition', output_name: 'flag' },
      { step_id: 'c', name: '生成', plugin_id: 'mail:generate_mailboxes' }
    ] })
    const tools = [{ plugin_id: 'mail:request_mailboxes', action: 'request_mailboxes',
      _meta: { outputs: [{ path: 'count', label: '数量', type: 'integer' }] } }]
    const references = () => upstreamOutputs(draft, 'step:c', tools).map(option => option.value)
    expect(references()).toEqual(['${flag}', '${input.count}'])
    draft.steps[0].output_name = 'renamed'
    expect(references()).toContain('${renamed.count}')
    graphOf(draft).edges = graphOf(draft).edges.filter(edge => edge.source !== 'step:a')
    expect(references()).toEqual(['${flag}'])
  })
  it('preserves JSON types, nested variable references, and whole variable expressions', () => {
    expect(parseField('{"token":"${token}","enabled":false,"zero":0,"nil":null}', field({}))).toEqual({
      value: { token: '${token}', enabled: false, zero: 0, nil: null }
    })
    expect(parseField('${result}', field({ type: 'object' }))).toEqual({ value: '${result}' })
    expect(parseField('false', field({ type: 'boolean' }))).toEqual({ value: false })
    expect(parseField('0', field({ type: 'integer' }))).toEqual({ value: 0 })
    expect(parseField('null', field({}))).toEqual({ value: null })
    expect(parseField(' ', field({ type: 'string' }))).toEqual({ value: ' ' })
    expect(parseField('[]', field({ type: 'array' }))).toEqual({ value: [] })
    expect(parseField('{"token":"${token}",', field({}))).toEqual({ error: 'invalidJson' })
    const rawBody = 'token=${token}'
    expect(parseField(formatField(rawBody, {}), field({}))).toEqual({ value: rawBody })
  })
  it('validates types and ranges and distinguishes missing values from false and zero', () => {
    expect(parseField('', field({}))).toEqual({ value: undefined })
    expect(parseField('', field({ type: 'string' }, true))).toMatchObject({ error: 'required' })
    expect(parseField('[]', field({ type: 'object' }))).toEqual({ error: 'invalidType' })
    expect(parseField('1.5', field({ type: 'integer' }))).toEqual({ error: 'invalidNumber' })
    expect(parseField('6', field({ type: 'integer', maximum: 5 }))).toEqual({ error: 'outOfRange' })
    expect(parseField('missing', field({ enum: ['GET', 'POST'] }))).toEqual({ error: 'invalidValue' })
    expect(parseField('${seconds}', runtimeFields.find(item => item.key === 'timeout')!)).toEqual({ error: 'invalidNumber' })
    expect(parseField('1.5', runtimeFields.find(item => item.key === 'timeout')!)).toEqual({ error: 'invalidNumber' })
  })
  it('accepts selectors as strings or arrays and keeps legacy fill parameter aliases', () => {
    expect(parseField('#input', field({ type: ['string', 'array'] }))).toEqual({ value: '#input' })
    expect(parseField('["a","b"]', field({ type: ['string', 'array'] }))).toEqual({ value: ['a', 'b'] })
    expect(parseField('[broken', field({ type: ['string', 'array'] }))).toEqual({ error: 'invalidJson' })
    const step = { plugin_id: 'browser:fill', action: 'fill', parameters: { value: '${name}', selector: '#input' } }
    const tool = { plugin_id: 'web_crawler', action: 'input_text', inputSchema: { properties: { text: { type: 'string' }, selector: { type: 'string' } } } }
    expect(findActionTool(step, [tool])).toBe(tool)
    expect(parameterFields(step, tool).map(item => item.key)).toEqual(['selector', 'value'])
  })
  it('keeps omitted rule updates distinct from explicit null, false, zero and plain strings', () => {
    const priority = field({ type: ['integer', 'null'], minimum: 0 })
    const enabled = field({ type: ['boolean', 'null'] })
    const remark = field({ type: ['string', 'null'] })
    const route = field({ type: ['string', 'null'], enum: ['exact', 'prefix', 'regex', 'catch_all', null] })
    expect(fieldKind(priority, '')).toBe('number')
    expect(fieldKind(enabled, '')).toBe('boolean')
    expect(fieldKind(remark, '')).toBe('text')
    expect(fieldKind(route, '')).toBe('select')
    expect(parseField('', priority)).toEqual({ value: undefined })
    expect(parseField('0', priority)).toEqual({ value: 0 })
    expect(parseField('-1', priority)).toEqual({ error: 'outOfRange' })
    expect(parseField(formatField(false, enabled.schema), enabled)).toEqual({ value: false })
    expect(parseField(formatField(null, remark.schema), remark)).toEqual({ value: null })
    expect(parseField(formatField('订单', remark.schema), remark)).toEqual({ value: '订单' })
    expect(parseField('null', route)).toEqual({ value: null })
  })
})
