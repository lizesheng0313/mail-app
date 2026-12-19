import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  showMessage: vi.fn(),
  socket: {
    connected: false,
    on: vi.fn(),
    removeAllListeners: vi.fn(),
    disconnect: vi.fn(),
    emit: vi.fn(),
  },
}))

vi.mock('@/services/api', () => ({ default: mocks, getApiBaseURL: () => '/mail-api/v1', handleSessionUnauthorized: vi.fn() }))
vi.mock('@/stores/user', () => ({ useUserStore: () => ({ isAuthenticated: true, user: { id: 1, is_admin: true } }) }))
vi.mock('@/utils/message', () => ({ showMessage: mocks.showMessage }))
vi.mock('@/utils/imageUpload', () => ({ uploadImageFile: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/services/realtimeClient', () => ({
  setRealtimeIdentity: vi.fn(), emitRealtime: vi.fn(),
  onRealtimeEvent: (event: string, callback: unknown) => { mocks.socket.on(event, callback); return vi.fn() },
  subscribeRealtime: (_events: string[], callback: unknown) => { mocks.socket.on('chat_state_changed', callback); return vi.fn() },
}))

import FloatingLiveChat from './index.vue'
import { assistantSupportHost } from '@/services/unifiedAssistant'

describe('admin support conversation list', () => {
  afterEach(() => vi.useRealTimers())
  beforeEach(() => {
    assistantSupportHost.value = null
    mocks.get.mockReset().mockImplementation((path: string) => {
      if (path === '/live-chat/conversations') {
        return Promise.resolve({ code: 0, data: { items: [{
          user: { id: 23, display_name: '注册用户', avatar_text: '注', email: '', is_admin: false },
          is_online: false,
          unread_count: 0,
          last_message: { content: '普通消息', created_at_ms: 1000 },
        }] } })
      }
      if (path === '/live-chat/guest/conversations') {
        return Promise.resolve({ code: 0, data: {
          items: [{ id: 4, last_message: '游客消息', updated_at_ms: 2000, unread_count: 2 }],
          unread_count: 2,
        } })
      }
      if (path === '/live-chat/guest/conversations/4/messages') {
        return Promise.resolve({ code: 0, data: { items: [{ id: 9, sender_type: 'guest', content: '游客消息', created_at_ms: 2000 }] } })
      }
      return Promise.resolve({ code: 0, data: { items: [], unread_count: 0, online_count: 0 } })
    })
    mocks.post.mockReset().mockResolvedValue({ code: 0, data: { item: { id: 10 } } })
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn() }),
    })
  })

  it('moves the same launcher into the assistant header and restores its saved position', async () => {
    const host = document.createElement('span')
    document.body.appendChild(host)
    localStorage.setItem('live_chat_launcher_position', JSON.stringify({ x: -120, y: -100 }))
    const wrapper = mount(FloatingLiveChat, { attachTo: document.body })
    try {
      await flushPromises()
      const launcher = wrapper.get('[data-testid="chat-launcher"]').element as HTMLElement
      const floatingStyle = launcher.style.transform
      assistantSupportHost.value = host
      await flushPromises()
      expect(host.querySelector('[data-testid="chat-launcher"]')).toBe(launcher)
      expect(launcher.style.transform).toBe('')
      expect(host.querySelector('[data-testid="chat-launcher-unread"]')?.textContent).toBe('2')
      launcher.click()
      await flushPromises()
      expect(wrapper.get('[data-testid="admin-conversation-list"]').exists()).toBe(true)
      await wrapper.get('[aria-label="关闭在线客服"]').trigger('click')
      await flushPromises()
      expect(host.querySelector('[data-testid="chat-launcher"]')).not.toBeNull()
      assistantSupportHost.value = null
      await flushPromises()
      expect(host.querySelector('[data-testid="chat-launcher"]')).toBeNull()
      expect(wrapper.get('[data-testid="chat-launcher"]').attributes('style')).toContain(floatingStyle)
    } finally {
      wrapper.unmount()
      assistantSupportHost.value = null
      host.remove()
      localStorage.removeItem('live_chat_launcher_position')
    }
  })

  it('shows guest and registered users together and replies from the same pane', async () => {
    const wrapper = mount(FloatingLiveChat)
    await flushPromises()
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('2')
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()

    const items = wrapper.findAll('[data-testid^="admin-conversation-item-"]')
    expect(items).toHaveLength(2)
    expect(items[0].text()).toContain('游客 #4')
    expect(items[0].text()).toContain('游客')
    expect(items[1].text()).toContain('注册用户')
    expect(wrapper.text()).toContain('游客消息')
    expect(wrapper.findAll('button').some(button => button.text().trim() === '游客会话')).toBe(false)
    expect(wrapper.get('[data-testid="admin-chat-pane"]').text()).toContain('请先在左侧选择客户会话。')
    expect(mocks.get.mock.calls.some(([path]) => path.endsWith('/messages'))).toBe(false)
    expect(mocks.post).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="admin-conversation-unread--4"]').text()).toBe('2')

    await items[0].trigger('click')
    await flushPromises()
    expect(mocks.get).toHaveBeenCalledWith(
      '/live-chat/guest/conversations/4/messages',
      expect.anything(),
    )
    expect(mocks.post).toHaveBeenCalledWith(
      '/live-chat/guest/conversations/4/read',
      { last_read_message_id: 9 },
      expect.anything(),
    )
    expect(wrapper.find('[data-testid="admin-conversation-unread--4"]').exists()).toBe(false)

    await wrapper.get('textarea').setValue('收到')
    await wrapper.get('[data-testid="chat-send-button"]').trigger('click')
    await flushPromises()
    expect(mocks.post).toHaveBeenCalledWith(
      '/live-chat/guest/conversations/4/reply',
      { content: '收到' },
      expect.anything(),
    )

    await items[1].trigger('click')
    await flushPromises()
    expect(mocks.get).toHaveBeenCalledWith(
      '/live-chat/messages',
      expect.objectContaining({ params: { limit: 60, conversation_user_id: 23 } }),
    )
    wrapper.unmount()
  })

  it('keeps the red unread badge on an unselected guest conversation', async () => {
    const originalGet = mocks.get.getMockImplementation()!
    mocks.get.mockImplementation((path: string, ...args: unknown[]) => {
      if (path === '/live-chat/guest/conversations') {
        return Promise.resolve({ code: 0, data: {
          items: [{ id: 4, last_message: '游客消息', updated_at_ms: 2000, unread_count: 2 }],
          unread_count: 2,
        } })
      }
      if (path === '/live-chat/conversations') {
        return Promise.resolve({ code: 0, data: { items: [{
          user: { id: 23, display_name: '注册用户', avatar_text: '注', email: '', is_admin: false },
          is_online: false,
          unread_count: 0,
          last_message: { content: '普通消息', created_at_ms: 3000 },
        }] } })
      }
      return originalGet(path, ...args)
    })

    const wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="admin-conversation-unread--4"]').text()).toBe('2')
    wrapper.unmount()
  })
  it('does not repeatedly query conversations while the socket is disconnected', async () => {
    vi.useFakeTimers()
    const wrapper = mount(FloatingLiveChat)
    try {
      await flushPromises()
      const initial = mocks.get.mock.calls.length
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
      expect(mocks.get).toHaveBeenCalledTimes(initial)
      const handler = mocks.socket.on.mock.calls.filter(([name]) => name === 'chat_state_changed').at(-1)?.[1]
      await handler({})
      await flushPromises()
      expect(mocks.get.mock.calls.length).toBeGreaterThan(initial)
    } finally { wrapper.unmount() }
  })

  it('shows when a visitor has read the administrators reply', async () => {
    const originalGet = mocks.get.getMockImplementation()!
    mocks.get.mockImplementation((path: string, ...args: unknown[]) => {
      if (path === '/live-chat/guest/conversations/4/messages') {
        return Promise.resolve({ code: 0, data: { items: [
          { id: 9, sender_type: 'guest', content: '问题', created_at_ms: 1000 },
          { id: 10, sender_type: 'admin', content: '回复', created_at_ms: 2000, is_read: false },
        ] } })
      }
      return originalGet(path, ...args)
    })
    const wrapper = mount(FloatingLiveChat)
    try {
      await flushPromises()
      await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
      await flushPromises()
      await wrapper.get('[data-testid="admin-conversation-item--4"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="chat-read-status-10"]').text()).toBe('未读')
      const handler = mocks.socket.on.mock.calls.filter(([name]) => name === 'chat_state_changed').at(-1)?.[1]
      mocks.get.mockClear()
      mocks.post.mockClear()
      await handler({ type: 'read_receipt', reader_type: 'guest', guest_conversation_id: 4, last_read_message_id: 10 })
      await flushPromises()
      expect(wrapper.get('[data-testid="chat-read-status-10"]').text()).toBe('已读')
      expect(mocks.get).not.toHaveBeenCalled()
      expect(mocks.post).not.toHaveBeenCalled()
    } finally { wrapper.unmount() }
  })

})
