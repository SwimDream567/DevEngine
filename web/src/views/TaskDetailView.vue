<template>
  <div class="task-detail" v-loading="loading">
    <!-- 顶部面包屑 -->
    <div class="back-row">
      <el-button text @click="$router.push('/tasks')" :icon="ArrowLeft">返回看板</el-button>
    </div>

    <div v-if="task" class="detail-layout">
      <!-- 左侧主内容 -->
      <div class="detail-main">
        <!-- 头部概览 -->
        <div class="hero-card anim-card">
          <div class="hero-top">
            <div class="hero-left">
              <span class="hero-status" :style="{ '--c': statusColor(task.status) }">
                <span class="status-dot"></span>
                {{ statusLabel(task.status) }}
              </span>
              <h1 class="hero-title">{{ task.name }}</h1>
            </div>
            <div class="hero-actions">
              <el-button v-if="task.status === 'done'" type="primary" size="small" @click="appendTask">
                <el-icon><Plus /></el-icon> 追加需求
              </el-button>
              <el-button v-if="task.status === 'failed'" type="warning" size="small" @click="doRetry">
                <el-icon><RefreshRight /></el-icon> 重新执行
              </el-button>
              <el-button v-if="task.status === 'pending'" type="danger" size="small" plain @click="doCancel">
                取消任务
              </el-button>
            </div>
          </div>

          <!-- 关键指标 -->
          <div class="meta-strip">
            <div class="meta-chip">
              <span class="meta-val" :style="{ color: priorityColor(task.priority) }">P{{ task.priority }}</span>
              <span class="meta-label">优先级</span>
            </div>
            <div class="meta-divider"></div>
            <div class="meta-chip">
              <span class="meta-val">{{ formatTime(task.created_at) }}</span>
              <span class="meta-label">提交时间</span>
            </div>
            <div class="meta-divider"></div>
            <div class="meta-chip">
              <span class="meta-val">{{ task.elapsed_seconds ? formatElapsed(task.elapsed_seconds) : '--' }}</span>
              <span class="meta-label">耗时</span>
            </div>
            <div class="meta-divider"></div>
            <div class="meta-chip">
              <span class="meta-val mono">{{ task.project_dir ? task.project_dir.split(/[\\/]/).pop() : '--' }}</span>
              <span class="meta-label">项目</span>
            </div>
          </div>

          <!-- 执行进度 -->
          <div v-if="task.result_summary" class="pipeline">
            <div
              v-for="(p, i) in progressItems"
              :key="p.label"
              class="pipeline-step"
              :class="{ done: p.done, active: !p.done && progressItems[i-1]?.done }"
              :style="{ animationDelay: `${i * 150 + 300}ms` }"
            >
              <span class="pipe-node">{{ p.done ? '✓' : i + 1 }}</span>
              <span class="pipe-label">{{ p.label }}</span>
              <span v-if="i < progressItems.length - 1" class="pipe-line" :class="{ filled: p.done }"></span>
            </div>
          </div>
        </div>

        <!-- 需求描述 -->
        <section class="content-section anim-card" style="animation-delay:100ms">
          <div class="section-header">
            <div class="section-indicator"></div>
            <h3 class="section-title">需求描述</h3>
          </div>
          <div class="desc-content markdown-body" v-html="renderedDescription"></div>
        </section>

        <!-- 错误信息 -->
        <section v-if="task.error" class="content-section error-section">
          <div class="section-header">
            <div class="section-indicator error"></div>
            <h3 class="section-title">错误信息</h3>
          </div>
          <pre class="error-text">{{ task.error }}</pre>
        </section>

        <!-- 开发报告 -->
        <section class="content-section anim-card" style="animation-delay:200ms">
          <div class="section-header">
            <div class="section-indicator"></div>
            <h3 class="section-title">开发报告</h3>
          </div>
          <div v-if="reportLoading" class="loading-hint">正在加载报告...</div>
          <div v-else-if="report" class="report-content markdown-body" v-html="renderedReport"></div>
          <div v-else class="empty-hint">报告尚未生成，任务完成后自动生成</div>
        </section>
      </div>

      <!-- 右侧文件树 -->
      <aside class="detail-side">
        <div class="side-card anim-card" style="animation-delay:150ms">
          <div class="side-header">
            <h3 class="side-title">生成文件</h3>
            <span class="file-count" v-if="totalFiles">{{ totalFiles }} 个</span>
          </div>
          <div v-if="filesLoading" class="loading-hint">正在扫描...</div>
          <div v-else-if="hasFiles" class="file-tree">
            <FileTreeNode :node="fileTree" :depth="0" />
          </div>
          <div v-else class="empty-hint">暂无生成文件</div>
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, h, defineComponent, watch, type PropType } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, RefreshRight, Plus } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { fetchTask, fetchTaskReport, fetchTaskFiles, cancelTask, retryTask } from '../api'
import { wsTasks } from '../stores/wsStore'
import type { Task } from '../types'
import { STATUS_CONFIG } from '../types'
import dayjs from 'dayjs'
import { marked } from 'marked'

const route = useRoute()
const router = useRouter()
const task = ref<Task | null>(null)
const report = ref<string | null>(null)
const fileTree = ref<Record<string, any>>({})
const loading = ref(false)
const reportLoading = ref(false)
const filesLoading = ref(false)

const FileTreeNode: ReturnType<typeof defineComponent> = defineComponent({
  name: 'FileTreeNode',
  props: {
    node: { type: Object as PropType<Record<string, any>>, required: true },
    depth: { type: Number, default: 0 },
  },
  setup(props) {
    const expanded = ref<Record<string, boolean>>({})

    // 文件扩展名 → 图标映射
    function fileIcon(name: string): string {
      const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
      const map: Record<string, string> = {
        java: '☕', vue: '💚', ts: '🔷', tsx: '🔷', js: '📙', jsx: '📙',
        xml: '📄', yml: '⚙️', yaml: '⚙️', html: '🌐', css: '🎨', scss: '🎨',
        sql: '🗃️', json: '📋', properties: '⚙️', py: '🐍', md: '📝', sh: '📜',
      }
      return map[ext] || '📄'
    }

    // 获取 CSS 变量实际值（深色模式兼容）
    function cssVar(name: string) {
      return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    }

    function toggle(name: string) {
      expanded.value[name] = !expanded.value[name]
    }

    return () => {
      const entries = Object.entries(props.node).sort(([, a], [, b]) => {
        const aDir = typeof a === 'object'
        const bDir = typeof b === 'object'
        if (aDir && !bDir) return -1
        if (!aDir && bDir) return 1
        return 0
      })
      return entries.map(([name, value]) => {
        const isDir = typeof value === 'object'
        const indent = props.depth * 18
        const isOpen = expanded.value[name] === true // 默认折叠

        if (isDir) {
          return h('div', { key: name }, [
              h('div', {
              style: {
                display: 'flex', alignItems: 'center', gap: '4px',
                padding: `3px 4px`, paddingLeft: indent + 'px',
                borderRadius: '4px', cursor: 'pointer',
                fontSize: '13px', lineHeight: '1.6',
                fontWeight: '500', color: cssVar('--text-primary'),
                userSelect: 'none',
              },
              onClick: () => toggle(name),
            }, [
              h('span', { style: { width: '14px', textAlign: 'center', fontSize: '11px', color: cssVar('--text-muted'), flexShrink: '0' } }, isOpen ? '▾' : '▸'),
              h('span', { style: { fontSize: '14px', flexShrink: '0', width: '18px', textAlign: 'center' } }, '📁'),
              h('span', { style: { flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, name),
              h('span', { style: { fontSize: '10px', color: cssVar('--text-muted'), background: cssVar('--bg-muted'), padding: '0 6px', borderRadius: '8px', flexShrink: '0', lineHeight: '18px' } }, `${Object.keys(value).length}`),
            ]),
            isOpen ? h(FileTreeNode, { node: value, depth: props.depth + 1 }) : null,
          ])
        } else {
          return h('div', {
            key: name,
            style: {
              display: 'flex', alignItems: 'center', gap: '4px',
              padding: '3px 4px', paddingLeft: (indent + 32) + 'px',
              borderRadius: '4px', cursor: 'default',
              fontSize: '13px', lineHeight: '1.6',
              color: cssVar('--text-secondary'),
            },
          }, [
            h('span', { style: { fontSize: '14px', flexShrink: '0', width: '18px', textAlign: 'center' } }, fileIcon(name)),
            h('span', { style: { flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, name),
          ])
        }
      })
    }
  },
})

const hasFiles = computed(() => Object.keys(fileTree.value).length > 0)
const totalFiles = ref(0)
const renderedReport = computed(() => {
  if (!report.value) return ''
  return marked(report.value, { breaks: true })
})
const renderedDescription = computed(() => {
  if (!task.value?.description) return ''
  return marked(task.value.description, { breaks: true })
})

function statusColor(s: string) { return STATUS_CONFIG[s as keyof typeof STATUS_CONFIG]?.color || '#64748b' }
function statusLabel(s: string) { return STATUS_CONFIG[s as keyof typeof STATUS_CONFIG]?.label || s }
function priorityColor(p: number) { return p >= 10 ? '#dc2626' : p >= 5 ? '#d97706' : '#475569' }
function formatTime(t: string | null) { return t ? dayjs(t).format('YYYY-MM-DD HH:mm') : '--' }
function formatElapsed(s: number) {
  if (s < 60) return `${s.toFixed(0)}s`
  if (s < 3600) return `${(s / 60).toFixed(1)}m`
  return `${(s / 3600).toFixed(1)}h`
}

const progressItems = computed(() => {
  if (!task.value?.result_summary) return []
  const r = task.value.result_summary
  return [
    { label: '规划', done: r.plan },
    { label: '骨架', done: r.scaffold ?? r.code_fe },
    { label: '编码', done: r.code_fe && r.code_be },
    { label: '验证', done: r.verify ?? r.commit },
    { label: '修复', done: r.fix ?? r.commit },
    { label: '提交', done: r.commit },
  ]
})

async function loadAll() {
  const id = route.params.id as string
  loading.value = true
  try { task.value = await fetchTask(id) }
  catch { ElMessage.error('加载任务详情失败') }
  finally { loading.value = false }

  reportLoading.value = true
  filesLoading.value = true
  fetchTaskReport(id)
    .then(r => { report.value = r.content })
    .catch(() => { report.value = null })
    .finally(() => { reportLoading.value = false })

  fetchTaskFiles(id)
    .then(r => { fileTree.value = r.tree || {}; totalFiles.value = r.total || 0 })
    .catch(() => { fileTree.value = {}; totalFiles.value = 0 })
    .finally(() => { filesLoading.value = false })
}

async function doCancel() {
  if (!task.value) return
  try {
    await cancelTask(task.value.id)
    await loadAll()
  } catch {
    ElMessage.error('取消任务失败')
  }
}

async function doRetry() {
  if (!task.value) return
  try {
    await retryTask(task.value.id)
    await loadAll()
  } catch {
    ElMessage.error('重试任务失败')
  }
}

function appendTask() {
  if (!task.value) return
  router.push({ path: '/submit', query: { project_dir: task.value.project_dir || '' } })
}

// WebSocket 推送时自动刷新当前任务
watch(wsTasks, (newTasks) => {
  if (!task.value) return
  const updated = newTasks.find(t => t.id === task.value!.id)
  if (updated) task.value = updated
})

onMounted(loadAll)
</script>

<style scoped>
/* ---- 色系跟随全局主题变量 ---- */
.task-detail {
  --accent: #2563eb;
  --success: #16a34a;
  --danger: #dc2626;
  --warning: #d97706;
  padding: 24px;
  max-width: 1200px;
  margin: 0 auto;
}

.back-row { margin-bottom: 16px; }

.detail-layout {
  display: flex;
  gap: 24px;
  align-items: flex-start;
}
.detail-main { flex: 1; min-width: 0; }
.detail-side {
  width: 300px;
  flex-shrink: 0;
  position: sticky;
  top: 80px;
}

/* ---- 头部概览卡片 ---- */
.hero-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border: 1px solid rgba(255, 255, 255, 0.65);
  border-radius: 20px;
  padding: 24px 32px;
  margin-bottom: 24px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.8);
}
.hero-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}
.hero-left {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
}
.hero-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--c);
  background: color-mix(in srgb, var(--c) 10%, transparent);
  padding: 4px 12px;
  border-radius: 4px;
  white-space: nowrap;
  flex-shrink: 0;
}
.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--c);
}
.hero-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.3;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hero-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

/* ---- 指标条 ---- */
.meta-strip {
  display: flex;
  align-items: center;
  gap: 0;
  padding: 14px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.35);
  border-bottom: 1px solid rgba(255, 255, 255, 0.35);
}
.meta-chip {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0 20px;
  gap: 2px;
}
.meta-chip:first-child { padding-left: 0; }
.meta-val {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}
.meta-val.mono {
  font-family: 'SF Mono', 'Cascadia Code', 'Fira Code', monospace;
  font-size: 13px;
}
.meta-label {
  font-size: 11px;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.meta-divider {
  width: 1px;
  height: 28px;
  background: var(--border);
}

/* ---- 进度管道 ---- */
.pipeline {
  display: flex;
  align-items: center;
  gap: 0;
  margin-top: 20px;
  padding-top: 16px;
}
.pipeline-step {
  display: flex;
  align-items: center;
  gap: 8px;
  position: relative;
}
.pipe-node {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-muted);
  border: 2px solid var(--border);
  transition: all 0.3s;
}
.pipeline-step.done .pipe-node {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
}
.pipeline-step.active .pipe-node {
  border-color: var(--accent);
  color: var(--accent);
  animation: pulse-ring 1.5s ease infinite;
}
@keyframes pulse-ring {
  0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.3); }
  70% { box-shadow: 0 0 0 6px rgba(37, 99, 235, 0); }
  100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); }
}
.pipe-label {
  font-size: 12px;
  color: var(--text-muted);
  font-weight: 500;
}
.pipeline-step.done .pipe-label {
  color: var(--text-primary);
}
.pipe-line {
  width: 32px;
  height: 2px;
  background: var(--border);
  margin: 0 4px;
  border-radius: 1px;
  transition: background 0.3s;
}
.pipe-line.filled {
  background: var(--accent);
}

/* ---- 内容区段 ---- */
.content-section {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 16px;
  padding: 20px 24px;
  margin-bottom: 16px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.1);
}
.error-section {
  border-color: rgba(220,38,38,0.3);
  background: rgba(220,38,38,0.06);
}
.section-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}
.section-indicator {
  width: 3px;
  height: 18px;
  border-radius: 2px;
  background: var(--accent);
}
.section-indicator.error {
  background: var(--danger);
}
.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}

/* ---- 需求描述 ---- */
.desc-content {
  max-height: 300px;
  overflow-y: auto;
  padding-right: 8px;
}

/* ---- 错误文本 ---- */
.error-text {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(220,38,38,0.3);
  border-radius: 6px;
  padding: 14px 18px;
  font-size: 13px;
  color: var(--danger);
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
  max-height: 200px;
  overflow-y: auto;
}

/* ---- 报告内容 ---- */
.report-content {
  max-height: 600px;
  overflow-y: auto;
  padding-right: 8px;
}

/* ---- Markdown 渲染 ---- */
.markdown-body {
  font-size: 14px;
  line-height: 1.7;
  color: var(--text-primary);
}
.markdown-body :deep(h1),
.markdown-body :deep(h2),
.markdown-body :deep(h3),
.markdown-body :deep(h4) {
  margin-top: 16px;
  margin-bottom: 8px;
  font-weight: 600;
  color: var(--text-primary);
}
.markdown-body :deep(h1) { font-size: 18px; }
.markdown-body :deep(h2) { font-size: 16px; }
.markdown-body :deep(h3) { font-size: 15px; }
.markdown-body :deep(p) {
  margin: 8px 0;
}
.markdown-body :deep(ul),
.markdown-body :deep(ol) {
  padding-left: 20px;
  margin: 8px 0;
}
.markdown-body :deep(li) {
  margin: 4px 0;
}
.markdown-body :deep(code) {
  background: rgba(255, 255, 255, 0.06);
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 13px;
  font-family: 'SF Mono', 'Cascadia Code', monospace;
}
.markdown-body :deep(pre) {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--border);
  color: var(--text-primary);
  padding: 16px;
  border-radius: 6px;
  overflow-x: auto;
  margin: 12px 0;
}
.markdown-body :deep(pre code) {
  background: transparent;
  padding: 0;
  color: inherit;
}
.markdown-body :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 12px 0;
  font-size: 13px;
}
.markdown-body :deep(th),
.markdown-body :deep(td) {
  border: 1px solid var(--border);
  padding: 8px 12px;
  text-align: left;
}
.markdown-body :deep(th) {
  background: rgba(255, 255, 255, 0.06);
  font-weight: 600;
}
.markdown-body :deep(blockquote) {
  border-left: 3px solid var(--accent);
  margin: 12px 0;
  padding: 8px 16px;
  color: var(--text-secondary);
  background: var(--accent-light);
  border-radius: 0 4px 4px 0;
}

/* ---- 加载和空状态 ---- */
.loading-hint {
  text-align: center;
  padding: 32px 0;
  color: var(--text-muted);
  font-size: 14px;
}
.empty-hint {
  text-align: center;
  padding: 32px 0;
  color: var(--text-muted);
  font-size: 13px;
}

/* ---- 右侧边栏 ---- */
.side-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 16px;
  padding: 16px 20px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.1);
}
.side-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.35);
}
.side-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.file-count {
  font-size: 12px;
  color: var(--text-muted);
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.04));
  padding: 2px 10px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.4);
}

/* ---- 文件树 ---- */
.file-tree {
  max-height: 500px;
  overflow-y: auto;
  padding-right: 4px;
}
.ftree-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 4px;
  border-radius: 4px;
  cursor: default;
  font-size: 13px;
  line-height: 1.6;
  transition: background 0.15s;
}
.ftree-dir {
  cursor: pointer;
  font-weight: 500;
  color: var(--text-primary);
  user-select: none;
}
.ftree-dir:hover {
  background: rgba(255, 255, 255, 0.06);
}
.ftree-file {
  color: var(--text-secondary);
  padding-left: 24px !important;
}
.ftree-arrow {
  width: 14px;
  text-align: center;
  font-size: 11px;
  color: var(--text-muted);
  flex-shrink: 0;
}
.ftree-emoji {
  font-size: 14px;
  flex-shrink: 0;
  width: 18px;
  text-align: center;
}
.ftree-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ftree-badge {
  font-size: 10px;
  color: var(--text-muted);
  background: rgba(255, 255, 255, 0.06);
  padding: 0 6px;
  border-radius: 8px;
  flex-shrink: 0;
  line-height: 18px;
}

/* ---- 自定义滚动条 ---- */
.file-tree::-webkit-scrollbar,
.desc-content::-webkit-scrollbar,
.report-content::-webkit-scrollbar,
.error-text::-webkit-scrollbar {
  width: 4px;
}
.file-tree::-webkit-scrollbar-track,
.desc-content::-webkit-scrollbar-track,
.report-content::-webkit-scrollbar-track,
.error-text::-webkit-scrollbar-track {
  background: transparent;
}
.file-tree::-webkit-scrollbar-thumb,
.desc-content::-webkit-scrollbar-thumb,
.report-content::-webkit-scrollbar-thumb,
.error-text::-webkit-scrollbar-thumb {
  background: var(--text-placeholder);
  border-radius: 2px;
}
.file-tree::-webkit-scrollbar-thumb:hover,
.desc-content::-webkit-scrollbar-thumb:hover,
.report-content::-webkit-scrollbar-thumb:hover,
.error-text::-webkit-scrollbar-thumb:hover {
  background: var(--text-muted);
}

/* ---- 响应式 ---- */
@media (max-width: 900px) {
  .detail-layout {
    flex-direction: column;
  }
  .detail-side {
    width: 100%;
    position: static;
  }
}
</style>
