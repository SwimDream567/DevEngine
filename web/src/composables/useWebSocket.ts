/** WebSocket composable — 实时任务状态推送 */

import { ref, onUnmounted } from 'vue'
import type { WSMessage, Task } from '../types'

export function useWebSocket() {
  const tasks = ref<Task[]>([])
  const connected = ref(false)
  const logs = ref<string[]>([])
  let ws: WebSocket | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = `${protocol}//${location.host}/ws/tasks`
    
    ws = new WebSocket(url)
    
    ws.onopen = () => {
      connected.value = true
      console.log('[WS] Connected')
    }
    
    ws.onmessage = (event) => {
      try {
        const msg: WSMessage = JSON.parse(event.data)
        if (msg.type === 'status_update' && msg.tasks) {
          tasks.value = msg.tasks
        }
        if (msg.type === 'log' && msg.log) {
          logs.value.push(msg.log)
          if (logs.value.length > 500) logs.value = logs.value.slice(-500)
        }
      } catch { /* ignore */ }
    }
    
    ws.onclose = () => {
      connected.value = false
      // 自动重连，间隔 5 秒
      reconnectTimer = setTimeout(connect, 5000)
    }
    
    ws.onerror = () => {
      ws?.close()
    }
  }

  function disconnect() {
    if (reconnectTimer) clearTimeout(reconnectTimer)
    ws?.close()
    ws = null
  }

  connect()
  onUnmounted(disconnect)

  return { tasks, connected, logs, disconnect }
}
