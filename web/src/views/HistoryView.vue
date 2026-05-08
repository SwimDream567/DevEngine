<template>
  <div class="history-view">
    <el-card>
      <template #header>历史会话</template>
      <el-table :data="tasks" stripe v-loading="loading">
        <el-table-column label="日期" width="110">
          <template #default="{ row }">
            {{ (row.created_at || '').slice(0, 10) }}
          </template>
        </el-table-column>
        <el-table-column prop="name" label="需求" />
        <el-table-column label="状态" width="80">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)" size="small">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="耗时" width="80">
          <template #default="{ row }">
            {{ row.elapsed_seconds ? row.elapsed_seconds.toFixed(1) + 's' : '--' }}
          </template>
        </el-table-column>
        <el-table-column label="项目" width="180">
          <template #default="{ row }">{{ (row.project_dir || '').slice(-25) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="80">
          <template #default="{ row }">
            <el-button link type="primary" @click="viewDetail(row)">详情</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import axios from 'axios'

const tasks = ref<any[]>([])
const loading = ref(false)

async function loadHistory() {
  loading.value = true
  try {
    const { data } = await axios.get('/api/tasks')
    // 只显示已完成和失败的
    tasks.value = data.filter((t: any) => t.status === 'done' || t.status === 'failed').reverse()
  } catch { /* ignore */ }
  finally { loading.value = false }
}

function viewDetail(row: any) {
  alert(JSON.stringify(row, null, 2))
}

function statusType(s: string) {
  return s === 'done' ? 'success' : 'danger'
}
function statusLabel(s: string) {
  return s === 'done' ? '完成' : '失败'
}

onMounted(loadHistory)
</script>

<style scoped>
.history-view { max-width: 1000px; margin: 0 auto; }
</style>
