<template>
  <AdminDataTable
    :title="t('workflowList.title')"
    :loading="loading"
    :column-count="6"
    :scrollable="fillHeight"
    :fill-empty-height="fillHeight && !workflows.length"
  >
    <template #thead>
      <tr>
        <th v-for="label in ['info', 'status', 'inventory', 'triggers', 'steps', 'actions']" :key="label" class="px-6 py-3 text-left text-xs font-medium">
          {{ t(`workflowList.${label}`) }}
        </th>
      </tr>
    </template>
    <template #tbody>
      <tr v-for="workflow in workflows" :key="workflow.workflow_id" class="hover:bg-gray-50" :class="highlightWorkflowId === workflow.workflow_id ? 'bg-yellow-50' : ''">
        <td class="px-6 py-4">
          <div class="text-sm font-medium text-gray-900">{{ workflow.name }}</div>
          <div v-if="workflow.description !== workflow.name" class="mt-1 max-w-sm truncate text-sm text-gray-500">{{ workflow.description }}</div>
        </td>
        <td class="px-6 py-4 text-sm">{{ statusLabel(workflow.status) }}</td>
        <td class="px-6 py-4 text-sm">
          <button v-if="workflow.inventory_enabled" class="text-primary-600" @click="$emit('manage-inventory', workflow)">
            {{ workflow.inventory_count || 0 }}
          </button>
          <span v-else>—</span>
        </td>
        <td class="px-6 py-4 text-sm">{{ workflow.trigger_count || 0 }}</td>
        <td class="px-6 py-4 text-sm">{{ workflow.steps?.length || 0 }}</td>
        <td class="px-6 py-4">
          <div class="flex items-center gap-2">
            <ActionButton icon="edit" variant="edit" :tooltip="t('workflowList.edit')" @click="$emit('edit', workflow)" />
            <ActionButton icon="play" variant="primary" :tooltip="t('workflowList.execute')" @click="$emit('execute', workflow)" />
            <ActionButton icon="clock" :tooltip="t('workflowList.executionHistory')" @click="viewHistory(workflow)" />
            <ActionButton v-if="!workflow.inventory_enabled" icon="download" :tooltip="t('workflowList.export')" @click="$emit('export', workflow)" />
            <ActionButton icon="delete" variant="delete" :tooltip="t('workflowList.delete')" @click="$emit('delete', workflow)" />
          </div>
        </td>
      </tr>
    </template>
  </AdminDataTable>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ActionButton from '@/components/ActionButton/index.vue'
import AdminDataTable from '@/components/AdminDataTable/index.vue'

defineProps({
  workflows: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  fillHeight: { type: Boolean, default: false },
  highlightWorkflowId: { type: String, default: null }
})
defineEmits(['delete', 'manage-inventory', 'execute', 'edit', 'export'])
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const statusLabel = (status) => {
  const labels = { active: 'workflowList.statusActive', inactive: 'workflowList.statusInactive', draft: 'workflowList.statusDraft' }
  return labels[status] ? t(labels[status]) : status
}
const viewHistory = (workflow) => {
  const path = route.path.startsWith('/user/') ? '/user/automation/execution-history' : '/workflows/execution-history'
  router.push({ path, query: { workflow_id: workflow.workflow_id, workflow_name: workflow.name } })
}
</script>
