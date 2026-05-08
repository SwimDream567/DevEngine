<template>
  <div class="submit-view">
    <div class="submit-card anim-card">
      <div class="submit-header">
        <div>
          <h2>提交开发需求</h2>
          <p class="submit-desc">描述你想要开发的功能，DevEngine 将自动规划、编码、测试并交付代码。</p>
        </div>
      </div>

      <el-form :model="form" label-position="top" class="submit-form">
        <el-form-item label="需求名称" required>
          <el-input
            v-model="form.name"
            placeholder="简要描述需求，如：用户管理CRUD模块"
            maxlength="50"
            show-word-limit
          />
        </el-form-item>

        <el-form-item label="详细描述" required>
          <el-input
            v-model="form.description"
            type="textarea"
            :rows="8"
            placeholder="详细描述你想开发的功能，包括：&#10;- 业务需求&#10;- 技术要求（如 Spring Boot + Vue 3）&#10;- 接口规范&#10;- 特殊约束"
          />
        </el-form-item>

        <el-row :gutter="16">
          <el-col :span="16">
            <el-form-item label="项目目录">
              <el-input
                v-model="form.project_dir"
                placeholder="如 D:/code/my-project（留空则自动生成）"
              >
                <template #prefix><el-icon><FolderOpened /></el-icon></template>
                <template #append>
                  <el-button @click="showDirPicker = true">
                    <el-icon><Folder /></el-icon>
                  </el-button>
                </template>
              </el-input>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="优先级">
              <el-select v-model="form.priority" style="width:100%">
                <el-option label="普通 (P0)" :value="0" />
                <el-option label="高优 (P5)" :value="5" />
                <el-option label="紧急 (P10)" :value="10" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item>
          <el-button type="primary" size="large" @click="submitTask" :loading="submitting" style="min-width:200px">
            <el-icon><Promotion /></el-icon>
            提交开发
          </el-button>
          <el-button size="large" @click="resetForm">重置</el-button>
        </el-form-item>
      </el-form>
    </div>

    <!-- 最近提交 -->
    <div v-if="recentTasks.length" class="recent-card anim-card" style="animation-delay:150ms">
      <h3>最近提交</h3>
      <div class="recent-list">
        <div
          v-for="t in recentTasks"
          :key="t.id"
          class="recent-item"
          @click="$router.push(`/tasks/${t.id}`)"
        >
          <el-tag :color="statusColor(t.status)" effect="dark" size="small" style="border:none">
            {{ statusLabel(t.status) }}
          </el-tag>
          <span class="recent-name">{{ t.name }}</span>
          <span class="recent-time">{{ t.elapsed_seconds ? t.elapsed_seconds.toFixed(0) + 's' : formatTime(t.created_at) }}</span>
        </div>
      </div>
    </div>

    <!-- 目录选择弹窗 -->
    <el-dialog v-model="showDirPicker" title="选择项目目录" width="520px">
      <div class="dir-picker">
        <div class="dir-path-bar">
          <el-button size="small" @click="goUpDir" :disabled="!currentDir">上一级</el-button>
          <span class="dir-path-text">{{ currentDir || '/' }}</span>
        </div>
        <div class="dir-list" v-loading="dirLoading">
          <div v-if="dirError" class="dir-error">{{ dirError }}</div>
          <div
            v-for="d in dirList"
            :key="d.path"
            class="dir-item"
            @dblclick="enterDir(d.path)"
            @click="selectDir(d)"
            :class="{ selected: form.project_dir === d.path }"
          >
            <el-icon><Folder /></el-icon>
            <span>{{ d.name }}</span>
          </div>
          <div v-if="!dirLoading && !dirList.length && !dirError" class="dir-empty">此目录没有子文件夹</div>
        </div>
        <div class="dir-footer">
          <span class="dir-selected" v-if="form.project_dir">已选: {{ form.project_dir }}</span>
          <span class="dir-selected" v-else>未选择（将自动生成目录）</span>
          <el-button type="primary" size="small" @click="confirmDir">确定</el-button>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { createTask, fetchTasks, fetchDirs } from '../api'
import type { Task } from '../types'
import { STATUS_CONFIG } from '../types'
import dayjs from 'dayjs'

const router = useRouter()
const route = useRoute()
const submitting = ref(false)
const recentTasks = ref<Task[]>([])

// 目录选择器
const showDirPicker = ref(false)
const currentDir = ref('D:/code')
const dirList = ref<{ name: string; path: string }[]>([])
const dirLoading = ref(false)
const dirError = ref('')

async function loadDirs() {
  dirLoading.value = true
  dirError.value = ''
  try {
    const res = await fetchDirs(currentDir.value)
    dirList.value = res.dirs || []
    if (res.error) dirError.value = res.error
  } catch { dirError.value = 'Failed to load' }
  finally { dirLoading.value = false }
}

function enterDir(path: string) {
  currentDir.value = path
  loadDirs()
}

function goUpDir() {
  const parts = currentDir.value.replace(/\\/g, '/').split('/')
  if (parts.length > 2) {
    parts.pop()
    currentDir.value = parts.join('/') || '/'
    loadDirs()
  }
}

function selectDir(d: { name: string; path: string }) {
  form.project_dir = d.path
}

function confirmDir() {
  showDirPicker.value = false
}

// 弹窗打开时自动加载
import { watch } from 'vue'
watch(showDirPicker, (v) => { if (v) loadDirs() })
const form = reactive({
  name: '',
  description: '',
  project_dir: '',
  priority: 0,
})

function statusColor(s: string) { return STATUS_CONFIG[s as keyof typeof STATUS_CONFIG]?.color || '#909399' }
function statusLabel(s: string) { return STATUS_CONFIG[s as keyof typeof STATUS_CONFIG]?.label || s }
function formatTime(t: string | null) { return t ? dayjs(t).format('HH:mm') : '--' }

async function submitTask() {
  if (!form.name.trim() || !form.description.trim()) {
    return
  }
  submitting.value = true
  try {
    const task = await createTask({
      name: form.name.trim(),
      description: form.description.trim(),
      project_dir: form.project_dir.trim() || undefined,
      priority: form.priority,
    })
    // 提交成功，跳转到任务详情
    router.push(`/tasks/${task.id}`)
  } catch (e: any) {
    // 显示错误
    alert('提交失败: ' + (e.response?.data?.detail || e.message))
  } finally {
    submitting.value = false
  }
}

function resetForm() {
  form.name = ''
  form.description = ''
  form.project_dir = ''
  form.priority = 0
}

async function loadRecent() {
  try {
    const tasks = await fetchTasks()
    recentTasks.value = tasks.slice(0, 5)
  } catch { /* ignore */ }
}

onMounted(() => {
  loadRecent()
  // 从任务详情"追加需求"跳转过来时，自动填充项目目录
  if (route.query.project_dir) {
    form.project_dir = route.query.project_dir as string
  }
})
</script>

<style scoped>
.submit-view { max-width: 800px; margin: 0 auto; }

.submit-card {
  background: var(--bg-card);
  border-radius: 10px;
  padding: 28px 32px;
  box-shadow: var(--shadow-sm);
  border: 1px solid var(--border-light);
}
.submit-header { margin-bottom: 24px; }
.submit-header h2 { font-size: 20px; font-weight: 700; color: var(--text-primary); }
.submit-desc { font-size: 14px; color: var(--text-muted); margin-top: 6px; }

.submit-form { margin-top: 16px; }

.recent-card {
  background: var(--bg-card);
  border-radius: 10px;
  padding: 20px;
  box-shadow: var(--shadow-sm);
  margin-top: 16px;
  border: 1px solid var(--border-light);
}
.recent-card h3 { font-size: 15px; font-weight: 600; margin-bottom: 12px; color: var(--text-primary); }
.recent-list { }
.recent-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border-light);
  cursor: pointer;
}
.recent-item:hover { background: var(--bg-hover); }
.recent-item:last-child { border-bottom: none; }
.recent-name { flex: 1; font-size: 14px; color: var(--text-primary); }
.recent-time { font-size: 12px; color: var(--text-muted); }

/* 目录选择器 */
.dir-picker { }
.dir-path-bar {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 0; border-bottom: 1px solid var(--border-light); margin-bottom: 8px;
}
.dir-path-text { font-size: 13px; color: var(--text-secondary); font-family: Consolas, monospace; }
.dir-list {
  height: 280px; overflow-y: auto; border: 1px solid var(--border);
  border-radius: 6px; padding: 4px;
}
.dir-item {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 10px; border-radius: 4px; cursor: pointer;
  font-size: 13px; color: var(--text-secondary);
}
.dir-item:hover { background: var(--accent-light); }
.dir-item.selected { background: var(--accent); color: #fff; }
.dir-error { padding: 20px; text-align: center; color: var(--danger); font-size: 13px; }
.dir-empty { padding: 20px; text-align: center; color: var(--text-placeholder); font-size: 13px; }
.dir-footer {
  display: flex; justify-content: space-between; align-items: center;
  padding-top: 12px; border-top: 1px solid var(--border-light); margin-top: 8px;
}
.dir-selected { font-size: 12px; color: var(--text-muted); font-family: Consolas, monospace; }
</style>
