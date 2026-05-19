<template>
  <div class="submit-view">
    <div class="submit-card anim-card">
      <div class="submit-header">
        <div>
          <h2>提交开发需求</h2>
          <p class="submit-desc">描述你想要开发的功能，DevEngine 将自动规划、编码、测试并交付代码。</p>
        </div>
      </div>

      <el-form ref="formRef" :model="form" :rules="formRules" label-position="top" class="submit-form">
        <el-form-item label="需求名称" prop="name" required>
          <el-input
            v-model="form.name"
            placeholder="简要描述需求，如：用户管理CRUD模块"
            maxlength="50"
            show-word-limit
          />
        </el-form-item>

        <el-form-item label="详细描述" prop="description" required>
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
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { createTask, fetchTasks, fetchDirs } from '../api'
import type { Task } from '../types'
import { STATUS_CONFIG } from '../types'
import dayjs from 'dayjs'

const router = useRouter()
const route = useRoute()
const submitting = ref(false)
const recentTasks = ref<Task[]>([])
const formRef = ref<FormInstance>()

const formRules: FormRules = {
  name: [
    { required: true, message: '请输入需求名称', trigger: 'blur' },
    { min: 2, max: 50, message: '名称长度需在 2-50 个字符之间', trigger: 'blur' },
  ],
  description: [
    { required: true, message: '请输入详细描述', trigger: 'blur' },
    { min: 10, max: 2000, message: '描述长度需在 10-2000 个字符之间', trigger: 'blur' },
  ],
}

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
  if (!formRef.value) return
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return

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
    ElMessage.error('提交失败: ' + (e.response?.data?.detail || e.message))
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
  } catch (e) { console.warn('加载最近任务失败', e) }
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
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border-radius: 20px;
  padding: 28px 32px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.65);
  transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
}
.submit-card:hover {
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.9);
}
.submit-header { margin-bottom: 24px; }
.submit-header h2 { font-size: 20px; font-weight: 700; color: var(--text-primary); }
.submit-desc { font-size: 14px; color: var(--text-muted); margin-top: 6px; }

.submit-form { margin-top: 16px; }

.recent-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.08));
  border-radius: 20px;
  padding: 20px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  margin-top: 16px;
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.recent-card h3 { font-size: 15px; font-weight: 600; margin-bottom: 12px; color: var(--text-primary); }
.recent-list { }
.recent-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.04);
  cursor: pointer;
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.recent-item:hover {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.04));
}
.recent-item:last-child { border-bottom: none; }
.recent-name { flex: 1; font-size: 14px; color: var(--text-primary); }
.recent-time { font-size: 12px; color: var(--text-muted); }

/* 目录选择器 */
.dir-picker { }
.dir-path-bar {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.35); margin-bottom: 8px;
}
.dir-path-text { font-size: 13px; color: var(--text-secondary); font-family: Consolas, monospace; }
.dir-list {
  height: 280px; overflow-y: auto;
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 10px; padding: 4px;
  background: rgba(255, 255, 255, 0.04);
}
.dir-item {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 10px; border-radius: 8px; cursor: pointer;
  font-size: 13px; color: var(--text-secondary);
  transition: all 0.2s ease;
}
.dir-item:hover { background: rgba(64,158,255,0.1); }
.dir-item.selected { background: rgba(64,158,255,0.2); color: var(--accent); font-weight: 600; }
.dir-error { padding: 20px; text-align: center; color: var(--danger); font-size: 13px; }
.dir-empty { padding: 20px; text-align: center; color: var(--text-placeholder); font-size: 13px; }
.dir-footer {
  display: flex; justify-content: space-between; align-items: center;
  padding-top: 12px; border-top: 1px solid rgba(255, 255, 255, 0.35); margin-top: 8px;
}
.dir-selected { font-size: 12px; color: var(--text-muted); font-family: Consolas, monospace; }
</style>
