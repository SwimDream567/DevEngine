<template>
  <div class="dashboard">
    <!-- 统计卡片 -->
    <el-row :gutter="16" class="stat-row">
      <el-col :span="6" v-for="(stat, i) in stats" :key="stat.label">
        <div class="stat-card anim-card" :style="{ borderLeft: `3px solid ${stat.color}`, animationDelay: `${i * 40}ms` }">
          <div class="stat-icon" :style="{ color: stat.color }">
            <el-icon :size="28"><component :is="stat.icon" /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value">{{ stat.value }}</div>
            <div class="stat-label">{{ stat.label }}</div>
          </div>
        </div>
      </el-col>
    </el-row>

    <!-- 双列布局 -->
    <el-row :gutter="16" class="main-row">
      <!-- 左：最近任务 -->
      <el-col :span="14">
        <div class="panel anim-card" style="animation-delay:60ms">
          <div class="panel-header">
            <h3>最近任务</h3>
            <el-button text type="primary" @click="$router.push('/tasks')">查看全部</el-button>
          </div>
          <div class="task-list" v-loading="loading">
            <div v-if="!tasks.length" class="empty-state">
              <EmptyState description="暂无任务，点击右上角提交新需求" />
            </div>
            <div
              v-for="(task, idx) in tasks.slice(0, 8)"
              :key="task.id"
              class="task-row anim-card"
              :style="{ animationDelay: `${idx * 30 + 80}ms` }"
              @click="$router.push(`/tasks/${task.id}`)"
            >
              <div class="task-status-dot" :style="{ background: statusColor(task.status) }"></div>
              <div class="task-info">
                <div class="task-name">{{ task.name }}</div>
                <div class="task-meta">
                  <span>P={{ task.priority }}</span>
                  <span v-if="task.elapsed_seconds">{{ task.elapsed_seconds.toFixed(0) }}s</span>
                  <span>{{ formatTime(task.created_at) }}</span>
                </div>
              </div>
              <el-tag size="small" :color="statusColor(task.status)" effect="dark" style="border:none">
                {{ statusLabel(task.status) }}
              </el-tag>
            </div>
          </div>
        </div>
      </el-col>

      <!-- 右：Agent 活跃 + 快速操作 -->
      <el-col :span="10">
        <div class="panel anim-card" style="animation-delay:120ms">
          <div class="panel-header">
            <h3>Agent 活跃状态</h3>
          </div>
          <div class="agent-grid">
            <div v-for="agent in agents" :key="agent.key" class="agent-item">
              <div class="agent-dot" :class="{ active: agent.status === 'working' }"></div>
              <div class="agent-name">{{ agent.name }}</div>
              <div class="agent-model">{{ agent.model }}</div>
            </div>
          </div>
        </div>

        <div class="panel anim-card" style="margin-top:16px;animation-delay:180ms">
          <div class="panel-header"><h3>快速操作</h3></div>
          <div class="quick-actions">
            <el-button @click="$router.push('/submit')" type="primary" plain style="width:100%">
              <el-icon><EditPen /></el-icon> 提交新开发需求
            </el-button>
            <el-button @click="$router.push('/tasks')" plain style="width:100%;margin-top:8px;margin-left:0">
              <el-icon><Grid /></el-icon> 打开任务看板
            </el-button>
          </div>
        </div>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch, onUnmounted } from 'vue'
import { fetchTasks, fetchAgents } from '../api'
import { ElMessage } from 'element-plus'
import { wsTasks, wsConnected } from '../stores/wsStore'
import EmptyState from '../components/EmptyState.vue'
import type { Task, AgentInfo } from '../types'
import { STATUS_CONFIG } from '../types'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import 'dayjs/locale/zh-cn'

dayjs.extend(relativeTime)
dayjs.locale('zh-cn')

const tasks = ref<Task[]>([])
const loading = ref(false)
const agents = ref<AgentInfo[]>([])

// 有 processing 任务时标记相关 Agent
const stats = computed(() => {
  const pending = tasks.value.filter(t => t.status === 'pending').length
  const processing = tasks.value.filter(t => t.status === 'processing').length
  const done = tasks.value.filter(t => t.status === 'done').length
  const failed = tasks.value.filter(t => t.status === 'failed').length
  return [
    { label: '待处理', value: pending, color: '#909399', icon: 'Clock' },
    { label: '执行中', value: processing, color: '#E6A23C', icon: 'Loading' },
    { label: '已完成', value: done, color: '#67C23A', icon: 'CircleCheck' },
    { label: '失败', value: failed, color: '#F56C6C', icon: 'CircleClose' },
  ]
})

function statusColor(s: string) { return STATUS_CONFIG[s as keyof typeof STATUS_CONFIG]?.color || '#909399' }
function statusLabel(s: string) { return STATUS_CONFIG[s as keyof typeof STATUS_CONFIG]?.label || s }
function formatTime(t: string | null) { return t ? dayjs(t).fromNow() : '--' }

// WebSocket 推送时自动更新任务
watch(wsTasks, (newTasks) => {
  if (newTasks.length > 0) tasks.value = newTasks
})

// 30 秒轮询作为 fallback
let pollTimer: ReturnType<typeof setInterval> | null = null

async function loadAll() {
  loading.value = true
  try {
    const [taskData, agentData] = await Promise.all([fetchTasks(), fetchAgents()])
    tasks.value = taskData
    agents.value = agentData
  } catch {
    ElMessage.error('加载任务失败')
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  loadAll()
  pollTimer = setInterval(() => {
    loadAll()
  }, 30000)
})

onUnmounted(() => {
  if (pollTimer) clearInterval(pollTimer)
})
</script>

<style scoped>
.stat-row { margin-bottom: 16px; }
.stat-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border-radius: 20px;
  padding: 18px 20px;
  display: flex;
  align-items: center;
  gap: 16px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.65);
  position: relative;
  overflow: hidden;
  transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
}
.stat-card:hover {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.1));
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.9);
  transform: translateY(-2px);
}
.stat-card::after {
  content: '';
  position: absolute;
  top: 0; right: 0;
  width: 80px; height: 80px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(64, 158, 255, 0.06), transparent 70%);
  transform: translate(30%, -30%);
}
.stat-icon { opacity: 0.9; }
.stat-value { font-size: 32px; font-weight: 800; color: var(--text-primary); line-height: 1; font-variant-numeric: tabular-nums; }
.stat-label { font-size: 12px; color: var(--text-muted); margin-top: 4px; letter-spacing: 0.3px; }

.panel {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border-radius: 20px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.08);
  transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
}
.panel:hover {
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.8);
}
.panel-header {
  padding: 14px 20px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.35);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.panel-header h3 { font-size: 14px; font-weight: 600; color: var(--text-primary); letter-spacing: 0.3px; }

.task-list { padding: 8px 12px; max-height: 420px; overflow-y: auto; }
.task-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 8px;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.task-row:hover {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.04));
}
.task-status-dot {
  width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0;
  box-shadow: 0 0 6px currentColor;
}
.task-info { flex: 1; min-width: 0; }
.task-name { font-size: 14px; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.task-meta { font-size: 12px; color: var(--text-muted); margin-top: 2px; display: flex; gap: 12px; }

.agent-grid { padding: 12px 16px; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.agent-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 10px;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.06));
  border: 1px solid rgba(255, 255, 255, 0.45);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}
.agent-item:hover {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border-color: rgba(255, 255, 255, 0.08);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}
.agent-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--text-placeholder); flex-shrink: 0; }
.agent-dot.active {
  background: var(--success);
  box-shadow: 0 0 8px rgba(103,194,58,0.6);
  animation: pulse 2s infinite;
}
.agent-name { font-size: 13px; color: var(--text-primary); font-weight: 500; flex: 1; }
.agent-model { font-size: 11px; color: var(--text-muted); font-family: 'Consolas', 'SF Mono', monospace; }

.quick-actions { padding: 16px 20px; }

.empty-state { padding: 40px 0; }

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
</style>
