import { afterEach, expect, it, vi } from 'vitest'
import { getClientPlatform } from './clientPlatform'

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['http://localhost/', false, 'web'],
  ['https://zjkdongao.cn/', false, 'web'],
  ['tauri://localhost/', false, 'desktop'],
  ['http://tauri.localhost/', false, 'desktop'],
  ['http://localhost:9996/', true, 'desktop']
])('detects the current client for %s', (url, native, expected) => {
  vi.stubGlobal('window', { location: new URL(url), ...(native && { __TAURI_INTERNALS__: {} }) })
  expect(getClientPlatform()).toBe(expected)
})
