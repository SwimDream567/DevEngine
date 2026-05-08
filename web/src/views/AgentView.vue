<template>
  <!-- SVG Liquid Glass Filter — 折射 + 镜面光照 -->
  <svg class="lg-svg" aria-hidden="true">
    <defs>
      <filter id="lg-distort" x="-5%" y="-5%" width="110%" height="110%">
        <!-- 生成柔和噪波 -->
        <feTurbulence type="fractalNoise" baseFrequency="0.008" numOctaves="2" seed="3" result="noise" />
        <feGaussianBlur in="noise" stdDeviation="2" result="smooth" />
        <!-- 边缘折射扭曲 -->
        <feDisplacementMap in="SourceGraphic" in2="smooth" scale="12" xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  </svg>

  <div class="agent-view">
    <div class="agent-cards">
      <div
        v-for="agent in agents"
        :key="agent.key"
        class="glass-card"
        :class="{ working: agentStates[agent.key] === 'working' }"
      >
        <!-- Agent 个性色光晕 -->
        <div class="card-glow" :style="{ background: `radial-gradient(ellipse at 25% -10%, ${agentColor(agent.key)}30, transparent 65%)` }"></div>

        <div class="card-header">
          <div class="card-avatar" :style="{ background: `linear-gradient(135deg, ${agentColor(agent.key)}, ${agentColor(agent.key)}bb)` }">
            <span class="avatar-text">{{ AGENT_AVATARS[agent.key] || '?' }}</span>
            <span v-if="agentStates[agent.key] === 'working'" class="avatar-pulse"></span>
          </div>
          <div class="card-identity">
            <div class="card-name">{{ agent.name || AGENT_DISPLAY_NAMES[agent.key] }}</div>
            <div class="card-role">{{ agent.description || agent.key }}</div>
          </div>
          <div class="card-status-badge" :class="agentStates[agent.key]">
            <span class="status-dot"></span>
            {{ agentStates[agent.key] === 'working' ? '在岗' : '空闲' }}
          </div>
        </div>

        <div class="card-action-bar" :class="{ active: agentActions[agent.key] && agentActions[agent.key] !== '空闲' }">
          <div class="action-content">
            <span v-if="agentActions[agent.key] && agentActions[agent.key] !== '空闲'" class="action-indicator"></span>
            <span class="action-text">{{ (agentActions[agent.key] && agentActions[agent.key] !== '空闲') ? agentActions[agent.key] : '等待任务分配...' }}</span>
          </div>
        </div>

        <div class="card-info">
          <div class="info-row">
            <span class="info-label">模型</span>
            <span class="info-value model-value">{{ agent.model || '—' }}</span>
          </div>
          <div class="info-row">
            <span class="info-label">供应商</span>
            <span class="info-value">{{ agent.provider || '—' }}</span>
          </div>
          <div class="info-row" v-if="agent.active_slot">
            <span class="info-label">活跃槽位</span>
            <span class="info-value">{{ agent.active_slot }}</span>
          </div>
          <div class="info-row" v-if="agent.phases?.length">
            <span class="info-label">阶段</span>
            <span class="info-value">{{ agent.phases.join(' → ') }}</span>
          </div>
        </div>

        <div class="card-tools">
          <div class="tools-header">
            <span class="tools-icon">🔧</span>
            <span class="tools-label">工具</span>
            <span v-if="agent.tools?.length" class="tools-count">{{ agent.tools.length }}</span>
          </div>
          <div class="tools-list" v-if="agent.tools?.length">
            <span v-for="t in agent.tools" :key="t" class="tool-tag">{{ t }}</span>
          </div>
          <div class="tools-list" v-else>
            <span class="tool-empty">无</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, reactive, onMounted, onUnmounted } from 'vue'
import { fetchAgents } from '../api'
import type { AgentInfo } from '../types'

const agents = ref<AgentInfo[]>([])
const firstLoad = ref(true)
let timer: ReturnType<typeof setInterval>

const AGENT_ORDER = ['planner','scaffold','backend_coder','frontend_coder','api_tester','ui_tester','reviewer']
const AGENT_DISPLAY_NAMES: Record<string, string> = {
  planner: '规划师', scaffold: '调度员', backend_coder: '后端开发',
  frontend_coder: '前端开发', api_tester: '接口测试', ui_tester: 'UI测试', reviewer: '审查员',
}
const AGENT_AVATARS: Record<string, string> = {
  planner: '规', scaffold: '调', backend_coder: '后', frontend_coder: '前',
  api_tester: '接', ui_tester: '验', reviewer: '审',
}
const agentStates = reactive<Record<string, string>>({})
const agentActions = reactive<Record<string, string>>({})

function agentColor(key: string): string {
  const m: Record<string, string> = {
    planner:'#38BDF8', scaffold:'#7C3AED', backend_coder:'#2DD4BF',
    frontend_coder:'#FB7185', api_tester:'#FBBF24', ui_tester:'#FB923C', reviewer:'#A78BFA'
  }
  return m[key] || '#ccc'
}

const agentCount = computed(() => agents.value.length)
const workingCount = computed(() => agents.value.filter(a => a.status === 'working').length)

async function loadAgents() {
  try {
    const data = await fetchAgents()
    agents.value = [...data].sort((a, b) => {
      const ia = AGENT_ORDER.indexOf(a.key), ib = AGENT_ORDER.indexOf(b.key)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
    const states: Record<string, string> = {}
    for (const a of agents.value) {
      const state = a.status === 'working' ? 'working' : 'idle'
      states[a.key] = state
      agentStates[a.key] = state
      agentActions[a.key] = a.current_action || ''
    }
    // Push states to global 3D scene
    const setSceneStates = (window as any).__setSceneAgentStates
    if (setSceneStates) setSceneStates(states, { ...agentActions })
  } catch { /* ignore */ }
  finally { firstLoad.value = false }
}

onMounted(() => {
  for (const k of AGENT_ORDER) { agentStates[k] = 'idle'; agentActions[k] = '' }
  loadAgents()
  timer = setInterval(loadAgents, 3000)
})

onUnmounted(() => { clearInterval(timer) })
</script>

<style scoped>
/* ═══════════════════════════════════════════════════
   Liquid Glass — 基于最佳实践的重写
   参考: leaftools / kevinbism / freefrontend 最佳方案
   分层: 基础毛玻璃 → ::after 弧形高光 → SVG 折射
   ═══════════════════════════════════════════════════ */

.lg-svg { position: absolute; width: 0; height: 0; pointer-events: none; }

.agent-view {
  height: 100%; display: flex; flex-direction: column;
  position: relative; overflow: hidden;
}

.agent-cards {
  flex: 1; position: relative; z-index: 1;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 18px; padding: 20px 24px;
  overflow-y: auto; min-height: 0; align-content: start;
}

/* ═══ 核心玻璃卡片（纯半透明，零 backdrop-filter） ═══ */
.glass-card {
  position: relative;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.8);
  border-radius: 1.25rem;
  padding: 1.25rem;
  display: flex; flex-direction: column; gap: 12px;
  box-shadow:
    0 2px 12px rgba(0, 0, 0, 0.06),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  transition: background 0.3s ease, box-shadow 0.3s ease, transform 0.3s ease;
  overflow: hidden;
  z-index: 0;
}

/* ::after 弧形高光层 — 液态玻璃标志 */
.glass-card::after {
  content: '';
  position: absolute;
  top: 0; left: 0;
  width: 100%; height: 100%;
  background: linear-gradient(135deg, rgba(255,255,255,0.15) 0%, transparent 50%);
  border-radius: 1.25rem;
  box-shadow:
    inset -10px -8px 0 -11px rgba(255, 255, 255, 1),
    inset 0 -9px 0 -8px rgba(255, 255, 255, 1);
  opacity: 0.4;
  z-index: -1;
  pointer-events: none;
}

/* Agent 色彩光晕 */
.card-glow {
  position: absolute; top: -50px; left: -30px;
  width: 220px; height: 150px;
  pointer-events: none; opacity: 0.35;
  transition: opacity 0.3s;
  filter: blur(25px);
  z-index: -1;
}

/* 悬停 */
.glass-card:hover {
  background: rgba(255, 255, 255, 0.65);
  box-shadow:
    0 12px 40px rgba(31, 38, 135, 0.2),
    inset 0 4px 16px rgba(255, 255, 255, 0.5);
  transform: translateY(-3px);
}
.glass-card:hover .card-glow { opacity: 0.7; }

/* 工作状态 */
.glass-card.working {
  border-color: rgba(255, 255, 255, 0.6);
  box-shadow:
    0 8px 32px rgba(103, 194, 58, 0.12),
    0 8px 32px rgba(31, 38, 135, 0.1),
    inset 0 4px 16px rgba(255, 255, 255, 0.4);
}
.glass-card.working::before {
  content: ''; position: absolute; top: 0; left: 0; right: 0; height: 2px; z-index: 3;
  background: linear-gradient(90deg, transparent 5%, rgba(103,194,58,0.7) 30%, rgba(103,194,58,1) 50%, rgba(103,194,58,0.7) 70%, transparent 95%);
  border-radius: 1.5rem 1.5rem 0 0;
}

/* ── Card Header ── */
.card-header { display: flex; align-items: center; gap: 12px; position: relative; z-index: 2; }
.card-avatar {
  width: 42px; height: 42px; border-radius: 12px;
  display: flex; align-items: center; justify-content: center;
  position: relative; flex-shrink: 0;
  box-shadow: 0 2px 12px -2px rgba(0,0,0,0.2);
}
.avatar-text { font-size: 15px; font-weight: 800; color: #fff; z-index: 1; position: relative; text-shadow: 0 1px 2px rgba(0,0,0,0.2); }
.avatar-pulse {
  position: absolute; inset: -3px; border-radius: 14px;
  border: 2px solid rgba(103, 194, 58, 0.5);
  animation: avatar-ring 2s ease-in-out infinite;
}
@keyframes avatar-ring { 0%,100%{opacity:0.3;transform:scale(1)} 50%{opacity:0.9;transform:scale(1.06)} }

.card-identity { flex: 1; min-width: 0; }
.card-name { font-size: 14px; font-weight: 700; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.card-role { font-size: 11px; color: var(--text-muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.card-status-badge {
  font-size: 11px; font-weight: 600; padding: 3px 10px; border-radius: 10px;
  background: rgba(255,255,255,0.5);
  color: var(--text-muted);
  display: flex; align-items: center; gap: 5px; white-space: nowrap; flex-shrink: 0;
  border: 1px solid rgba(0, 0, 0, 0.06);
}
.card-status-badge .status-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--text-placeholder); flex-shrink: 0; }
.card-status-badge.working { background: rgba(103,194,58,0.15); color: var(--success); border-color: rgba(255,255,255,0.5); }
.card-status-badge.working .status-dot { background: var(--success); box-shadow: 0 0 6px rgba(103,194,58,0.5); }

/* ── Action Bar ── */
.card-action-bar {
  padding: 8px 12px;
  background: rgba(0, 0, 0, 0.03);
  border-radius: 10px;
  border: 1px solid rgba(0, 0, 0, 0.04);
  min-height: 36px; display: flex; align-items: center;
  position: relative; z-index: 2;
}
.card-action-bar.active { border-color: rgba(103,194,58,0.3); background: rgba(103,194,58,0.08); }
.action-content { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-placeholder); width: 100%; min-height: 20px; }
.card-action-bar.active .action-content { color: var(--text-primary); }
.action-indicator { width: 6px; height: 6px; border-radius: 50%; background: var(--success); flex-shrink: 0; animation: pulse-glow 1.5s ease-in-out infinite; }
@keyframes pulse-glow { 0%,100%{opacity:1;box-shadow:0 0 0 0 rgba(103,194,58,0.4)} 50%{opacity:0.6;box-shadow:0 0 8px 3px rgba(103,194,58,0.15)} }
.action-text { flex: 1; line-height: 1.4; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }

/* ── Info Grid ── */
.card-info { display: flex; flex-direction: column; gap: 6px; padding: 0 2px; position: relative; z-index: 2; }
.info-row { display: flex; align-items: center; gap: 8px; font-size: 12px; line-height: 1.4; }
.info-label { color: var(--text-muted); min-width: 56px; flex-shrink: 0; font-size: 11px; }
.info-value { color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.model-value { color: var(--accent); font-family: 'Consolas','Menlo','SF Mono',monospace; font-size: 11px; }

/* ── Tools ── */
.card-tools { display: flex; flex-direction: column; gap: 6px; position: relative; z-index: 2; }
.tools-header { display: flex; align-items: center; gap: 5px; font-size: 11px; color: var(--text-muted); }
.tools-icon { font-size: 11px; }
.tools-label { font-weight: 600; }
.tools-count { background: rgba(0, 0, 0, 0.04); color: var(--text-muted); font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 8px; margin-left: 2px; border: 1px solid rgba(0, 0, 0, 0.06); }
.tools-list { display: flex; flex-wrap: wrap; gap: 5px; }
.tool-tag {
  font-size: 10px; padding: 3px 10px; border-radius: 6px;
  background: rgba(64,158,255,0.06);
  color: var(--accent);
  border: 1px solid rgba(64,158,255,0.15);
  font-family: 'Consolas','Menlo','SF Mono',monospace;
  transition: background 0.2s, transform 0.15s;
}
.tool-tag:hover { background: rgba(64,158,255,0.15); transform: translateY(-1px); }
.tool-empty { font-size: 11px; color: var(--text-placeholder); font-style: italic; }

.agent-cards::-webkit-scrollbar { width: 5px; }
.agent-cards::-webkit-scrollbar-thumb { background: rgba(144,147,153,0.3); border-radius: 3px; }
</style>
