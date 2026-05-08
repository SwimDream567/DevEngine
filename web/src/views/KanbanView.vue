<template>
  <div class="kanban">
    <div class="kanban-toolbar">
      <el-radio-group v-model="viewMode" size="small">
        <el-radio-button value="kanban">看板</el-radio-button>
        <el-radio-button value="list">列表</el-radio-button>
      </el-radio-group>
      <el-button size="small" @click="loadTasks" :icon="Refresh" :loading="loading">刷新</el-button>
    </div>

    <!-- 看板模式 -->
    <div v-if="viewMode === 'kanban'" class="kanban-board">
      <div v-for="col in columns" :key="col.status" class="kanban-column">
        <div class="column-header" :style="{ borderTopColor: col.color }">
          <span class="column-dot" :style="{ background: col.color }"></span>
          <span class="column-title">{{ col.label }}</span>
          <span class="column-count">{{ col.tasks.length }}</span>
        </div>
        <div class="column-body">
          <transition-group name="card-list" tag="div">
          <div
            v-for="(task, idx) in col.tasks"
            :key="task.id"
            class="task-card"
            :class="{ processing: task.status === 'processing' }"
            :style="{ animationDelay: `${idx * 40}ms` }"
            @click="$router.push(`/tasks/${task.id}`)"
          >
            <div class="card-header">
              <span class="card-priority" :class="'priority-' + task.priority">
                P{{ task.priority }}
              </span>
              <span class="card-time">{{ formatTime(task.created_at) }}</span>
            </div>
            <div class="card-title">{{ task.name }}</div>
            <div class="card-desc" v-if="task.description && task.description !== task.name">
              {{ task.description.slice(0, 60) }}{{ task.description.length > 60 ? '...' : '' }}
            </div>
            <div class="card-footer">
              <span class="card-dir" v-if="task.project_dir">
                📁 {{ task.project_dir.split('/').pop() || task.project_dir.split('\\').pop() }}
              </span>
              <span class="card-elapsed" v-if="task.elapsed_seconds">
                ⏱ {{ formatElapsed(task.elapsed_seconds) }}
              </span>
              <!-- 进度条 (processing 状态) -->
              <div v-if="task.status === 'processing' && task.result_summary" class="card-progress">
                <el-progress
                  :percentage="progressPct(task.result_summary)"
                  :stroke-width="4"
                  :show-text="false"
                  :color="progressColor(task.result_summary)"
                />
              </div>
            </div>
            <div class="card-actions">
              <el-button v-if="task.status === 'pending'" text type="danger" size="small" @click.stop="doCancel(task)">
                取消
              </el-button>
              <el-button v-if="task.status === 'failed'" text type="warning" size="small" @click.stop="doRetry(task)">
                重试
              </el-button>
            </div>
          </div>
          </transition-group>
          <div v-if="!col.tasks.length" class="column-empty">
            暂无{{ col.label }}任务
          </div>
        </div>
      </div>
    </div>

    <!-- 列表模式 -->
    <div v-else class="list-view">
      <el-table :data="allTasks" stripe v-loading="loading" @row-click="(row: any) => $router.push(`/tasks/${row.id}`)" style="cursor:pointer">
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag :color="statusColor(row.status)" effect="dark" size="small" style="border:none">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="name" label="需求名称" min-width="200" show-overflow-tooltip />
        <el-table-column label="优先级" width="80" align="center">
          <template #default="{ row }">
            <span class="list-priority" :style="{ color: priorityColor(row.priority) }">P{{ row.priority }}</span>
          </template>
        </el-table-column>
        <el-table-column label="耗时" width="90" align="center">
          <template #default="{ row }">
            {{ row.elapsed_seconds ? formatElapsed(row.elapsed_seconds) : '--' }}
          </template>
        </el-table-column>
        <el-table-column label="项目" width="150" show-overflow-tooltip>
          <template #default="{ row }">
            {{ row.project_dir ? row.project_dir.split(/[\\/]/).pop() : '--' }}
          </template>
        </el-table-column>
        <el-table-column label="提交时间" width="160">
          <template #default="{ row }">{{ formatTime(row.created_at) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click.stop="$router.push(`/tasks/${row.id}`)">详情</el-button>
            <el-button v-if="row.status === 'failed'" link type="warning" size="small" @click.stop="doRetry(row)">重试</el-button>
            <el-button v-if="row.status === 'pending'" link type="danger" size="small" @click.stop="doCancel(row)">取消</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { fetchTasks, cancelTask, retryTask } from '../api'
import type { Task, TaskStatus, TaskResultSummary } from '../types'
import { STATUS_CONFIG } from '../types'
import { wsTasks } from '../stores/wsStore'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import 'dayjs/locale/zh-cn'

dayjs.extend(relativeTime)
dayjs.locale('zh-cn')

const allTasks = ref<Task[]>([])
const loading = ref(false)
const viewMode = ref<'kanban' | 'list'>('kanban')

// WebSocket 推送时自动更新（无感刷新）
watch(wsTasks, (newTasks) => {
  if (newTasks.length > 0) allTasks.value = newTasks
}, { immediate: true })

const columns = computed(() => {
  const cols: { status: TaskStatus; label: string; color: string; tasks: Task[] }[] = [
    { status: 'pending', label: '待处理', color: '#909399', tasks: [] },
    { status: 'processing', label: '执行中', color: '#E6A23C', tasks: [] },
    { status: 'done', label: '已完成', color: '#67C23A', tasks: [] },
    { status: 'failed', label: '失败', color: '#F56C6C', tasks: [] },
  ]
  for (const t of allTasks.value) {
    const col = cols.find(c => c.status === t.status)
    if (col) col.tasks.push(t)
    else cols[0].tasks.push(t) // 未知状态归入待处理
  }
  return cols
})

function statusColor(s: string) { return STATUS_CONFIG[s as TaskStatus]?.color || '#909399' }
function statusLabel(s: string) { return STATUS_CONFIG[s as TaskStatus]?.label || s }
function formatTime(t: string | null) { return t ? dayjs(t).format('MM-DD HH:mm') : '--' }
function formatElapsed(s: number) {
  if (s < 60) return `${s.toFixed(0)}s`
  if (s < 3600) return `${(s / 60).toFixed(1)}m`
  return `${(s / 3600).toFixed(1)}h`
}
function priorityColor(p: number) { return p >= 10 ? 'var(--danger)' : p >= 5 ? 'var(--warning)' : 'var(--text-muted)' }

function progressPct(r: TaskResultSummary) {
  const done = [r.plan, r.code_fe, r.code_be, r.commit].filter(Boolean).length
  return Math.round((done / 4) * 100)
}
function progressColor(r: TaskResultSummary) {
  const pct = progressPct(r)
  return pct === 100 ? '#67C23A' : '#409eff'
}

async function loadTasks() {
  loading.value = true
  try { allTasks.value = await fetchTasks() }
  catch { /* ignore */ }
  finally { loading.value = false }
}

async function doCancel(task: Task) {
  try {
    await cancelTask(task.id)
    await loadTasks()
  } catch { /* ignore */ }
}

async function doRetry(task: Task) {
  try {
    await retryTask(task.id)
    await loadTasks()
  } catch { /* ignore */ }
}

onMounted(loadTasks)
// 刷新按钮仍然可用
</script>

<style scoped>
.kanban-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

/* 看板模式 */
.kanban-board {
  display: flex;
  gap: 16px;
  min-height: calc(100vh - 180px);
}
.kanban-column {
  flex: 1;
  min-width: 0;
  background: var(--bg-card);
  border-radius: 10px;
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border-light);
  border-top: 3px solid transparent;
}
.column-header {
  padding: 12px 16px;
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid var(--border-light);
}
.column-dot { width: 8px; height: 8px; border-radius: 50%; }
.column-title { font-size: 14px; font-weight: 600; color: var(--text-primary); flex: 1; }
.column-count {
  font-size: 12px;
  background: var(--bg-muted);
  color: var(--text-secondary);
  padding: 1px 8px;
  border-radius: 10px;
}
.column-body { flex: 1; padding: 8px; overflow-y: auto; }
.column-empty {
  text-align: center;
  padding: 40px 16px;
  color: var(--text-placeholder);
  font-size: 13px;
}

/* 任务卡片 */
.task-card {
  background: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: 10px;
  padding: 12px;
  margin-bottom: 8px;
  cursor: pointer;
  transition: all 0.2s;
  animation: card-in 0.3s ease-out both;
}
.task-card:hover { box-shadow: var(--shadow-md); border-color: var(--text-muted); transform: translateY(-1px); }

/* transition-group 列表动画 */
.card-list-enter-active { transition: all 0.3s ease; }
.card-list-leave-active { transition: all 0.2s ease; }
.card-list-enter-from { opacity: 0; transform: translateX(-20px); }
.card-list-leave-to { opacity: 0; transform: translateX(20px); }
.card-list-move { transition: transform 0.3s ease; }

/* 执行中卡片呼吸 */
.task-card.processing {
  border-color: rgba(230,162,60,0.5);
  animation: card-breathe 2.5s ease-in-out infinite;
}
@keyframes card-breathe {
  0%, 100% { border-color: rgba(230,162,60,0.2); box-shadow: 0 0 0 0 rgba(230,162,60,0.0); }
  50% { border-color: rgba(230,162,60,0.9); box-shadow: 0 0 20px 4px rgba(230,162,60,0.18); }
}
.card-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.card-priority {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  font-weight: 600;
  background: var(--bg-muted);
  color: var(--text-muted);
}
.card-priority.priority-10 { background: rgba(245,108,108,0.15); color: var(--danger); }
.card-priority.priority-5 { background: rgba(230,162,60,0.15); color: var(--warning); }
.card-time { font-size: 11px; color: var(--text-placeholder); }
.card-title { font-size: 14px; font-weight: 500; color: var(--text-primary); margin-bottom: 4px; }
.card-desc { font-size: 12px; color: var(--text-muted); line-height: 1.4; }
.card-footer {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-muted);
}
.card-progress { flex: 1; }
.card-actions { margin-top: 8px; display: flex; gap: 4px; }

/* 列表模式 */
.list-view { background: var(--bg-card); border-radius: 10px; padding: 16px; box-shadow: var(--shadow-sm); border: 1px solid var(--border-light); }
.list-priority { font-weight: 600; }
</style>
