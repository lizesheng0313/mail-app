<template>
  <SidebarLayout
    class="app-user-shell"
    :title="t('pageHeader.siteName')"
    :logo-icon="UserIcon"
    :hide-brand-icon="true"
    :menu-sections="menuSections"
    :user-email="userInfo?.email || ''"
    :user-role="t('userLayout.userRole')"
    :page-title="isMailboxPage ? '' : currentPageTitle"
    :on-logout="logout"
  >
    <template #header-actions>
      <div class="flex min-w-0 items-center gap-3 max-md:shrink-0 lg:gap-4">
        <router-link
          :to="userStore.isAuthenticated ? '/user' : '/workspace'"
          class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-xs font-semibold text-primary-600 transition-colors hover:bg-primary-50 hover:text-primary-700 md:h-auto md:w-auto md:whitespace-nowrap md:rounded-none md:hover:bg-transparent lg:text-sm"
          :aria-label="t('pageHeader.workspace')"
          :title="t('pageHeader.workspace')"
          aria-current="page"
        >
          <HomeIcon class="h-5 w-5 md:hidden" aria-hidden="true" />
          <span class="hidden md:inline">{{ t('pageHeader.workspace') }}</span>
        </router-link>
        <PublicNavigation />
      </div>
      <AccountActions :guide-page="guidePage" @guides-reset="workspaceGuide?.replay()" />
    </template>
    <div class="flex h-full min-h-0 flex-col">
      <div
        v-if="mailboxTabs.length"
        class="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-gray-200"
      >
        <nav :aria-label="t('workspace.mailboxTools')" class="flex min-w-0 max-w-full gap-4 overflow-x-auto sm:gap-5">
          <router-link
            v-for="item in mailboxTabs"
            :key="`${item.path}:${item.folder || ''}`"
            :data-guide="item.path === '/user/domains' ? 'domains' : guidePage === 'domains' && !item.folder ? 'domainInbox' : undefined"
            :to="{ path: item.path, query: item.folder ? { folder: item.folder } : {} }"
            class="whitespace-nowrap border-b-2 px-1 py-2 text-sm font-medium transition-colors"
            :class="
              isMailboxTabActive(item)
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            "
            :aria-current="isMailboxTabActive(item) ? 'page' : undefined"
            >{{ item.label }}</router-link
          >
        </nav>
        <ExternalMailboxActions
          v-if="isExternalMailboxPage"
          class="ml-auto"
          :compose="externalMailboxNavigation.compose"
          :tools="externalMailboxNavigation.tools"
        />
      </div>
      <div class="min-h-0 flex-1">
        <router-view v-slot="{ Component, route: childRoute }">
          <KeepAlive>
            <component v-if="childRoute.meta.keepAlive" :is="Component" />
          </KeepAlive>
          <component v-if="!childRoute.meta.keepAlive" ref="workspacePage" :is="Component" />
        </router-view>
      </div>
    </div>
  </SidebarLayout>
  <ImportantNotificationCenter v-if="userStore.isAuthenticated" />
  <WorkspaceGuide v-if="guidePage && userStore.isAuthenticated && userInfo?.id" ref="workspaceGuide"
    :key="userInfo.id + ':' + guidePage" :page="guidePage" :user-id="userInfo.id" @replay="workspacePage?.showGuideStart?.()" />
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { HomeIcon, UserIcon } from '@heroicons/vue/24/outline'
import { useUserStore } from '@/stores/user'
import SidebarLayout from '@/components/SidebarLayout/index.vue'
import AccountActions from '@/components/AccountActions/index.vue'
import ImportantNotificationCenter from '@/components/ImportantNotificationCenter/index.vue'
import PublicNavigation from '@/components/PublicNavigation/index.vue'
import { createWorkspaceMenu, externalMailboxTabs } from '@/config/workspaceNavigation'

const ExternalMailboxActions = defineAsyncComponent(() => import('@/components/Mail/ExternalMailboxActions.vue'))
const WorkspaceGuide = defineAsyncComponent(() => import('@/components/Mail/WorkspaceGuide/index.vue'))

const router = useRouter()
const route = useRoute()
const workspacePage = ref()
const workspaceGuide = ref()
const userStore = useUserStore()
const { t } = useI18n()
const userInfo = computed(() => userStore.user)
const menuSections = computed(() => createWorkspaceMenu(t, {
  publicHome: !userStore.isAuthenticated || route.path === '/workspace',
  guest: !userStore.isAuthenticated,
  emailReachVisible: userStore.isAuthenticated && Boolean(userInfo.value?.email_reach_visible)
}))
const activeMailboxType = computed(() => route.meta.mailboxType)
const guidePage = computed(() => {
  if (route.path === '/share-links') return 'share-links'
  if (route.path === '/user/domains') return 'domains'
  if (['spam', 'trash'].includes(route.query.folder) || route.query.issue_report) return null
  return ['system', 'hosted', 'external'].includes(activeMailboxType.value) ? activeMailboxType.value : null
})
const isExternalMailboxPage = computed(() =>
  externalMailboxTabs(t).some((item) => item.path === route.path)
)
const externalMailboxNavigation = computed(() => {
  const [, compose, sent, ...tools] = externalMailboxTabs(t)
  return { compose, sent, tools }
})
const isMailboxPage = computed(() =>
  Boolean(activeMailboxType.value) || isExternalMailboxPage.value || route.path === '/user/domains'
)
const mailboxTabs = computed(() => {
  const folders = (type) => {
    const path = type === 'system' && route.path === '/workspace' ? '/workspace' : `/user/mailboxes/${type}`
    return [
      { path, label: t('mail.inbox') },
      { path, folder: 'spam', label: t('mailSpam.title') },
      { path, folder: 'trash', label: t('mailTrash.title') }
    ]
  }
  if (isExternalMailboxPage.value) {
    const [inbox, ...otherFolders] = folders('external')
    return [inbox, externalMailboxNavigation.value.sent, ...otherFolders]
  }
  if (activeMailboxType.value === 'hosted' || route.path === '/user/domains')
    return [
      ...folders('hosted'),
      { path: '/user/domains', label: t('userLayout.myDomains') }
    ]
  if (activeMailboxType.value === 'system') return folders('system')
  return []
})
const isMailboxTabActive = (item) => route.path === item.path &&
  (item.folder || 'inbox') === (['spam', 'trash'].includes(route.query.folder) ? route.query.folder : 'inbox')

// 当前页面标题
const currentPageTitle = computed(() => {
  if (activeMailboxType.value)
    return t(
      `home.${activeMailboxType.value === 'system' ? 'temporaryMailbox' : activeMailboxType.value === 'hosted' ? 'hostedMailbox' : 'externalMailbox'}`
    )
  if (isExternalMailboxPage.value) return t('home.externalMailbox')
  if (route.path === '/user/notifications') return t('pageHeader.notices')
  if (route.path === '/user/automation/workflows') return t('userLayout.automation')
  if (route.path === '/user/automation/execution-history') return '执行记录'
  if (route.path.startsWith('/user/developer/api-keys')) return t('userLayout.apiKeys')
  if (route.path === '/user/email-reach/dashboard') return t('userLayout.emailReachDashboard')
  if (route.path === '/user/email-reach/templates') return t('userLayout.emailReachTemplates')
  if (route.path === '/user/email-reach/templates/create') return '新建模板'
  if (route.path.startsWith('/user/email-reach/templates/') && route.path.endsWith('/edit'))
    return '编辑模板'
  if (route.path === '/user/email-reach/members') return t('userLayout.emailReachMembers')
  if (route.path === '/user/email-reach/member-groups') return '分组管理'
  if (route.path === '/user/email-reach/member-tags') return '标签管理'
  if (route.path === '/user/email-reach/tasks') return '发送任务'
  if (route.path.startsWith('/user/email-reach/tasks/')) return '任务明细'
  if (route.path === '/user/email-reach/records') return '行为明细'
  if (route.path === '/user/email-reach/recipients') return t('userLayout.emailReachRecipients')
  if (route.path === '/user/email-reach/unsubscribes') return t('userLayout.emailReachUnsubscribes')

  const titles = {
    '/share-links': t('shareMailbox.managedTitle'),
    '/user/tools/2fa-code': t('mail.footerTool2fa'),
    '/user/domains': t('userLayout.myDomains'),
    '/user/external-batch-verify': t('userLayout.batchVerify'),
    '/user/external-bulk-send': t('userLayout.bulkSend'),
    '/user/external-outbox': t('userLayout.outbox'),
    '/user/external-group-management': t('userLayout.groupManagement'),
    '/user/external-batch-repair': t('userLayout.batchRepair'),
    '/user/external-proxy-management': t('userLayout.proxyManagement'),
    '/user/purchases': t('userLayout.financeCenter'),
    '/user/finance': t('userLayout.financeCenter'),
    '/user/settings': t('userLayout.personalSettings'),
    '/user/announcements': t('userLayout.announcements')
  }
  return titles[route.path] || t('pageHeader.siteName')
})

const logout = async () => {
  const { isAndroidApp } = await import('@/services/clientPlatform')
  if (isAndroidApp()) {
    const { switchMobileAccount } = await import('@/services/mobileSession')
    await switchMobileAccount('guest')
    return
  }
  userStore.logout()
  router.push('/login')
}
</script>
