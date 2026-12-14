import type { PaletteStep } from './platformNodes'

const robots = ['dingtalk', 'feishu', 'wecom'] as const
type Robot = typeof robots[number]
export type NotificationKind = Robot | 'webhook'
export const isRobot = (value: unknown): value is Robot => robots.some(key => key === value)
export const notificationKey = (kind: NotificationKind) => 'workflowCanvas.notifications.' + kind
export const notificationAliases = {
  dingtalk: '钉钉 釘釘 DingTalk dingding',
  feishu: '飞书 飛書 Feishu Lark',
  wecom: '企业微信 企業微信 企微 WeCom WeChat Work',
  webhook: 'Webhook Webhooks 自定义回调 自訂回呼 POST JSON'
}

// Only the palette uses these IDs. Drafts and API calls use the original catalog action.
export function notificationCards(steps: PaletteStep[]): PaletteStep[] {
  const group = steps.find(step => step.plugin_id === 'mail:group_notify')
  const http = steps.find(step => step.plugin_id === 'builtin:http_request')
  const card = (step: PaletteStep, kind: NotificationKind): PaletteStep => ({
    ...step, name: 'notification:' + kind, category: 'notification',
    notification: { kind, tool: step.name }
  })
  return [
    ...steps.filter(step => step !== group),
    ...(group ? robots.map(kind => card(group, kind)) : []),
    ...(http ? [card(http, 'webhook')] : [])
  ]
}

export function notificationDefaults(kind: NotificationKind) {
  return kind === 'webhook'
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: {} }
    : { provider: kind }
}
