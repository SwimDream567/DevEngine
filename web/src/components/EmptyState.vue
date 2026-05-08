<template>
  <div class="empty-state-custom">
    <svg class="empty-illust" viewBox="0 0 240 180" fill="none" xmlns="http://www.w3.org/2000/svg">
      <!-- 终端屏幕外框 -->
      <rect x="30" y="28" width="180" height="120" rx="10" :fill="screenBg" :stroke="strokeColor" stroke-width="2" />
      <!-- 屏幕顶部栏 -->
      <rect x="30" y="28" width="180" height="24" rx="10" :fill="topbarFill" />
      <rect x="30" y="44" width="180" height="8" :fill="topbarFill" />
      <!-- 窗口按钮 -->
      <circle cx="50" cy="40" r="4" fill="#F56C6C" opacity="0.8" />
      <circle cx="66" cy="40" r="4" fill="#E6A23C" opacity="0.8" />
      <circle cx="82" cy="40" r="4" fill="#67C23A" opacity="0.8" />
      <!-- 屏幕内容 - 代码行 -->
      <rect x="46" y="60" width="60" height="4" rx="2" :fill="accentColor" opacity="0.4" />
      <rect x="46" y="72" width="45" height="4" rx="2" :fill="codeColor" opacity="0.25" />
      <rect x="46" y="84" width="80" height="4" rx="2" :fill="codeColor" opacity="0.2" />
      <rect x="46" y="96" width="35" height="4" rx="2" :fill="accentColor" opacity="0.3" />
      <rect x="46" y="108" width="55" height="4" rx="2" :fill="codeColor" opacity="0.15" />
      <!-- 光标闪烁线 -->
      <rect x="46" y="120" width="2" height="14" rx="1" :fill="accentColor" opacity="0.7">
        <animate attributeName="opacity" values="0.7;0.2;0.7" dur="1.2s" repeatCount="indefinite" />
      </rect>

      <!-- 机器人头部（在屏幕右侧） -->
      <rect x="145" y="58" width="50" height="40" rx="10" :fill="robotFill" :stroke="strokeColor" stroke-width="2" />
      <!-- 天线 -->
      <line x1="170" y1="58" x2="170" y2="46" :stroke="strokeColor" stroke-width="2" stroke-linecap="round" />
      <circle cx="170" cy="42" r="4" :fill="accentColor" opacity="0.6">
        <animate attributeName="opacity" values="0.6;1;0.6" dur="2s" repeatCount="indefinite" />
      </circle>
      <!-- 眼睛（左右各一个，但一个是 Zzz） -->
      <circle cx="160" cy="76" r="4" :fill="accentColor" opacity="0.4" />
      <circle cx="182" cy="76" r="4" :fill="accentColor" opacity="0.4" />
      <!-- Zzz 睡眠符号 -->
      <text x="195" y="60" :fill="accentColor" font-size="10" font-weight="700" opacity="0.4">z</text>
      <text x="204" y="52" :fill="accentColor" font-size="8" font-weight="700" opacity="0.3">z</text>
      <text x="210" y="46" :fill="accentColor" font-size="6" font-weight="700" opacity="0.2">z</text>
      <!-- 嘴巴（平直，表示空闲） -->
      <line x1="162" y1="88" x2="180" y2="88" :stroke="strokeColor" stroke-width="2" stroke-linecap="round" />
      <!-- 身体 -->
      <rect x="150" y="100" width="40" height="24" rx="6" :fill="robotFill" :stroke="strokeColor" stroke-width="2" />
      <!-- 身体上的指示灯（暗淡=空闲） -->
      <circle cx="160" cy="112" r="3" :fill="accentColor" opacity="0.2" />
      <circle cx="170" cy="112" r="3" :fill="accentColor" opacity="0.2" />
      <circle cx="180" cy="112" r="3" :fill="accentColor" opacity="0.2" />
      <!-- 腿 -->
      <rect x="155" y="124" width="10" height="12" rx="4" :fill="robotFill" :stroke="strokeColor" stroke-width="1.5" />
      <rect x="175" y="124" width="10" height="12" rx="4" :fill="robotFill" :stroke="strokeColor" stroke-width="1.5" />
      <!-- 手臂（垂下） -->
      <rect x="138" y="102" width="8" height="18" rx="4" :fill="robotFill" :stroke="strokeColor" stroke-width="1.5" />
      <rect x="194" y="102" width="8" height="18" rx="4" :fill="robotFill" :stroke="strokeColor" stroke-width="1.5" />

      <!-- 底部阴影 -->
      <ellipse cx="170" cy="144" rx="30" ry="4" :fill="strokeColor" opacity="0.15" />

      <!-- 装饰元素 -->
      <circle cx="20" cy="70" r="3" :fill="accentColor" opacity="0.15" />
      <circle cx="222" cy="90" r="2.5" :fill="accentColor" opacity="0.12" />
      <circle cx="40" cy="160" r="2" :fill="accentColor" opacity="0.15" />
      <circle cx="200" cy="30" r="2" :fill="accentColor" opacity="0.1" />

      <!-- 闪电小标记（DevEngine 品牌） -->
      <path d="M210 28 l-4 7 h5 l-3 6" :stroke="accentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity="0.2" />
    </svg>
    <p class="empty-text" v-if="description">{{ description }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ description?: string }>()

// 始终浅色模式
const screenBg = computed(() => '#f8fafc')
const topbarFill = computed(() => '#eef1f6')
const robotFill = computed(() => '#e8ecf0')
const strokeColor = computed(() => '#c8cdd5')
const codeColor = computed(() => '#b8bcc4')
const accentColor = computed(() => '#409eff')
</script>

<style scoped>
.empty-state-custom {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 32px 16px;
}
.empty-illust {
  width: 200px;
  height: auto;
  margin-bottom: 12px;
}
.empty-text {
  color: var(--text-muted);
  font-size: 14px;
  margin: 0;
}
</style>
