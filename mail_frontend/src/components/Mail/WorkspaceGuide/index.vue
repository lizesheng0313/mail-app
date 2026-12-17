<template>
  <GuidePanel :key="attempt" :page="page" :user-id="userId" :manual="attempt > 0" />
</template>

<script setup lang="ts">
import { ref } from 'vue'
import GuidePanel from './GuidePanel.vue'
import type { GuidePage } from './steps'

defineProps<{ userId: number; page: GuidePage }>()
const emit = defineEmits<{ replay: [] }>()
const attempt = ref(0)

function replay() {
  emit('replay')
  attempt.value++
}
defineExpose({ replay })
</script>
