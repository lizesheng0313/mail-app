<template>
  <Teleport to="body">
    <WorkflowInteraction v-if="current && !(current.prompt.kind === 'temporary_purchase' && route?.path === '/user/finance')"
      :key="current.prompt.request_id" class="global-run-interaction"
      :prompt="current.prompt" :execution="current.execution || 0" @stop="stop" />
  </Teleport>
</template>
<script setup lang="ts">
import { inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { routeLocationKey } from 'vue-router'
import api from '@/services/api'
import { useUserStore } from '@/stores/user'
import WorkflowInteraction from './WorkflowInteraction.vue'
import type { RunPrompt } from './interaction'
const user = useUserStore()
const route = inject(routeLocationKey, null)
const current = ref<{ execution: number | null; prompt: RunPrompt } | null>(null)
let alive = true, generation = 0, timer: ReturnType<typeof setTimeout> | undefined
let controller: AbortController | undefined
async function load() {
  if (!alive || !user.user?.id) return
  clearTimeout(timer); controller?.abort(); const connection = new AbortController(); controller = connection
  const owner = user.user.id, version = generation
  try {
    const response: any = await api.get('/ai/workflows/pending-input', { signal: connection.signal, silentErrorMessage: true, suppressErrorMessage: true } as any)
    if (!alive || connection.signal.aborted || version !== generation || user.user?.id !== owner) return
    if (response.code === 0) current.value = response.data || null
  } catch { /* A transient read failure must not cancel the running task. */ }
  finally { if (alive && version === generation && controller === connection) timer = setTimeout(() => void load(), current.value ? 1500 : 5000) }
}
async function stop() {
  const item = current.value
  if (!item) return
  try {
    if (item.execution) await api.post(`/ai/workflows/runs/${item.execution}/stop`)
    else if (item.prompt.kind === 'auxiliary_binding') await api.delete('/unified-emails/microsoft-auxiliary/' + item.prompt.task_id)
    if (current.value === item) { current.value = null; clearTimeout(timer); void load() }
  } catch { /* Preserve the current task when stopping fails. */ }
}
watch(() => user.user?.id, () => {
  generation++; controller?.abort(); clearTimeout(timer); current.value = null
  if (alive) void load()
})
onMounted(() => void load())
onBeforeUnmount(() => { alive = false; generation++; clearTimeout(timer); controller?.abort() })
</script>
<style>
.global-run-interaction.workflow-interaction-layer { position: fixed; }
</style>
