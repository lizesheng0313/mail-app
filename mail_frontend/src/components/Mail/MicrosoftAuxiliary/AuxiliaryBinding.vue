<template>
  <section class="border-t border-gray-200 pt-5">
    <div class="grid gap-4 sm:grid-cols-2">
      <label class="text-sm text-gray-700">{{ t('type') }}
        <CustomSelect v-model="kind" :options="typeOptions" size="sm" class="mt-1.5"
          :disabled="locked" :aria-label="t('type')" />
      </label>
      <form class="flex items-end gap-2" @submit.prevent="loadCandidates">
        <label class="min-w-0 flex-1 text-sm text-gray-700">{{ t('search') }}<input v-model="query" :disabled="locked" maxlength="200" type="search" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 h-10" :aria-label="t('search')" /></label>
        <button type="submit" :disabled="locked || loading" class="rounded-lg border border-gray-300 px-3 h-10 text-sm hover:bg-gray-50 disabled:opacity-50">{{ t('search') }}</button>
      </form>
      <label class="min-w-0 text-sm text-gray-700 sm:col-span-2">{{ t('auxiliary') }}
        <CustomSelect v-model="auxiliaryId" :options="addressOptions" size="sm" class="mt-1.5"
          :disabled="locked || loading || !options.length" :aria-label="t('auxiliary')"
          :placeholder="loading ? globalT('common.loading') : options.length ? globalT('automationWorkflows.select') : t('empty')" />
      </label>
    </div>
    <div class="mt-5 flex flex-wrap items-center justify-end gap-3">
      <span v-if="task" class="mr-auto text-sm text-gray-600" role="status">{{ t(task.status) }}</span>
      <button v-if="active" type="button" class="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50" @click="cancel">{{ t('cancel') }}</button>
      <button v-else type="button" :disabled="!canStart" class="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50" @click="confirm = true">{{ t('start') }}</button>
    </div>
    <p v-if="error" class="mt-4 break-words text-sm text-red-600" role="alert">{{ error }}</p>
    <div v-if="screen && active" class="mt-5 min-w-0">
      <h3 class="mb-3 text-sm font-medium text-gray-900">{{ t('verificationPage') }}</h3>
      <img :src="screen" :alt="t('verificationPage')" class="h-auto w-full rounded-lg border border-gray-200" draggable="false" @click="clickScreen" />
      <form class="mt-3 flex flex-wrap items-end gap-2" @submit.prevent="typeText">
        <label class="min-w-0 flex-1 text-sm text-gray-700">{{ t('input') }}<input v-model="input" type="password" autocomplete="off" maxlength="512" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 h-10" :aria-label="t('input')" /></label>
        <button type="submit" :disabled="!input || interacting" class="rounded-lg border border-gray-300 px-4 h-10 text-sm hover:bg-gray-50 disabled:opacity-50">{{ t('send') }}</button>
        <button v-for="key in ['Tab', 'Enter', 'Backspace', 'ArrowDown']" :key="key" type="button" :disabled="interacting" class="rounded-lg border border-gray-300 px-3 h-10 text-sm hover:bg-gray-50 disabled:opacity-50" @click="interact({ action: 'key', key })">{{ key === 'Enter' ? '↵' : key === 'Backspace' ? '⌫' : key === 'ArrowDown' ? '↓' : 'Tab' }}</button>
      </form>
    </div>
    <BaseModal v-model="confirm" :title="t('start')" :z-index="11010" size="sm" :confirm-text="t('confirm')"
      :show-close="!starting" :show-cancel="!starting" :close-on-click-outside="!starting" :confirm-loading="starting" @confirm="start">
      <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
        <dt class="text-gray-500">{{ t('primary') }}</dt><dd class="break-all">{{ mailboxEmail }}</dd>
        <dt class="text-gray-500">{{ t('auxiliary') }}</dt><dd class="break-all">{{ chosenAddress }}</dd>
      </dl>
    </BaseModal>
  </section>
</template>

<script setup lang="ts">
import CustomSelect from '@/components/CustomSelect/index.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from '@/components/BaseModal/index.vue'
import api from '@/services/api'
import { candidates, quiet, type Mailbox } from './candidates'

const props = defineProps<{ mailboxId: number; mailboxEmail: string }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const { t: globalT } = useI18n({ useScope: 'global' })
const { t } = useI18n({ useScope: 'local', fallbackLocale: 'en', messages: {
  'zh-CN': { title: '辅助邮箱自动绑定', primary: '微软账号', type: '邮箱类型', system: '临时邮箱', hosted: '域名邮箱', external: '第三方邮箱', search: '搜索邮箱', auxiliary: '辅助邮箱', empty: '暂无邮箱', start: '绑定辅助邮箱', confirm: '确认绑定', cancel: '取消任务', verificationPage: '微软本人验证', input: '密码／验证码', send: '输入', failed: '绑定失败', starting: '正在打开微软', sign_in: '等待登录', verification: '等待本人验证', binding: '正在绑定', waiting_code: '等待验证邮件', checking: '核对绑定结果', succeeded: '绑定成功', skipped_existing: '已有辅助邮箱，已跳过', cancelled: '已取消', expired: '任务已超时', interrupted: '任务已中断' },
  'zh-TW': { title: '輔助信箱自動綁定', primary: '微軟帳號', type: '信箱類型', system: '臨時信箱', hosted: '網域信箱', external: '第三方信箱', search: '搜尋信箱', auxiliary: '輔助信箱', empty: '暫無信箱', start: '綁定輔助信箱', confirm: '確認綁定', cancel: '取消任務', verificationPage: '微軟本人驗證', input: '密碼／驗證碼', send: '輸入', failed: '綁定失敗', starting: '正在開啟微軟', sign_in: '等待登入', verification: '等待本人驗證', binding: '正在綁定', waiting_code: '等待驗證郵件', checking: '核對綁定結果', succeeded: '綁定成功', skipped_existing: '已有輔助信箱，已跳過', cancelled: '已取消', expired: '任務已逾時', interrupted: '任務已中斷' },
  en: { title: 'Automatic recovery email binding', primary: 'Microsoft account', type: 'Mailbox type', system: 'Temporary', hosted: 'Domain', external: 'External', search: 'Search mailboxes', auxiliary: 'Recovery email', empty: 'No mailboxes', start: 'Bind recovery email', confirm: 'Confirm binding', cancel: 'Cancel task', verificationPage: 'Microsoft verification', input: 'Password / verification code', send: 'Enter text', failed: 'Binding failed', starting: 'Opening Microsoft', sign_in: 'Waiting for sign-in', verification: 'Verification required', binding: 'Binding', waiting_code: 'Waiting for verification email', checking: 'Checking result', succeeded: 'Bound', skipped_existing: 'Existing recovery email; skipped', cancelled: 'Cancelled', expired: 'Expired', interrupted: 'Interrupted' }
} })
const kind = ref('system'), query = ref(''), auxiliaryId = ref(0), options = ref<Mailbox[]>([])
const loading = ref(false), starting = ref(false), interacting = ref(false), confirm = ref(false), error = ref(''), input = ref(''), screen = ref('')
const task = ref<{ task_id: string; status: string; screen_available?: boolean } | null>(null)
const active = computed(() => Boolean(task.value && ['starting', 'sign_in', 'verification', 'binding', 'waiting_code', 'checking'].includes(task.value.status)))
const typeOptions = computed(() => ['system', 'hosted', 'external'].map(value => ({ value, label: t(value) })))
const addressOptions = computed(() => options.value.map(item => ({ value: item.id, label: item.email })))
const chosenAddress = computed(() => options.value.find(item => item.id === auxiliaryId.value)?.email || '')
const locked = computed(() => active.value || starting.value || confirm.value)
const canStart = computed(() => !!props.mailboxId && !!chosenAddress.value && !loading.value && !active.value && !starting.value)
watch(locked, value => emit('busy', value), { flush: 'sync' })
let alive = true, generation = 0, polling = false, timer: ReturnType<typeof setInterval> | undefined
const base = '/unified-emails/microsoft-auxiliary'
function clearScreen() { if (screen.value) URL.revokeObjectURL(screen.value); screen.value = '' }
async function loadCandidates() {
  if (locked.value) return
  options.value = []; auxiliaryId.value = 0; error.value = ''; task.value = null
  const current = ++generation; loading.value = true
  try {
    const items = await candidates(kind.value, query.value)
    if (!alive || current !== generation) return
    options.value = items.filter(item =>
      item.email.trim().toLowerCase() !== props.mailboxEmail.trim().toLowerCase())
    if (options.value.length === 1) auxiliaryId.value = options.value[0].id
  } catch (e) { if (alive && current === generation) error.value = e instanceof Error ? e.message : t('failed') }
  finally { if (alive && current === generation) loading.value = false }
}
async function start() {
  if (!confirm.value || !canStart.value) return
  starting.value = true; error.value = ''; const id = props.mailboxId
  try {
    const response: any = await api.post(`/unified-emails/external-mailboxes/${id}/auxiliary`, { auxiliary_type: kind.value, auxiliary_mailbox_id: auxiliaryId.value }, quiet)
    if (!alive || id !== props.mailboxId) { if (response.data?.task_id) void api.delete(base + '/' + response.data.task_id); return }
    if (response.code !== 0) throw new Error(response.message)
    task.value = response.data; confirm.value = false
    clearInterval(timer); timer = setInterval(() => void poll(), 3000); await poll()
  } catch (e) { if (alive) { confirm.value = false; error.value = e instanceof Error ? e.message : t('failed') } }
  finally { if (alive) starting.value = false }
}
async function poll() {
  if (!alive || !task.value || polling || document.visibilityState === 'hidden') return
  polling = true; const id = task.value.task_id
  try {
    const response: any = await api.get(base + '/' + id, quiet)
    if (!alive || !active.value || task.value?.task_id !== id) return
    if (response.code !== 0) throw new Error(response.message)
    error.value = ''
    task.value = response.data
    if (!active.value) { clearInterval(timer); clearScreen(); return }
    if (response.data.screen_available) {
      const blob = await api.get(base + '/' + id + '/screen', { ...quiet, responseType: 'blob' }) as unknown as Blob
      if (!alive || task.value?.task_id !== id || !active.value) return
      if (blob.type.startsWith('image/')) { clearScreen(); screen.value = URL.createObjectURL(blob) }
    }
  } catch (e) { if (alive && task.value?.task_id === id) error.value = e instanceof Error ? e.message : t('failed') }
  finally { polling = false }
}
async function interact(body: object) {
  if (!task.value || !active.value || interacting.value) return
  interacting.value = true; error.value = ''
  try { const r: any = await api.post(base + '/' + task.value.task_id + '/input', body, quiet); if (r.code !== 0) throw new Error(r.message); await poll() }
  catch (e) { if (alive) error.value = e instanceof Error ? e.message : t('failed') }
  finally { if (alive) interacting.value = false }
}
function clickScreen(event: MouseEvent) { const image = event.currentTarget as HTMLImageElement; const rect = image.getBoundingClientRect(); void interact({ action: 'click', x: (event.clientX - rect.left) * 1000 / rect.width, y: (event.clientY - rect.top) * 760 / rect.height }) }
async function typeText() { const text = input.value; input.value = ''; await interact({ action: 'type', text }) }
async function cancel() {
  const id = task.value?.task_id
  if (!id || !active.value) return
  try {
    const response: any = await api.delete(base + '/' + id, quiet)
    if (!alive || task.value?.task_id !== id || !active.value) return
    if (response.code !== 0) throw new Error(response.message)
    task.value.status = response.data.status
    clearInterval(timer)
    clearScreen()
    error.value = ''
  } catch (e) {
    if (alive) error.value = e instanceof Error ? e.message : globalT('common.operationFailed')
  }
}
watch(kind, () => { query.value = ''; void loadCandidates() })
watch(auxiliaryId, () => { if (!locked.value) task.value = null })
watch(() => props.mailboxId, () => { void cancel(); confirm.value = false; error.value = ''; input.value = '' })
onMounted(() => void loadCandidates())
onBeforeUnmount(() => { alive = false; generation++; clearInterval(timer); if (active.value && task.value) void api.delete(base + '/' + task.value.task_id, quiet).catch(() => {}); clearScreen(); input.value = '' })
</script>
