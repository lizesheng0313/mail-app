<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useUserStore } from '@/stores/user'
import LandingView from './LandingView.vue'
import type { Topic } from './content'

const route = useRoute()
const user = useUserStore()
const key = computed(() => (route.params.topic || 'mail-client') as Topic)
watch(key, () => window.scrollTo(0, 0), { flush: 'post' })
</script>

<template>
  <LandingView :key="key" :topic="key" :signed-in="user.isAuthenticated" />
</template>
