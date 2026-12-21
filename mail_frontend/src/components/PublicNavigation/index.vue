<template>
  <nav :class="vertical ? 'flex flex-col items-stretch gap-1' : 'hidden min-w-0 items-center gap-3 md:flex lg:gap-4'">
    <router-link
      v-for="item in visibleItems"
      :key="item.path"
      :to="item.path"
      class="font-medium text-black transition-colors hover:text-primary-600"
      :class="vertical ? 'rounded-lg px-3 py-2.5 text-sm hover:bg-gray-50' : 'py-1 text-center text-xs lg:text-sm'"
      active-class="text-primary-600 font-semibold"
      exact-active-class="text-primary-600 font-semibold"
    >
      {{ item.label }}
    </router-link>
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { isTauri } from '@/services/api'
import { isAndroidApp } from '@/services/clientPlatform'

const props = withDefaults(defineProps<{ guest?: boolean; vertical?: boolean }>(), {
  guest: false,
  vertical: false
})

const { t, locale } = useI18n()
const visibleItems = computed(() => {
  return [
    ...(!isTauri() && !isAndroidApp() && locale.value.startsWith('zh')
      ? [{ path: '/mail-client/', label: locale.value === 'zh-TW' ? '產品介紹' : '产品介绍' }] : []),
    ...(!props.guest ? [{ path: '/open-platform', label: t('pageHeader.openPlatform') }] : []),
    ...(!isTauri() ? [{ path: '/download', label: t('pageHeader.downloadClient') }] : []),
    { path: '/about', label: t('pageHeader.about') }
  ]
})
</script>
