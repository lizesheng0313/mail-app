<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-xl font-semibold text-gray-900">Outlook 库存</h1>
      <form class="flex items-center gap-2" @submit.prevent="createGroup">
        <input
          v-model.trim="groupName"
          aria-label="库存名称"
          placeholder="库存名称"
          maxlength="100"
          class="rounded-md border border-gray-300 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          :disabled="creating || !groupName"
          class="rounded-md bg-primary-600 px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          新建库存
        </button>
      </form>
    </div>

    <AdminDataTable :loading="loading" :column-count="4">
      <template #thead>
        <tr>
          <th class="px-5 py-3 text-left text-sm font-medium">库存名称</th>
          <th class="px-5 py-3 text-left text-sm font-medium">可用</th>
          <th class="px-5 py-3 text-left text-sm font-medium">总数</th>
          <th class="px-5 py-3 text-right text-sm font-medium">操作</th>
        </tr>
      </template>
      <template #tbody>
        <tr v-for="group in groups" :key="group.id" class="border-t border-gray-100">
          <td class="px-5 py-4 text-sm">{{ group.name }}</td>
          <td class="px-5 py-4 text-sm">{{ group.inventory_count }}</td>
          <td class="px-5 py-4 text-sm">{{ group.total_count }}</td>
          <td class="px-5 py-4 text-right">
            <button class="text-sm font-medium text-primary-600" @click="selectedGroup = group">
              管理库存
            </button>
          </td>
        </tr>
        <tr v-if="!loading && !groups.length">
          <td colspan="4" class="px-5 py-12 text-center text-sm text-gray-500">暂无库存</td>
        </tr>
      </template>
    </AdminDataTable>

    <InventoryManagementModal
      v-if="selectedGroup"
      :workflow="selectedGroup"
      admin-mode
      @close="selectedGroup = null"
      @updated="loadGroups"
    />
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import api from '@/services/api'
import { showMessage } from '@/utils/message'
import AdminDataTable from '@/components/AdminDataTable/index.vue'
import InventoryManagementModal from '@/views/portal/workflows/components/InventoryManagementModal/index.vue'

const groups = ref([])
const selectedGroup = ref(null)
const groupName = ref('')
const loading = ref(false)
const creating = ref(false)

const loadGroups = async () => {
  loading.value = true
  try {
    const response = await api.get('/admin/outlook-inventory/groups')
    if (response.code !== 0) throw new Error(response.message)
    groups.value = response.data?.items || []
  } catch (error) {
    showMessage(error?.message || '获取库存失败', 'error')
  } finally {
    loading.value = false
  }
}

const createGroup = async () => {
  if (!groupName.value || creating.value) return
  creating.value = true
  try {
    const response = await api.post('/admin/outlook-inventory/groups', { name: groupName.value })
    if (response.code !== 0) throw new Error(response.message)
    groupName.value = ''
    await loadGroups()
    selectedGroup.value = response.data
  } catch (error) {
    showMessage(error?.message || '创建库存失败', 'error')
  } finally {
    creating.value = false
  }
}

onMounted(loadGroups)
</script>
