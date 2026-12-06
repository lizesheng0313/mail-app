<template>
  <div class="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
    <div class="relative top-10 mx-auto p-0 border max-w-4xl shadow-lg rounded-lg bg-white">
      <!-- 头部 -->
      <div class="flex items-center justify-between p-6 border-b">
        <h3 class="text-xl font-semibold text-black">
          {{ isEditMode ? t('workflowEditor.titleEdit') : t('workflowEditor.titleCreate') }}
        </h3>
        <button
          @click="$emit('close')"
          class="text-gray-400 hover:text-black"
        >
          <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <!-- 内容 -->
      <div class="p-6">
        <form @submit.prevent="handleSubmit">
          <!-- 基本信息 -->
          <div class="mb-6">
            <h4 class="text-lg font-medium text-black mb-4">{{ t('workflowEditor.basicInfo') }}</h4>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label for="name" class="block text-sm font-medium text-black mb-2">
                  {{ t('workflowEditor.name') }} *
                </label>
                <BaseInput
                  id="name"
                  v-model="form.name"
                  type="text"
                  required
                  :placeholder="t('workflowEditor.namePlaceholder')"
                  :error="errors.name"
                />
              </div>
              <div>
                <label for="description" class="block text-sm font-medium text-black mb-2">
                  {{ t('workflowEditor.description') }}
                </label>
                <BaseInput
                  id="description"
                  v-model="form.description"
                  type="text"
                  :placeholder="t('workflowEditor.descriptionPlaceholder')"
                />
              </div>
            </div>
          </div>

          <!-- 工作流插件 -->
          <div class="mb-6">
            <div class="flex items-center justify-between mb-4">
              <h4 class="text-lg font-medium text-black">{{ t('workflowEditor.plugins') }}</h4>
              <button
                type="button"
                @click="addPluginGroup"
                class="inline-flex items-center px-3 py-2 border border-transparent text-sm leading-4 font-medium rounded-md text-primary-700 bg-primary-100 hover:bg-primary-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500"
              >
                <svg class="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
                </svg>
                {{ t('workflowEditor.addPlugin') }}
              </button>
            </div>

            <!-- 插件列表 -->
            <div v-if="form.plugin_groups.length === 0" class="text-center py-8 text-black">
              <svg class="mx-auto h-12 w-12 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
              </svg>
              <p class="mt-2">{{ t('workflowEditor.emptyPlugins') }}</p>
            </div>

            <div v-else class="space-y-6">
              <div
                v-for="(group, groupIndex) in form.plugin_groups"
                :key="group.group_id"
                draggable="true"
                @dragstart="handleDragStart(groupIndex, $event)"
                @dragover.prevent="handleDragOver(groupIndex, $event)"
                @dragenter.prevent="handleDragOver(groupIndex, $event)"
                @drop="handleDrop(groupIndex, $event)"
                @dragend="handleDragEnd"
                :class="[
                  'transition-all duration-200',
                  draggedIndex === groupIndex ? 'opacity-50 scale-95' : '',
                  dragOverIndex === groupIndex && draggedIndex !== groupIndex ? 'ring-2 ring-green-400' : ''
                ]"
              >
                <PluginConfigCard
                  :group="group"
                  :index="groupIndex"
                  :plugin-options="getPluginOptionsForGroup(group)"
                  :get-plugin-action-options="getPluginActionOptions"
                  :get-selected-action-schema="getSelectedActionSchema"
                  @add-step="addStepToGroup(groupIndex)"
                  @remove="removePluginGroup(groupIndex)"
                  @plugin-change="onGroupPluginChange(groupIndex)"
                  @remove-step="(stepIndex) => removeStepFromGroup(groupIndex, stepIndex)"
                  @step-action-change="(stepIndex) => onStepActionChange(groupIndex, stepIndex)"
                  @move-step-up="(stepIndex) => moveStepUp(groupIndex, stepIndex)"
                  @move-step-down="(stepIndex) => moveStepDown(groupIndex, stepIndex)"
                  @insert-step-before="(stepIndex) => insertStepBefore(groupIndex, stepIndex)"
                />
              </div>
            </div>
          </div>

          <!-- 操作按钮 -->
          <div class="flex justify-end space-x-3 pt-4 border-t">
            <button
              type="button"
              @click="$emit('close')"
              class="px-4 py-2 border border-gray-300 rounded-md text-sm font-medium text-black hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500"
            >
              {{ t('workflowEditor.cancel') }}
            </button>
            <button
              type="submit"
              :disabled="loading"
              class="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-primary-600 hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {{ loading ? (isEditMode ? t('workflowEditor.saving') : t('workflowEditor.creating')) : (isEditMode ? t('workflowEditor.save') : t('workflowEditor.create')) }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseInput from '@/components/BaseInput/index.vue'
import PluginConfigCard from '../PluginConfigCard/index.vue'
import { workflowApi } from '@/api/workflow'
import { showMessage } from '@/utils/message'

const props = defineProps({
  workflow: {
    type: Object,
    default: null
  }
})

const emit = defineEmits(['close', 'created'])
const { t } = useI18n()

// 响应式数据
const loading = ref(false)
const capabilities = ref([])
const builtinActions = ref([])
const errors = ref({}) // 表单错误状态
const form = ref({
  name: '',
  description: '',
  plugin_groups: [], // 插件组列表
  variables: {},
  settings: {}
})

// 拖拽相关状态
const draggedIndex = ref(null)
const dragOverIndex = ref(null)

// 计算属性
const pluginOptions = ref([])

// 判断是否为编辑模式
const isEditMode = computed(() => {
  return props.workflow && props.workflow.workflow_id
})

const fetchCapabilities = async () => {
  try {
    const response = await workflowApi.getBuiltinActions()
    if (response.code !== 0) {
      throw new Error(response.message)
    }
    capabilities.value = response.data.capabilities || []
    builtinActions.value = response.data.actions || []
    pluginOptions.value = capabilities.value.map(capability => ({
      label: capability.name,
      value: capability.plugin_id
    }))
    if (builtinActions.value.length > 0) {
      pluginOptions.value.unshift({ label: t('workflowEditor.builtinOption'), value: 'builtin' })
    }
  } catch (error) {
    showMessage(t('workflowEditor.fetchPluginsFailed'), 'error')
  }
}

const getCapability = (pluginId) => {
  const canonicalId = pluginId === 'web_crawler_plugin' ? 'web_crawler' : pluginId
  return capabilities.value.find(capability => capability.plugin_id === canonicalId)
}

// 获取选中动作的参数schema
const getSelectedActionSchema = (group, step) => {
  if (!group.plugin_id || !step.action_key) {
    return {}
  }

  if (group.plugin_id === 'builtin' || group.plugin_id.startsWith('builtin:')) {
    const builtinAction = builtinActions.value.find(a => a.id === step.action_key)
    if (builtinAction && builtinAction.params) {
      return Object.fromEntries(Object.entries(builtinAction.params).map(([key, config]) => [
        key,
        {
          ...config,
          type: config.type === 'select' ? 'string' : config.type,
          enum: config.options
        }
      ]))
    }
    return {}
  }

  const action = getCapability(group.plugin_id)?.actions.find(a => (a.key || a.id) === step.action_key)
  return action?.parameters_schema || {}
}

// 插件组管理方法
const addPluginGroup = () => {
  const groupId = `group_${Date.now()}`
  const newGroup = {
    group_id: groupId,
    name: '',
    plugin_id: '', // 插件ID
    plugin_config: '{}', // 插件配置JSON
    steps: []
  }
  
  form.value.plugin_groups.push(newGroup)
  
  // 自动添加一个默认步骤
  const stepId = `step_${Date.now()}`
  newGroup.steps.push({
    step_id: stepId,
    name: '',
    description: '',
    action_key: '', // 插件动作的key
    parameters: {} // 动作参数
  })
}

const removePluginGroup = (groupIndex) => {
  form.value.plugin_groups.splice(groupIndex, 1)
}

const addStepToGroup = (groupIndex) => {
  const stepId = `step_${Date.now()}`
  const group = form.value.plugin_groups[groupIndex]
  
  group.steps.push({
    step_id: stepId,
    name: '',
    description: '',
    action_key: '', // 插件动作或内置动作的key
    parameters: {} // 动作参数
  })
}

const removeStepFromGroup = (groupIndex, stepIndex) => {
  form.value.plugin_groups[groupIndex].steps.splice(stepIndex, 1)
}

// 上移步骤
const moveStepUp = (groupIndex, stepIndex) => {
  if (stepIndex === 0) return
  const steps = form.value.plugin_groups[groupIndex].steps
  const temp = steps[stepIndex]
  steps[stepIndex] = steps[stepIndex - 1]
  steps[stepIndex - 1] = temp
}

// 下移步骤
const moveStepDown = (groupIndex, stepIndex) => {
  const steps = form.value.plugin_groups[groupIndex].steps
  if (stepIndex === steps.length - 1) return
  const temp = steps[stepIndex]
  steps[stepIndex] = steps[stepIndex + 1]
  steps[stepIndex + 1] = temp
}

// 在指定位置之前插入新步骤
const insertStepBefore = (groupIndex, stepIndex) => {
  const newStep = {
    step_id: `step_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    name: '',
    description: '',
    note: '', // 步骤备注
    action_key: '', // 插件动作或内置动作的key
    parameters: {} // 动作参数
  }
  form.value.plugin_groups[groupIndex].steps.splice(stepIndex, 0, newStep)
}


// 根据组的状态返回不同的选项列表（插件选择）
const getPluginOptionsForGroup = (group) => {
  if (group.plugin_id === 'web_crawler_plugin' && getCapability(group.plugin_id)) {
    return [...pluginOptions.value, { label: getCapability(group.plugin_id).name, value: group.plugin_id }]
  }
  return pluginOptions.value
}

const onGroupPluginChange = async (groupIndex) => {
  const group = form.value.plugin_groups[groupIndex]

  if (group.plugin_id) {
    // 如果选择的是"内置操作"，不设置名称，等待选择具体的内置action
    if (group.plugin_id === 'builtin') {
      group.name = t('workflowEditor.builtinSelectSpecific')
      // 不清空步骤，让用户继续选择具体的内置action
      return
    }
    
    // 如果是具体的内置action
    if (group.plugin_id.startsWith('builtin:')) {
      const actionId = group.plugin_id.replace('builtin:', '')
      const builtinAction = builtinActions.value.find(a => a.id === actionId)
      if (builtinAction) {
        group.name = builtinAction.name  // 去掉图标
      }
    } else {
      // 普通插件
      const plugin = getCapability(group.plugin_id)
      if (plugin) {
        group.name = plugin.name
      }
    }
  }

  // 清空该组所有步骤的动作选择
  group.steps.forEach(step => {
    step.action_key = ''
    step.parameters = {}
  })
}

const onStepActionChange = (groupIndex, stepIndex) => {
  // 不清空参数，保留用户已输入的数据
  // const step = form.value.plugin_groups[groupIndex].steps[stepIndex]
  // step.parameters = {} // 注释掉清空逻辑
}

// 原生拖拽实现
const handleDragStart = (index, event) => {
  draggedIndex.value = index
  dragOverIndex.value = index
  event.target.style.opacity = '0.5'
  
  // 创建自定义拖拽预览（显示插件名称）
  const dragImage = document.createElement('div')
  dragImage.style.cssText = `
    position: absolute;
    top: -9999px;
    padding: 12px 16px;
    background: white;
    border: 2px solid #10b981;
    border-radius: 8px;
    box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
    font-size: 14px;
    font-weight: 500;
    color: #374151;
    max-width: 300px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  `
  const group = form.value.plugin_groups[index]
  const pluginName = getPluginOptionsForGroup(group).find(p => p.value === group.plugin_id)?.label || t('workflowEditor.pluginGroup', { index: index + 1 })
  dragImage.textContent = pluginName
  document.body.appendChild(dragImage)
  event.dataTransfer.setDragImage(dragImage, 0, 0)
  
  // 清理拖拽预览元素
  setTimeout(() => {
    document.body.removeChild(dragImage)
  }, 0)
}

const handleDragOver = (index, event) => {
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  
  if (draggedIndex.value === null) return
  
  // 只在目标索引真正变化时才更新
  if (dragOverIndex.value !== index) {
    dragOverIndex.value = index
  }
}

const handleDrop = (index, event) => {
  event.preventDefault()
  event.stopPropagation()
  
  if (draggedIndex.value === null || draggedIndex.value === index) return
  
  // 在 drop 时执行实际的位置交换
  const groups = [...form.value.plugin_groups]
  const draggedItem = groups[draggedIndex.value]
  groups.splice(draggedIndex.value, 1)
  groups.splice(index, 0, draggedItem)
  form.value.plugin_groups = groups
}

const handleDragEnd = (event) => {
  event.target.style.opacity = '1'
  draggedIndex.value = null
  dragOverIndex.value = null
}

// 获取插件动作选项（方法选择）
const getPluginActionOptions = (pluginId) => {
  // 如果是"内置操作"，返回所有内置 actions
  if (pluginId === 'builtin') {
    return builtinActions.value.map(action => ({
      value: action.id,
      label: action.name
    }))
  }
  
  // 如果是具体的内置action（builtin:xxx格式），也返回所有内置 actions
  if (pluginId && pluginId.startsWith('builtin:')) {
    return builtinActions.value.map(action => ({
      value: action.id,
      label: action.name
    }))
  }

  // 普通插件
  const plugin = getCapability(pluginId)
  if (plugin && plugin.actions) {
    return plugin.actions.map(action => ({
      value: action.key || action.id,
      label: action.name
    }))
  }
  return []
}


const handleSubmit = async () => {
  try {
    loading.value = true
    errors.value = {} // 清空之前的错误

    // 验证表单
    if (!form.value.name.trim()) {
      errors.value.name = t('workflowEditor.namePlaceholder')
      return
    }

    // 验证每个插件组
    let hasError = false
    form.value.plugin_groups.forEach((group, groupIndex) => {
      if (!group.plugin_id) {
        errors.value[`plugin_${groupIndex}`] = t('workflowEditor.selectPluginRequired')
        hasError = true
      }
      
      if (group.steps.length === 0) {
        errors.value[`steps_${groupIndex}`] = t('workflowEditor.atLeastOneStep')
        hasError = true
      }
      
      group.steps.forEach((step, stepIndex) => {
        if (!step.action_key) {
          errors.value[`action_${groupIndex}_${stepIndex}`] = t('workflowEditor.selectActionRequired')
          hasError = true
        }
      })
    })
    
    if (hasError) {
      showMessage(t('workflowEditor.completeForm'), 'error')
      return
    }

    // 将插件组转换为steps格式
    const steps = []
    let stepOrder = 1

    form.value.plugin_groups.forEach((group, groupIndex) => {
      if (group.steps.length === 0) {
        showMessage(t('workflowEditor.pluginGroupMustHaveStep', { index: groupIndex + 1 }), 'error')
        throw new Error(t('workflowEditor.pluginGroupStepsEmpty'))
      }

      group.steps.forEach((step, stepIndex) => {
        // 保留数值零和布尔值，清除未填写的参数。
        const cleanedParams = {}
        Object.entries(step.parameters || {}).forEach(([key, value]) => {
          if (value !== '' && value !== null && value !== undefined) {
            cleanedParams[key] = value
          }
        })
        
        // 处理内置操作：组合成 builtin:action_id 格式
        let finalPluginId = group.plugin_id
        if (group.plugin_id === 'builtin' && step.action_key) {
          finalPluginId = `builtin:${step.action_key}`
        }
        
        const { action_key, ...savedStep } = step
        steps.push({
          ...savedStep,
          step_id: step.step_id,
          name: step.name || `${group.name || t('workflowEditor.pluginGroup', { index: groupIndex + 1 })} - ${t('workflowEditor.step', { index: stepIndex + 1 })}`,
          description: step.description,
          plugin_id: finalPluginId,
          action: action_key,
          parameters: cleanedParams,
          config: JSON.parse(group.plugin_config || '{}'),
          timeout: step.timeout ?? 300,
          depends_on: step.depends_on || [],
          retry_count: step.retry_count ?? 0,
          order: stepOrder++,
          group_id: group.group_id,
          group_name: group.name,
          output_name: step.output_name || null
        })
      })
    })

    const data = {
      name: form.value.name,
      description: form.value.description,
      steps,
      variables: form.value.variables,
      settings: form.value.settings
    }

    if (isEditMode.value) {
      // 编辑模式：调用更新API
      await workflowApi.updateWorkflow(props.workflow.workflow_id, data)
      showMessage(t('workflowEditor.saveSuccess'), 'success')
    } else {
      // 创建模式：调用创建API
      await workflowApi.createWorkflow(data)
      showMessage(t('workflowEditor.createSuccess'), 'success')
    }
    
    emit('created')
    emit('close') // 自动关闭弹窗

  } catch (error) {
    showMessage(error.message || t('workflowEditor.createFailed'), 'error')
  } finally {
    loading.value = false
  }
}

// 转换工作流数据为表单格式
const convertWorkflowToForm = (workflow) => {
  if (!workflow || !workflow.steps) {
    return
  }
  
  const pluginGroups = []
  
  workflow.steps.forEach((step, index) => {
    // 处理 plugin_id，兼容老数据结构（没有 plugin_id 的情况）
    let pluginId = step.plugin_id || ''
    let actionKey = step.action
    
    // 如果是内置插件 (builtin:xxx 格式)
    if (step.plugin_id && step.plugin_id.startsWith('builtin:')) {
      pluginId = 'builtin'
      actionKey = step.plugin_id.replace('builtin:', '')
    }
    
    // 仅合并相邻且配置相同的步骤，保留已有工作流的执行顺序。
    const previousGroup = pluginGroups.at(-1)
    const pluginConfig = JSON.stringify(step.config || {}, null, 2)
    const sameGroup = previousGroup?.plugin_id === pluginId &&
      previousGroup.plugin_config === pluginConfig &&
      (!step.group_id || previousGroup.group_id === step.group_id)
    if (!sameGroup) {
      pluginGroups.push({
        group_id: step.group_id || `group_${index}_${Date.now()}`,
        name: step.group_name || (pluginId === 'builtin'
          ? t('workflowEditor.builtinOption')
          : getCapability(pluginId)?.name || step.name || pluginId),
        plugin_id: pluginId,
        plugin_config: pluginConfig,
        steps: []
      })
    }
    
    pluginGroups.at(-1).steps.push({
      ...step,
      step_id: step.step_id || step.id,
      name: step.name,
      description: step.description || '',
      action_key: actionKey,
      parameters: step.parameters || {},
      output_name: step.output_name || null
    })
  })
  
  // 更新表单数据
  form.value.name = workflow.name
  form.value.description = workflow.description
  form.value.plugin_groups = pluginGroups
  form.value.variables = workflow.variables || {}
  form.value.settings = workflow.settings || {}
}

// 插件是否加载完成
const pluginsLoaded = ref(false)

// 监听工作流数据变化
watch(() => props.workflow, (newWorkflow) => {
  if (newWorkflow && pluginsLoaded.value) {
    convertWorkflowToForm(newWorkflow)
  } else if (!newWorkflow) {
    // 重置表单
    form.value.name = ''
    form.value.description = ''
    form.value.plugin_groups = []
    form.value.variables = {}
    form.value.settings = {}
  }
}, { immediate: true })

// 生命周期
onMounted(async () => {
  // 获取插件列表
  await fetchCapabilities()
  pluginsLoaded.value = true
  // 插件加载完成后，如果有工作流数据则回显
  if (props.workflow) {
    convertWorkflowToForm(props.workflow)
  }
})
</script>

<style scoped>
.drag-handle {
  cursor: grab;
  user-select: none;
}

.drag-handle:hover {
  background: rgba(0, 0, 0, 0.05);
  border-radius: 4px;
}

.drag-handle:active {
  cursor: grabbing;
}

/* 拖拽时的样式 */
[draggable="true"] {
  cursor: move;
  user-select: none;
}

[draggable="true"]:active {
  cursor: grabbing;
}
</style>
