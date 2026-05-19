<template>
  <div class="app-layout" :class="{ 'scene-visible': true, 'scene-fullscreen': showSceneFullscreen }">
    <!-- 3D Office Scene Background Layer (always on) -->
    <div class="scene-background">
      <div class="scene-canvas-wrap" ref="sceneCanvasRef"></div>
    </div>

    <!-- 左侧导航栏 -->
    <aside class="sidebar" :class="{ collapsed: sidebarCollapsed }">
      <div class="sidebar-header">
        <div class="logo">
          <svg class="logo-icon" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
            <!-- 菱形外框 -->
            <path d="M16 2L30 16L16 30L2 16Z" fill="#409eff" />
            <!-- 内部六边形网格（代表 Agent 网络） -->
            <path d="M16 7L23 11.5V20.5L16 25L9 20.5V11.5Z" stroke="#fff" stroke-width="1.2" fill="none" opacity="0.5" />
            <!-- 中心到各顶点的连线（代表 Agent 协作） -->
            <line x1="16" y1="16" x2="16" y2="7" stroke="#fff" stroke-width="1" opacity="0.4" />
            <line x1="16" y1="16" x2="23" y2="20.5" stroke="#fff" stroke-width="1" opacity="0.4" />
            <line x1="16" y1="16" x2="9" y2="20.5" stroke="#fff" stroke-width="1" opacity="0.4" />
            <line x1="16" y1="16" x2="23" y2="11.5" stroke="#fff" stroke-width="1" opacity="0.4" />
            <line x1="16" y1="16" x2="9" y2="11.5" stroke="#fff" stroke-width="1" opacity="0.4" />
            <line x1="16" y1="16" x2="16" y2="25" stroke="#fff" stroke-width="1" opacity="0.4" />
            <!-- 节点（6 个 Agent + 1 个中心调度器） -->
            <circle cx="16" cy="16" r="2.8" fill="#fff" />
            <circle cx="16" cy="7" r="1.8" fill="#fff" opacity="0.8" />
            <circle cx="23" cy="11.5" r="1.8" fill="#fff" opacity="0.8" />
            <circle cx="23" cy="20.5" r="1.8" fill="#fff" opacity="0.8" />
            <circle cx="16" cy="25" r="1.8" fill="#fff" opacity="0.8" />
            <circle cx="9" cy="20.5" r="1.8" fill="#fff" opacity="0.8" />
            <circle cx="9" cy="11.5" r="1.8" fill="#fff" opacity="0.8" />
          </svg>
          <span class="logo-text">DevEngine</span>
        </div>
        <div class="version-tag">V9</div>
      </div>

      <nav class="sidebar-nav">
        <router-link
          v-for="(item, index) in navItems"
          :key="item.path"
          :to="item.path"
          class="nav-item"
          :class="{ active: $route.path === item.path || (item.path !== '/' && $route.path.startsWith(item.path)) }"
          :style="{ animationDelay: `${index * 60}ms` }"
        >
          <el-icon :size="18"><component :is="item.icon" /></el-icon>
          <span class="nav-label">{{ item.label }}</span>
          <el-badge v-if="item.badge" :value="item.badge" :type="item.badgeType || 'info'" :max="99" />
        </router-link>
      </nav>

      <div class="sidebar-footer">
        <div class="ws-status" :class="{ connected: wsConnected }">
          <span class="ws-dot"></span>
          {{ wsConnected ? '实时连接' : '未连接' }}
        </div>
      </div>
    </aside>

    <!-- 主内容区 -->
    <main class="main-content" :class="{ 'sidebar-collapsed': sidebarCollapsed }">
      <header class="top-bar">
        <button class="sidebar-toggle-btn" @click="sidebarCollapsed = !sidebarCollapsed" :title="sidebarCollapsed ? '展开菜单' : '收起菜单'">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <line v-if="sidebarCollapsed" x1="3" y1="6" x2="21" y2="6"/>
            <line v-if="sidebarCollapsed" x1="3" y1="12" x2="21" y2="12"/>
            <line v-if="sidebarCollapsed" x1="3" y1="18" x2="21" y2="18"/>
            <polyline v-if="!sidebarCollapsed" points="15 18 9 12 15 6"/>
          </svg>
        </button>
        <h1 class="page-title">{{ currentTitle }}</h1>
        <div class="top-actions">
          <el-button type="primary" @click="$router.push('/submit')" :icon="EditPen">
            提交新需求
          </el-button>
        </div>
      </header>
      <div class="content-area">
        <ErrorBoundary>
          <router-view v-slot="{ Component, route }">
            <transition name="fade-fast" mode="out-in">
              <component :is="Component" :key="route.path" />
            </transition>
          </router-view>
        </ErrorBoundary>
      </div>
    </main>

    <!-- Live View Overlay — 根层级渲染，不依赖 Teleport/Transition -->
    <div v-if="showSceneFullscreen" class="live-view">
      <div class="live-overlay">
        <div class="live-header">
          <div class="live-title">
            <button class="live-back-btn" @click="$router.back()" title="返回">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <polyline points="15 18 9 12 15 6"/>
              </svg>
            </button>
            <span class="live-badge"><span class="live-dot"></span> 直播中</span>
            <span class="live-summary">{{ liveAgentCount }} 位 Agent · {{ liveWorkingCount }} 在岗</span>
          </div>
        </div>
        <div class="live-agents-bar">
          <div v-for="agent in liveAgents" :key="agent.key" class="live-agent-chip" :class="{ working: agent.status === 'working' }">
            <div class="chip-avatar" :style="{ background: liveAgentColor(agent.key) }">{{ LIVE_AVATARS[agent.key] }}</div>
            <span class="chip-name">{{ LIVE_NAMES[agent.key] }}</span>
            <span v-if="agent.current_action" class="chip-action">{{ agent.current_action }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { EditPen } from '@element-plus/icons-vue'
import ErrorBoundary from './components/ErrorBoundary.vue'
import { wsTasks, wsConnected } from './stores/wsStore'
import { initTheme } from './stores/themeStore'
import { OfficeScene } from './scene/OfficeScene'
import { fetchAgents } from './api'
import type { AgentInfo } from './types'

initTheme()

// ═══ Route ═══
const route = useRoute()
const router = useRouter()

// ═══ Sidebar ═══
const sidebarCollapsed = ref(false)

// ═══ 3D Scene Background ═══
const sceneCanvasRef = ref<HTMLDivElement | null>(null)
const showSceneFullscreen = ref(false)
let officeScene: OfficeScene | null = null
let scenePollTimer: ReturnType<typeof setInterval> | null = null
const sceneAgentStates = ref<Record<string, string>>({})
const sceneAgentActions = ref<Record<string, string>>({})

// Initialize scene on mount
onMounted(async () => {
  await nextTick()
  if (sceneCanvasRef.value) {
    officeScene = new OfficeScene(sceneCanvasRef.value)
    ;(window as any).__officeScene = officeScene
  }
  // Poll agent states for 3D scene
  scenePollTimer = setInterval(() => { if (officeScene) updateSceneAgents() }, 3000)
})

// Control fullscreen mode based on route
watch(() => route.path, (path) => {
  showSceneFullscreen.value = path === '/live'
}, { immediate: true })

// Feed scene agent states to 3D
function updateSceneAgents() {
  if (!officeScene) return
  officeScene.updateAgentStates(sceneAgentStates.value, sceneAgentActions.value)
}

// Expose scene state updater for child views
function setSceneAgentStates(states: Record<string, string>, actions?: Record<string, string>) {
  sceneAgentStates.value = states
  if (actions) sceneAgentActions.value = actions
  if (officeScene && !officeScene['_paused']) updateSceneAgents()
}
;(window as any).__setSceneAgentStates = setSceneAgentStates

// ═══ Live View Overlay Data ═══
const LIVE_ORDER = ['planner','scaffold','backend_coder','frontend_coder','api_tester','ui_tester','reviewer']
const LIVE_NAMES: Record<string, string> = {
  planner: '规划师', scaffold: '调度员', backend_coder: '后端开发',
  frontend_coder: '前端开发', api_tester: '接口测试', ui_tester: 'UI测试', reviewer: '审查员',
}
const LIVE_AVATARS: Record<string, string> = {
  planner: '规', scaffold: '调', backend_coder: '后', frontend_coder: '前',
  api_tester: '接', ui_tester: '验', reviewer: '审',
}
const liveAgents = ref<AgentInfo[]>([])
let livePollTimer: ReturnType<typeof setInterval> | null = null

const liveAgentCount = computed(() => liveAgents.value.length)
const liveWorkingCount = computed(() => liveAgents.value.filter(a => a.status === 'working').length)

function liveAgentColor(key: string): string {
  const m: Record<string, string> = {
    planner:'#38BDF8', scaffold:'#7C3AED', backend_coder:'#2DD4BF',
    frontend_coder:'#FB7185', api_tester:'#FBBF24', ui_tester:'#FB923C', reviewer:'#A78BFA'
  }
  return m[key] || '#ccc'
}

async function loadLiveAgents() {
  try {
    const data = await fetchAgents()
    liveAgents.value = [...data].sort((a, b) => {
      const ia = LIVE_ORDER.indexOf(a.key), ib = LIVE_ORDER.indexOf(b.key)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
    const states: Record<string, string> = {}
    for (const a of liveAgents.value) {
      states[a.key] = a.status === 'working' ? 'working' : 'idle'
    }
    setSceneAgentStates(states)
  } catch { /* ignore */ }
}

watch(showSceneFullscreen, (active) => {
  if (active) {
    loadLiveAgents()
    livePollTimer = setInterval(loadLiveAgents, 3000)
  } else {
    if (livePollTimer) { clearInterval(livePollTimer); livePollTimer = null }
    liveAgents.value = []
  }
}, { immediate: true })

const pendingCount = computed(() => wsTasks.value.filter(t => t.status === 'pending').length)
const failedCount = computed(() => wsTasks.value.filter(t => t.status === 'failed').length)

const navItems = computed(() => [
  { path: '/dashboard', label: '工作台', icon: 'Monitor', badge: 0 },
  { path: '/tasks', label: '任务看板', icon: 'Grid', badge: pendingCount.value || failedCount.value || undefined, badgeType: failedCount.value ? ('danger' as const) : ('warning' as const) },
  { path: '/submit', label: '提交需求', icon: 'EditPen', badge: 0 },
  { path: '/costs', label: '资源消耗', icon: 'TrendCharts', badge: 0 },
  { path: '/agents', label: 'Agent 状态', icon: 'Cpu', badge: 0 },
  { path: '/live', label: '协作直播', icon: 'VideoCamera', badge: 0, isLive: true },
  { path: '/settings', label: '系统设置', icon: 'Setting', badge: 0 },
])

const currentTitle = computed(() => {
  const m: Record<string, string> = {
    '/dashboard': '工作台',
    '/tasks': '任务看板',
    '/submit': '提交需求',
    '/costs': '资源消耗',
    '/agents': 'Agent 状态',
    '/live': '协作直播',
    '/settings': '系统设置',
  }
  return m[route.path] || '任务详情'
})

onUnmounted(() => {
  if (scenePollTimer) clearInterval(scenePollTimer)
  if (officeScene) { officeScene.dispose(); officeScene = null }
})
</script>

<style>
/* ====== Liquid Glass Design System ====== */
:root {
  /* -- Background Layers -- */
  --bg-body: #f0f2f5;
  --bg-card: #ffffff;
  --bg-muted: #f5f7fa;
  --bg-hover: #f0f2f5;

  /* -- Glass Surfaces — Liquid Glass v3 (near-transparent + refraction) -- */
  --glass-bg: rgba(255, 255, 255, 0.08);
  --glass-bg-hover: rgba(255, 255, 255, 0.16);
  --glass-bg-elevated: rgba(255, 255, 255, 0.18);
  --glass-bg-panel: rgba(255, 255, 255, 0.06);
  --glass-bg-deep: rgba(255, 255, 255, 0.04);
  --glass-bg-toolbar: rgba(255, 255, 255, 0.05);
  --glass-border: rgba(255, 255, 255, 0.8);
  --glass-border-subtle: rgba(255, 255, 255, 0.4);
  --glass-border-hover: rgba(255, 255, 255, 0.9);
  --glass-inner-glow: inset 0 1px 0 rgba(255, 255, 255, 0.4);
  --glass-inner-glow-strong: inset 0 1px 0 rgba(255, 255, 255, 0.6);
  --glass-shadow: 0 4px 24px rgba(0, 0, 0, 0.06), 0 1px 4px rgba(0, 0, 0, 0.03);
  --glass-shadow-hover: 0 8px 32px rgba(0, 0, 0, 0.1), 0 2px 8px rgba(0, 0, 0, 0.05);
  --glass-shadow-dialog: 0 16px 48px rgba(0, 0, 0, 0.12), 0 4px 16px rgba(0, 0, 0, 0.05);
  --glass-blur: blur(2px) saturate(180%);
  --glass-blur-heavy: blur(3px) saturate(180%);
  --glass-radius: 20px;
  --glass-radius-lg: 24px;
  --glass-radius-sm: 14px;
  --glass-radius-xs: 10px;
  --glass-transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);

  /* -- Text Hierarchy -- */
  --text-primary: #1d1e2c;
  --text-secondary: #3b3f4a;
  --text-muted: #5a5f6b;
  --text-placeholder: #787d89;

  /* -- Borders -- */
  --border: #e8e8e8;
  --border-light: #f0f0f0;

  /* -- Shadows -- */
  --shadow-sm: 0 1px 3px rgba(0,0,0,0.06);
  --shadow-md: 0 2px 8px rgba(0,0,0,0.1);

  /* -- Accent Palette -- */
  --accent: #409eff;
  --accent-light: #ecf5ff;
  --accent-glass: rgba(64, 158, 255, 0.12);
  --accent-glass-border: rgba(64, 158, 255, 0.25);
  --accent-glass-hover: rgba(64, 158, 255, 0.18);
  --success: #67C23A;
  --warning: #E6A23C;
  --danger: #F56C6C;

  /* -- Legacy compat -- */
  --sidebar-bg: #ffffff;
  --sidebar-text: #1d1e2c;
  --sidebar-muted: rgba(0,0,0,0.45);
  --sidebar-hover: rgba(0,0,0,0.04);
  --sidebar-border: #f0f0f0;
  --sidebar-active-bg: rgba(64,158,255,0.08);
  --topbar-bg: #ffffff;
  --topbar-border: #e8e8e8;
}

/* 全局重置 */
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  background: transparent;
  color: var(--text-primary);
}

.app-layout { display: flex; min-height: 100vh; position: relative; }

/* ── 3D Scene Background (always visible) ── */
.scene-background {
  position: fixed; inset: 0; z-index: 0;
}
.scene-canvas-wrap { width: 100%; height: 100%; }
.scene-canvas-wrap canvas { display: block; }

/* Default: scene visible behind glass panels */
.scene-visible { background: transparent !important; }
.scene-visible .sidebar {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03));
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  border-right: 1px solid rgba(255, 255, 255, 0.8);
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6);
  transition: var(--glass-transition);
}
.scene-visible .main-content { background: transparent; }
.scene-visible .top-bar {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03));
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.8);
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6);
}
.scene-visible .content-area {
  background: transparent;
}

/* Fullscreen mode (LiveView): hide sidebar & top-bar */
.scene-fullscreen .sidebar {
  transform: translateX(-100%);
  opacity: 0;
  pointer-events: none;
  z-index: -1;
}
.scene-fullscreen .main-content { margin-left: 0 !important; pointer-events: none; }
.scene-fullscreen .top-bar { display: none; }
.scene-fullscreen .content-area { padding: 0 !important; background: transparent !important; pointer-events: none; }

/* ── Sidebar — Liquid Glass Panel ── */
.sidebar {
  width: 220px;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03));
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  color: #374151;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  position: fixed;
  top: 0;
  left: 0;
  bottom: 0;
  z-index: 100;
  border-right: 1px solid rgba(255, 255, 255, 0.8);
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6);
  transition: transform 0.3s cubic-bezier(0.4,0,0.2,1);
}
.sidebar.collapsed {
  transform: translateX(-100%);
}
.sidebar.collapsed ~ .main-content {
  margin-left: 0 !important;
}
.main-content.sidebar-collapsed {
  margin-left: 0 !important;
}
.sidebar-header {
  padding: 18px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid transparent;
  position: relative;
  overflow: hidden;
}
.sidebar-header::before {
  content: '';
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 50%;
  background: linear-gradient(180deg, rgba(255,255,255,0.15), transparent);
  pointer-events: none;
}
.sidebar-header::after {
  content: '';
  position: absolute;
  bottom: -1px;
  left: 14px;
  right: 14px;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(64, 158, 255, 0.3), rgba(167, 139, 250, 0.2), rgba(251, 191, 36, 0.15), rgba(45, 212, 191, 0.2), transparent);
}
.logo { display: flex; align-items: center; gap: 10px; }
.logo-icon { width: 36px; height: 36px; flex-shrink: 0; filter: drop-shadow(0 2px 6px rgba(64, 158, 255, 0.3)); }
.logo-text { font-size: 17px; font-weight: 700; letter-spacing: -0.3px; color: #1d1e2c; }
.version-tag {
  font-size: 10px;
  background: linear-gradient(135deg, rgba(64,158,255,0.15), rgba(64,158,255,0.08));
  color: #409eff;
  padding: 2px 10px;
  border-radius: 10px;
  font-weight: 600;
  letter-spacing: 0.5px;
  border: 1px solid rgba(64,158,255,0.15);
}

.sidebar-nav { flex: 1; padding: 12px 8px; }
.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  color: #6b7280;
  text-decoration: none;
  font-size: 13.5px;
  font-weight: 500;
  transition: var(--glass-transition);
  margin-bottom: 2px;
  animation: nav-slide 0.4s ease-out both;
  position: relative;
  border: 1px solid transparent;
}
.nav-item:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #1d1e2c;
  border-color: rgba(255, 255, 255, 0.5);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.02), inset 0 1px 0 rgba(255, 255, 255, 0.2);
}
.nav-item.active {
  background: linear-gradient(135deg, rgba(64, 158, 255, 0.12), rgba(167, 139, 250, 0.08), rgba(45, 212, 191, 0.06));
  color: #409eff;
  border-color: rgba(64, 158, 255, 0.2);
  box-shadow: 0 2px 12px rgba(64, 158, 255, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.4);
}
.nav-item.active::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 6px;
  bottom: 6px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: linear-gradient(180deg, #409eff, #79bbff);
  box-shadow: 0 0 8px rgba(64, 158, 255, 0.4);
}
.nav-label { flex: 1; }

.sidebar-footer {
  padding: 14px;
  border-top: 1px solid transparent;
  position: relative;
}
.sidebar-footer::before {
  content: '';
  position: absolute;
  top: -1px;
  left: 14px;
  right: 14px;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(64, 158, 255, 0.12), transparent);
}
.ws-status {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #9ca3af;
  font-weight: 500;
}
.ws-status.connected { color: #67C23A; }
.ws-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: #d1d5db;
}
.ws-status.connected .ws-dot {
  background: #67C23A;
  box-shadow: 0 0 8px rgba(103,194,58,0.5);
}

/* 主内容区 */
.main-content {
  flex: 1;
  margin-left: 220px;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  position: relative;
  z-index: 10;
}
.top-bar {
  height: 56px;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03));
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.8);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  flex-shrink: 0;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6);
  position: relative;
  overflow: hidden;
}
.top-bar::before {
  content: '';
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 40%;
  background: linear-gradient(180deg, rgba(255,255,255,0.12), transparent);
  pointer-events: none;
}
.top-bar::after {
  content: '';
  position: absolute;
  bottom: -1px;
  left: 24px;
  right: 24px;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(64, 158, 255, 0.3), rgba(167, 139, 250, 0.25), rgba(251, 191, 36, 0.2), rgba(45, 212, 191, 0.25), transparent);
}
.page-title { font-size: 16px; font-weight: 600; color: var(--text-primary); letter-spacing: -0.2px; }
.sidebar-toggle-btn {
  width: 34px; height: 34px; border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.5);
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-secondary);
  cursor: pointer; display: flex; align-items: center; justify-content: center;
  transition: var(--glass-transition); flex-shrink: 0;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5);
}
.sidebar-toggle-btn:hover {
  color: var(--text-primary);
  background: rgba(255, 255, 255, 0.15);
  border-color: rgba(255, 255, 255, 0.35);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.3);
}
.top-actions { display: flex; align-items: center; gap: 12px; }
.content-area {
  flex: 1;
  padding: 20px 24px;
  overflow-y: auto;
}

/* 全局滚动条美化 — Liquid Glass */
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-thumb {
  background: rgba(144, 147, 153, 0.3);
  border-radius: 3px;
}
::-webkit-scrollbar-thumb:hover { background: rgba(144, 147, 153, 0.5); }
::-webkit-scrollbar-track { background: transparent; }

/* ====== 全局动画 ====== */

/* 路由切换：快速淡入淡出 */
.fade-fast-enter-active,
.fade-fast-leave-active {
  transition: opacity 0.15s ease;
}
.fade-fast-enter-from,
.fade-fast-leave-to {
  opacity: 0;
}

/* 兼容旧引用 */
.fade-slide-enter-active,
.fade-slide-leave-active {
  transition: opacity 0.15s ease;
}
.fade-slide-enter-from,
.fade-slide-leave-to {
  opacity: 0;
}

/* 卡片入场：快速交错上浮 */
@keyframes card-in {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}
.anim-card {
  animation: card-in 0.2s ease-out both;
}

/* 数字滚动 */
@keyframes count-pop {
  0% { transform: scale(1); }
  50% { transform: scale(1.15); }
  100% { transform: scale(1); }
}
.anim-pop {
  animation: count-pop 0.4s ease;
}

/* 脉冲呼吸（Agent 工作指示）— 边框流光 */
@keyframes breathe {
  0%   { border-color: rgba(64,158,255,0.2); box-shadow: 0 0 0 0 rgba(64,158,255,0.0); }
  50%  { border-color: rgba(64,158,255,0.95); box-shadow: 0 0 24px 4px rgba(64,158,255,0.2); }
  100% { border-color: rgba(64,158,255,0.2); box-shadow: 0 0 0 0 rgba(64,158,255,0.0); }
}
.anim-breathe {
  animation: breathe 2s ease-in-out infinite;
}

/* 侧边栏导航项入场 */
@keyframes nav-slide {
  from { opacity: 0; transform: translateX(-12px); }
  to { opacity: 1; transform: translateX(0); }
}

/* 状态变化闪烁 */
@keyframes flash-once {
  0% { background-color: rgba(64,158,255,0.15); }
  100% { background-color: transparent; }
}
.anim-flash {
  animation: flash-once 0.8s ease;
}

/* ═══════════════════════════════════════════════════
   Liquid Glass v3 — 近乎透明 + 棱镜折射色散
   ═══════════════════════════════════════════════════ */

/* ── el-card ── */
.scene-visible .el-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03)) !important;
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  border: 1px solid rgba(255, 255, 255, 0.8) !important;
  border-radius: 14px !important;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6) !important;
  position: relative;
  overflow: hidden;
  transition: all 0.3s ease;
}
.scene-visible .el-card::before { display: none; }
.scene-visible .el-card:hover {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.06)) !important;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.7) !important;
  transform: translateY(-2px);
}
.scene-visible .el-card__header {
  background: transparent !important;
  border-bottom: 1px solid rgba(255, 255, 255, 0.4) !important;
}

/* ═══════════════════════════════════════════════════
   统一液态玻璃 — 匹配路径说明卡片效果
   ═══════════════════════════════════════════════════ */
.scene-visible .submit-card,
.scene-visible .recent-card,
.scene-visible .stat-card,
.scene-visible .panel,
.scene-visible .kanban-column,
.scene-visible .task-card,
.scene-visible .kanban-toolbar,
.scene-visible .overview-item,
.scene-visible .list-view,
.scene-visible .provider-card {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03)) !important;
  -webkit-backdrop-filter: blur(2px) !important;
  backdrop-filter: blur(2px) !important;
  border: 1px solid rgba(255, 255, 255, 0.8) !important;
  border-radius: 14px !important;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6) !important;
  transition: all 0.3s ease !important;
}
.scene-visible .submit-card:hover,
.scene-visible .recent-card:hover,
.scene-visible .stat-card:hover,
.scene-visible .panel:hover,
.scene-visible .kanban-column:hover,
.scene-visible .task-card:hover,
.scene-visible .provider-card:hover {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.06)) !important;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.7) !important;
  transform: translateY(-2px) !important;
}

/* ── el-table ── */
.scene-visible .el-table {
  background: linear-gradient(135deg, rgba(255,255,255,0.08), rgba(255,255,255,0.03)) !important;
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  border: 1px solid rgba(255, 255, 255, 0.8) !important;
  border-radius: 14px !important;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6) !important;
  --el-table-bg-color: transparent;
  --el-table-tr-bg-color: transparent;
  --el-table-header-bg-color: rgba(255, 255, 255, 0.1);
  --el-table-row-hover-bg-color: rgba(64, 158, 255, 0.08);
  --el-table-border-color: rgba(255, 255, 255, 0.15);
  border-radius: var(--glass-radius-sm) !important;
  overflow: hidden;
  position: relative;
}
.scene-visible .el-table--striped .el-table__body tr.el-table__row--striped td.el-table__cell {
  background: rgba(255, 255, 255, 0.04) !important;
}

/* ── el-dialog ── */
.scene-visible .el-dialog {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03)) !important;
  -webkit-backdrop-filter: blur(2px);
  backdrop-filter: blur(2px);
  border: 1px solid rgba(255, 255, 255, 0.8) !important;
  border-radius: 14px !important;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.6) !important;
  position: relative;
  overflow: hidden;
}
.scene-visible .el-dialog::before { display: none; }

/* ── el-tag ── */
.scene-visible .el-tag {
  background: rgba(64, 158, 255, 0.06) !important;
  border: 1px solid rgba(64, 158, 255, 0.2) !important;
  border-radius: 8px !important;
}

/* ── el-button — default glass ── */
.scene-visible .el-button--default {
  background: rgba(255,255,255,0.1) !important;
  border: 1px solid rgba(255, 255, 255, 0.25) !important;
  border-radius: var(--glass-radius-xs) !important;
  box-shadow: 0 2px 8px rgba(0,0,0,0.03), inset 0 1px 0 rgba(255,255,255,0.3) !important;
  transition: var(--glass-transition);
}
.scene-visible .el-button--default:hover {
  background: rgba(255,255,255,0.18) !important;
  border-color: rgba(255, 255, 255, 0.4) !important;
  box-shadow: 0 4px 12px rgba(0,0,0,0.05), inset 0 1px 0 rgba(255,255,255,0.4) !important;
  transform: translateY(-1px);
}

/* ── el-button — primary glass ── */
.scene-visible .el-button--primary {
  background: linear-gradient(135deg, rgba(64,158,255,0.7), rgba(64,130,255,0.8)) !important;
  border: 1px solid rgba(64,158,255,0.35) !important;
  border-radius: var(--glass-radius-xs) !important;
  box-shadow: 0 4px 16px rgba(64,158,255,0.15), inset 0 1px 0 rgba(255,255,255,0.2) !important;
  transition: var(--glass-transition);
}
.scene-visible .el-button--primary:hover {
  background: linear-gradient(135deg, rgba(64,158,255,0.8), rgba(64,130,255,0.9)) !important;
  box-shadow: 0 6px 20px rgba(64,158,255,0.25), inset 0 1px 0 rgba(255,255,255,0.25) !important;
  transform: translateY(-1px);
}

/* ── el-input ── */
.scene-visible .el-input__wrapper {
  background: rgba(255,255,255,0.1) !important;
  border: 1px solid rgba(255, 255, 255, 0.25) !important;
  border-radius: var(--glass-radius-xs) !important;
  box-shadow: inset 0 1px 2px rgba(0,0,0,0.03) !important;
  transition: var(--glass-transition);
}
.scene-visible .el-input__wrapper:hover {
  background: rgba(255,255,255,0.16) !important;
  border-color: rgba(64, 158, 255, 0.2) !important;
}
.scene-visible .el-input__wrapper.is-focus {
  border-color: rgba(64, 158, 255, 0.35) !important;
  box-shadow: 0 0 0 3px rgba(64, 158, 255, 0.08) !important;
}

/* ── stat-card ── (unified glass handled above) ── */

/* ── panel-header / column-header — separators ── */
.scene-visible .panel-header {
  border-bottom: 1px solid rgba(255, 255, 255, 0.4) !important;
}
.scene-visible .column-header {
  border-bottom: 1px solid rgba(255, 255, 255, 0.4) !important;
}

/* ── list-view ── */
.scene-visible .list-view {
  background: rgba(255,255,255,0.06) !important;
  border: 1px solid rgba(255, 255, 255, 0.5) !important;
  border-radius: var(--glass-radius) !important;
}

/* ── agent-item ── */
.scene-visible .agent-item {
  background: rgba(255,255,255,0.08) !important;
  border: 1px solid rgba(255, 255, 255, 0.5) !important;
  border-radius: var(--glass-radius-xs) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25) !important;
  transition: var(--glass-transition);
}
.scene-visible .agent-item:hover {
  background: rgba(255,255,255,0.14) !important;
  border-color: rgba(255, 255, 255, 0.3) !important;
}

/* ── kanban-toolbar, settings-tabs, provider-card, submit-card, recent-card ── */
/* All handled by unified liquid glass rule above — no backdrop-filter */

/* ── agent-chip ── */
.scene-visible .agent-chip {
  background: rgba(255,255,255,0.08) !important;
  border: 1px solid rgba(255, 255, 255, 0.5) !important;
  border-radius: var(--glass-radius-xs) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25) !important;
}
.scene-visible .agent-chip.working {
  border-color: rgba(103,194,58,0.25) !important;
  background: linear-gradient(135deg, rgba(103,194,58,0.08), rgba(103,194,58,0.03)) !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25), 0 0 12px rgba(103,194,58,0.08) !important;
}

/* ═══════════════════════════════════════════════════
   Live View Overlay — 根层级渲染，z-index 最高
   ═══════════════════════════════════════════════════ */
.live-view {
  position: fixed; inset: 0; z-index: 200;
  pointer-events: none;
  display: flex; flex-direction: column;
  justify-content: space-between;
}
.live-overlay {
  position: absolute; inset: 0;
  display: flex; flex-direction: column;
  justify-content: space-between;
  pointer-events: none;
}
.live-header {
  padding: 12px 24px;
  background: rgba(10, 10, 20, 0.75);
  pointer-events: auto;
}
.live-title { display: flex; align-items: center; gap: 12px; }
.live-back-btn {
  width: 32px; height: 32px; border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.15);
  background: rgba(255,255,255,0.08);
  color: rgba(255,255,255,0.7);
  cursor: pointer; display: flex; align-items: center; justify-content: center;
  transition: all 0.2s;
}
.live-back-btn:hover {
  background: rgba(255,255,255,0.15);
  color: #fff;
  border-color: rgba(255,255,255,0.3);
}
.live-badge {
  display: inline-flex; align-items: center; gap: 6px;
  background: #22c55e; color: #fff; font-size: 12px; font-weight: 700;
  padding: 4px 14px; border-radius: 12px;
  animation: badge-glow 2s ease-in-out infinite;
}
.live-dot { width: 6px; height: 6px; border-radius: 50%; background: #fff; animation: dot-blink 1s ease-in-out infinite; }
@keyframes dot-blink { 0%,100%{opacity:1} 50%{opacity:.2} }
@keyframes badge-glow { 0%,100%{box-shadow:0 0 0 0 rgba(34,197,94,0.4)} 50%{box-shadow:0 0 12px 3px rgba(34,197,94,0.2)} }
.live-summary { font-size: 13px; color: rgba(255,255,255,0.7); font-weight: 500; }
.live-agents-bar {
  padding: 10px 24px;
  background: rgba(10, 10, 20, 0.8);
  display: flex; gap: 10px; overflow-x: auto;
  pointer-events: auto;
}
.live-agent-chip {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 12px; border-radius: 10px;
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.08);
  white-space: nowrap; flex-shrink: 0;
  transition: all 0.3s;
}
.live-agent-chip.working {
  border-color: rgba(34,197,94,0.3);
  background: rgba(34,197,94,0.08);
}
.live-agent-chip .chip-avatar {
  width: 24px; height: 24px; border-radius: 6px;
  display: flex; align-items: center; justify-content: center;
  font-size: 10px; font-weight: 800; color: #fff; flex-shrink: 0;
}
.live-agent-chip .chip-name { font-size: 12px; font-weight: 600; color: rgba(255,255,255,0.85); }
.live-agent-chip .chip-action {
  font-size: 10px; color: rgba(255,255,255,0.5);
  max-width: 160px; overflow: hidden; text-overflow: ellipsis;
}
</style>
