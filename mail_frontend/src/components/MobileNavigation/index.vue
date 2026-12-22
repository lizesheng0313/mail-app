<template>
  <nav v-if="visible" aria-label="手机端导航" class="mobile-navigation">
    <router-link v-for="item in items" :key="item.path" :to="item.path"
      :aria-current="active(item.path) ? 'page' : undefined" :class="{ active: active(item.path) }">
      <component :is="item.icon" class="h-5 w-5" aria-hidden="true" />
      <span>{{ item.label }}</span>
    </router-link>
  </nav>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { EnvelopeIcon, GlobeAltIcon, InboxStackIcon, UserCircleIcon } from '@heroicons/vue/24/outline'
import { isAndroidApp } from '@/services/clientPlatform'
const route = useRoute()
const { t } = useI18n()
const visible = computed(() => isAndroidApp() &&
  !['/login', '/auth/', '/admin', '/share/'].some(path => route.path.startsWith(path)))
const items = computed(() => [
  { path: '/user/mailboxes/system', label: t('home.temporaryMailbox'), icon: EnvelopeIcon },
  { path: '/user/mailboxes/hosted', label: t('home.hostedMailbox'), icon: GlobeAltIcon },
  { path: '/user/mailboxes/external', label: t('home.externalMailbox'), icon: InboxStackIcon },
  { path: '/user/settings', label: t('userLayout.personalSettings'), icon: UserCircleIcon },
])
const active = (path: string) => route.path === path || (path.endsWith('/system') && route.path === '/workspace')
</script>
<style>
.mobile-navigation { position: fixed; z-index: 3500; bottom: 0; left: 0; right: 0; height: 64px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); background: white; border-top: 1px solid #e5e7eb; }
.mobile-navigation a { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: #6b7280; font-size: 11px; text-align: center; }
.mobile-navigation a.active { color: #167348; font-weight: 600; }
.is-android-app .app-user-shell { height: calc(100vh - 64px); height: calc(100dvh - 64px); }
.is-android-app #app { padding-bottom: 64px; }
</style>
