<template>
  <button type="button" class="palette-tile" :data-tool-name="item.name"
    :class="blocked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'"
    :disabled="locked || !!restriction" :aria-disabled="locked || blocked" :draggable="!locked && !narrow && !blocked"
    @click="emit('add', item)" @dragstart="startDrag" @dragend="emit('drag', '')">
    <NotificationIcon v-if="item.notification" :kind="item.notification.kind" class="h-5 w-5 shrink-0" />
    <span v-else class="palette-icon" :class="tone">
      <component :is="restriction ? LockClosedIcon : icon" class="h-3.5 w-3.5" />
    </span>
    <span class="min-w-0 break-words">
      {{ title }}
      <span v-if="restriction" class="block text-[10px] text-gray-500">{{ restriction }}</span>
    </span>
  </button>
</template>

<script setup lang="ts">
import type { Component } from 'vue'
import { LockClosedIcon } from '@heroicons/vue/24/outline'
import type { PaletteStep } from './platformNodes'
import NotificationIcon from './NotificationIcon.vue'

const props = defineProps<{
  item: PaletteStep; title: string; icon: Component; tone: string
  locked: boolean; narrow: boolean; blocked: boolean; restriction?: string
}>()
const emit = defineEmits<{ add: [item: PaletteStep]; drag: [name: string] }>()
function startDrag(event: DragEvent) {
  if (props.locked || props.narrow || props.blocked || !event.dataTransfer) {
    event.preventDefault()
    return
  }
  event.dataTransfer.setData('application/x-workflow-tool', props.item.name)
  event.dataTransfer.effectAllowed = 'copy'
  emit('drag', props.item.name)
}
</script>
