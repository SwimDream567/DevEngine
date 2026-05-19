/** 全局状态 store — WebSocket 驱动，组件订阅 */

import { ref, watch } from 'vue'
import type { Task } from '../types'

// 全局响应式任务列表（WebSocket 推送更新）
export const wsTasks = ref<Task[]>([])
export const wsConnected = ref(false)

let ws: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null

// 手动刷新回调（组件可以注册）
const refreshCallbacks: (() => void)[] = []

export function onRefresh(cb: () => void) {
  refreshCallbacks.push(cb)
}

function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const url = `${protocol}//${location.host}/ws/tasks`

  ws = new WebSocket(url)

  ws.onopen = () => {
    wsConnected.value = true
  }

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data)
      if (msg.type === 'status_update' && msg.tasks) {
        wsTasks.value = msg.tasks
        // 通知所有订阅者
        refreshCallbacks.forEach(cb => cb())
      }
      // heartbeat 消息仅保活，无需处理
    } catch (e) { console.warn('[WS] 消息解析失败', e) }
  }

  ws.onclose = () => {
    wsConnected.value = false
    reconnectTimer = setTimeout(connect, 3000)
  }

  ws.onerror = () => {
    ws?.close()
  }
}

connect()
