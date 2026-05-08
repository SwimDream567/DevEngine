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
  code_fe: boolean
  code_be: boolean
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
