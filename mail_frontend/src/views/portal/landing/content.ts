export const topics = {
  'mail-client': {
    label: '肥猫猫邮箱',
    title: '一个工作台，',
    focus: '管好各种邮箱',
    seo: '肥猫猫邮箱 - 临时邮箱、域名邮箱与多账号批量收信',
    description: '免注册获取临时邮箱，接入自己的域名，或在同一个工作台管理多个邮箱账号。支持邮箱分享、AI 写信、自动化和开放 API。',
    example: 'temp-mail'
  },
  'temp-mail': {
    label: '临时邮箱',
    title: '临时收信，',
    focus: '免注册获取邮箱',
    seo: '临时邮箱 - 免注册随机获取与在线收件 | 肥猫猫',
    description: '临时接收报名确认、订阅通知与测试邮件。在线随机获取邮箱地址，支持复制地址和查看新邮件。',
    example: 'temp-mail',
    highlights: ['随机获取地址', '在线查看邮件', '复制验证码'],
    help: ['help_temp_keep', '保留访客邮箱']
  },
  'domain-mail': {
    label: '域名邮箱',
    title: '自己的域名，',
    focus: '自己的邮箱地址',
    seo: '域名邮箱 - 绑定自有域名、创建地址和代收邮件 | 肥猫猫',
    description: '接入自有域名，验证 DNS 解析，创建联系、订单、客户服务等多个邮箱地址，按业务分组管理来信。',
    example: 'domain-mail',
    highlights: ['域名验证', '自定义地址', '未匹配邮件代收'],
    help: ['help_domain_dns', 'DNS 配置']
  },
  'external-mail': {
    label: '第三方邮箱',
    title: '多个邮箱账号，',
    focus: '一处查收邮件',
    seo: '第三方邮箱管理 - 多账号批量添加与统一收件 | 肥猫猫',
    description: '统一管理 Outlook、QQ、163、189、Gmail 和企业邮箱。支持批量导入、账号分组、搜索来信和收取历史邮件。',
    example: 'external-mail',
    highlights: ['批量添加', '账号分组', '收取历史邮件'],
    help: ['help_external_prepare', '接入准备']
  },
  '189': {
    label: '189 邮箱',
    title: '多个 189 邮箱，',
    focus: '集中收件',
    seo: '189 天翼邮箱批量管理 - 多账号收信与分组 | 肥猫猫',
    description: '接入多个 189 天翼邮箱，按用途分组，集中查收账单、订单和项目通知。支持批量添加与逐项查看收信状态。',
    example: '189',
    highlights: ['天翼邮箱接入', '批量收件', '按组查看'],
    help: ['help_external_code', '客户端密码']
  },
  '163': {
    label: '网易邮箱',
    title: '163 和 126 邮箱，',
    focus: '一起收信',
    seo: '网易邮箱管理 - 163、126 与 Yeah 邮箱批量收信 | 肥猫猫',
    description: '使用客户端授权码接入网易 163、126 和 Yeah 邮箱。支持 IMAP、POP3、收件箱验证和安全限制提示。',
    example: '163',
    highlights: ['授权码接入', 'IMAP 与 POP3', '收件箱验证'],
    help: ['help_external_code', '邮箱授权码']
  },
  outlook: {
    label: 'Outlook',
    title: 'Outlook 邮箱，',
    focus: '多账号统一管理',
    seo: 'Outlook 和 Hotmail 批量收信 - 微软授权与 Graph | 肥猫猫',
    description: '通过微软授权接入 Outlook 或 Hotmail 邮箱。选择 Graph 后可在关闭客户端时继续同步收件箱和垃圾邮件。',
    example: 'outlook',
    highlights: ['微软授权', 'Graph 自动收信', '历史邮件补收'],
    help: ['help_external_oauth', '微软授权']
  },
  'email-automation': {
    label: '邮件自动化',
    title: '邮件一到，',
    focus: '自动处理附件和正文',
    seo: '邮件自动化 - 附件提取、内容识别和定时工作流 | 肥猫猫',
    description: '使用邮件触发器或定时任务，对收到的发票、订单和报表提取字段，汇总为表格，或自动发送到指定通知渠道。',
    example: 'email-automation',
    highlights: ['邮件触发', 'OCR 识别', '表格汇总']
  }
} as const

export type Topic = keyof typeof topics
export type Example = (typeof topics)[Topic]['example']

export const mailboxCards = [
  { key: 'temp-mail', detail: '免注册，快速收件' },
  { key: 'domain-mail', detail: '用自己的域名收信' },
  { key: 'external-mail', detail: '多账号，批量收信' }
] as const
export type MailboxKey = (typeof mailboxCards)[number]['key']

export const providers = ['189', '163', 'outlook'] as const
export const topicUrl = (key: Topic) => key === 'mail-client' ? '/' : '/' + key + '/'
export function topicSeo(key: Topic) {
  const page = topics[key]
  const terms = 'highlights' in page ? page.highlights : mailboxCards.map(card => topics[card.key].label)
  return {
    title: page.seo,
    description: page.description,
    keywords: [page.label, ...terms].join(','),
    canonicalPath: topicUrl(key),
    lang: 'zh-CN'
  }
}

type Sample = {
  label: string
  action: string
  target: string
  mail: [address: string, subject: string, time: string, content: string][]
}

const external = {
  target: '/user/mailboxes/external',
  action: '接入已有邮箱'
}

export const samples: Record<Example, Sample> = {
  'temp-mail': {
    label: '临时邮箱',
    action: '获取临时邮箱',
    target: '/workspace',
    mail: [
      ['松果社区', '邮箱确认邮件', '10:26', '本次邮箱验证码为 286 049，有效期 10 分钟。'],
      ['青禾设计', '线上分享会报名成功', '09:42', '周六下午两点，线上分享会见。']
    ]
  },
  'domain-mail': {
    label: '域名邮箱',
    action: '添加我的域名',
    target: '/user/domains',
    mail: [
      ['hello@studio.example', '新项目合作咨询', '10:26', '你好，我们计划更新秋季产品手册，想了解项目排期。'],
      ['orders@studio.example', '订单确认单已发送', '09:42', '本批样品已确认，预计周五发出。']
    ]
  },
  'external-mail': {
    label: '第三方邮箱',
    ...external,
    mail: [
      ['m•••@outlook.com', '客户回复了报价单', '10:26', '报价单已收到，请补充预计交货时间。'],
      ['h•••@163.com', '周会时间调整', '09:42', '今天的项目周会改到下午三点。']
    ]
  },
  '189': {
    ...external,
    label: '189 天翼邮箱',
    mail: [
      ['18•••0741@189.cn', '本月电子账单', '10:26', '本月服务账单已生成，电子账单随信附上。'],
      ['13•••3586@189.cn', '采购单已发货', '09:42', '本批 12 件商品已发出，预计周四下午送达。']
    ]
  },
  '163': {
    ...external,
    label: '网易邮箱',
    mail: [
      ['f•••@163.com', '设计稿评审意见', '10:26', '封面采用第二稿，目录页请保留原有排版。'],
      ['c•••@126.com', '场地预约确认', '09:42', '周五上午九点，会议室 302 已预留。']
    ]
  },
  outlook: {
    ...external,
    label: '微软邮箱',
    mail: [
      ['s•••@outlook.com', '季度会议邀请', '10:26', '会议定于下周三上午十点，议程已更新。'],
      ['y•••@hotmail.com', '合同签收回执', '09:42', '双方已确认合同，扫描件随信附上。']
    ]
  },
  'email-automation': {
    label: '邮件自动化',
    action: '打开工作流',
    target: '/user/automation/workflows',
    mail: [
      ['电子发票', '发票金额与日期提取', '10:26', '青禾文具 · 12 月 18 日 · 268.00 元'],
      ['订单汇总', '本周订单表格', '09:42', '订单汇总.xlsx · 12 条记录']
    ]
  }
}

export const channelNames = {
  direct: '直接访问', internal: '站内', search: '其他搜索', baidu: '百度', bing: '必应',
  google: 'Google', wechat: '微信', bilibili: '哔哩哔哩', douyin: '抖音',
  xiaohongshu: '小红书', zhihu: '知乎', linuxdo: 'LINUX DO', v2ex: 'V2EX',
  partner: '合作渠道', share: '分享链接', other: '其他外链'
}

export type Channel = keyof typeof channelNames
export function shareUrl(key: Topic, source: Channel = 'share') {
  return 'https://zjkdongao.cn' + topicUrl(key) + '?utm_source=' + source
}
