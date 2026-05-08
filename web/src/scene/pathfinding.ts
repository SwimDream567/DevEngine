/**
 * A* Pathfinding on a 2D navigation grid
 *
 * Builds a grid by testing each cell against the same isColliding() function
 * used at runtime, ensuring NavGrid and collision detection stay in sync.
 * Runs A* with 8-directional movement and octile-distance heuristic.
 */
import * as THREE from 'three'
import { isColliding, type Obstacle } from './obstacles'
import { AGENT_RADIUS } from './constants'

// ── Constants ──

const CELL_SIZE = 0.25

/**
 * NavGrid obstacle inflation radius.
 * Must be >= AGENT_RADIUS (actual collision radius) to compensate for:
 *   1. Grid discretization — cell size 0.25m means agent center can be up to 0.125m
 *      away from the cell center, reducing effective clearance.
 *   2. Path simplification — reconstructPath simplifies to turning points only;
 *      straight-line segments between waypoints may graze inflation boundaries.
 *   3. Diagonal movement — diagonal cell span is ~0.354m, wider than CELL_SIZE,
 *      requiring more clearance in narrow passages.
 * With NAV_INFLATION = 0.30 (AGENT_RADIUS + 0.12), the effective clearance
 * after grid discretization is 0.30 - 0.125 = 0.175m ≈ AGENT_RADIUS, keeping
 * the agent safe while minimizing "invisible wall" artifacts at cluster edges.
 */
const NAV_INFLATION = AGENT_RADIUS + 0.12  // 0.26m

// Scene bounds (world coordinates) — wider than walls so NavGrid covers the full walkable area
const SCENE_MIN_X = -8.0
const SCENE_MAX_X = 8.0
const SCENE_MIN_Z = -5.5
const SCENE_MAX_Z = 5.5

// Grid dimensions
const GRID_COLS = Math.ceil((SCENE_MAX_X - SCENE_MIN_X) / CELL_SIZE) // 60
const GRID_ROWS = Math.ceil((SCENE_MAX_Z - SCENE_MIN_Z) / CELL_SIZE) // 38

// ── Types ──

export interface NavGrid {
  width: number       // column count
  height: number      // row count
  cellSize: number    // world units per cell
  offsetX: number     // world X of grid origin (col 0)
  offsetZ: number     // world Z of grid origin (row 0)
  cells: Uint8Array   // 0 = walkable, 1 = blocked
}

export interface PathNode {
  x: number  // world coordinate X
  z: number  // world coordinate Z
}

// ── Coordinate conversion ──

/** Convert world position to grid column/row */
export function worldToGrid(x: number, z: number, grid: NavGrid): { col: number; row: number } {
  const col = Math.floor((x - grid.offsetX) / grid.cellSize)
  const row = Math.floor((z - grid.offsetZ) / grid.cellSize)
  return { col, row }
}

/** Convert grid column/row to world position (cell center) */
export function gridToWorld(col: number, row: number, grid: NavGrid): { x: number; z: number } {
  const x = grid.offsetX + (col + 0.5) * grid.cellSize
  const z = grid.offsetZ + (row + 0.5) * grid.cellSize
  return { x, z }
}

/** Check whether a cell is inside the grid and walkable */
export function isWalkable(col: number, row: number, grid: NavGrid): boolean {
  if (col < 0 || col >= grid.width || row < 0 || row >= grid.height) return false
  return grid.cells[row * grid.width + col] === 0
}

// ── Binary Heap (min-heap) for A* open set ──

interface HeapNode {
  f: number   // total cost (g + h)
  g: number   // cost from start
  col: number
  row: number
  parent: number // index into flat node array, -1 for start
  closed: boolean
}

class BinaryHeap {
  private data: number[] = []  // indices into flat node array
  private nodes: HeapNode[]

  constructor(nodes: HeapNode[]) {
    this.nodes = nodes
  }

  push(nodeIdx: number): void {
    this.data.push(nodeIdx)
    this._bubbleUp(this.data.length - 1)
  }

  pop(): number {
    const top = this.data[0]
    const last = this.data.pop()!
    if (this.data.length > 0) {
      this.data[0] = last
      this._sinkDown(0)
    }
    return top
  }

  get size(): number {
    return this.data.length
  }

  private _bubbleUp(i: number): void {
    const nodes = this.nodes
    const data = this.data
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (nodes[data[parent]].f <= nodes[data[i]].f) break
      const tmp = data[parent]; data[parent] = data[i]; data[i] = tmp
      i = parent
    }
  }

  private _sinkDown(i: number): void {
    const nodes = this.nodes
    const data = this.data
    const len = data.length
    while (true) {
      let smallest = i
      const left = 2 * i + 1
      const right = 2 * i + 2
      if (left < len && nodes[data[left]].f < nodes[data[smallest]].f) smallest = left
      if (right < len && nodes[data[right]].f < nodes[data[smallest]].f) smallest = right
      if (smallest === i) break
      const tmp = data[smallest]; data[smallest] = data[i]; data[i] = tmp
      i = smallest
    }
  }
}

// ── Grid construction ──

/**
 * Build the navigation grid from obstacle definitions.
 * Uses isColliding with AGENT_RADIUS to test each cell against the exact same
 * collision geometry used at runtime, ensuring NavGrid and runtime collision
 * are always in sync.
 */
export function buildNavGrid(obstacles: Obstacle[]): NavGrid {
  const width = GRID_COLS
  const height = GRID_ROWS
  const cells = new Uint8Array(width * height)

  const grid: NavGrid = {
    width,
    height,
    cellSize: CELL_SIZE,
    offsetX: SCENE_MIN_X,
    offsetZ: SCENE_MIN_Z,
    cells,
  }

  const checkRadius = AGENT_RADIUS

  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const { x, z } = gridToWorld(col, row, grid)
      // Boundary: no front/positive-Z wall in obstacle data, so clamp explicitly
      if (x < SCENE_MIN_X + checkRadius || x > SCENE_MAX_X - checkRadius ||
          z < SCENE_MIN_Z + checkRadius || z > SCENE_MAX_Z - checkRadius) {
        cells[row * width + col] = 1
        continue
      }
      if (isColliding(x, z, checkRadius, obstacles)) {
        cells[row * width + col] = 1
      }
    }
  }

  return grid
}


// ── A* pathfinding ──

// 8-directional movement: [dCol, dRow]
const DIRS: [number, number, boolean][] = [
  [1, 0, false],   // right
  [-1, 0, false],  // left
  [0, 1, false],   // down (positive Z)
  [0, -1, false],  // up (negative Z)
  [1, 1, true],    // diagonal
  [-1, 1, true],
  [1, -1, true],
  [-1, -1, true],
]

const SQRT2 = Math.SQRT2
const DIAGONAL_COST = CELL_SIZE * SQRT2   // ~0.354
const ORTHOGONAL_COST = CELL_SIZE          // 0.25

/**
 * Find a path from (startX, startZ) to (endX, endZ) using A*.
 * Returns an array of waypoints in world coordinates, or empty array if no path found.
 * The path includes start and end points and only retains turning points.
 */
export function findPath(
  grid: NavGrid,
  startX: number, startZ: number,
  endX: number, endZ: number,
  dynamicObstacles?: { x: number; z: number }[],
): PathNode[] {
  // Build effective grid: apply dynamic obstacles as temporary blocked cells
  let effectiveGrid: NavGrid = grid
  if (dynamicObstacles && dynamicObstacles.length > 0) {
    const dynamicCells = new Uint8Array(grid.cells)
    for (const obs of dynamicObstacles) {
      const { col, row } = worldToGrid(obs.x, obs.z, grid)
      // Mark 3x3 block around agent center (agent diameter 0.36m > cell size 0.25m)
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nc = col + dc
          const nr = row + dr
          if (nc >= 0 && nc < grid.width && nr >= 0 && nr < grid.height) {
            dynamicCells[nr * grid.width + nc] = 1
          }
        }
      }
    }
    effectiveGrid = { ...grid, cells: dynamicCells }
  }

  const start = worldToGrid(startX, startZ, effectiveGrid)
  const end = worldToGrid(endX, endZ, effectiveGrid)

  // Resolve start/end to walkable cells
  let sc = start.col, sr = start.row
  let ec = end.col, er = end.row
  // Track adjusted end coordinates (may differ from endX/endZ if target is inside obstacle)
  let adjustedEndX = endX, adjustedEndZ = endZ

  if (!isWalkable(sc, sr, effectiveGrid)) {
    const adj = nearestWalkable(sc, sr, effectiveGrid)
    if (!adj) return []
    sc = adj.col; sr = adj.row
  }
  if (!isWalkable(ec, er, effectiveGrid)) {
    const adj = nearestWalkable(ec, er, effectiveGrid)
    if (!adj) return []
    ec = adj.col; er = adj.row
    // Use the adjusted walkable cell center as the actual reachable endpoint
    const adjWorld = gridToWorld(ec, er, effectiveGrid)
    adjustedEndX = adjWorld.x; adjustedEndZ = adjWorld.z
  }

  // Same cell check
  if (sc === ec && sr === er) {
    return [{ x: adjustedEndX, z: adjustedEndZ }]
  }

  const totalCells = effectiveGrid.width * effectiveGrid.height

  // Flat node array — each cell maps to one node
  const nodes: HeapNode[] = new Array(totalCells)
  for (let i = 0; i < totalCells; i++) {
    nodes[i] = { f: Infinity, g: Infinity, col: 0, row: 0, parent: -1, closed: false }
  }

  // Initialize start node
  const startIdx = sr * effectiveGrid.width + sc
  const h0 = octileDistance(sc, sr, ec, er)
  nodes[startIdx] = { f: h0, g: 0, col: sc, row: sr, parent: -1, closed: false }

  const open = new BinaryHeap(nodes)
  open.push(startIdx)

  while (open.size > 0) {
    const currentIdx = open.pop()
    const current = nodes[currentIdx]

    if (current.closed) continue
    current.closed = true

    // Reached the goal
    if (current.col === ec && current.row === er) {
      return reconstructPath(nodes, currentIdx, effectiveGrid, startX, startZ, adjustedEndX, adjustedEndZ)
    }

    // Explore neighbors
    for (const [dc, dr, isDiag] of DIRS) {
      const nc = current.col + dc
      const nr = current.row + dr

      // Bounds check
      if (nc < 0 || nc >= effectiveGrid.width || nr < 0 || nr >= effectiveGrid.height) continue

      // Walkability check
      if (!isWalkable(nc, nr, effectiveGrid)) continue

      // Diagonal movement: prevent cutting corners
      if (isDiag) {
        if (!isWalkable(current.col + dc, current.row, effectiveGrid) ||
            !isWalkable(current.col, current.row + dr, effectiveGrid)) {
          continue
        }
      }

      const moveCost = isDiag ? DIAGONAL_COST : ORTHOGONAL_COST
      const tentativeG = current.g + moveCost
      const nIdx = nr * effectiveGrid.width + nc

      if (tentativeG < nodes[nIdx].g) {
        const h = octileDistance(nc, nr, ec, er)
        nodes[nIdx] = {
          f: tentativeG + h,
          g: tentativeG,
          col: nc,
          row: nr,
          parent: currentIdx,
          closed: false,
        }
        open.push(nIdx)
      }
    }
  }

  // No path found
  return []
}

/** Octile distance heuristic (admissible for 8-directional movement) */
function octileDistance(x1: number, y1: number, x2: number, y2: number): number {
  const dx = Math.abs(x2 - x1)
  const dy = Math.abs(y2 - y1)
  return (dx + dy) * ORTHOGONAL_COST + (SQRT2 - 2) * Math.min(dx, dy) * ORTHOGONAL_COST
}

/** Reconstruct path from A* result, simplify to turning points only */
function reconstructPath(
  nodes: HeapNode[],
  endIdx: number,
  grid: NavGrid,
  startX: number, startZ: number,
  endX: number, endZ: number,
): PathNode[] {
  // Collect raw path (reverse order)
  const raw: { col: number; row: number }[] = []
  let idx = endIdx
  while (idx !== -1) {
    raw.push({ col: nodes[idx].col, row: nodes[idx].row })
    idx = nodes[idx].parent
  }
  raw.reverse()

  if (raw.length <= 2) {
    // Start and end only
    return [
      { x: startX, z: startZ },
      { x: endX, z: endZ },
    ]
  }

  // Simplify: remove collinear intermediate points, keep only turning points
  const simplified: { col: number; row: number }[] = [raw[0]]
  for (let i = 1; i < raw.length - 1; i++) {
    const prev = raw[i - 1]
    const curr = raw[i]
    const next = raw[i + 1]
    // Check if prev->curr->next are collinear
    const dcol1 = curr.col - prev.col
    const drow1 = curr.row - prev.row
    const dcol2 = next.col - curr.col
    const drow2 = next.row - curr.row
    if (dcol1 !== dcol2 || drow1 !== drow2) {
      simplified.push(curr)
    }
  }
  simplified.push(raw[raw.length - 1])

  // Convert to world coordinates
  const path: PathNode[] = [{ x: startX, z: startZ }]
  for (let i = 1; i < simplified.length - 1; i++) {
    const wp = gridToWorld(simplified[i].col, simplified[i].row, grid)
    path.push(wp)
  }
  path.push({ x: endX, z: endZ })

  return path
}

/** Find the nearest walkable cell to (col, row) using BFS within a small radius */
function nearestWalkable(col: number, row: number, grid: NavGrid): { col: number; row: number } | null {
  // Spiral search up to 8 cells away (2m range)
  for (let radius = 1; radius <= 8; radius++) {
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        if (Math.abs(dc) !== radius && Math.abs(dr) !== radius) continue // only perimeter
        const nc = col + dc
        const nr = row + dr
        if (isWalkable(nc, nr, grid)) {
          return { col: nc, row: nr }
        }
      }
    }
  }
  return null
}

// ── Debug visualization ──

/**
 * Debug: draw the navigation grid as Three.js meshes.
 * Green = walkable, Red = blocked.
 * Returns a Group that can be added to the scene.
 */
export function debugDrawGrid(grid: NavGrid, scene: THREE.Scene): THREE.Group {
  const group = new THREE.Group()
  group.name = 'NavGridDebug'

  const geo = new THREE.PlaneGeometry(grid.cellSize * 0.9, grid.cellSize * 0.9)
  const matGreen = new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.15 })
  const matRed = new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.25 })

  for (let row = 0; row < grid.height; row++) {
    for (let col = 0; col < grid.width; col++) {
      const blocked = grid.cells[row * grid.width + col] === 1
      const mesh = new THREE.Mesh(geo, blocked ? matRed : matGreen)
      const { x, z } = gridToWorld(col, row, grid)
      mesh.position.set(x, 0.02, z)
      mesh.rotation.x = -Math.PI / 2
      group.add(mesh)
    }
  }

  scene.add(group)
  return group
}
