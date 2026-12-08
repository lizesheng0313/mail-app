<template>
  <AdminDataTable
    :title="t('workflowList.title')"
    :loading="loading"
    :column-count="5"
    :scrollable="fillHeight"
    :fill-empty-height="fillHeight && !workflows.length"
  >
    <template #thead>
      <tr>
        <th v-for="label in ['workflowList.info', 'workflowList.status', 'workflowDetail.createdAt', 'workflowDetail.updatedAt', 'workflowList.actions']" :key="label" class="whitespace-nowrap px-6 py-3 text-left text-xs font-medium">
          {{ t(label) }}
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
        <td class="whitespace-nowrap px-6 py-4 text-sm tabular-nums text-gray-500">{{ formatTimestamp(workflow.created_at) || '—' }}</td>
        <td class="whitespace-nowrap px-6 py-4 text-sm tabular-nums text-gray-500">{{ formatTimestamp(workflow.updated_at) || '—' }}</td>
        <td class="px-6 py-4">
          <div class="flex items-center gap-2">
            <ActionButton icon="edit" variant="edit" :tooltip="t('workflowList.edit')" @click="$emit('edit', workflow)" />
            <ActionButton icon="clock" :tooltip="t('workflowList.executionHistory')" @click="viewHistory(workflow)" />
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
import { formatTimestamp } from '@/utils/timeUtils'

defineProps({
  workflows: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  fillHeight: { type: Boolean, default: false },
  highlightWorkflowId: { type: String, default: null }
})
defineEmits(['delete', 'manage-inventory', 'edit'])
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
