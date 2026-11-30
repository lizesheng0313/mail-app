import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const socket: any = {
    connected: true,
    on: vi.fn(),
    emit: vi.fn(),
    timeout: vi.fn().mockReturnThis(),
    emitWithAck: vi.fn().mockResolvedValue({ ok: true }),
    removeAllListeners: vi.fn(),
    disconnect: vi.fn()
  }
  socket.on.mockReturnValue(socket)

  return {
    apiGet: vi.fn(),
    apiPost: vi.fn(),
    apiDelete: vi.fn(),
    io: vi.fn(() => socket),
    router: { push: vi.fn() },
    socket,
    userStore: {
      user: null as any,
      isAuthenticated: false
    }
  }
})

vi.mock('@/services/api', () => ({
  default: {
    get: mocks.apiGet,
    post: mocks.apiPost,
    delete: mocks.apiDelete
  },
  getApiBaseURL: () => '/mail-api/v1',
  handleSessionUnauthorized: vi.fn(),
}))

vi.mock('@/stores/user', () => ({
  useUserStore: () => mocks.userStore
}))

vi.mock('@/utils/imageUpload', () => ({
  uploadImageFile: vi.fn()
}))

vi.mock('@/utils/message', () => ({
  showMessage: vi.fn()
}))

vi.mock('vue-router', () => ({
  useRouter: () => mocks.router
}))

vi.mock('socket.io-client', () => ({
  io: mocks.io
}))

import FloatingLiveChat from '../index.vue'
import { stopRealtime } from '@/services/realtimeClient'

let serverSeq = 0
const deliverChatState = async (payload: unknown) => {
  serverSeq++
  const receive = mocks.socket.on.mock.calls.find(([name]) => name === 'realtime_event')![1]
  receive({ epoch: 'boot', scope: `user:${mocks.userStore.user.id}`, stream: 'chat-stream',
    seq: serverSeq, event: 'chat_state_changed', payload })
  await flushPromises()
}

const conversations = [
  {
    user: {
      id: 101,
      display_name: '客户甲',
      email: 'customer-a@example.com',
      is_admin: false,
      avatar_text: '甲'
    },
    is_online: true,
    unread_count: 2,
    last_message: {
      content: '请帮我看一下这个问题',
      created_at_ms: 1710000000000
    }
  },
  {
    user: {
      id: 102,
      display_name: '客户乙',
      email: 'customer-b@example.com',
      is_admin: false,
      avatar_text: '乙'
    },
    is_online: false,
    unread_count: 0,
    last_message: {
      content: '谢谢',
      created_at_ms: 1710000000000
    }
  }
]

const configureApi = () => {
  mocks.apiGet.mockImplementation(async (url: string) => {
    if (url === '/live-chat/conversations') {
      return { code: 0, data: { items: structuredClone(conversations) } }
    }
    if (url === '/live-chat/summary') {
      return { code: 0, data: { online_count: 2, unread_count: 0 } }
    }
    return {
      code: 0,
      data: {
        items: [],
        next_before_message_id: 0,
        has_more: false,
        online_count: 2,
        unread_count: 0
      }
    }
  })
  mocks.apiPost.mockResolvedValue({ code: 0, data: {} })
  mocks.apiDelete.mockResolvedValue({ code: 0, data: {} })
}

const setViewport = (isCompact: boolean) => {
  window.matchMedia = vi.fn(() => ({
    matches: isCompact,
    media: '(max-width: 639px)',
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  })) as any
}

const configureUnreadInbox = () => {
  const contacts = structuredClone(conversations)
  contacts[1].unread_count = 3
  const unread = () => contacts.reduce((total, contact) => total + contact.unread_count, 0)
  mocks.apiGet.mockImplementation(async (url: string, options?: any) => {
    if (url === '/live-chat/conversations') {
      return { code: 0, data: { items: structuredClone(contacts), unread_count: unread() } }
    }
    if (url === '/live-chat/messages') {
      const customerId = options?.params?.conversation_user_id || 101
      return { code: 0, data: {
        unread_count: unread(), has_more: false,
        items: [{ id: customerId + 400, content: '客户问题', created_at_ms: Date.now(), user: contacts.find(item => item.user.id === customerId)!.user }],
      } }
    }
    return { code: 0, data: { items: [], unread_count: 0 } }
  })
  mocks.apiPost.mockImplementation(async (url: string, payload: any) => {
    if (url === '/live-chat/read') {
      contacts.find(contact => contact.user.id === payload.conversation_user_id)!.unread_count = 0
    }
    return { code: 0, data: { unread_count: unread() } }
  })
  return contacts
}

describe('FloatingLiveChat admin conversation layout', () => {
  let wrapper: ReturnType<typeof mount> | null = null

  beforeEach(() => {
    stopRealtime()
    serverSeq = 0
    localStorage.clear()
    localStorage.setItem('token', 'test-session')
    mocks.userStore.user = {
      id: 1,
      display_name: '管理员',
      email: 'admin@example.com',
      is_admin: true,
      avatar_text: '管'
    }
    mocks.userStore.isAuthenticated = true
    mocks.socket.connected = true
    mocks.apiGet.mockReset()
    mocks.apiPost.mockReset()
    mocks.apiDelete.mockReset()
    mocks.socket.on.mockClear()
    mocks.socket.emitWithAck.mockReset().mockImplementation(async (event: string) => event === 'realtime_sync'
      ? { ok: true, epoch: 'boot', reset: false, heads: {
        [`user:${mocks.userStore.user.id}`]: { stream: 'chat-stream', seq: serverSeq }
      }, events: [] }
      : { ok: true })
    mocks.socket.disconnect.mockClear()
    mocks.io.mockClear()
    configureApi()
    setViewport(false)
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    stopRealtime()
    vi.useRealTimers()
  })

  it('loads only contacts until the administrator explicitly selects a customer', async () => {
    wrapper = mount(FloatingLiveChat)
    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="admin-conversation-list"]').text()).toContain('客户甲')
    expect(wrapper.get('[data-testid="admin-conversation-list"]').text()).toContain(
      '请帮我看一下这个问题'
    )
    expect(wrapper.get('[data-testid="admin-chat-pane"]').text()).toContain('请先在左侧选择客户会话。')
    expect(mocks.apiGet.mock.calls.some(([url]) => url === '/live-chat/messages')).toBe(false)
    expect(mocks.apiPost).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="admin-chat-pane"]').classes()).toContain('min-h-0')

    const customerB = wrapper.get('[data-testid="admin-conversation-item-102"]')
    await customerB.trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="admin-chat-pane"]').text()).toContain('客户乙')
    expect(mocks.apiGet).toHaveBeenCalledWith('/live-chat/messages', expect.objectContaining({
      params: { limit: 60, conversation_user_id: 102 },
    }))
  })

  it('shows the contact list first on mobile and supports returning from chat', async () => {
    setViewport(true)
    wrapper = mount(FloatingLiveChat)
    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="admin-conversation-list"]').classes()).not.toContain('hidden')
    expect(wrapper.get('[data-testid="admin-chat-pane"]').classes()).toContain('hidden')

    const customerA = wrapper.get('[data-testid="admin-conversation-item-101"]')
    await customerA.trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="admin-chat-pane"]').classes()).not.toContain('hidden')
    await wrapper.get('[data-testid="admin-chat-back"]').trigger('click')
    expect(wrapper.get('[data-testid="admin-chat-pane"]').classes()).toContain('hidden')
  })

  it('searches a user for a private message without adding an empty conversation', async () => {
    mocks.apiGet.mockImplementation(async (url: string) => {
      if (url === '/live-chat/conversations') {
        return { code: 0, data: { items: conversations } }
      }
      if (url === '/live-chat/users/search') {
        return {
          code: 0,
          data: {
            items: [{
              user: {
                id: 103,
                display_name: '客户丙',
                email: 'customer-c@example.com',
                is_admin: false,
                avatar_text: '丙'
              },
              is_online: true
            }]
          }
        }
      }
      return {
        code: 0,
        data: {
          items: [],
          next_before_message_id: 0,
          has_more: false,
          online_count: 3,
          unread_count: 0
        }
      }
    })

    wrapper = mount(FloatingLiveChat)
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()

    const searchInput = wrapper.get('[data-testid="admin-user-search-input"]')
    await searchInput.setValue('customer-c')
    await wrapper.get('[data-testid="admin-user-search-button"]').trigger('click')
    await flushPromises()

    expect(mocks.apiGet).toHaveBeenCalledWith(
      '/live-chat/users/search',
      expect.objectContaining({ params: { keyword: 'customer-c' } }),
    )
    expect(wrapper.get('[data-testid="admin-user-search-result"]').text()).toContain('客户丙')
    expect(wrapper.find('[data-testid="admin-conversation-item-103"]').exists()).toBe(false)

    await wrapper.get('[data-testid="admin-user-search-result"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="admin-chat-pane"]').text()).toContain('客户丙')
    expect(wrapper.find('[data-testid="admin-conversation-item-103"]').exists()).toBe(false)
  })

  it('keeps the ordinary user experience as a single chat pane', async () => {
    mocks.userStore.user = {
      id: 2,
      display_name: '普通用户',
      email: 'user@example.com',
      is_admin: false,
      avatar_text: '用'
    }
    setViewport(false)
    wrapper = mount(FloatingLiveChat)
    await wrapper.find('button').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="admin-conversation-list"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="admin-chat-pane"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('还没有客服消息。')
    expect(wrapper.text()).not.toContain('只有你和管理员能看到这段对话。')
  })

  it('shows a launcher unread indicator when an inactive customer sends a message', async () => {
    wrapper = mount(FloatingLiveChat)
    await flushPromises()

    const chatEventRegistration = mocks.socket.on.mock.calls.find(
      ([eventName]) => eventName === 'chat_event'
    )
    expect(chatEventRegistration).toBeTruthy()

    const originalGet = mocks.apiGet.getMockImplementation()!
    mocks.apiGet.mockImplementation((url: string) => url === '/live-chat/conversations'
      ? Promise.resolve({ code: 0, data: { items: structuredClone(conversations), unread_count: 3 } })
      : originalGet(url))

    await chatEventRegistration![1]({
      type: 'message',
      message: {
        id: 501,
        content: '有新的客户问题',
        attachments: [],
        created_at_ms: 1710000000000,
        recipient_user_id: null,
        user: {
          id: 101,
          display_name: '客户甲',
          email: 'customer-a@example.com',
          is_admin: false,
          avatar_text: '甲'
        }
      }
    })
    await flushPromises()

    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('3')
  })

  it('keeps the launcher available and lets the user drag it', async () => {
    wrapper = mount(FloatingLiveChat)
    await flushPromises()

    expect(wrapper.find('[aria-label="隐藏在线客服入口"]').exists()).toBe(false)
    const launcher = wrapper.get('[data-testid="chat-launcher"]')
    launcher.element.dispatchEvent(new MouseEvent('pointerdown', {
      bubbles: true,
      button: 0,
      clientX: 900,
      clientY: 700
    }))
    window.dispatchEvent(new MouseEvent('pointermove', {
      clientX: 820,
      clientY: 620
    }))
    window.dispatchEvent(new MouseEvent('pointerup', {
      clientX: 820,
      clientY: 620
    }))
    await flushPromises()

    expect(launcher.attributes('style')).toContain('translate3d(-80px, -80px, 0)')
    expect(localStorage.getItem('live_chat_launcher_position')).toContain('-80')
  })

  it('keeps the message panel scrollable without jumping when the user is reading older messages', async () => {
    mocks.userStore.user = {
      id: 2,
      display_name: '普通用户',
      email: 'user@example.com',
      is_admin: false,
      avatar_text: '用'
    }
    wrapper = mount(FloatingLiveChat)
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()

    const container = wrapper.get('[data-testid="chat-message-container"]')
    expect(container.classes()).toContain('scrollbar-stable')

    Object.defineProperties(container.element, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 900 }
    })
    container.element.scrollTop = 0

    const chatEventRegistration = mocks.socket.on.mock.calls.find(
      ([eventName]) => eventName === 'chat_event'
    )
    await chatEventRegistration![1]({
      type: 'message',
      message: {
        id: 502,
        content: '新的客服消息',
        attachments: [],
        created_at_ms: 1710000000000,
        recipient_user_id: null,
        user: {
          id: 1,
          display_name: '管理员',
          email: 'admin@example.com',
          is_admin: true,
          avatar_text: '管'
        }
      }
    })
    await flushPromises()

    expect(container.element.scrollTop).toBe(0)

    container.element.scrollTop = 500
    await chatEventRegistration![1]({
      type: 'message',
      message: {
        id: 503,
        content: '底部的新客服消息',
        attachments: [],
        created_at_ms: 1710000000000,
        recipient_user_id: null,
        user: {
          id: 1,
          display_name: '管理员',
          email: 'admin@example.com',
          is_admin: true,
          avatar_text: '管'
        }
      }
    })
    await flushPromises()

    expect(container.element.scrollTop).toBe(900)
  })

  it('opens the first chat at the bottom after history loading completes', async () => {
    mocks.userStore.user = {
      id: 2,
      display_name: '普通用户',
      email: 'user@example.com',
      is_admin: false,
      avatar_text: '用'
    }

    let resolveHistory: ((response: any) => void) | null = null
    const historyResponse = new Promise((resolve) => {
      resolveHistory = resolve
    })
    mocks.apiGet.mockImplementation((url: string) => {
      if (url === '/live-chat/messages') return historyResponse
      if (url === '/live-chat/summary') {
        return Promise.resolve({ code: 0, data: { online_count: 2, unread_count: 0 } })
      }
      return Promise.resolve({ code: 0, data: {} })
    })

    wrapper = mount(FloatingLiveChat)
    const opening = wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()

    const container = wrapper.get('[data-testid="chat-message-container"]')
    Object.defineProperties(container.element, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 900 }
    })
    container.element.scrollTop = 0

    resolveHistory?.({
      code: 0,
      data: {
        items: [
          {
            id: 504,
            content: '历史消息',
            attachments: [],
            created_at_ms: 1710000000000,
            recipient_user_id: null,
            user: {
              id: 1,
              display_name: '管理员',
              email: 'admin@example.com',
              is_admin: true,
              avatar_text: '管'
            }
          }
        ],
        next_before_message_id: 504,
        has_more: false,
        online_count: 2,
        unread_count: 0
      }
    })
    await opening
    await flushPromises()

    expect(container.element.scrollTop).toBe(900)
  })

  it('removes a customer from the list without deleting the conversation history', async () => {
    wrapper = mount(FloatingLiveChat)
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()

    await wrapper.get('[data-testid="admin-remove-conversation-101"]').trigger('click')
    await flushPromises()

    expect(mocks.apiDelete).toHaveBeenCalledWith('/live-chat/conversations/101')
    expect(wrapper.find('[data-testid="admin-conversation-item-101"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="admin-conversation-list"]').text()).toContain('客户乙')
  })

  it('counts existing unread customer messages immediately after login', async () => {
    configureUnreadInbox()
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('5')
    expect(mocks.apiPost).not.toHaveBeenCalled()
  })

  it('only clears the selected customer and retains other customers on the launcher', async () => {
    configureUnreadInbox()
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="admin-conversation-unread-102"]').text()).toBe('3')
    await wrapper.get('[aria-label="关闭在线客服"]').trigger('click')
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('3')
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-102"]').trigger('click')
    await flushPromises()
    await wrapper.get('[aria-label="关闭在线客服"]').trigger('click')
    expect(wrapper.find('[data-testid="chat-launcher-unread"]').exists()).toBe(false)
  })

  it('preserves unread badges when the read acknowledgement fails', async () => {
    configureUnreadInbox()
    mocks.apiPost.mockRejectedValue(new Error('offline'))
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="admin-conversation-unread-101"]').text()).toBe('2')
    await wrapper.get('[aria-label="关闭在线客服"]').trigger('click')
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('5')
  })

  it('does not poll conversations or history while the socket is connected', async () => {
    vi.useFakeTimers()
    configureUnreadInbox()
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    mocks.socket.on.mock.calls.find(([name]) => name === 'connect')![1]()
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
    await flushPromises()
    mocks.apiGet.mockClear()
    mocks.apiPost.mockClear()

    await vi.advanceTimersByTimeAsync(120000)
    await flushPromises()
    expect(mocks.apiGet).not.toHaveBeenCalled()
    expect(mocks.apiPost).not.toHaveBeenCalled()
  })

  it('does not poll a regular users summary while the socket is connected', async () => {
    vi.useFakeTimers()
    mocks.userStore.user = { id: 2, is_admin: false }
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    expect(mocks.apiGet.mock.calls.filter(([url]) => url === '/live-chat/summary')).toHaveLength(1)
    mocks.socket.on.mock.calls.find(([name]) => name === 'connect')![1]()
    await flushPromises()
    mocks.apiGet.mockClear()

    await vi.advanceTimersByTimeAsync(120000)
    await flushPromises()
    expect(mocks.apiGet).not.toHaveBeenCalled()
  })

  it('keeps the shared socket when the chat is hidden on a route and does not mark hidden messages read', async () => {
    configureUnreadInbox()
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    const connect = mocks.socket.on.mock.calls.find(([name]) => name === 'connect')![1]
    connect()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
    await flushPromises()
    mocks.apiPost.mockClear()
    mocks.socket.disconnect.mockClear()

    await wrapper.setProps({ active: false })
    expect(wrapper.attributes('style')).toContain('display: none')
    const event = mocks.socket.on.mock.calls.find(([name]) => name === 'chat_event')![1]
    event({ type: 'message', message: {
      id: 602, content: '隐藏客服时的新消息', created_at_ms: Date.now(), user: conversations[0].user,
    } })
    await flushPromises()
    expect(mocks.apiPost).not.toHaveBeenCalled()
    expect(mocks.socket.emitWithAck.mock.calls.some(([event]) => event === 'online_session_heartbeat')).toBe(false)
    await wrapper.setProps({ active: true })
    expect(wrapper.attributes('style')).not.toContain('display: none')
    expect(mocks.io).toHaveBeenCalledTimes(1)
    expect(mocks.socket.disconnect).not.toHaveBeenCalled()
  })

  it('does not poll while disconnected and recovers unread counts on reconnect', async () => {
    vi.useFakeTimers()
    mocks.socket.connected = false
    const contacts = configureUnreadInbox()
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    mocks.apiGet.mockClear()
    contacts[1].unread_count = 4
    await vi.advanceTimersByTimeAsync(29999)
    expect(mocks.apiGet).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.apiGet).not.toHaveBeenCalled()
    mocks.socket.connected = true
    mocks.socket.on.mock.calls.find(([name]) => name === 'connect')![1]()
    await flushPromises()
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('6')
    expect(mocks.apiPost).not.toHaveBeenCalled()

    mocks.socket.connected = true
    mocks.apiGet.mockClear()
    await vi.advanceTimersByTimeAsync(60000)
    expect(mocks.apiGet).not.toHaveBeenCalled()
  })

  it('does not poll while disconnected in a hidden browser page', async () => {
    vi.useFakeTimers()
    mocks.socket.connected = false
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    mocks.apiGet.mockClear()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    try {
      await vi.advanceTimersByTimeAsync(60000)
      expect(mocks.apiGet).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    }
  })

  it('refreshes guest unread counts from a socket notification without polling', async () => {
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    const originalGet = mocks.apiGet.getMockImplementation()!
    mocks.apiGet.mockImplementation((url: string, options: any) => {
      if (url === '/live-chat/guest/conversations') {
        return Promise.resolve({ code: 0, data: {
          items: [{ id: 4, last_message: '新游客消息', updated_at_ms: Date.now(), unread_count: 1 }],
          unread_count: 1,
        } })
      }
      return originalGet(url, options)
    })
    const changed = deliverChatState
    await changed({ guest_conversation_id: 4, message_id: 9 })
    await flushPromises()
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('3')
    expect(mocks.apiPost).not.toHaveBeenCalled()
  })

  it('refreshes unread counts for an incoming chat state event', async () => {
    mocks.userStore.user = { id: 2, is_admin: false }
    mocks.apiGet.mockResolvedValue({ code: 0, data: { unread_count: 3 } })
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('3')
    mocks.apiGet.mockResolvedValue({ code: 0, data: { unread_count: 0 } })
    const changed = deliverChatState
    await changed({})
    await flushPromises()
    expect(wrapper.find('[data-testid="chat-launcher-unread"]').exists()).toBe(false)
  })

  it('updates an open guest conversation from push and acknowledges the displayed message', async () => {
    const guestMessages = [{ id: 9, sender_type: 'guest', content: '游客的第一条消息', created_at_ms: Date.now() }]
    const originalGet = mocks.apiGet.getMockImplementation()!
    mocks.apiGet.mockImplementation((url: string, options: any) => {
      if (url === '/live-chat/guest/conversations') {
        return Promise.resolve({ code: 0, data: {
          items: [{ id: 4, last_message: guestMessages.at(-1)!.content, updated_at_ms: Date.now(), unread_count: 1 }],
          unread_count: 1,
        } })
      }
      if (url === '/live-chat/guest/conversations/4/messages') {
        return Promise.resolve({ code: 0, data: { items: structuredClone(guestMessages) } })
      }
      return originalGet(url, options)
    })
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item--4"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="admin-chat-pane"]').text()).toContain('游客的第一条消息')
    mocks.apiGet.mockClear()
    mocks.apiPost.mockClear()

    guestMessages.push({ id: 10, sender_type: 'guest', content: '游客推送的新消息', created_at_ms: Date.now() })
    const changed = deliverChatState
    await changed({ guest_conversation_id: 4, message_id: 10 })
    await flushPromises()
    expect(wrapper.get('[data-testid="admin-chat-pane"]').text()).toContain('游客推送的新消息')
    expect(mocks.apiPost).toHaveBeenCalledWith(
      '/live-chat/guest/conversations/4/read', { last_read_message_id: 10 }, expect.anything(),
    )

    mocks.apiGet.mockClear()
    await changed({ guest_conversation_id: 4, message_id: 0 })
    expect(mocks.apiGet.mock.calls.some(([url]) => url.endsWith('/messages'))).toBe(false)
  })

  it('does not mark messages read while only the mobile contact list is visible', async () => {
    vi.useFakeTimers()
    configureUnreadInbox()
    setViewport(true)
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(5000)
    await flushPromises()
    await wrapper.get('[aria-label="关闭在线客服"]').trigger('click')
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('5')
    expect(mocks.apiPost).not.toHaveBeenCalled()
  })

  it('keeps window switches quiet and recovers unread counts on a socket reconnect', async () => {
    const contacts = configureUnreadInbox()
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    contacts[1].unread_count = 5
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('5')
    const disconnect = mocks.socket.on.mock.calls.find(([name]) => name === 'disconnect')![1]
    const connect = mocks.socket.on.mock.calls.find(([name]) => name === 'connect')![1]
    disconnect()
    contacts[1].unread_count = 6
    connect()
    await flushPromises()
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('8')
    expect(mocks.io).toHaveBeenCalledTimes(1)
  })

  it('does not query chat history or contacts on focus and visibility changes', async () => {
    configureUnreadInbox()
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    mocks.socket.on.mock.calls.find(([name]) => name === 'connect')![1]()
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
    await flushPromises()
    mocks.apiGet.mockClear()

    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(mocks.apiGet).not.toHaveBeenCalled()
  })

  it('ignores a repeated socket delivery of the same customer message', async () => {
    const contacts = configureUnreadInbox()
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    contacts[0].unread_count = 3
    const event = mocks.socket.on.mock.calls.find(([name]) => name === 'chat_event')![1]
    const payload = { type: 'message', message: {
      id: 600, content: '新的问题', created_at_ms: Date.now(), user: contacts[0].user,
    } }
    event(payload)
    await flushPromises()
    const refreshes = mocks.apiGet.mock.calls.length
    event(payload)
    await flushPromises()
    expect(wrapper.get('[data-testid="chat-launcher-unread"]').text()).toBe('6')
    expect(mocks.apiGet.mock.calls).toHaveLength(refreshes)
  })

  it('keeps messages unread when they arrive while the browser page is hidden', async () => {
    configureUnreadInbox()
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
    await flushPromises()
    mocks.apiPost.mockClear()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    try {
      const event = mocks.socket.on.mock.calls.find(([name]) => name === 'chat_event')![1]
      event({ type: 'message', message: {
        id: 601, content: '后台收到的新消息', created_at_ms: Date.now(), user: conversations[0].user,
      } })
      await flushPromises()
      expect(mocks.apiPost).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    }
  })

  it('distinguishes todays message from the customers June history', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-11T18:00:00'))
    configureUnreadInbox()
    const originalGet = mocks.apiGet.getMockImplementation()!
    mocks.apiGet.mockImplementation((url: string, options: any) => url === '/live-chat/messages'
      ? Promise.resolve({ code: 0, data: { items: [
          { id: 83, content: '旧消息', created_at_ms: new Date('2026-06-25T14:11:00').getTime(), user: conversations[0].user },
          { id: 167, content: '新消息', created_at_ms: new Date('2026-10-11T14:50:00').getTime(), user: conversations[0].user },
        ], unread_count: 5 } })
      : originalGet(url, options))
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('2026-06-25 14:11')
    expect(wrapper.text()).toContain('今天 14:50')
  })

  it('separates distant messages and groups only nearby messages from the same sender', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-11T09:00:00'))
    const originalGet = mocks.apiGet.getMockImplementation()!
    const customer = conversations[0].user
    const history = [
      { id: 1, content: '十月的问题', created_at_ms: new Date('2026-10-05T13:44:00').getTime(), user: customer },
      { id: 2, content: '昨天的问题', created_at_ms: new Date('2026-11-10T23:54:00').getTime(), user: customer },
      { id: 3, content: '补充说明', created_at_ms: new Date('2026-11-10T23:54:30').getTime(), user: customer },
      { id: 4, content: '客服回复', created_at_ms: new Date('2026-11-10T23:54:45').getTime(), user: mocks.userStore.user },
      { id: 5, content: '五分钟后的回复', created_at_ms: new Date('2026-11-10T23:59:45').getTime(), user: mocks.userStore.user },
    ]
    mocks.apiGet.mockImplementation((url: string, options: any) => url === '/live-chat/messages'
      ? Promise.resolve({ code: 0, data: { items: history, unread_count: 0 } })
      : originalGet(url, options))
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('[data-testid="chat-time-separator"]').map(item => item.text())).toEqual([
      '2026-10-05 13:44', '昨天 23:54', '昨天 23:59',
    ])
    expect(wrapper.get('[data-testid="chat-message-2"]').find('[data-testid="chat-message-avatar"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="chat-message-3"]').find('[data-testid="chat-message-avatar"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="chat-message-3"]').find('[data-testid="chat-message-sender"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="chat-message-4"]').find('[data-testid="chat-message-sender"]').text()).toContain('管理员')
    expect(wrapper.get('[data-testid="chat-message-5"]').find('[data-testid="chat-message-avatar"]').exists()).toBe(true)
    for (const item of history) expect(wrapper.get(`[data-testid="chat-message-${item.id}"]`).text()).toContain(item.content)
  })

  it.each([true, false])('persists and receives the other partys receipts without refreshing or rewinding (admin=%s)', async isAdmin => {
    const customerId = 101
    const self = isAdmin ? mocks.userStore.user : conversations[0].user
    mocks.userStore.user = self
    const originalGet = mocks.apiGet.getMockImplementation()!
    mocks.apiGet.mockImplementation((url: string, options: any) => url === '/live-chat/messages'
      ? Promise.resolve({ code: 0, data: { items: [
        { id: 10, content: '已查看', user: self, is_read: true, created_at_ms: 1000 },
        { id: 11, content: '待查看', user: self, is_read: false, created_at_ms: 2000 },
        { id: 12, content: '稍后发送', user: self, is_read: false, created_at_ms: 3000 },
      ] } })
      : originalGet(url, options))
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    if (isAdmin) {
      await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
      await flushPromises()
    }
    expect(wrapper.get('[data-testid="chat-read-status-10"]').text()).toBe('已读')
    expect(wrapper.get('[data-testid="chat-read-status-11"]').text()).toBe('未读')
    mocks.socket.on.mock.calls.find(([name]) => name === 'connect')![1]()
    await flushPromises()
    mocks.apiGet.mockClear()
    mocks.apiPost.mockClear()
    const receipt = { type: 'read_receipt', conversation_user_id: customerId, guest_conversation_id: 0,
      reader_type: isAdmin ? 'customer' : 'admin', last_read_message_id: 11 }
    await deliverChatState({ ...receipt, conversation_user_id: 102 })
    expect(wrapper.get('[data-testid="chat-read-status-11"]').text()).toBe('未读')
    await deliverChatState(receipt)
    expect(wrapper.get('[data-testid="chat-read-status-11"]').text()).toBe('已读')
    expect(wrapper.get('[data-testid="chat-read-status-12"]').text()).toBe('未读')
    await deliverChatState({ ...receipt, last_read_message_id: 10 })
    expect(wrapper.get('[data-testid="chat-read-status-11"]').text()).toBe('已读')
    expect(mocks.apiGet).not.toHaveBeenCalled()
    expect(mocks.apiPost).not.toHaveBeenCalled()
    if (isAdmin) {
      await wrapper.get('[data-testid="admin-conversation-item-102"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="chat-read-status-11"]').text()).toBe('未读')
    }
  })

  it.each([true, false])('recovers receipts after reconnect while reading older messages (admin=%s)', async isAdmin => {
    let peerRead = 0
    if (!isAdmin) mocks.userStore.user = conversations[0].user
    const originalGet = mocks.apiGet.getMockImplementation()!
    mocks.apiGet.mockImplementation((url: string, options: any) => {
      if (url === '/live-chat/messages') return Promise.resolve({ code: 0, data: { items: [
        { id: 11, content: '发送的消息', user: mocks.userStore.user, created_at_ms: 1000, is_read: false },
      ] } })
      if (url === '/live-chat/conversations') return Promise.resolve({ code: 0, data: {
        items: structuredClone(conversations).map(contact => ({ ...contact, peer_last_read_message_id: peerRead })),
      } })
      if (url === '/live-chat/summary') return Promise.resolve({ code: 0, data: { peer_last_read_message_id: peerRead } })
      return originalGet(url, options)
    })
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    if (isAdmin) {
      await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
      await flushPromises()
    }
    const container = wrapper.get('[data-testid="chat-message-container"]').element
    Object.defineProperties(container, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 200 },
      scrollTop: { configurable: true, writable: true, value: 100 },
    })
    peerRead = 11
    mocks.apiGet.mockClear()
    mocks.apiPost.mockClear()
    mocks.socket.on.mock.calls.find(([name]) => name === 'connect')![1]()
    await flushPromises()
    expect(wrapper.get('[data-testid="chat-read-status-11"]').text()).toBe('已读')
    expect(container.scrollTop).toBe(100)
    expect(mocks.apiGet.mock.calls.some(([url]) => url === '/live-chat/messages')).toBe(false)
    expect(mocks.apiPost).not.toHaveBeenCalled()
  })

  it('starts a new dated group across midnight even when the sender continues within a minute', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-11T09:00:00'))
    const originalGet = mocks.apiGet.getMockImplementation()!
    mocks.apiGet.mockImplementation((url: string, options: any) => url === '/live-chat/messages'
      ? Promise.resolve({ code: 0, data: { items: [
          { id: 1, content: '午夜前', created_at_ms: new Date('2026-11-10T23:59:50').getTime(), user: conversations[0].user },
          { id: 2, content: '午夜后', created_at_ms: new Date('2026-11-11T00:00:10').getTime(), user: conversations[0].user },
        ], unread_count: 0 } })
      : originalGet(url, options))
    wrapper = mount(FloatingLiveChat)
    await flushPromises()
    await wrapper.get('[data-testid="chat-launcher"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="admin-conversation-item-101"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('[data-testid="chat-time-separator"]').map(item => item.text())).toEqual(['昨天 23:59', '今天 00:00'])
    expect(wrapper.findAll('[data-testid="chat-message-avatar"]')).toHaveLength(2)
  })
})
