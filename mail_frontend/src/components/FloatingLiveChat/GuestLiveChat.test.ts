import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
const realtime = vi.hoisted(() => ({ handlers: {} as Record<string, (payload?: any, event?: string) => unknown>, disconnect: vi.fn(), io: vi.fn() }))
vi.mock('@/services/realtimeClient', () => ({
  registerRealtimeScope: realtime.io,
  subscribeRealtime: (_events: string[], refresh: (payload?: any, event?: string) => unknown) => {
    realtime.handlers.guest_chat_changed = refresh
    realtime.handlers.connect = refresh
    return realtime.disconnect
  },
}))
vi.mock('@/services/api', () => ({
  default: api,
  getApiBaseURL: () => "/mail-api/v1",
  extractApiErrorMessage: (_payload: unknown, fallback: string) => fallback,
}))

import GuestLiveChat from './GuestLiveChat.vue'

describe('visitor support chat', () => {
  beforeEach(() => {
    localStorage.clear()
    realtime.handlers = {}
    realtime.io.mockImplementation(() => realtime.disconnect)
    api.get.mockReset().mockResolvedValue({ code: 0, data: { items: [] } })
    api.post.mockReset().mockResolvedValue({ code: 0, data: { item: { id: 1 } } })
  })

  afterEach(() => { vi.useRealTimers() })

  it('lets a visitor send without login and keeps the same browser token', async () => {
    const wrapper = mount(GuestLiveChat)
    await wrapper.get('button[aria-label="打开在线客服"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('在线客服')
    expect(wrapper.text()).not.toContain('无需登录，直接发送消息')
    await wrapper.get('textarea').setValue('请问邮箱怎么用？')
    await wrapper.get('[data-testid="guest-chat-send"]').trigger('click')
    await flushPromises()

    const token = localStorage.getItem('live_chat_guest_token_v1') || ''
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(localStorage.getItem('guest_visitor_id_v1')).toBe(token)
    expect(api.post).toHaveBeenCalledWith(
      '/live-chat/guest/messages',
      { content: '请问邮箱怎么用？' },
      expect.objectContaining({
        skipAuth: true,
        headers: { 'X-Guest-Chat-Token': token },
      }),
    )
    wrapper.unmount()

    const reopened = mount(GuestLiveChat)
    await reopened.get('button[aria-label="打开在线客服"]').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenCalledWith(
      '/live-chat/guest/messages',
      expect.objectContaining({ headers: { 'X-Guest-Chat-Token': token } }),
    )
    reopened.unmount()
  })

  it('uses separate conversations for separate browser visitor IDs', async () => {
    const first = mount(GuestLiveChat)
    await first.get('button[aria-label="打开在线客服"]').trigger('click')
    await flushPromises()
    await first.get('textarea').setValue('第一位游客')
    await first.get('[data-testid="guest-chat-send"]').trigger('click')
    await flushPromises()
    const firstId = localStorage.getItem('guest_visitor_id_v1')
    first.unmount()

    localStorage.clear()
    const second = mount(GuestLiveChat)
    await second.get('button[aria-label="打开在线客服"]').trigger('click')
    await flushPromises()
    await second.get('textarea').setValue('第二位游客')
    await second.get('[data-testid="guest-chat-send"]').trigger('click')
    await flushPromises()
    const secondId = localStorage.getItem('guest_visitor_id_v1')
    expect(secondId).not.toBe(firstId)
    expect(api.post.mock.calls[0][2].headers['X-Guest-Chat-Token']).toBe(firstId)
    expect(api.post.mock.calls[1][2].headers['X-Guest-Chat-Token']).toBe(secondId)
    second.unmount()
  })
  it('does not poll while open, and receives replies through the visitor socket', async () => {
    vi.useFakeTimers()
    const wrapper = mount(GuestLiveChat)
    try {
      await wrapper.get('button[aria-label="打开在线客服"]').trigger('click')
      await flushPromises()
      const count = api.get.mock.calls.length
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
      expect(api.get).toHaveBeenCalledTimes(count)
      const visitor = localStorage.getItem('live_chat_guest_token_v1')
      expect(realtime.io).toHaveBeenLastCalledWith('guest-chat', { guest_chat_token: visitor })
      api.get.mockResolvedValue({ code: 0, data: { items: [{ id: 2, sender_type: 'admin', content: '客服回复' }] } })
      realtime.handlers.guest_chat_changed()
      await flushPromises()
      expect(api.get).toHaveBeenCalledTimes(count + 1)
      expect(wrapper.text()).toContain('客服回复')
      realtime.handlers.connect()
      await flushPromises()
      expect(api.get).toHaveBeenCalledTimes(count + 2)
      await wrapper.get('button[aria-label="关闭在线客服"]').trigger('click')
      realtime.handlers.guest_chat_changed()
      await flushPromises()
      expect(api.get).toHaveBeenCalledTimes(count + 2)
    } finally { wrapper.unmount() }
    expect(realtime.disconnect).toHaveBeenCalled()
  })

  it('shows separate dated groups in a visitor conversation without repeating nearby sender names', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-11T09:00:00'))
    api.get.mockResolvedValue({ code: 0, data: { items: [
      { id: 1, sender_type: 'guest', content: '之前的问题', created_at_ms: new Date('2026-10-05T13:44:00').getTime() },
      { id: 2, sender_type: 'guest', content: '昨天的问题', created_at_ms: new Date('2026-11-10T23:54:00').getTime() },
      { id: 3, sender_type: 'guest', content: '补充内容', created_at_ms: new Date('2026-11-10T23:54:30').getTime() },
    ] } })
    const wrapper = mount(GuestLiveChat)
    try {
      await wrapper.get('button[aria-label="打开在线客服"]').trigger('click')
      await flushPromises()
      expect(wrapper.findAll('[data-testid="chat-time-separator"]').map(item => item.text())).toEqual(['2026-10-05 13:44', '昨天 23:54'])
      expect(wrapper.findAll('p').filter(item => item.text() === '我')).toHaveLength(2)
      expect(wrapper.text()).toContain('补充内容')
    } finally { wrapper.unmount() }
  })

  it('shows saved receipts and updates only the messages covered by an admin receipt', async () => {
    api.get.mockResolvedValue({ code: 0, data: { items: [
      { id: 1, sender_type: 'guest', content: '已查看的问题', created_at_ms: 1000, is_read: true },
      { id: 2, sender_type: 'guest', content: '新问题', created_at_ms: 2000, is_read: false },
      { id: 3, sender_type: 'admin', content: '回复', created_at_ms: 3000, is_read: false },
      { id: 4, sender_type: 'guest', content: '再补充', created_at_ms: 4000, is_read: false },
    ] } })
    const wrapper = mount(GuestLiveChat)
    try {
      await wrapper.get('button[aria-label="打开在线客服"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-testid="chat-read-status-1"]').text()).toBe('已读')
      expect(wrapper.get('[data-testid="chat-read-status-2"]').text()).toBe('未读')
      expect(wrapper.find('[data-testid="chat-read-status-3"]').exists()).toBe(false)
      expect(api.post).toHaveBeenCalledWith(
        '/live-chat/guest/read', { last_read_message_id: 3 },
        expect.objectContaining({ skipAuth: true, headers: { 'X-Guest-Chat-Token': localStorage.getItem('guest_visitor_id_v1') } }),
      )
      api.get.mockClear()
      api.post.mockClear()
      realtime.handlers.guest_chat_changed({ type: 'read_receipt', reader_type: 'admin', last_read_message_id: 2 })
      await flushPromises()
      expect(wrapper.get('[data-testid="chat-read-status-2"]').text()).toBe('已读')
      expect(wrapper.get('[data-testid="chat-read-status-4"]').text()).toBe('未读')
      realtime.handlers.guest_chat_changed({ type: 'read_receipt', reader_type: 'admin', last_read_message_id: 1 })
      await flushPromises()
      expect(wrapper.get('[data-testid="chat-read-status-2"]').text()).toBe('已读')
      expect(api.get).not.toHaveBeenCalled()
      expect(api.post).not.toHaveBeenCalled()
    } finally { wrapper.unmount() }
  })

  it('acknowledges replies only after returning to the foreground and scrolling to them', async () => {
    const items = [{ id: 1, sender_type: 'admin', content: 'reply', created_at_ms: 1000 }]
    api.get.mockImplementation(async () => ({ code: 0, data: { items: structuredClone(items) } }))
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    const wrapper = mount(GuestLiveChat)
    try {
      await wrapper.get('button[aria-label="打开在线客服"]').trigger('click')
      await flushPromises()
      expect(api.post).not.toHaveBeenCalled()
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()
      expect(api.post.mock.calls[0][1]).toEqual({ last_read_message_id: 1 })
      api.post.mockClear()
      const container = wrapper.get('div.overflow-y-auto').element
      Object.defineProperties(container, {
        scrollHeight: { configurable: true, value: 1000 },
        clientHeight: { configurable: true, value: 200 },
        scrollTop: { configurable: true, writable: true, value: 100 },
      })
      items.push({ id: 2, sender_type: 'admin', content: 'new reply', created_at_ms: 2000 })
      realtime.handlers.guest_chat_changed()
      await flushPromises()
      expect(container.scrollTop).toBe(100)
      expect(api.post).not.toHaveBeenCalled()
      container.scrollTop = 800
      await wrapper.get('div.overflow-y-auto').trigger('scroll')
      await flushPromises()
      expect(api.post).toHaveBeenCalledWith('/live-chat/guest/read', { last_read_message_id: 2 }, expect.anything())
    } finally {
      wrapper.unmount()
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    }
  })

})
