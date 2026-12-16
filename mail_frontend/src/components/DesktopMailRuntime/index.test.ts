import { flushPromises, shallowMount } from '@vue/test-utils'
import { reactive } from 'vue'
import { expect, it, vi } from 'vitest'
import Runtime from './index.vue'
const mocks = vi.hoisted(() => ({ user: null as any, oauthStart: vi.fn(), oauthStop: vi.fn(), syncStart: vi.fn(), syncStop: vi.fn(), cacheStop: vi.fn() }))
vi.mock('@/stores/user', () => ({ useUserStore: () => mocks.user }))
vi.mock('@/composables/useDesktopOAuthKeepAlive', () => ({ useDesktopOAuthKeepAlive: () => ({ start: mocks.oauthStart, stop: mocks.oauthStop }) }))
vi.mock('@/services/desktopExternalMailSync', () => ({ desktopExternalMailSync: { start: mocks.syncStart, stop: mocks.syncStop } }))
vi.mock('@/services/desktopMailboxCache', () => ({ stopDesktopMailboxCache: mocks.cacheStop }))
it('starts for the current desktop identity and stops private state on logout and unmount', async () => {
  vi.clearAllMocks()
  mocks.user = reactive({ isAuthenticated: true, user: { id: 41 } })
  mocks.oauthStart.mockResolvedValue(undefined); mocks.syncStart.mockResolvedValue(undefined); mocks.syncStop.mockResolvedValue(undefined)
  const wrapper = shallowMount(Runtime); await flushPromises()
  expect(mocks.oauthStart).toHaveBeenCalledOnce(); expect(mocks.syncStart).toHaveBeenLastCalledWith(41)
  mocks.user.user.id = 42; await flushPromises()
  expect(mocks.syncStart).toHaveBeenLastCalledWith(42)
  mocks.user.isAuthenticated = false; await flushPromises()
  expect(mocks.oauthStop).toHaveBeenCalledOnce(); expect(mocks.cacheStop).toHaveBeenCalledOnce()
  wrapper.unmount()
  expect(mocks.syncStop).toHaveBeenCalledTimes(2); expect(mocks.cacheStop).toHaveBeenCalledTimes(2)
})
