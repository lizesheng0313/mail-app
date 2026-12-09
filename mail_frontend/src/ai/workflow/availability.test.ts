import { describe, expect, it } from 'vitest'
import { containsDesktopTool, desktopOnly } from './availability'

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
