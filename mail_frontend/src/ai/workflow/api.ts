import api, { extractFetchErrorMessage, getApiBaseURL, handleSessionUnauthorized } from '@/services/api'
import { getClientPlatform } from '@/services/clientPlatform'
import { browserDeviceId } from '@/services/workflowDevice'
import { getBrowserInstanceId } from '@/services/sessionIdentity'
import { getCurrentLocale } from '@/i18n'
import type { Draft } from './model'

export const authoringApi = {
  catalog: () => api.get('/ai/workflows/catalog'),
  apply: (draft: Draft, operations: any[], attachToFlow = true) => api.post('/ai/workflows/apply', { draft, operations, attach_to_flow: attachToFlow }),
  preview: (draft: Draft, sample: Record<string, any>, testTrigger = false, choices?: Record<string, string>) =>
    api.post('/ai/workflows/preview', { draft, sample, test_trigger: testTrigger, ...(choices ? { choices } : {}) }),
  run: (draft: Draft, event: Record<string, any> = {}) => api.post('/ai/workflows/run', { draft, ...event }),
  answer: (id: number, requestId: string, value: Record<string, unknown>) =>
    api.post(`/ai/workflows/runs/${id}/answer`, { request_id: requestId, value }),
  runCanvas: (id: number, signal?: AbortSignal) => api.get(`/ai/workflows/runs/${id}/canvas`, { signal, silentErrorMessage: true, suppressErrorMessage: true } as any),
  sampleEmail: (draft: Draft, scenario: string, locale: string) => api.post('/ai/workflows/sample-email', { draft, scenario, locale }, { timeout: 60000 }),
  validate: (draft: Draft) => api.post('/ai/workflows/validate', { draft }),
  versions: (id: string) => api.get(`/ai/workflows/${encodeURIComponent(id)}/versions`),
  version: (id: string, revision: string) => api.get(`/ai/workflows/${encodeURIComponent(id)}/versions/${encodeURIComponent(revision)}`),
}

export async function streamChat(
  draft: Draft, message: string, history: { role: string; text: string }[],
  signal: AbortSignal, onEvent: (event: any) => void
) {
  const token = localStorage.getItem('token') || ''
  const response = await fetch(`${getApiBaseURL()}/ai/workflows/chat`, {
    method: 'POST', signal,
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${token}`,
      'X-Client-Type': getClientPlatform(), 'X-Visitor-Id': getBrowserInstanceId(),
      'Accept-Language': getCurrentLocale()
    },
    body: JSON.stringify({ draft, message, history,
      ...(getClientPlatform() === 'desktop' ? { browser_device: browserDeviceId() } : {}) })
  })
  if (!response.ok) {
    const error = await extractFetchErrorMessage(response, 'AI 请求失败')
    if (response.status === 401) handleSessionUnauthorized({ message: error }, token)
    throw new Error(error)
  }
  if (!response.body) throw new Error('AI 响应为空')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newline
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line) onEvent(JSON.parse(line))
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) onEvent(JSON.parse(buffer))
  } finally {
    reader.releaseLock()
  }
}

class RunStreamError extends Error {
  constructor(message: string, readonly fatal = false) { super(message) }
}

const reconnectDelay = (milliseconds: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }
  const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, milliseconds)
  if (signal.aborted) abort()
  else signal.addEventListener('abort', abort, { once: true })
})

export async function streamRun(
  executionId: number, afterLogId: number, signal: AbortSignal, onEvent: (event: any) => void
) {
  let cursor = afterLogId
  let retries = 0
  while (!signal.aborted) {
    const token = localStorage.getItem('token') || ''
    try {
      const response = await fetch(`${getApiBaseURL()}/ai/workflows/runs/${executionId}/events?after_log_id=${cursor}`, {
        signal,
        headers: {
          Accept: 'text/event-stream', Authorization: `Bearer ${token}`, 'Last-Event-ID': String(cursor),
          'X-Client-Type': getClientPlatform(), 'X-Visitor-Id': getBrowserInstanceId(),
          'Accept-Language': getCurrentLocale()
        }
      })
      if (!response.ok) {
        const message = await extractFetchErrorMessage(response, '执行状态连接失败')
        if (response.status === 401) handleSessionUnauthorized({ message }, token)
        throw new RunStreamError(message, [401, 403, 404, 422].includes(response.status))
      }
      if (!response.body) throw new RunStreamError('执行状态响应为空')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      const dispatch = (block: string) => {
        let name = 'message'
        const data: string[] = []
        let eventId: number | undefined
        for (const line of block.split('\n')) {
          const separator = line.indexOf(':')
          const field = separator < 0 ? line : line.slice(0, separator)
          const value = separator < 0 ? '' : line.slice(separator + 1).replace(/^ /, '')
          if (field === 'event') name = value
          if (field === 'data') data.push(value)
          if (field === 'id' && /^\d+$/.test(value)) eventId = Number(value)
        }
        if (!data.length) return false
        const value = JSON.parse(data.join('\n'))
        if (name === 'error') throw new RunStreamError(value.message || '执行状态连接失败',
          [401, 403, 404, 422].includes(value.status))
        if (name === 'complete') return true
        if (name === 'run') {
          // Advance only after a complete, valid event, so reconnect can replay partial chunks.
          cursor = Math.max(cursor, value.last_log_id || 0, eventId || 0)
          retries = 0
          onEvent({ type: 'run', data: value })
        }
        return false
      }
      try {
        while (!signal.aborted) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          // Normalize CRLF without breaking a CRLF pair split across chunks.
          buffer = buffer.replace(/\r\n/g, '\n')
          let boundary: number
          while ((boundary = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, boundary)
            buffer = buffer.slice(boundary + 2)
            if (dispatch(block)) return
          }
        }
      } finally {
        await reader.cancel().catch(() => {})
        reader.releaseLock()
      }
      if (signal.aborted) return
      throw new RunStreamError('执行状态连接已断开')
    } catch (error: any) {
      if (signal.aborted || error?.name === 'AbortError') return
      if (error instanceof RunStreamError && error.fatal) throw error
      onEvent({ type: 'connection', status: 'reconnecting', message: error instanceof RunStreamError ? error.message : '' })
      await reconnectDelay(Math.min(750 * 2 ** retries++, 5000), signal)
    }
  }
}
