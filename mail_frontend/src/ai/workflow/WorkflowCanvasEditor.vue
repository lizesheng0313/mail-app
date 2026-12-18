<template>
  <div ref="editorRoot" :style="{ zIndex: inputOpen || interaction ? 4000 : undefined }" class="workflow-editor fixed inset-0 z-[3000] flex flex-col bg-white" role="dialog" aria-modal="true" :aria-label="t('workflowCanvas.title')">
    <header class="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-gray-200 px-2 sm:px-3">
      <div class="flex min-w-0 flex-1 items-center gap-1.5">
        <span class="canvas-tip canvas-tip-below canvas-tip-start">
          <button type="button" class="canvas-icon-button canvas-back-button" :aria-label="previousCanvas ? t('workflowCanvas.templates.back') : t('workflowCanvas.back')" @click="close"><ArrowLeftIcon /></button>
          <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.back') }}</span>
        </span>
        <input v-model="draft.name" :aria-label="t('workflowEditor.name')" :placeholder="t('workflowEditor.name')"
               class="min-w-0 max-w-xs truncate border-0 bg-transparent text-[13px] font-semibold outline-none focus:text-clip" :disabled="locked" @focus="beginVisual" @blur="endVisual" />
        <span v-if="dirty" class="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" :aria-label="t('workflowCanvas.unsaved')" />
      </div>
      <div class="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <button v-if="running && !nestedCanvases.length" type="button" class="canvas-button canvas-button-danger" @click="stopRun">
          <StopIcon aria-hidden="true" /><span>{{ t('workflowCanvas.stop') }}</span>
        </button>
        <button v-else-if="!nestedCanvases.length" type="button" class="canvas-button" :disabled="locked" @click="run">
          <PlayIcon aria-hidden="true" /><span>{{ t('workflowCanvas.run') }}</span>
        </button>
        <button v-if="!draft.inventory_enabled && !nestedCanvases.length" type="button" class="canvas-button" :aria-label="t('workflowList.export')" :disabled="locked"
                :aria-busy="exporting" @click="exportWorkflow">
          <ArrowDownTrayIcon aria-hidden="true" /><span>{{ t('workflowCanvas.export') }}</span>
        </button>
        <button type="button" class="canvas-button bg-primary-600 text-white hover:bg-primary-700" :disabled="locked" @click="save">
          <CheckIcon aria-hidden="true" /><span>{{ saving ? t('workflowEditor.saving') : t('workflowCanvas.save') }}</span>
        </button>
        <span class="canvas-tip canvas-tip-below canvas-tip-end">
          <button type="button" class="canvas-icon-button canvas-close-button" :aria-label="t('common.close')" @click="close"><XMarkIcon class="h-[18px] w-[18px]" /></button>
          <span class="canvas-tip-label" role="tooltip">{{ t('common.close') }}</span>
        </span>
      </div>
    </header>

    <WorkflowInteraction v-if="!hasInteractionHost && interaction && currentExecution" :key="interaction.request_id" :prompt="interaction" :execution="currentExecution" @stop="stopRun" />
    <WorkflowTriggerInput v-if="inputOpen" :draft="draft" :busy="mutating" :outcome="triggerOutcome" :submission-error="errors[0]" @close="inputOpen = false; errors = []" @start="submitRun" />
    <WorkflowSubflowRun :bindings="bindings" v-if="nestedRunStep" :workflow="nestedRunStep.parameters.workflow" :parent-id="'step:' + nestedRunStep.step_id" :tools="tools" :nodes="nodeResults" :logs="runLogs" :now="serverNow" :status="runStatus"
      :can-stop="running" @stop="stopRun"
      @close="nestedRunStepId = ''; nestedRunDismissed = true" />
    <LocalDirectories v-if="directoriesOpen" @close="directoriesOpen = false" />
    <WorkflowBrowser v-if="browserOpen" :channel="browserChannel" :busy="locked" :previous="onlineSteps.length"
      @close="browserOpen = false" @bind="bindBrowser" @convert="convertBrowser" />
    <div ref="workspaceArea" class="relative flex min-h-0 flex-1">
      <WorkflowNodePicker ref="picker" :target-title="targetFrame?.node.title" @untarget="insertFrame = ''" :steps="manualSteps" :locked="locked" :desktop="isTauri()" :start-collapsed="!!initialPrompt"
        :browser-channel="browserChannel" :previous="onlineSteps.length" :other-device="otherBrowserDevice"
        @dock="paletteRight = $event"
        @add="addManualStep" @place="placeStep" @drag="draggedStep = $event" @browser="browserOpen = true" @directories="openDirectories" />
      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <main ref="canvasArea" tabindex="0" class="relative min-h-0 min-w-0 flex-1 overflow-hidden outline-none"
        @dragover="allowStepDrop" @drop="dropStep" @keydown="onCanvasKeydown">
        <WorkflowGraph :key="graphOf(draft).direction || 'horizontal'" ref="graphRef" :draft="draft" :tools="tools" :selected-id="selectedId" :disabled="locked" :results="frameRun.current" :projection="tree" :rounds="frameRun.rounds" :scopes="frameRun.scopes"
                       @fold="foldFrame" @insert="chooseFrame" @round="pickRound" :active-edges="previewEdges" :log-counts="logCounts" :now="serverNow" @logs="showNodeLogs" @configure="inspectLogConfiguration"
                       @select="selectObject" @move="moveNode" @connect="connectNodes" @zoom="zoom = $event" />
        <div class="canvas-toolbar absolute bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-gray-200 bg-white p-1.5 shadow-sm"
             role="toolbar" :aria-label="t('workflowCanvas.canvasTools')">
          <span class="canvas-tip">
            <button type="button" class="canvas-icon-button" :aria-label="t('workflowCanvas.undo')" :disabled="!undoStack.length || locked" @click="undo"><ArrowUturnLeftIcon /></button>
            <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.undo') }}</span>
          </span>
          <span class="canvas-tip">
            <button type="button" class="canvas-icon-button" :aria-label="t('workflowCanvas.redo')" :disabled="!redoStack.length || locked" @click="redo"><ArrowUturnRightIcon /></button>
            <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.redo') }}</span>
          </span>
          <span class="canvas-tool-divider" aria-hidden="true" />
          <span class="canvas-tip">
            <button type="button" class="canvas-icon-button" :aria-label="t('workflowCanvas.zoomOut')" @click="graphRef?.zoomOut()"><MinusIcon /></button>
            <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.zoomOut') }}</span>
          </span>
          <span class="canvas-tip">
            <button type="button" class="canvas-zoom-button" :aria-label="t('workflowCanvas.resetZoom')" @click="graphRef?.readable()">{{ Math.round(zoom * 100) }}%</button>
            <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.resetZoom') }}</span>
          </span>
          <span class="canvas-tip">
            <button type="button" class="canvas-icon-button" :aria-label="t('workflowCanvas.zoomIn')" @click="graphRef?.zoomIn()"><PlusIcon /></button>
            <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.zoomIn') }}</span>
          </span>
          <span class="canvas-tip">
            <button type="button" class="canvas-icon-button" :aria-label="t('workflowCanvas.fitView')" @click="graphRef?.fit()"><ViewfinderCircleIcon /></button>
            <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.fitView') }}</span>
          </span>
          <span v-if="fullscreenAvailable" class="canvas-tip">
            <button type="button" class="canvas-icon-button" :aria-label="t(isFullscreen ? 'workflowCanvas.exitFullscreen' : 'workflowCanvas.fullscreen')" :aria-pressed="isFullscreen" @click="toggleFullscreen">
              <ArrowsPointingInIcon v-if="isFullscreen" /><ArrowsPointingOutIcon v-else />
            </button>
            <span class="canvas-tip-label" role="tooltip">{{ t(isFullscreen ? 'workflowCanvas.exitFullscreen' : 'workflowCanvas.fullscreen') }}</span>
          </span>
          <span class="canvas-tool-divider" aria-hidden="true" />
          <span class="canvas-tip">
            <button type="button" class="canvas-icon-button" :aria-label="t('workflowCanvas.arrange')" :disabled="locked" @click="autoArrange"><Squares2X2Icon /></button>
            <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.arrange') }}</span>
          </span>
          <span class="canvas-tip">
            <button type="button" class="canvas-icon-button" :aria-label="t('workflowCanvas.direction')" :disabled="locked" @click="toggleDirection"><ArrowsRightLeftIcon v-if="graphOf(draft).direction === 'vertical'" /><ArrowsUpDownIcon v-else /></button>
            <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.direction') }}</span>
          </span>
          <template v-if="canRemoveSelection">
            <span class="canvas-tool-divider" aria-hidden="true" />
            <span class="canvas-tip">
              <button type="button" class="canvas-icon-button canvas-remove-button" :aria-label="t(selectedKind === 'edge' ? 'workflowCanvas.removeEdge' : 'workflowCanvas.removeNode')" :disabled="locked" @click="removeSelection"><TrashIcon /></button>
              <span class="canvas-tip-label" role="tooltip">{{ t(selectedKind === 'edge' ? 'workflowCanvas.removeEdge' : 'workflowCanvas.removeNode') }}</span>
            </span>
          </template>

        </div>
        <div v-if="errors.length && !aiOpen" role="alert" class="absolute bottom-20 left-4 z-20 max-h-32 max-w-[calc(100%-32px)] overflow-y-auto rounded-lg border border-red-100 bg-white p-3 text-xs text-red-600 shadow-sm">
          <div v-for="error in errors" :key="error">{{ error }}</div>
        </div>
        <div v-if="runStatus && !currentExecution" role="status" class="canvas-run-status absolute bottom-20 left-1/2 z-10 max-w-[calc(100%-32px)] -translate-x-1/2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-center text-xs text-gray-600">
          <span :class="runStatus === 'failed' ? 'text-red-600' : ['completed', 'success'].includes(runStatus) ? 'text-green-600' : ''">{{ t(`workflowCanvas.status_${runStatus}`) }}</span>
          <span v-if="activeNodeTitle" class="ml-2 font-medium text-blue-700">{{ activeNodeTitle }}</span>
          <span v-if="totalDuration != null" class="ml-2 font-mono tabular-nums">{{ formatDuration(totalDuration) }}</span>
          <span v-if="logError" class="ml-2 text-amber-600">{{ logError }}</span>
        </div>
        <section v-if="appearanceOpen" class="appearance-panel canvas-panel absolute top-4 z-20 overflow-y-auto p-4"
                 :class="[panelLeft ? 'left-4' : 'right-4', { 'has-configuration': selectedStep || triggerSelected }]"
                 :aria-label="appearanceTitle">
          <div class="mb-4 flex items-center justify-between gap-3">
            <span class="truncate text-xs font-semibold text-gray-700">{{ appearanceTitle }}</span>
            <span class="canvas-tip canvas-tip-below canvas-tip-end">
              <button type="button" class="canvas-icon-button canvas-panel-button" :aria-label="t('workflowCanvas.closeAppearance')" @click="closeAppearance"><XMarkIcon class="h-4 w-4" /></button>
              <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.closeAppearance') }}</span>
            </span>
          </div>
          <div v-if="!triggerSelected" class="space-y-3">
            <label class="flex items-center gap-3 text-xs text-gray-500">
              <span class="w-10">{{ t('workflowCanvas.name') }}</span>
              <input :value="appearanceName" :disabled="locked" class="min-w-0 flex-1 rounded-md border border-gray-200 px-2 py-1.5 text-gray-900 outline-none focus:border-primary-400"
                     :aria-label="t('workflowCanvas.name')" @focus="beginVisual" @input="setName(($event.target as HTMLInputElement).value)" @blur="endVisual" />
            </label>
            <label v-if="selectedKind === 'group'" class="flex items-center gap-3 text-xs text-gray-500">
              <span class="w-10">{{ t('workflowCanvas.collapsed') }}</span>
              <input type="checkbox" :checked="selectedObject?.collapsed" :disabled="locked"
                     @change="setAppearance('collapsed', ($event.target as HTMLInputElement).checked)" />
            </label>
            <label v-if="selectedKind === 'edge'" class="flex items-center gap-3 text-xs text-gray-500">
              <span class="w-10">{{ t('workflowCanvas.dashed') }}</span>
              <input type="checkbox" :checked="selectedObject?.line === 'dashed'" :disabled="locked"
                     @change="setAppearance('line', ($event.target as HTMLInputElement).checked ? 'dashed' : 'solid')" />
            </label>
          </div>
          <WorkflowNodeConfig v-if="selectedStep" :step="selectedStep" :tool="selectedTool" :disabled="locked" :references="references"
                              :directories-open="directoriesOpen" @directories="openDirectories"
                              :extractors="extractors" @extraction="changeExtraction" @subworkflow="openSubworkflow" @loop-mode="changeLoopMode"
                              :edits="configEdits[selectedId] || {}" :errors="configErrors[selectedId] || {}"
                              @begin="beginVisual" @end="endVisual" @edit="updateConfiguration" @mailboxes="changeMailboxes" />
          <label v-if="selectedStep" class="mt-4 flex items-center gap-3 text-xs text-gray-500">
            <span>{{ t('workflowCanvas.branch_failure') }}</span>
            <input type="checkbox"
                   :checked="selectedObject?.failure_output || hasFailureEdge"
                   :disabled="locked || hasFailureEdge"
                   @change="setAppearance('failure_output', ($event.target as HTMLInputElement).checked)" />
          </label>
          <WorkflowTriggers v-if="triggerSelected" :items="triggerItems" :disabled="locked" :edits="triggerEdits" :errors="triggerErrors"
                            @add="addTrigger" @remove="removeTrigger" @change="updateTrigger" @structured="updateTriggerStructured"
                            @begin="beginVisual" @end="endVisual" />
        </section>
      </main>
      <WorkflowRunLogPanel :bindings="bindings" v-if="currentExecution" v-model:open="logsOpen" v-model:node-id="logNodeId" :logs="frameRun.forNode(logNodeId)" :status="runStatus" :duration="totalDuration" :error="logError"
        :configurable="!locked && logNodeId !== 'end'" @configure="inspectLogConfiguration"
        :active-node="activeNodeTitle" :node-title="tree.nodes.get(logNodeId)?.node.title" />
      </div>

        <template v-if="!unified">
        <button v-show="!aiOpen" type="button" class="assistant-launcher absolute bottom-5 right-5 z-30 flex items-center gap-2.5 rounded-2xl bg-primary-600 px-4 py-3 text-sm font-medium text-white shadow-lg hover:bg-primary-700"
                :aria-label="t('workflowCanvas.openAssistant')" :aria-expanded="aiOpen" @click="openAssistant">
          <SparklesIcon class="h-5 w-5" />
          <span>{{ t('workflowCanvas.assistant') }}</span>
          <span v-if="busy" class="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
        </button>

        <section v-show="aiOpen" ref="assistantPanel" class="assistant-panel canvas-panel absolute z-30 flex flex-col overflow-hidden"
                 :style="assistantStyle" :aria-label="t('workflowCanvas.assistant')">
          <div class="assistant-handle flex shrink-0 touch-none items-center gap-2 border-b border-gray-100 px-4 py-3"
               :class="assistantDragging ? 'cursor-grabbing' : 'cursor-grab'" @pointerdown="startAssistantDrag">
            <SparklesIcon class="h-[18px] w-[18px] text-primary-600" />
            <span class="text-sm font-semibold text-gray-900">{{ t('workflowCanvas.assistant') }}</span>
            <span class="h-1.5 w-1.5 rounded-full" :class="agentReady ? 'bg-green-500' : 'bg-gray-300'" />
            <span class="canvas-tip canvas-tip-below canvas-tip-end ml-auto">
              <button type="button" class="canvas-icon-button canvas-panel-button" :aria-label="t('workflowCanvas.minimizeAssistant')" @pointerdown.stop @click="aiOpen = false"><MinusIcon class="h-4 w-4" /></button>
              <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.minimizeAssistant') }}</span>
            </span>
          </div>
          <div v-if="selectedObject" class="flex shrink-0 items-center gap-2 border-b border-gray-100 px-4 py-2 text-xs text-gray-500">
            <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-primary-500" />
            <span class="truncate">{{ selectedObject.title }}</span>
          </div>
          <div ref="chatScroll" class="min-h-0 flex-1 overflow-y-auto p-4">
            <div v-for="(message, index) in messages" :key="index" class="mb-4 flex" :class="message.role === 'user' ? 'justify-end' : ''">
              <div class="min-w-0 max-w-[95%]" :data-message-role="message.role">
                <div class="mb-1 text-[11px] text-gray-400" :class="{ 'text-right': message.role === 'user' }">
                  {{ message.role === 'user' ? t('workflowCanvas.chatUser') : 'AI' }}
                </div>
                <details v-if="message.tools?.length" class="mb-2 overflow-hidden rounded-lg border border-gray-200 bg-white text-xs"
                         :open="busy && index === messages.length - 1" :aria-label="t(index < historicalMessageCount ? 'workflowCanvas.historicalToolCalls' : 'workflowCanvas.toolCalls')">
                  <summary class="flex cursor-pointer items-center gap-2 px-3 py-2 text-gray-500">
                    <WrenchScrewdriverIcon class="h-3.5 w-3.5 shrink-0" />
                    <span>{{ t(index < historicalMessageCount ? 'workflowCanvas.historicalToolCalls' : 'workflowCanvas.toolCalls') }}</span>
                    <span class="tabular-nums">{{ message.tools.length }}</span>
                    <ArrowPathIcon v-if="message.tools.some(tool => tool.status === 'running')" class="ml-auto h-3.5 w-3.5 animate-spin" />
                    <ChevronDownIcon v-else class="ml-auto h-3.5 w-3.5" />
                  </summary>
                  <div class="max-h-44 space-y-2 overflow-y-auto border-t border-gray-100 px-3 py-2">
                    <div v-for="tool in message.tools" :key="tool.id" :data-tool-status="tool.status">
                      <div class="flex items-center gap-2">
                        <ArrowPathIcon v-if="tool.status === 'running'" class="h-3.5 w-3.5 shrink-0 animate-spin text-primary-600" />
                        <XCircleIcon v-else-if="tool.status === 'failed'" class="h-3.5 w-3.5 shrink-0 text-red-500" />
                        <CheckIcon v-else class="h-3.5 w-3.5 shrink-0 text-gray-400" />
                        <span class="text-gray-700">{{ t(`workflowCanvas.activity_${tool.tool}`) }}</span>
                        <span class="ml-auto shrink-0 text-gray-400">{{ t(`workflowCanvas.status_${tool.status}`) }}</span>
                      </div>
                      <div v-if="tool.error" class="mt-1 break-words pl-5 text-red-600">{{ tool.error }}</div>
                    </div>
                  </div>
                </details>
                <div v-if="message.text" class="whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-sm leading-6"
                     :class="message.role === 'user' ? 'bg-primary-50 text-primary-900' : 'bg-gray-50 text-gray-700'">
                  {{ message.text }}
                </div>
                <div v-else-if="busy && index === messages.length - 1 && !message.tools?.length" role="status" class="flex items-center gap-2 py-2 text-xs text-gray-500">
                  <ArrowPathIcon class="h-3.5 w-3.5 animate-spin" />
                  {{ t('workflowCanvas.processing') }}
                </div>
              </div>
            </div>
          </div>
          <div v-if="errors.length" role="alert" class="max-h-24 shrink-0 overflow-y-auto border-t border-red-100 px-4 py-2 text-xs text-red-600">
            <div v-for="error in errors" :key="error">{{ error }}</div>
          </div>
          <form class="shrink-0 border-t border-gray-100 p-3" @submit.prevent="sendMessage">
            <textarea ref="promptInput" v-model="prompt" rows="3" class="w-full resize-none rounded-lg border border-gray-200 p-3 text-sm outline-none focus:border-primary-400"
                      :aria-label="t('workflowCanvas.message')" :placeholder="t('workflowCanvas.message')" :disabled="busy || !agentReady"
                      @keydown.enter.exact="onPromptEnter" />
            <div class="mt-2 flex items-center justify-between">
              <span v-if="!agentReady" class="text-xs text-gray-400">{{ t('workflowCanvas.agentUnavailable') }}</span>
              <span v-else />
              <button v-if="busy" type="button" class="canvas-button canvas-button-danger" @click="controller?.abort()">{{ t('workflowCanvas.stop') }}</button>
              <button v-else type="submit" class="canvas-button bg-primary-600 text-white hover:bg-primary-700"
                      :disabled="!prompt.trim() || !agentReady || locked">{{ t('workflowCanvas.send') }}</button>
            </div>
          </form>
        </section>
        </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { inject } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ArrowsPointingInIcon, ArrowsPointingOutIcon, ArrowDownTrayIcon, PlayIcon, StopIcon,
  ArrowLeftIcon, ArrowUturnLeftIcon, ArrowUturnRightIcon, ChevronDownIcon,
  ArrowPathIcon, CheckIcon, MinusIcon, PlusIcon, SparklesIcon,
  Squares2X2Icon, TrashIcon, ViewfinderCircleIcon, WrenchScrewdriverIcon, XCircleIcon, XMarkIcon
} from '@heroicons/vue/24/outline'
import { workflowApi } from '@/api/workflow'
import { showMessage } from '@/utils/message'
import api from '@/services/api'
import { isTauri } from '@/services/clientPlatform'
import LocalDirectories from './LocalDirectories.vue'
import WorkflowBrowser from './WorkflowBrowser.vue'
import { browserDeviceId } from '@/services/workflowDevice'
import { ensureDesktopBrowser } from '@/services/realtimeClient'
import WorkflowGraph from './WorkflowGraph.vue'
import WorkflowNodePicker from './WorkflowNodePicker.vue'
import { isPlatform, paletteSteps, platformRestriction, type PaletteStep } from './platformNodes'
import { isMailExtractor, switchExtraction } from './mailExtraction'
import { isRobot, notificationDefaults, notificationKey } from './notificationNodes'
import { taskTemplates, templateDraft, type TaskTemplate } from './taskTemplates'
import type { RunPrompt } from './interaction'
import WorkflowNodeConfig from './WorkflowNodeConfig.vue'
import type { Selection } from '@/components/Mail/MailboxPicker/api'
import WorkflowTriggers from './WorkflowTriggers.vue'
import { formatDuration, type AuxiliaryReceipt, type NodeRun, type RunLog } from './execution'
import { authoringApi, streamChat, streamRun } from './api'
import { arrange, clone, findInsertionPosition, graphOf, normalizeDraft, savePayload, type Draft } from './model'
import { fieldId, fieldValue, findActionTool, parseField, setFieldValue, upstreamOutputs, type OutputReference, type ConfigField } from './configuration'
import { addDraftTrigger, managedTriggers, removeDraftTrigger, scheduleOf, triggersOf, updateDraftTrigger, type WorkflowTrigger } from './triggers'
import { asLocalBrowser, containsDesktopTool, onlineBrowserSteps } from './availability'
import WorkflowInteraction from './WorkflowInteraction.vue'
import WorkflowTriggerInput from './WorkflowTriggerInput.vue'
import WorkflowRunLogPanel from './WorkflowRunLogPanel.vue'
import WorkflowSubflowRun from './WorkflowSubflowRun.vue'
import { frameTree, frameRuns, moveInFrame, makeRoom, keepLayout, freeRootPosition, scopedId, groupTool, blankFrame, appendable, isFrame, isLoop } from './frameCanvas'
import { ArrowsRightLeftIcon, ArrowsUpDownIcon } from '@heroicons/vue/24/outline'
import { notifyAuxiliaryBindingCompleted } from '@/services/mailboxChanges'
import { assistantVisible, registerWorkflowAssistant } from '@/services/unifiedAssistant'

const hasInteractionHost = inject('workflow-interaction-host', false)
const props = defineProps<{ workflow?: Record<string, any> | null; unified?: boolean; initialPrompt?: string; autoSave?: boolean; initialPreset?: 'links' | 'auxiliary' }>()
const emit = defineEmits<{ close: []; saved: [workflow: Draft] }>()
type ToolActivity = { id: string; tool: string; status: 'running' | 'completed' | 'failed' | 'stopped'; error?: string }
type ChatMessage = { role: string; text: string; tools?: ToolActivity[]; created_at_ms?: number }
const { t, te } = useI18n()
const draft = ref<Draft>(normalizeDraft(props.workflow || {}))
const initial = ref(JSON.stringify(draft.value))
const tools = ref<any[]>([])
const draggedStep = ref('')
const manualSteps = computed<PaletteStep[]>(() => paletteSteps(tools.value, isTauri()))
const interaction = ref<RunPrompt>()
const previousCanvas = ref<{ draft: Draft; initial: string; undo: string[]; redo: string[]; messages: ChatMessage[] }>()
const nestedCanvases = ref<Array<{ draft: Draft; initial: string; undo: string[]; redo: string[]; messages: ChatMessage[]; stepId: string }>>([])
const nestedRunStepId = ref(''), nestedRunDismissed = ref(false)
const nestedRunStep = computed(() => draft.value.steps.find(step => step.step_id === nestedRunStepId.value && step.parameters?.workflow?.steps))
const agentReady = ref(false)
const extractors = computed(() => manualSteps.value.filter(isMailExtractor))
const paletteRight = ref(false)
const panelLeft = ref(false)
type Point = { x: number; y: number }
const directoriesOpen = ref(false)
function openDirectories() {
  if (locked.value || !isTauri()) return
  directoriesOpen.value = true
}
const browserOpen = ref(false)
const browserChannel = ref<string>()
async function detectBrowser() {
  if (!isTauri()) return
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    browserChannel.value = await invoke<string>('workflow_browser_status')
  } catch { browserChannel.value = '' }
}
const onlineSteps = computed(() => onlineBrowserSteps(draft.value.steps))
const usesBrowser = computed(() => containsDesktopTool(draft.value.steps, tools.value, 0, true))
const otherBrowserDevice = computed(() => !nestedCanvases.value.length && isTauri() && usesBrowser.value &&
  draft.value.settings.local_browser_device !== browserDeviceId())
const inputOpen = ref(false)
const triggerOutcome = ref<any>(null)
const previewEdges = ref<string[]>([])
const appearanceOpen = ref(false)
const aiOpen = ref(false)
const assistantDragging = ref(false)
const assistantPosition = ref<{ x: number; y: number } | null>(null)
const selectedKind = ref('')
const selectedId = ref('')
const picker = ref<InstanceType<typeof WorkflowNodePicker>>()
const insertFrame = ref('')
const tree = computed(() => frameTree(draft.value))
const targetFrame = computed(() => tree.value.nodes.get(insertFrame.value))
const pickedRounds = ref<Record<string, string>>({})
function pickRound(id: string, scope: string) { pickedRounds.value[id] = scope }
const saving = ref(false)
const exporting = ref(false)
const busy = ref(false)
const running = ref(false)
const mutating = ref(false)
const errors = ref<string[]>([])
const prompt = ref('')
const messages = ref<ChatMessage[]>([])
const historicalMessageCount = ref(0)
const nodeResults = ref<Record<string, NodeRun>>({})
const runLogs = ref<RunLog[]>([])
const logError = ref('')
const logCursor = ref(0)
const runStartedAt = ref<number | null>(null)
const runDuration = ref<number | null>(null)
const clock = ref(Date.now())
const serverOffset = ref(0)
const serverNow = computed(() => clock.value + serverOffset.value)
const totalDuration = computed(() => running.value && runStartedAt.value != null
  ? Math.max(0, serverNow.value - runStartedAt.value) : runDuration.value)
const runStatus = ref('')
const currentExecution = ref<number | null>(null)
const bindings = ref<AuxiliaryReceipt[]>([])
watch(currentExecution, () => { bindings.value = []; pickedRounds.value = {}; insertFrame.value = '' }, { flush: 'sync' })
const logNodeId = ref('')
const logsOpen = ref(false)
function showNodeLogs(id: string) { logNodeId.value = id; logsOpen.value = true }
const graphResults = computed<Record<string, NodeRun>>(() => {
  const results = { ...nodeResults.value }
  if (currentExecution.value) {
    for (const node of graphOf(draft.value).nodes) {
      if (node.kind === 'start') results[node.id] = {
        status: runStartedAt.value != null ? 'success' : runStatus.value === 'failed' ? 'failed' : 'pending'
      }
      if (node.kind === 'end') results[node.id] = {
        status: running.value ? 'pending' : runStatus.value, duration_ms: runDuration.value
      }
    }
  }
  return results
})
const frameRun = computed(() => frameRuns(tree.value, graphResults.value, runLogs.value, pickedRounds.value))
const activeNodeTitle = computed(() => graphOf(draft.value).nodes.filter(node => nodeResults.value[node.id]?.status === 'running')
  .map(node => node.title).join(' · '))
const logCounts = computed(() => {
  const counts: Record<string, number> = {}
  for (const log of runLogs.value) if (log.node_id) counts[log.node_id] = (counts[log.node_id] || 0) + 1
  const common = runLogs.value.filter(log => !log.node_id).length
  for (const node of graphOf(draft.value).nodes) if (node.kind !== 'action') counts[node.id] = common
  return counts
})
const zoom = ref(1.25)
const configEdits = ref<Record<string, Record<string, string>>>({})
const configErrors = ref<Record<string, Record<string, string>>>({})
const triggerEdits = ref<Record<string, Record<string, string>>>({})
const triggerErrors = ref<Record<string, Record<string, string>>>({})
const undoStack = ref<string[]>([])
const redoStack = ref<string[]>([])
const graphRef = ref<InstanceType<typeof WorkflowGraph>>()
const editorRoot = ref<HTMLElement>()
const fullscreenAvailable = ref(false)
const isFullscreen = ref(false)
const workspaceArea = ref<HTMLElement>()
const canvasArea = ref<HTMLElement>()
const assistantPanel = ref<HTMLElement>()
const promptInput = ref<HTMLTextAreaElement>()
const chatScroll = ref<HTMLElement>()
const dirty = computed(() => initial.value !== JSON.stringify(draft.value) ||
  [...Object.values(configErrors.value), ...Object.values(triggerErrors.value)].some(fields => Object.keys(fields).length))
const locked = computed(() => busy.value || saving.value || exporting.value || running.value || mutating.value)
const blankCanvas = computed(() => !props.workflow && !props.initialPrompt && !draft.value.workflow_id &&
  !draft.value.steps.length && !dirty.value && !messages.value.length)
let visualBefore = ''
let controller: AbortController | null = null
let runController: AbortController | null = null
let clockTimer: ReturnType<typeof setInterval> | undefined
let disposed = false
let stopAssistantDrag = () => {}
let unregisterAssistant: (() => void) | undefined

const selectedEntry = computed(() => selectedKind.value === 'node' ? tree.value.nodes.get(selectedId.value) : undefined)
const selectedObject = computed<any>(() => selectedKind.value === 'node'
  ? selectedEntry.value?.node
  : selectedKind.value === 'edge' ? tree.value.edges.get(selectedId.value)?.edge
  : selectedKind.value === 'group' ? graphOf(draft.value).groups?.find(group => group.id === selectedId.value) : null)
const selectedStep = computed(() => selectedEntry.value?.step)
const hasFailureEdge = computed(() => {
  const entry = selectedEntry.value
  return entry && graphOf(entry.draft).edges.some(e => e.source === entry.node.id && e.branch === 'failure')
})
const canInspectRun = computed(() => selectedKind.value === 'node' &&
  (!!frameRun.value.current[selectedId.value] || !!logCounts.value[selectedId.value] ||
    (!!currentExecution.value && !!selectedEntry.value?.scope)))
const selectedTool = computed(() => findActionTool(selectedStep.value, tools.value))
const references = computed(() => {
  let entry = selectedEntry.value
  const result: OutputReference[] = []
  while (entry) {
    result.push(...upstreamOutputs(entry.draft, entry.node.id, tools.value))
    entry = tree.value.nodes.get(entry.scope)
    if (entry && isLoop(entry.step)) result.push(
      { value: '${item}', label: t('workflowCanvas.frames.item'), type: 'any' },
      { value: '${index}', label: t('workflowCanvas.frames.index'), type: 'integer' })
  }
  return result.filter((ref, i) => result.findIndex(other => other.value === ref.value) === i)
})
const triggerItems = computed(() => triggersOf(draft.value))
const canAddTrigger = computed(() => !nestedCanvases.value.length && !Array.from(tree.value.nodes.values()).some(({ step }) => step && (
  step.plugin_id === 'mail:request_mailboxes' || findActionTool(step, tools.value)?.interactive)))
const triggerSelected = computed(() => selectedKind.value === 'node' && selectedObject.value?.kind === 'start' && !selectedEntry.value?.scope &&
  (triggerItems.value.length > 0 || canAddTrigger.value))
const canRemoveSelection = computed(() => !!selectedObject.value &&
  (selectedKind.value === 'edge' || selectedKind.value === 'node' && selectedObject.value.kind === 'action'))
const appearanceName = computed(() => selectedObject.value?.title ?? draft.value.name)
const appearanceTitle = computed(() => triggerSelected.value && !triggerItems.value.length ? appearanceName.value :
  t(`workflowCanvas.${triggerSelected.value ? 'triggers' : selectedKind.value === 'node' ? 'nodeAppearance'
  : selectedKind.value === 'edge' ? 'edgeAppearance' : selectedKind.value === 'group' ? 'groupAppearance' : 'workflowAppearance'}`))
const requireDesktop = () => showMessage(t('workflowCanvas.desktopRequired'), 'info')
const assistantStyle = computed(() => assistantPosition.value
  ? { left: `${assistantPosition.value.x}px`, top: `${assistantPosition.value.y}px`, right: 'auto', bottom: 'auto' }
  : { right: '20px', bottom: '20px' })
const boundedAssistantPosition = (x: number, y: number) => {
  const area = workspaceArea.value
  const panel = assistantPanel.value
  if (!area || !panel) return { x, y }
  return {
    x: Math.max(12, Math.min(x, area.clientWidth - panel.offsetWidth - 12)),
    y: Math.max(12, Math.min(y, area.clientHeight - panel.offsetHeight - 12))
  }
}
const startAssistantDrag = (event: PointerEvent) => {
  if (event.button !== 0 || !assistantPanel.value || !workspaceArea.value) return
  event.preventDefault()
  stopAssistantDrag()
  const panel = assistantPanel.value.getBoundingClientRect()
  const area = workspaceArea.value.getBoundingClientRect()
  const origin = { x: panel.left - area.left, y: panel.top - area.top }
  const pointer = { x: event.clientX, y: event.clientY }
  const move = (next: PointerEvent) => {
    if (!assistantDragging.value && Math.hypot(next.clientX - pointer.x, next.clientY - pointer.y) < 4) return
    assistantDragging.value = true
    assistantPosition.value = boundedAssistantPosition(origin.x + next.clientX - pointer.x, origin.y + next.clientY - pointer.y)
  }
  stopAssistantDrag = () => {
    assistantDragging.value = false
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stopAssistantDrag)
    window.removeEventListener('pointercancel', stopAssistantDrag)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stopAssistantDrag, { once: true })
  window.addEventListener('pointercancel', stopAssistantDrag, { once: true })
}
const checkpoint = (snapshot = JSON.stringify(draft.value)) => {
  if (undoStack.value[undoStack.value.length - 1] !== snapshot) undoStack.value.push(snapshot)
  if (undoStack.value.length > 50) undoStack.value.shift()
  redoStack.value = []
}
const beginVisual = () => { visualBefore = JSON.stringify(draft.value) }
const endVisual = () => {
  if (visualBefore && visualBefore !== JSON.stringify(draft.value)) checkpoint(visualBefore)
  visualBefore = ''
}
function choosePreset(preset: 'links' | 'auxiliary') {
  if (locked.value || !blankCanvas.value) return
  const interactive = taskTemplates.find(item => item.id === preset)
  if (interactive) {
    loadTemplate(interactive)
    return
  }
  const name = t('automationWorkflows.links')
  const template = normalizeDraft({ name, steps: [{
    step_id: 'links', name, plugin_id: 'email_content_extractor', action: 'extract_urls_from_email',
    parameters: { source: 'all' }, config: {}, output_name: 'links'
  }] })
  graphOf(template).execution = 'graph'
  const trigger = addDraftTrigger(template, 'email', t('workflowCanvas.trigger_email'))
  trigger.is_enabled = false
  trigger.trigger_config = { match_type: 'content_contains', match_content: 'http' }
  endVisual()
  checkpoint()
  draft.value = template
  selectObject('', '')
}
function changeMailboxes(value: Selection) {
  const step = selectedStep.value
  if (step?.plugin_id !== 'mail:select_mailboxes' || locked.value) return
  const parameters = { mode: value.mode, mailboxes: value.mailboxes.map(({ type, id }) => ({ type, id })) }
  if (JSON.stringify(step.parameters) === JSON.stringify(parameters)) return
  endVisual()
  checkpoint()
  step.parameters = parameters
  errors.value = []
}
function changeExtraction(action: string) {
  const step = selectedStep.value
  const tool = extractors.value.find(item => item.action === action)
  if (!step || !tool || !isMailExtractor(step) || step.action === action || locked.value) return
  endVisual()
  checkpoint()
  const oldNames = [selectedTool.value?.title, t('automationWorkflows.links')]
  const title = t('workflowCanvas.extraction.title')
  if (oldNames.includes(step.name)) step.name = title
  if (oldNames.includes(selectedObject.value.title)) selectedObject.value.title = title
  switchExtraction(step, tool)
  for (const state of [configEdits.value, configErrors.value]) {
    const fields = state[selectedId.value]
    if (fields) for (const key of Object.keys(fields)) if (key.startsWith('parameters:')) delete fields[key]
  }
  errors.value = []
}
const updateConfiguration = (field: ConfigField, raw: string) => {
  const step = selectedStep.value
  if (!step || locked.value) return
  const id = selectedId.value, key = fieldId(field)
  ;(configEdits.value[id] ||= {})[key] = raw
  const result = parseField(raw, field)
  if (result.error) {
    ;(configErrors.value[id] ||= {})[key] = result.error
    return
  }
  if (configErrors.value[id]) delete configErrors.value[id][key]
  errors.value = []
  if (JSON.stringify(fieldValue(step, field)) === JSON.stringify(result.value)) return
  if (!visualBefore) checkpoint()
  if (step.plugin_id === 'mail:group_notify' && field.key === 'provider' &&
      isRobot(step.parameters?.provider) && isRobot(result.value)) {
    const oldTitle = t(notificationKey(step.parameters.provider))
    const nextTitle = t(notificationKey(result.value))
    if (step.name === oldTitle) step.name = nextTitle
    if (selectedObject.value.title === oldTitle) selectedObject.value.title = nextTitle
  }
  setFieldValue(step, field, result.value === undefined ? undefined : clone(result.value))
  if (isMailExtractor(step) && field.key === 'result_mode') {
    delete step.parameters.return_first
    if (result.value === 'index') step.parameters.return_index ??= 1
    else delete step.parameters.return_index
    delete configEdits.value[id]['parameters:return_index']
    if (configErrors.value[id]) delete configErrors.value[id]['parameters:return_index']
  }
}
const checkConfiguration = () => {
  endVisual()
  const invalidTrigger = triggerItems.value.find(item => Object.keys(triggerErrors.value[String(item.id)] || {}).length)
  if (invalidTrigger) {
    selectStart()
    errors.value = Object.values(triggerErrors.value[String(invalidTrigger.id)]).map(key => `${invalidTrigger.name}: ${t(key)}`)
    return false
  }
  const invalid = [...tree.value.nodes.values()].find(n => n.step && Object.keys(configErrors.value[n.id] || {}).length)
  if (!invalid) return true
  const node = invalid.node
  selectObject('node', invalid.id)
  errors.value = Object.entries(configErrors.value[invalid.id]).map(([key, error]) => {
    const [scope, name] = key.split(':')
    const label = `workflowCanvas.field_${scope === 'step' ? 'step_' : ''}${name}`
    return `${node.title || invalid.step?.name} · ${te?.(label) ? t(label) : name}: ${t(error === 'invalidJson' ? 'workflowEditor.invalidJson' : `workflowCanvas.${error}`)}`
  })
  return false
}
const setName = (value: string) => {
  if (selectedObject.value) selectedObject.value.title = value.slice(0, 200)
  else draft.value.name = value.slice(0, 200)
}
const setAppearance = (key: string, value: any) => {
  if (!selectedObject.value) return
  checkpoint(); selectedObject.value[key] = value
}
const selectObject = (kind: string, id: string) => {
  endVisual(); selectedKind.value = kind; selectedId.value = id
  panelLeft.value = false
  if (!kind || (insertFrame.value && id !== insertFrame.value && selectedEntry.value?.scope !== insertFrame.value)) insertFrame.value = ''
  if (canInspectRun.value) {
    showNodeLogs(id); appearanceOpen.value = false
    if (!isFrame(selectedStep.value) && selectedStep.value?.parameters?.workflow?.steps && currentExecution.value) nestedRunStepId.value = selectedStep.value.step_id
  }
  else { appearanceOpen.value = !!id && !running.value; logNodeId.value = '' }
  canvasArea.value?.focus({ preventScroll: true })
}
function foldFrame(id: string, folded: boolean) {
  const frame = tree.value.nodes.get(id)
  if (!frame?.child || locked.value) return
  endVisual(); checkpoint()
  const before = tree.value
  frame.node.folded = folded
  if (!folded) makeRoom(before, () => tree.value, id)
  if (folded) {
    if (selectedId.value.startsWith(id + '/')) selectObject('', '')
    insertFrame.value = ''
  }
}
function chooseFrame(id: string) {
  const frame = tree.value.nodes.get(id)
  if (locked.value || !frame?.child || !checkConfiguration()) return
  // Validation may target an empty frame inside a folded subflow.
  const opened = frame.folded || tree.value.hidden.has(id)
  for (let current = tree.value.nodes.get(id); current; current = tree.value.nodes.get(current.scope)) {
    if (current.folded) foldFrame(current.id, false)
  }
  selectObject('node', id)
  appearanceOpen.value = false
  insertFrame.value = id
  picker.value?.open?.()
  if (opened) void nextTick(() => graphRef.value?.readable?.())
}
function changeLoopMode(mode: string) {
  const step = selectedStep.value
  if (locked.value || !step || !isLoop(step) || !['count', 'items'].includes(mode)) return
  if (step.parameters[mode] !== undefined) return
  endVisual(); checkpoint()
  delete step.parameters.items
  delete step.parameters.count
  step.parameters[mode] = mode === 'count' ? 1 : references.value.find(item => item.type === 'array')?.value ?? []
  for (const state of [configEdits.value, configErrors.value]) {
    const fields = state[selectedId.value]
    if (fields) { delete fields['parameters:count']; delete fields['parameters:items'] }
  }
  errors.value = []
}
const closeAppearance = () => { endVisual(); appearanceOpen.value = false }
function openSubworkflow(parentId?: string, nodeId?: string) {
  const step = parentId ? draft.value.steps.find(item => item.step_id === parentId) : selectedStep.value
  if (locked.value || !step?.parameters?.workflow?.steps || !checkConfiguration()) return
  if (nestedCanvases.value.length >= 6) return
  nestedCanvases.value.push({ draft: draft.value, initial: initial.value, undo: undoStack.value, redo: redoStack.value, messages: messages.value, stepId: step.step_id })
  const child = normalizeDraft(step.parameters.workflow)
  resetWorkspace()
  draft.value = child; initial.value = JSON.stringify(child)
  undoStack.value = []; redoStack.value = []; messages.value = []
  if (nodeId) selectObject('node', nodeId)
  void nextTick(() => graphRef.value?.readable?.())
}
function restoreParentCanvas(apply: boolean) {
  const parent = nestedCanvases.value.pop()
  if (!parent) return
  const child = clone(draft.value)
  resetWorkspace()
  draft.value = parent.draft; initial.value = parent.initial; undoStack.value = parent.undo; redoStack.value = parent.redo; messages.value = parent.messages
  if (apply) {
    checkpoint()
    const step = draft.value.steps.find(item => item.step_id === parent.stepId)
    if (step) step.parameters.workflow = { name: child.name, steps: child.steps, variables: child.variables, settings: child.settings }
  }
  void nextTick(() => graphRef.value?.readable?.())
}
const inspectLogConfiguration = (id: string) => {
  selectedKind.value = 'node'; selectedId.value = id
  logNodeId.value = ''; appearanceOpen.value = true
}
const selectStart = () => {
  const start = graphOf(draft.value).nodes.find(node => node.kind === 'start')
  if (start) selectObject('node', start.id)
}
const addTrigger = (kind: string) => {
  if (locked.value || !canAddTrigger.value || triggerItems.value.length >= 20) return
  endVisual(); checkpoint()
  try {
    addDraftTrigger(draft.value, kind, t(`workflowCanvas.trigger_${kind}`))
    selectStart(); errors.value = []
  } catch (error) { reportError(error) }
}
const updateTrigger = (id: string | number, patch: Partial<WorkflowTrigger>) => {
  if (locked.value) return
  if (!visualBefore) checkpoint()
  updateDraftTrigger(draft.value, id, patch)
  const item = triggerItems.value.find(item => item.id === id)
  if (patch.trigger_type) {
    delete triggerEdits.value[String(id)]; delete triggerErrors.value[String(id)]
  }
  if (item) {
    if (!item.trigger_config.rules) {
      if (triggerErrors.value[String(id)]) delete triggerErrors.value[String(id)].rules
      if (triggerEdits.value[String(id)]) delete triggerEdits.value[String(id)].rules
    }
    if (scheduleOf(item)?.mode !== 'fixed_times') {
      if (triggerErrors.value[String(id)]) delete triggerErrors.value[String(id)].times
      if (triggerEdits.value[String(id)]) delete triggerEdits.value[String(id)].times
    }
  }
  errors.value = []
}
const removeTrigger = (id: string | number) => {
  if (locked.value) return
  endVisual(); checkpoint()
  removeDraftTrigger(draft.value, id)
  delete triggerEdits.value[String(id)]; delete triggerErrors.value[String(id)]
  errors.value = []
}
const updateTriggerStructured = (id: string | number, key: string, raw: string) => {
  if (locked.value) return
  const item = triggerItems.value.find(item => item.id === id)
  if (!item) return
  const entry = String(id)
  ;(triggerEdits.value[entry] ||= {})[key] = raw
  let value: any
  let error = ''
  if (key === 'rules') {
    try {
      value = JSON.parse(raw)
      if (!value || typeof value !== 'object' || Array.isArray(value)) error = 'workflowCanvas.invalidType'
    } catch { error = 'workflowEditor.invalidJson' }
  } else {
    value = [...new Set(raw.split(/[,，;；\s]+/).filter(Boolean))]
    if (!value.length || value.some((time: string) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) error = 'workflowCanvas.invalidTimes'
  }
  if (error) { (triggerErrors.value[entry] ||= {})[key] = error; return }
  if (triggerErrors.value[entry]) delete triggerErrors.value[entry][key]
  const config = clone(item.trigger_config)
  if (key === 'rules') config.rules = value
  else {
    const previous = scheduleOf(item) || {}
    for (const alias of ['execution_schedule', 'delivery_schedule', 'run_schedule']) delete config[alias]
    config.execution_schedule = { ...previous, time_points: value }
  }
  updateTrigger(id, { trigger_config: config })
}
const openAssistant = async () => {
  endVisual(); aiOpen.value = true
  await nextTick()
  if (assistantPosition.value) assistantPosition.value = boundedAssistantPosition(assistantPosition.value.x, assistantPosition.value.y)
  if (chatScroll.value) chatScroll.value.scrollTop = chatScroll.value.scrollHeight
  promptInput.value?.focus()
}
const moveNode = (id: string, position: Point) => {
  if (locked.value) return
  const before = tree.value
  const entry = before.nodes.get(id)
  if (!entry) return
  checkpoint()
  moveInFrame(before, id, position)
  if (entry.scope) makeRoom(before, () => tree.value, entry.scope)
}
const restoreHistory = (from: string[], to: string[]) => {
  endVisual()
  if (!from.length || locked.value) return
  to.push(JSON.stringify(draft.value))
  draft.value = JSON.parse(from.pop()!)
}
const undo = () => restoreHistory(undoStack.value, redoStack.value)
const redo = () => restoreHistory(redoStack.value, undoStack.value)
const autoArrange = async () => {
  endVisual(); checkpoint()
  for (const [scope, child] of tree.value.scopes) if (scope) delete graphOf(child).manualLayout
  arrange(draft.value); await nextTick(); graphRef.value?.readable?.()
}
const toggleDirection = async () => {
  if (locked.value) return
  endVisual(); checkpoint()
  graphOf(draft.value).direction = graphOf(draft.value).direction === 'vertical' ? 'horizontal' : 'vertical'
  arrange(draft.value); await nextTick(); graphRef.value?.readable?.()
}
const editGraph = async (operations: any[], attachToFlow = true, scope = '') => {
  if (locked.value || !checkConfiguration()) return false
  endVisual(); mutating.value = true
  try {
    const before = JSON.stringify(draft.value)
    const root = draft.value
    const target = tree.value.scopes.get(scope)
    if (!target) return false
    // Adding a free-standing node ends automatic layout. Preserve visible coordinates
    // on a copy so a rejected edit never changes the current draft or undo history.
    const pin = !scope && tree.value.compact && !graphOf(target).manualLayout && operations.some(op => op.op === 'add_action')
    const input = pin ? clone(target) : target
    if (pin) keepLayout(tree.value, input)
    const response: any = await authoringApi.apply(input, operations, attachToFlow)
    if (response.code !== 0 || disposed || draft.value !== root) return false
    checkpoint(before)
    if (scope) {
      // An empty frame starts open. Keep the first inserted step visible.
      const frame = tree.value.nodes.get(scope)
      if (frame && !target.steps.length && !frame.folded && response.data.steps?.length) frame.node.folded = false
      Object.assign(target, normalizeDraft(response.data))
      graphOf(root).execution = 'graph'
    } else draft.value = normalizeDraft(response.data)
    errors.value = []
    return true
  } catch (error) { reportError(error); return false } finally { mutating.value = false }
}
const bindBrowser = () => {
  if (!isTauri() || !browserChannel.value || locked.value) return
  checkpoint()
  draft.value.settings.local_browser_device = browserDeviceId()
  browserOpen.value = false
}
const convertBrowser = () => {
  if (!isTauri() || !browserChannel.value || locked.value || !onlineSteps.value.length) return
  const steps = [...onlineSteps.value]
  const converted = steps.map(step => asLocalBrowser(step, tools.value))
  if (converted.some(step => !step)) {
    showMessage(t('workflowBrowser.incompatible'), 'error')
    return
  }
  bindBrowser()
  steps.forEach((step, index) => Object.assign(step, converted[index]))
  graphOf(draft.value).execution = 'graph'
}
const manualPosition = (drop?: Point) => {
  const project = graphRef.value?.project
  const bounds = canvasArea.value?.getBoundingClientRect()
  if (!project || !bounds) return { x: 400, y: 400 }
  if (drop) return findInsertionPosition(draft.value, project(drop))
  const topLeft = project({ x: bounds.left + 16, y: bounds.top + 16 })
  const width = bounds.width > 700 ? bounds.width - 352 : bounds.width
  const bottomRight = project({ x: bounds.left + width - 16, y: bounds.bottom - 96 })
  return findInsertionPosition(draft.value, project({ x: bounds.left + width / 2, y: bounds.top + bounds.height / 2 }),
    { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y })
}
function selectAddedNode(id: string, drop?: Point) {
  selectObject('node', id)
  const bounds = canvasArea.value?.getBoundingClientRect()
  if (drop && bounds && bounds.width > 700) panelLeft.value = drop.x > bounds.left + bounds.width / 2
}
const addManualStep = async (tool: string, drop?: Point) => {
  if (locked.value) return
  if (tool.startsWith('template:')) {
    endVisual()
    const template = taskTemplates.find(item => 'template:' + item.id === tool)
    if (template) loadTemplate(template)
    return
  }
  const group = tool === groupTool
  const choice = manualSteps.value.find(step => group ? step.plugin_id === 'builtin:subworkflow' : step.name === tool)
  if (group && choice) tool = choice.name
  if (!choice || (isPlatform(choice) && platformRestriction(choice, isTauri()))) return
  const preset = choice.notification
  if (preset) tool = preset.tool
  // A child task shares the parent's execution budget and recursion limit.
  if (choice.canvas_mode === 'subworkflow') {
    const child = manualSteps.value.find(step => step.plugin_id === 'builtin:subworkflow')
    if (!child) return
    tool = child.name
  }
  const item = tools.value.find(step => step.name === tool)
  if (!item) return
  const local = item.plugin_id === 'local_browser'
  if (local) {
    if (!isTauri() || !browserChannel.value) return
    if (onlineSteps.value.length || otherBrowserDevice.value) { browserOpen.value = true; return }
  }
  const before = tree.value
  const frame = drop ? before.hit(graphRef.value?.project?.(drop) || drop) : targetFrame.value
  const scope = frame?.id || ''
  if (scope && item._meta?.root_only) { errors.value = [t('workflowCanvas.frames.mainOnly')]; return }
  const target = frame?.child || draft.value
  const creatingFrame = group || isLoop(item)
  if (creatingFrame && frame && frame.depth + 1 >= 6) { errors.value = [t('workflowCanvas.frames.limit')]; return }
  const point = manualPosition(drop)
  const floatingRoot = !scope && (creatingFrame || tree.value.compact)
  const position = floatingRoot && !drop ? freeRootPosition(tree.value, point, creatingFrame) : point
  const parameters = Object.fromEntries(Object.entries(item.inputSchema?.properties || {})
    .filter(([, field]: any) => field.default !== undefined).map(([key, field]: any) => [key, field.default]))
  if (creatingFrame) {
    parameters.workflow = blankFrame(t(group ? 'workflowCanvas.frames.group' : 'workflowCanvas.frames.loop'))
    if (!group) { parameters.count = 1; delete parameters.items }
    else delete parameters.workflow_id
  }
  if (preset) Object.assign(parameters, notificationDefaults(preset.kind))
  if (isMailExtractor(item) && item.inputSchema?.properties?.result_mode) {
    parameters.result_mode = 'first'
    delete parameters.return_first
  }
  if (isPlatform(item) && item.inputSchema?.required?.includes('body') && item.inputSchema.properties.body?.type === 'object') {
    parameters.body ??= {}
  }
  const existing = new Set(graphOf(target).nodes.map(node => node.id))
  const label = 'workflowBrowser.nodes.' + item.action
  const title = creatingFrame ? { title: parameters.workflow.name }
    : preset ? { title: t(notificationKey(preset.kind)) }
    : isMailExtractor(item) ? { title: t('workflowCanvas.extraction.title') }
    : item.plugin_id === 'mail:select_mailboxes' ? { title: t('workflowCanvas.mailboxPicker.title') }
    : local && te?.(label) ? { title: t(label) } : {}
  const output: { output_name?: string } = {}
  if (item.interactive || item.plugin_id === 'mail:wait_email') {
    const taken = new Set(target.steps.map(step => step.output_name))
    let variable = item.action
    for (let i = 2; taken.has(variable); i++) variable = item.action + '_' + i
    output.output_name = variable
  }
  const firstFrame = creatingFrame && !scope && !drop && !target.steps.length && !graphOf(target).edges.length
  if (!await editGraph([{ op: 'add_action', tool, parameters, ...title, ...output }], firstFrame || (!!scope && appendable(target)), scope)) return
  const updated = tree.value.scopes.get(scope)!
  const added = graphOf(updated).nodes.find(node => node.kind === 'action' && !existing.has(node.id))
  if (added) {
    if (preset?.kind === 'webhook') added.icon = 'webhook'
    if (local) draft.value.settings.local_browser_device = browserDeviceId()
    const addedId = scopedId(scope, added.id)
    if (firstFrame) {
      arrange(updated)
    } else if (!scope) {
      added.position = position
    } else if (graphOf(updated).manualLayout) {
      const pt = drop && graphRef.value?.project?.(drop)
      added.position = pt && frame ? { x: Math.max(28, pt.x-frame.absolute.x-122), y: Math.max(56, pt.y-frame.absolute.y-42) }
        : { x: 44, y: (frame?.size.height || 220) - 26 }
    }
    if (creatingFrame) { added.icon = 'loop'; added.color = 'violet' }
    if (scope) makeRoom(before, () => tree.value, scope)
    selectAddedNode(addedId, drop)
    if (scope || floatingRoot) {
      if (scope || creatingFrame) panelLeft.value = false
      insertFrame.value = creatingFrame ? addedId : scope
      await nextTick()
      graphRef.value?.readable?.()
    }
  }
}
const allowStepDrop = (event: DragEvent) => {
  if (!draggedStep.value || locked.value) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}
function placeStep(name: string, point: Point) {
  const target = document.elementFromPoint(point.x, point.y)
  if (!target || !canvasArea.value?.contains(target) || target.closest('.canvas-toolbar,.appearance-panel')) return
  void addManualStep(name, point)
}
const dropStep = (event: DragEvent) => {
  const name = draggedStep.value
  draggedStep.value = ''
  if (!name || event.dataTransfer?.getData('application/x-workflow-tool') !== name) return
  event.preventDefault()
  void addManualStep(name, { x: event.clientX, y: event.clientY })
}
const connectNodes = (connection: { source: string; target: string; branch: string }) => {
  const source = tree.value.nodes.get(connection.source), target = tree.value.nodes.get(connection.target)
  if (!source || !target || source.scope !== target.scope) return
  return editGraph([{ op: 'connect', source: source.node.id, target: target.node.id, branch: connection.branch }], true, source.scope)
}
const removeSelection = async () => {
  if (!canRemoveSelection.value || locked.value) return
  const id = selectedId.value
  const edge = selectedKind.value === 'edge' ? tree.value.edges.get(id) : undefined
  const scope = edge?.scope || selectedEntry.value?.scope || ''
  const operation = edge ? { op: 'disconnect', edge_id: edge.edge.id }
    : { op: 'remove_node', node_id: selectedEntry.value!.node.id, reconnect: false }
  if (await editGraph([operation], true, scope)) {
    delete configErrors.value[id]; delete configEdits.value[id]
    if (selectedId.value === id) selectObject('', '')
  }
}
const onCanvasKeydown = (event: KeyboardEvent) => {
  if (!['Delete', 'Backspace'].includes(event.key) || !canRemoveSelection.value || locked.value || event.defaultPrevented) return
  if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
  event.preventDefault(); removeSelection()
}
const reportError = (error: any) => {
  const message = error?.message || error?.response?.data?.message || t('workflowCanvas.failed')
  errors.value = [String(message)]
}
async function browserReady() {
  const status = await ensureDesktopBrowser()
  if (disposed) return false
  if (status === 'ready') return true
  errors.value = [t(status === 'loginRequired' ? 'workflowBrowser.loginRequired' : 'workflowBrowser.offline')]
  return false
}
const save = async (): Promise<boolean> => {
  if (locked.value || !checkConfiguration() || !checkFrames()) return false
  if (nestedCanvases.value.length) {
    try {
      const response: any = await authoringApi.validate(draft.value)
      if (response.code !== 0) return false
      if (response.data.errors.length) { errors.value = response.data.errors; return false }
      restoreParentCanvas(true)
      return true
    } catch (error) { reportError(error); return false }
  }
  if (usesBrowser.value && !isTauri()) { requireDesktop(); return false }
  if (usesBrowser.value && !draft.value.settings.local_browser_device) draft.value.settings.local_browser_device = browserDeviceId()
  if (otherBrowserDevice.value) { browserOpen.value = true; return false }
  if (!usesBrowser.value) delete draft.value.settings.local_browser_device
  if (!draft.value.name.trim()) { errors.value = [t('workflowEditor.namePlaceholder')]; return false }
  saving.value = true; errors.value = []
  try {
    const validation: any = await authoringApi.validate(draft.value)
    if (validation.code !== 0) return false
    if (validation.data.errors.length) { errors.value = validation.data.errors; return false }
    if (usesBrowser.value && !await browserReady()) return false
    const payload = savePayload(draft.value)
    const response: any = draft.value.workflow_id
      ? await workflowApi.updateWorkflow(draft.value.workflow_id, payload)
      : await workflowApi.createWorkflow(payload)
    if (response.code !== 0) return false
    const id = draft.value.workflow_id || response.data.workflow_id
    const fresh: any = await workflowApi.getWorkflow(id)
    if (fresh.code !== 0) return false
    draft.value = normalizeDraft(fresh.data)
    initial.value = JSON.stringify(draft.value)
    emit('saved', clone(draft.value))
    showMessage(t('workflowEditor.saveSuccess'), 'success')
    return true
  } catch (error) { reportError(error); return false } finally { saving.value = false }
}
const exportWorkflow = async () => {
  if (locked.value || draft.value.inventory_enabled || !checkConfiguration()) return
  if ((!draft.value.workflow_id || dirty.value) && !await save()) return
  exporting.value = true
  try {
    const response: any = await workflowApi.exportWorkflow(draft.value.workflow_id)
    if (response.code !== 0) return
    if (!response.data?.content) throw new Error(t('workflowCanvas.failed'))
    const blob = new Blob([JSON.stringify(response.data.content, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = response.data.filename || `${draft.value.name || 'workflow'}.workflow.json`
    document.body.appendChild(link)
    try { link.click() } finally { link.remove(); URL.revokeObjectURL(url) }
  } catch (error) { reportError(error) } finally { exporting.value = false }
}
const applyPreview = (result: any) => {
  logNodeId.value = ''
  runController?.abort(); runController = null
  currentExecution.value = null
  running.value = false
  runLogs.value = []; logCursor.value = 0; logError.value = ''
  runStartedAt.value = null; runDuration.value = null
  runStatus.value = result.status === 'invalid' ? 'failed' : result.status === 'not_triggered' ? 'skipped' : result.status
  previewEdges.value = result.traversed_edges || []
  nodeResults.value = Object.fromEntries((result.nodes || []).map((node: any) => [node.node_id, node]))
  for (const node of graphOf(draft.value).nodes) {
    if (node.kind !== 'action') nodeResults.value[node.id] = { status: result.visited_nodes?.includes(node.id) ? 'success' : 'skipped' }
  }
  errors.value = result.errors || []
}
const followRun = (execution: number) => {
  runController?.abort()
  const connection = new AbortController()
  runController = connection
  void streamRun(execution, logCursor.value, connection.signal, event => {
    if (disposed || connection.signal.aborted || execution !== currentExecution.value) return
    if (event.type === 'connection') {
      logError.value = [event.message, t('workflowCanvas.reconnecting')].filter(Boolean).join(' · ')
      return
    }
    if (event.type === 'run') {
      const data = event.data
      if (data.auxiliary_bindings?.length) {
        if (!bindings.value.length) notifyAuxiliaryBindingCompleted()
        bindings.value = data.auxiliary_bindings
      }
      nodeResults.value = data.node_details || Object.fromEntries(Object.entries(data.nodes || {}).map(([id, status]) => [id, { status: String(status) }]))
      const combined = new Map(runLogs.value.map(log => [log.id, log]))
      for (const log of data.logs || []) combined.set(log.id, log)
      runLogs.value = [...combined.values()].sort((a, b) => a.id - b.id)
      if (!nestedRunDismissed.value && !nestedRunStepId.value) {
        const active = draft.value.steps.find(step => !isFrame(step) && step.parameters?.workflow?.steps && Object.entries(nodeResults.value)
          .some(([key, node]) => key.startsWith(`root/${step.step_id}/`) && node.status === 'running'))
        if (active) nestedRunStepId.value = active.step_id
      }
      logCursor.value = data.last_log_id ?? logCursor.value
      runStartedAt.value = data.started_at ?? null
      runDuration.value = data.duration_ms ?? null
      if (data.server_time) serverOffset.value = data.server_time - Date.now()
      clock.value = Date.now()
      runStatus.value = data.stopped ? 'stopped' : data.status
      running.value = ['pending', 'running', 'executing'].includes(data.status)
      interaction.value = running.value && !data.stopped ? data.interaction || undefined : undefined
      logError.value = ''
    }
  }).catch(() => {
    if (disposed || connection.signal.aborted || execution !== currentExecution.value) return
    logError.value = t('workflowCanvas.logReadFailed')
  }).finally(() => { if (runController === connection) runController = null })
}
const trackExecution = async (data: any) => {
  previewEdges.value = []
  runController?.abort()
  interaction.value = undefined
  currentExecution.value = data.execution_id || null
  runStatus.value = data.status
  logNodeId.value = ''
  logsOpen.value = true
  nestedRunStepId.value = ''; nestedRunDismissed.value = false
  nodeResults.value = {}
  runLogs.value = []; logCursor.value = 0; logError.value = ''; errors.value = []
  runStartedAt.value = null; runDuration.value = null
  if (currentExecution.value) {
    running.value = true; followRun(currentExecution.value)
    await nextTick(); graphRef.value?.readable?.()
  }
}
function checkFrames() {
  const empty = [...tree.value.nodes.values()].find(n => n.child && !n.child.steps.length)
  if (!empty) return true
  errors.value = [t('workflowCanvas.frames.empty', { name: empty.node.title })]
  chooseFrame(empty.id)
  return false
}
const run = () => {
  if (locked.value || nestedCanvases.value.length || inputOpen.value) return
  appearanceOpen.value = false
  if (!isTauri() && containsDesktopTool(draft.value.steps, tools.value)) { requireDesktop(); return }
  if (usesBrowser.value && !draft.value.settings.local_browser_device) draft.value.settings.local_browser_device = browserDeviceId()
  if (otherBrowserDevice.value) { browserOpen.value = true; return }
  if (!checkConfiguration() || !checkFrames()) return
  if (!draft.value.name.trim()) { errors.value = [t('workflowEditor.namePlaceholder')]; return }
  errors.value = []
  triggerOutcome.value = null
  if (triggerItems.value.some(item => ['email', 'schedule'].includes(item.trigger_type))) inputOpen.value = true
  else void submitRun()
}
const submitRun = async (event?: Record<string, any>) => {
  if (locked.value || nestedCanvases.value.length || (event && !inputOpen.value)) return
  const id = draft.value.workflow_id
  // An unchanged task uses its existing execution route, including inventory delivery.
  const useStored = !!id && !event && (!dirty.value || draft.value.inventory_enabled)
  if (useStored && dirty.value && !await save()) return
  mutating.value = true; errors.value = []; triggerOutcome.value = null
  try {
    if (usesBrowser.value && !await browserReady()) return
    const response: any = useStored
      ? await workflowApi.executeWorkflow(id!, {})
      : await authoringApi.run(clone(draft.value), event)
    if (disposed) return
    if (response.code !== 0) { errors.value = [response.message || t('workflowTriggerInput.failed')]; return }
    const data = response.data
    if (['invalid', 'not_triggered'].includes(data.status)) {
      runController?.abort()
      currentExecution.value = null
      runLogs.value = []; nodeResults.value = {}; previewEdges.value = []; runStatus.value = ''
      runStartedAt.value = null; runDuration.value = null; logNodeId.value = ''
      triggerOutcome.value = data
      if (!inputOpen.value) errors.value = data.errors || [t('workflowTriggerInput.failed')]
      return
    }
    if (data.created) {
      draft.value.workflow_id = data.workflow_id
      draft.value.updated_at = data.updated_at
      const triggers = clone(triggersOf(draft.value))
      if (triggers.length) {
        draft.value.triggers = []
        draft.value.settings.workflow_triggers = { managed: true, dirty: true, expected: {},
          items: triggers.map((item, index) => ({ ...item, id: `draft_trigger_${index + 1}` })) }
      } else initial.value = JSON.stringify(draft.value)
    }
    inputOpen.value = false
    await trackExecution(data)
  } catch (error) { reportError(error) } finally { mutating.value = false }
}
const stopRun = async () => {
  if (!currentExecution.value) return
  try {
    const response: any = await api.post(`/ai/workflows/runs/${currentExecution.value}/stop`)
    if (response.code === 0) {
      interaction.value = undefined
      running.value = false; runStatus.value = response.data?.stopped === false ? response.data.status : 'stopped'
    }
  } catch (error) { reportError(error) }
}
const sendMessage = async () => {
  const message = prompt.value.trim()
  if (!message || locked.value) return
  if (!agentReady.value) { errors.value = [t('workflowCanvas.agentUnavailable')]; return }
  if (!checkConfiguration()) return
  const before = JSON.stringify(draft.value)
  const history = messages.value.slice(-20).map(({ role, text }) => ({ role, text }))
  messages.value.push({ role: 'user', text: message, created_at_ms: Date.now() },
    { role: 'assistant', text: '', created_at_ms: Date.now() + 1 })
  const reply = messages.value[messages.value.length - 1]
  prompt.value = ''; busy.value = true; errors.value = []
  controller = new AbortController()
  let changed = false
  let stopped = false
  let failed = false
  try {
    const selected = selectedId.value ? `\n当前选中节点或连线：${selectedId.value}` : ''
    await streamChat(clone(draft.value), message + selected, history, controller.signal, event => {
      if (event.type === 'text') reply.text += event.text
      if (event.type === 'activity') {
        const id = event.id || event.tool
        const activities = reply.tools ||= []
        const previous = activities.find(tool => tool.id === id)
        const update = { id, tool: event.tool, status: event.status || 'running', error: event.error }
        if (previous) Object.assign(previous, update)
        else activities.push(update)
      }
      if (event.type === 'draft') {
        if (!changed) checkpoint(before)
        changed = true; draft.value = normalizeDraft(event.draft)
      }
      if (event.type === 'preview') applyPreview(event.result)
      if (event.type === 'error') { failed = true; errors.value = [event.message] }
    })
  } catch (error: any) {
    stopped = error.name === 'AbortError'
    if (!stopped) { failed = true; reportError(error) }
  } finally {
    busy.value = false; controller = null
    for (const tool of reply.tools || []) {
      if (tool.status === 'running') tool.status = stopped ? 'stopped' : failed ? 'failed' : 'completed'
    }
    if (!reply.text) reply.text = t(stopped ? 'workflowCanvas.stopped' : failed ? 'workflowCanvas.assistantFailed' :
      changed ? 'workflowCanvas.assistantUpdated' : 'workflowCanvas.assistantUnchanged')
    draft.value.settings.workflow_assistant = {
      ...draft.value.settings.workflow_assistant, messages: clone(messages.value.slice(-40))
    }
    if (changed) {
      const previous = graphOf(JSON.parse(before))
      const current = graphOf(draft.value)
      if (JSON.stringify(previous.edges) !== JSON.stringify(current.edges)) {
        arrange(draft.value)
        await nextTick(); graphRef.value?.readable?.()
      }
    }
    if (props.autoSave && changed && !failed && !stopped && draft.value.steps.length) {
      if (triggersOf(draft.value).length) {
        const previous = new Map(triggersOf(JSON.parse(before)).map(item => [item.id, item.is_enabled]))
        for (const trigger of managedTriggers(draft.value).items) trigger.is_enabled = previous.get(trigger.id) ?? false
      }
      await save()
    }
  }
}
const onPromptEnter = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  sendMessage()
}
function loadTemplate(template: TaskTemplate) {
  if (locked.value || !checkConfiguration()) return
  endVisual()
  if (!previousCanvas.value) previousCanvas.value = {
    draft: draft.value, initial: initial.value, undo: undoStack.value, redo: redoStack.value, messages: messages.value
  }
  resetWorkspace()
  draft.value = templateDraft(template, t)
  if (isTauri() && containsDesktopTool(draft.value.steps, tools.value)) draft.value.settings.local_browser_device = browserDeviceId()
  initial.value = JSON.stringify(normalizeDraft())
  undoStack.value = []
  redoStack.value = []
  messages.value = []
  historicalMessageCount.value = 0
  void nextTick(() => graphRef.value?.fit?.())
}
function resetWorkspace() {
  controller?.abort()
  runController?.abort()
  currentExecution.value = null
  inputOpen.value = false; triggerOutcome.value = null
  running.value = false
  interaction.value = undefined
  nodeResults.value = {}
  runLogs.value = []
  previewEdges.value = []
  runStatus.value = ''
  nestedRunStepId.value = ''; nestedRunDismissed.value = false
  errors.value = []
  selectObject('', '')
}
const close = () => {
  if (nestedCanvases.value.length) { restoreParentCanvas(false); return }
  if (previousCanvas.value && locked.value && !running.value) return
  const old = previousCanvas.value
  if (old) {
    resetWorkspace()
    draft.value = old.draft
    initial.value = old.initial
    undoStack.value = old.undo
    redoStack.value = old.redo
    messages.value = old.messages
    historicalMessageCount.value = messages.value.length
    previousCanvas.value = undefined
    void nextTick(() => graphRef.value?.readable?.())
    return
  }
  controller?.abort(); runController?.abort(); emit('close')
}
const toggleFullscreen = async () => {
  try {
    if (document.fullscreenElement === editorRoot.value) await document.exitFullscreen()
    else await editorRoot.value?.requestFullscreen()
  } catch (error) { reportError(error) }
}
const onFullscreenChange = () => { isFullscreen.value = document.fullscreenElement === editorRoot.value }
const onResize = async () => {
  await nextTick()
  if (assistantPosition.value) assistantPosition.value = boundedAssistantPosition(assistantPosition.value.x, assistantPosition.value.y)
}
watch(() => props.workflow, value => {
  if (!busy.value) {
    if (value?.workflow_id !== draft.value.workflow_id) {
      previousCanvas.value = undefined
      nestedCanvases.value = []; nestedRunStepId.value = ''
      inputOpen.value = false; triggerOutcome.value = null
      interaction.value = undefined
      runController?.abort(); runController = null; currentExecution.value = null; running.value = false
      nodeResults.value = {}; runLogs.value = []; runStatus.value = ''; logError.value = ''
      logNodeId.value = ''
      runStartedAt.value = null; runDuration.value = null; logCursor.value = 0
    }
    draft.value = normalizeDraft(value || {}); initial.value = JSON.stringify(draft.value)
    undoStack.value = []; redoStack.value = []
    selectedKind.value = ''; selectedId.value = ''; appearanceOpen.value = false
    messages.value = clone(draft.value.settings.workflow_assistant?.messages || [])
    historicalMessageCount.value = messages.value.length
  }
})
watch(selectedObject, value => {
  if (selectedId.value && !value) {
    selectedKind.value = ''; selectedId.value = ''; appearanceOpen.value = false
  }
})
watch(() => tree.value.nodes.has(logNodeId.value), exists => { if (logNodeId.value && !exists) logNodeId.value = '' })
watch(draft, () => {
  configEdits.value = {}; configErrors.value = {}
  triggerEdits.value = {}; triggerErrors.value = {}
})
watch(messages, async () => {
  await nextTick()
  if (chatScroll.value) chatScroll.value.scrollTop = chatScroll.value.scrollHeight
}, { deep: true })
onMounted(async () => {
  void detectBrowser()
  clockTimer = setInterval(() => { if (running.value) clock.value = Date.now() }, 250)
  window.addEventListener('resize', onResize)
  fullscreenAvailable.value = !!document.fullscreenEnabled && !!editorRoot.value?.requestFullscreen
  document.addEventListener('fullscreenchange', onFullscreenChange)
  messages.value = clone(draft.value.settings.workflow_assistant?.messages || [])
  historicalMessageCount.value = messages.value.length
  if (props.initialPreset) choosePreset(props.initialPreset)
  const loadingTools = ref(true)
  if (props.unified) {
    unregisterAssistant = registerWorkflowAssistant({
      name: computed(() => draft.value.name), messages, blankCanvas, paletteRight, loadingTools, ready: agentReady, errors, busy: locked,
      propertiesSide: computed(() => !appearanceOpen.value ? '' : panelLeft.value ? 'left' : 'right'),
      submit: async (message: string) => { prompt.value = message; await sendMessage() },
      stop: () => controller?.abort(),
    })
  }
  try {
    const response: any = await authoringApi.catalog()
    if (response.code === 0) {
      tools.value = response.data.tools; agentReady.value = response.data.agent_ready
    }
  } catch (error) { reportError(error) } finally { loadingTools.value = false }
  if (props.unified && !disposed && props.initialPrompt) {
    assistantVisible.value = true
    prompt.value = props.initialPrompt
    await sendMessage()
  }
})
onBeforeUnmount(() => {
  unregisterAssistant?.()
  clearInterval(clockTimer)
  disposed = true; controller?.abort(); runController?.abort(); stopAssistantDrag()
  window.removeEventListener('resize', onResize)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
})
</script>

<style scoped>
.canvas-button { display: inline-flex; align-items: center; justify-content: center; height: 28px; padding: 0 10px; border: 1px solid #e2e8f0; border-radius: 6px; color: #475569; font-size: 12px; font-weight: 500; white-space: nowrap; transition: background-color .15s, color .15s, border-color .15s; }
.canvas-button > svg { display: none; width: 17px; height: 17px; stroke-width: 1.8; }
.canvas-button:hover:not(:disabled) { background-color: #f0fdf4; border-color: #bbf7d0; color: #15803d; }
.canvas-button.bg-primary-600 { border-color: #16a34a; background-color: #16a34a; color: white; }
.canvas-button.bg-primary-600:hover:not(:disabled) { border-color: #15803d; background-color: #15803d; color: white; }
.canvas-button-danger { color: #dc2626; }
.canvas-button-danger:hover:not(:disabled) { border-color: #fecaca; background-color: #fef2f2; color: #dc2626; }
.canvas-icon-button { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; width: 32px; height: 32px; border: 0; border-radius: 8px; background: transparent; color: #64748b; transition: background-color .15s, color .15s; }
.canvas-icon-button > svg { width: 18px; height: 18px; stroke-width: 1.75; }
.canvas-icon-button:hover:not(:disabled), .canvas-icon-button[aria-pressed="true"] { background-color: #f0fdf4; color: #16a34a; }
.canvas-icon-button.canvas-remove-button:hover:not(:disabled) { background: #fef2f2; color: #dc2626; }
.canvas-close-button { width: 28px; height: 28px; }
.canvas-icon-button.canvas-back-button { width: 28px; height: 28px; }
.canvas-icon-button.canvas-panel-button { width: 28px; height: 28px; border-radius: 50%; background: #f8fafc; }
.canvas-icon-button.canvas-panel-button:hover { background: #f0fdf4; color: #16a34a; }
.canvas-button:disabled, .canvas-icon-button:disabled { opacity: .35; cursor: not-allowed; }
.canvas-tool-divider { width: 1px; height: 18px; margin: 0 2px; background: #e5e7eb; }
.canvas-zoom-button { min-width: 46px; height: 32px; padding: 0 3px; border-radius: 8px; color: #64748b; font-size: 11px; font-variant-numeric: tabular-nums; }
.canvas-zoom-button:hover { background: #f0fdf4; color: #16a34a; }
.canvas-tip { position: relative; display: inline-flex; flex: 0 0 auto; }
.canvas-tip-label { position: absolute; z-index: 50; bottom: calc(100% + 8px); left: 50%; transform: translateX(-50%); border-radius: 6px; padding: 5px 8px; background: #334155; color: white; font-size: 12px; font-weight: 400; line-height: 18px; white-space: nowrap; pointer-events: none; opacity: 0; visibility: hidden; transition: opacity .12s; }
.canvas-tip:hover > .canvas-tip-label, .canvas-tip:focus-within > .canvas-tip-label { opacity: 1; visibility: visible; }
.canvas-tip-below > .canvas-tip-label { top: calc(100% + 8px); bottom: auto; }
.canvas-tip-start > .canvas-tip-label { left: 0; transform: none; }
.canvas-tip-end > .canvas-tip-label { right: 0; left: auto; transform: none; }
.canvas-panel { border: 1px solid #e5e7eb; border-radius: 16px; background: white; box-shadow: 0 12px 40px #0f172a0d, 0 2px 8px #0f172a05; }
.appearance-panel { width: 296px; max-width: calc(100% - 32px); max-height: calc(100% - 112px); }
.appearance-panel.has-configuration { width: 336px; }
.assistant-panel { width: 380px; height: 520px; max-width: calc(100% - 32px); max-height: calc(100% - 32px); }
.assistant-handle { user-select: none; }
@media (max-width: 959px) {
  .appearance-panel { top: 56px; max-height: calc(100% - 152px); }
}
@media (max-width: 760px) {
  .canvas-button { padding: 0 6px; }
  .assistant-launcher { bottom: 84px; }
  .assistant-panel { width: calc(100% - 32px); }
}
@media (max-width: 639px) {
  .canvas-button { width: 32px; height: 32px; padding: 0; }
  .canvas-button > svg { display: block; }
  .canvas-button > span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
</style>
