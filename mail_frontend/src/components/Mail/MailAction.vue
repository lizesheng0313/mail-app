<template>
  <HoverTooltip :text="hint || label" :placement="placement">
    <button type="button" v-bind="$attrs" :aria-label="label"
      class="inline-flex shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary-600 disabled:cursor-not-allowed disabled:opacity-50"
      :class="[
        large ? 'h-10 w-10' : 'h-8 w-8',
        active ? 'bg-primary-100 text-primary-800' :
          tone === 'solid' ? 'bg-primary-600 text-white enabled:hover:bg-primary-700' :
          tone === 'danger' ? 'text-red-600 enabled:hover:bg-red-50' :
          tone === 'muted' ? 'text-slate-600 enabled:hover:bg-slate-100 enabled:hover:text-slate-900' :
          'text-primary-700 enabled:hover:bg-primary-50 enabled:hover:text-primary-800'
      ]">
      <component :is="icon" :class="large ? 'h-5 w-5' : 'h-[18px] w-[18px]'" aria-hidden="true" />
      <span class="sr-only">{{ label }}</span>
    </button>
  </HoverTooltip>
</template>

<script setup lang="ts">
import type { Component } from 'vue'
import HoverTooltip from '@/components/HoverTooltip/index.vue'

defineOptions({ inheritAttrs: false })
defineProps<{
  label: string
  hint?: string
  icon: Component
  active?: boolean
  large?: boolean
  tone?: 'solid' | 'muted' | 'danger'
  placement?: 'top' | 'bottom' | 'left' | 'right'
}>()
</script>
