<template>
  <div ref="editorRoot" :style="{ zIndex: testingOpen ? 4000 : undefined }" class="workflow-editor fixed inset-0 z-[3000] flex flex-col bg-white" role="dialog" aria-modal="true" :aria-label="t('workflowCanvas.title')">
    <header class="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-gray-200 px-5">
      <div class="flex min-w-0 items-center gap-3">
        <span class="canvas-tip canvas-tip-below canvas-tip-start">
          <button type="button" class="canvas-icon-button canvas-back-button" :aria-label="t('workflowCanvas.back')" @click="close"><ArrowLeftIcon /></button>
          <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.back') }}</span>
        </span>
        <input v-model="draft.name" :aria-label="t('workflowEditor.name')" :placeholder="t('workflowEditor.name')"
               class="min-w-0 max-w-xs border-0 bg-transparent text-sm font-semibold outline-none" :disabled="locked" @focus="beginVisual" @blur="endVisual" />
        <span v-if="dirty" class="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" :aria-label="t('workflowCanvas.unsaved')" />
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <button v-if="isTauri()" type="button" class="canvas-button" :disabled="locked" @click="directoriesOpen = true">{{ t('workflowCanvas.localDirectories') }}</button>
        <button type="button" class="canvas-button lg:hidden" :aria-expanded="paletteOpen" @click="paletteOpen = !paletteOpen">{{ t('workflowCanvas.tools') }}</button>
        <button type="button" class="canvas-button" :disabled="locked" @click="testingOpen = true">{{ t('workflowTest.title') }}</button>
        <button v-if="running" type="button" class="canvas-button canvas-button-danger" @click="stopRun">{{ t('workflowCanvas.stop') }}</button>
        <button v-else type="button" class="canvas-button" :disabled="locked" @click="run">{{ t('workflowCanvas.run') }}</button>
        <button v-if="!draft.inventory_enabled" type="button" class="canvas-button" :aria-label="t('workflowList.export')" :disabled="locked"
                :aria-busy="exporting" @click="exportWorkflow">{{ t('workflowCanvas.export') }}</button>
        <button type="button" class="canvas-button bg-primary-600 text-white hover:bg-primary-700" :disabled="locked" @click="save">
          {{ saving ? t('workflowEditor.saving') : t('workflowCanvas.save') }}
        </button>
        <span class="canvas-tip canvas-tip-below canvas-tip-end ml-1">
          <button type="button" class="canvas-icon-button canvas-close-button" :aria-label="t('common.close')" @click="close"><XMarkIcon class="h-[18px] w-[18px]" /></button>
          <span class="canvas-tip-label" role="tooltip">{{ t('common.close') }}</span>
        </span>
      </div>
    </header>
    <WorkflowTest v-if="testingOpen" :draft="draft" @close="testingOpen = false" @result="applyPreview" />
    <LocalDirectories v-if="directoriesOpen" @close="directoriesOpen = false" />
    <div ref="workspaceArea" class="relative flex min-h-0 flex-1">
      <aside class="workflow-palette hidden shrink-0 flex-col border-r border-gray-200 bg-white lg:flex" :class="{ 'palette-open': paletteOpen }">
        <div class="flex items-center justify-between px-4 pb-2 pt-5">
          <span class="text-sm font-semibold text-gray-900">{{ t('workflowCanvas.library') }}</span>
          <span class="canvas-tip canvas-tip-below canvas-tip-end palette-close">
            <button type="button" class="canvas-icon-button canvas-panel-button" :aria-label="t('common.close')" @click="paletteOpen = false"><XMarkIcon class="h-4 w-4" /></button>
            <span class="canvas-tip-label" role="tooltip">{{ t('common.close') }}</span>
          </span>
        </div>
        <div class="flex gap-1 border-b border-gray-100 px-3 pb-3 pt-1">
          <button v-for="tab in ['tools', 'platformCapabilities', 'triggers']" :key="tab" type="button" class="flex-1 rounded-md py-2 text-xs font-medium"
                  :class="paletteTab === tab ? 'bg-primary-50 text-primary-700' : 'text-gray-500'" @click="paletteTab = tab">
            {{ t(`workflowCanvas.${tab}`) }}
          </button>
        </div>
        <div class="relative px-4 py-3">
          <MagnifyingGlassIcon class="pointer-events-none absolute left-7 top-[23px] h-3.5 w-3.5 text-gray-400" />
          <input v-model="search" class="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-xs outline-none focus:border-primary-400"
                 :placeholder="t('workflowCanvas.search')" :aria-label="t('workflowCanvas.search')" />
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-5">
          <section v-for="group in paletteGroups" :key="group.id" class="palette-category mb-3" :data-category="group.id">
            <button type="button" class="mb-1.5 flex w-full items-center gap-2 py-1.5 text-left text-xs font-medium text-gray-700"
                    :aria-expanded="!!search || !collapsedCategories.has(group.id)" @click="toggleCategory(group.id)">
              <ChevronDownIcon class="h-3.5 w-3.5 text-gray-400 transition-transform" :class="{ '-rotate-90': !search && collapsedCategories.has(group.id) }" />
              <span>{{ t(`workflowCanvas.category_${group.id}`) }}</span>
              <span class="ml-auto text-[11px] font-normal text-gray-400">{{ group.items.length }}</span>
            </button>
            <div v-show="search || !collapsedCategories.has(group.id)" class="palette-grid grid grid-cols-2 gap-2">
              <button v-for="item in group.items" :key="item.name || item.id" type="button"
                      class="palette-tile flex min-w-0 items-center gap-2 rounded-lg border border-gray-200 bg-white p-2 text-left transition-colors disabled:opacity-50"
                      :class="desktopUnavailable(item) ? 'palette-tile-unavailable cursor-not-allowed opacity-50' : 'hover:border-primary-300 hover:bg-primary-50'"
                      :aria-disabled="locked || desktopUnavailable(item)" :draggable="!locked && !desktopUnavailable(item)"
                      :disabled="locked" @click="insertItem(item)" @dragstart="dragItem($event, item)">
                <span class="grid h-6 w-6 shrink-0 place-items-center rounded-md" :class="desktopUnavailable(item) ? 'bg-gray-100 text-gray-400' : group.tone"><component :is="group.icon" class="h-3.5 w-3.5" /></span>
                <span class="min-w-0 line-clamp-2 text-[11px] leading-4" :class="desktopUnavailable(item) ? 'text-gray-400' : 'text-gray-700'">{{ item.title }}</span>
              </button>
            </div>
          </section>
          <p v-if="!paletteGroups.length" class="py-4 text-center text-xs text-gray-400">{{ t('workflowCanvas.empty') }}</p>
        </div>
      </aside>
      <main ref="canvasArea" tabindex="0" class="relative min-w-0 flex-1 overflow-hidden outline-none" @dragover.prevent @drop.prevent="dropItem" @keydown="onCanvasKeydown">
        <WorkflowGraph ref="graphRef" :draft="draft" :tools="tools" :selected-id="selectedId" :disabled="locked" :results="graphResults" :active-edges="testEdges" :log-counts="logCounts" :now="serverNow"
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
        <div v-if="runStatus" role="status" class="canvas-run-status absolute bottom-20 left-1/2 z-10 -translate-x-1/2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600">
          <span :class="runStatus === 'failed' ? 'text-red-600' : ['completed', 'success'].includes(runStatus) ? 'text-green-600' : ''">{{ t(`workflowCanvas.status_${runStatus}`) }}</span>
          <span v-if="totalDuration != null" class="ml-2 font-mono tabular-nums">{{ formatDuration(totalDuration) }}</span>
          <span v-if="logError" class="ml-2 text-amber-600">{{ logError }}</span>
        </div>
        <section v-if="appearanceOpen" class="appearance-panel canvas-panel absolute right-4 top-4 z-20 overflow-y-auto p-4" :class="{ 'has-configuration': selectedStep || triggerSelected }"
                 :aria-label="appearanceTitle">
          <div class="mb-4 flex items-center justify-between gap-3">
            <span class="truncate text-xs font-semibold text-gray-700">{{ inspectionTab === 'logs' ? selectedObject?.title : appearanceTitle }}</span>
            <span class="canvas-tip canvas-tip-below canvas-tip-end">
              <button type="button" class="canvas-icon-button canvas-panel-button" :aria-label="t('workflowCanvas.closeAppearance')" @click="closeAppearance"><XMarkIcon class="h-4 w-4" /></button>
              <span class="canvas-tip-label" role="tooltip">{{ t('workflowCanvas.closeAppearance') }}</span>
            </span>
          </div>
          <div v-if="canInspectRun" class="mb-4 flex gap-1 border-b border-gray-100 pb-2" role="tablist">
            <button v-for="tab in ['logs', 'config']" :key="tab" type="button" role="tab"
                    :aria-selected="inspectionTab === tab" class="rounded-md px-3 py-1.5 text-xs"
                    :class="inspectionTab === tab ? 'bg-primary-50 text-primary-700' : 'text-gray-500'" @click="inspectionTab = tab">
              {{ t(tab === 'logs' ? 'workflowCanvas.logMessage' : 'workflowCanvas.parameters') }}
            </button>
          </div>
          <WorkflowRunLog v-if="canInspectRun && inspectionTab === 'logs'" :key="selectedId" :logs="selectedLogs"
                          :status="selectedRun?.status || ''" :duration="elapsed(selectedRun, serverNow)" :error="logError" />
          <template v-else>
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
          <WorkflowNodeConfig v-if="selectedStep" :step="selectedStep" :tool="selectedTool" :disabled="locked"
                              :edits="configEdits[selectedStep.step_id] || {}" :errors="configErrors[selectedStep.step_id] || {}"
                              @begin="beginVisual" @end="endVisual" @edit="updateConfiguration" />
          <label v-if="selectedStep" class="mt-4 flex items-center gap-3 text-xs text-gray-500">
            <span>{{ t('workflowCanvas.branch_failure') }}</span>
            <input type="checkbox"
                   :checked="selectedObject?.failure_output || graphOf(draft).edges.some(edge => edge.source === selectedId && edge.branch === 'failure')"
                   :disabled="locked || graphOf(draft).edges.some(edge => edge.source === selectedId && edge.branch === 'failure')"
                   @change="setAppearance('failure_output', ($event.target as HTMLInputElement).checked)" />
          </label>
          <WorkflowTriggers v-if="triggerSelected" :items="triggerItems" :disabled="locked" :edits="triggerEdits" :errors="triggerErrors"
                            @add="addTrigger" @remove="removeTrigger" @change="updateTrigger" @structured="updateTriggerStructured"
                            @begin="beginVisual" @end="endVisual" />
          </template>
        </section>
      </main>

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
import { useI18n } from 'vue-i18n'
import {
  ArrowsPointingInIcon, ArrowsPointingOutIcon,
  ArrowLeftIcon, ArrowsRightLeftIcon, ArrowUturnLeftIcon, ArrowUturnRightIcon, BoltIcon, ChevronDownIcon, ClockIcon,
  ArrowPathIcon, BellIcon, CheckIcon, EnvelopeIcon, GlobeAltIcon, MagnifyingGlassIcon, MinusIcon, PlusIcon, SparklesIcon,
  Squares2X2Icon, TrashIcon, VariableIcon, ViewfinderCircleIcon, WrenchScrewdriverIcon, XCircleIcon, XMarkIcon
} from '@heroicons/vue/24/outline'
import { workflowApi } from '@/api/workflow'
import { showMessage } from '@/utils/message'
import api from '@/services/api'
import { isTauri } from '@/services/clientPlatform'
import LocalDirectories from './LocalDirectories.vue'
import WorkflowGraph from './WorkflowGraph.vue'
import WorkflowNodeConfig from './WorkflowNodeConfig.vue'
import WorkflowTriggers from './WorkflowTriggers.vue'
import WorkflowRunLog from './WorkflowRunLog.vue'
import { elapsed, formatDuration, type NodeRun, type RunLog } from './execution'
import { authoringApi, streamChat, streamRun } from './api'
import { arrange, clone, findInsertionPosition, graphOf, normalizeDraft, savePayload, type Draft } from './model'
import { fieldId, fieldValue, findActionTool, parseField, type ConfigField } from './configuration'
import { addDraftTrigger, managedTriggers, removeDraftTrigger, scheduleOf, triggersOf, triggerTypes, updateDraftTrigger, type WorkflowTrigger } from './triggers'
import { containsDesktopTool, desktopOnly } from './availability'
import WorkflowTest from './WorkflowTest.vue'
import { assistantVisible, registerWorkflowAssistant } from '@/services/unifiedAssistant'

const props = defineProps<{ workflow?: Record<string, any> | null; unified?: boolean; initialPrompt?: string; autoSave?: boolean }>()
const emit = defineEmits<{ close: []; saved: [workflow: Draft] }>()
type ToolActivity = { id: string; tool: string; status: 'running' | 'completed' | 'failed' | 'stopped'; error?: string }
type ChatMessage = { role: string; text: string; tools?: ToolActivity[]; created_at_ms?: number }
const { t, te } = useI18n()
const draft = ref<Draft>(normalizeDraft(props.workflow || {}))
const initial = ref(JSON.stringify(draft.value))
const tools = ref<any[]>([])
const agentReady = ref(false)
const paletteTab = ref('tools')
const paletteOpen = ref(false)
const directoriesOpen = ref(false)
const testingOpen = ref(false)
const testEdges = ref<string[]>([])
const collapsedCategories = ref(new Set<string>())
const appearanceOpen = ref(false)
const aiOpen = ref(false)
const assistantDragging = ref(false)
const assistantPosition = ref<{ x: number; y: number } | null>(null)
const search = ref('')
const selectedKind = ref('')
const selectedId = ref('')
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
const inspectionTab = ref('config')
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
let visualBefore = ''
let controller: AbortController | null = null
let runController: AbortController | null = null
let clockTimer: ReturnType<typeof setInterval> | undefined
let disposed = false
let stopAssistantDrag = () => {}
let unregisterAssistant: (() => void) | undefined

const selectedObject = computed<any>(() => selectedKind.value === 'node'
  ? graphOf(draft.value).nodes.find(node => node.id === selectedId.value)
  : selectedKind.value === 'edge' ? graphOf(draft.value).edges.find(edge => edge.id === selectedId.value)
  : selectedKind.value === 'group' ? graphOf(draft.value).groups?.find(group => group.id === selectedId.value) : null)
const selectedStep = computed(() => selectedKind.value === 'node' && selectedObject.value?.kind === 'action'
  ? draft.value.steps.find(step => step.step_id === selectedObject.value.step_id) : undefined)
const selectedRun = computed(() => graphResults.value[selectedId.value])
const canInspectRun = computed(() => selectedKind.value === 'node' &&
  (!!selectedRun.value || !!logCounts.value[selectedId.value]))
const selectedLogs = computed(() => runLogs.value.filter(log =>
  selectedObject.value?.kind === 'action' ? log.node_id === selectedId.value : !log.node_id))
const selectedTool = computed(() => findActionTool(selectedStep.value, tools.value))
const triggerSelected = computed(() => selectedKind.value === 'node' && selectedObject.value?.kind === 'start')
const triggerItems = computed(() => triggersOf(draft.value))
const triggerPalette = computed(() => triggerTypes.map(kind => ({
  name: `trigger:${kind}`, title: t(`workflowCanvas.trigger_${kind}`), trigger_type: kind
})))
const canRemoveSelection = computed(() => !!selectedObject.value &&
  (selectedKind.value === 'edge' || selectedKind.value === 'node' && selectedObject.value.kind === 'action'))
const appearanceName = computed(() => selectedObject.value?.title ?? draft.value.name)
const appearanceTitle = computed(() => t(`workflowCanvas.${triggerSelected.value ? 'triggers' : selectedKind.value === 'node' ? 'nodeAppearance'
  : selectedKind.value === 'edge' ? 'edgeAppearance' : selectedKind.value === 'group' ? 'groupAppearance' : 'workflowAppearance'}`))
const toolSource = (item: any) => item.source || (/^(mail:|platform:)/.test(item.plugin_id || '') ? 'platform' : 'builtin')
const desktopUnavailable = (item: any) => !isTauri() && desktopOnly(item)
const requireDesktop = () => showMessage(t('workflowCanvas.desktopRequired'), 'info')
const paletteItems = computed(() => (paletteTab.value === 'triggers' ? triggerPalette.value : tools.value.filter(item =>
  item.workflow_visible !== false && toolSource(item) === (paletteTab.value === 'platformCapabilities' ? 'platform' : 'builtin')))
  .filter(item => item.title.toLowerCase().includes(search.value.toLowerCase())))
const categoryDefinitions = [
  { id: 'triggers', icon: BoltIcon, tone: 'bg-amber-50 text-amber-600' },
  { id: 'mail', icon: EnvelopeIcon, tone: 'bg-emerald-50 text-emerald-600' },
  { id: 'receiving', icon: EnvelopeIcon, tone: 'bg-violet-50 text-violet-600' },
  { id: 'notification', icon: BellIcon, tone: 'bg-cyan-50 text-cyan-600' },
  { id: 'platform', icon: GlobeAltIcon, tone: 'bg-cyan-50 text-cyan-600' },
  { id: 'orchestration', icon: ArrowsRightLeftIcon, tone: 'bg-amber-50 text-amber-600' },
  { id: 'logic', icon: ArrowsRightLeftIcon, tone: 'bg-amber-50 text-amber-600' },
  { id: 'data', icon: Squares2X2Icon, tone: 'bg-indigo-50 text-indigo-600' },
  { id: 'file', icon: Squares2X2Icon, tone: 'bg-indigo-50 text-indigo-600' },
  { id: 'model', icon: SparklesIcon, tone: 'bg-violet-50 text-violet-600' },
  { id: 'network', icon: GlobeAltIcon, tone: 'bg-cyan-50 text-cyan-600' },
  { id: 'browser', icon: GlobeAltIcon, tone: 'bg-blue-50 text-blue-600' },
  { id: 'variable', icon: VariableIcon, tone: 'bg-violet-50 text-violet-600' },
  { id: 'utility', icon: ClockIcon, tone: 'bg-slate-100 text-slate-600' }
]
const itemCategory = (item: any) => {
  if (paletteTab.value === 'triggers') return 'triggers'
  const plugin = item.plugin_id || ''
  if (item.source === 'builtin' && categoryDefinitions.some(group => group.id === item.category)) return item.category
  if (plugin.startsWith('platform:')) return categoryDefinitions.some(group => group.id === item.category) ? item.category : 'platform'
  if (item.category === 'receiving') return 'receiving'
  if (plugin.startsWith('browser:') || plugin.includes('web_crawler')) return 'browser'
  if (plugin.includes('email') || item.category === 'email') return 'mail'
  if (['condition', 'delay'].includes(item.action)) return 'logic'
  return categoryDefinitions.some(group => group.id === item.category) ? item.category : 'utility'
}
const paletteGroups = computed(() => categoryDefinitions.map(group => ({
  ...group, items: paletteItems.value.filter(item => itemCategory(item) === group.id)
})).filter(group => group.items.length))
const toggleCategory = (id: string) => {
  if (collapsedCategories.value.has(id)) collapsedCategories.value.delete(id)
  else collapsedCategories.value.add(id)
}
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
const updateConfiguration = (field: ConfigField, raw: string) => {
  const step = selectedStep.value
  if (!step || locked.value) return
  const id = step.step_id, key = fieldId(field)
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
  const target = field.scope === 'parameters' ? (step.parameters ||= {}) : step
  if (result.value === undefined) delete target[field.key]
  else target[field.key] = clone(result.value)
}
const checkConfiguration = () => {
  endVisual()
  const invalidTrigger = triggerItems.value.find(item => Object.keys(triggerErrors.value[String(item.id)] || {}).length)
  if (invalidTrigger) {
    selectStart()
    errors.value = Object.values(triggerErrors.value[String(invalidTrigger.id)]).map(key => `${invalidTrigger.name}: ${t(key)}`)
    return false
  }
  const invalid = draft.value.steps.find(step => Object.keys(configErrors.value[step.step_id] || {}).length)
  if (!invalid) return true
  const node = graphOf(draft.value).nodes.find(node => node.step_id === invalid.step_id)
  if (node) selectObject('node', node.id)
  errors.value = Object.entries(configErrors.value[invalid.step_id]).map(([key, error]) => {
    const [scope, name] = key.split(':')
    const label = `workflowCanvas.field_${scope === 'step' ? 'step_' : ''}${name}`
    return `${node?.title || invalid.name} · ${te?.(label) ? t(label) : name}: ${t(error === 'invalidJson' ? 'workflowEditor.invalidJson' : `workflowCanvas.${error}`)}`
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
  inspectionTab.value = canInspectRun.value ? 'logs' : 'config'
  appearanceOpen.value = !!id
  canvasArea.value?.focus({ preventScroll: true })
}
const closeAppearance = () => { endVisual(); appearanceOpen.value = false }
const selectStart = () => {
  const start = graphOf(draft.value).nodes.find(node => node.kind === 'start')
  if (start) selectObject('node', start.id)
}
const addTrigger = (kind: string) => {
  if (locked.value || triggerItems.value.length >= 20) return
  endVisual(); checkpoint()
  try {
    addDraftTrigger(draft.value, kind, t(`workflowCanvas.trigger_${kind}`))
    selectStart(); paletteOpen.value = false; errors.value = []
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
const moveNode = (id: string, position: { x: number; y: number }) => {
  const node = graphOf(draft.value).nodes.find(item => item.id === id)
  if (node) { checkpoint(); node.position = position }
}
const undo = () => {
  endVisual()
  if (!undoStack.value.length || locked.value) return
  redoStack.value.push(JSON.stringify(draft.value))
  draft.value = JSON.parse(undoStack.value.pop()!)
}
const redo = () => {
  endVisual()
  if (!redoStack.value.length || locked.value) return
  undoStack.value.push(JSON.stringify(draft.value))
  draft.value = JSON.parse(redoStack.value.pop()!)
}
const autoArrange = async () => {
  endVisual(); checkpoint(); arrange(draft.value); await nextTick(); graphRef.value?.readable?.()
}
const editGraph = async (operations: any[]) => {
  if (locked.value || !checkConfiguration()) return false
  endVisual(); mutating.value = true
  try {
    const before = JSON.stringify(draft.value)
    const response: any = await authoringApi.apply(draft.value, operations)
    if (response.code !== 0) return false
    checkpoint(before); draft.value = normalizeDraft(response.data); errors.value = []
    return true
  } catch (error) { reportError(error); return false } finally { mutating.value = false }
}
const connectNodes = (connection: { source: string; target: string; branch: string }) =>
  editGraph([{ op: 'connect', ...connection }])
const removeSelection = async () => {
  if (!canRemoveSelection.value || locked.value) return
  const id = selectedId.value
  const operation = selectedKind.value === 'edge'
    ? { op: 'disconnect', edge_id: id }
    : { op: 'remove_node', node_id: id, reconnect: false }
  if (await editGraph([operation]) && selectedId.value === id) {
    selectedKind.value = ''; selectedId.value = ''; appearanceOpen.value = false
  }
}
const onCanvasKeydown = (event: KeyboardEvent) => {
  if (!['Delete', 'Backspace'].includes(event.key) || !canRemoveSelection.value || locked.value || event.defaultPrevented) return
  if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
  event.preventDefault(); removeSelection()
}
const insertItem = async (item: any, position?: { x: number; y: number }) => {
  if (locked.value) return
  if (desktopUnavailable(item)) { requireDesktop(); return }
  if (!checkConfiguration()) return
  if (item.trigger_type) { addTrigger(item.trigger_type); return }
  mutating.value = true
  try {
    const before = JSON.stringify(draft.value)
    const bounds = canvasArea.value?.getBoundingClientRect()
    const center = position || (bounds && graphRef.value?.project?.({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 })) || { x: 400, y: 400 }
    const topLeft = bounds && graphRef.value?.project?.({ x: bounds.left + 16, y: bounds.top + 16 })
    const bottomRight = bounds && graphRef.value?.project?.({ x: bounds.right - 16, y: bounds.bottom - 96 })
    const origin = position ? { x: center.x - 122, y: center.y - 42 } : findInsertionPosition(draft.value, center,
      topLeft && bottomRight ? { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y } : undefined)
    const operations = [{
      op: 'add_action', tool: item.name,
      parameters: Object.fromEntries(Object.entries(item.inputSchema?.properties || {})
        .filter(([, value]: any) => value.default !== undefined).map(([key, value]: any) => [key, value.default]))
    }]
    const response: any = await authoringApi.apply(draft.value, operations, false)
    if (response.code === 0) {
      const existingIds = new Set(graphOf(draft.value).nodes.map(node => node.id))
      checkpoint(before); draft.value = normalizeDraft(response.data)
      const added = graphOf(draft.value).nodes.filter(node => !existingIds.has(node.id))
      added.forEach((node, index) => {
        node.position = { x: origin.x + index * 300, y: origin.y }
      })
      const firstAction = added.find(node => node.kind === 'action')
      if (firstAction) selectObject('node', firstAction.id)
      errors.value = []
      paletteOpen.value = false
    }
  } catch (error) { reportError(error) } finally { mutating.value = false }
}
const dragItem = (event: DragEvent, item: any) => {
  if (locked.value || desktopUnavailable(item)) { event.preventDefault(); return }
  event.dataTransfer?.setData('application/x-workflow-tool', JSON.stringify(item))
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy'
}
const dropItem = (event: DragEvent) => {
  if (locked.value) return
  try {
    const item = JSON.parse(event.dataTransfer?.getData('application/x-workflow-tool') || '{}')
    const actual = [...tools.value, ...triggerPalette.value].find(value => value.name === item.name && item.name || value.id === item.id && item.id)
    if (actual) insertItem(actual, graphRef.value?.project?.({ x: event.clientX, y: event.clientY }))
  } catch { /* unrelated drag */ }
}
const reportError = (error: any) => {
  const message = error?.message || error?.response?.data?.message || t('workflowCanvas.failed')
  errors.value = [String(message)]
}
const save = async (): Promise<boolean> => {
  if (locked.value || !checkConfiguration()) return false
  if (!draft.value.name.trim()) { errors.value = [t('workflowEditor.namePlaceholder')]; return false }
  saving.value = true; errors.value = []
  try {
    const validation: any = await authoringApi.validate(draft.value)
    if (validation.code !== 0) return false
    if (validation.data.errors.length) { errors.value = validation.data.errors; return false }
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
  runController?.abort(); runController = null
  currentExecution.value = null
  running.value = false
  runLogs.value = []; logCursor.value = 0; logError.value = ''
  runStartedAt.value = null; runDuration.value = null
  runStatus.value = result.status === 'invalid' ? 'failed' : result.status === 'not_triggered' ? 'skipped' : result.status
  testEdges.value = result.traversed_edges || []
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
      logError.value = t('workflowCanvas.reconnecting')
      return
    }
    if (event.type === 'run') {
      const data = event.data
      nodeResults.value = data.node_details || Object.fromEntries(Object.entries(data.nodes || {}).map(([id, status]) => [id, { status: String(status) }]))
      const combined = new Map(runLogs.value.map(log => [log.id, log]))
      for (const log of data.logs || []) combined.set(log.id, log)
      runLogs.value = [...combined.values()].sort((a, b) => a.id - b.id)
      logCursor.value = data.last_log_id ?? logCursor.value
      runStartedAt.value = data.started_at ?? null
      runDuration.value = data.duration_ms ?? null
      if (data.server_time) serverOffset.value = data.server_time - Date.now()
      clock.value = Date.now()
      runStatus.value = data.stopped ? 'stopped' : data.status
      running.value = ['pending', 'running', 'executing'].includes(data.status)
      logError.value = ''
    }
  }).catch(() => {
    if (disposed || connection.signal.aborted || execution !== currentExecution.value) return
    logError.value = t('workflowCanvas.logReadFailed')
  }).finally(() => { if (runController === connection) runController = null })
}
const run = async () => {
  testEdges.value = []
  if (locked.value) return
  if (!isTauri() && containsDesktopTool(draft.value.steps, tools.value)) { requireDesktop(); return }
  if (!checkConfiguration()) return
  if ((!draft.value.workflow_id || dirty.value) && !await save()) return
  mutating.value = true
  try {
    const response: any = await workflowApi.executeWorkflow(draft.value.workflow_id, {})
    if (response.code !== 0) return
    runController?.abort()
    currentExecution.value = response.data.execution_id || null
    runStatus.value = response.data.status
    nodeResults.value = {}
    runLogs.value = []; logCursor.value = 0; logError.value = ''; errors.value = []
    runStartedAt.value = null; runDuration.value = null
    if (currentExecution.value) { running.value = true; followRun(currentExecution.value) }
  } catch (error) { reportError(error) } finally { mutating.value = false }
}
const stopRun = async () => {
  if (!currentExecution.value) return
  try {
    const response: any = await api.post(`/ai/workflows/runs/${currentExecution.value}/stop`)
    if (response.code === 0) {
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
const close = () => { controller?.abort(); runController?.abort(); emit('close') }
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
      runController?.abort(); runController = null; currentExecution.value = null; running.value = false
      nodeResults.value = {}; runLogs.value = []; runStatus.value = ''; logError.value = ''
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
watch(draft, () => {
  configEdits.value = {}; configErrors.value = {}
  triggerEdits.value = {}; triggerErrors.value = {}
})
watch(messages, async () => {
  await nextTick()
  if (chatScroll.value) chatScroll.value.scrollTop = chatScroll.value.scrollHeight
}, { deep: true })
onMounted(async () => {
  clockTimer = setInterval(() => { if (running.value) clock.value = Date.now() }, 250)
  window.addEventListener('resize', onResize)
  fullscreenAvailable.value = !!document.fullscreenEnabled && !!editorRoot.value?.requestFullscreen
  document.addEventListener('fullscreenchange', onFullscreenChange)
  messages.value = clone(draft.value.settings.workflow_assistant?.messages || [])
  historicalMessageCount.value = messages.value.length
  try {
    const response: any = await authoringApi.catalog()
    if (response.code === 0) {
      tools.value = response.data.tools; agentReady.value = response.data.agent_ready
    }
  } catch (error) { reportError(error) }
  if (props.unified && !disposed) {
    unregisterAssistant = registerWorkflowAssistant({
      name: computed(() => draft.value.name), messages, busy: locked, ready: agentReady, errors,
      submit: async (message: string) => { prompt.value = message; await sendMessage() },
      stop: () => controller?.abort(),
    })
    if (props.initialPrompt) {
      assistantVisible.value = true
      prompt.value = props.initialPrompt
      await sendMessage()
    }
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
.canvas-button { border: 1px solid #e5e7eb; border-radius: 8px; padding: 7px 11px; color: #475569; font-size: 12px; font-weight: 500; transition: background-color .15s, color .15s, border-color .15s; }
.canvas-button:hover:not(:disabled) { background-color: #f0fdf4; border-color: #bbf7d0; color: #15803d; }
.canvas-button.bg-primary-600 { border-color: #16a34a; background-color: #16a34a; color: white; }
.canvas-button.bg-primary-600:hover:not(:disabled) { border-color: #15803d; background-color: #15803d; color: white; }
.canvas-button-danger { color: #dc2626; }
.canvas-button-danger:hover:not(:disabled) { border-color: #fecaca; background-color: #fef2f2; color: #dc2626; }
.canvas-icon-button { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; width: 32px; height: 32px; border: 0; border-radius: 8px; background: transparent; color: #64748b; transition: background-color .15s, color .15s; }
.canvas-icon-button > svg { width: 18px; height: 18px; stroke-width: 1.75; }
.canvas-icon-button:hover:not(:disabled), .canvas-icon-button[aria-pressed="true"] { background-color: #f0fdf4; color: #16a34a; }
.canvas-icon-button.canvas-remove-button:hover:not(:disabled) { background: #fef2f2; color: #dc2626; }
.canvas-close-button { width: 34px; height: 34px; border: 1px solid #f1f5f9; border-radius: 50%; background: #f8fafc; }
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
.workflow-palette { width: 256px; }
.palette-tile { min-height: 52px; }
.canvas-panel { border: 1px solid #e5e7eb; border-radius: 16px; background: white; box-shadow: 0 12px 40px #0f172a0d, 0 2px 8px #0f172a05; }
.appearance-panel { width: 296px; max-width: calc(100% - 32px); max-height: calc(100% - 96px); }
.appearance-panel.has-configuration { width: 336px; }
.assistant-panel { width: 380px; height: 520px; max-width: calc(100% - 32px); max-height: calc(100% - 32px); }
.assistant-handle { user-select: none; }
@media (min-width: 1024px) { .palette-close { display: none; } }
@media (max-width: 1023px) { .workflow-palette.palette-open { display: flex; position: absolute; inset: 0 auto 0 0; z-index: 40; } }
@media (max-width: 760px) {
  .workflow-editor > header { height: auto; min-height: 64px; flex-wrap: wrap; padding: 10px 16px; gap: 8px; }
  .workflow-editor > header > div:first-child { width: 100%; }
  .workflow-editor > header > div:last-child { margin-left: auto; }
  .canvas-button { padding: 7px 8px; }
  .assistant-launcher { bottom: 84px; }
  .assistant-panel { width: calc(100% - 32px); }
}
</style>
