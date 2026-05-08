/**
 * Obstacle System -- Unified collision + navigation data
 *
 * Single data source for both collision detection (resolveCollision)
 * and A* pathfinding (buildNavGrid).
 *
 * Each piece of furniture uses a precise collision shape:
 *   Desks      -> axis-aligned rectangles matching the L-desk bounding box
 *   Chairs     -> circles matching chair seat radius
 *   Partitions -> thin rectangles matching panel dimensions
 *   Walls      -> large rectangles
 *   Plants     -> small circles
 *   Meeting    -> rectangles (tables) + circles (lounge chairs)
 *
 * Three-phase collision resolution:
 *   Phase A: Binary-search sweep along movement direction
 *   Phase B: Wall sliding (try X-only then Z-only movement)
 *   Phase C: Agent-agent avoidance (push apart symmetrically)
 */
import { CUBICLE_STATIONS, LEFT_CLUSTER_MAP, mirrorX, CLUSTER_PANELS } from './layout'
import { DESK_Z_OFFSET, AGENT_RADIUS, AVOIDANCE_LOOKAHEAD_DIST, AVOIDANCE_YIELD_OFFSET } from './constants'

export interface Obstacle {
  x: number
  z: number
  // Circle obstacle
  r?: number
  // Rectangle obstacle (axis-aligned bounding box)
  hw?: number  // half-width (X axis)
  hd?: number  // half-depth (Z axis)
  cr?: number  // corner radius (rounded rectangle), 0 or undefined = sharp corners
  owner?: string
  wall?: boolean  // true for scene boundary walls (skipped in NavGrid, boundary check handles them)
}

// ─────────────────────────────────────────────────────
//  Desk footprint calculations
// ─────────────────────────────────────────────────────

/**
 * deskCorner model bounding box (local space):
 *   x: [0, 0.974], z: [-0.974, 0]
 *
 * For each station, we compute the world-space AABB of the desk.
 * Three.js transform order: world = T * R * S * local
 *
 * rot=0, no mirror: x=[dx, dx+0.974], z=[dz-0.974, dz]
 * rot=PI, mirror:   x=[dx, dx+0.974], z=[dz, dz+0.974]
 * rot=0, mirror:    x=[dx-0.974, dx], z=[dz-0.974, dz]
 * rot=PI, no mirror: x=[dx-0.974, dx], z=[dz, dz+0.974]
 */
const DESK_SIZE = 0.974
const DESK_HALF = DESK_SIZE / 2  // 0.487

interface DeskFootprint {
  cx: number
  cz: number
  hw: number
  hd: number
}

function computeDeskFootprint(
  deskPos: [number, number, number],
  deskRot: [number, number, number],
  mirrored: boolean,
): DeskFootprint {
  const dx = deskPos[0]
  const dz = deskPos[2]
  const isRotPI = Math.abs(Math.abs(deskRot[1]) - Math.PI) < 0.01

  let xMin: number, xMax: number, zMin: number, zMax: number

  if (!isRotPI && !mirrored) {
    // rot=0, no mirror
    xMin = dx; xMax = dx + DESK_SIZE
    zMin = dz - DESK_SIZE; zMax = dz
  } else if (isRotPI && mirrored) {
    // rot=PI + mirror -> same as rot=0 no mirror in world space
    xMin = dx; xMax = dx + DESK_SIZE
    zMin = dz; zMax = dz + DESK_SIZE
  } else if (!isRotPI && mirrored) {
    // rot=0 + mirror -> flipped in X
    xMin = dx - DESK_SIZE; xMax = dx
    zMin = dz - DESK_SIZE; zMax = dz
  } else {
    // rot=PI, no mirror -> flipped in both X and Z
    xMin = dx - DESK_SIZE; xMax = dx
    zMin = dz; zMax = dz + DESK_SIZE
  }

  return {
    cx: (xMin + xMax) / 2,
    cz: (zMin + zMax) / 2,
    hw: DESK_HALF,
    hd: DESK_HALF,
  }
}

// ─────────────────────────────────────────────────────
//  Unified obstacle builder
// ─────────────────────────────────────────────────────

/**
 * Build precise obstacles for collision detection and navigation.
 *
 * Each workstation desk = one rectangle matching the L-desk bounding box.
 * Chairs = circles. Partitions = thin rectangles.
 * Walls, plants, meeting corner furniture = precise shapes.
 */
export function buildObstacles(): Obstacle[] {
  const obs: Obstacle[] = []
  const Z = DESK_Z_OFFSET

  // ═══ WORKSTATION DESKS (Right cluster) ═══
  for (const st of CUBICLE_STATIONS) {
    const fp = computeDeskFootprint(st.deskPos, st.deskRot, st.mirrored)
    obs.push({ x: fp.cx, z: fp.cz + Z, hw: fp.hw, hd: fp.hd, cr: 0.12 })
  }

  // ═══ WORKSTATION DESKS (Left cluster = mirror right cluster) ═══
  // Left cluster mirrors specific right-cluster stations
  for (const lm of LEFT_CLUSTER_MAP) {
    const rs = CUBICLE_STATIONS[lm.rightIndex]
    // Mirror: negate X coordinates
    const fp = computeDeskFootprint(rs.deskPos, rs.deskRot, rs.mirrored)
    const mCx = -fp.cx
    obs.push({ x: mCx, z: fp.cz + Z, hw: fp.hw, hd: fp.hd, cr: 0.12 })
  }

  // ═══ WORKSTATION CHAIRS (Right cluster) ═══
  const CHAIR_R = 0.18  // chair seat collision radius (model ~0.33m wide, scaled 0.85)
  for (const st of CUBICLE_STATIONS) {
    obs.push({ x: st.chairPos[0], z: st.chairPos[2] + Z, r: CHAIR_R })
  }

  // ═══ WORKSTATION CHAIRS (Left cluster) ═══
  for (const lm of LEFT_CLUSTER_MAP) {
    const rs = CUBICLE_STATIONS[lm.rightIndex]
    const mirrored = mirrorX(rs.chairPos)
    obs.push({ x: mirrored[0], z: mirrored[2] + Z, r: CHAIR_R })
  }

  // ═══ PARTITIONS ═══
  // Removed per user request — cluster partitions no longer have collision bodies

  // ═══ POTTED PLANTS ═══
  obs.push({ x:  3.17, z: -0.05 + Z, r: 0.18 })
  obs.push({ x: -3.17, z: -0.05 + Z, r: 0.18 })

  // ═══ MEETING CORNER ═══
  const OX = -5.4, OZ = -3.1
  obs.push({ x: OX + 0.01, z: OZ + -0.03, hw: 0.32, hd: 0.32 })  // coffee table
  obs.push({ x: OX + -1.65, z: OZ + -1.07, hw: 0.20, hd: 0.16 })  // fridge
  // 4 lounge chairs
  obs.push({ x: OX + -0.76, z: OZ + -1.09, r: 0.20 })
  obs.push({ x: OX + -1.32, z: OZ + -0.03, r: 0.20 })
  obs.push({ x: OX + 0.35,  z: OZ + -0.49, r: 0.20 })
  obs.push({ x: OX + -0.3,  z: OZ + 0.6,   r: 0.20 })

  // ═══ WALLS ═══
  // Side walls match visual mesh at x=±7.8. Collision inner edge at ±7.58.
  obs.push({ x: -7.7, z: 0, hw: 0.12, hd: 5.5, wall: true })  // left wall
  obs.push({ x:  7.7, z: 0, hw: 0.12, hd: 5.5, wall: true })  // right wall
  obs.push({ x: 0, z: -5.2, hw: 8.0, hd: 0.15, wall: true })  // back wall

  return obs
}

// Pre-built obstacle list (computed once at module load)
export const OBSTACLES: Obstacle[] = buildObstacles()

/** Extract collider descriptors for Rapier physics engine */
export function getObstacleColliders(): {
  type: 'circle' | 'rect'
  x: number
  z: number
  radius?: number
  hw?: number
  hd?: number
  cr?: number
}[] {
  return OBSTACLES.map(o => {
    if (o.r !== undefined) {
      return { type: 'circle' as const, x: o.x, z: o.z, radius: o.r }
    }
    return { type: 'rect' as const, x: o.x, z: o.z, hw: o.hw, hd: o.hd, cr: o.cr }
  })
}

// ═══════════════════════════════════════════════════
//  Collision Primitives
// ═══════════════════════════════════════════════════

/**
 * Circle vs rounded-rectangle collision detection.
 *
 * A rounded rectangle is defined by its center (rx, rz), half-dimensions (rhw, rhd),
 * and corner radius cr. The shape is equivalent to an inner rectangle of half-size
 * (rhw - cr) x (rhd - cr) with quarter-circle arcs of radius cr at each corner.
 *
 * When cr is 0, this degenerates to standard circle-vs-AABB detection.
 *
 * @returns true if the agent circle overlaps the rounded rectangle
 */
function isCircleVsRoundedRect(
  cx: number, cz: number, radius: number,       // agent circle
  rx: number, rz: number, rhw: number, rhd: number, cr: number, // rounded rect
): boolean {
  if (cr <= 0) {
    // Degenerate: standard AABB
    const closestX = Math.max(rx - rhw, Math.min(cx, rx + rhw))
    const closestZ = Math.max(rz - rhd, Math.min(cz, rz + rhd))
    const dx = cx - closestX
    const dz = cz - closestZ
    return dx * dx + dz * dz < radius * radius
  }

  // Work in the first quadrant relative to the rectangle center
  const dx = cx - rx
  const dz = cz - rz
  const ax = Math.abs(dx)
  const az = Math.abs(dz)

  // Inner rectangle half-dimensions (straight edge region)
  const innerHw = rhw - cr
  const innerHd = rhd - cr

  if (ax <= innerHw) {
    // In the left/right straight-edge zone: distance to z-edge
    return Math.abs(rhd - az) < radius
  }
  if (az <= innerHd) {
    // In the top/bottom straight-edge zone: distance to x-edge
    return Math.abs(rhw - ax) < radius
  }
  // Corner zone: check distance to the nearest corner arc center
  const cornerDx = ax - innerHw
  const cornerDz = az - innerHd
  const dist = Math.sqrt(cornerDx * cornerDx + cornerDz * cornerDz)
  return dist < cr + radius
}

/**
 * Check if a circle (center x,z, radius) collides with any obstacle.
 * Obstacles are inflated by the agent radius (circle vs circle / circle vs AABB / circle vs rounded rect).
 */
export function isColliding(
  x: number, z: number,
  radius: number,
  obstacles?: Obstacle[],
): boolean {
  const obs = obstacles ?? OBSTACLES
  for (const o of obs) {
    if (o.r !== undefined) {
      // Circle vs Circle (inflated)
      const dx = x - o.x
      const dz = z - o.z
      const minDist = o.r + radius
      if (dx * dx + dz * dz < minDist * minDist) return true
    } else if (o.hw !== undefined && o.hd !== undefined) {
      // Circle vs rounded-rectangle (or plain AABB if cr is 0/undefined)
      if (isCircleVsRoundedRect(x, z, radius, o.x, o.z, o.hw, o.hd, o.cr ?? 0)) return true
    }
  }
  return false
}

// ═══════════════════════════════════════════════════
//  Phase A: Sweep Movement (Binary Search)
// ═══════════════════════════════════════════════════

/**
 * Find the farthest safe position along a ray from (fromX,fromZ) in direction
 * (dirX,dirZ) up to maxDist. Uses binary search with up to 8 iterations.
 * If the origin is already in collision, returns a position after an escape step.
 */
function sweepMove(
  fromX: number, fromZ: number,
  dirX: number, dirZ: number,
  maxDist: number,
  radius: number,
  obstacles: Obstacle[],
): { x: number; z: number; blocked: boolean } {
  // If no movement, check if origin is safe
  if (maxDist < 0.001) {
    return { x: fromX, z: fromZ, blocked: false }
  }

  // If origin is in collision, try to escape first
  if (isColliding(fromX, fromZ, radius, obstacles)) {
    const escaped = escapeCollision(fromX, fromZ, radius, obstacles)
    if (escaped) {
      // After escape, try sweep from the new origin
      // Recompute direction in case escape shifted us
      const newDx = (fromX + dirX * maxDist) - escaped.x
      const newDz = (fromZ + dirZ * maxDist) - escaped.z
      const newDist = Math.sqrt(newDx * newDx + newDz * newDz)
      if (newDist < 0.001) {
        return { x: escaped.x, z: escaped.z, blocked: false }
      }
      return sweepMoveInternal(
        escaped.x, escaped.z,
        newDx / newDist, newDz / newDist,
        Math.min(newDist, maxDist),
        radius, obstacles,
      )
    }
    // Can't escape -- fall through to binary search anyway
  }

  return sweepMoveInternal(fromX, fromZ, dirX, dirZ, maxDist, radius, obstacles)
}

/**
 * Internal binary search sweep -- assumes origin is NOT in collision.
 */
function sweepMoveInternal(
  fromX: number, fromZ: number,
  dirX: number, dirZ: number,
  maxDist: number,
  radius: number,
  obstacles: Obstacle[],
): { x: number; z: number; blocked: boolean } {
  let lo = 0
  let hi = maxDist

  // Binary search: find max distance where position is collision-free
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) * 0.5
    const testX = fromX + dirX * mid
    const testZ = fromZ + dirZ * mid
    if (isColliding(testX, testZ, radius, obstacles)) {
      hi = mid
    } else {
      lo = mid
    }
  }

  const finalX = fromX + dirX * lo
  const finalZ = fromZ + dirZ * lo
  return {
    x: finalX,
    z: finalZ,
    blocked: lo < maxDist - 0.01,
  }
}

// ═══════════════════════════════════════════════════
//  Escape Logic
// ═══════════════════════════════════════════════════

/**
 * When agent is stuck inside collision geometry, try 16 compass directions
 * with increasing step sizes to find the nearest free position.
 * Enhanced from 8 directions to 16 for better coverage at corners.
 * Returns null if all directions blocked.
 */
function escapeCollision(
  x: number, z: number,
  radius: number,
  obstacles: Obstacle[],
  stepSize: number = 0.08,
): { x: number; z: number } | null {
  // Try 16 directions (22.5 degree increments)
  for (let a = 0; a < 16; a++) {
    const angle = a * Math.PI / 8
    const testX = x + Math.cos(angle) * stepSize
    const testZ = z + Math.sin(angle) * stepSize
    if (!isColliding(testX, testZ, radius, obstacles)) {
      return { x: testX, z: testZ }
    }
  }
  // Try larger step (double each time up to 0.6)
  if (stepSize < 0.6) {
    return escapeCollision(x, z, radius, obstacles, stepSize * 2)
  }

  // ── Emergency escape: move away from centroid of all colliding obstacles ──
  // Compute centroid of all colliding obstacles
  let centroidX = 0
  let centroidZ = 0
  let collidingCount = 0
  for (const o of obstacles) {
    if (o.r !== undefined) {
      const dx = x - o.x
      const dz = z - o.z
      const dist = Math.sqrt(dx * dx + dz * dz)
      if (dist < o.r + radius + 0.1) {
        centroidX += o.x
        centroidZ += o.z
        collidingCount++
      }
    } else if (o.hw !== undefined && o.hd !== undefined) {
      if (isCircleVsRoundedRect(x, z, radius + 0.1, o.x, o.z, o.hw, o.hd, o.cr ?? 0)) {
        centroidX += o.x
        centroidZ += o.z
        collidingCount++
      }
    }
  }

  if (collidingCount > 0) {
    centroidX /= collidingCount
    centroidZ /= collidingCount
    // Direction away from centroid
    const awayX = x - centroidX
    const awayZ = z - centroidZ
    const awayLen = Math.sqrt(awayX * awayX + awayZ * awayZ)
    if (awayLen > 0.01) {
      const escapeDist = 0.3
      const testX = x + (awayX / awayLen) * escapeDist
      const testZ = z + (awayZ / awayLen) * escapeDist
      if (!isColliding(testX, testZ, radius, obstacles)) {
        return { x: testX, z: testZ }
      }
      // Try double distance
      const testX2 = x + (awayX / awayLen) * escapeDist * 2
      const testZ2 = z + (awayZ / awayLen) * escapeDist * 2
      if (!isColliding(testX2, testZ2, radius, obstacles)) {
        return { x: testX2, z: testZ2 }
      }
    }
  }

  return null
}

/**
 * Force-escape from collision: try larger steps and more directions than escapeCollision.
 * Used when agent is deeply stuck and needs to get out at all costs.
 */
export function forceEscape(
  x: number, z: number,
  radius: number,
): { x: number; z: number } | null {
  const obstacles = OBSTACLES
  // Try 32 directions with steps from 0.1 to 2.0m (larger range for dense workstation areas)
  for (let step = 0.1; step <= 2.0; step += 0.1) {
    for (let a = 0; a < 32; a++) {
      const angle = a * Math.PI / 16
      const testX = x + Math.cos(angle) * step
      const testZ = z + Math.sin(angle) * step
      if (!isColliding(testX, testZ, radius, obstacles)) {
        return { x: testX, z: testZ }
      }
    }
  }
  return null
}

/**
 * Compute push-out direction and penetration depth for circle vs rounded-rectangle.
 * Returns { penetration, nx, nz } where (nx, nz) is the normalized push direction,
 * or null if no overlap.
 */
function circleVsRoundedRectPenetration(
  cx: number, cz: number, radius: number,
  rx: number, rz: number, rhw: number, rhd: number, cr: number,
): { penetration: number; nx: number; nz: number } | null {
  // Work in first quadrant relative to rect center
  const dx = cx - rx
  const dz = cz - rz
  const ax = Math.abs(dx)
  const az = Math.abs(dz)
  const signX = dx >= 0 ? 1 : -1
  const signZ = dz >= 0 ? 1 : -1

  if (cr <= 0) {
    // Plain AABB: use closest-point method
    const closestX = Math.max(rx - rhw, Math.min(cx, rx + rhw))
    const closestZ = Math.max(rz - rhd, Math.min(cz, rz + rhd))
    const pdx = cx - closestX
    const pdz = cz - closestZ
    const dist = Math.sqrt(pdx * pdx + pdz * pdz)
    if (dist < radius && dist > 0.001) {
      return { penetration: radius - dist, nx: pdx / dist, nz: pdz / dist }
    } else if (dist <= 0.001 && (ax < rhw && az < rhd)) {
      // Center inside rect
      const dL = cx - (rx - rhw)
      const dR = (rx + rhw) - cx
      const dB = cz - (rz - rhd)
      const dF = (rz + rhd) - cz
      const minE = Math.min(dL, dR, dB, dF)
      if (minE === dL) return { penetration: dL + radius, nx: -1, nz: 0 }
      if (minE === dR) return { penetration: dR + radius, nx: 1, nz: 0 }
      if (minE === dB) return { penetration: dB + radius, nx: 0, nz: -1 }
      return { penetration: dF + radius, nx: 0, nz: 1 }
    } else if (dist <= 0.001) {
      // On corner
      const cornerX = signX * rhw
      const cornerZ = signZ * rhd
      const nLen = Math.sqrt(cornerX * cornerX + cornerZ * cornerZ)
      if (nLen > 0.001) return { penetration: radius + 0.05, nx: -signX, nz: -signZ }
      return { penetration: radius + 0.05, nx: 1, nz: 0 }
    }
    return null
  }

  // Rounded rectangle logic
  const innerHw = rhw - cr
  const innerHd = rhd - cr

  if (ax <= innerHw) {
    // In left/right straight-edge zone
    const surfaceDist = rhd - az
    if (surfaceDist < radius) {
      return { penetration: radius - surfaceDist, nx: 0, nz: signZ }
    }
    return null
  }
  if (az <= innerHd) {
    // In top/bottom straight-edge zone
    const surfaceDist = rhw - ax
    if (surfaceDist < radius) {
      return { penetration: radius - surfaceDist, nx: signX, nz: 0 }
    }
    return null
  }

  // Corner zone: check distance to the nearest corner arc center
  const cornerDx = ax - innerHw
  const cornerDz = az - innerHd
  const dist = Math.sqrt(cornerDx * cornerDx + cornerDz * cornerDz)
  if (dist < cr + radius) {
    if (dist > 0.001) {
      // Push direction: from corner arc center toward agent center
      const pdx = dx >= 0 ? cornerDx : -cornerDx
      const pdz = dz >= 0 ? cornerDz : -cornerDz
      const pLen = Math.sqrt(pdx * pdx + pdz * pdz)
      return { penetration: cr + radius - dist, nx: pdx / pLen, nz: pdz / pLen }
    }
    // Agent center is exactly on the corner arc center
    return { penetration: cr + radius, nx: signX, nz: signZ }
  }
  return null
}

/**
 * Multi-body escape: when agent is squeezed between multiple colliders,
 * compute the average push direction from all overlapping colliders
 * and push the agent out along that direction.
 * Returns null if no colliders are overlapping.
 */
function escapeMultiBody(
  x: number, z: number,
  radius: number,
  obstacles: Obstacle[],
): { x: number; z: number } | null {
  let pushX = 0
  let pushZ = 0
  let count = 0

  for (const o of obstacles) {
    let penetration = 0
    let nx = 0
    let nz = 0

    if (o.r !== undefined) {
      // Circle vs Circle
      const dx = x - o.x
      const dz = z - o.z
      const dist = Math.sqrt(dx * dx + dz * dz)
      const minDist = o.r + radius
      if (dist < minDist && dist > 0.001) {
        penetration = minDist - dist
        nx = dx / dist
        nz = dz / dist
      } else if (dist <= 0.001) {
        // Exactly on top -- push in arbitrary direction
        penetration = minDist
        nx = 1
        nz = 0
      }
    } else if (o.hw !== undefined && o.hd !== undefined) {
      // Circle vs rounded rectangle (or plain AABB if cr is 0/undefined)
      const result = circleVsRoundedRectPenetration(x, z, radius, o.x, o.z, o.hw, o.hd, o.cr ?? 0)
      if (result) {
        penetration = result.penetration
        nx = result.nx
        nz = result.nz
      }
    }

    if (penetration > 0) {
      pushX += nx * penetration
      pushZ += nz * penetration
      count++
    }
  }

  if (count >= 1) {
    // Push along accumulated direction (handles both single and multiple colliders)
    const len = Math.sqrt(pushX * pushX + pushZ * pushZ)
    if (len > 0.001) {
      const pushDist = len / count + 0.05  // average + small buffer
      const newX = x + (pushX / len) * pushDist
      const newZ = z + (pushZ / len) * pushDist
      if (!isColliding(newX, newZ, radius, obstacles)) {
        return { x: newX, z: newZ }
      }
      // First attempt failed (still colliding) -- try with larger push distance
      const pushDist2 = len / count + 0.15
      const newX2 = x + (pushX / len) * pushDist2
      const newZ2 = z + (pushZ / len) * pushDist2
      if (!isColliding(newX2, newZ2, radius, obstacles)) {
        return { x: newX2, z: newZ2 }
      }
    }
  }

  return null
}

// ═══════════════════════════════════════════════════
//  Phase B: Wall Sliding
// ═══════════════════════════════════════════════════

/**
 * When full movement is blocked, try sliding along the wall by moving
 * along each axis independently. Pick the axis that yields more progress.
 */
function slideAlongWall(
  fromX: number, fromZ: number,
  toX: number, toZ: number,
  radius: number,
  obstacles: Obstacle[],
): { x: number; z: number } {
  const dx = toX - fromX
  const dz = toZ - fromZ

  // Try X-only movement (slide along Z wall)
  const resultX = sweepMoveInternal(
    fromX, fromZ,
    dx === 0 ? 0 : dx / Math.abs(dx), 0,
    Math.abs(dx),
    radius, obstacles,
  )

  // Try Z-only movement (slide along X wall)
  const resultZ = sweepMoveInternal(
    fromX, fromZ,
    0, dz === 0 ? 0 : dz / Math.abs(dz),
    Math.abs(dz),
    radius, obstacles,
  )

  // Compute how far each slide got
  const distX = Math.abs(resultX.x - fromX)
  const distZ = Math.abs(resultZ.z - fromZ)

  if (distX > distZ && distX > 0.005) {
    return { x: resultX.x, z: resultX.z }
  }
  if (distZ > 0.005) {
    return { x: resultZ.x, z: resultZ.z }
  }
  // Neither axis moved -- stay put
  return { x: fromX, z: fromZ }
}

// ═══════════════════════════════════════════════════
//  Phase C: Agent-Agent Avoidance
// ═══════════════════════════════════════════════════

/**
 * Push agent away from other agents if too close.
 * Each pair is separated symmetrically (both retreat half the overlap).
 * After pushing, validates that the new position is not inside a static obstacle.
 */
function avoidAgents(
  x: number, z: number,
  radius: number,
  myKey: string,
  otherAgents: { x: number; z: number; key: string }[],
  obstacles: Obstacle[],
): { x: number; z: number } {
  let posX = x
  let posZ = z
  const minDist = radius * 2 + 0.25  // minimum agent-agent clearance

  for (const other of otherAgents) {
    const dx = posX - other.x
    const dz = posZ - other.z
    const distSq = dx * dx + dz * dz
    const dist = Math.sqrt(distSq)

    if (dist < minDist && dist > 0.001) {
      // Push along "away from other" direction, by half the overlap
      const overlap = minDist - dist
      const pushDist = overlap * 0.5
      const nx = dx / dist
      const nz = dz / dist
      const newX = posX + nx * pushDist
      const newZ = posZ + nz * pushDist
      // Only apply if new position is not inside a static obstacle
      if (!isColliding(newX, newZ, radius, obstacles)) {
        posX = newX
        posZ = newZ
      }
    } else if (distSq <= 0.001) {
      // Agents are exactly on top of each other -- push in an arbitrary direction
      const newX = posX + minDist * 0.5
      if (!isColliding(newX, posZ, radius, obstacles)) {
        posX = newX
      }
    }
  }

  return { x: posX, z: posZ }
}

// ═══════════════════════════════════════════════════
//  Head-On Conflict Detection (Social Force Model)
// ═══════════════════════════════════════════════════

/**
 * Detect head-on conflict: when two agents walk toward each other,
 * compute a lateral offset so they pass side-by-side instead of
 * getting stuck pushing each other.
 *
 * Offset direction is deterministic based on alphabetical key order:
 *   - key < other.key => offset to the right (clockwise perpendicular)
 *   - key > other.key => offset to the left (counter-clockwise perpendicular)
 * This guarantees the two agents diverge in opposite lateral directions.
 *
 * @param myX          My position X
 * @param myZ          My position Z
 * @param myDirX       My movement direction X (normalized)
 * @param myDirZ       My movement direction Z (normalized)
 * @param myKey        My agent key (for deterministic offset direction)
 * @param otherAgents  Other agents' positions and keys
 * @returns Offset to add to movement direction, or null if no conflict
 */
function checkHeadOnConflict(
  myX: number, myZ: number,
  myDirX: number, myDirZ: number,
  myKey: string,
  otherAgents: { x: number; z: number; key: string }[],
): { offsetX: number; offsetZ: number } | null {
  // Detection range: only consider agents within this distance
  const DETECT_RANGE = 1.5
  // Dot product threshold: other must be roughly in my forward direction
  const FORWARD_THRESHOLD = 0.3
  // Minimum distance to avoid division issues
  const MIN_DIST = 0.1

  for (const other of otherAgents) {
    const dx = other.x - myX
    const dz = other.z - myZ
    const dist = Math.sqrt(dx * dx + dz * dz)

    // Only check nearby agents
    if (dist > DETECT_RANGE || dist < MIN_DIST) continue

    // Check if the other agent is in my forward direction (dot product)
    const dot = dx * myDirX + dz * myDirZ
    if (dot < FORWARD_THRESHOLD) continue

    // Head-on conflict detected — always offset to own right side
    // Right perpendicular: rotate movement direction 90 degrees clockwise
    const perpX = -myDirZ
    const perpZ = myDirX

    // Offset magnitude: stronger when closer (linear ramp)
    const offsetMag = Math.max(0.3, (DETECT_RANGE - dist) * 0.5)
    return { offsetX: perpX * offsetMag, offsetZ: perpZ * offsetMag }
  }
  return null
}

// ═══════════════════════════════════════════════════
//  Active Avoidance (Predictive Collision Prevention)
// ═══════════════════════════════════════════════════

/**
 * Predict whether moving in direction (dirX, dirZ) from (fromX, fromZ) will collide
 * with another agent within AVOIDANCE_LOOKAHEAD_DIST.
 * Only checks dynamic obstacles (other agents), not static obstacles (those are handled by sweepMove).
 */
export function predictCollision(
  fromX: number, fromZ: number,
  dirX: number, dirZ: number,
  myKey: string,
  otherAgents: { x: number; z: number; key: string }[],
): { willCollide: boolean; threat?: { x: number; z: number; key: string; dist: number } } {
  const LOOKAHEAD = AVOIDANCE_LOOKAHEAD_DIST
  const MIN_DIST = 0.3    // closer than this → handled by avoidAgents push-apart

  for (const other of otherAgents) {
    const dx = other.x - fromX
    const dz = other.z - fromZ
    const dist = Math.sqrt(dx * dx + dz * dz)
    if (dist > LOOKAHEAD || dist < MIN_DIST) continue

    // Project other agent position onto movement direction
    const dot = dx * dirX + dz * dirZ
    if (dot <= 0) continue  // behind us, not a threat

    // Perpendicular distance from other agent to our movement line
    const cross = Math.abs(dx * dirZ - dz * dirX)
    const agentClearance = AGENT_RADIUS * 2

    if (cross < agentClearance) {
      return {
        willCollide: true,
        threat: { x: other.x, z: other.z, key: other.key, dist },
      }
    }
  }

  return { willCollide: false }
}

/**
 * Compute priority for an agent based on its mode, key, and yield history.
 * Higher value = higher priority = less likely to yield.
 */
export function computePriority(
  key: string,
  mode: string,
  yieldCount: number,
): number {
  let priority = 0

  // Mode-based priority
  if (mode === 'walking_home' || mode === 'walking_to_meeting') {
    priority += 2  // Has a clear destination
  } else if (mode === 'walking' || mode === 'exiting' || mode === 'entering') {
    priority += 1
  }
  // idle_standing = 0 (lowest, should yield to walkers)

  // Deterministic tiebreaker: alphabetical key order
  // Smaller key = +0.5 (so 'api_tester' > 'backend_coder' in priority)
  if (key < 'm') priority += 0.5

  // Dynamic priority boost: if yielded too many times, boost priority.
  // Cap at +1.5 to prevent dual deadlock (both agents getting +3 → neither yields).
  // The deterministic tiebreaker (key < 'm') still resolves who goes first.
  if (yieldCount >= 3) priority += 1.5

  return priority
}

/**
 * Compute the direction to yield when a collision is predicted.
 * Returns a lateral offset (perpendicular to movement direction) that
 * avoids the threat agent.
 * Direction is deterministic based on key comparison.
 */
export function computeYieldDirection(
  myX: number, myZ: number,
  dirX: number, dirZ: number,
  threatX: number, threatZ: number,
  myKey: string, threatKey: string,
): { offsetX: number; offsetZ: number } | null {
  // Direction from threat to self
  const awayX = myX - threatX
  const awayZ = myZ - threatZ
  const awayLen = Math.sqrt(awayX * awayX + awayZ * awayZ)
  if (awayLen < 0.01) return null

  // Perpendicular to movement direction — always yield to own right side
  // Right perpendicular: rotate movement direction 90 degrees clockwise
  const perpX = -dirZ
  const perpZ = dirX

  // Blend perpendicular with away-from-threat direction for better avoidance
  const blendX = perpX * 0.7 + (awayX / awayLen) * 0.3
  const blendZ = perpZ * 0.7 + (awayZ / awayLen) * 0.3
  const blendLen = Math.sqrt(blendX * blendX + blendZ * blendZ)
  if (blendLen < 0.001) return null

  const OFFSET = AVOIDANCE_YIELD_OFFSET
  return {
    offsetX: (blendX / blendLen) * OFFSET,
    offsetZ: (blendZ / blendLen) * OFFSET,
  }
}

// ═══════════════════════════════════════════════════
//  Main Entry Point: resolveCollision
// ═══════════════════════════════════════════════════

/**
 * Four-phase collision resolution for agent movement.
 *
 * Phase 0: Head-on conflict detection — if walking toward another agent,
 *          offset movement direction laterally so agents pass side-by-side.
 * Phase A: Sweep along the movement direction using binary search to find
 *          the farthest safe position.
 * Phase B: If blocked, slide along the wall by trying each axis independently.
 * Phase C: Push away from other agents if too close (symmetric avoidance).
 *
 * Handles edge cases:
 * - Agent starting inside collision geometry (escape step)
 * - Agent squeezed between multiple colliders (multi-body escape)
 * - Multiple agents moving simultaneously (mutual avoidance)
 * - Head-on agent conflicts (lateral bypass)
 *
 * @param fromX       Current X position
 * @param fromZ       Current Z position
 * @param toX         Desired X position (after movement)
 * @param toZ         Desired Z position (after movement)
 * @param agentRadius Collision radius of the agent (typically AGENT_RADIUS from constants.ts)
 * @param otherAgents Other agent positions for mutual avoidance
 * @param myKey       Agent's own key (used for deterministic bypass direction)
 * @returns Resolved position and whether any movement occurred
 */
export function resolveCollision(
  fromX: number, fromZ: number,
  toX: number, toZ: number,
  agentRadius: number,
  otherAgents?: { x: number; z: number; key: string }[],
  myKey?: string,
  myMode?: string,
  yieldCount?: number,
): { x: number; z: number; moved: boolean } {
  let dx = toX - fromX
  let dz = toZ - fromZ
  let totalDist = Math.sqrt(dx * dx + dz * dz)

  // No movement requested
  if (totalDist < 0.001) {
    // Still do agent-agent avoidance even if not moving
    if (otherAgents && otherAgents.length > 0) {
      const avoidResult = avoidAgents(fromX, fromZ, agentRadius, myKey ?? '', otherAgents, OBSTACLES)
      return { x: avoidResult.x, z: avoidResult.z, moved: false }
    }
    return { x: fromX, z: fromZ, moved: false }
  }

  let dirX = dx / totalDist
  let dirZ = dz / totalDist

  // ── Phase 0: Active avoidance (predictive) ──
  if (otherAgents && otherAgents.length > 0 && myKey) {
    const prediction = predictCollision(fromX, fromZ, dirX, dirZ, myKey, otherAgents)
    if (prediction.willCollide && prediction.threat) {
      const myPriority = computePriority(myKey, myMode ?? 'walking', yieldCount ?? 0)
      const threatPriority = computePriority(prediction.threat.key, 'walking', 0)
      if (myPriority <= threatPriority) {
        // I should yield — but only if yield direction is safe
        const yieldDir = computeYieldDirection(
          fromX, fromZ, dirX, dirZ,
          prediction.threat.x, prediction.threat.z,
          myKey, prediction.threat.key,
        )
        if (yieldDir) {
          const testDirX = dirX + yieldDir.offsetX
          const testDirZ = dirZ + yieldDir.offsetZ
          const testLen = Math.sqrt(testDirX * testDirX + testDirZ * testDirZ)
          if (testLen > 0.001) {
            const ndx = testDirX / testLen
            const ndz = testDirZ / testLen
            // Validate: yield direction must lead to a walkable position
            const testX = fromX + ndx * 0.3
            const testZ = fromZ + ndz * 0.3
            if (!isColliding(testX, testZ, agentRadius, OBSTACLES)) {
              dirX = ndx
              dirZ = ndz
            }
          }
        }
      }
    } else {
      // No active avoidance triggered — use existing head-on bypass as fallback
      const bypass = checkHeadOnConflict(fromX, fromZ, dirX, dirZ, myKey, otherAgents)
      if (bypass) {
        dirX += bypass.offsetX
        dirZ += bypass.offsetZ
        const len = Math.sqrt(dirX * dirX + dirZ * dirZ)
        if (len > 0.001) {
          dirX /= len
          dirZ /= len
        }
      }
    }
  }

  // ── Phase A: Sweep movement ──
  const sweepResult = sweepMove(fromX, fromZ, dirX, dirZ, totalDist, agentRadius, OBSTACLES)

  let posX = sweepResult.x
  let posZ = sweepResult.z

  // ── Phase B: Wall sliding (only if Phase A was blocked) ──
  if (sweepResult.blocked) {
    const slideResult = slideAlongWall(fromX, fromZ, toX, toZ, agentRadius, OBSTACLES)
    // Use slide result if it made more progress than sweep
    const sweepDist = Math.sqrt((posX - fromX) ** 2 + (posZ - fromZ) ** 2)
    const slideDist = Math.sqrt((slideResult.x - fromX) ** 2 + (slideResult.z - fromZ) ** 2)
    if (slideDist > sweepDist) {
      posX = slideResult.x
      posZ = slideResult.z
    }
  }

  // ── Phase C: Agent-agent avoidance ──
  if (otherAgents && otherAgents.length > 0) {
    const avoidResult = avoidAgents(posX, posZ, agentRadius, myKey ?? '', otherAgents, OBSTACLES)
    posX = avoidResult.x
    posZ = avoidResult.z
  }

  // ── Post-resolution: ensure final position is not stuck ──
  // If final position is still inside collision geometry, try multi-body escape
  if (isColliding(posX, posZ, agentRadius, OBSTACLES)) {
    const escaped = escapeMultiBody(posX, posZ, agentRadius, OBSTACLES)
    if (escaped) {
      posX = escaped.x
      posZ = escaped.z
    } else {
      // Multi-body escape failed -- try simple directional escape
      const simpleEscape = escapeCollision(posX, posZ, agentRadius, OBSTACLES)
      if (simpleEscape) {
        posX = simpleEscape.x
        posZ = simpleEscape.z
      }
      // If still stuck, return original position (don't move into collision)
      if (isColliding(posX, posZ, agentRadius, OBSTACLES)) {
        posX = fromX
        posZ = fromZ
      }
    }
  }

  // Boundary clamp -- values must stay INSIDE the walkable area.
  // Wall colliders: left x=-7.7(hw=0.12)->inner=-7.58, right x=7.7(hw=0.12)->inner=7.58,
  // back z=-5.2(hd=0.15)->front=-5.05. Agent can approach to AGENT_RADIUS from inner edge.
  posX = Math.max(-7.58 + AGENT_RADIUS, Math.min(7.58 - AGENT_RADIUS, posX))
  posZ = Math.max(-5.05 + AGENT_RADIUS, Math.min(5.0 - AGENT_RADIUS, posZ))

  const movedDist = Math.sqrt((posX - fromX) ** 2 + (posZ - fromZ) ** 2)
  return { x: posX, z: posZ, moved: movedDist > 0.005 }
}
