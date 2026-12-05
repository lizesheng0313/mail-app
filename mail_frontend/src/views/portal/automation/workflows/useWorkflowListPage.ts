import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { workflowApi } from '@/api/workflow'
import { showMessage } from '@/utils/message'

type WorkflowItem = Record<string, any>

export function useWorkflowListPage() {
  const route = useRoute()
  const router = useRouter()
  const { t } = useI18n()

  const isWorkspaceView = computed(() => route.path.startsWith('/user/'))

  const loading = ref(false)
  const showCreateDialog = ref(false)
  const showDetailDialog = ref(false)
  const showHistoryDialog = ref(false)
  const showDeleteConfirm = ref(false)
  const showInventoryModal = ref(false)
  const showExecuteConfirm = ref(false)
  const showExecutionResult = ref(false)
  const executing = ref(false)
  const importing = ref(false)
  const deleting = ref(false)
  const executingWorkflow = ref<WorkflowItem | null>(null)
  const selectedWorkflow = ref<WorkflowItem | null>(null)
  const selectedInventoryWorkflow = ref<WorkflowItem | null>(null)
  const workflowToDelete = ref<WorkflowItem | null>(null)

  const importInputRef = ref<HTMLInputElement | null>(null)
  const executionResultData = ref<Record<string, any>>({
    execution_id: '',
    status: '',
    result: null
  })

  const searchQuery = ref('')
  const statusFilter = ref('')
  const workflows = ref<WorkflowItem[]>([])

  const statusOptions = computed(() => [
    { label: t('workflowFilters.allStatuses'), value: '' },
    { label: t('workflowList.statusActive'), value: 'active' },
    { label: t('workflowList.statusInactive'), value: 'inactive' },
    { label: t('workflowList.statusDraft'), value: 'draft' }
  ])

  const executeConfirmMessage = computed(() => {
    if (!executingWorkflow.value) return t('automationWorkflows.executeConfirmDefault')

    return t('automationWorkflows.executeConfirmFree', { name: executingWorkflow.value.name })
  })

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

  const isWorkflowExecutionBlocked = (workflow: WorkflowItem | null) => {
    if (!workflow) return false
    return workflow.status === 'inactive'
  }

  const fetchWorkflows = async () => {
    loading.value = true
    try {
      const res = await workflowApi.getWorkflows()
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

  const handleTemplateCreation = (_templateId: string | string[] | undefined) => {
    showCreateDialog.value = true
  }

  const loadWorkflowDetail = async (workflow: WorkflowItem) => {
    const res = await workflowApi.getWorkflow(workflow.workflow_id)
    if (res.code === 0 && res.data) {
      return res.data
    }
    throw new Error(res.message || t('automationWorkflows.loadDetailFailed'))
  }

  const editWorkflow = async (workflow: WorkflowItem) => {
    try {
      selectedWorkflow.value = await loadWorkflowDetail(workflow)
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
      const response = await workflowApi.deleteWorkflow(workflowToDelete.value.workflow_id)
      if (response.code === 0) {
        workflows.value = workflows.value.filter((workflow) => workflow.id !== workflowToDelete.value?.id)
        showMessage(response.message || t('automationWorkflows.deleteSuccess'), 'success')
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
    showCreateDialog.value = false
    selectedWorkflow.value = null
    fetchWorkflows()
  }

  const handleCreateDialogClose = () => {
    showCreateDialog.value = false
    selectedWorkflow.value = null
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

  const handleExportWorkflow = async (workflow: WorkflowItem) => {
    try {
      const response = await workflowApi.exportWorkflow(workflow.workflow_id)
      if (response.code !== 0) {
        return
      }

      const content = response.data?.content || {}
      const filename = response.data?.filename || `${workflow.name || 'workflow'}.workflow.json`
      const blob = new Blob([JSON.stringify(content, null, 2)], {
        type: 'application/json;charset=utf-8'
      })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)

      showMessage(response.message || '工作流已导出', 'success')
    } catch (error) {
      console.error('导出工作流失败:', error)
    }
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
      const response = await workflowApi.importWorkflow(content, requestId)

      if (response.code !== 0) {
        return
      }

      await fetchWorkflows()
      showMessage(response.message || '工作流已导入', 'success')
    } catch (error) {
      console.error('导入工作流失败:', error)
      if (error instanceof SyntaxError) {
        showMessage('导入文件不是有效的 JSON', 'error')
      }
    } finally {
      importing.value = false
    }
  }

  const handleExecuteWorkflow = (workflow: WorkflowItem) => {
    if (isWorkflowExecutionBlocked(workflow)) {
      showMessage(t('workflowList.statusInactive'), 'warning')
      return
    }
    executingWorkflow.value = workflow
    showExecuteConfirm.value = true
  }

  const confirmExecuteWorkflow = async () => {
    if (!executingWorkflow.value) return
    if (isWorkflowExecutionBlocked(executingWorkflow.value)) {
      showMessage(t('workflowList.statusInactive'), 'warning')
      return
    }

    showExecuteConfirm.value = false
    executing.value = true

    try {
      const response = await workflowApi.executeWorkflow(executingWorkflow.value.workflow_id, {})
      if (response.code === 0) {
        const status = response.data.status
        if (status === 'completed') {
          executionResultData.value = response.data
          showExecutionResult.value = true
          showMessage(response.message || t('automationWorkflows.executionSuccess'), 'success')
        } else if (status === 'failed') {
          showMessage(response.message || t('automationWorkflows.executionFailed'), 'error')
        } else {
          showMessage(response.message || t('automationWorkflows.executionSubmitted'), 'info')
        }
      }
    } catch (error) {
      console.error('执行失败:', error)
    } finally {
      executing.value = false
    }
  }

  onMounted(() => {
    fetchWorkflows()
    if (route.query.template) {
      handleTemplateCreation(route.query.template)
    }
  })

  return {
    cancelDelete,
    confirmDeleteWorkflow,
    confirmExecuteWorkflow,
    deleteWorkflow,
    deleting,
    editWorkflow,
    executeConfirmMessage,
    executing,
    executionResultData,
    fetchWorkflows,
    filteredWorkflows,
    handleCreateDialogClose,
    handleExecuteWorkflow,
    handleExportWorkflow,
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
    showExecuteConfirm,
    showExecutionResult,
    showHistoryDialog,
    showInventoryModal,
    statusFilter,
    statusOptions,
    workflowToDelete,
    workflows
  }
}
