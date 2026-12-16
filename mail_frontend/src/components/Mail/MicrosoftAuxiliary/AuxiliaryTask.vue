<template>
  <BaseModal :model-value="true" :title="t('automationWorkflows.auxiliary')" :show-footer="false"
    :close-on-click-outside="false" @close="emit('close')">
    <div class="space-y-5">
      <div class="space-y-1 text-sm">
        <p class="text-gray-500">{{ t('automationWorkflows.microsoft') }}</p>
        <p class="break-all font-medium">{{ primary.email }}</p>
      </div>
      <AuxiliaryBinding :key="primary.id" :mailbox-id="primary.id" :mailbox-email="primary.email" @started="emit('close')" />
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import BaseModal from '@/components/BaseModal/index.vue'
import type { Mailbox } from './candidates'
import AuxiliaryBinding from './AuxiliaryBinding.vue'

defineProps<{ primary: Mailbox }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
</script>
