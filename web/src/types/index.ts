/** DevEngine 前端类型定义 */

export interface Task {
  id: string
  name: string
  description: string
  status: TaskStatus
  priority: number
  project_dir: string | null
  created_at: string | null
  started_at: string | null
  completed_at: string | null
  elapsed_seconds: number | null
  error: string | null
  result_summary?: TaskResultSummary
}

export type TaskStatus = 'pending' | 'processing' | 'done' | 'failed' | 'cancelled'

export interface TaskResultSummary {
  plan: boolean
  scaffold?: boolean
  code_fe: boolean
  code_be: boolean
  verify?: boolean
  fix?: boolean
  commit: boolean
}

export interface TaskCreateRequest {
  name: string
  description: string
  project_dir?: string
  priority?: number
}

export interface CostSummary {
  total_prompt_tokens: number
  total_completion_tokens: number
  total_tokens: number
  total_calls: number
  by_model: Record<string, ModelCost>
  task_count: number
  updated_at: string
}

export interface ModelCost {
  prompt_tokens: number
  completion_tokens: number
  calls: number
}

export interface AgentInfo {
  key: string
  name: string
  description: string
  model: string
  provider: string
  tools: string[]
  active_slot: string
  status?: string
  current_action?: string
  phases?: string[]
}

export interface WSMessage {
  type: 'status_update' | 'log' | 'agent_status'
  tasks?: Task[]
  log?: string
  agents?: AgentInfo[]
  timestamp: string
}

export const STATUS_CONFIG: Record<TaskStatus, { label: string; color: string; icon: string }> = {
  pending:    { label: '待处理', color: '#909399', icon: 'Clock' },
  processing: { label: '执行中', color: '#E6A23C', icon: 'Loading' },
  done:       { label: '已完成', color: '#67C23A', icon: 'CircleCheck' },
  failed:     { label: '失败',   color: '#F56C6C', icon: 'CircleClose' },
  cancelled:  { label: '已取消', color: '#C0C4CC', icon: 'Remove' },
}

export const PRIORITY_CONFIG: Record<number, { label: string; color: string }> = {
  0:  { label: '普通', color: '#909399' },
  5:  { label: '高优', color: '#E6A23C' },
  10: { label: '紧急', color: '#F56C6C' },
}

// ---------- Settings Types ----------

export interface ProviderConfig {
  id: string
  name: string
  base_url: string
  api_key_masked: string
  api_key_set: boolean
  models: Record<string, string>
}

export interface ProviderUpdateRequest {
  name?: string
  base_url?: string
  api_key?: string
  models?: Record<string, string>
}

export interface LogEntry {
  timestamp: string
  level: string
  message: string
}

export interface LogsResponse {
  lines: LogEntry[]
  total_lines: number
  file_path: string
}

export interface EnvVariable {
  key: string
  value_masked: string
  is_secret: boolean
}

export interface EnvResponse {
  variables: EnvVariable[]
  file_path: string
}

export interface SystemStatus {
  server: {
    status: string
    version: string
    uptime_seconds: number
    started_at: string
  }
  agents: {
    total: number
    working: number
    idle: number
    details: { key: string; status: string; model: string }[]
  }
  tasks: {
    total: number
    pending: number
    processing: number
    done: number
    failed: number
  }
  system: {
    python_version: string
    platform: string
    cpu_percent: number | null
    memory_percent: number | null
    disk_usage: { total_gb: number; used_gb: number; percent: number } | null
  }
  ws_connections: number
}

export interface McpServer {
  server_id: string
  name: string
  transport: 'stdio' | 'http' | 'sse'
  command?: string
  args: string[]
  env: Record<string, string>
  url?: string
  enabled: boolean
  auto_connect: boolean
}

export interface McpServerStatus extends McpServer {
  status: 'disconnected' | 'connecting' | 'connected' | 'error' | 'degraded'
  tool_count: number
  error: string
}

export interface McpTool {
  name: string
  registry_name: string
  description: string
  input_schema: Record<string, any>
}

export interface McpConnectResult {
  status: string
  tools?: McpTool[]
  error?: string
}

/** @deprecated Use McpServerStatus[] */
export interface MCPServiceStatus {
  configured: boolean
  note: string
  services: { name: string; type: string; status: string }[]
}
