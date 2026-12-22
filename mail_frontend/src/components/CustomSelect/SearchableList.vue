<template>
  <div ref="root" role="group" :aria-label="placeholder" @keydown="navigate"
    class="flex min-w-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white focus-within:border-primary-500 focus-within:ring-2 focus-within:ring-primary-100">
    <div class="shrink-0 border-gray-100" :class="{ 'border-b': $slots.default }">
      <BaseInput type="search" size="sm" :model-value="modelValue" :placeholder="placeholder"
        :aria-label="placeholder" :maxlength="maxLength" :disabled="disabled" :data-testid="inputTestId"
        autocomplete="off" class="!rounded-none !border-0 !ring-0"
        @update:model-value="emit('update:modelValue', String($event))" @enter="emit('enter')">
        <template #left-icon><MagnifyingGlassIcon class="h-4 w-4 text-gray-400" /></template>
      </BaseInput>
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { MagnifyingGlassIcon } from '@heroicons/vue/24/outline'
import BaseInput from '@/components/BaseInput/index.vue'

defineProps<{ modelValue: string; placeholder: string; maxLength?: number; disabled?: boolean; inputTestId?: string }>()
const emit = defineEmits<{ 'update:modelValue': [query: string]; enter: [] }>()
const root = ref<HTMLElement>()

function navigate(event: KeyboardEvent) {
  if (event.isComposing || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
  const choices = Array.from(root.value!.querySelectorAll<HTMLElement>('input[type=search], [data-choice]:not(:disabled)'))
  const index = choices.indexOf(event.target as HTMLElement)
  if (index < 0) return
  event.preventDefault()
  event.stopPropagation()
  choices[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
}
</script>
