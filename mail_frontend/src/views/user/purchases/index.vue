<template>
  <div class="flex h-full min-h-0 flex-col gap-4">
    <MilkAccountTabs />
    <div class="flex flex-wrap items-center gap-3">
      <button v-for="tab in tabs" :key="tab.value" class="rounded-md px-4 py-2 text-sm" :class="activeTab === tab.value ? 'bg-primary-600 text-white' : 'bg-white text-gray-700'" @click="activeTab = tab.value">
        {{ t(tab.label) }}
      </button>
    </div>
    <AdminDataTable :loading="loading" :column-count="6" :pagination="{ page, pageSize, total, totalPages }" @page-change="changePage">
      <template #thead>
        <tr>
          <th v-for="label in ['transactionNo', 'transactionType', 'description', 'amount', 'balanceChange', 'time']" :key="label" class="px-5 py-3 text-left text-xs font-medium">
            {{ t(`purchasesPage.${label}`) }}
          </th>
        </tr>
      </template>
      <template #tbody>
        <tr v-for="item in transactions" :key="item.id" class="border-t border-gray-100">
          <td class="px-5 py-4 text-sm">{{ item.transaction_no || item.id }}</td>
          <td class="px-5 py-4 text-sm">{{ typeName(item.transaction_type) }}</td>
          <td class="px-5 py-4 text-sm">
            <p>{{ item.description || '—' }}</p>
            <p v-if="item.paypal_order_id" class="mt-1 text-xs text-gray-500">PayPal {{ item.paypal_order_id }}</p>
            <p v-if="item.payment_amount" class="mt-1 text-xs text-gray-500">{{ item.payment_currency }} {{ item.payment_amount }}</p>
          </td>
          <td class="px-5 py-4 text-sm" :class="item.amount > 0 ? 'text-green-600' : 'text-gray-900'">{{ item.amount }}</td>
          <td class="px-5 py-4 text-sm">{{ item.balance_before }} → {{ item.balance_after }}</td>
          <td class="px-5 py-4 text-sm">{{ formatDate(item.created_at) }}</td>
        </tr>
        <tr v-if="!loading && !transactions.length">
          <td colspan="6" class="px-5 py-12 text-center text-sm text-gray-500">{{ t('purchasesPage.empty') }}</td>
        </tr>
      </template>
    </AdminDataTable>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import api from '@/services/api'
import { getCurrentLocale } from '@/i18n'
import { showMessage } from '@/utils/message'
import MilkAccountTabs from '@/components/MilkAccountTabs.vue'
import AdminDataTable from '@/components/AdminDataTable/index.vue'

const { t } = useI18n()
const tabs = [
  { value: 'all', label: 'purchasesPage.allTransactions' },
  { value: 'recharge', label: 'purchasesPage.rechargeRecords' },
  { value: 'consume', label: 'purchasesPage.expenseRecords' }
]
const activeTab = ref('all')
const transactions = ref([])
const loading = ref(false)
const page = ref(1)
const pageSize = 20
const total = ref(0)
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const typeName = (type) => {
  const labels = { recharge: 'purchasesPage.typeRecharge', consume: 'purchasesPage.typeConsume', earn: 'purchasesPage.typeIncome' }
  return labels[type] ? t(labels[type]) : type
}
const formatDate = (value) => value ? new Date(value).toLocaleString(getCurrentLocale()) : '—'
const loadData = async () => {
  loading.value = true
  try {
    const response = await api.get('/milk-coins/transactions', {
      params: { page: page.value, page_size: pageSize, transaction_type: activeTab.value === 'all' ? undefined : activeTab.value }
    })
    if (response.code !== 0) throw new Error(response.message)
    transactions.value = response.data.items || []
    total.value = response.data.total || 0
  } catch (error) {
    showMessage(error?.message || t('purchasesPage.loadFailed'), 'error')
  } finally {
    loading.value = false
  }
}
const changePage = (value) => {
  page.value = value
  loadData()
}
watch(activeTab, () => {
  page.value = 1
  loadData()
})
onMounted(loadData)
</script>
