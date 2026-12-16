import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { streamRun } from './api'

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), unauthorized: vi.fn() }))
vi.mock('@/services/api', () => ({
  default: {}, getApiBaseURL: () => '/mail-api/v1', handleSessionUnauthorized: mocks.unauthorized,
  extractFetchErrorMessage: async () => '登录已失效'
}))
vi.mock('@/services/clientPlatform', () => ({ getClientPlatform: () => 'web' }))
vi.mock('@/services/sessionIdentity', () => ({ getBrowserInstanceId: () => 'test-visitor' }))
vi.mock('@/i18n', () => ({ getCurrentLocale: () => 'zh-CN' }))

const event = (id: number, status = 'running') =>
  `id: ${id}\nevent: run\ndata: ${JSON.stringify({ status, last_log_id: id, logs: [{ id, message: '节点日志' }] })}\n\n`
const response = (text: string, chunkSize = 7) => {
  const bytes = new TextEncoder().encode(text)
  return new Response(new ReadableStream({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += chunkSize) controller.enqueue(bytes.slice(offset, offset + chunkSize))
      controller.close()
    }
  }), { headers: { 'Content-Type': 'text/event-stream' } })
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', mocks.fetch)
  localStorage.setItem('token', 'test-token')
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear() })

describe('workflow SSE client', () => {
  it('parses chunked UTF-8 and CRLF, authenticates with headers, and closes on complete', async () => {
    mocks.fetch.mockResolvedValue(response((': heartbeat\n\n' + event(5) + event(6, 'completed') +
      'event: complete\ndata: {"last_log_id":6}\n\n').replace(/\n/g, '\r\n')))
    const events: any[] = []
    await streamRun(20, 0, new AbortController().signal, value => events.push(value))
    expect(events.map(value => value.data.logs[0].message)).toEqual(['节点日志', '节点日志'])
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    const [url, options] = mocks.fetch.mock.calls[0]
    expect(url).toBe('/mail-api/v1/ai/workflows/runs/20/events?after_log_id=0')
    expect(url).not.toContain('test-token')
    expect(options.headers).toMatchObject({ Authorization: 'Bearer test-token', Accept: 'text/event-stream', 'Last-Event-ID': '0' })
  })

  it('reconnects from the last complete event and replays a truncated event', async () => {
    vi.useFakeTimers()
    mocks.fetch.mockResolvedValueOnce(response(event(4) + 'id: 5\nevent: run\ndata: {"incomplete":'))
      .mockResolvedValueOnce(response(event(5, 'completed') + 'event: complete\ndata: {}\n\n'))
    const events: any[] = []
    const task = streamRun(20, 0, new AbortController().signal, value => events.push(value))
    await flushPromises()
    expect(events.slice(-1)[0]).toMatchObject({ type: 'connection', status: 'reconnecting', message: '执行状态连接已断开' })
    await vi.advanceTimersByTimeAsync(750)
    await task
    expect(events.filter(value => value.type === 'run').map(value => value.data.last_log_id)).toEqual([4, 5])
    expect(mocks.fetch.mock.calls[1][0]).toContain('after_log_id=4')
    expect(mocks.fetch.mock.calls[1][1].headers['Last-Event-ID']).toBe('4')
  })

  it('does not reconnect an unauthorized subscription', async () => {
    mocks.fetch.mockResolvedValue(new Response('', { status: 401 }))
    await expect(streamRun(20, 0, new AbortController().signal, () => {})).rejects.toThrow('登录已失效')
    expect(mocks.unauthorized).toHaveBeenCalled()
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
  })

  it('aborts a reconnect without issuing another request', async () => {
    vi.useFakeTimers()
    mocks.fetch.mockResolvedValue(response(''))
    const controller = new AbortController()
    const task = streamRun(20, 0, controller.signal, () => {})
    const stopped = expect(task).rejects.toMatchObject({ name: 'AbortError' })
    await flushPromises()
    controller.abort()
    await stopped
    await vi.advanceTimersByTimeAsync(5000)
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
  })
})
