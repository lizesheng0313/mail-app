<template>
  <div class="workflow-triggers" @focusin="emit('begin')" @focusout="emit('end')">
    <button v-if="!items.length && !choosingType" type="button" :disabled="disabled"
            class="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-gray-300 text-xs font-medium text-gray-600 hover:border-primary-400 hover:bg-primary-50 hover:text-primary-700 disabled:opacity-50"
            @click="choosingType = true">
      <PlusIcon class="h-4 w-4" />{{ t('workflowCanvas.addTrigger') }}
    </button>
    <div v-else class="mb-4 grid grid-cols-2 gap-2" role="tablist" :aria-label="t('workflowCanvas.triggerType')">
      <button v-for="kind in triggerTypes" :key="kind" type="button" role="tab" class="trigger-type"
              :aria-selected="activeItem?.trigger_type === kind" :disabled="disabled"
              @click="selectType(kind)">{{ t(`workflowCanvas.trigger_${kind}`) }}</button>
    </div>
    <div class="space-y-3">
      <section v-for="item in items" :key="item.id" class="rounded-lg border border-gray-200">
        <div class="flex items-center gap-2 px-3 py-2">
          <button type="button" class="min-w-0 flex-1 text-left" :aria-expanded="activeId === String(item.id)" @click="activeId = activeId === String(item.id) ? '' : String(item.id)">
            <span class="block truncate text-xs font-medium text-gray-800">{{ item.name }}</span>
            <span class="mt-1 block text-[11px] text-gray-400">{{ typeName(item.trigger_type) }} · {{ t(item.is_enabled ? 'workflowCanvas.triggerEnabled' : 'workflowCanvas.triggerDisabled') }}</span>
          </button>
          <button type="button" class="grid h-7 w-7 shrink-0 place-items-center rounded-md text-gray-400 hover:bg-red-50 hover:text-red-600"
                  :disabled="disabled" :aria-label="t('workflowCanvas.removeTrigger')" :title="t('workflowCanvas.removeTrigger')" @click="emit('remove', item.id)">
            <TrashIcon class="h-3.5 w-3.5" />
          </button>
        </div>
        <div v-if="activeId === String(item.id)" class="space-y-3 border-t border-gray-100 p-3">
          <label class="trigger-label">{{ t('workflowCanvas.name') }}
            <input :value="item.name" :disabled="disabled || !supported(item)" class="trigger-input" maxlength="200"
                   :aria-label="t('workflowCanvas.triggerName')" @input="change(item, { name: input($event) })" />
          </label>
          <label class="flex items-center gap-2 text-xs text-gray-600">
            <input type="checkbox" :checked="item.is_enabled" :disabled="disabled || !supported(item)" class="h-3.5 w-3.5 accent-green-600"
                   :aria-label="t('workflowCanvas.triggerEnabled')" @change="change(item, { is_enabled: ($event.target as HTMLInputElement).checked })" />
            {{ t('workflowCanvas.triggerEnabled') }}
          </label>
          <template v-if="item.trigger_type === 'email'">
            <label class="trigger-label">{{ t('workflowCanvas.triggerPhase') }}
              <CustomSelect :model-value="item.trigger_config.phase || 'after_receive'" :options="phaseOptions" :disabled="disabled"
                class="mt-1.5 text-gray-900" size="compact" :aria-label="t('workflowCanvas.triggerPhase')" @change="changePhase(item, String($event))" />
            </label>
            <label class="trigger-label">{{ t('workflowCanvas.triggerMatchMode') }}
              <CustomSelect :model-value="item.trigger_config.rules ? 'rules' : 'simple'" :options="modeOptions" :disabled="disabled"
                class="mt-1.5 text-gray-900" size="compact" :aria-label="t('workflowCanvas.triggerMatchMode')" @change="changeMatchMode(item, String($event))" />
            </label>
            <label v-if="item.trigger_config.rules" class="trigger-label">{{ t('workflowCanvas.triggerRules') }}
              <textarea :value="edits[String(item.id)]?.rules ?? JSON.stringify(item.trigger_config.rules, null, 2)" rows="6"
                        class="trigger-input resize-y font-mono" :disabled="disabled" :spellcheck="false" :aria-label="t('workflowCanvas.triggerRules')"
                        :aria-invalid="!!errors[String(item.id)]?.rules" @input="emit('structured', item.id, 'rules', input($event))" />
            </label>
            <template v-else>
              <label class="trigger-label">{{ t('workflowCanvas.triggerMatchField') }}
                <CustomSelect :model-value="item.trigger_config.match_type || ''" :options="matchOptions" :disabled="disabled"
                  class="mt-1.5 text-gray-900" size="compact" :aria-label="t('workflowCanvas.triggerMatchField')" :placeholder="t('workflowEditor.select')"
                  @change="config(item, { match_type: $event })" />
              </label>
              <label class="trigger-label">{{ t('workflowCanvas.triggerMatchContent') }}
                <input :value="item.trigger_config.match_content" :disabled="disabled" class="trigger-input"
                       :aria-label="t('workflowCanvas.triggerMatchContent')" @input="config(item, { match_content: input($event) })" />
              </label>
            </template>
            <label v-if="item.trigger_config.phase !== 'before_receive'" class="trigger-label">{{ t('workflowCanvas.triggerTiming') }}
              <CustomSelect :model-value="scheduleOf(item)?.mode || 'immediate'" :options="timingOptions" :disabled="disabled"
                class="mt-1.5 text-gray-900" size="compact" :aria-label="t('workflowCanvas.triggerTiming')" @change="changeTiming(item, String($event))" />
            </label>
            <label v-if="scheduleOf(item)?.mode === 'fixed_times'" class="trigger-label">{{ t('workflowCanvas.triggerTimes') }}
              <input :value="edits[String(item.id)]?.times ?? (scheduleOf(item)?.time_points || []).join(', ')" :disabled="disabled" class="trigger-input"
                     :aria-label="t('workflowCanvas.triggerTimes')" :aria-invalid="!!errors[String(item.id)]?.times"
                     @input="emit('structured', item.id, 'times', input($event))" />
            </label>
            <div v-if="scheduleOf(item)?.mode === 'random_window'" class="grid grid-cols-2 gap-2">
              <label class="trigger-label">{{ t('workflowCanvas.triggerWindowStart') }}
                <input type="time" :value="scheduleOf(item)?.window_start" :disabled="disabled" class="trigger-input"
                       :aria-label="t('workflowCanvas.triggerWindowStart')" @input="schedule(item, { window_start: input($event) })" />
              </label>
              <label class="trigger-label">{{ t('workflowCanvas.triggerWindowEnd') }}
                <input type="time" :value="scheduleOf(item)?.window_end" :disabled="disabled" class="trigger-input"
                       :aria-label="t('workflowCanvas.triggerWindowEnd')" @input="schedule(item, { window_end: input($event) })" />
              </label>
            </div>
            <label v-if="scheduleOf(item)" class="trigger-label">{{ t('workflowCanvas.triggerTimezone') }}
              <input :value="scheduleOf(item)?.timezone || 'Asia/Shanghai'" :disabled="disabled" class="trigger-input"
                     :aria-label="t('workflowCanvas.triggerTimezone')" @input="schedule(item, { timezone: input($event) })" />
            </label>
          </template>
          <template v-else-if="item.trigger_type === 'schedule'">
            <label class="trigger-label">{{ t('workflowCanvas.triggerCron') }}
              <input :value="item.trigger_config.cron_expression" :disabled="disabled" class="trigger-input font-mono"
                     :aria-label="t('workflowCanvas.triggerCron')" @input="config(item, { cron_expression: input($event) })" />
            </label>
            <label class="trigger-label">{{ t('workflowCanvas.triggerTimezone') }}
              <input :value="item.trigger_config.timezone || 'Asia/Shanghai'" :disabled="disabled" class="trigger-input"
                     :aria-label="t('workflowCanvas.triggerTimezone')" @input="config(item, { timezone: input($event) })" />
            </label>
          </template>
          <label v-else-if="!supported(item)" class="trigger-label">{{ t('workflowCanvas.parameters') }}
            <textarea :value="JSON.stringify(item.trigger_config, null, 2)" rows="5" readonly class="trigger-input font-mono" />
          </label>
          <div v-for="(error, key) in errors[String(item.id)]" :key="key" role="alert" class="text-xs text-red-600">{{ t(error) }}</div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import CustomSelect from '@/components/CustomSelect/index.vue'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { PlusIcon, TrashIcon } from '@heroicons/vue/24/outline'
import { clone } from './model'
import { scheduleOf, triggerDefaults, triggerTypes, type WorkflowTrigger } from './triggers'
const props = defineProps<{
  items: WorkflowTrigger[]; disabled?: boolean
  edits: Record<string, Record<string, string>>; errors: Record<string, Record<string, string>>
}>()
const emit = defineEmits<{
  add: [kind: string]; remove: [id: string | number]; change: [id: string | number, patch: Partial<WorkflowTrigger>]
  structured: [id: string | number, key: string, raw: string]; begin: []; end: []
}>()
const { t } = useI18n()
const activeId = ref('')
const choosingType = ref(false)
const activeItem = computed(() => props.items.find(item => String(item.id) === activeId.value) || props.items[0])
const configurations = new Map<string, Map<string, Record<string, any>>>()
const labeled = (prefix: string, values: string[]) => computed(() =>
  values.map(value => ({ value, label: t('workflowCanvas.' + prefix + '_' + value) })))
const phaseOptions = labeled('phase', ['after_receive', 'before_receive'])
const matchOptions = labeled('match', ['sender_contains', 'recipient_contains', 'subject_contains', 'content_contains'])
const timingOptions = labeled('timing', ['immediate', 'fixed_times', 'random_window'])
const modeOptions = computed(() => [
  { value: 'simple', label: t('workflowCanvas.triggerSimple') },
  { value: 'rules', label: t('workflowCanvas.triggerRules') }
])
const input = (event: Event) => (event.target as HTMLInputElement).value
const supported = (item: WorkflowTrigger) => item.trigger_type === 'manual' || (triggerTypes as readonly string[]).includes(item.trigger_type)
const typeName = (kind: string) => kind === 'manual' || (triggerTypes as readonly string[]).includes(kind) ? t(`workflowCanvas.trigger_${kind}`) : kind === 'webhook' ? 'Webhook' : kind
const change = (item: WorkflowTrigger, patch: Partial<WorkflowTrigger>) => emit('change', item.id, patch)
const config = (item: WorkflowTrigger, patch: Record<string, any>) => change(item, { trigger_config: { ...clone(item.trigger_config), ...patch } })
const changePhase = (item: WorkflowTrigger, phase: string) => {
  const value = clone(item.trigger_config)
  value.phase = phase
  if (phase === 'before_receive') {
    for (const key of ['execution_schedule', 'delivery_schedule', 'run_schedule']) delete value[key]
  }
  change(item, { trigger_config: value })
}
const selectType = (kind: string) => {
  if (props.disabled) return
  const item = activeItem.value
  if (!item) { emit('add', kind); return }
  if (item.trigger_type === kind) return
  const id = String(item.id)
  const saved = configurations.get(id) || new Map<string, Record<string, any>>()
  saved.set(item.trigger_type, clone(item.trigger_config))
  configurations.set(id, saved)
  activeId.value = id
  change(item, { trigger_type: kind, trigger_config: clone(saved.get(kind) || triggerDefaults(kind)) })
}
const changeMatchMode = (item: WorkflowTrigger, mode: string) => {
  const next = clone(item.trigger_config)
  if (mode === 'rules') next.rules = { logic: 'and', conditions: [{ field: 'email.subject', operator: 'contains', value: '', case_sensitive: false }] }
  else { delete next.rules; next.match_type ||= 'subject_contains'; next.match_content ??= '' }
  change(item, { trigger_config: next })
}
const schedule = (item: WorkflowTrigger, patch: Record<string, any>) => {
  const next = clone(item.trigger_config)
  const previous = scheduleOf(item) || {}
  for (const key of ['execution_schedule', 'delivery_schedule', 'run_schedule']) delete next[key]
  next.execution_schedule = { ...previous, ...patch }
  change(item, { trigger_config: next })
}
const changeTiming = (item: WorkflowTrigger, mode: string) => {
  const next = clone(item.trigger_config)
  const previous = scheduleOf(item) || {}
  for (const key of ['execution_schedule', 'delivery_schedule', 'run_schedule']) delete next[key]
  if (mode !== 'immediate') next.execution_schedule = {
    ...previous, enabled: true, mode, timezone: previous.timezone || 'Asia/Shanghai',
    ...(mode === 'fixed_times' ? { time_points: previous.time_points || ['09:00'] } :
      { window_start: previous.window_start || '09:00', window_end: previous.window_end || '18:00' })
  }
  change(item, { trigger_config: next })
}
watch(() => props.items.map(item => String(item.id)), (ids, previous = []) => {
  choosingType.value = false
  const added = ids.find(id => !previous.includes(id))
  if (added) activeId.value = added
  else if (!ids.includes(activeId.value)) activeId.value = ids[0] || ''
}, { immediate: true })
</script>

<style scoped>
.trigger-input { display: block; width: 100%; margin-top: 6px; border: 1px solid #e5e7eb; border-radius: 7px; padding: 7px 8px; background: white; color: #111827; font-size: 12px; line-height: 18px; outline: none; }
input.trigger-input { @apply h-8 py-0; }
.trigger-input:focus { border-color: #4ade80; }
.trigger-input[aria-invalid="true"] { border-color: #f87171; }
.trigger-input:disabled { background: #f8fafc; opacity: .6; }
.trigger-label { display: block; color: #64748b; font-size: 12px; }
.trigger-type { border: 1px solid #e5e7eb; border-radius: 7px; padding: 7px 3px; color: #475569; font-size: 11px; }
.trigger-type:hover:not(:disabled), .trigger-type[aria-selected="true"] { border-color: #bbf7d0; background: #f0fdf4; color: #15803d; }
.trigger-type:disabled { opacity: .4; cursor: not-allowed; }
</style>
