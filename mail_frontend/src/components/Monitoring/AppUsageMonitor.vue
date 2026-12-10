<template>
  <section class="monitoring-panel" data-testid="app-usage">
    <div class="monitoring-panel-header">
      <h3 class="monitoring-panel-title">App 使用统计</h3>
    </div>
    <p v-if="error" role="alert" class="py-3 text-sm text-red-600">{{ error }}</p>
    <template v-else>
      <div class="monitoring-metrics">
        <MetricCard label="累计使用人数" :value="totals.total_users || 0" />
        <MetricCard label="今日新增人数" :value="totals.today_new_users || 0" />
        <MetricCard label="当前在线人数" :value="totals.online_users || 0" />
        <MetricCard label="已绑定人数" :value="totals.bound_installations || 0" />
        <MetricCard label="绑定账号数" :value="totals.bound_accounts || 0" />
      </div>
    </template>
  </section>
</template>
<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import api from '@/services/api'
import MetricCard from './MetricCard.vue'
const totals = ref<Record<string, number>>({})
const error = ref('')
let generation = 0
let timer: ReturnType<typeof setInterval>
async function load() {
  const current = ++generation
  try {
    const response: any = await api.get('/monitoring/app-usage', {
      params: { days: 7 }, suppressErrorMessage: true,
    } as any)
    if (current !== generation) return
    if (response.code !== 0) throw new Error(response.message)
    totals.value = response.data.totals
    error.value = ''
  } catch (reason: any) {
    if (current === generation) error.value = reason?.message || 'App 统计加载失败'
  }
}
onMounted(() => { void load(); timer = setInterval(load, 60000) })
onBeforeUnmount(() => { generation++; clearInterval(timer) })
</script>
