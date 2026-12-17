<template>
  <div class="mailbox-creation-actions flex items-center gap-1">
    <MailAction :icon="EnvelopePlusIcon" :label="primaryLabel" :disabled="primaryDisabled" data-guide="random" @click="emit('primary')" />
    <MailAction :icon="PencilSquareIcon" :label="customLabel" data-guide="custom" @click="emit('custom')" />
  </div>
</template>

<script setup lang="ts">
import { PencilSquareIcon } from '@heroicons/vue/24/outline'
import EnvelopePlusIcon from './EnvelopePlusIcon.vue'
import MailAction from '../MailAction.vue'

defineProps<{ primaryLabel: string; customLabel: string; primaryDisabled?: boolean }>()
const emit = defineEmits<{ primary: []; custom: [] }>()
</script>
