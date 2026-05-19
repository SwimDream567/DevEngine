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
              <el-button v-if="task.status === 'processing'" text type="warning" size="small" @click.stop="doRetry(task)">
                重启
              </el-button>
              <el-button v-if="task.status === 'processing'" text type="danger" size="small" @click.stop="doCancel(task)">
                取消
              </el-button>
              <el-button v-if="task.status === 'failed'" text type="warning" size="small" @click.stop="doRetry(task)">
                重试
              </el-button>
              <el-button v-if="task.status === 'cancelled'" text type="warning" size="small" @click.stop="doRetry(task)">
                重试
              </el-button>
              <el-button v-if="task.status !== 'done'" text type="danger" size="small" @click.stop="doDelete(task)">
                删除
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
        <el-table-column label="操作" width="180" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click.stop="$router.push(`/tasks/${row.id}`)">详情</el-button>
            <el-button v-if="row.status === 'failed' || row.status === 'cancelled' || row.status === 'processing'" link type="warning" size="small" @click.stop="doRetry(row)">{{ row.status === 'processing' ? '重启' : '重试' }}</el-button>
            <el-button v-if="row.status === 'pending' || row.status === 'processing'" link type="danger" size="small" @click.stop="doCancel(row)">取消</el-button>
            <el-button v-if="row.status !== 'done'" link type="danger" size="small" @click.stop="doDelete(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import { fetchTasks, cancelTask, retryTask, deleteTask } from '../api'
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
  allTasks.value = newTasks
}, { immediate: true })

const columns = computed(() => {
  const cols: { status: TaskStatus; label: string; color: string; tasks: Task[] }[] = [
    { status: 'pending', label: '待处理', color: '#909399', tasks: [] },
    { status: 'processing', label: '执行中', color: '#E6A23C', tasks: [] },
    { status: 'done', label: '已完成', color: '#67C23A', tasks: [] },
    { status: 'failed', label: '失败', color: '#F56C6C', tasks: [] },
    { status: 'cancelled', label: '已取消', color: '#C0C4CC', tasks: [] },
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
  const done = [r.plan, r.scaffold ?? r.code_fe, r.code_fe && r.code_be, r.verify ?? r.commit, r.fix ?? r.commit, r.commit].filter(Boolean).length
  return Math.round((done / 6) * 100)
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
    await ElMessageBox.confirm('确定取消此任务？', '确认', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await cancelTask(task.id)
    await loadTasks()
  } catch (e: any) {
    if (e === 'cancel' || e?.message === 'cancel') return
    ElMessage.error('取消失败')
  }
}

async function doRetry(task: Task) {
  try {
    await ElMessageBox.confirm('确定重试此任务？', '确认', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await retryTask(task.id)
    await loadTasks()
  } catch (e: any) {
    if (e === 'cancel' || e?.message === 'cancel') return
    ElMessage.error('重试失败')
  }
}

async function doDelete(task: Task) {
  try {
    await ElMessageBox.confirm(`确定删除任务「${task.name}」？此操作不可恢复。`, '删除确认', {
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await deleteTask(task.id)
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
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.06));
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 12px;
  padding: 8px 12px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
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
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.06));
  border-radius: 14px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.06);
  display: flex;
  flex-direction: column;
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-top: 3px solid transparent;
  transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
}
.column-header {
  padding: 12px 16px;
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.35);
}
.column-dot {
  width: 8px; height: 8px; border-radius: 50%;
  box-shadow: 0 0 6px currentColor;
}
.column-title { font-size: 14px; font-weight: 600; color: var(--text-primary); flex: 1; }
.column-count {
  font-size: 12px;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.04));
  color: var(--text-secondary);
  padding: 2px 10px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  font-weight: 600;
}
.column-body { flex: 1; padding: 8px; overflow-y: auto; }
.column-empty {
  text-align: center;
  padding: 40px 16px;
  color: var(--text-placeholder);
  font-size: 13px;
}

/* 任务卡片 — Liquid Glass */
.task-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border: 1px solid rgba(255, 255, 255, 0.65);
  border-radius: 14px;
  padding: 12px;
  margin-bottom: 8px;
  cursor: pointer;
  transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
  animation: card-in 0.3s ease-out both;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.1);
}
.task-card:hover {
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.8);
  border-color: rgba(255, 255, 255, 0.8);
  transform: translateY(-2px);
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.1));
}

/* transition-group 列表动画 */
.card-list-enter-active { transition: all 0.3s ease; }
.card-list-leave-active { transition: all 0.2s ease; }
.card-list-enter-from { opacity: 0; transform: translateX(-20px); }
.card-list-leave-to { opacity: 0; transform: translateX(20px); }
.card-list-move { transition: transform 0.3s ease; }

/* 执行中卡片呼吸 — Liquid Glass 发光 */
.task-card.processing {
  border-color: rgba(230,162,60,0.4);
  animation: card-breathe 2.5s ease-in-out infinite;
}
@keyframes card-breathe {
  0%, 100% {
    border-color: rgba(230,162,60,0.15);
    box-shadow: 0 0 0 0 rgba(230,162,60,0.0), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }
  50% {
    border-color: rgba(230,162,60,0.6);
    box-shadow: 0 0 24px 4px rgba(230,162,60,0.12), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  }
}
.card-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.card-priority {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 6px;
  font-weight: 600;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.04));
  color: var(--text-muted);
  border: 1px solid rgba(255, 255, 255, 0.35);
}
.card-priority.priority-10 {
  background: linear-gradient(135deg, rgba(245,108,108,0.2), rgba(245,108,108,0.08));
  color: var(--danger);
  border-color: rgba(245,108,108,0.2);
}
.card-priority.priority-5 {
  background: linear-gradient(135deg, rgba(230,162,60,0.2), rgba(230,162,60,0.08));
  color: var(--warning);
  border-color: rgba(230,162,60,0.2);
}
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

/* 列表模式 — Liquid Glass */
.list-view {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 20px;
  padding: 16px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}
.list-priority { font-weight: 600; }
</style>
