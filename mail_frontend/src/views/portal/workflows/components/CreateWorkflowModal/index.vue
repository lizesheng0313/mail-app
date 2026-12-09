<template>
  <WorkflowCanvasEditor :workflow="workflow" unified @close="$emit('close')" @saved="value => $emit('created', value)" />
</template>

<script setup>
import WorkflowCanvasEditor from '@/ai/workflow/WorkflowCanvasEditor.vue'
defineProps({ workflow: { type: Object, default: null } })
defineEmits(['close', 'created'])
</script>
