<template>
  <div v-if="groups.length" class="subflows max-h-[32vh] shrink-0 overflow-y-auto border-t border-slate-200 bg-slate-50/70">
    <details v-for="group in groups" :key="group.id" open class="border-b border-slate-100 last:border-0">
      <summary class="flex cursor-pointer items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700">
        <ChevronDownIcon class="h-3.5 w-3.5 text-slate-400" />
        <ArrowPathIcon v-if="group.loop" class="h-4 w-4 text-violet-600" />
        {{ group.title }}
        <span class="font-normal text-slate-500">{{ t('workflowCanvas.templates.nodes', { count: group.nodes.length }) }}</span>
      </summary>
      <div class="grid gap-1.5 px-4 pb-3" style="grid-template-columns: repeat(auto-fill, minmax(154px, 1fr))">
        <button v-for="node in group.nodes" :key="node.id" type="button"
          class="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-white p-2 text-left hover:border-primary-300 hover:bg-primary-50 disabled:opacity-60"
          :disabled="disabled" @click="emit('open', group.id, node.id)">
          <WindowIcon v-if="node.browser" class="h-4 w-4 shrink-0 text-blue-600" />
          <EnvelopeIcon v-else-if="node.mail" class="h-4 w-4 shrink-0 text-emerald-600" />
          <Squares2X2Icon v-else class="h-4 w-4 shrink-0 text-slate-500" />
          <span class="min-w-0">
            <span class="block truncate text-xs font-medium text-slate-800">{{ node.title }}</span>
            <span v-if="node.kind && node.kind !== node.title" class="block truncate text-[11px] text-slate-500">{{ node.kind }}</span>
          </span>
        </button>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowPathIcon, ChevronDownIcon, EnvelopeIcon, Squares2X2Icon, WindowIcon } from '@heroicons/vue/24/outline'
import { findActionTool } from './configuration'
import { graphOf, type Draft } from './model'

const props = defineProps<{ draft: Draft; tools: any[]; disabled: boolean }>()
const emit = defineEmits<{ open: [parent: string, node: string] }>()
const { t, te } = useI18n()
const groups = computed(() => props.draft.steps.flatMap(parent => {
  const workflow = parent.parameters?.workflow
  if (!parent.plugin_id?.startsWith('builtin:') || !Array.isArray(workflow?.steps) || !workflow.steps.length) return []
  const parentNode = graphOf(props.draft).nodes.find(node => node.step_id === parent.step_id)
  const nodes = workflow.steps.map((step: Record<string, any>, index: number) => {
    const id = step.step_id || step.id || 'legacy_' + (index + 1)
    const node = workflow.settings?.workflow_canvas?.nodes?.find((item: { step_id?: string }) => item.step_id === id)
    const browser = step.plugin_id === 'local_browser'
    const key = 'workflowBrowser.nodes.' + step.action
    return { id: node?.id || 'step:' + id, title: node?.title || step.name || step.action, browser,
      mail: step.plugin_id?.startsWith('mail:'), kind: browser && te?.(key) ? t(key) : findActionTool(step, props.tools)?.title }
  })
  return [{ id: parent.step_id, title: parentNode?.title || parent.name, loop: parent.plugin_id === 'builtin:loop', nodes }]
}))
</script>

<style scoped>
details:not([open]) summary > svg:first-child { transform: rotate(-90deg); }
summary::-webkit-details-marker { display: none; }
</style>
