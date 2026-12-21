import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './style.css'
import { isTauri } from '@/services/api'
import { setupSeo } from '@/seo'
import { i18n } from '@/i18n'
import { useLocaleStore } from '@/stores/locale'
import { isAndroidApp } from '@/services/clientPlatform'
import { openMobileSession } from '@/services/mobileSession'
import { useUserStore } from '@/stores/user'
import { installDialogViewport } from '@/services/dialogViewport'

// 桌面端添加标识 class
if (isTauri()) {
  document.body.classList.add('is-tauri')
}

async function bootstrap() {
  installDialogViewport()
  const app = createApp(App)
  const pinia = createPinia()

  app.use(pinia)
  app.use(i18n)

  if (isAndroidApp()) {
    document.body.classList.add('is-android-app')
    const { installMobileDownloads } = await import('@/services/mobileDownloads')
    installMobileDownloads()
    const session = await openMobileSession()
    const user = useUserStore(pinia)
    if (session) {
      user.isAuthenticated = true
      user.user = session.user
    }
  }

  const localeStore = useLocaleStore(pinia)
  try {
    await localeStore.initialize()
  } catch (error) {
    console.error('加载语言包失败:', error)
    await localeStore.setLocale('zh-CN')
  }

  app.use(router)
  setupSeo(router, i18n)
  // Keep the pre-rendered marketing page visible until its lazy route is ready.
  if (document.querySelector('#app > .mail-landing')) {
    // Leave the public links usable if the route chunk cannot load.
    if (!await router.isReady().then(() => true, () => false)) return
  }
  app.mount('#app')
}

void bootstrap().catch(() => {
  const root = document.getElementById('app')
  if (!root) return
  const status = document.createElement('p')
  status.textContent = '手机端连接失败'
  const retry = document.createElement('button')
  retry.textContent = '重试'
  retry.onclick = () => window.location.reload()
  root.replaceChildren(status, retry)
  if (isAndroidApp() && localStorage.getItem('app_has_bound') === 'true') {
    const guest = document.createElement('button')
    guest.textContent = '访客空间'
    guest.onclick = async () => {
      guest.disabled = true
      try {
        await openMobileSession('guest')
        window.location.assign('/')
      } catch {
        guest.disabled = false
      }
    }
    root.append(guest)
  }
})
