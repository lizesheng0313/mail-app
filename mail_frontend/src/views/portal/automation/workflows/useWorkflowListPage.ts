import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { workflowApi } from '@/api/workflow'
import type { ApiResponse } from '@/types'
import { showMessage } from '@/utils/message'

type WorkflowItem = Record<string, any>

export function useWorkflowListPage() {
  const route = useRoute()
  const router = useRouter()
  const { t } = useI18n()

  const isWorkspaceView = computed(() => route.path.startsWith('/user/'))

  const loading = ref(false)
  const showCreateDialog = ref(false)
  const initialPreset = ref<'links' | 'auxiliary'>()
  const showDetailDialog = ref(false)
  const showHistoryDialog = ref(false)
  const showDeleteConfirm = ref(false)
  const showInventoryModal = ref(false)
  const importing = ref(false)
  const deleting = ref(false)
  const selectedWorkflow = ref<WorkflowItem | null>(null)
  const selectedInventoryWorkflow = ref<WorkflowItem | null>(null)
  const workflowToDelete = ref<WorkflowItem | null>(null)

  const importInputRef = ref<HTMLInputElement | null>(null)

  const searchQuery = ref('')
  const statusFilter = ref('')
  const workflows = ref<WorkflowItem[]>([])

  const statusOptions = computed(() => [
    { label: t('workflowFilters.allStatuses'), value: '' },
    { label: t('workflowList.statusActive'), value: 'active' },
    { label: t('workflowList.statusInactive'), value: 'inactive' },
    { label: t('workflowList.statusDraft'), value: 'draft' }
  ])

  const filteredWorkflows = computed(() => {
    let filtered = workflows.value

    if (searchQuery.value) {
      const query = searchQuery.value.toLowerCase()
      filtered = filtered.filter((workflow) =>
        workflow.name.toLowerCase().includes(query) ||
        workflow.description?.toLowerCase().includes(query)
      )
    }

    if (statusFilter.value) {
      filtered = filtered.filter((workflow) => workflow.status === statusFilter.value)
    }

    return filtered
  })

  const fetchWorkflows = async () => {
    loading.value = true
    try {
      const res = await workflowApi.getWorkflows() as unknown as ApiResponse<{ workflows: WorkflowItem[] }>
      if (res.code === 0 && res.data) {
        workflows.value = Array.isArray(res.data.workflows) ? res.data.workflows : []
      } else {
        workflows.value = []
      }
    } catch (error) {
      console.error('加载工作流失败:', error)
      workflows.value = []
    } finally {
      loading.value = false
    }
  }

  const loadWorkflowDetail = async (workflow: WorkflowItem) => {
    const res = await workflowApi.getWorkflow(workflow.workflow_id) as unknown as ApiResponse<WorkflowItem>
    if (res.code === 0 && res.data) {
      return res.data
    }
    throw new Error(res.message || t('automationWorkflows.loadDetailFailed'))
  }

  const editWorkflow = async (workflow: WorkflowItem) => {
    try {
      const draft = await loadWorkflowDetail(workflow)
      if (showCreateDialog.value) return
      selectedWorkflow.value = draft
      showCreateDialog.value = true
    } catch (error) {
      console.error('获取工作流详情失败:', error)
      showMessage(t('automationWorkflows.loadDetailFailed'), 'error')
    }
  }

  const deleteWorkflow = (workflow: WorkflowItem) => {
    workflowToDelete.value = workflow
    showDeleteConfirm.value = true
  }

  const confirmDeleteWorkflow = async () => {
    if (!workflowToDelete.value) return

    try {
      deleting.value = true
      const response = await workflowApi.deleteWorkflow(workflowToDelete.value.workflow_id) as unknown as ApiResponse
      if (response.code === 0) {
        workflows.value = workflows.value.filter((workflow) => workflow.id !== workflowToDelete.value?.id)
        showMessage(t('automationWorkflows.deleteSuccess'), 'success')
      }
    } catch (error) {
      console.error('删除工作流失败:', error)
    } finally {
      deleting.value = false
      showDeleteConfirm.value = false
      workflowToDelete.value = null
    }
  }

  const cancelDelete = () => {
    showDeleteConfirm.value = false
    workflowToDelete.value = null
  }

  const handleWorkflowCreated = (_workflow: WorkflowItem) => {
    fetchWorkflows()
  }

  const handleCreateDialogClose = () => {
    showCreateDialog.value = false
    initialPreset.value = undefined
    selectedWorkflow.value = null
    void fetchWorkflows()
  }

  const handleWorkflowUpdated = (updatedWorkflow: WorkflowItem) => {
    const index = workflows.value.findIndex((workflow) => workflow.id === updatedWorkflow.id)
    if (index !== -1) {
      workflows.value[index] = updatedWorkflow
    }
    showDetailDialog.value = false
    fetchWorkflows()
  }

  const handleManageInventory = (workflow: WorkflowItem) => {
    selectedInventoryWorkflow.value = workflow
    showInventoryModal.value = true
  }

  const handleInventoryUpdated = () => {
    fetchWorkflows()
  }

  const openImportDialog = () => {
    if (importing.value) return
    importInputRef.value?.click()
  }

  const handleImportFile = async (event: Event) => {
    const input = event.target as HTMLInputElement
    if (importing.value) {
      input.value = ''
      return
    }

    const file = input.files?.[0]
    input.value = ''

    if (!file) return

    importing.value = true
    try {
      const text = await file.text()
      const content = JSON.parse(text)
      const requestId = globalThis.crypto?.randomUUID?.()
        || `${Date.now()}-${Math.random().toString(16).slice(2)}`
      const response = await workflowApi.importWorkflow(content, requestId) as unknown as ApiResponse

      if (response.code !== 0) {
        return
      }

      await fetchWorkflows()
      showMessage(t('automationWorkflows.imported'), 'success')
    } catch (error) {
      console.error('导入工作流失败:', error)
      if (error instanceof SyntaxError) showMessage(t('workflowEditor.invalidJson'), 'error')
    } finally {
      importing.value = false
    }
  }

  onMounted(() => {
    window.addEventListener('assistant-workflow-saved', fetchWorkflows)
    fetchWorkflows()
    if (route.query.template) {
      const preset = route.query.template
      if (preset === 'links' || preset === 'auxiliary') {
        initialPreset.value = preset
        showCreateDialog.value = true
      }
      const query = { ...route.query }
      delete query.template
      void router.replace({ query })
    }
  })
  onBeforeUnmount(() => window.removeEventListener('assistant-workflow-saved', fetchWorkflows))

  return {
    initialPreset,
    cancelDelete,
    confirmDeleteWorkflow,
    deleteWorkflow,
    deleting,
    editWorkflow,
    fetchWorkflows,
    filteredWorkflows,
    handleCreateDialogClose,
    handleImportFile,
    handleInventoryUpdated,
    handleManageInventory,
    handleWorkflowCreated,
    handleWorkflowUpdated,
    importing,
    importInputRef,
    isWorkspaceView,
    loading,
    openImportDialog,
    searchQuery,
    selectedInventoryWorkflow,
    selectedWorkflow,
    showCreateDialog,
    showDeleteConfirm,
    showDetailDialog,
    showHistoryDialog,
    showInventoryModal,
    statusFilter,
    statusOptions,
    workflowToDelete,
    workflows
  }
}
