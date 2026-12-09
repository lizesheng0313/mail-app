<template>
  <section v-if="mobile" class="mb-4 rounded-lg border border-gray-200 bg-white p-4">
    <h3 class="mb-3 text-lg font-semibold">手机端账号</h3>
    <dl class="space-y-2 text-sm">
      <div><dt class="text-gray-500">手机端 ID</dt><dd class="break-all">{{ installationId }}</dd></div>
      <div><dt class="text-gray-500">当前账号</dt><dd>{{ guest ? '访客' : userStore.user?.email }}</dd></div>
    </dl>
    <div class="mt-4 flex flex-wrap gap-2">
      <button v-if="guest" class="rounded-md bg-primary-600 px-4 py-2 text-sm text-white" @click="router.push('/login?bind=app')">绑定账号</button>
      <button v-if="hasBound && guest" class="rounded-md border px-4 py-2 text-sm" :disabled="switching" @click="switchAccount('bound')">已绑定账号</button>
      <button v-if="!guest" class="rounded-md border px-4 py-2 text-sm" :disabled="switching" @click="switchAccount('guest')">访客空间</button>
    </div>
    <p v-if="error" role="alert" class="mt-2 text-sm text-red-600">{{ error }}</p>
  </section>
</template>
<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useUserStore } from '@/stores/user'
import { isAndroidApp } from '@/services/clientPlatform'
import { isMobileGuest, switchMobileAccount } from '@/services/mobileSession'
const mobile = isAndroidApp()
const router = useRouter()
const userStore = useUserStore()
const installationId = localStorage.getItem('app_installation_id') || ''
const guest = isMobileGuest()
const hasBound = localStorage.getItem('app_has_bound') === 'true'
const switching = ref(false)
const error = ref('')
async function switchAccount(account: 'guest' | 'bound') {
  switching.value = true
  try { await switchMobileAccount(account) }
  catch (reason: any) { error.value = reason?.message || '切换失败' }
  finally { switching.value = false }
}
</script>
