import { onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { postPageView } from '@/api/pageView'
import { getBrowserInstanceId, getClientPlatform, getTabSessionId } from '@/services/sessionIdentity'

/**
 * 页面访问统计组合式函数
 * 用于自动记录页面访问（PV/UV）
 */
export function usePageTracking() {
  const route = useRoute()
  const sessionId = getTabSessionId()
  const clientPlatform = getClientPlatform()
  
  // 记录页面访问
  const recordPageView = async (customPage?: string) => {
    try {
      const source = clientPlatform === 'web' && typeof route.meta.landingSource === 'string' && route.meta.landingSource
      const page = customPage || (source ? (route.params.topic ? '/' + route.params.topic + '/' : '/') : route.path)
      const userAgent = navigator.userAgent
      await postPageView({
        page,
        ...(source ? { landing_source: source } : {}),
        user_agent: userAgent,
        session_id: sessionId,
        visitor_id: getBrowserInstanceId(),
        client_platform: clientPlatform
      })
    } catch (error) {
      console.error('❌ 记录页面访问失败:', error)
    }
  }
  
  // 防抖计时器
  let debounceTimer: number | null = null
  
  // 防抖的页面访问记录
  const debouncedRecordPageView = (customPage?: string) => {
    if (debounceTimer) {
      window.clearTimeout(debounceTimer)
    }

    if (route.meta.landingSource) {
      void recordPageView(customPage)
      return
    }
    debounceTimer = window.setTimeout(() => {
      recordPageView(customPage)
    }, 1000) // 1秒防抖
  }
  
  // 页面加载时记录访问
  onMounted(() => {
    debouncedRecordPageView()
  })

  watch(
    () => route.fullPath,
    () => {
      debouncedRecordPageView()
    }
  )
  
  // 页面卸载时清理
  onUnmounted(() => {
    if (debounceTimer) {
      window.clearTimeout(debounceTimer)
    }
  })
  
  return {
    recordPageView: debouncedRecordPageView
  }
}
