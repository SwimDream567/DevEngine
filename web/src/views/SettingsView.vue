<template>
  <div class="settings-view">
    <el-tabs v-model="activeTab" class="settings-tabs">

      <!-- Tab 0: 开发配置 -->
      <el-tab-pane name="dev-config">
        <template #label><el-icon><Setting /></el-icon> 开发配置</template>
        <div class="tab-content">
          <div class="panel">
            <h3>项目输出路径</h3>
            <div class="dev-config-row">
              <el-input v-model="devConfig.output_dir" placeholder="如 D:/code/projects" class="dev-config-input">
                <template #prefix><span style="font-size:13px">📁</span></template>
              </el-input>
              <el-button @click="openDirPicker">浏览</el-button>
              <el-button type="primary" @click="saveDevConfig" :loading="devConfigSaving">保存</el-button>
            </div>
            <div class="form-tip">任务未指定项目目录时，自动在此目录下按任务名创建子目录</div>
          </div>

          <div class="panel">
            <h3>路径说明</h3>
            <div class="info-row"><span class="info-label">默认目录</span><span class="info-value mono">{{ devConfig.output_dir || '未设置' }}</span></div>
            <div class="info-row"><span class="info-label">示例路径</span><span class="info-value mono">{{ devConfig.output_dir ? devConfig.output_dir + '/用户管理CRUD' : '—' }}</span></div>
            <div class="info-row"><span class="info-label">配置文件</span><span class="info-value mono">dev_config.json</span></div>
          </div>
        </div>

        <!-- 目录选择弹窗 -->
        <el-dialog v-model="dirPickerVisible" title="选择输出目录" width="520px">
          <div class="dir-picker">
            <div class="dir-path-bar">
              <el-button size="small" @click="goUpDir" :disabled="!dirCurrent">上一级</el-button>
              <span class="dir-path-text">{{ dirCurrent || '/' }}</span>
            </div>
            <div class="dir-list" v-loading="dirLoading">
              <div v-if="dirError" class="dir-error">{{ dirError }}</div>
              <div
                v-for="d in dirDirs"
                :key="d.path"
                class="dir-item"
                @dblclick="enterDir(d.path)"
                @click="dirSelected = d.path"
                :class="{ selected: dirSelected === d.path }"
              >
                <el-icon><Folder /></el-icon>
                <span>{{ d.name }}</span>
              </div>
              <div v-if="!dirLoading && !dirDirs.length && !dirError" class="dir-empty">此目录没有子文件夹</div>
            </div>
            <div class="dir-footer">
              <span class="dir-selected" v-if="dirSelected">已选: {{ dirSelected }}</span>
              <span class="dir-selected" v-else>点击选择文件夹</span>
              <el-button type="primary" size="small" @click="confirmDirPicker">确定</el-button>
            </div>
          </div>
        </el-dialog>
      </el-tab-pane>

      <!-- Tab 1: 模型管理 -->
      <el-tab-pane name="providers">
        <template #label><el-icon><Cpu /></el-icon> 模型管理</template>
        <div v-loading="providersLoading" class="tab-content">
          <el-row :gutter="16">
            <el-col :span="12" v-for="p in providers" :key="p.id">
              <div class="provider-card">
                <div class="provider-header">
                  <div class="provider-name">{{ p.name }}</div>
                  <el-tag size="small" :type="p.api_key_set ? 'success' : 'danger'">
                    {{ p.api_key_set ? '已配置' : '未配置' }}
                  </el-tag>
                </div>
                <div class="provider-info">
                  <div class="info-row">
                    <span class="info-label">ID</span>
                    <span class="info-value mono">{{ p.id }}</span>
                  </div>
                  <div class="info-row">
                    <span class="info-label">Base URL</span>
                    <span class="info-value mono">{{ p.base_url }}</span>
                  </div>
                  <div class="info-row">
                    <span class="info-label">API Key</span>
                    <span class="info-value mono">{{ p.api_key_masked || '—' }}</span>
                  </div>
                </div>
                <div class="provider-models">
                  <div class="models-title">模型配置</div>
                  <div class="model-row" v-for="(model, role) in p.models" :key="role">
                    <el-tag size="small" type="info">{{ role }}</el-tag>
                    <span class="model-name mono">{{ model }}</span>
                  </div>
                </div>
                <div class="provider-actions">
                  <el-button size="small" @click="openEditProvider(p)">编辑</el-button>
                </div>
              </div>
            </el-col>
          </el-row>
        </div>
      </el-tab-pane>

      <!-- Tab 2: MCP 服务 -->
      <el-tab-pane name="mcp">
        <template #label><el-icon><Connection /></el-icon> MCP 服务</template>
        <div class="tab-content">
          <!-- 工具栏 -->
          <div class="mcp-toolbar">
            <el-button type="primary" size="small" @click="openAddMcpServer">添加服务器</el-button>
            <el-button size="small" @click="loadMcpServers">刷新</el-button>
            <span class="mcp-summary">
              {{ mcpConnectedCount }} 已连接 / {{ mcpServers.length }} 个服务器
              <template v-if="mcpTotalTools > 0"> · {{ mcpTotalTools }} 个工具</template>
            </span>
          </div>

          <!-- 服务器列表 -->
          <el-table :data="mcpServers" stripe v-loading="mcpLoading" @expand-change="onMcpExpand">
            <el-table-column type="expand">
              <template #default="{ row }">
                <div class="mcp-tools-panel" v-if="row.tool_count > 0">
                  <div class="mcp-tools-title">已发现工具 ({{ row.tool_count }})</div>
                  <div class="mcp-tool-item" v-for="tool in getServerTools(row.server_id)" :key="tool.registry_name">
                    <span class="mcp-tool-name mono">{{ tool.name }}</span>
                    <span class="mcp-tool-reg mono">{{ tool.registry_name }}</span>
                    <span class="mcp-tool-desc">{{ tool.description }}</span>
                  </div>
                </div>
                <div v-else class="mcp-tools-empty">暂无工具（请先连接服务器）</div>
              </template>
            </el-table-column>
            <el-table-column prop="name" label="名称" min-width="140">
              <template #default="{ row }">
                <span class="mcp-server-name">{{ row.name }}</span>
                <span class="mcp-server-id mono">{{ row.server_id }}</span>
              </template>
            </el-table-column>
            <el-table-column label="传输" width="90">
              <template #default="{ row }">
                <el-tag :type="row.transport === 'stdio' ? '' : row.transport === 'http' ? 'success' : 'warning'" size="small">
                  {{ row.transport }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <el-tag :type="mcpStatusType(row.status)" size="small">{{ mcpStatusLabel(row.status) }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="tool_count" label="工具" width="60" align="center" />
            <el-table-column label="启用" width="60" align="center">
              <template #default="{ row }">
                <el-switch size="small" v-model="row.enabled" @change="toggleMcpEnabled(row)" />
              </template>
            </el-table-column>
            <el-table-column label="操作" width="200" align="center">
              <template #default="{ row }">
                <el-button v-if="row.status !== 'connected'" size="small" type="primary" link
                  @click="connectMcp(row.server_id)" :loading="mcpConnecting === row.server_id">连接</el-button>
                <el-button v-else size="small" type="warning" link
                  @click="disconnectMcp(row.server_id)">断开</el-button>
                <el-button size="small" link type="primary" @click="openEditMcpServer(row)">编辑</el-button>
                <el-button size="small" link type="danger" @click="deleteMcp(row.server_id)">删除</el-button>
              </template>
            </el-table-column>
          </el-table>

          <el-empty v-if="mcpServers.length === 0 && !mcpLoading" description="暂无 MCP 服务器配置">
            <el-button type="primary" @click="openAddMcpServer">添加服务器</el-button>
          </el-empty>
        </div>
      </el-tab-pane>

      <!-- Tab 3: 系统日志 -->
      <el-tab-pane name="logs">
        <template #label><el-icon><Document /></el-icon> 系统日志</template>
        <div class="tab-content">
          <div class="log-toolbar">
            <el-select v-model="logLevel" placeholder="日志级别" style="width: 120px" @change="loadLogs">
              <el-option label="全部" value="" />
              <el-option label="INFO" value="INFO" />
              <el-option label="WARNING" value="WARNING" />
              <el-option label="ERROR" value="ERROR" />
            </el-select>
            <el-select v-model="logLines" placeholder="行数" style="width: 100px" @change="loadLogs">
              <el-option :value="50" label="50 行" />
              <el-option :value="100" label="100 行" />
              <el-option :value="200" label="200 行" />
              <el-option :value="500" label="500 行" />
            </el-select>
            <el-button @click="loadLogs" :loading="logsLoading" size="small">刷新</el-button>
            <el-checkbox v-model="logAutoRefresh" label="自动刷新" size="small" />
            <span class="log-stats">共 {{ logsData.total_lines }} 行</span>
          </div>
          <div class="log-viewer" ref="logViewerRef">
            <div v-for="(line, i) in filteredLogs" :key="i" class="log-line" :class="line.level.toLowerCase()">
              <span class="log-ts">{{ line.timestamp }}</span>
              <el-tag :type="levelTagType(line.level)" size="small" class="log-level-tag">{{ line.level }}</el-tag>
              <span class="log-msg">{{ line.message }}</span>
            </div>
            <div v-if="filteredLogs.length === 0" class="log-empty">暂无日志</div>
          </div>
        </div>
      </el-tab-pane>

      <!-- Tab 4: 环境变量 -->
      <el-tab-pane name="env">
        <template #label><el-icon><Key /></el-icon> 环境变量</template>
        <div class="tab-content" v-loading="envLoading">
          <div class="env-toolbar">
            <span class="env-path">文件：{{ envData.file_path }}</span>
            <el-button @click="loadEnv" size="small">刷新</el-button>
          </div>
          <el-table :data="envData.variables" stripe>
            <el-table-column prop="key" label="变量名" width="260">
              <template #default="{ row }">
                <span class="mono">{{ row.key }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="value_masked" label="值">
              <template #default="{ row }">
                <span class="mono">{{ row.value_masked }}</span>
              </template>
            </el-table-column>
            <el-table-column label="类型" width="100">
              <template #default="{ row }">
                <el-tag :type="row.is_secret ? 'danger' : 'info'" size="small">
                  {{ row.is_secret ? '密钥' : '普通' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="80">
              <template #default="{ row }">
                <el-button size="small" link type="primary" @click="openEditEnv(row)">编辑</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </el-tab-pane>

      <!-- Tab 5: 运行状态 -->
      <el-tab-pane name="status">
        <template #label><el-icon><Monitor /></el-icon> 运行状态</template>
        <div class="tab-content" v-loading="statusFirstLoad">
          <!-- 统计卡片 -->
          <el-row :gutter="16" class="stat-row">
            <el-col :span="6">
              <div class="stat-card">
                <div class="stat-icon" style="color:#67C23A"><el-icon :size="24"><CircleCheck /></el-icon></div>
                <div>
                  <div class="stat-value">{{ sysStatus.server?.status === 'running' ? '运行中' : '—' }}</div>
                  <div class="stat-label">服务状态</div>
                </div>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="stat-card">
                <div class="stat-icon" style="color:#409eff"><el-icon :size="24"><Timer /></el-icon></div>
                <div>
                  <div class="stat-value">{{ formatUptime(sysStatus.server?.uptime_seconds) }}</div>
                  <div class="stat-label">运行时间</div>
                </div>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="stat-card">
                <div class="stat-icon" style="color:#E6A23C"><el-icon :size="24"><Cpu /></el-icon></div>
                <div>
                  <div class="stat-value">{{ sysStatus.agents?.working ?? 0 }} / {{ sysStatus.agents?.total ?? 0 }}</div>
                  <div class="stat-label">Agent 在岗</div>
                </div>
              </div>
            </el-col>
            <el-col :span="6">
              <div class="stat-card">
                <div class="stat-icon" style="color:#F56C6C"><el-icon :size="24"><Document /></el-icon></div>
                <div>
                  <div class="stat-value">{{ sysStatus.tasks?.total ?? 0 }}</div>
                  <div class="stat-label">总任务数</div>
                </div>
              </div>
            </el-col>
          </el-row>

          <!-- 系统资源 -->
          <div class="panel" v-if="sysStatus.system">
            <h3>系统资源</h3>
            <div class="resource-grid">
              <div class="resource-item">
                <span class="resource-label">CPU</span>
                <el-progress :percentage="sysStatus.system.cpu_percent ?? 0" :stroke-width="16"
                  :color="resourceColor(sysStatus.system.cpu_percent)" />
              </div>
              <div class="resource-item">
                <span class="resource-label">内存</span>
                <el-progress :percentage="sysStatus.system.memory_percent ?? 0" :stroke-width="16"
                  :color="resourceColor(sysStatus.system.memory_percent)" />
              </div>
              <div class="resource-item" v-if="sysStatus.system.disk_usage">
                <span class="resource-label">磁盘 ({{ sysStatus.system.disk_usage.used_gb }} / {{ sysStatus.system.disk_usage.total_gb }} GB)</span>
                <el-progress :percentage="sysStatus.system.disk_usage.percent" :stroke-width="16"
                  :color="resourceColor(sysStatus.system.disk_usage.percent)" />
              </div>
            </div>
            <div class="sys-info-row">
              <span>Python {{ sysStatus.system.python_version }}</span>
              <span>{{ sysStatus.system.platform }}</span>
              <span>WebSocket: {{ sysStatus.ws_connections }} 连接</span>
            </div>
          </div>

          <!-- 任务统计 -->
          <div class="panel" v-if="sysStatus.tasks">
            <h3>任务分布</h3>
            <div class="task-dist">
              <div class="task-dist-item" v-for="(label, key) in taskStatusLabels" :key="key">
                <div class="task-dist-count" :style="{ color: taskStatusColors[key] }">{{ (sysStatus.tasks as any)[key] ?? 0 }}</div>
                <div class="task-dist-label">{{ label }}</div>
              </div>
            </div>
          </div>

          <!-- Agent 状态 -->
          <div class="panel" v-if="sysStatus.agents?.details?.length">
            <h3>Agent 活跃状态</h3>
            <div class="agent-grid">
              <div v-for="a in sysStatus.agents.details" :key="a.key" class="agent-chip" :class="{ working: a.status === 'working' }">
                <span class="agent-key">{{ a.key }}</span>
                <el-tag :type="a.status === 'working' ? 'success' : 'info'" size="small">{{ a.status === 'working' ? '在岗' : '空闲' }}</el-tag>
                <span class="agent-model mono">{{ a.model || '—' }}</span>
              </div>
            </div>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>

    <!-- 编辑 Provider 对话框 -->
    <el-dialog v-model="editProviderVisible" :title="`编辑 ${editProviderData?.name}`" width="520px" destroy-on-close>
      <el-form label-width="90px" v-if="editProviderData">
        <el-form-item label="名称">
          <el-input v-model="editProviderData.name" />
        </el-form-item>
        <el-form-item label="Base URL">
          <el-input v-model="editProviderData.base_url" />
        </el-form-item>
        <el-form-item label="API Key">
          <el-input v-model="editProviderData.api_key" type="password" show-password />
        </el-form-item>
        <el-form-item label="模型配置">
          <div v-for="(model, role) in editProviderData.models" :key="role" class="edit-model-row">
            <el-tag size="small" type="info" class="edit-role-tag">{{ role }}</el-tag>
            <el-input v-model="(editProviderData.models as any)[role]" size="small" class="edit-model-input" />
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editProviderVisible = false">取消</el-button>
        <el-button type="primary" @click="saveProvider" :loading="editSaving">保存</el-button>
      </template>
    </el-dialog>

    <!-- 编辑环境变量对话框 -->
    <el-dialog v-model="editEnvVisible" :title="`编辑 ${editEnvKey}`" width="480px" destroy-on-close>
      <el-form label-width="90px">
        <el-form-item label="变量名">
          <el-input :model-value="editEnvKey" disabled />
        </el-form-item>
        <el-form-item label="值">
          <el-input v-if="editEnvIsSecret" v-model="editEnvValue" type="password" show-password />
          <el-input v-else v-model="editEnvValue" type="textarea" :rows="3" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editEnvVisible = false">取消</el-button>
        <el-button type="primary" @click="saveEnv" :loading="editSaving">保存</el-button>
      </template>
    </el-dialog>

    <!-- 添加/编辑 MCP 服务器对话框（JSON 编辑） -->
    <el-dialog v-model="mcpDialogVisible" :title="mcpDialogIsEdit ? '编辑 MCP 服务器' : '添加 MCP 服务器'" width="600px" destroy-on-close>
      <div class="mcp-json-hint">直接编辑 JSON 配置（参考 mcp_services.json 格式）</div>
      <el-input v-model="mcpJsonText" type="textarea" :rows="14" class="mcp-json-editor" />
      <div v-if="mcpJsonError" class="mcp-json-error">{{ mcpJsonError }}</div>
      <template #footer>
        <el-button @click="mcpDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveMcpServer" :loading="editSaving">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, reactive, onMounted, onUnmounted, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Folder, Setting, Cpu, Connection, Document, Key, Monitor } from '@element-plus/icons-vue'
import {
  fetchProviders, updateProvider, fetchLogs, fetchEnvVariables,
  updateEnvVariables, fetchSystemStatus,
  fetchMcpServers, addMcpServer, updateMcpServer, deleteMcpServer,
  connectMcpServer, disconnectMcpServer, fetchMcpServerTools,
  fetchDevConfig, updateDevConfig, fetchDirs,
} from '../api'
import type { ProviderConfig, LogsResponse, EnvResponse, SystemStatus, McpServerStatus, McpTool } from '../types'

const activeTab = ref('dev-config')

// ═══ Dev Config ═══
const devConfig = ref({ output_dir: '' })
const devConfigSaving = ref(false)

async function loadDevConfig() {
  try { devConfig.value = await fetchDevConfig() } catch { /* ignore */ }
}

async function saveDevConfig() {
  devConfigSaving.value = true
  try {
    await updateDevConfig(devConfig.value)
    ElMessage.success('已保存')
  } catch { /* ignore */ }
  finally { devConfigSaving.value = false }
}

// ═══ Dir Picker ═══
const dirPickerVisible = ref(false)
const dirCurrent = ref('D:/code')
const dirDirs = ref<{ name: string; path: string }[]>([])
const dirLoading = ref(false)
const dirError = ref('')
const dirSelected = ref('')

async function loadDirList() {
  dirLoading.value = true
  dirError.value = ''
  try {
    const res = await fetchDirs(dirCurrent.value)
    dirDirs.value = res.dirs || []
    if (res.error) dirError.value = res.error
  } catch { dirError.value = '加载失败' }
  finally { dirLoading.value = false }
}

function openDirPicker() {
  dirSelected.value = ''
  dirCurrent.value = devConfig.value.output_dir || 'D:/code'
  dirPickerVisible.value = true
  loadDirList()
}

function enterDir(path: string) {
  dirCurrent.value = path
  dirSelected.value = ''
  loadDirList()
}

function goUpDir() {
  const parts = dirCurrent.value.replace(/\\/g, '/').split('/')
  if (parts.length > 2) {
    parts.pop()
    dirCurrent.value = parts.join('/') || '/'
    dirSelected.value = ''
    loadDirList()
  }
}

function confirmDirPicker() {
  if (dirSelected.value) {
    devConfig.value.output_dir = dirSelected.value
  }
  dirPickerVisible.value = false
}

// ═══ Providers ═══
const providers = ref<ProviderConfig[]>([])
const providersLoading = ref(false)

async function loadProviders() {
  providersLoading.value = true
  try { providers.value = await fetchProviders() } catch { /* ignore */ }
  finally { providersLoading.value = false }
}

const editProviderVisible = ref(false)
const editProviderData = ref<ProviderConfig & { api_key: string } | null>(null)
const editProviderOriginalKey = ref('')
const editSaving = ref(false)

function openEditProvider(p: ProviderConfig) {
  editProviderOriginalKey.value = p.api_key_masked || ''
  editProviderData.value = { ...p, api_key: p.api_key_masked || '' }
  editProviderVisible.value = true
}

async function saveProvider() {
  if (!editProviderData.value) return
  editSaving.value = true
  try {
    const d = editProviderData.value
    const req: Record<string, any> = {}
    if (d.name) req.name = d.name
    if (d.base_url) req.base_url = d.base_url
    // Only send api_key if user actually changed it from the masked value
    if (d.api_key && d.api_key !== editProviderOriginalKey.value) req.api_key = d.api_key
    if (d.models) req.models = { ...d.models }
    await updateProvider(d.id, req)
    editProviderVisible.value = false
    await loadProviders()
  } catch { /* ignore */ }
  finally { editSaving.value = false }
}

// ═══ MCP ═══
const mcpServers = ref<McpServerStatus[]>([])
const mcpLoading = ref(false)
const mcpConnecting = ref('')
const mcpToolsCache = ref<Record<string, McpTool[]>>({})
const mcpDialogVisible = ref(false)
const mcpDialogIsEdit = ref(false)
const mcpJsonText = ref('')
const mcpJsonError = ref('')

const mcpConnectedCount = computed(() => mcpServers.value.filter(s => s.status === 'connected').length)
const mcpTotalTools = computed(() => mcpServers.value.reduce((sum, s) => sum + s.tool_count, 0))

async function loadMcpServers() {
  mcpLoading.value = true
  try { mcpServers.value = await fetchMcpServers() } catch { /* ignore */ }
  finally { mcpLoading.value = false }
}

function getServerTools(serverId: string): McpTool[] {
  return mcpToolsCache.value[serverId] || []
}

function onMcpExpand(row: McpServerStatus, expandedRows: McpServerStatus[]) {
  const isExpanded = expandedRows.some(r => r.server_id === row.server_id)
  if (isExpanded && row.tool_count > 0 && !mcpToolsCache.value[row.server_id]) {
    loadServerTools(row.server_id)
  }
}

async function loadServerTools(serverId: string) {
  try {
    mcpToolsCache.value[serverId] = await fetchMcpServerTools(serverId)
  } catch { /* ignore */ }
}

function mcpStatusType(status: string) {
  const m: Record<string, string> = { connected: 'success', disconnected: 'info', connecting: 'warning', error: 'danger', degraded: 'warning' }
  return m[status] || 'info'
}

function mcpStatusLabel(status: string) {
  const m: Record<string, string> = { connected: '已连接', disconnected: '未连接', connecting: '连接中', error: '错误', degraded: '不稳定' }
  return m[status] || status
}

async function connectMcp(serverId: string) {
  mcpConnecting.value = serverId
  try {
    const result = await connectMcpServer(serverId)
    if (result.tools) {
      mcpToolsCache.value[serverId] = result.tools
    }
    await loadMcpServers()
  } catch { /* ignore */ }
  finally { mcpConnecting.value = '' }
}

async function disconnectMcp(serverId: string) {
  try {
    await disconnectMcpServer(serverId)
    delete mcpToolsCache.value[serverId]
    await loadMcpServers()
  } catch { /* ignore */ }
}

async function toggleMcpEnabled(row: McpServerStatus) {
  try { await updateMcpServer(row.server_id, { enabled: row.enabled }) } catch { /* ignore */ }
}

async function deleteMcp(serverId: string) {
  try {
    await deleteMcpServer(serverId)
    delete mcpToolsCache.value[serverId]
    await loadMcpServers()
  } catch { /* ignore */ }
}

function openAddMcpServer() {
  mcpDialogIsEdit.value = false
  mcpJsonError.value = ''
  mcpJsonText.value = JSON.stringify({
    server_id: "my-server",
    name: "My MCP Server",
    transport: "stdio",
    command: "npx",
    args: [],
    env: {},
    enabled: true,
    auto_connect: false,
  }, null, 2)
  mcpDialogVisible.value = true
}

function openEditMcpServer(row: McpServerStatus) {
  mcpDialogIsEdit.value = true
  mcpJsonError.value = ''
  const { status: _s, tool_count: _t, error: _e, ...config } = row
  mcpJsonText.value = JSON.stringify(config, null, 2)
  mcpDialogVisible.value = true
}

async function saveMcpServer() {
  mcpJsonError.value = ''
  try {
    const parsed = JSON.parse(mcpJsonText.value)
    if (mcpDialogIsEdit.value) {
      await updateMcpServer(parsed.server_id, parsed)
    } else {
      await addMcpServer(parsed)
    }
    mcpDialogVisible.value = false
    await loadMcpServers()
  } catch (e: any) {
    mcpJsonError.value = e.message || 'JSON 解析失败'
  } finally { editSaving.value = false }
}

// ═══ Logs ═══
const logsData = ref<LogsResponse>({ lines: [], total_lines: 0, file_path: '' })
const logsLoading = ref(false)
const logLevel = ref('')
const logLines = ref(200)
const logAutoRefresh = ref(false)
const logViewerRef = ref<HTMLDivElement | null>(null)
let logTimer: ReturnType<typeof setInterval> | null = null

const filteredLogs = computed(() => {
  if (!logLevel.value) return logsData.value.lines
  return logsData.value.lines.filter(l => l.level === logLevel.value)
})

async function loadLogs() {
  logsLoading.value = true
  try {
    logsData.value = await fetchLogs(logLines.value)
  } catch { /* ignore */ }
  finally { logsLoading.value = false }
}

function levelTagType(level: string) {
  const m: Record<string, string> = { ERROR: 'danger', WARNING: 'warning', INFO: '', DEBUG: 'info', CRITICAL: 'danger' }
  return m[level] || 'info'
}

// ═══ Env ═══
const envData = ref<EnvResponse>({ variables: [], file_path: '' })
const envLoading = ref(false)
const editEnvVisible = ref(false)
const editEnvKey = ref('')
const editEnvValue = ref('')
const editEnvOriginalValue = ref('')
const editEnvIsSecret = ref(false)

async function loadEnv() {
  envLoading.value = true
  try { envData.value = await fetchEnvVariables() } catch { /* ignore */ }
  finally { envLoading.value = false }
}

function openEditEnv(row: { key: string; value_masked: string; is_secret: boolean }) {
  editEnvKey.value = row.key
  editEnvOriginalValue.value = row.value_masked || ''
  editEnvValue.value = row.value_masked || ''
  editEnvIsSecret.value = row.is_secret ?? false
  editEnvVisible.value = true
}

async function saveEnv() {
  editSaving.value = true
  try {
    // Only send if value actually changed
    if (editEnvValue.value !== editEnvOriginalValue.value) {
      await updateEnvVariables({ [editEnvKey.value]: editEnvValue.value })
    }
    editEnvVisible.value = false
    await loadEnv()
  } catch { /* ignore */ }
  finally { editSaving.value = false }
}

// ═══ System Status ═══
const sysStatus = ref<SystemStatus>({
  server: { status: '', version: '', uptime_seconds: 0, started_at: '' },
  agents: { total: 0, working: 0, idle: 0, details: [] },
  tasks: { total: 0, pending: 0, processing: 0, done: 0, failed: 0 },
  system: { python_version: '', platform: '', cpu_percent: null, memory_percent: null, disk_usage: null },
  ws_connections: 0,
})
const statusLoading = ref(false)
const statusFirstLoad = ref(true)
let statusTimer: ReturnType<typeof setInterval> | null = null

const taskStatusLabels: Record<string, string> = { pending: '待处理', processing: '执行中', done: '已完成', failed: '失败' }
const taskStatusColors: Record<string, string> = { pending: '#909399', processing: '#E6A23C', done: '#67C23A', failed: '#F56C6C' }

async function loadStatus(silent = false) {
  if (!silent) statusLoading.value = true
  try {
    sysStatus.value = await fetchSystemStatus()
  } catch { /* ignore */ }
  finally {
    if (!silent) statusLoading.value = false
    statusFirstLoad.value = false
  }
}

function formatUptime(seconds?: number) {
  if (!seconds) return '—'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

function resourceColor(pct: number | null) {
  if (pct == null) return '#909399'
  if (pct < 50) return '#67C23A'
  if (pct < 80) return '#E6A23C'
  return '#F56C6C'
}

// ═══ Lifecycle ═══
function startAutoRefresh() {
  if (logAutoRefresh.value && !logTimer) {
    logTimer = setInterval(loadLogs, 10000)
  }
  if (!statusTimer) {
    statusTimer = setInterval(() => loadStatus(true), 5000)
  }
}

function stopAutoRefresh() {
  if (logTimer) { clearInterval(logTimer); logTimer = null }
  if (statusTimer) { clearInterval(statusTimer); statusTimer = null }
}

watch(logAutoRefresh, (v) => {
  if (v) { logTimer = setInterval(loadLogs, 10000) }
  else if (logTimer) { clearInterval(logTimer); logTimer = null }
})

watch(activeTab, (tab) => {
  if (tab === 'status') loadStatus()
})

onMounted(() => {
  loadDevConfig()
  loadProviders()
  loadMcpServers()
  loadLogs()
  loadEnv()
  loadStatus()
  startAutoRefresh()
})

onUnmounted(() => { stopAutoRefresh() })
</script>

<style scoped>
.settings-view { height: 100%; display: flex; flex-direction: column; }

.settings-tabs {
  flex: 1; display: flex; flex-direction: column;
  background: transparent;
  border: none;
  overflow: visible;
}
.settings-tabs :deep(.el-tabs__content) { flex: 1; overflow-y: auto; padding: 16px 20px; }

/* ── Tab 标签栏：Liquid Glass 胶囊样式 ── */
.settings-tabs :deep(.el-tabs__header) {
  background: transparent;
  margin: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.4) !important;
  padding: 12px 16px 0;
}
.settings-tabs :deep(.el-tabs__nav-wrap) {
  overflow: visible;
}
.settings-tabs :deep(.el-tabs__nav-wrap::after),
.settings-tabs :deep(.el-tabs__nav-scroll) {
  /* remove default divider inside nav */
}
.settings-tabs :deep(.el-tabs__nav-wrap::after) {
  display: none !important;
}
.settings-tabs :deep(.el-tabs__nav-scroll) {
  overflow: visible;
}

/* Hide default active-bar indicator */
.settings-tabs :deep(.el-tabs__active-bar) {
  display: none !important;
}

/* Tab item: liquid glass capsule */
.settings-tabs :deep(.el-tabs__item) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--text-muted);
  background: rgba(255, 255, 255, 0.06);
  border-radius: 20px;
  padding: 8px 18px !important;
  margin-right: 8px;
  margin-bottom: 12px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  height: auto !important;
  line-height: 1 !important;
}
.settings-tabs :deep(.el-tabs__item .el-icon) {
  font-size: 15px;
  transition: color 0.3s ease;
}

/* Hover */
.settings-tabs :deep(.el-tabs__item:hover) {
  color: #606266;
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.5);
}

/* Active tab */
.settings-tabs :deep(.el-tabs__item.is-active) {
  color: #409eff;
  background: rgba(64, 158, 255, 0.1);
  border-color: rgba(64, 158, 255, 0.3);
  font-weight: 600;
}
.settings-tabs :deep(.el-tabs__item.is-active:hover) {
  color: #409eff;
  background: rgba(64, 158, 255, 0.15);
}

/* Remove default focus outline ring */
.settings-tabs :deep(.el-tabs__item:focus-visible) {
  box-shadow: 0 0 0 2px rgba(64, 158, 255, 0.25);
  border-radius: 20px;
}

.tab-content { min-height: 200px; }

/* ═══ Provider ═══ */
.provider-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03));
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  border: 1px solid rgba(255, 255, 255, 0.8);
  border-radius: 14px;
  padding: 16px;
  margin-bottom: 16px;
  display: flex; flex-direction: column; gap: 10px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.03), inset 0 1px 0 rgba(255, 255, 255, 0.25);
  transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
}
.provider-card:hover {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.06));
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.7);
  transform: translateY(-2px);
}
.provider-header { display: flex; align-items: center; justify-content: space-between; }
.provider-name { font-size: 15px; font-weight: 700; color: var(--text-primary); }
.provider-info { display: flex; flex-direction: column; gap: 4px; }
.info-row { display: flex; gap: 8px; font-size: 12px; line-height: 1.6; }
.info-label { color: var(--text-muted); min-width: 60px; flex-shrink: 0; }
.info-value { color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; max-width: calc(100% - 68px); white-space: nowrap; }
.provider-models { display: flex; flex-direction: column; gap: 4px; }
.models-title { font-size: 12px; font-weight: 600; color: var(--text-muted); margin-bottom: 2px; }
.model-row { display: flex; align-items: center; gap: 8px; }
.model-name { font-size: 12px; }
.provider-actions { display: flex; justify-content: flex-end; }

/* ═══ Logs ═══ */
.log-toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.log-stats { font-size: 12px; color: var(--text-muted); }
.log-viewer {
  background: linear-gradient(180deg, #1e1e2e, #181825);
  border-radius: 14px; padding: 12px;
  max-height: 500px; overflow-y: auto; font-family: 'Consolas', 'Menlo', 'SF Mono', monospace;
  font-size: 12px; line-height: 1.6;
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: inset 0 2px 8px rgba(0, 0, 0, 0.3);
}
.log-line { display: flex; align-items: flex-start; gap: 8px; padding: 2px 0; color: #cdd6f4; }
.log-line.error { color: #f38ba8; }
.log-line.warning { color: #fab387; }
.log-line.info { color: #89b4fa; }
.log-line.debug { color: #6c7086; }
.log-ts { color: #6c7086; flex-shrink: 0; width: 150px; }
.log-level-tag { flex-shrink: 0; width: 70px; text-align: center; }
.log-msg { flex: 1; word-break: break-all; }
.log-empty { text-align: center; color: #6c7086; padding: 40px 0; }

/* ═══ Env ═══ */
.env-toolbar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.env-path { font-size: 12px; color: var(--text-muted); font-family: monospace; }

/* ═══ MCP ═══ */
.mcp-toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
.mcp-summary { font-size: 12px; color: var(--text-muted); margin-left: auto; }
.mcp-server-name { display: block; font-weight: 600; font-size: 13px; }
.mcp-server-id { display: block; font-size: 11px; color: var(--text-muted); }
.mcp-tools-panel { padding: 12px 16px; }
.mcp-tools-title { font-size: 12px; font-weight: 600; color: var(--text-muted); margin-bottom: 8px; }
.mcp-tool-item { display: flex; align-items: center; gap: 10px; padding: 4px 0; font-size: 12px; border-bottom: 1px solid rgba(255,255,255,0.5); }
.mcp-tool-item:last-child { border-bottom: none; }
.mcp-tool-name { min-width: 160px; font-weight: 600; }
.mcp-tool-reg { color: var(--text-muted); min-width: 200px; }
.mcp-tool-desc { color: var(--text-secondary); flex: 1; }
.mcp-tools-empty { padding: 16px; text-align: center; color: var(--text-muted); font-size: 12px; }
.mcp-json-hint { font-size: 12px; color: var(--text-muted); margin-bottom: 8px; }
.mcp-json-editor :deep(textarea) { font-family: 'Consolas', 'Menlo', 'SF Mono', monospace; font-size: 13px; line-height: 1.5; }
.mcp-json-error { font-size: 12px; color: #F56C6C; margin-top: 6px; }

/* ═══ Status ═══ */
.stat-row { margin-bottom: 20px; }
.stat-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03));
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  border: 1px solid rgba(255, 255, 255, 0.8);
  border-radius: 14px;
  padding: 16px;
  display: flex; align-items: center; gap: 12px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6);
  transition: all 0.3s ease;
}
.stat-card:hover {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.18), rgba(255, 255, 255, 0.08));
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.3);
  transform: translateY(-2px);
}
.stat-icon {
  width: 40px; height: 40px; border-radius: 12px;
  display: flex; align-items: center; justify-content: center;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.2);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.stat-value { font-size: 18px; font-weight: 700; color: var(--text-primary); }
.stat-label { font-size: 12px; color: var(--text-muted); }

.panel {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03));
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  border: 1px solid rgba(255, 255, 255, 0.8);
  border-radius: 14px;
  padding: 16px;
  margin-bottom: 16px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6);
  transition: all 0.3s ease;
}
.panel h3 { font-size: 14px; font-weight: 600; color: var(--text-primary); margin-bottom: 12px; }

.resource-grid { display: flex; flex-direction: column; gap: 12px; }
.resource-item { display: flex; align-items: center; gap: 12px; }
.resource-label { min-width: 120px; font-size: 12px; color: var(--text-secondary); }
.resource-item .el-progress { flex: 1; }

.sys-info-row { display: flex; gap: 20px; font-size: 12px; color: var(--text-muted); margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.3); }

.task-dist { display: flex; gap: 24px; }
.task-dist-item { text-align: center; }
.task-dist-count { font-size: 24px; font-weight: 800; }
.task-dist-label { font-size: 12px; color: var(--text-muted); margin-top: 4px; }

.agent-grid { display: flex; flex-wrap: wrap; gap: 10px; }
.agent-chip {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 14px; border-radius: 12px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.8);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2);
  font-size: 13px;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}
.agent-chip.working {
  border-color: rgba(103,194,58,0.25);
  background: linear-gradient(135deg, rgba(103,194,58,0.1), rgba(103,194,58,0.05));
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 0 12px rgba(103,194,58,0.1);
}
.agent-key { font-weight: 600; }
.agent-model { font-size: 11px; color: var(--text-muted); }

/* ═══ Edit Dialog ═══ */
.edit-model-row { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.edit-role-tag { min-width: 60px; }
.edit-model-input { flex: 1; }

/* ═══ Utilities ═══ */
.mono { font-family: 'Consolas', 'Menlo', 'SF Mono', monospace; font-size: 12px; }
.form-tip { font-size: 12px; color: var(--text-placeholder); margin-top: 4px; line-height: 1.4; }
.dev-config-row { display: flex; gap: 12px; align-items: center; }
.dev-config-input { flex: 1; }
.dir-picker { }
.dir-path-bar { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.dir-path-text { font-size: 13px; color: var(--text-secondary); font-family: Consolas, monospace; }
.dir-list {
  max-height: 320px; overflow-y: auto;
  border: 1px solid rgba(255, 255, 255, 0.5);
  border-radius: 10px; padding: 8px; min-height: 150px;
  background: rgba(255, 255, 255, 0.06);
}
.dir-item {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 12px; border-radius: 8px;
  cursor: pointer; font-size: 13px;
  transition: all 0.2s ease;
}
.dir-item:hover { background: rgba(64,158,255,0.1); }
.dir-item.selected { background: rgba(64,158,255,0.2); color: var(--accent); font-weight: 600; }
.dir-error { padding: 20px; text-align: center; color: var(--danger); font-size: 13px; }
.dir-empty { padding: 20px; text-align: center; color: var(--text-placeholder); font-size: 13px; }
.dir-footer { display: flex; align-items: center; justify-content: space-between; margin-top: 12px; }
.dir-selected { font-size: 12px; color: var(--text-muted); font-family: Consolas, monospace; }
</style>
