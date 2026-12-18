import { describe, expect, it } from 'vitest'
import { asLocalBrowser, containsDesktopTool, desktopOnly, onlineBrowserSteps } from './availability'
import { normalizeDraft } from './model'

it.each(['embedded', 'external'])('drops obsolete browser display %s in old drafts and nested steps', display => {
  const open = { plugin_id: 'local_browser', action_key: 'open_browser', parameters: { url: 'https://example.org/', display } }
  const steps = [
    open,
    { plugin_id: 'builtin:loop', parameters: { workflow: { steps: [open] } } },
    { plugin_id: 'builtin:set_variable', parameters: { display } },
    { ...open, parameters: { display: 'custom' } }
  ]
  const canvas = { version: 1, nodes: [], edges: [{ id: 'edge1', source: 'start', target: 'end' }] }
  const result = normalizeDraft({ steps, settings: { workflow_canvas: canvas } })
  expect(result.steps[0].parameters).toEqual({ url: open.parameters.url })
  expect(result.steps[1].parameters.workflow.steps[0].parameters).toEqual({ url: open.parameters.url })
  expect(result.steps[2].parameters.display).toBe(display)
  expect(result.steps[3].parameters.display).toBe('custom')
  expect(result.settings.workflow_canvas).toEqual(canvas)
  expect(open.parameters.display).toBe(display)
})

it('moves legacy browser aliases and nested actions together without editing the original', () => {
  const fill = { plugin_id: 'browser:fill', action: 'fill', parameters: { selector: '#q', value: '{{email.subject}}' }, output_name: 'out' }
  const steps = [{ plugin_id: 'builtin:loop', parameters: { workflow: { steps: [fill] } } }]
  const tools = [{ plugin_id: 'local_browser', action: 'input_text', inputSchema: { properties: { selector: {}, text: {} } } }]
  const [step] = onlineBrowserSteps(steps)
  expect(asLocalBrowser(step, tools)).toMatchObject({ plugin_id: 'local_browser', action: 'input_text',
    parameters: { text: '{{email.subject}}', selector: '#q' }, output_name: 'out' })
  expect(asLocalBrowser(step, [])).toBeNull()
  expect(fill.parameters.value).toBe('{{email.subject}}')
})

it('maps legacy iframe nodes to a local frame with the same locator and timeout', () => {
  const step = { plugin_id: 'browser:switch_to_frame', action: 'switch_to_frame',
    parameters: { selector: '#form', timeout: 20 } }
  const tool = { plugin_id: 'local_browser', action: 'enter_frame',
    inputSchema: { properties: { selector: {}, timeout: {} } } }
  expect(asLocalBrowser(step, [tool])).toMatchObject({ plugin_id: 'local_browser', action: 'enter_frame',
    parameters: step.parameters })
})

describe('desktop-only workflow capabilities', () => {
  const action = 'platform_save_local_files_post_0123456789'
  const save = { plugin_id: 'platform:' + action, action }

  it('recognizes catalog metadata and historical save steps before a catalog is loaded', () => {
    expect(desktopOnly({ desktop_only: true })).toBe(true)
    expect(desktopOnly({ _meta: { desktop_only: true } })).toBe(true)
    expect(desktopOnly({ _meta: { path: '/open/v1/files/save-local' } })).toBe(true)
    expect(containsDesktopTool([save], [])).toBe(true)
    expect(desktopOnly({ action: 'platform_export_file_post_0123456789' })).toBe(false)
  })

  it('checks embedded workflows without confusing file contents or variables with actions', () => {
    const nested = { plugin_id: 'builtin:loop', action: 'loop', parameters: { count: 1, workflow: { steps: [save] } } }
    expect(containsDesktopTool([nested], [])).toBe(true)
    expect(containsDesktopTool([{ parameters: { workflows: [{ steps: [save] }] } }], [])).toBe(true)
    expect(containsDesktopTool([{ parameters: { action: save } }], [])).toBe(true)
    expect(containsDesktopTool([{ plugin_id: 'builtin:set_variable', action: 'set_variable',
      parameters: { value: save } }], [])).toBe(false)
    expect(containsDesktopTool([{ parameters: { workflows: 'variable' } }], [])).toBe(false)
  })
})
