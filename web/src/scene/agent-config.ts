/**
 * Agent → 3D Pet Mapping for DevEngine
 * 7 Agents mapped to 7 cube pet animals
 */
import { PET_MODELS } from './assets'
import type { AgentVisualConfig } from './types'

export const AGENT_3D_CONFIGS: Record<string, AgentVisualConfig> = {
  planner: {
    id: 'planner',
    name: '规划师',
    animal: 'human',
    petModel: PET_MODELS.cat,
    position: [-4.35, 0, -2.3],
    rotation: [0, Math.PI * 0.95, 0],
    scale: 0.34,
    color: '#38BDF8',
    deskPosition: [-4.35, 0, -3.15],
  },
  scaffold: {
    id: 'scaffold',
    name: '调度员',
    animal: 'human',
    petModel: PET_MODELS.tiger,
    position: [-1.4, 0, -2.5],
    rotation: [0, Math.PI * 1.02, 0],
    scale: 0.32,
    color: '#7C3AED',
    deskPosition: [-1.4, 0, -3.35],
  },
  backend_coder: {
    id: 'backend_coder',
    name: '后端开发',
    animal: 'human',
    petModel: PET_MODELS.dog,
    position: [1.5, 0, -2.5],
    rotation: [0, Math.PI * 0.98, 0],
    scale: 0.32,
    color: '#2DD4BF',
    deskPosition: [1.5, 0, -3.35],
  },
  frontend_coder: {
    id: 'frontend_coder',
    name: '前端开发',
    animal: 'human',
    petModel: PET_MODELS.bunny,
    position: [4.35, 0, -2.3],
    rotation: [0, Math.PI * 1.05, 0],
    scale: 0.34,
    color: '#FB7185',
    deskPosition: [4.35, 0, -3.15],
  },
  api_tester: {
    id: 'api_tester',
    name: '接口测试',
    animal: 'human',
    petModel: PET_MODELS.parrot,
    position: [-3.2, 0, 1.05],
    rotation: [0, Math.PI * 0.9, 0],
    scale: 0.30,
    color: '#FBBF24',
    deskPosition: [-3.2, 0, 0.2],
  },
  ui_tester: {
    id: 'ui_tester',
    name: 'UI测试',
    animal: 'human',
    petModel: PET_MODELS.lion,
    position: [0, 0, 1.05],
    rotation: [0, Math.PI, 0],
    scale: 0.32,
    color: '#FB923C',
    deskPosition: [0, 0, 0.2],
  },
  reviewer: {
    id: 'reviewer',
    name: '审查员',
    animal: 'human',
    petModel: PET_MODELS.monkey,
    position: [3.2, 0, 1.05],
    rotation: [0, Math.PI * 1.08, 0],
    scale: 0.32,
    color: '#A78BFA',
    deskPosition: [3.2, 0, 0.2],
  },
}

export const AGENT_ORDER = [
  'planner', 'scaffold', 'backend_coder', 'frontend_coder',
  'api_tester', 'ui_tester', 'reviewer',
]
