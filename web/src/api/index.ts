/** API 层 — 封装所有后端接口 */

import axios from 'axios'
import type { Task, TaskCreateRequest, CostSummary, AgentInfo, ProviderConfig, ProviderUpdateRequest, LogsResponse, EnvResponse, SystemStatus, McpServer, McpServerStatus, McpTool, McpConnectResult } from '../types'

const http = axios.create({
  baseURL: '/api',
  timeout: 30000,
})

// ---------- 任务 API ----------

export async function fetchTasks(status?: string): Promise<Task[]> {
  const params = status ? { status } : {}
  const { data } = await http.get<Task[]>('/tasks', { params })
  return data
}

export async function fetchTask(id: string): Promise<Task> {
  const { data } = await http.get<Task>(`/tasks/${id}`)
  return data
}

export async function createTask(req: TaskCreateRequest): Promise<Task> {
  const { data } = await http.post<Task>('/tasks', req)
  return data
}

export async function cancelTask(id: string): Promise<void> {
  await http.post(`/tasks/${id}/cancel`)
}

export async function retryTask(id: string): Promise<void> {
  await http.post(`/tasks/${id}/retry`)
}

export async function deleteTask(id: string): Promise<void> {
  await http.delete(`/tasks/${id}`)
}

export async function fetchTaskReport(id: string): Promise<{ content: string; path: string }> {
  const { data } = await http.get(`/tasks/${id}/report`)
  return data
}

export async function fetchTaskFiles(id: string): Promise<{ tree: Record<string, any>; project_dir: string; total: number }> {
  const { data } = await http.get(`/tasks/${id}/files`)
  return data
}

// ---------- 消耗 API ----------

export async function fetchCostSummary(): Promise<CostSummary> {
  const { data } = await http.get<CostSummary>('/costs/summary')
  return data
}

export async function fetchCostByModel(): Promise<Record<string, { prompt_tokens: number; completion_tokens: number; calls: number }>> {
  const { data } = await http.get('/costs/by-model')
  return data
}

// ---------- Agent API ----------

export async function fetchAgents(): Promise<AgentInfo[]> {
  const { data } = await http.get<AgentInfo[]>('/agents')
  return data
}

// ---------- Health ----------

export async function fetchHealth(): Promise<{ status: string; version: string }> {
  const { data } = await http.get('/health')
  return data
}

// ---------- File System ----------

export async function fetchDirs(path: string): Promise<{ path: string; dirs: { name: string; path: string }[]; error?: string }> {
  const { data } = await http.get('/fs/listdir', { params: { path } })
  return data
}

// ---------- Settings API ----------

export async function fetchProviders(): Promise<ProviderConfig[]> {
  const { data } = await http.get<ProviderConfig[]>('/settings/providers')
  return data
}

export async function updateProvider(id: string, req: ProviderUpdateRequest): Promise<{ message: string }> {
  const { data } = await http.put(`/settings/providers/${id}`, req)
  return data
}

export async function fetchLogs(lines: number = 200): Promise<LogsResponse> {
  const { data } = await http.get<LogsResponse>('/settings/logs', { params: { lines } })
  return data
}

export async function fetchEnvVariables(): Promise<EnvResponse> {
  const { data } = await http.get<EnvResponse>('/settings/env')
  return data
}

export async function updateEnvVariables(updates: Record<string, string>): Promise<{ message: string }> {
  const { data } = await http.put('/settings/env', { updates })
  return data
}

export async function fetchSystemStatus(): Promise<SystemStatus> {
  const { data } = await http.get<SystemStatus>('/settings/status')
  return data
}

export async function fetchMcpServers(): Promise<McpServerStatus[]> {
  const { data } = await http.get<{ servers: McpServerStatus[] }>('/settings/mcp')
  return data.servers
}

export async function addMcpServer(config: McpServer): Promise<{ message: string }> {
  const { data } = await http.post('/settings/mcp', config)
  return data
}

export async function updateMcpServer(serverId: string, updates: Partial<McpServer>): Promise<{ message: string }> {
  const { data } = await http.put(`/settings/mcp/${serverId}`, updates)
  return data
}

export async function deleteMcpServer(serverId: string): Promise<{ message: string }> {
  const { data } = await http.delete(`/settings/mcp/${serverId}`)
  return data
}

export async function connectMcpServer(serverId: string): Promise<McpConnectResult> {
  const { data } = await http.post<McpConnectResult>(`/settings/mcp/${serverId}/connect`)
  return data
}

export async function disconnectMcpServer(serverId: string): Promise<{ message: string }> {
  const { data } = await http.post(`/settings/mcp/${serverId}/disconnect`)
  return data
}

export async function fetchMcpServerTools(serverId: string): Promise<McpTool[]> {
  const { data } = await http.get<{ tools: McpTool[] }>(`/settings/mcp/${serverId}/tools`)
  return data.tools
}

// ---------- Dev Config ----------

export async function fetchDevConfig(): Promise<{ output_dir: string }> {
  const { data } = await http.get('/settings/dev-config')
  return data
}

export async function updateDevConfig(config: { output_dir: string }): Promise<{ message: string }> {
  const { data } = await http.put('/settings/dev-config', config)
  return data
}
