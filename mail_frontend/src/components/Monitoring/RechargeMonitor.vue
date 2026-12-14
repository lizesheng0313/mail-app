<template>
  <section class="monitoring-panel" aria-label="奶片充值统计" :aria-busy="loading">
    <div class="monitoring-panel-header items-center">
      <h3 class="monitoring-panel-title">奶片充值统计</h3>
      <div class="flex items-center gap-3">
        <button v-if="report" type="button" class="flex items-center gap-1 text-sm font-medium text-primary-700 hover:text-primary-900"
          :aria-expanded="expanded" @click="expanded = !expanded">
          历史统计
          <ChevronDownIcon class="h-4 w-4 transition-transform" :class="{ 'rotate-180': expanded }" />
        </button>
        <button type="button" aria-label="刷新奶片充值统计" :disabled="loading" @click="load"
          class="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-50">
          <ArrowPathIcon class="h-4 w-4" :class="{ 'animate-spin': loading }" />
        </button>
      </div>
    </div>
    <p v-if="failed" role="alert" class="text-sm text-red-600">奶片充值统计加载失败</p>
    <p v-else-if="!report" role="status" class="text-sm text-gray-500">加载中…</p>
    <template v-else>
      <div class="monitoring-metrics">
        <div v-for="period in periods" :key="period.key" class="min-w-0">
          <MetricCard :label="period.label + '（奶片）'" :value="formatCoins(report.summary[period.key].milk_coins)" />
          <p class="mt-1 text-sm tabular-nums text-gray-500">成功 {{ report.summary[period.key].orders.toLocaleString('zh-CN') }} 笔</p>
        </div>
      </div>
      <div v-if="expanded" class="monitoring-subsection">
        <CustomSelect v-model="unit" aria-label="充值统计周期" class="monitoring-period mb-3" size="sm"
          :options="unitOptions" @change="page = 1" />
        <div class="overflow-x-auto">
          <table class="w-full whitespace-nowrap text-right text-sm tabular-nums">
            <thead class="bg-gray-50 text-gray-600">
              <tr>
                <th class="p-2 text-left font-medium">周期</th>
                <th class="p-2 font-medium">成功笔数</th>
                <th class="p-2 font-medium">到账奶片</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 text-gray-900">
              <tr v-for="row in visibleRows" :key="row.start_date">
                <td class="p-2 text-left">
                  <template v-if="unit === 'week'">{{ row.start_date }}<span class="block text-gray-500 sm:ml-1 sm:inline">至 {{ row.end_date }}</span></template>
                  <template v-else>{{ row.start_date.slice(0, unit === 'month' ? 7 : 4) }}</template>
                </td>
                <td class="p-2">{{ row.orders.toLocaleString('zh-CN') }}</td>
                <td class="p-2">{{ formatCoins(row.milk_coins) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <AdminPagination v-if="rows.length > pageSize" :current-page="page" :total-pages="Math.ceil(rows.length / pageSize)"
          :total="rows.length" :page-size="pageSize" :show-page-size-selector="false" @page-change="page = $event" />
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowPathIcon, ChevronDownIcon } from '@heroicons/vue/24/outline'
import { monitoringAPI } from '@/api/monitoring'
import CustomSelect from '@/components/CustomSelect/index.vue'
import AdminPagination from '@/components/AdminPagination/index.vue'
import MetricCard from './MetricCard.vue'

const periods = [
  { key: 'week', label: '本周' }, { key: 'month', label: '本月' },
  { key: 'year', label: '本年' }, { key: 'total', label: '累计' }
] as const
const unitOptions = [
  { value: 'week', label: '按周' }, { value: 'month', label: '按月' }, { value: 'year', label: '按年' }
] as const
type Unit = typeof unitOptions[number]['value']
type Totals = { orders: number; milk_coins: string }
type Report = {
  summary: Record<Unit | 'total', Totals>
  history: Record<Unit, (Totals & { start_date: string; end_date: string })[]>
}
const report = ref<Report>()
const loading = ref(false)
const failed = ref(false)
const expanded = ref(false)
const unit = ref<Unit>('week')
const page = ref(1)
const pageSize = 10
const rows = computed(() => report.value?.history[unit.value] || [])
const visibleRows = computed(() => rows.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const formatCoins = (value: string) => value.replace(/\B(?=(\d{3})+\.)/g, ',')

async function load() {
  if (loading.value) return
  loading.value = true
  failed.value = false
  try {
    const result: any = await monitoringAPI.getRechargeStats()
    if (result.code !== 0 || !result.data?.summary || !result.data?.history) throw new Error()
    report.value = result.data
    page.value = 1
  } catch {
    report.value = undefined
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>
