<template>
  <BaseModal :model-value="true" :title="t('autoDns.grants')" :z-index="11500" :show-footer="false"
    :close-on-click-outside="!busy" :show-close="!busy" @close="emit('close')">
    <div class="space-y-3">
      <section v-for="(label, key) in services" :key="key" class="rounded-lg border border-gray-200 bg-white p-4">
        <div class="flex flex-wrap items-center gap-3 text-sm">
          <strong>{{ label }}</strong>
          <span v-if="saved.includes(key)" class="rounded bg-green-50 px-2 py-1 text-xs text-green-700">{{ t('autoDns.saved') }}</span>
          <button v-if="saved.includes(key)" type="button" class="ml-auto text-red-600" :disabled="busy" :data-revoke="key"
            @click="choose(key, true)">{{ t('autoDns.revoke') }}</button>
          <button type="button" class="text-primary-700" :class="{ 'ml-auto': !saved.includes(key) }" :disabled="busy"
            :data-edit="key" @click="choose(key, false)">{{ t(saved.includes(key) ? 'autoDns.replace' : 'autoDns.authorize') }}</button>
        </div>
        <div v-if="active === key" class="mt-4 space-y-3 border-t border-gray-100 pt-3">
          <p v-if="revoking" class="text-sm">{{ t('autoDns.confirmRevoke', { name: label }) }}</p>
          <template v-else>
            <label v-if="key === 'aliyun'" class="block text-xs text-gray-600">AccessKey ID
              <input v-model.trim="keyId" :disabled="busy" autocomplete="off" spellcheck="false" maxlength="128"
                class="mt-1.5 block w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
            </label>
            <label class="block text-xs text-gray-600">{{ key === 'aliyun' ? 'AccessKey Secret' : 'API Token' }}
              <input v-model.trim="secret" :disabled="busy" type="password" autocomplete="new-password" maxlength="512"
                class="mt-1.5 block w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
            </label>
          </template>
          <div class="flex flex-wrap justify-end gap-2">
            <button type="button" :disabled="busy" class="rounded-lg border px-3 py-2 text-sm"
              @click="choose('', false)">{{ t('common.cancel') }}</button>
            <button type="button" data-grant-submit class="rounded-lg px-3 py-2 text-sm text-white disabled:opacity-50"
              :class="revoking ? 'bg-red-600' : 'bg-primary-600'" @click="submit"
              :disabled="busy || (!revoking && (!secret || (key === 'aliyun' && !keyId)))">
              {{ t(busy ? 'autoDns.busy' : revoking ? 'autoDns.revoke' : 'autoDns.saveGrant') }}
            </button>
          </div>
        </div>
      </section>
      <p v-if="error" role="alert" class="text-xs text-red-600">{{ error }}</p>
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from '@/components/BaseModal/index.vue'
import { hostedDomainAPI } from '@/api/hostedDomain'
const { t } = useI18n()
defineProps<{ saved: string[] }>()
const emit = defineEmits<{ close: []; changed: [provider: string, saved: boolean] }>()
const services = computed(() => ({ aliyun: t('autoDns.aliyun'), cloudflare: 'Cloudflare' }))
const active = ref(''), keyId = ref(''), secret = ref(''), error = ref('')
const revoking = ref(false), busy = ref(false)
function choose(key: string, revoke: boolean) {
  active.value = key
  revoking.value = revoke
  keyId.value = secret.value = error.value = ''
}
async function submit() {
  if (busy.value || !active.value) return
  busy.value = true
  const provider = active.value
  try {
    const response: any = revoking.value ? await hostedDomainAPI.revokeDnsGrant(provider) :
      await hostedDomainAPI.saveDnsGrant(provider, { secret: secret.value, ...(provider === 'aliyun' ? { access_key: keyId.value } : {}) })
    if (response?.code !== 0) { error.value = response?.message || t('autoDns.failed'); return }
    emit('changed', provider, !revoking.value)
    choose('', false)
  } catch { error.value = t('autoDns.failed') }
  finally { secret.value = ''; busy.value = false }
}
</script>
