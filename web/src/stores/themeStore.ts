/**
 * Theme store — 始终使用浅色模式
 * 深色/浅色切换已移除，强制浅色主题
 */
import { ref } from 'vue'

export type ThemeMode = 'light'

export const themeMode = ref<ThemeMode>('light')

export type ResolvedTheme = 'light'

export const resolvedTheme = ref<ResolvedTheme>('light')

/** 初始化：强制浅色模式 */
export function initTheme() {
  document.documentElement.setAttribute('data-theme', 'light')
  localStorage.removeItem('devengine-theme')
}
