/**
 * Office Layout — Cubicle station configs, cluster maps, agent positions
 * All spatial data for desk furniture, chairs, and agent placement
 */
import { FURNITURE_MODELS } from './assets'
import { DESK_Z_OFFSET } from './constants'

// ═══════════════════════════════════════════════════
//  CUBICLE STATIONS — L-shaped desks with paneling
//  8 stations: 2 clusters of 4 (2×2 grid each)
//  Right cluster: planner, scaffold, frontend_coder, backend_coder
//  Left cluster: api_tester, ui_tester, reviewer, EMPTY
// ═══════════════════════════════════════════════════

export interface CubicleStation {
  agentKey: string | null
  deskPos: [number, number, number]
  deskRot: [number, number, number]
  mirrored: boolean
  chairPos: [number, number, number]
  chairRot: [number, number, number]
  petPos: [number, number, number]
  petRot: [number, number, number]
  screens: { pos: [number, number, number]; rot?: [number, number, number] }[]
  keyboard?: { pos: [number, number, number]; rot?: [number, number, number] }
  mouse?: { pos: [number, number, number]; rot?: [number, number, number] }
  extraMouse?: { pos: [number, number, number]; rot?: [number, number, number] }
  laptop?: { pos: [number, number, number]; rot?: [number, number, number] }
  plants?: { url: string; pos: [number, number, number] }[]
  deskRugs?: { pos: [number, number, number]; rot?: [number, number, number] }[]
  panels?: { pos: [number, number, number]; rot: [number, number, number] }[]
}

export const CUBICLE_STATIONS: CubicleStation[] = [
  // ═══ RIGHT CLUSTER (x ≈ 1~3, z ≈ -1~1) ═══
  // — planner: top-left —
  {
    agentKey: 'planner',
    deskPos: [1.03, 0, 0.96], deskRot: [0, 0, 0], mirrored: false,
    chairPos: [1.58, 0, 0.44], chairRot: [0, 2.861, 0],
    petPos: [1.40, 0.23, 0.53], petRot: [0, 2.861, 0],
    screens: [
      { pos: [1.18, 0.39, 0.14] },
      { pos: [1.55, 0.39, 0.12], rot: [0, -0.786, 0] },
    ],
    keyboard: { pos: [1.27, 0.39, 0.30], rot: [0, -0.088, 0] },
    mouse: { pos: [1.59, 0.39, 0.34], rot: [0, -0.158, 0] },
    laptop: { pos: [1.69, 0.39, 0.43], rot: [0, -1.571, 0] },
    extraMouse: { pos: [1.68, 0.39, 0.77], rot: [0, -1.17, 0] },
    plants: [{ url: FURNITURE_MODELS.plantSmall2, pos: [1.91, 0.39, 0.88] }],
    deskRugs: [
      { pos: [1.18, 0.39, 0.36] },
      { pos: [1.65, 0.39, 0.39], rot: [0, -1.571, 0] },
    ],
  },
  // — scaffold: bottom-left —
  {
    agentKey: 'scaffold',
    deskPos: [1.03, 0, -1.02], deskRot: [0, -Math.PI, 0], mirrored: true,
    chairPos: [1.29, 0, -0.42], chairRot: [0, 0.244, 0],
    petPos: [1.41, 0.23, -0.61], petRot: [0, 0.156, 0],
    screens: [
      { pos: [1.61, 0.39, -0.19], rot: [0, -3.142, 0] },
      { pos: [1.85, 0.39, -0.46], rot: [0, -2.356, 0] },
      { pos: [1.83, 0.39, -0.81], rot: [0, -1.571, 0] },
    ],
    keyboard: { pos: [1.64, 0.39, -0.42], rot: [0, -2.985, 0] },
    mouse: { pos: [1.32, 0.39, -0.36], rot: [0, -2.985, 0] },
    plants: [
      { url: FURNITURE_MODELS.plantSmall3, pos: [1.94, 0.39, -0.95] },
      { url: FURNITURE_MODELS.plantSmall1, pos: [2.16, 0.39, -0.93] },
    ],
    deskRugs: [
      { pos: [1.21, 0.39, -0.15] },
      { pos: [1.66, 0.39, -0.92], rot: [0, -1.571, 0] },
      { pos: [2.14, 0.39, -0.93], rot: [0, -1.571, 0] },
    ],
  },
  // — frontend_coder: top-right —
  {
    agentKey: 'frontend_coder',
    deskPos: [3.02, 0, 0.97], deskRot: [0, 0, 0], mirrored: true,
    chairPos: [2.79, 0, 0.40], chairRot: [0, -3.142, 0],
    petPos: [2.64, 0.23, 0.58], petRot: [0, -3.142, 0],
    screens: [
      { pos: [2.22, 0.39, 0.43], rot: [0, 0.785, 0] },
      { pos: [2.48, 0.39, 0.17] },
      { pos: [2.24, 0.39, 0.79], rot: [0, 1.57, 0] },
    ],
    keyboard: { pos: [2.44, 0.39, 0.36], rot: [0, 0.156, 0] },
    mouse: { pos: [2.77, 0.39, 0.34] },
    plants: [{ url: FURNITURE_MODELS.plantSmall3, pos: [2.95, 0.39, 0.08] }],
    deskRugs: [
      { pos: [2.13, 0.39, 0.4], rot: [0, -1.571, 0] },
      { pos: [2.42, 0.39, 0.37] },
    ],
  },
  // — backend_coder: bottom-right —
  {
    agentKey: 'backend_coder',
    deskPos: [3.03, 0, -1.02], deskRot: [0, -Math.PI, 0], mirrored: false,
    chairPos: [2.50, 0, -0.49], chairRot: [0, -0.105, 0],
    petPos: [2.67, 0.23, -0.63], petRot: [0, -0.088, 0],
    screens: [
      { pos: [2.51, 0.39, -0.18], rot: [0, 2.355, 0] },
      { pos: [2.87, 0.39, -0.20], rot: [0, -3.142, 0] },
    ],
    keyboard: { pos: [2.85, 0.39, -0.39], rot: [0, -3.142, 0] },
    mouse: { pos: [2.52, 0.39, -0.40], rot: [0, -3.142, 0] },
    laptop: { pos: [2.33, 0.39, -0.51], rot: [0, 1.57, 0] },
    extraMouse: { pos: [2.32, 0.39, -0.85], rot: [0, 1.901, 0] },
    plants: [
      { url: FURNITURE_MODELS.pottedPlant, pos: [3.17, 0, -0.05] },
    ],
    deskRugs: [
      { pos: [2.46, 0.39, -0.15] },
    ],
  },
]

// ═══ Cluster panels — all paneling walls for right cluster ═══
// Extracted from scene editor: 13 paneling + bookcase + books + sideTable
export const CLUSTER_PANELS: { url: string; pos: [number, number, number]; rot: [number, number, number]; scale?: number }[] = [
  // ── Center vertical partition (x≈2.03, facing -Z side) ──
  { url: FURNITURE_MODELS.paneling, pos: [2.03, 0, 0.47], rot: [0, -1.571, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.03, 0, -0.03], rot: [0, -1.571, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.03, 0, -0.54], rot: [0, -1.571, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.03, 0, -1.01], rot: [0, -1.571, 0] },
  // ── Center vertical partition (x≈2.03, facing +Z side) ──
  { url: FURNITURE_MODELS.paneling, pos: [2.02, 0, 0.97], rot: [0, 1.57, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.02, 0, 0.47], rot: [0, 1.57, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.03, 0, -0.03], rot: [0, 1.57, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.03, 0, -0.52], rot: [0, 1.57, 0] },
  // ── Horizontal dividers (z≈-0.03, facing -Z / facing +Z) ──
  { url: FURNITURE_MODELS.paneling, pos: [3.02, 0, -0.03], rot: [0, -3.142, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.52, 0, -0.03], rot: [0, -3.142, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.03, 0, -0.03], rot: [0, -3.142, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [1.53, 0, -0.03], rot: [0, -3.142, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [1.52, 0, -0.03], rot: [0, -0.001, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.02, 0, -0.03], rot: [0, -0.001, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [2.52, 0, -0.03], rot: [0, -0.001, 0] },
  { url: FURNITURE_MODELS.paneling, pos: [1.04, 0, -0.03], rot: [0, -0.001, 0] },
]

// ═══ LEFT CLUSTER: mirrors right cluster via THREE.Group scale(-1,1,1) ═══
export const LEFT_CLUSTER_MAP: { agentKey: string | null; rightIndex: number }[] = [
  { agentKey: 'api_tester',     rightIndex: 2 },
  { agentKey: 'ui_tester',      rightIndex: 3 },
  { agentKey: 'reviewer',       rightIndex: 0 },
  { agentKey: null,             rightIndex: 1 },
]

/** Mirror a position vector (negate X) */
export function mirrorX(pos: [number, number, number]): [number, number, number] {
  return [-pos[0], pos[1], pos[2]]
}

/** Mirror a Y-rotation */
export function mirrorRotY(rot: [number, number, number]): [number, number, number] {
  return [rot[0], -rot[1], rot[2]]
}

// Build AGENT_POSITIONS with Z offset applied
export const AGENT_POSITIONS: Record<string, {
  petPos: [number, number, number]
  petRot: [number, number, number]
  isLeft: boolean
}> = {}

// Right cluster
for (let i = 0; i < CUBICLE_STATIONS.length; i++) {
  const st = CUBICLE_STATIONS[i]
  if (st.agentKey) {
    AGENT_POSITIONS[st.agentKey] = {
      petPos: [st.petPos[0], st.petPos[1], st.petPos[2] + DESK_Z_OFFSET],
      petRot: st.petRot,
      isLeft: false,
    }
  }
}
// Left cluster
for (const lm of LEFT_CLUSTER_MAP) {
  if (lm.agentKey) {
    const rs = CUBICLE_STATIONS[lm.rightIndex]
    const mirrored = mirrorX(rs.petPos)
    AGENT_POSITIONS[lm.agentKey] = {
      petPos: [mirrored[0], mirrored[1], mirrored[2] + DESK_Z_OFFSET],
      petRot: mirrorRotY(rs.petRot),
      isLeft: true,
    }
  }
}
