<template>
  <WorkflowCanvasEditor :workflow="workflow" :initial-preset="initialPreset"
    unified @close="$emit('close')" @saved="value => $emit('created', value)" />
</template>

<script setup lang="ts">
import WorkflowCanvasEditor from '@/ai/workflow/WorkflowCanvasEditor.vue'
defineProps<{ workflow?: Record<string, any>; initialPreset?: 'links' | 'auxiliary' }>()
defineEmits<{ close: []; created: [workflow: Record<string, any>] }>()
</script>
