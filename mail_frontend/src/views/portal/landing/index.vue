<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { useUserStore } from '@/stores/user'
import LandingView from './LandingView.vue'
import type { Topic } from './content'

const route = useRoute()
const router = useRouter()
const user = useUserStore()
const key = computed(() => (route.params.topic || 'mail-client') as Topic)
watch(key, () => window.scrollTo(0, 0), { flush: 'post' })

const entering = ref(false)
onBeforeRouteLeave(to => { entering.value = Boolean(to.meta.mailboxType) })
const reset = () => { entering.value = false }
onUnmounted(router.afterEach(reset))
onUnmounted(router.onError(reset))
</script>

<template>
  <LandingView :key="key" :topic="key" :signed-in="user.isAuthenticated" :aria-busy="entering || undefined" />
</template>
