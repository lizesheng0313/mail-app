import { io, type Socket } from 'socket.io-client'
import { getApiBaseURL, handleSessionUnauthorized } from '@/services/api'
import { createRealtimeRefresh } from './realtimeRefresh'
import { getClientPlatform } from './sessionIdentity'
import { browserDeviceId } from './workflowDevice'

type Cursor = { stream: string; seq: number }
type Packet = Cursor & { epoch: string; scope: string; event: string; payload: any }
type Listener = (payload?: any, event?: string) => unknown | Promise<unknown>
type Scope = { guest_chat_token?: string; guest_mailboxes?: { id: number; claim_token?: string }[]; share_token?: string }
const messageEvents = new Set(['account_state_changed', 'chat_state_changed', 'guest_chat_changed', 'mail_changed'])
let identity = { token: '', userId: 0 }
let socket: Socket | null = null
let unbindBrowser: (() => void) | undefined
type BrowserStatus = 'ready' | 'offline' | 'loginRequired'
let browserRegistration: Promise<BrowserStatus> | undefined
let registeredDevice = ''
let signature = ''
let enabled = true
let epoch: string | null = null
let cursors: Record<string, Cursor> = {}
let syncRunning = false
let syncAgain = false
let syncGeneration = 0
let needsSnapshot = true
let heartbeat: ReturnType<typeof setInterval> | undefined
let syncRetry: ReturnType<typeof setTimeout> | undefined
const scopes = new Map<string, Scope>()
const listeners = new Set<{ events: string[]; listener: Listener; invalidate: () => void; dispose: () => void }>()
const rawListeners = new Map<string, Set<Listener>>()

function dispatch(event: string, payload?: any) {
  if (event !== 'realtime_reset' && !messageEvents.has(event)) return
  if (event === 'account_state_changed' && !['announcements', 'notifications'].includes(payload?.resource)) return
  for (const listener of listeners) {
    if (event === 'realtime_reset' || listener.events.includes(event)) {
      // Each listener owns its snapshot/retry queue, independent of other views.
      listener.listener(payload, event)
    }
  }
}

function receive(packet: Packet) {
  if (!packet || typeof packet.seq !== 'number') return
  if (epoch !== packet.epoch) { void sync(); return }
  const cursor = cursors[packet.scope]
  if (!cursor || cursor.stream !== packet.stream || packet.seq > cursor.seq + 1) {
    void sync(); return
  }
  if (packet.seq <= cursor.seq) return
  cursors[packet.scope] = { stream: packet.stream, seq: packet.seq }
  dispatch(packet.event, packet.payload)
}

async function sync() {
  const current = socket
  const generation = syncGeneration
  if (!current?.connected || syncRetry) return
  if (syncRunning) { syncAgain = true; return }
  syncRunning = true
  try {
    const result = await current.timeout(8000).emitWithAck('realtime_sync', { epoch, cursors: { ...cursors } })
    if (current !== socket || generation !== syncGeneration) return
    if (result?.status === 401) handleSessionUnauthorized(result, identity.token)
    if (!result?.ok) {
      if (result?.status !== 401) scheduleSync(result?.retry_after_ms || 2000)
      return
    }
    if (result.reset || epoch !== result.epoch || needsSnapshot) {
      needsSnapshot = false
      epoch = result.epoch
      cursors = result.heads || {}
      dispatch('realtime_reset')
    } else {
      for (const packet of result.events || []) receive(packet)
      // Removed/expired capabilities must not remain subscribed locally.
      for (const scope of Object.keys(cursors)) if (!(scope in result.heads)) delete cursors[scope]
    }
  } catch {
    if (current === socket && generation === syncGeneration) scheduleSync(2000)
  } finally {
    if (generation === syncGeneration) {
      syncRunning = false
      if (syncAgain) { syncAgain = false; void sync() }
    }
  }
}

function scheduleSync(delay: number) {
  if (syncRetry || !socket?.connected) return
  syncRetry = setTimeout(() => { syncRetry = undefined; void sync() }, Math.min(30000, Math.max(1000, delay)))
}

function releaseBrowser() {
  browserRegistration = undefined
  registeredDevice = ''
  unbindBrowser?.()
  unbindBrowser = undefined
}

// The canvas and initial connection share one registration. Only a failed
// registration can be retried, never the workflow that the user submitted.
export async function ensureDesktopBrowser(): Promise<BrowserStatus> {
  const current = socket
  const userId = identity.userId
  const generation = syncGeneration
  if (!current?.connected || !userId || getClientPlatform() !== 'desktop') return 'offline'
  let device: string
  try { device = browserDeviceId() } catch { return 'offline' }
  if (registeredDevice && registeredDevice !== device) releaseBrowser()
  registeredDevice = device
  const active = () => socket === current && generation === syncGeneration && identity.userId === userId &&
    current.connected && registeredDevice === device
  if (!browserRegistration) {
    browserRegistration = import('./desktopWorkflowBrowser').then(async (module): Promise<BrowserStatus> => {
      if (!active() || !await module.hasDesktopBridge() || !active()) return 'offline'
      const browser_modes = await module.desktopBrowserModes()
      if (!active()) return 'offline'
      unbindBrowser ??= module.bindDesktopBrowser(current, userId, active)
      const reply = await current.timeout(8000).emitWithAck('desktop_browser_register', { device, browser_modes })
      if (reply?.ok === true) return 'ready'
      return reply?.code === 'DESKTOP_LOGIN_REQUIRED' || reply?.error === '需要登录桌面端' ? 'loginRequired' : 'offline'
    }).catch(() => 'offline' as const)
  }
  const attempt = browserRegistration
  const status = await attempt
  if (!active()) return 'offline'
  if (status !== 'ready' && browserRegistration === attempt) browserRegistration = undefined
  return status
}

function disconnect() {
  // Acknowledgements from an old connection must not hold up the new one.
  syncGeneration++
  syncRunning = false
  syncAgain = false
  if (syncRetry) clearTimeout(syncRetry)
  syncRetry = undefined
  if (heartbeat) clearInterval(heartbeat)
  heartbeat = undefined
  if (socket) {
    releaseBrowser()
    socket.removeAllListeners()
    socket.disconnect()
  }
  socket = null
}

function connect() {
  if (!enabled) return
  if (!identity.token && !scopes.size) { disconnect(); signature = ''; return }
  const auth = Object.assign({ realtime_version: 1, token: identity.token, client_platform: getClientPlatform() }, ...scopes.values())
  // Desktop registration needs the profile ID, which can arrive after the initial connection.
  const nextSignature = JSON.stringify([auth, auth.client_platform === 'desktop' ? identity.userId : 0])
  if (socket && signature === nextSignature) return
  disconnect()
  signature = nextSignature
  epoch = null
  cursors = {}
  const base = getApiBaseURL()
  const server = /^https?:\/\//.test(base) ? base.replace(/\/mail-api\/v1\/?$/, '') : window.location.origin
  const current = io(server, {
    path: '/mail-api/v1/live-chat/socket.io', transports: ['websocket'], auth,
    withCredentials: true, reconnection: true, reconnectionAttempts: Infinity,
    reconnectionDelay: 1000, reconnectionDelayMax: 30000, randomizationFactor: 0.5, timeout: 8000,
  })
  socket = current
  current.on('connect', () => {
    syncGeneration++
    syncRunning = false
    syncAgain = false
    if (syncRetry) clearTimeout(syncRetry)
    syncRetry = undefined
    needsSnapshot = true
    void sync()
    if (identity.userId && getClientPlatform() === 'desktop') {
      const userId = identity.userId
      void ensureDesktopBrowser()
      void import('./desktopWorkflowFiles').then(module => {
        if (socket === current) return module.bindDesktopFiles(current, userId,
          () => socket === current && identity.userId === userId && current.connected)
      }).catch(() => { /* A save request reports unavailable directories explicitly. */ })
    }
    for (const listener of rawListeners.get('connect') || []) listener()
  })
  current.on('disconnect', (reason: string) => {
    releaseBrowser()
    if (reason === 'io server disconnect' && identity.token) {
      handleSessionUnauthorized({ detail: '会话已失效' }, identity.token)
    }
    for (const listener of rawListeners.get('disconnect') || []) listener()
  })
  current.on('connect_error', () => {
    for (const listener of rawListeners.get('disconnect') || []) listener()
  })
  current.on('realtime_event', receive)
  // Only chat content keeps its legacy wire event. Other changes use replay.
  current.on('chat_event', payload => {
    for (const listener of rawListeners.get('chat_event') || []) listener(payload)
  })
  heartbeat = setInterval(() => { void sync() }, 20000)
}

export function setRealtimeIdentity(token: string, userId: number) {
  enabled = true
  identity = { token, userId }
  connect()
}

export function registerRealtimeScope(key: string, scope: Scope) {
  scopes.set(key, scope)
  connect()
  return () => { if (scopes.delete(key)) connect() }
}

export function onRealtimeEvent(event: string, listener: Listener) {
  if (!rawListeners.has(event)) rawListeners.set(event, new Set())
  rawListeners.get(event)!.add(listener)
  if (event === 'connect' && socket?.connected) listener()
  return () => { rawListeners.get(event)?.delete(listener) }
}

export function emitRealtime(event: string, payload: unknown): boolean {
  if (event !== 'chat_event' || !socket?.connected) return false
  socket.emit(event, payload)
  return true
}

/** Snapshot callbacks must throw or return false on failure; retries are bounded in rate. */
export function subscribeRealtime(events: string[], refresh: Listener,
  filter?: (payload: any, event: string) => boolean, options: { immediate?: boolean } = {}) {
  const acceptedEvents = events.filter(event => messageEvents.has(event))
  if (!acceptedEvents.length) return () => {}
  let payload: any
  let event = 'realtime_reset'
  let pending = false
  const queue = createRealtimeRefresh(async () => {
    const nextPayload = payload
    const nextEvent = event
    pending = false
    try {
      const result = await refresh(nextPayload, nextEvent)
      if (result !== false) return result
    } catch {
      // Multiple invalidations or a failed partial update require a snapshot;
      // retaining only the latest payload could silently lose another change.
    }
    pending = true
    payload = undefined
    event = 'realtime_reset'
    return false
  })
  const entry = {
    events: acceptedEvents,
    listener(nextPayload: any, nextEvent = '') {
      if (filter && nextEvent !== 'realtime_reset' && !filter(nextPayload, nextEvent)) return
      payload = pending ? undefined : nextPayload
      event = pending ? 'realtime_reset' : nextEvent
      pending = true
      queue.invalidate()
    },
    invalidate: queue.invalidate,
    dispose: queue.dispose,
  }
  listeners.add(entry)
  if (options.immediate) entry.listener(undefined, 'realtime_reset')
  return () => { listeners.delete(entry); queue.dispose() }
}

window.addEventListener('online', () => {
  // A short outage can leave Socket.IO marked connected until its ping timeout.
  // Replace that transport now, instead of waiting to discover the dead socket.
  if (enabled && socket) { disconnect(); connect() }
})

export function stopRealtime() {
  enabled = false
  disconnect()
  signature = ''
  epoch = null
  cursors = {}
}
