import { afterEach, expect, it, vi } from 'vitest'
import { installDialogViewport } from './dialogViewport'

afterEach(() => { vi.unstubAllGlobals() })

it('fits dialogs to keyboard resize and viewport panning, and removes listeners on cleanup', () => {
  const viewport = Object.assign(new EventTarget(), { height: 720, offsetTop: 0 })
  vi.stubGlobal('visualViewport', viewport)
  const stop = installDialogViewport()
  const style = document.documentElement.style
  expect(style.getPropertyValue('--app-dialog-height')).toBe('720px')
  viewport.height = 320
  viewport.offsetTop = 40
  viewport.dispatchEvent(new Event('resize'))
  expect(style.getPropertyValue('--app-dialog-height')).toBe('320px')
  expect(style.getPropertyValue('--app-dialog-top')).toBe('40px')
  stop()
  viewport.dispatchEvent(new Event('scroll'))
  expect(style.getPropertyValue('--app-dialog-height')).toBe('')
})
