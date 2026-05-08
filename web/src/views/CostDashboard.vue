<template>
  <div class="cost-dashboard">
    <el-row :gutter="20">
      <el-col :span="8">
        <el-card>
          <template #header>Token 总量</template>
          <div class="stat-value">{{ formatNumber(summary.total_tokens) }}</div>
          <div class="stat-sub">提示: {{ formatNumber(summary.total_prompt_tokens) }} | 补全: {{ formatNumber(summary.total_completion_tokens) }}</div>
        </el-card>
      </el-col>
      <el-col :span="8">
        <el-card>
          <template #header>API 调用次数</template>
          <div class="stat-value">{{ summary.total_calls }}</div>
          <div class="stat-sub">任务数: {{ summary.task_count }}</div>
        </el-card>
      </el-col>
      <el-col :span="8">
        <el-card>
          <template #header>模型分布</template>
          <div v-for="(data, model) in summary.by_model" :key="model" class="model-row">
            <span>{{ model }}</span>
            <el-progress :percentage="calcPct(data.total_tokens || 0)" :stroke-width="14" />
          </div>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import axios from 'axios'

const summary = ref<any>({})

async function loadCosts() {
  try {
    const { data } = await axios.get('/api/costs/summary')
    summary.value = data
  } catch { /* ignore */ }
}

function formatNumber(n: number) {
  return (n || 0).toLocaleString()
}

function calcPct(tokens: number) {
  const total = summary.value.total_tokens || 1
  return Math.round((tokens / total) * 100)
}

onMounted(loadCosts)
</script>

<style scoped>
.cost-dashboard { max-width: 1000px; margin: 0 auto; }
.stat-value { font-size: 32px; font-weight: bold; color: #409eff; }
.stat-sub { color: #909399; font-size: 13px; margin-top: 8px; }
.model-row { margin-bottom: 8px; display: flex; align-items: center; gap: 8px; }
.model-row span { min-width: 120px; font-size: 13px; }
</style>
