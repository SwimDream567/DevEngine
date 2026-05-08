<template>
  <div class="task-list">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>任务管理</span>
          <el-select v-model="filter" style="width:120px" @change="loadTasks">
            <el-option label="全部" value="" />
            <el-option label="等待" value="pending" />
            <el-option label="运行中" value="processing" />
            <el-option label="完成" value="done" />
            <el-option label="失败" value="failed" />
          </el-select>
        </div>
      </template>
      <el-table :data="tasks" stripe v-loading="loading">
        <el-table-column label="状态" width="80">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="name" label="需求" />
        <el-table-column label="优先级" width="70">
          <template #default="{ row }">P={{ row.priority || 0 }}</template>
        </el-table-column>
        <el-table-column label="耗时" width="80">
          <template #default="{ row }">
            {{ row.elapsed_seconds ? row.elapsed_seconds.toFixed(1) + 's' : '--' }}
          </template>
        </el-table-column>
        <el-table-column label="项目" width="180">
          <template #default="{ row }">{{ (row.project_dir || '').slice(-25) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="150">
          <template #default="{ row }">
            <el-button link type="primary" @click="viewReport(row)" v-if="row.status === 'done'">报告</el-button>
            <el-button link type="warning" @click="retryTask(row)" v-if="row.status === 'failed'">重试</el-button>
            <el-button link type="danger" @click="cancelTask(row)" v-if="row.status === 'pending'">取消</el-button>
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
const filter = ref('')

async function loadTasks() {
  loading.value = true
  try {
    const params = filter.value ? { status: filter.value } : {}
    const { data } = await axios.get('/api/tasks', { params })
    tasks.value = data.reverse()
  } catch { /* ignore */ }
  finally { loading.value = false }
}

async function cancelTask(row: any) {
  await axios.post(`/api/tasks/${row.id}/cancel`)
  await loadTasks()
}

async function retryTask(row: any) {
  await axios.post(`/api/tasks/${row.id}/retry`)
  await loadTasks()
}

async function viewReport(row: any) {
  try {
    const { data } = await axios.get(`/api/tasks/${row.id}/report`)
    alert(data.content)
  } catch {
    alert('报告未找到')
  }
}

function statusType(s: string) {
  const m: Record<string, string> = { pending: 'info', processing: 'warning', done: 'success', failed: 'danger' }
  return m[s] || 'info'
}
function statusLabel(s: string) {
  const m: Record<string, string> = { pending: '等待', processing: '运行中', done: '完成', failed: '失败' }
  return m[s] || s
}

onMounted(loadTasks)
</script>

<style scoped>
.task-list { max-width: 1000px; margin: 0 auto; }
.card-header { display: flex; justify-content: space-between; align-items: center; }
</style>
