import { desktopOnly } from './availability'
import { notificationCards, type NotificationKind } from './notificationNodes'

export type PaletteStep = {
  name: string
  title: string
  category?: string
  plugin_id?: string
  action?: string
  canvas_mode?: 'node' | 'interactive' | 'subworkflow'
  workflow_visible?: boolean
  desktop_only?: boolean
  notification?: { kind: NotificationKind; tool: string }
  _meta?: { method?: string; path?: string; desktop_only?: boolean }
}

export const isPlatform = (item: PaletteStep) => item.plugin_id?.startsWith('platform:') === true

export function paletteSteps(tools: PaletteStep[], desktop: boolean) {
  const routes = new Set<string>()
  const visible = tools.filter(item => {
    if (isPlatform(item)) {
      if (!item.canvas_mode && item.workflow_visible !== true) return false
      const { method, path } = item._meta || {}
      const key = method && path ? method + ' ' + path : item.name
      if (routes.has(key)) return false
      routes.add(key)
      return true
    }
    return item.workflow_visible === true && (item.plugin_id === 'local_browser' ||
      (item.category !== 'browser' && (!desktopOnly(item) || desktop)))
  })
  return notificationCards(visible)
}

export function platformRestriction(item: PaletteStep, desktop: boolean) {
  if (item.canvas_mode === 'interactive') return 'workflowCanvas.interactiveOnly'
  if (!desktop && desktopOnly(item)) return 'workflowBrowser.desktopOnly'
  return ''
}

export const platformSections = {
  mail: ['emails', 'email-actions', 'mail-batches', 'mail-collections', 'incoming-messages'],
  mailboxes: ['mailboxes', 'smtp-accounts'],
  sharing: ['mailbox-shares'],
  receiving: ['mailbox-actions', 'receiving-rules'],
  domains: ['hosted-domains'],
  codes: ['verification-codes'],
  files: ['files'],
  recognition: ['recognition'],
  notifications: ['notifications', 'webhooks'],
  reach: ['email-reach'],
  tasks: ['workflows', 'workflow-executions'],
  desktop: ['desktop-local'],
  developer: ['api-keys', 'logs', 'docs', 'meta']
}
export type PlatformSection = keyof typeof platformSections
export const sectionKeys = Object.keys(platformSections) as PlatformSection[]

export function platformSection(item: PaletteStep): PlatformSection {
  const resource = item._meta?.path?.split('/')[3] || ''
  return sectionKeys.find(key => platformSections[key].includes(resource)) || 'developer'
}

export function matchesNode(terms: string[], ...fields: (string | undefined)[]) {
  if (!terms.length) return true
  const text = fields.join(' ').toLowerCase()
  return terms.every(term => text.includes(term))
}
