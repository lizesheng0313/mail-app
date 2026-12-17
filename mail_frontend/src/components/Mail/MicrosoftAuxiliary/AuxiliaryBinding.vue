<template>
  <section class="border-t border-gray-200 pt-5">
    <p v-if="!isTauri()" class="text-sm text-slate-500">{{ globalT('workflowBrowser.desktopOnly') }}</p>
    <template v-else>
    <div class="grid gap-4 sm:grid-cols-2">
      <label class="text-sm text-gray-700">{{ t('type') }}
        <CustomSelect v-model="kind" :options="typeOptions" size="sm" class="mt-1.5"
          :disabled="locked" :aria-label="t('type')" />
      </label>
      <form class="flex items-end gap-2" @submit.prevent="loadCandidates">
        <label class="min-w-0 flex-1 text-sm text-gray-700">{{ t('search') }}<input v-model="query" :disabled="locked" maxlength="200" type="search" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 h-10" :aria-label="t('search')" /></label>
        <button type="submit" :disabled="locked || loading" class="rounded-lg border border-gray-300 px-3 h-10 text-sm hover:bg-gray-50 disabled:opacity-50">{{ t('search') }}</button>
      </form>
      <GroupOptions :key="kind" :type="kind" v-model:filter="group" class="sm:col-span-2" :disabled="locked" />
      <label class="min-w-0 text-sm text-gray-700 sm:col-span-2">{{ t('auxiliary') }}
        <CustomSelect v-model="auxiliaryId" :options="addressOptions" size="sm" class="mt-1.5"
          :disabled="locked || loading || !options.length" :aria-label="t('auxiliary')"
          :placeholder="loading ? globalT('common.loading') : options.length ? globalT('automationWorkflows.select') : t('empty')" />
      </label>
    </div>
    <GroupOptions type="external" v-model:grouping="grouping" binding class="mt-3" :disabled="locked" />
    <GroupOptions :key="kind" :type="kind" v-model:grouping="grouping" binding auxiliary class="mt-1" :disabled="locked" />
    <div class="mt-5 flex flex-wrap items-center justify-end gap-3">
      <button v-if="!active" type="button" :disabled="!canStart" class="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50" @click="start">{{ t('start') }}</button>
    </div>
    <p v-if="error" class="mt-4 break-words text-sm text-red-600" role="alert">{{ error }}</p>
    <AuxiliaryBindingSession v-if="task && !hasInteractionHost" :key="task.task_id" :task-id="task.task_id"
      class="mt-5" @status="task.status = $event" />
    </template>
  </section>
</template>

<script setup lang="ts">
import CustomSelect from '@/components/CustomSelect/index.vue'
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { isTauri } from '@/services/clientPlatform'
import { browserDeviceId } from '@/services/workflowDevice'
import api from '@/services/api'
import { candidates, quiet, type Mailbox } from './candidates'
import { auxiliaryMessages } from './messages'
import AuxiliaryBindingSession from './AuxiliaryBindingSession.vue'
import GroupOptions from '../MailboxGroups/GroupOptions.vue'
import type { Grouping } from '../MailboxGroups/groups'
import type { AddressSource } from '../MailboxPicker/api'

const hasInteractionHost = inject('workflow-interaction-host', false)
const props = defineProps<{ mailboxId: number; mailboxEmail: string }>()
const emit = defineEmits<{ busy: [value: boolean]; started: [] }>()
const { t: globalT } = useI18n({ useScope: 'global' })
const { t } = useI18n({ useScope: 'local', fallbackLocale: 'en', messages: auxiliaryMessages })
const kind = ref<AddressSource>('system'), query = ref(''), auxiliaryId = ref(0), options = ref<Mailbox[]>([])
const grouping = ref<Grouping>({}), group = ref(-1)
const loading = ref(false), starting = ref(false), error = ref('')
const task = ref<{ task_id: string; status: string; screen_available?: boolean } | null>(null)
const active = computed(() => Boolean(task.value && ['starting', 'sign_in', 'verification', 'binding', 'waiting_code', 'checking'].includes(task.value.status)))
const typeOptions = computed(() => ['system', 'hosted', 'external'].map(value => ({ value, label: t(value) })))
const addressOptions = computed(() => options.value.map(item => ({ value: item.id, label: item.email })))
const chosenAddress = computed(() => options.value.find(item => item.id === auxiliaryId.value)?.email || '')
const locked = computed(() => active.value || starting.value)
const canStart = computed(() => !!props.mailboxId && !!chosenAddress.value && !loading.value && !active.value && !starting.value)
watch(locked, value => emit('busy', value), { flush: 'sync' })
let alive = true, generation = 0
async function loadCandidates() {
  if (locked.value) return
  options.value = []; auxiliaryId.value = 0; error.value = ''; task.value = null
  const current = ++generation; loading.value = true
  try {
    const items = await candidates(kind.value, query.value, group.value)
    if (!alive || current !== generation) return
    options.value = items.filter(item =>
      item.email.trim().toLowerCase() !== props.mailboxEmail.trim().toLowerCase())
    if (options.value.length === 1) auxiliaryId.value = options.value[0].id
  } catch (e) { if (alive && current === generation) error.value = e instanceof Error ? e.message : t('failed') }
  finally { if (alive && current === generation) loading.value = false }
}
async function start() {
  if (!isTauri() || !canStart.value) return
  starting.value = true; error.value = ''; const id = props.mailboxId
  try {
    const response: any = await api.post(`/unified-emails/external-mailboxes/${id}/auxiliary`, {
      auxiliary_type: kind.value, auxiliary_mailbox_id: auxiliaryId.value, browser_device: browserDeviceId(),
      ...(Object.keys(grouping.value).length ? { grouping: grouping.value } : {})
    }, quiet)
    if (!alive || id !== props.mailboxId) return
    if (response.code !== 0) throw new Error(response.message)
    task.value = response.data
    emit('started')
  } catch (e) { if (alive) { error.value = e instanceof Error ? e.message : t('failed') } }
  finally { if (alive) starting.value = false }
}
watch(kind, () => {
  query.value = ''
  group.value = -1
  delete grouping.value.auxiliary
}, { flush: 'sync' })
watch([kind, group], () => { void loadCandidates() })
watch(auxiliaryId, () => { if (!locked.value) task.value = null })
watch(() => props.mailboxId, () => { task.value = null; error.value = ''; void loadCandidates() })
function bindingStatus(event: Event) {
  const detail = (event as CustomEvent).detail
  if (detail?.taskId === task.value?.task_id) task.value!.status = detail.status
}
onMounted(() => { window.addEventListener('auxiliary-binding-status', bindingStatus); if (isTauri()) void loadCandidates() })
onBeforeUnmount(() => { alive = false; generation++; window.removeEventListener('auxiliary-binding-status', bindingStatus) })
</script>
