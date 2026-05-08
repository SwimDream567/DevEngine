/**
 * Agent Behavior — Types, keyframes, leisure zones, exit points
 * All behavior-related constants and type definitions
 */
import * as THREE from 'three'
import { CUBICLE_STATIONS, LEFT_CLUSTER_MAP, AGENT_POSITIONS } from './layout'
import { STAND_Y } from './constants'
import type { PathNode } from './pathfinding'

// ── Behavior mode type ──
export type BehaviorMode =
  | 'idle_sitting' | 'stand_up' | 'push_chair' | 'exiting'
  | 'walking' | 'idle_standing'
  | 'pull_chair' | 'sit_down' | 'working'
  | 'walking_home' | 'entering'
  | 'walking_to_meeting' | 'meeting_sit_down' | 'meeting_sitting' | 'meeting_stand_up'

// ── Behavior state ──
export interface AgentBehavior {
  mode: BehaviorMode
  target: THREE.Vector3
  homePos: THREE.Vector3
  chairMesh: THREE.Group | null
  walkSpeed: number
  idleTimer: number
  armPhase: number
  animProgress: number
  wanderZone?: LeisureZone
  exitTarget?: THREE.Vector3
  /** A* path waypoints (world coordinates) for current movement */
  pathNodes?: PathNode[] | null
  /** Current waypoint index within pathNodes */
  pathIndex?: number
  /** Timer (seconds) until next dynamic repath check */
  repathTimer?: number
  /** Total elapsed time in current walking state (for timeout) */
  walkElapsed?: number
  idlePollCount?: number
  meetingChairIdx?: number
  /** Tracks which axis to try first for wall-sliding when colliding (alternates each frame) */
  slideAxis?: 'x' | 'z'
  /** Accumulated time with displacement below threshold — used for stuck detection */
  stuckTimer?: number
  /** Number of consecutive times this agent has yielded to another agent */
  yieldCount?: number
  /** Consecutive repath attempts after stuck detection */
  repathCount?: number
  /** Accumulated total stuck time across all episodes — triggers teleport after threshold */
  totalStuckTime?: number
}

// ── Leisure zones ──
export interface LeisureZone {
  name: string
  emoji: string
  spots: THREE.Vector3[]
  duration: [number, number]
}

export const LEISURE_ZONES: LeisureZone[] = [
  {
    name: 'watercooler',
    emoji: '💧',
    spots: [
      new THREE.Vector3(0, STAND_Y, -3.5),
      new THREE.Vector3(-1.2, STAND_Y, -3.5),
      new THREE.Vector3(1.2, STAND_Y, -3.5),
    ],
    duration: [3, 6],
  },
  {
    name: 'hallway',
    emoji: '🚶',
    spots: [
      new THREE.Vector3(-3.0, STAND_Y, 2.0),
      new THREE.Vector3(3.0, STAND_Y, 2.0),
      new THREE.Vector3(0, STAND_Y, 3.5),
      new THREE.Vector3(-5.0, STAND_Y, 2.5),
      new THREE.Vector3(5.0, STAND_Y, 2.5),
      new THREE.Vector3(-2.0, STAND_Y, 4.0),
      new THREE.Vector3(2.0, STAND_Y, 4.0),
    ],
    duration: [3, 6],
  },
]

/** Pick a random leisure zone and a random spot within it, avoiding spots already targeted by other agents */
export function pickLeisureTarget(
  behavior: { wanderZone?: LeisureZone },
  excludeTargets?: { x: number; z: number }[],
): { target: THREE.Vector3; duration: number } {
  // Collect all spots from all zones
  const allSpots: { zone: LeisureZone; spot: THREE.Vector3 }[] = []
  for (const zone of LEISURE_ZONES) {
    for (const spot of zone.spots) {
      allSpots.push({ zone, spot })
    }
  }

  // Filter out spots too close to already-targeted positions
  const OCCUPIED_DIST = 0.5
  const available = excludeTargets && excludeTargets.length > 0
    ? allSpots.filter(({ spot }) =>
        !excludeTargets.some(et =>
          Math.abs(spot.x - et.x) < OCCUPIED_DIST && Math.abs(spot.z - et.z) < OCCUPIED_DIST,
        ),
      )
    : allSpots

  // Pick from available (fallback to all if everything is occupied)
  const pool = available.length > 0 ? available : allSpots
  const pick = pool[Math.floor(Math.random() * pool.length)]
  behavior.wanderZone = pick.zone
  const [min, max] = pick.zone.duration
  return { target: pick.spot.clone(), duration: min + Math.random() * (max - min) }
}

// ── Exit points ──
// Each agent exits its workstation to an open area before starting leisure walks.
// Every agent has a unique exit point outside the desk collision zone.
//
// Layout reference (after DESK_Z_OFFSET = -2):
//   Right cluster (x > 0): planner, scaffold, frontend_coder, backend_coder
//   Left cluster  (x < 0): api_tester, ui_tester, reviewer, (empty desk)
//
// Each exit point is chosen so that:
//   1. It is outside all desk/chair collision bodies (at least 0.5 m clearance)
//   2. All agents exit toward the open corridor (higher z = toward camera),
//      keeping them far from the desk cluster center (z ~ -2)
//   3. Every agent has a DISTINCT exit point (no two agents share the same spot)
//   4. The exit direction is away from the cluster center toward open floor
export const EXIT_POINTS: Record<string, { x: number; z: number }> = {
  // Right cluster — exit north toward open corridor
  planner:        { x:  0.2,  z: -1 },
  scaffold:       { x:  0.2,  z: -3 },
  frontend_coder: { x:  3.5,  z: -1 },
  backend_coder:  { x:  3.5,  z: -3 },
  // Left cluster — mirror pattern
  api_tester:     { x: -3.5,  z: -1.5 },
  ui_tester:      { x: -3.5,  z: -2.5 },
  reviewer:       { x: -0.2,  z: -1 },
}

// ── Chair helpers ──
export function rightIdxFor(key: string): number {
  const pos = AGENT_POSITIONS[key]
  if (!pos) return -1
  return pos.isLeft
    ? (LEFT_CLUSTER_MAP.find(m => m.agentKey === key)?.rightIndex ?? -1)
    : CUBICLE_STATIONS.findIndex(s => s.agentKey === key)
}

export function chairHomeFor(key: string): THREE.Vector3 {
  const rightIdx = rightIdxFor(key)
  if (rightIdx < 0) return new THREE.Vector3()
  const cp = CUBICLE_STATIONS[rightIdx].chairPos
  return new THREE.Vector3(...cp)
}

export function chairBackFor(key: string): THREE.Vector3 {
  const home = chairHomeFor(key)
  const rightIdx = rightIdxFor(key)
  if (rightIdx < 0) return home.clone()
  const rotY = CUBICLE_STATIONS[rightIdx].chairRot[1]
  const backX = -Math.sin(rotY) * 0.38
  const backZ = -Math.cos(rotY) * 0.38
  return new THREE.Vector3(home.x + backX, home.y, home.z + backZ)
}

// ═══════════════════════════════════════════════════
//  Walk keyframes (determined in action editor)
// ═══════════════════════════════════════════════════

// ── Sitting keyframes ──
export const SIT_LEG_X = -1.3
export const SIT_KNEE_X = 1.15
export const SIT_L_ARM_X = -1.2;  export const SIT_L_ARM_Z = -0.2
export const SIT_R_ARM_X = -1.2;  export const SIT_R_ARM_Z =  0.2
export const SIT_L_FORE_X = -0.4; export const SIT_L_FORE_Z =  0.2
export const SIT_R_FORE_X = -0.4; export const SIT_R_FORE_Z = -0.2

// ── Walk left foot forward ──
export const WL_LL_X =  0.02;  export const WL_RL_X = -0.47
export const WL_LK_X =  0.15;  export const WL_RK_X =  0.49
export const WL_LA_X = -0.45;  export const WL_LA_Z = -0.03
export const WL_RA_X =  0.56;  export const WL_RA_Z = -0.07
export const WL_LF_X = -0.47;  export const WL_LF_Z =  0
export const WL_RF_X = -0.03;  export const WL_RF_Z =  0
export const WL_BODY_Z = 0.03

// ── Walk right foot forward ──
export const WR_LL_X = -0.47;  export const WR_RL_X = -0.02
export const WR_LK_X =  0.49;  export const WR_RK_X =  0.15
export const WR_LA_X =  0.56;  export const WR_LA_Z = -0.07
export const WR_RA_X = -0.45;  export const WR_RA_Z =  0.03
export const WR_LF_X = -0.03;  export const WR_LF_Z =  0
export const WR_RF_X = -0.47;  export const WR_RF_Z =  0
export const WR_BODY_Z = -0.03
