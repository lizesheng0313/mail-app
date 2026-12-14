<template>
  <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" :data-notification="kind">
    <g v-if="kind === 'dingtalk'">
      <rect width="32" height="32" rx="8" fill="#1686ff" />
      <path fill="white" d="M4.4 6c6.8 1.1 14 2.6 21.4 4.5.9.3 1 .8.6 1.4l-5.8 7.5h3L13 29l2.5-6.6h-4.3l2-3.2c-2.8.1-4.8-1-5.5-3.6l8.1 1.1c-5.4-1.7-8.6-2-9.7-6l10.8 2.4C10.4 10.1 5.9 10.3 4.4 6Z" />
    </g>
    <g v-else-if="kind === 'feishu'">
      <path fill="#00bdba" d="M2 6.4c5.2 4.3 11.3 6.2 18.6 6.3L13 20.6C6.8 19 2.1 13 2 6.4Z" />
      <path fill="#3370ff" d="M2 15.5c4.9 4.6 11.4 4.7 16.7-.3l6.1-5.7 3.8 2.6L20 26c-1.1 1.7-2.3 2-4.3 1.5C9.6 26.2 4.8 22 2 15.5Z" />
      <path fill="#00d6cc" d="m16.5 15.7 6.8-10.1c1.2-1.8 3.7-1.6 4.5.3L31 13l-4.4-1.1-5.5 5.7Z" />
      <path fill="#1456f0" d="m15 17.8 10.5-8.9c.9-.8 1.6-.5 2.3.2L31 13l-4.4-1.1-7 7.5Z" />
    </g>
    <g v-else-if="kind === 'wecom'">
      <path fill="#1677f6" d="M16 2.5C7.9 2.5 1.4 8 1.4 15c0 4 2.1 7.2 5.6 9.6l-1 4.8 5.9-2.7c1.4.4 2.6.5 4.1.5 8 0 14.6-5.4 14.6-12.2S24 2.5 16 2.5Z" />
      <path fill="#fff" d="m7.9 12 6.2 3.6L26.7 8 16.3 21c-.8 1-2.3 1.2-3.1.1Z" />
      <path fill="#ffbd30" d="m14.1 15.6 14-10c1.6-1.1 3.1.6 1.9 2L16.6 20.8Z" />
    </g>
    <g v-else stroke="#7355d9" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M10 8a6 6 0 1 1 11.9 1M13 26A6 6 0 1 1 5 17.6M21 17a6 6 0 1 1-1 10M16 8l8 14M8 22l7-12M9 22h15" />
      <circle cx="16" cy="8" r="1.6" /><circle cx="8" cy="22" r="1.6" /><circle cx="24" cy="22" r="1.6" />
    </g>
  </svg>
</template>

<script setup lang="ts">
import type { NotificationKind } from './notificationNodes'
defineProps<{ kind: NotificationKind }>()
</script>
