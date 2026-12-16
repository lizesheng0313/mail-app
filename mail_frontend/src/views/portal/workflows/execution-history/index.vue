<template>
  <div :class="isWorkspaceView ? 'h-full min-h-0' : 'min-h-screen bg-[#f6f8fb]'">
    <!-- 顶部导航 -->
    <PageHeader v-if="!isWorkspaceView" />
    
    <div
      :class="isWorkspaceView
        ? 'flex h-full min-h-0 flex-col gap-3'
        : 'mx-auto max-w-[1440px] space-y-6 px-4 pb-8 pt-6 sm:px-6'"
    >
        <!-- 页面头部 -->
        <div
          v-if="!isWorkspaceView"
          class="rounded-[24px] border border-slate-200 bg-white px-6 py-6 shadow-[0_12px_30px_rgba(15,23,42,0.05)]"
        >
          <h1 class="text-2xl font-semibold text-slate-900">
            {{ t('executionHistory.title') }}
          </h1>
          <p class="mt-2 text-sm leading-6 text-slate-600" v-if="currentWorkflowName">
            {{ t('executionHistory.workflowLabel', { name: currentWorkflowName }) }}
          </p>
          <p class="mt-2 text-sm leading-6 text-slate-600" v-else>
            {{ t('executionHistory.subtitle') }}
          </p>
        </div>

        <div
          v-else-if="currentWorkflowName"
          class="rounded-[20px] border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600 shadow-[0_12px_30px_rgba(15,23,42,0.05)]"
        >
          当前任务：<span class="font-medium text-slate-900">{{ currentWorkflowName }}</span>
        </div>

        <!-- 筛选和搜索 -->
        <div class="rounded-[24px] border border-slate-200 bg-white px-5 py-5 shadow-[0_12px_30px_rgba(15,23,42,0.05)]">
          <div class="flex flex-wrap items-end gap-4">
            <!-- 搜索框 -->
            <div class="w-full sm:w-72">
              <div class="mb-2 text-xs font-medium uppercase tracking-[0.16em] text-slate-400">
                搜索
              </div>
              <BaseInput
                size="sm"
                v-model="searchQuery"
                :placeholder="t('executionHistory.searchPlaceholder')"
                show-clear
              >
                <template #left-icon>
                  <svg class="h-4 w-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                </template>
              </BaseInput>
            </div>
            <!-- 执行状态 -->
            <div class="w-full sm:w-40">
              <div class="mb-2 text-xs font-medium uppercase tracking-[0.16em] text-slate-400">
                状态
              </div>
              <CustomSelect
                size="sm"
                v-model="selectedStatus"
                :options="statusOptions"
                @change="fetchExecutions"
              />
            </div>
            <!-- 时间范围 -->
            <div class="w-full sm:w-40">
              <div class="mb-2 text-xs font-medium uppercase tracking-[0.16em] text-slate-400">
                时间
              </div>
              <CustomSelect
                size="sm"
                v-model="timeRange"
                :options="timeRangeOptions"
                @change="fetchExecutions"
              />
            </div>
            <!-- 查询按钮 -->
            <div class="flex items-center">
              <button
                @click="fetchExecutions"
                :disabled="loading"
                class="inline-flex h-10 items-center rounded-xl bg-primary-600 px-5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {{ t('executionHistory.search') }}
              </button>
            </div>
          </div>
        </div>

        <!-- 执行记录列表 -->
        <div v-if="!currentWorkflowId" class="flex min-h-0 flex-1 flex-col items-center justify-center rounded-[24px] border border-slate-200 bg-white p-10 text-center text-black shadow-[0_12px_30px_rgba(15,23,42,0.05)]">
            <svg class="mx-auto h-12 w-12 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
            <h3 class="mt-2 text-sm font-medium text-black">{{ t('executionHistory.noWorkflow') }}</h3>
            <p class="mt-1 text-sm text-black">{{ t('executionHistory.noWorkflowDesc') }}</p>
        </div>

        <AdminDataTable
          v-else
          class="min-h-0 flex-1"
          :loading="loading"
          :fill-empty-height="!paginatedExecutions.length"
          :pagination="{
            page: currentPage,
            pages: totalPages,
            total: executions.length,
            limit: pageSize
          }"
          :show-page-size-selector="true"
          :column-count="7"
          @page-change="handlePageChange"
          @page-size-change="handlePageSizeChange"
        >
          <template #header>
            <h2 class="text-xl font-semibold text-slate-900">执行记录</h2>
          </template>
          <template #thead>
                <tr>
                  <th class="px-6 py-3 text-left text-xs font-medium text-black uppercase tracking-wider">{{ t('executionHistory.orderNo') }}</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-black uppercase tracking-wider">{{ t('executionHistory.executor') }}</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-black uppercase tracking-wider">{{ t('executionHistory.triggerEmail') }}</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-black uppercase tracking-wider">{{ t('executionHistory.status') }}</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-black uppercase tracking-wider">{{ t('executionHistory.duration') }}</th>
                  <th class="px-6 py-3 text-left text-xs font-medium text-black uppercase tracking-wider">{{ t('executionHistory.startTime') }}</th>
                  <th class="px-6 py-3 text-right text-xs font-medium text-black uppercase tracking-wider">{{ t('executionHistory.actions') }}</th>
                </tr>
          </template>

          <template #tbody>
                <tr v-for="execution in paginatedExecutions" :key="execution.history_key || execution.execution_id" class="hover:bg-slate-50/80 transition-colors">
                  <td class="px-6 py-4">
                    <div class="text-sm font-medium text-slate-900">{{ execution.order_no || '-' }}</div>
                  </td>
                  <td class="px-6 py-4">
                    <div class="space-y-1">
                      <div class="text-sm font-medium text-slate-900">{{ execution.executor_name || '-' }}</div>
                    </div>
                  </td>
                  <td class="px-6 py-4">
                    <template v-if="execution.email_id">
                      <div class="max-w-[260px] truncate text-sm font-medium text-slate-900" :title="execution.email_subject">
                        {{ execution.email_subject || t('executionHistory.untitled') }}
                      </div>
                      <div class="mt-1 text-xs text-slate-400">
                        {{ formatTime(execution.email_received_at) }}
                      </div>
                    </template>
                    <span v-else class="text-sm text-gray-300">-</span>
                  </td>
                  <td class="px-6 py-4 whitespace-nowrap">
                    <div class="inline-flex items-center gap-1.5">
                      <span
                        :class="getDisplayStatusColor(execution)"
                        class="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold"
                      >
                        {{ getDisplayStatusText(execution) }}
                      </span>

                    </div>
                  </td>
                  <td class="px-6 py-4 whitespace-nowrap text-sm font-medium text-slate-900">
                    {{ formatDuration(execution.duration) }}
                  </td>
                  <td class="px-6 py-4 whitespace-nowrap text-sm text-slate-700">
                    {{ formatTime(execution.start_time) }}
                  </td>
                  <td class="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <div class="flex items-center justify-end gap-2">
                      <!-- 执行结束后可以使用原触发数据重新执行 -->
                      <ActionButton
                        v-if="canRerunExecution(execution)"
                        icon="refresh"
                        :tooltip="t('executionHistory.retryTooltip')"
                        variant="warning"
                        @click="retryExecution(execution)"
                      />
                      <!-- 详情按钮 -->
                      <ActionButton
                        icon="view"
                        :tooltip="t('executionHistory.detailTooltip')"
                        variant="primary"
                        @click="viewExecutionDetail(execution)"
                      />

                    </div>
                  </td>
                </tr>

                <tr v-if="!paginatedExecutions.length">
                  <td :colspan="7" class="px-6 py-12 text-center text-black">
                    {{ t('executionHistory.emptyDesc') }}
                  </td>
                </tr>
          </template>
        </AdminDataTable>



        <!-- 重新执行确认对话框 -->
        <ConfirmDialog
          :visible="showRetryConfirm"
          :title="t('executionHistory.retryDialogTitle')"
          :message="retryConfirmMessage"
          type="warning"
          :confirm-text="t('executionHistory.retryDialogConfirm')"
          :loading="retrying"
          @confirm="confirmRetry"
          @cancel="showRetryConfirm = false"
        />

        <!-- 执行结果弹窗 -->
        <ExecutionResultModal
          :visible="showExecutionResult"
          :execution-data="executionResultData"
          @close="showExecutionResult = false"
        />

        <WorkflowExecutionViewer v-if="showLogsModal && selectedExecution" :execution="selectedExecution"
          :name="currentWorkflowName" @close="showLogsModal = false" />

    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, defineAsyncComponent, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { workflowApi } from '@/api/workflow'
import PageHeader from '@/components/PageHeader/index.vue'
import BaseInput from '@/components/BaseInput/index.vue'
import CustomSelect from '@/components/CustomSelect/index.vue'
import ActionButton from '@/components/ActionButton/index.vue'
import AdminDataTable from '@/components/AdminDataTable/index.vue'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import ExecutionResultModal from '@/views/portal/workflows/components/ExecutionResultModal/index.vue'
import { showMessage } from '@/utils/message'
import { formatTimestamp } from '@/utils/timeUtils'
const WorkflowExecutionViewer = defineAsyncComponent(() => import('@/ai/workflow/WorkflowExecutionViewer.vue'))

const { t } = useI18n()

// 获取路由信息
const route = useRoute()
const isWorkspaceView = computed(() => route.path.startsWith('/user/'))

// 响应式数据
const loading = ref(false)
const showLogsModal = ref(false)
const executions = ref([])
const workflows = ref([])
const selectedExecution = ref<any>(null)
const showRetryConfirm = ref(false)
const retrying = ref(false)
const retryingExecution = ref(null)
const showExecutionResult = ref(false)
const executionResultData = ref({
  result: null
})

// 当前工作流信息
const currentWorkflowId = ref(route.query.workflow_id?.toString() || '')
const currentWorkflowDbId = ref<number | null>(null)
const currentWorkflowName = ref('')
const currentWorkflowIsOwner = ref(false)

// 筛选条件 - 固定当前工作流
const searchQuery = ref('')
const selectedStatus = ref('')
const timeRange = ref('')
const currentPage = ref(1)
const pageSize = ref(20)

// 下拉选项
const statusOptions = computed(() => {
  const options = [
    { label: t('executionHistory.allStatuses'), value: '' },
    { label: t('executionHistory.statusRunning'), value: 'running' },
    { label: t('executionHistory.statusSuccess'), value: 'success' },
    { label: t('executionHistory.statusFailed'), value: 'failed' },
    { label: t('executionHistory.statusCancelled'), value: 'cancelled' }
  ]

  return options
})

const timeRangeOptions = computed(() => [
  { label: t('executionHistory.allTime'), value: '' },
  { label: t('executionHistory.last1Hour'), value: '1h' },
  { label: t('executionHistory.last24Hours'), value: '24h' },
  { label: t('executionHistory.last7Days'), value: '7d' },
  { label: t('executionHistory.last30Days'), value: '30d' }
])

const totalPages = computed(() => {
  const total = executions.value.length
  return Math.max(1, Math.ceil(total / pageSize.value))
})

const paginatedExecutions = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return executions.value.slice(start, start + pageSize.value)
})

// 计算属性
const retryConfirmMessage = computed(() => {
  if (!retryingExecution.value) return t('executionHistory.retryConfirmDefault')
  
  const workflow = workflows.value.find(w => w.workflow_id === retryingExecution.value.workflow_id)
  if (!workflow) return t('executionHistory.retryConfirmDefault')
  
  const hasInventory = workflow.inventory_enabled && workflow.inventory_count > 0
  
  let message = t('executionHistory.retryConfirmName', { name: workflow.name })
  
  // 有库存账号提示
  if (hasInventory) {
    message += `\n\n${t('executionHistory.inventoryAvailable', { count: workflow.inventory_count })}`
  }
  
  return message
})

// 生命周期
onMounted(async () => {
  await fetchWorkflows()
  await fetchExecutions()
})

const handlePageChange = (page) => {
  currentPage.value = page
}

const handlePageSizeChange = (size) => {
  pageSize.value = Number(size || 20)
  currentPage.value = 1
}

// 方法
const fetchWorkflows = async () => {
  try {
    const response = await workflowApi.getWorkflows()
    if (response.code === 0 && response.data) {
      workflows.value = Array.isArray(response.data.workflows) ? response.data.workflows : []
      
      // 设置当前工作流名称
      if (currentWorkflowId.value) {
        const currentWorkflow = workflows.value.find(w => w.workflow_id === currentWorkflowId.value)
        if (currentWorkflow) {
          currentWorkflowDbId.value = Number(currentWorkflow.id)
          currentWorkflowName.value = currentWorkflow.name
          currentWorkflowIsOwner.value = Boolean(currentWorkflow.is_owner)
        }
      }
    }
  } catch (error) {
    console.error('加载工作流列表失败:', error)
  }
}

const fetchExecutions = async () => {
  loading.value = true
  try {
    let response
    let allExecutions = []
    
    // 根据是否指定workflow_id选择不同的API
    if (currentWorkflowId.value) {
      // 获取指定工作流的执行历史
      response = await workflowApi.getExecutionHistory(currentWorkflowId.value, 500)
    } else {
      // 获取所有工作流的执行历史
      response = await workflowApi.getAllExecutions(500, selectedStatus.value || null)
    }
    
    if (response.code === 0 && response.data && response.data.executions) {
      allExecutions = response.data.executions
    }

    // 应用状态筛选
    if (selectedStatus.value) {
      allExecutions = allExecutions.filter(exec => {
        return exec.status === selectedStatus.value
      })
    }
    
    // 应用时间筛选
    if (timeRange.value) {
      const now = new Date()
      let cutoffTime = new Date()
      
      switch (timeRange.value) {
        case '1h':
          cutoffTime.setHours(now.getHours() - 1)
          break
        case '24h':
          cutoffTime.setDate(now.getDate() - 1)
          break
        case '7d':
          cutoffTime.setDate(now.getDate() - 7)
          break
        case '30d':
          cutoffTime.setDate(now.getDate() - 30)
          break
      }
      
      allExecutions = allExecutions.filter(exec => new Date(exec.start_time) >= cutoffTime)
    }
    
    // 应用搜索筛选
    if (searchQuery.value) {
      const query = searchQuery.value.toLowerCase()
      allExecutions = allExecutions.filter(exec => 
        (exec.execution_id && exec.execution_id.toLowerCase().includes(query)) ||
        (currentWorkflowName.value && currentWorkflowName.value.toLowerCase().includes(query)) ||
        (exec.executor_name && exec.executor_name.toLowerCase().includes(query)) ||
        (exec.email_subject && exec.email_subject.toLowerCase().includes(query))
      )
    }
    
    executions.value = allExecutions
    
  } catch (error) {
    console.error('加载执行历史失败:', error)
    showMessage(t('executionHistory.loadHistoryFailed'), 'error')
    executions.value = []
  } finally {
    loading.value = false
  }
}

// 查看执行详情 - 有账号显示账号弹窗，没账号显示日志
const viewExecutionDetail = (execution) => {
  if (execution.inventory_account) {
    // 有账号，显示账号弹窗
    executionResultData.value = {
      inventory_account: execution.inventory_account,
      result: execution.result
    }
    showExecutionResult.value = true
  } else {
    // 没账号，显示日志弹窗
    viewExecutionLogs(execution)
  }
}

const viewExecutionLogs = (execution) => {
  selectedExecution.value = execution
  showLogsModal.value = true
}

const getWorkflowName = (workflowId) => {
  return currentWorkflowName.value || workflowId
}

const getStatusText = (status) => {
  const statusMap = {
    'created': t('executionHistory.statusCreated'),
    'running': t('executionHistory.statusRunning'),
    'success': t('executionHistory.statusSuccess'),
    'failed': t('executionHistory.statusFailed'),
    'cancelled': t('executionHistory.statusCancelled'),
  }
  return statusMap[status] || status
}

const getStatusColor = (status) => {
  const colorMap = {
    'created': 'bg-amber-100 text-amber-700',
    'running': 'bg-sky-100 text-sky-700',
    'success': 'bg-emerald-100 text-emerald-700',
    'failed': 'bg-red-100 text-red-700',
    'cancelled': 'bg-slate-200 text-slate-700',
  }
  return colorMap[status] || 'bg-gray-100 text-black'
}

const getDisplayStatusText = (execution) => {
  if (currentWorkflowIsOwner.value) return getStatusText(execution?.status)
  return getStatusText(execution?.status)
}

const getDisplayStatusColor = (execution) => {
  if (currentWorkflowIsOwner.value) return getStatusColor(execution?.status)
  return getStatusColor(execution?.status)
}

const formatDuration = (duration) => {
  if (!duration) return '0ms'
  if (duration < 1000) return `${duration}ms`
  if (duration < 60000) return `${(duration / 1000).toFixed(1)}s`
  return `${(duration / 60000).toFixed(1)}min`
}

const formatTime = (timestamp) => {
  if (!timestamp) return ''
  return formatTimestamp(timestamp, 'datetime')
}

const retryExecution = (execution) => {
  retryingExecution.value = execution
  showRetryConfirm.value = true
}

const canRerunExecution = (execution) => {
  return ['completed', 'success', 'failed', 'cancelled'].includes(
    String(execution?.status || '').toLowerCase()
  )
}

const confirmRetry = async () => {
  if (!retryingExecution.value) return
  
  showRetryConfirm.value = false
  retrying.value = true
  
  try {
    const response = await workflowApi.retryExecution(retryingExecution.value.execution_id)
    if (response.code === 0) {
      const data = response.data
      
      // 检查是否有库存账号
      const hasInventoryAccount = data?.result?.data?.variables?.inventory_account
      
      if (hasInventoryAccount) {
        // 有账号，弹窗显示
        executionResultData.value = {
          result: data.result
        }
        showExecutionResult.value = true
      } else {
        // 没有账号，只显示提示
        showMessage(response.message || t('executionHistory.executionSuccess'), 'success')
      }
      
      // 刷新执行列表
      await fetchExecutions()
    } else {
      showMessage(response.message || t('executionHistory.retryFailed'), 'error')
    }
  } catch (error) {
    console.error('重试工作流失败:', error)
    showMessage(t('executionHistory.retryFailed'), 'error')
  } finally {
    retrying.value = false
    retryingExecution.value = null
  }
}

</script>
