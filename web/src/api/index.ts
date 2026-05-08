/** API 层 — 封装所有后端接口 */

import axios from 'axios'
import type { Task, TaskCreateRequest, CostSummary, AgentInfo } from '../types'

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
