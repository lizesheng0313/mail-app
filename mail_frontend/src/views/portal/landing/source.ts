import type { RouteLocationNormalized } from 'vue-router'
import { channelNames, topicSeo, type Channel, type Topic } from './content'

export function prepareLandingRoute(to: RouteLocationNormalized, internal: boolean) {
  to.meta.seo = topicSeo((to.params.topic || 'mail-client') as Topic)
  to.meta.landingSource = landingSource(to.query.utm_source, document.referrer, internal)
}

const referrers: [string, Channel][] = [
  ['baidu.com','baidu'], ['bing.com','bing'], ['google.com','google'],
  ['google.com.hk','google'], ['sogou.com','search'], ['so.com','search'],
  ['weixin.qq.com','wechat'], ['bilibili.com','bilibili'], ['douyin.com','douyin'],
  ['xiaohongshu.com','xiaohongshu'], ['zhihu.com','zhihu'], ['linux.do','linuxdo'], ['v2ex.com','v2ex']
]

// Only a fixed label reaches analytics. Never forward a referrer URL, path or query.
export function landingSource(utm: unknown, referrer: string, internal: boolean): Channel {
  const value = typeof utm === 'string' ? utm.trim().toLowerCase() : ''
  if (Object.prototype.hasOwnProperty.call(channelNames, value)) return value as Channel
  if (internal) return 'internal'
  if (!referrer) return 'direct'
  try {
    const origin = new URL(referrer)
    if (origin.origin === window.location.origin) return 'internal'
    const host = origin.hostname.toLowerCase()
    const match = referrers.find(([domain]) => host === domain || host.endsWith('.' + domain))
    return match?.[1] || 'other'
  } catch {
    return 'other'
  }
}
