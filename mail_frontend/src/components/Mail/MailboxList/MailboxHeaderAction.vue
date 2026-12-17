<template>
  <MailAction :icon="PlusIcon" :label="label" :disabled="disabled" data-guide="add" @click="emit('click')" />
</template>

<script setup lang="ts">
import { PlusIcon } from '@heroicons/vue/24/outline'
import MailAction from '../MailAction.vue'

defineProps<{ label: string; disabled?: boolean }>()
const emit = defineEmits<{ click: [] }>()
</script>
