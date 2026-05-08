/**
 * Meeting System — Meeting corner configuration and conversation state
 */
import * as THREE from 'three'
import { STAND_Y } from './constants'

/** Meeting chair sitting height (higher than workstation for lounge chairs) */
export const MEETING_SIT_Y = 0.28

/**
 * Meeting corner chair positions (world coordinates).
 */
export const MEETING_CHAIRS: { pos: [number, number, number]; rot: number }[] = [
  { pos: [-5.90, STAND_Y, -4.35], rot: 0 },
  { pos: [-6.90, STAND_Y, -3.38], rot: Math.PI / 2 },
  { pos: [-4.87, STAND_Y, -3.34], rot: -Math.PI / 2 },
  { pos: [-5.90, STAND_Y, -2.30], rot: Math.PI },
]

/** Conversation lines for meeting bubbles */
export const MEETING_CONVO_LINES = [
  '我觉得这个方案可行',
  'API 接口需要再优化',
  '前端性能提升 30%',
  '测试覆盖率到 90%',
  '代码审查通过了吗？',
  '用户反馈很积极',
  '这个 bug 已修复了',
  '下周发布新版本',
]
