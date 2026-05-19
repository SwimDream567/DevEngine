<template>
  <slot v-if="!error" />
  <div v-else class="error-boundary">
    <div class="error-card">
      <div class="error-icon">!</div>
      <h2 class="error-title">页面出现异常</h2>
      <p class="error-message">{{ error.message || '未知错误' }}</p>
      <div class="error-actions">
        <el-button type="primary" @click="retry">重试</el-button>
        <el-button @click="goHome">返回首页</el-button>
      </div>
      <details class="error-details">
        <summary>错误详情</summary>
        <pre>{{ error.stack }}</pre>
      </details>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onErrorCaptured } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const error = ref<Error | null>(null)

onErrorCaptured((err: Error) => {
  error.value = err
  console.error('[ErrorBoundary]', err)
  return false // stop propagation
})

function retry() {
  error.value = null
}

function goHome() {
  error.value = null
  router.push('/dashboard')
}
</script>

<style scoped>
.error-boundary {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 400px;
  padding: 40px 20px;
}
.error-card {
  text-align: center;
  max-width: 480px;
  padding: 40px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(2px);
  border: 1px solid rgba(255, 255, 255, 0.8);
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6);
}
.error-icon {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: linear-gradient(135deg, rgba(245, 108, 108, 0.15), rgba(245, 108, 108, 0.08));
  color: #F56C6C;
  font-size: 28px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto 20px;
  border: 1px solid rgba(245, 108, 108, 0.2);
}
.error-title {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 8px;
}
.error-message {
  font-size: 14px;
  color: var(--text-secondary);
  margin-bottom: 24px;
  word-break: break-word;
}
.error-actions {
  display: flex;
  gap: 12px;
  justify-content: center;
  margin-bottom: 20px;
}
.error-details {
  text-align: left;
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 16px;
}
.error-details summary {
  cursor: pointer;
  user-select: none;
}
.error-details pre {
  margin-top: 8px;
  padding: 12px;
  background: rgba(0, 0, 0, 0.04);
  border-radius: 8px;
  overflow-x: auto;
  font-size: 11px;
  line-height: 1.5;
  max-height: 200px;
}
</style>
