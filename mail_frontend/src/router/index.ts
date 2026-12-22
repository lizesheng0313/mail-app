import { createRouter, createWebHistory } from 'vue-router'
import { useUserStore } from '@/stores/user'
import { getWorkspaceHome } from '@/config/workspaceNavigation'
import { isAndroidApp, isTauri } from '@/services/clientPlatform'

// 普通用户页面组件 - 懒加载
const Dashboard = () => import('@/views/portal/home/index.vue')
const Login = () => import('@/views/portal/login/index.vue')
const GoogleSuccess = () => import('@/views/portal/auth/GoogleSuccess.vue')
const GoogleChoose = () => import('@/views/portal/auth/GoogleChoose.vue')
const OpenPlatformPage = () => import('@/views/portal/open-platform/index.vue')
const AutomationWorkflows = () => import('@/views/portal/automation/workflows/index.vue')
const ExecutionHistory = () => import('@/views/portal/workflows/execution-history/index.vue')
const ProxyManagement = () => import('@/views/portal/proxy/index.vue')
const PaymentPage = () => import('@/views/portal/payment/index.vue')
const AboutPage = () => import('@/views/portal/about/index.vue')
const PrivacyPolicyPage = () => import('@/views/portal/legal/PrivacyPolicy.vue')
const TermsOfServicePage = () => import('@/views/portal/legal/TermsOfService.vue')
const TotpGeneratorTool = () => import('@/views/tools/TotpGenerator.vue')
// BatchLogin 已整合到首页，不再需要单独页面

// 管理后台组件 - 只有管理员访问时才加载
const AdminLayout = () => import('@/layouts/AdminLayout.vue')
const DomainManage = () => import('@/views/admin/domain/index.vue')
const MonitoringDashboard = () => import('@/views/admin/monitoring/index.vue')
const AdminProxyManagement = () => import('@/views/admin/proxy-management/index.vue')
const AdminUserManagement = () => import('@/views/admin/user-management/index.vue')
const MailboxIssueReports = () => import('@/views/admin/mailbox-issue-reports/index.vue')
const OutlookInventory = () => import('@/views/admin/outlook-inventory/index.vue')
const PayPalRecharges = () => import('@/views/admin/paypal-recharges/index.vue')
const AnnouncementManagement = () => import('@/views/admin/announcement-management/index.vue')
const HelpCenterManagement = () => import('@/views/admin/help-center/index.vue')
const TransactionManagement = () => import('@/views/admin/transaction-management/index.vue')
const MiniappManagement = () => import('@/views/admin/miniapp-management/index.vue')
const AdminEmailReachOverview = () => import('@/views/admin/email-reach-overview/index.vue')
const AdminEmailReachUsers = () => import('@/views/admin/email-reach-users/index.vue')
const AdminEmailReachTemplates = () => import('@/views/admin/email-reach-templates/index.vue')
const AdminEmailReachRisk = () => import('@/views/admin/email-reach-risk/index.vue')
const AdminEmailReachUnsubscribes = () => import('@/views/admin/email-reach-unsubscribes/index.vue')
const AdminEmailReachImageReviews = () => import('@/views/admin/email-reach-image-reviews/index.vue')
const AdminEmailReachSettings = () => import('@/views/admin/email-reach-settings/index.vue')

// 用户中心组件
const UserLayout = () => import('@/layouts/UserLayout.vue')
const UserPurchases = () => import('@/views/user/purchases/index.vue')
const UserFinance = () => import('@/views/user/finance/index.vue')
const UserSettings = () => import('@/views/user/settings/index.vue')
const UserAnnouncements = () => import('@/views/user/announcements/index.vue')
const UserNotifications = () => import('@/views/user/notifications/index.vue')
const UserDeveloper = () => import('@/views/user/developer/index.vue')
const UserDomains = () => import('@/views/user/domains/index.vue')
const UserExternalBatchVerify = () => import('@/views/user/external-batch-verify/index.vue')
const UserExternalBulkSend = () => import('@/views/user/external-bulk-send/index.vue')
const UserExternalOutbox = () => import('@/views/user/external-outbox/index.vue')
const UserExternalGroupManagement = () => import('@/views/user/external-group-management/index.vue')
const UserExternalBatchRepair = () => import('@/views/user/external-batch-repair/index.vue')
const UserExternalProxyManagement = () => import('@/views/user/external-proxy-management/index.vue')
const UserEmailReachDashboard = () => import('@/views/user/email-reach/dashboard.vue')
const UserEmailReachTemplates = () => import('@/views/user/email-reach/templates.vue')
const UserEmailReachTemplateEditor = () => import('@/views/user/email-reach/template-editor.vue')
const UserEmailReachMembers = () => import('@/views/user/email-reach/members.vue')
const UserEmailReachMemberGroups = () => import('@/views/user/email-reach/member-groups.vue')
const UserEmailReachMemberTags = () => import('@/views/user/email-reach/member-tags.vue')
const UserEmailReachTasks = () => import('@/views/user/email-reach/tasks.vue')
const UserEmailReachRecipients = () => import('@/views/user/email-reach/recipients.vue')
const UserEmailReachRecords = () => import('@/views/user/email-reach/records.vue')
const UserEmailReachUnsubscribes = () => import('@/views/user/email-reach/unsubscribes.vue')


// 邮箱分享页面（无需登录）
const ShareMailbox = () => import('@/views/portal/share/index.vue')
const ShareLinks = () => import('@/views/portal/share-links/index.vue')

// 下载页面（无需登录）
const DownloadPage = () => import('@/views/download/index.vue')

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/mail-client/:file(index\\.html)?',
      redirect: '/'
    },
    {
      path: '/:topic(temp-mail|domain-mail|external-mail|189|163|outlook|email-automation)?/:file(index\\.html)?',
      name: 'mail-landing',
      sensitive: true,
      component: () => import('@/views/portal/landing/index.vue')
    },
    {
      path: '/login',
      name: 'login',
      component: Login
    },
    {
      path: '/auth/google/success',
      name: 'google-success',
      component: GoogleSuccess
    },
    {
      path: '/auth/google/choose',
      name: 'google-choose',
      component: GoogleChoose
    },
    {
      path: '/workspace',
      component: UserLayout,
      children: [
        {
          path: '',
          name: 'dashboard',
          component: Dashboard,
          props: { initialMailboxType: 'system' },
          meta: { mailboxType: 'system' }
        },
        {
          path: '/share-links',
          name: 'share-links',
          component: ShareLinks
        }
      ]
    },
    // 兼容旧资料链接及 Google 绑定回调，查询参数会保留到个人设置。
    {
      path: '/profile',
      redirect: '/user/settings'
    },
    {
      path: '/open-platform/:section?',
      name: 'open-platform',
      component: OpenPlatformPage,
      meta: { seo: { canonicalPath: '/open-platform' } }
    },
    {
      path: '/automation',
      name: 'automation',
      redirect: '/user/automation/workflows',
      meta: { requiresAuth: true }
    },
    {
      path: '/automation/triggers',
      name: 'automation-triggers',
      redirect: '/user/automation/workflows',
      meta: { requiresAuth: true }
    },
    {
      path: '/automation/workflows',
      name: 'automation-workflows',
      redirect: '/user/automation/workflows',
      meta: { requiresAuth: true }
    },
    {
      path: '/workflows/execution-history',
      name: 'execution-history',
      component: ExecutionHistory,
      meta: { requiresAuth: true }
    },

    {
      path: '/mailbox-proxy',
      name: 'mailbox-proxy',
      component: ProxyManagement,
      meta: { requiresAuth: true }
    },
    {
      path: '/batch-workbench',
      redirect: '/mailbox-proxy'
    },
    {
      path: '/batch-send',
      redirect: '/mailbox-proxy'
    },
    {
      path: '/proxy',
      redirect: '/mailbox-proxy'
    },
    {
      path: '/payment',
      name: 'payment',
      component: PaymentPage,
      meta: { requiresAuth: true }
    },
    {
      path: '/about',
      name: 'about',
      component: AboutPage
    },
    {
      path: '/privacy-policy',
      name: 'privacy-policy',
      component: PrivacyPolicyPage
    },
    {
      path: '/terms-of-service',
      name: 'terms-of-service',
      component: TermsOfServicePage
    },
    {
      path: '/tools',
      redirect: '/tools/2fa-code'
    },
    {
      path: '/tools/2fa-code',
      name: 'totp-generator-tool',
      component: TotpGeneratorTool,
      meta: {
        seo: {
          title: '2FA 验证码生成器 - 免费 TOTP 工具',
          description: '在浏览器本地通过 Base32 密钥或 otpauth 链接生成 TOTP 两步验证码，密钥不会上传。',
          keywords: '2FA验证码,TOTP验证码,动态验证码,Google Authenticator',
          canonicalPath: '/tools/2fa-code'
        }
      }
    },
    // 邮箱分享页面（无需登录）
    {
      path: '/share/:token',
      name: 'share-mailbox',
      component: ShareMailbox
    },
    // 下载页面（无需登录）
    {
      path: '/download',
      name: 'download',
      component: DownloadPage
    },

    // 用户中心
    {
      path: '/user',
      component: UserLayout,
      redirect: () => getWorkspaceHome(),
      meta: { requiresAuth: true },
      children: [
        ...(['system', 'hosted', 'external'] as const).map(mailboxType => ({
          path: `mailboxes/${mailboxType}`,
          name: `user-mailboxes-${mailboxType}`,
          component: Dashboard,
          props: { initialMailboxType: mailboxType },
          meta: { mailboxType }
        })),
        {
          path: 'automation',
          name: 'user-automation',
          redirect: '/user/automation/workflows'
        },
        {
          path: 'automation/triggers',
          name: 'user-automation-triggers',
          redirect: '/user/automation/workflows'
        },
        {
          path: 'automation/workflows',
          name: 'user-automation-workflows',
          component: AutomationWorkflows
        },
        {
          path: 'automation/execution-history',
          name: 'user-automation-execution-history',
          component: ExecutionHistory
        },
        {
          path: 'purchases',
          name: 'user-purchases',
          component: UserPurchases
        },
        {
          path: 'finance',
          name: 'user-finance',
          component: UserFinance
        },
        {
          path: 'domains',
          name: 'user-domains',
          component: UserDomains
        },
        {
          path: 'email-reach',
          redirect: '/user/email-reach/dashboard'
        },
      {
        path: 'email-reach/dashboard',
        name: 'user-email-reach-dashboard',
        component: UserEmailReachDashboard
      },
      {
        path: 'email-reach/templates',
        name: 'user-email-reach-templates',
        component: UserEmailReachTemplates
      },
      {
        path: 'email-reach/templates/create',
        name: 'user-email-reach-template-create',
        component: UserEmailReachTemplateEditor
      },
      {
        path: 'email-reach/templates/:id/edit',
        name: 'user-email-reach-template-edit',
        component: UserEmailReachTemplateEditor
      },
      {
        path: 'email-reach/quota',
        redirect: '/user/email-reach/dashboard'
      },
      {
        path: 'email-reach/members',
        name: 'user-email-reach-members',
        component: UserEmailReachMembers
      },
      {
        path: 'email-reach/member-groups',
        name: 'user-email-reach-member-groups',
        component: UserEmailReachMemberGroups
      },
      {
        path: 'email-reach/member-tags',
        name: 'user-email-reach-member-tags',
        component: UserEmailReachMemberTags
      },
      {
        path: 'email-reach/tasks',
        name: 'user-email-reach-tasks',
        component: UserEmailReachTasks
      },
      {
        path: 'email-reach/tasks/:id',
        redirect: '/user/email-reach/tasks'
      },
      {
        path: 'email-reach/replies',
        redirect: '/user/email-reach/dashboard'
      },
      {
        path: 'email-reach/records',
        name: 'user-email-reach-records',
        component: UserEmailReachRecords
      },
      {
        path: 'email-reach/recipients',
        name: 'user-email-reach-recipients',
        component: UserEmailReachRecipients
      },
      {
        path: 'email-reach/unsubscribes',
        name: 'user-email-reach-unsubscribes',
        component: UserEmailReachUnsubscribes
      },
      {
        path: 'external-batch-verify',
        name: 'user-external-batch-verify',
        component: UserExternalBatchVerify,
        meta: { keepAlive: true }
      },
      {
          path: 'external-bulk-send',
          name: 'user-external-bulk-send',
          component: UserExternalBulkSend
        },
        {
          path: 'external-outbox',
          name: 'user-external-outbox',
          component: UserExternalOutbox
        },
        {
          path: 'external-group-management',
          name: 'user-external-group-management',
          component: UserExternalGroupManagement
        },
        {
          path: 'external-batch-repair',
          name: 'user-external-batch-repair',
          component: UserExternalBatchRepair
        },
        {
          path: 'external-proxy-management',
          name: 'user-external-proxy-management',
          component: UserExternalProxyManagement
        },
        {
          path: 'settings',
          name: 'user-settings',
          component: UserSettings
        },
        {
          path: 'tools/2fa-code',
          name: 'user-totp-generator',
          component: TotpGeneratorTool,
          props: { embedded: true }
        },
        {
          path: 'announcements',
          name: 'user-announcements',
          component: UserAnnouncements
        },
        {
          path: 'notifications',
          name: 'user-notifications',
          component: UserNotifications
        },
        {
          path: 'developer',
          redirect: '/user/developer/api-keys'
        },
        {
          path: 'developer/api-keys',
          name: 'user-developer',
          component: UserDeveloper
        },
        {
          path: 'developer/:section',
          redirect: '/user/developer/api-keys'
        }
      ]
    },

    {
      path: '/admin',
      component: AdminLayout,
      meta: { requiresAuth: true, requiresAdmin: true },
      children: [
        {
          path: 'domains',
          name: 'admin-domains',
          component: DomainManage
        },
        {
          path: 'monitoring',
          name: 'admin-monitoring',
          component: MonitoringDashboard,
          meta: { monitoringSection: 'overview' }
        },
        {
          path: 'monitoring/business',
          name: 'admin-monitoring-business',
          component: MonitoringDashboard,
          meta: { monitoringSection: 'business' }
        },
        {
          path: 'monitoring/external-mailboxes',
          redirect: '/admin/monitoring/business'
        },
        {
          path: 'monitoring/traffic',
          name: 'admin-monitoring-traffic',
          redirect: '/admin/monitoring'
        },
        {
          path: 'proxy',
          name: 'admin-proxy',
          component: AdminProxyManagement
        },
        {
          path: 'users',
          name: 'admin-users',
          component: AdminUserManagement
        },
        { path: 'mailbox-issue-reports', name: 'admin-mailbox-issue-reports', component: MailboxIssueReports },
        {
          path: 'outlook-inventory',
          name: 'admin-outlook-inventory',
          component: OutlookInventory
        },
        {
          path: 'paypal-recharges',
          name: 'admin-paypal-recharges',
          component: PayPalRecharges
        },
        {
          path: 'announcements',
          name: 'admin-announcements',
          component: AnnouncementManagement
        },
        {
          path: 'help-center',
          name: 'admin-help-center',
          component: HelpCenterManagement
        },
        {
          path: 'miniapp-management',
          name: 'admin-miniapp-management',
          component: MiniappManagement
        },
        {
          path: 'transactions',
          name: 'admin-transactions',
          component: TransactionManagement
        },
        {
          path: 'email-reach-overview',
          name: 'admin-email-reach-overview',
          component: AdminEmailReachOverview
        },
        {
          path: 'email-reach-users',
          name: 'admin-email-reach-users',
          component: AdminEmailReachUsers
        },
        {
          path: 'email-reach-templates',
          name: 'admin-email-reach-templates',
          component: AdminEmailReachTemplates
        },
        {
          path: 'email-reach-risk',
          name: 'admin-email-reach-risk',
          component: AdminEmailReachRisk
        },
        {
          path: 'email-reach-unsubscribes',
          name: 'admin-email-reach-unsubscribes',
          component: AdminEmailReachUnsubscribes
        },
        {
          path: 'email-reach-image-reviews',
          name: 'admin-email-reach-image-reviews',
          component: AdminEmailReachImageReviews
        },
        {
          path: 'email-reach-settings',
          name: 'admin-email-reach-settings',
          component: AdminEmailReachSettings
        }
      ]
    },
    {
      // 通配符路由 - 必须放在最后
      path: '/:pathMatch(.*)*',
      name: 'NotFound',
      redirect: '/'
    }
  ]
})

// 路由守卫
router.beforeEach(async (to, _from, next) => {
  const userStore = useUserStore()

  // 检查本地存储的认证状态（只在初始加载时检查一次）
  if (!userStore.isAuthenticated && !userStore.user) {
    await userStore.checkAuth()
  }

  // 如果要访问登录页面且用户已认证，重定向到首页
  if (to.path === '/login' && userStore.isAuthenticated && !(isAndroidApp() && to.query.bind === 'app')) {
    const redirectPath = typeof to.query.redirect === 'string' && to.query.redirect.startsWith('/')
      ? to.query.redirect
      : '/user'
    next(redirectPath)
    return
  }

  const homepage = to.name === 'mail-landing' && !to.params.topic
  if (homepage && ['system', 'hosted', 'external'].includes(String(to.query.mailbox))) {
    const mailboxType = String(to.query.mailbox)
    const query = { ...to.query, mailbox: undefined }
    next({
      path: mailboxType === 'system' && !userStore.isAuthenticated
        ? '/workspace'
        : `/user/mailboxes/${mailboxType}`,
      query,
      hash: to.hash,
      replace: true
    })
    return
  }

  // 原生应用和原有文件夹书签直达邮箱，网站根路径显示专题首页。
  if ((homepage && (isTauri() || isAndroidApp() || ['inbox', 'spam', 'trash'].includes(String(to.query.folder)))) ||
      (to.name === 'user-mailboxes-system' && !userStore.isAuthenticated)) {
    next({ path: '/workspace', query: to.query, hash: to.hash, replace: true })
    return
  }

  if (to.name === 'mail-landing') {
    const { prepareLandingRoute } = await import('@/views/portal/landing/source')
    prepareLandingRoute(to, Boolean(_from.name))
  }

  // 检查需要认证的路由
  if (to.meta.requiresAuth && !userStore.isAuthenticated) {
    next({ path: '/login', query: { redirect: to.fullPath } })
    return
  }

  // 检查需要管理员权限的路由
  if (to.meta.requiresAdmin) {
    if (!userStore.isAuthenticated) {
      next({ path: '/login', query: { redirect: to.fullPath } })
      return
    }

    // 确保用户数据已加载
    if (!userStore.user) {
      try {
        const result = await userStore.updateUserProfile()
        if (result && !result.success) {
          userStore.logout()
          next('/login')
          return
        }
      } catch (error) {
        userStore.logout()
        next('/login')
        return
      }
    }

    // 检查管理员权限
    if (!(userStore.user as any)?.is_admin) {
      next('/')
      return
    }
  }

  next()
})

export default router
