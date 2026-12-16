<template>
  <div id="app">
    <RouterView />
    <MobileNavigation />
    <FloatingLiveChat v-if="userStore.isAuthenticated && userStore.user?.is_admin" v-show="!workflowAssistant && !mailComposer && !executionAssistantContext" />
    <UnifiedAssistant v-if="!userStore.user?.is_admin || workflowAssistant || assistantDock || mailComposer || executionAssistantContext" />
    <WorkflowInteractionHost v-if="userStore.isAuthenticated" />
    <SystemMaintenance ref="maintenanceRef" />
    <AppUpdater v-if="isTauri()" />
  </div>
</template>

<script setup lang="ts">
import { RouterView, useRouter } from 'vue-router'
import { defineAsyncComponent, provide, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useUserStore } from '@/stores/user'
import { usePageTracking } from '@/composables/usePageTracking'
import { useAuthSessionSync } from '@/composables/useAuthSessionSync'
import { useDesktopOAuthKeepAlive } from '@/composables/useDesktopOAuthKeepAlive'
import SystemMaintenance from '@/components/SystemMaintenance/index.vue'
import { registerMaintenanceCallback, isTauri } from '@/services/api'
import { showMessage } from '@/utils/message'
import { stopDesktopMailboxCache } from '@/services/desktopMailboxCache'
import { desktopExternalMailSync } from '@/services/desktopExternalMailSync'
import { setRealtimeIdentity, stopRealtime } from '@/services/realtimeClient'
import { dispatchMailboxChange } from '@/services/mailboxChanges'
import { workflowAssistant, assistantDock, executionAssistantContext } from '@/services/unifiedAssistant'
import { mailComposer } from '@/services/mailComposeAssistant'
import { startMobileHeartbeat } from '@/services/mobileSession'
import MobileNavigation from '@/components/MobileNavigation/index.vue'

const UnifiedAssistant = defineAsyncComponent(() => import('@/components/UnifiedAssistant/index.vue'))
const WorkflowInteractionHost = defineAsyncComponent(() => import('@/ai/workflow/WorkflowInteractionHost.vue'))
const AppUpdater = defineAsyncComponent(() => import('@/components/AppUpdater/index.vue'))
const FloatingLiveChat = defineAsyncComponent(() => import('@/components/FloatingLiveChat/index.vue'))

provide('workflow-interaction-host', true)
const router = useRouter()
const userStore = useUserStore()
const maintenanceRef = ref<InstanceType<typeof SystemMaintenance>>()
let unlistenOAuthCallback: null | (() => void) = null
let unlistenMailboxRecovery: null | (() => void) = null
const desktopOAuthKeepAlive = useDesktopOAuthKeepAlive()
const stopMobileHeartbeat = startMobileHeartbeat()
onBeforeUnmount(stopMobileHeartbeat)

// 启用页面访问统计
usePageTracking()
useAuthSessionSync()

watch(
  () => [userStore.isAuthenticated, userStore.user] as const,
  () => setRealtimeIdentity(userStore.isAuthenticated ? localStorage.getItem('token') || '' : '',
    userStore.isAuthenticated ? Number(userStore.user?.id || 0) : 0),
  { immediate: true }
)

// 应用启动时检查认证状态
onMounted(async () => {
  // Windows 桌面端：在标题栏显示版本号
  if (isTauri() && navigator.platform.toUpperCase().includes('WIN')) {
    try {
      const { getVersion } = await import('@tauri-apps/api/app')
      const { getCurrentWindow } = await import('@tauri-apps/api/window')
      const ver = await getVersion()
      await getCurrentWindow().setTitle(`肥猫猫 v${ver}`)
    } catch (e) {
      console.error('设置窗口标题失败:', e)
    }
  }

  if (isTauri()) {
    try {
      const { listen } = await import('@tauri-apps/api/event')
      unlistenMailboxRecovery = await listen('desktop-mailbox-recovered', (event: any) => {
        const mailboxId = Number(event.payload?.mailboxId || 0)
        if (!userStore.isAuthenticated || !mailboxId) return
        dispatchMailboxChange('accounts', mailboxId)
        window.dispatchEvent(new CustomEvent('external-mailbox-recovered', { detail: { mailboxId } }))
      })
      unlistenOAuthCallback = await listen('oauth-callback', async (event: any) => {
        const payload = event.payload || {}
        const path = payload.path || '/'
        const query = payload.query || {}

        if (path === '/oauth2/callback') {
          window.dispatchEvent(new CustomEvent('oauth2-callback', { detail: query }))
          if (query.oauth2_success === '1') {
            dispatchMailboxChange('oauth')
            if (query.oauth2_warning) {
              showMessage(`邮箱授权成功${query.email ? `: ${query.email}` : ''}，但首次收取失败`, 'warning')
            } else {
              showMessage(`邮箱授权成功${query.email ? `: ${query.email}` : ''}`, 'success')
            }
          } else if (query.oauth2_error) {
            showMessage(query.oauth2_error, 'error')
          }
          return
        }

        const search = new URLSearchParams(query).toString()
        const target = search ? `${path}?${search}` : path
        await router.replace(target)
      })
    } catch (e) {
      console.error('注册桌面端 OAuth 回调监听失败:', e)
    }
  }

  // 初始路由守卫统一校验登录，认证变化由下面的 watch 接续桌面同步。
  if (isTauri() && userStore.isAuthenticated) {
    void desktopOAuthKeepAlive.start().catch(console.warn)
    void desktopExternalMailSync.start(Number(userStore.user?.id || 0)).catch(console.warn)
  }

  registerMaintenanceCallback(() => {
    maintenanceRef.value?.show()
  })
})

watch(
  () => [userStore.isAuthenticated, userStore.user?.id] as const,
  async ([isAuthenticated, userId]) => {
    if (!isTauri()) return

    if (isAuthenticated) {
      void desktopOAuthKeepAlive.start().catch(console.warn)
      void desktopExternalMailSync.start(Number(userId || 0)).catch(console.warn)
    } else {
      desktopOAuthKeepAlive.stop()
      void desktopExternalMailSync.stop()
      stopDesktopMailboxCache()
    }
  }
)

onBeforeUnmount(() => {
  stopRealtime()
  unlistenOAuthCallback?.()
  unlistenMailboxRecovery?.()
  desktopOAuthKeepAlive.stop()
  void desktopExternalMailSync.stop()
  stopDesktopMailboxCache()
})
</script>
