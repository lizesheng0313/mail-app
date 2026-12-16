<template><span v-if="false" /></template>

<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { useUserStore } from '@/stores/user'
import { useDesktopOAuthKeepAlive } from '@/composables/useDesktopOAuthKeepAlive'
import { desktopExternalMailSync } from '@/services/desktopExternalMailSync'
import { stopDesktopMailboxCache } from '@/services/desktopMailboxCache'

const user = useUserStore()
const oauth = useDesktopOAuthKeepAlive()
const stop = () => {
  oauth.stop()
  void desktopExternalMailSync.stop()
  stopDesktopMailboxCache()
}
watch(() => [user.isAuthenticated, user.user?.id] as const, ([authenticated, userId]) => {
  if (!authenticated) { stop(); return }
  void oauth.start().catch(console.warn)
  void desktopExternalMailSync.start(Number(userId || 0)).catch(console.warn)
}, { immediate: true })
onBeforeUnmount(stop)
</script>
