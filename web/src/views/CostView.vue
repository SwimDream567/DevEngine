<template>
  <div class="cost-view" v-loading="loading">
    <!-- 统计卡片 -->
    <el-row :gutter="16" class="stat-row">
      <el-col :span="6">
        <div class="stat-card">
          <div class="stat-icon" style="color:#409eff"><el-icon :size="24"><Coin /></el-icon></div>
          <div>
            <div class="stat-value">{{ fmt(summary.total_tokens) }}</div>
            <div class="stat-label">总 Token</div>
          </div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="stat-card">
          <div class="stat-icon" style="color:#67C23A"><el-icon :size="24"><Tickets /></el-icon></div>
          <div>
            <div class="stat-value">{{ fmt(summary.total_prompt_tokens) }}</div>
            <div class="stat-label">提示 Token</div>
          </div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="stat-card">
          <div class="stat-icon" style="color:#E6A23C"><el-icon :size="24"><ChatDotSquare /></el-icon></div>
          <div>
            <div class="stat-value">{{ fmt(summary.total_completion_tokens) }}</div>
            <div class="stat-label">补全 Token</div>
          </div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="stat-card">
          <div class="stat-icon" style="color:#F56C6C"><el-icon :size="24"><Connection /></el-icon></div>
          <div>
            <div class="stat-value">{{ fmt(summary.total_calls) }}</div>
            <div class="stat-label">API 调用次数</div>
          </div>
        </div>
      </el-col>
    </el-row>

    <!-- 模型分布 -->
    <div class="panel">
      <h3>模型消耗分布</h3>
      <div v-if="Object.keys(summary.by_model).length" class="model-list">
        <div v-for="(data, model) in summary.by_model" :key="model" class="model-row">
          <div class="model-name">{{ model }}</div>
          <el-progress
            :percentage="calcPct(data.prompt_tokens + data.completion_tokens)"
            :stroke-width="18"
            :format="() => fmt(data.prompt_tokens + data.completion_tokens)"
          />
          <div class="model-detail">
            <span>提示: {{ fmt(data.prompt_tokens) }}</span>
            <span>补全: {{ fmt(data.completion_tokens) }}</span>
            <span>调用: {{ data.calls }}次</span>
          </div>
        </div>
      </div>
      <EmptyState v-else description="暂无消耗数据" />
    </div>

    <!-- 任务数 -->
    <div class="panel">
      <h3>概览</h3>
      <div class="overview-grid">
        <div class="overview-item">
          <span class="ov-value">{{ summary.task_count }}</span>
          <span class="ov-label">已处理任务</span>
        </div>
        <div class="overview-item">
          <span class="ov-value">{{ summary.task_count ? fmt(Math.round(summary.total_tokens / summary.task_count)) : 0 }}</span>
          <span class="ov-label">平均 Token/任务</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchCostSummary } from '../api'
import EmptyState from '../components/EmptyState.vue'
import type { CostSummary } from '../types'

const loading = ref(false)
const summary = reactive<CostSummary>({
  total_prompt_tokens: 0,
  total_completion_tokens: 0,
  total_tokens: 0,
  total_calls: 0,
  by_model: {},
  task_count: 0,
  updated_at: '',
})

function fmt(n: number) {
  return (n || 0).toLocaleString()
}

function calcPct(tokens: number) {
  const total = summary.total_tokens || 1
  return Math.round(((tokens || 0) / total) * 100)
}

onMounted(async () => {
  loading.value = true
  try {
    const data = await fetchCostSummary()
    Object.assign(summary, data)
  } catch { ElMessage.error('加载消耗数据失败') }
  finally { loading.value = false }
})
</script>

<style scoped>
.stat-row { margin-bottom: 16px; }
.stat-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border-radius: 20px;
  padding: 16px 20px;
  display: flex;
  align-items: center;
  gap: 12px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.65);
  transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
}
.stat-card:hover {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.1));
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.9);
  transform: translateY(-2px);
}
.stat-value { font-size: 24px; font-weight: 700; color: var(--text-primary); }
.stat-label { font-size: 12px; color: var(--text-muted); margin-top: 2px; }

.panel {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border-radius: 20px;
  padding: 20px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  margin-bottom: 16px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
}
.panel:hover {
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.8);
}
.panel h3 { font-size: 15px; font-weight: 600; margin-bottom: 16px; color: var(--text-primary); }

.model-list { }
.model-row { margin-bottom: 16px; }
.model-name { font-size: 14px; font-weight: 500; color: var(--text-primary); margin-bottom: 6px; }
.model-detail {
  display: flex; gap: 16px;
  font-size: 12px; color: var(--text-muted); margin-top: 4px;
}

.overview-grid { display: flex; gap: 32px; }
.overview-item { text-align: center; }
.ov-value { display: block; font-size: 28px; font-weight: 700; color: var(--accent); }
.ov-label { font-size: 13px; color: var(--text-muted); }
</style>
