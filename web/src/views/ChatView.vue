<template>
  <div class="chat-view">
    <el-card class="input-card">
      <template #header>描述你的需求</template>
      <el-input
        v-model="requirement"
        type="textarea"
        :rows="4"
        placeholder="描述你想要开发的功能..."
      />
      <div class="form-row">
        <el-input v-model="projectDir" placeholder="项目目录 (如 D:/code/my-project)" style="flex:1" />
        <el-select v-model="priority" style="width:120px">
          <el-option label="普通 (0)" :value="0" />
          <el-option label="高 (5)" :value="5" />
          <el-option label="紧急 (10)" :value="10" />
        </el-select>
        <el-button type="primary" @click="submitTask" :loading="submitting">
          提交开发
        </el-button>
      </div>
    </el-card>

    <el-card class="history-card" v-if="recentTasks.length">
      <template #header>最近需求</template>
      <el-table :data="recentTasks" stripe>
        <el-table-column prop="name" label="需求" />
        <el-table-column prop="status" label="状态" width="100">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="耗时" width="80">
          <template #default="{ row }">
            {{ row.elapsed_seconds ? row.elapsed_seconds.toFixed(1) + 's' : '--' }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80">
          <template #default="{ row }">
            <el-button link type="primary" @click="viewTask(row)">查看</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import axios from 'axios'

const requirement = ref('')
const projectDir = ref('')
const priority = ref(0)
const submitting = ref(false)
const recentTasks = ref<any[]>([])

async function submitTask() {
  if (!requirement.value.trim()) return
  submitting.value = true
  try {
    await axios.post('/api/tasks', {
      name: requirement.value.slice(0, 30),
      description: requirement.value,
      project_dir: projectDir.value || undefined,
      priority: priority.value,
    })
    requirement.value = ''
    await loadRecent()
  } catch (e: any) {
    alert('提交失败: ' + (e.response?.data?.detail || e.message))
  } finally {
    submitting.value = false
  }
}

async function loadRecent() {
  try {
    const { data } = await axios.get('/api/tasks')
    recentTasks.value = data.slice(-10).reverse()
  } catch { /* ignore */ }
}

function statusType(s: string) {
  const m: Record<string, string> = { pending: 'info', processing: 'warning', done: 'success', failed: 'danger' }
  return m[s] || 'info'
}
function statusLabel(s: string) {
  const m: Record<string, string> = { pending: '等待', processing: '运行中', done: '完成', failed: '失败' }
  return m[s] || s
}
function viewTask(row: any) {
  // 简化：alert 展示详情
  alert(JSON.stringify(row, null, 2))
}

onMounted(loadRecent)
</script>

<style scoped>
.chat-view { max-width: 800px; margin: 0 auto; }
.form-row { display: flex; gap: 12px; margin-top: 12px; align-items: center; }
.history-card { margin-top: 20px; }
</style>
