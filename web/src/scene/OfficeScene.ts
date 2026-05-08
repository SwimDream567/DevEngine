/**
 * OfficeScene — 3D office renderer for DevEngine
 * Thin orchestrator: scene setup, rendering loop, public API
 *
 * Architecture:
 *   constants.ts   — Magic numbers (heights, offsets)
 *   model-cache.ts — GLTF loader + model cache
 *   layout.ts      — Cubicle stations, cluster maps, agent positions
 *   textures.ts    — Procedural wood/wall textures
 *   obstacles.ts   — Collision bodies + avoidance
 *   behavior.ts    — Behavior types, keyframes, leisure zones, chair helpers
 *   meeting.ts     — Meeting chairs, conversation lines
 *   OfficeScene.ts — Main class (this file)
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

import { FURNITURE_MODELS, PET_MODELS } from './assets'
import { OFFICE_COLORS } from './theme'
import { AGENT_3D_CONFIGS, AGENT_ORDER } from './agent-config'
import { createBlockHuman, isHumanMode, BlockHumanParts } from './BlockHuman'
import { modelCache, loadCached } from './model-cache'
import { DESK_Z_OFFSET, SURFACE_Y, SIT_BODY_Y, STAND_Y, AGENT_RADIUS } from './constants'
import { CUBICLE_STATIONS, LEFT_CLUSTER_MAP, AGENT_POSITIONS, mirrorX, mirrorRotY, CLUSTER_PANELS, type CubicleStation } from './layout'
import { createWoodTexture, createWallTexture } from './textures'
import { OBSTACLES, resolveCollision, isColliding, forceEscape } from './obstacles'
import { physicsWorld } from './physics'
import { buildNavGrid, findPath, debugDrawGrid, worldToGrid, gridToWorld, isWalkable } from './pathfinding'
import type { PathNode, NavGrid } from './pathfinding'
import {
  AgentBehavior, LEISURE_ZONES, EXIT_POINTS,
  chairHomeFor, chairBackFor, pickLeisureTarget,
  SIT_LEG_X, SIT_KNEE_X,
  SIT_L_ARM_X, SIT_L_ARM_Z, SIT_R_ARM_X, SIT_R_ARM_Z,
  SIT_L_FORE_X, SIT_L_FORE_Z, SIT_R_FORE_X, SIT_R_FORE_Z,
  WL_LL_X, WL_RL_X, WL_LK_X, WL_RK_X,
  WL_LA_X, WL_LA_Z, WL_RA_X, WL_RA_Z,
  WL_LF_X, WL_LF_Z, WL_RF_X, WL_RF_Z, WL_BODY_Z,
  WR_LL_X, WR_RL_X, WR_LK_X, WR_RK_X,
  WR_LA_X, WR_LA_Z, WR_RA_X, WR_RA_Z,
  WR_LF_X, WR_LF_Z, WR_RF_X, WR_RF_Z, WR_BODY_Z,
} from './behavior'
import { MEETING_CHAIRS, MEETING_CONVO_LINES, MEETING_SIT_Y } from './meeting'

const PET_URLS = new Set(Object.values(PET_MODELS))

function lerp(a: number, b: number, t: number) { return a + (b - a) * t }

export class OfficeScene {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  renderer: THREE.WebGLRenderer
  controls: OrbitControls
  petMeshes: Map<string, THREE.Group> = new Map()
  humanParts: Map<string, BlockHumanParts> = new Map()
  // statusDots removed — status is shown on agent cards
  animFrameId = 0
  clock = new THREE.Clock()
  bobPhases: Map<string, number> = new Map()
  agentStates: Record<string, string> = {}
  agentActions: Record<string, string> = {}

  private agentBehavior: Map<string, AgentBehavior> = new Map()
  private taskBubbles: Map<string, THREE.Sprite> = new Map()
  private nameSprites: Map<string, THREE.Sprite> = new Map()
  private needsRender = true
  private container: HTMLElement

  // Meeting state
  private meetingAgents: string[] = []
  private meetingTimer = 0
  private meetingBubbleIdx = 0
  private meetingBubbleTimer = 0
  // Auto-meeting trigger: countdown to next spontaneous meeting
  private nextMeetingCountdown = 8 + Math.random() * 5  // 8-13s after scene loads

  // Whether Rapier physics engine initialized successfully
  private physicsEnabled = true

  // Navigation grid for A* pathfinding
  private navGrid: NavGrid | null = null

  // Position snapshot for stuck diagnostics
  private _posSnapshots?: Record<string, { x: number; z: number; t: number }>
  private _frameCount?: number

  // Debug visualization (toggle with D key)
  private debugGroup: THREE.Group | null = null
  private debugVisible = false
  private agentDebugCircles: Map<string, THREE.Mesh> = new Map()
  private agentDebugPaths: Map<string, THREE.Line> = new Map()
  private navGridDebugGroup: THREE.Group | null = null
  private collisionScanGroup: THREE.Group | null = null

  /** Called when user clicks a pet — return the agentKey */
  onPetClick?: (agentKey: string) => void

  constructor(container: HTMLElement) {
    this.container = container
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(OFFICE_COLORS.sceneBackground)

    // Camera
    this.camera = new THREE.PerspectiveCamera(40, container.clientWidth / container.clientHeight, 0.5, 50)
    this.camera.position.set(0, 8.5, 12)
    this.camera.lookAt(0, 0.7, -1)

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' })
    this.renderer.setSize(container.clientWidth, container.clientHeight)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0))
    this.renderer.setClearColor(0xF8FBFF, 1)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.BasicShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    container.appendChild(this.renderer.domElement)

    // Controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.target.set(0, 0.7, -1)
    this.controls.enableDamping = false
    this.controls.minPolarAngle = 0.3
    this.controls.maxPolarAngle = Math.PI / 2.2
    this.controls.minDistance = 5
    this.controls.maxDistance = 25
    this.controls.update()
    this.controls.addEventListener('change', () => { this.needsRender = true })

    this.setupLights()
    this.loadAllAsync()

    // Pet click detection
    container.addEventListener('pointerdown', this.onPointerDown)

    const onResize = () => {
      this.camera.aspect = container.clientWidth / container.clientHeight
      this.camera.updateProjectionMatrix()
      this.renderer.setSize(container.clientWidth, container.clientHeight)
      this.needsRender = true
    }
    window.addEventListener('resize', onResize)

    // Debug visualization toggle (D key)
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'd' || e.key === 'D') {
        // Avoid triggering when typing in an input field
        if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return
        this.toggleDebugView()
      }
      if (e.key === 'g' || e.key === 'G') {
        if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return
        this.toggleCollisionScan()
      }
    })

    this.animate()
  }

  // ── Lights ──
  private setupLights() {
    this.scene.add(new THREE.AmbientLight(OFFICE_COLORS.ambient, 0.55))
    this.scene.add(new THREE.HemisphereLight(OFFICE_COLORS.hemisphereSky, OFFICE_COLORS.hemisphereGround, 0.388))

    const key = new THREE.DirectionalLight(OFFICE_COLORS.keyLight, 1.0)
    key.position.set(-5, 8, 5)
    key.castShadow = true
    key.shadow.mapSize.set(512, 512)
    key.shadow.camera.left = -8; key.shadow.camera.right = 8
    key.shadow.camera.top = 6; key.shadow.camera.bottom = -4
    key.shadow.camera.near = 1; key.shadow.camera.far = 20
    key.shadow.bias = -0.002
    this.scene.add(key)

    const fill = new THREE.DirectionalLight(OFFICE_COLORS.fillLight, 0.4)
    fill.position.set(5, 4, -3)
    this.scene.add(fill)

    const backFill = new THREE.DirectionalLight('#FFF5EB', 0.2)
    backFill.position.set(-2, 3, -6)
    this.scene.add(backFill)

    const floorLamp = new THREE.PointLight('#DDF3FF', 0.28, 5, 2)
    floorLamp.position.set(-6.15, 1.85, 2)
    this.scene.add(floorLamp)
  }

  // ── Async model loading + scene build ──
  private async loadAllAsync() {
    const urls = new Set<string>()

    // Desk furniture
    const deskItems = [FURNITURE_MODELS.deskCorner, FURNITURE_MODELS.chairDesk,
      FURNITURE_MODELS.computerScreen, FURNITURE_MODELS.computerKeyboard,
      FURNITURE_MODELS.computerMouse, FURNITURE_MODELS.laptop, FURNITURE_MODELS.sideTable,
      FURNITURE_MODELS.paneling]
    deskItems.forEach(u => urls.add(u))

    // Per-agent plants
    for (const st of CUBICLE_STATIONS) {
      if (st.plants) st.plants.forEach(p => urls.add(p.url))
    }

    // Shared scene items
    const sharedItems = [
      FURNITURE_MODELS.coatRackStanding, FURNITURE_MODELS.lampRoundFloor,
      FURNITURE_MODELS.lampWall, FURNITURE_MODELS.wallCorner, FURNITURE_MODELS.wallCornerRond,
      FURNITURE_MODELS.floorFull, FURNITURE_MODELS.floorHalf, FURNITURE_MODELS.floorCornerRound,
      FURNITURE_MODELS.plantSmall1, FURNITURE_MODELS.plantSmall2, FURNITURE_MODELS.plantSmall3,
      FURNITURE_MODELS.plantLarge, FURNITURE_MODELS.pottedPlant,
      FURNITURE_MODELS.tableCoffeeSquare, FURNITURE_MODELS.tableCoffeeGlassSquare, FURNITURE_MODELS.chairRounded,
      FURNITURE_MODELS.tableRound, FURNITURE_MODELS.rugRounded, FURNITURE_MODELS.rugRectangle,
      FURNITURE_MODELS.rugRound, FURNITURE_MODELS.loungeChair,
      FURNITURE_MODELS.kitchenFridge, FURNITURE_MODELS.trashcan,
      FURNITURE_MODELS.cardboardBoxClosed, FURNITURE_MODELS.pillow,
      FURNITURE_MODELS.bookcaseOpen, FURNITURE_MODELS.bookcaseOpenLow,
      FURNITURE_MODELS.books, FURNITURE_MODELS.sideTable,
    ]
    sharedItems.forEach(u => urls.add(u))

    // Pets
    for (const key of AGENT_ORDER) {
      const cfg = AGENT_3D_CONFIGS[key]
      if (cfg) urls.add(cfg.petModel)
    }

    await Promise.all(Array.from(urls).map(u => loadCached(u).catch(() => null)))

    // Initialize Rapier physics world (kept for potential future use)
    // Collision detection now uses simple geometric resolveCollision()
    try {
      await physicsWorld.init()
      physicsWorld.createObstacleColliders(OBSTACLES)
    } catch (e) {
      console.warn('[OfficeScene] Rapier physics init skipped (collision uses geometric math):', e)
      this.physicsEnabled = false
    }

    // Build navigation grid for A* pathfinding (uses same OBSTACLES as collision)
    this.navGrid = buildNavGrid(OBSTACLES)

    // Debug: expose agent state to window for console diagnostics
    ;(window as any).__agentDiag = () => {
      const result: Record<string, any> = {}
      for (const [key, beh] of this.agentBehavior.entries()) {
        const pet = this.petMeshes.get(key)
        result[key] = {
          mode: beh.mode,
          pos: pet ? [pet.position.x.toFixed(3), pet.position.z.toFixed(3)] : null,
          stuckTimer: beh.stuckTimer?.toFixed(2),
          yieldCount: beh.yieldCount,
          repathCount: beh.repathCount,
          pathLen: beh.pathNodes?.length ?? 0,
          pathIdx: beh.pathIndex ?? 0,
          target: [beh.target.x.toFixed(2), beh.target.z.toFixed(2)],
          walkElapsed: beh.walkElapsed?.toFixed(1),
        }
      }
      return result
    }

    this.buildFloorAndWalls()
    this.buildTaskBoard()
    this.buildDesksAndPets()
    this.buildMeetingCorner()

    this.needsRender = true
  }

  // ── Floor + 3 walls ──
  private buildFloorAndWalls() {
    const floorTex = createWoodTexture()
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping
    floorTex.repeat.set(9, 7)

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 14),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.72, metalness: 0.04 })
    )
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0; floor.receiveShadow = true
    this.scene.add(floor)

    const wallTex = createWallTexture()
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(6, 2)
    const wallSideTex = createWallTexture('#E8EEF4')
    wallSideTex.wrapS = wallSideTex.wrapT = THREE.RepeatWrapping; wallSideTex.repeat.set(4, 2)

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(15.42, 3, 0.18),
      new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.88, metalness: 0.02 }))
    backWall.position.set(0, 1.5, -5.2); backWall.receiveShadow = true; this.scene.add(backWall)

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(10.7, 3, 0.18),
      new THREE.MeshStandardMaterial({ map: wallSideTex, roughness: 0.88, metalness: 0.02 }))
    leftWall.position.set(-7.8, 1.5, 0); leftWall.rotation.y = Math.PI / 2; this.scene.add(leftWall)

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(10.7, 3, 0.18),
      new THREE.MeshStandardMaterial({ map: wallSideTex, roughness: 0.88, metalness: 0.02 }))
    rightWall.position.set(7.8, 1.5, 0); rightWall.rotation.y = Math.PI / 2; this.scene.add(rightWall)
  }

  // ── Back wall task board ──
  private taskBoardCanvas: HTMLCanvasElement | null = null
  private taskBoardTex: THREE.CanvasTexture | null = null

  private static readonly TASK_NAMES: Record<string, string> = {
    planner: '规划师', scaffold: '调度员', backend_coder: '后端开发',
    frontend_coder: '前端开发', api_tester: '接口测试', ui_tester: 'UI测试', reviewer: '审查员',
  }

  private buildTaskBoard() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 400
    this.taskBoardCanvas = c
    this.taskBoardTex = new THREE.CanvasTexture(c)
    this.drawTaskBoardContent()

    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(4.0, 1.6),
      new THREE.MeshStandardMaterial({ map: this.taskBoardTex, transparent: true, roughness: 0.2, metalness: 0.05, opacity: 0.92 })
    )
    board.position.set(0, 1.8, -5.05)
    this.scene.add(board)
  }

  private drawTaskBoardContent() {
    const c = this.taskBoardCanvas; if (!c) return
    const ctx = c.getContext('2d')!
    const W = c.width, H = c.height
    ctx.clearRect(0, 0, W, H)

    // Frosted glass background
    const grad = ctx.createLinearGradient(0, 0, W, H)
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.82)')
    grad.addColorStop(0.5, 'rgba(30, 41, 59, 0.88)')
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.82)')
    ctx.fillStyle = grad
    ctx.beginPath(); ctx.roundRect(0, 0, W, H, 24); ctx.fill()

    // Glass border
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.roundRect(1, 1, W - 2, H - 2, 23); ctx.stroke()

    // Top reflection
    const reflect = ctx.createLinearGradient(0, 0, 0, H * 0.3)
    reflect.addColorStop(0, 'rgba(255, 255, 255, 0.10)')
    reflect.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = reflect
    ctx.beginPath(); ctx.roundRect(0, 0, W, H * 0.3, [24, 24, 0, 0]); ctx.fill()

    // Title
    ctx.font = 'bold 34px sans-serif'; ctx.fillStyle = '#38BDF8'
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText('进行中', W / 2, 40)

    // Agent action rows
    const keys = AGENT_ORDER
    const rowH = 44
    const startY = 72
    let rowIdx = 0
    for (const key of keys) {
      const action = this.agentActions[key]
      if (!action || action === '空闲') continue
      const y = startY + rowIdx * rowH

      // Row bg
      ctx.fillStyle = rowIdx % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.02)'
      ctx.fillRect(30, y, W - 60, rowH - 4)

      // Status dot
      const isWorking = this.agentStates[key] === 'working'
      ctx.fillStyle = isWorking ? '#22C55E' : '#FBBF24'
      ctx.beginPath(); ctx.arc(54, y + 20, 5, 0, Math.PI * 2); ctx.fill()

      // Agent name
      ctx.font = 'bold 22px sans-serif'; ctx.fillStyle = '#E2E8F0'; ctx.textAlign = 'left'
      ctx.fillText(OfficeScene.TASK_NAMES[key] || key, 70, y + 22)

      // Action text
      ctx.font = '20px sans-serif'; ctx.fillStyle = '#94A3B8'
      ctx.fillText(action, 190, y + 22)

      rowIdx++
    }

    // Fallback if no actions
    if (rowIdx === 0) {
      ctx.font = '24px sans-serif'; ctx.fillStyle = '#64748B'; ctx.textAlign = 'center'
      ctx.fillText('暂无进行中的任务', W / 2, H / 2)
    }

    // Progress bar
    const barY = H - 30, barW = W - 120
    ctx.fillStyle = 'rgba(51, 65, 85, 0.35)'
    ctx.beginPath(); ctx.roundRect(60, barY, barW, 16, 8); ctx.fill()
    const ratio = keys.length > 0 ? keys.filter(k => this.agentStates[k] === 'working').length / keys.length : 0
    if (ratio > 0) {
      const barGrad = ctx.createLinearGradient(60, 0, 60 + barW * ratio, 0)
      barGrad.addColorStop(0, 'rgba(34, 197, 94, 0.7)')
      barGrad.addColorStop(1, 'rgba(56, 189, 248, 0.6)')
      ctx.fillStyle = barGrad
      ctx.beginPath(); ctx.roundRect(60, barY, barW * ratio, 16, 8); ctx.fill()
    }

    if (this.taskBoardTex) this.taskBoardTex.needsUpdate = true
    this.needsRender = true
  }

  private redrawTaskBoard() {
    this.drawTaskBoardContent()
  }

  // ── Meeting corner ──
  private buildMeetingCorner() {
    const OX = -5.4, OZ = -3.1
    const lc = document.createElement('canvas'); lc.width = 512; lc.height = 96
    const lctx = lc.getContext('2d')!
    lctx.clearRect(0, 0, 512, 96)
    lctx.fillStyle = 'rgba(15, 23, 42, 0.72)'
    lctx.beginPath(); lctx.roundRect(10, 8, 492, 80, 16); lctx.fill()
    lctx.font = 'bold 36px sans-serif'
    lctx.fillStyle = '#38BDF8'; lctx.textAlign = 'center'; lctx.textBaseline = 'middle'
    lctx.fillText('会议角', 256, 48)
    const labelSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(lc), transparent: true, depthTest: false }))
    labelSprite.position.set(OX + -0.5, 2.2, OZ + -0.2); labelSprite.scale.set(2.4, 0.45, 1)
    this.scene.add(labelSprite)

    // Rug
    const rug = modelCache.get(FURNITURE_MODELS.rugRound)?.clone(true)
    if (rug) { rug.position.set(OX + -1.86, 0, OZ + 1.12); rug.scale.set(3, 3, 3); this.scene.add(rug) }

    // Table
    const table = modelCache.get(FURNITURE_MODELS.tableCoffeeGlassSquare)?.clone(true)
    if (table) { table.position.set(OX + 0.01, 0, OZ + -0.03); table.scale.set(2, 2, 2); this.scene.add(table) }

    // 4x Chairs
    const chairs: { pos: [number, number, number]; rot: [number, number, number] }[] = [
      { pos: [OX + -0.76, 0, OZ + -1.09], rot: [0, 0, 0] },
      { pos: [OX + -1.32, 0, OZ + -0.03], rot: [0, 1.57, 0] },
      { pos: [OX + 0.35, 0, OZ + -0.49], rot: [0, -1.571, 0] },
      { pos: [OX + -0.3, 0, OZ + 0.6], rot: [0, 3.14, 0] },
    ]
    for (const c of chairs) {
      const ch = modelCache.get(FURNITURE_MODELS.loungeChair)?.clone(true)
      if (!ch) continue
      ch.position.set(...c.pos); ch.rotation.set(...c.rot); this.scene.add(ch)
    }

    // Fridge
    const fridge = modelCache.get(FURNITURE_MODELS.kitchenFridge)?.clone(true)
    if (fridge) { fridge.position.set(OX + -1.65, 0, OZ + -1.07); fridge.rotation.set(0, 1.57, 0); this.scene.add(fridge) }

    // Plant
    const plant = modelCache.get(FURNITURE_MODELS.pottedPlant)?.clone(true)
    if (plant) { plant.position.set(OX + -1.83, 0, OZ + -0.91); this.scene.add(plant) }

    // Trashcan
    const trash = modelCache.get(FURNITURE_MODELS.trashcan)?.clone(true)
    if (trash) { trash.position.set(OX + -1.02, 0, OZ + 0.26); trash.scale.set(0.7, 0.7, 0.7); this.scene.add(trash) }

    // 3x Boxes
    for (const bp of [[OX + 0.2, 0, OZ + -1.32], [OX + 0.43, 0, OZ + -1.31], [OX + 0.32, 0.25, OZ + -1.3]] as [number, number, number][]) {
      const box = modelCache.get(FURNITURE_MODELS.cardboardBoxClosed)?.clone(true)
      if (box) { box.position.set(...bp); this.scene.add(box) }
    }

    // 4x Pillows
    const pillows: { pos: [number, number, number]; rot: [number, number, number] }[] = [
      { pos: [OX + -0.62, 0.25, OZ + -1.3], rot: [0, 0, 0] },
      { pos: [OX + 0.57, 0.25, OZ + -0.35], rot: [0, -1.571, 0] },
      { pos: [OX + -0.44, 0.25, OZ + 0.84], rot: [0, -3.142, 0] },
      { pos: [OX + -1.55, 0.25, OZ + -0.15], rot: [0, 1.587, 0] },
    ]
    for (const p of pillows) {
      const pil = modelCache.get(FURNITURE_MODELS.pillow)?.clone(true)
      if (pil) { pil.position.set(...p.pos); pil.rotation.set(...p.rot); this.scene.add(pil) }
    }
  }

  // ── Desks + Agents ──
  private buildDesksAndPets() {
    const rightGroup = new THREE.Group()
    rightGroup.position.z = DESK_Z_OFFSET
    const rightChairRefs: (THREE.Group | null)[] = []
    for (let i = 0; i < CUBICLE_STATIONS.length; i++) {
      const chair = this.buildStationFurniture(CUBICLE_STATIONS[i], rightGroup)
      if (chair) chair.userData.stationIdx = i
      rightChairRefs.push(chair)
    }
    this.buildClusterPanels(rightGroup)
    this.scene.add(rightGroup)

    const leftGroup = rightGroup.clone(true)
    leftGroup.scale.set(-1, 1, 1)
    leftGroup.position.z = DESK_Z_OFFSET
    this.scene.add(leftGroup)

    const leftChairRefs: (THREE.Group | null)[] = new Array(CUBICLE_STATIONS.length).fill(null)
    leftGroup.traverse((child) => {
      if (child.userData.stationIdx !== undefined) {
        leftChairRefs[child.userData.stationIdx] = child as THREE.Group
      }
    })

    // Right cluster agents
    for (let i = 0; i < CUBICLE_STATIONS.length; i++) {
      const st = CUBICLE_STATIONS[i]
      if (!st.agentKey) continue
      const cfg = AGENT_3D_CONFIGS[st.agentKey]
      if (!cfg) continue
      const pos: [number, number, number] = [st.petPos[0], st.petPos[1], st.petPos[2] + DESK_Z_OFFSET]
      this.createAgent(st.agentKey, cfg, pos, st.petRot, rightChairRefs[i])
    }
    // Left cluster agents
    for (const lm of LEFT_CLUSTER_MAP) {
      if (!lm.agentKey) continue
      const cfg = AGENT_3D_CONFIGS[lm.agentKey]
      if (!cfg) continue
      const rs = CUBICLE_STATIONS[lm.rightIndex]
      const mirrored = mirrorX(rs.petPos)
      const pos: [number, number, number] = [mirrored[0], mirrored[1], mirrored[2] + DESK_Z_OFFSET]
      this.createAgent(lm.agentKey, cfg, pos, mirrorRotY(rs.petRot), leftChairRefs[lm.rightIndex])
    }
  }

  private createAgent(
    key: string, cfg: typeof AGENT_3D_CONFIGS[string],
    petPos: [number, number, number], petRot: [number, number, number],
    chairRef: THREE.Group | null,
  ) {
    this.bobPhases.set(key, Math.random() * Math.PI * 2)
    const isHuman = isHumanMode(cfg.animal)
    let pet: THREE.Group | undefined
    if (isHuman) {
      const parts = createBlockHuman({ color: cfg.color })
      pet = parts.root
      this.humanParts.set(key, parts)
    } else {
      pet = modelCache.get(cfg.petModel)?.clone(true)
    }
    if (pet) {
      const humanY = SIT_BODY_Y
      const petY = isHuman ? humanY : petPos[1]
      pet.position.set(petPos[0], petY, petPos[2])
      pet.rotation.set(...petRot)
      const s = isHuman ? 1.0 : cfg.scale
      pet.scale.set(s, s, s)
      pet.traverse((c) => { if (c instanceof THREE.Mesh) { c.castShadow = true; c.receiveShadow = true } })
      this.scene.add(pet)
      this.petMeshes.set(key, pet)
    }

    this.agentBehavior.set(key, {
      mode: 'idle_sitting',
      target: new THREE.Vector3(petPos[0], SIT_BODY_Y, petPos[2]),
      homePos: new THREE.Vector3(petPos[0], SIT_BODY_Y, petPos[2]),
      chairMesh: chairRef,
      walkSpeed: 0.8 + Math.random() * 0.3,
      idleTimer: 1 + Math.random() * 1,
      armPhase: Math.random() * Math.PI * 2,
      animProgress: 0,
    })

    // Register agent in physics world (kept for potential future use, collision is now geometric)
    if (this.physicsEnabled) {
      physicsWorld.registerAgent(key, petPos[0], petPos[2])
    }

    this.createLabel(key, cfg, petPos)
  }

  private buildStationFurniture(st: CubicleStation, into: THREE.Group): THREE.Group | null {
    const addModel = (url: string, pos: [number, number, number], rot?: [number, number, number], scale?: number) => {
      const clone = modelCache.get(url)?.clone(true)
      if (!clone) return
      clone.position.set(...pos)
      if (rot) clone.rotation.set(...rot)
      if (scale) clone.scale.set(scale, scale, scale)
      const urlL = url.toLowerCase()
      clone.traverse((c) => {
        if (!(c instanceof THREE.Mesh)) return
        c.castShadow = true; c.receiveShadow = true
        const mats = Array.isArray(c.material) ? c.material : [c.material]
        c.material = mats.map(m => {
          const mat = m.clone() as THREE.MeshStandardMaterial
          // Mousepad/rug → dark gray
          if (urlL.includes('rug')) {
            if (mat.color) mat.color.set('#6B6B6B')
            return mat
          }
          // Computer screen & laptop → silver frame + dark screen with glow
          if (urlL.includes('computerscreen') || urlL.includes('screen') || urlL.includes('laptop')) {
            const lum = mat.color ? mat.color.r * 0.299 + mat.color.g * 0.587 + mat.color.b * 0.114 : 1
            if (lum >= 0.45) {
              // Screen face (bright in original model) → same as chair cushion
              if (mat.color) mat.color.set('#333333')
            } else {
              // Frame/stand/body → silver-white
              if (mat.color) mat.color.set('#D8DDE4')
              if (mat.metalness !== undefined) mat.metalness = 0.35
              if (mat.roughness !== undefined) mat.roughness = 0.35
            }
            return mat
          }
          return mat
        })
        if ((c.material as THREE.Material[]).length === 1) c.material = (c.material as THREE.Material[])[0]
      })
      into.add(clone)
    }

    // Desk (mirrored stations need scale.x = -1 for correct L-shape)
    const desk = modelCache.get(FURNITURE_MODELS.deskCorner)?.clone(true)
    if (desk) {
      desk.position.set(...st.deskPos)
      desk.rotation.set(...st.deskRot)
      if (st.mirrored) desk.scale.set(-1, 1, 1)
      desk.traverse((c) => {
        if (!(c instanceof THREE.Mesh)) return
        c.castShadow = true; c.receiveShadow = true
        const mats = Array.isArray(c.material) ? c.material : [c.material]
        c.material = mats.map(m => {
          const mat = m.clone() as THREE.MeshStandardMaterial
          const lum = mat.color ? mat.color.r * 0.299 + mat.color.g * 0.587 + mat.color.b * 0.114 : 1
          if (lum < 0.55) {
            // Darker parts (handles, legs) → dark brown accent
            if (mat.color) mat.color.set('#6B5D4F')
            if (mat.metalness !== undefined) mat.metalness = 0.15
            if (mat.roughness !== undefined) mat.roughness = 0.5
          } else {
            // Desk surface → warm cream
            if (mat.color) mat.color.set('#EDDAB0')
            if (mat.roughness !== undefined) mat.roughness = 0.65
            if (mat.metalness !== undefined) mat.metalness = 0.05
          }
          return mat
        })
        if ((c.material as THREE.Material[]).length === 1) c.material = (c.material as THREE.Material[])[0]
      })
      into.add(desk)
    }

    // Chair (scale 0.85 per editor; mirrored only affects desk L-shape, not chair)
    const chair = modelCache.get(FURNITURE_MODELS.chairDesk)?.clone(true)
    if (chair) {
      chair.position.set(...st.chairPos)
      chair.rotation.set(...st.chairRot)
      chair.scale.set(0.85, 0.85, 0.85)
      chair.traverse((c) => {
        if (!(c instanceof THREE.Mesh)) return
        c.castShadow = true; c.receiveShadow = true
        const mats = Array.isArray(c.material) ? c.material : [c.material]
        c.material = mats.map(m => {
          const mat = m.clone()
          if (mat.color && mat.color.r > 0.5 && mat.color.r > mat.color.g * 1.3) {
            mat.color.set('#333333')
          }
          return mat
        })
        if ((c.material as THREE.Material[]).length === 1) c.material = (c.material as THREE.Material[])[0]
      })
      into.add(chair)
    }

    // Screens, keyboard, mouse, etc.
    for (const s of st.screens) addModel(FURNITURE_MODELS.computerScreen, s.pos, s.rot)
    if (st.keyboard) addModel(FURNITURE_MODELS.computerKeyboard, st.keyboard.pos, st.keyboard.rot)
    if (st.mouse) addModel(FURNITURE_MODELS.computerMouse, st.mouse.pos, st.mouse.rot)
    if (st.extraMouse) addModel(FURNITURE_MODELS.computerMouse, st.extraMouse.pos, st.extraMouse.rot)
    if (st.laptop) addModel(FURNITURE_MODELS.laptop, st.laptop.pos, st.laptop.rot)
    if (st.plants) for (const p of st.plants) addModel(p.url, p.pos)
    // Desk rugs (mousepad style)
    if (st.deskRugs) for (const r of st.deskRugs) addModel(FURNITURE_MODELS.rugRectangle, r.pos, r.rot, 0.3)

    return chair ?? null
  }

  private buildClusterPanels(into: THREE.Group) {
    for (const p of CLUSTER_PANELS) {
      const clone = modelCache.get(p.url)?.clone(true)
      if (!clone) continue
      clone.position.set(...p.pos); clone.rotation.set(...p.rot)
      if (p.scale) clone.scale.set(p.scale, p.scale, p.scale)
      clone.traverse((c) => {
        if (!(c instanceof THREE.Mesh)) return
        c.castShadow = true; c.receiveShadow = true
        const mats = Array.isArray(c.material) ? c.material : [c.material]
        c.material = mats.map(m => {
          const mat = m.clone() as THREE.MeshStandardMaterial
          if (mat.color) mat.color.set('#EDDAB0')
          if (mat.roughness !== undefined) mat.roughness = 0.65
          return mat
        })
        if ((c.material as THREE.Material[]).length === 1) c.material = (c.material as THREE.Material[])[0]
      })
      into.add(clone)
    }
  }

  private createLabel(key: string, cfg: typeof AGENT_3D_CONFIGS[string], petPos: [number, number, number]) {
    const canvas = document.createElement('canvas')
    canvas.width = 256; canvas.height = 64
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, 256, 64)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)'
    ctx.beginPath(); ctx.roundRect(10, 8, 236, 48, 12); ctx.fill()
    ctx.font = 'bold 24px sans-serif'
    ctx.fillStyle = cfg.color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(cfg.name, 128, 32)
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false }))
    sprite.position.set(petPos[0], petPos[1] + 0.95, petPos[2])
    sprite.scale.set(1.2, 0.3, 1)
    this.scene.add(sprite)
    this.nameSprites.set(key, sprite)
  }

  // ═══════════════════════════════════════════════
  //  Public API
  // ═══════════════════════════════════════════════

  requestRender() { this.needsRender = true }

  updateAgentStates(states: Record<string, string>, actions?: Record<string, string>) {
    const prevState = { ...this.agentStates }
    this.agentStates = states
    if (actions) {
      this.agentActions = actions
      this.redrawTaskBoard()
    }
    for (const key of AGENT_ORDER) {
      const behavior = this.agentBehavior.get(key)
      if (!behavior) continue
      const wasWorking = prevState[key] === 'working'
      const nowWorking = states[key] === 'working'
      const _chair = behavior.chairMesh
      const _pushChairBack = () => { if (_chair) { const back = chairBackFor(key); _chair.position.x = back.x; _chair.position.z = back.z } }
      const inMeeting = behavior.mode === 'walking_to_meeting' || behavior.mode === 'meeting_sit_down' || behavior.mode === 'meeting_sitting' || behavior.mode === 'meeting_stand_up'
        || (behavior.mode === 'stand_up' && (behavior.meetingChairIdx ?? -1) >= 0 && this.meetingAgents.includes(key))
      const lockedToDesk = ['walking_home', 'entering', 'pull_chair', 'sit_down'].includes(behavior.mode) || inMeeting
      if (nowWorking && !wasWorking && !inMeeting) {
        if (behavior.mode === 'idle_sitting' || behavior.mode === 'working') {
          behavior.mode = 'working'
        } else if (behavior.mode === 'stand_up') {
          const _pet = this.petMeshes.get(key); const _parts = this.humanParts.get(key)
          if (_pet) { _pet.position.y = STAND_Y; _pet.rotation.z = 0 }
          if (_parts) { _parts.leftLegGroup.rotation.x = 0; _parts.rightLegGroup.rotation.x = 0; _parts.leftKneeGroup.rotation.x = 0; _parts.rightKneeGroup.rotation.x = 0; _parts.leftArmGroup.rotation.set(0, 0, 0); _parts.rightArmGroup.rotation.set(0, 0, 0); _parts.leftForearmGroup.rotation.set(0, 0, 0); _parts.rightForearmGroup.rotation.set(0, 0, 0) }
          _pushChairBack(); behavior.mode = 'walking_home'; behavior.walkElapsed = 0
          const ep = EXIT_POINTS[key]
          if (ep) this.requestPath(key, ep.x, ep.z)
          else this.requestPath(key, behavior.homePos.x, behavior.homePos.z)
        } else { _pushChairBack(); behavior.mode = 'walking_home'; behavior.walkElapsed = 0
          const ep = EXIT_POINTS[key]
          if (ep) this.requestPath(key, ep.x, ep.z)
          else this.requestPath(key, behavior.homePos.x, behavior.homePos.z)
        }
      } else if (!nowWorking && !lockedToDesk) {
        if (behavior.mode === 'working') {
          behavior.idlePollCount = (behavior.idlePollCount ?? 0) + 1
          if ((behavior.idlePollCount ?? 0) >= 3) { behavior.mode = 'idle_sitting'; behavior.idlePollCount = 0; behavior.idleTimer = 2 + Math.random() * 2 }
        } else if (behavior.mode === 'idle_sitting') {
          // keep waiting for idle timer
        }
        if (nowWorking) { behavior.idlePollCount = 0 }
      }
    }
    this.needsRender = true
  }

  showTaskBubble(agentKey: string, taskText: string) {
    this.hideTaskBubble(agentKey)
    const pet = this.petMeshes.get(agentKey)
    if (!pet) return
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, 512, 128)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.beginPath(); ctx.roundRect(10, 10, 492, 100, 16); ctx.fill()
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)'; ctx.lineWidth = 2; ctx.stroke()
    ctx.font = 'bold 34px sans-serif'
    ctx.fillStyle = '#0f172a'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    const maxChars = 40
    const display = taskText.length > maxChars ? taskText.slice(0, maxChars) + '…' : taskText
    ctx.fillText('📋 ' + display, 28, 60)
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false }))
    sprite.position.set(pet.position.x, pet.position.y + 0.95, pet.position.z)
    sprite.scale.set(2.0, 0.5, 1)
    this.scene.add(sprite)
    this.taskBubbles.set(agentKey, sprite)
  }

  hideTaskBubble(agentKey: string) {
    const old = this.taskBubbles.get(agentKey)
    if (old) { this.scene.remove(old); this.taskBubbles.delete(agentKey) }
  }

  startMeeting() {
    if (this.meetingAgents.length > 0) return
    const available = AGENT_ORDER.filter(k => {
      const b = this.agentBehavior.get(k)
      if (!b) return false
      // Can pick agents that are sitting at desk, standing idle, or walking around
      return ['idle_sitting', 'working', 'idle_standing', 'walking'].includes(b.mode)
    })
    if (available.length < 2) return
    const maxCount = Math.min(available.length, 4)
    const count = Math.floor(2 + Math.random() * (maxCount - 1))
    const shuffled = [...available].sort(() => Math.random() - 0.5)
    const picked = shuffled.slice(0, count)
    this.meetingAgents = picked
    this.meetingTimer = 20 + Math.random() * 15
    this.meetingBubbleIdx = 0
    this.meetingBubbleTimer = 0
    picked.forEach((key, i) => {
      const behavior = this.agentBehavior.get(key)!
      const pet = this.petMeshes.get(key)
      const parts = pet ? this.humanParts.get(key) : undefined
      behavior.meetingChairIdx = i
      const chair = MEETING_CHAIRS[i]
      behavior.target = new THREE.Vector3(chair.pos[0], chair.pos[1], chair.pos[2])
      behavior.walkElapsed = 0
      if (behavior.mode === 'idle_standing' || behavior.mode === 'walking') {
        // Already standing — go directly to meeting
        behavior.mode = 'walking_to_meeting'
        this.requestPath(key, chair.pos[0], chair.pos[2])
      } else {
        // Sitting at desk — stand up first
        behavior.mode = 'stand_up'
        behavior.animProgress = 0
      }
    })
    this.needsRender = true
  }

  async changePet(agentKey: string, newAnimal: string) {
    const pos = AGENT_POSITIONS[agentKey]
    const cfg = AGENT_3D_CONFIGS[agentKey]
    if (!pos || !cfg) return
    cfg.animal = newAnimal
    if (!isHumanMode(newAnimal)) { cfg.petModel = PET_MODELS[newAnimal as keyof typeof PET_MODELS] }
    const oldPet = this.petMeshes.get(agentKey)
    if (oldPet) { this.scene.remove(oldPet); this.petMeshes.delete(agentKey) }
    const isHuman = isHumanMode(newAnimal)
    let pet: THREE.Group
    if (isHuman) {
      const parts = createBlockHuman({ color: cfg.color }); pet = parts.root; this.humanParts.set(agentKey, parts)
    } else { pet = await loadCached(PET_MODELS[newAnimal as keyof typeof PET_MODELS]) }
    const petY = isHuman ? SIT_BODY_Y : pos.petPos[1]
    pet.position.set(pos.petPos[0], petY, pos.petPos[2])
    pet.rotation.set(...pos.petRot)
    const s = isHuman ? 1.0 : cfg.scale; pet.scale.set(s, s, s)
    pet.traverse((c) => { if (c instanceof THREE.Mesh) { c.castShadow = true; c.receiveShadow = true } })
    this.scene.add(pet); this.petMeshes.set(agentKey, pet); this.needsRender = true
  }

  dispose() {
    cancelAnimationFrame(this.animFrameId)
    this.renderer.dispose(); this.controls.dispose()
    this.container.removeEventListener('pointerdown', this.onPointerDown)
    // Clean up debug visualization
    if (this.debugGroup) { this.scene.remove(this.debugGroup) }
    if (this.navGridDebugGroup) { this.scene.remove(this.navGridDebugGroup) }
    physicsWorld.dispose()
    modelCache.clear()
  }

  // ═══════════════════════════════════════════════
  //  A* Pathfinding Integration
  // ═══════════════════════════════════════════════

  /**
   * Collect all other agents' current leisure walk targets.
   * Used to avoid sending multiple agents to the same spot.
   * Only includes targets of agents in walking-related modes.
   */
  private getOtherAgentTargets(excludeKey: string): { x: number; z: number }[] {
    const targets: { x: number; z: number }[] = []
    for (const k of AGENT_ORDER) {
      if (k === excludeKey) continue
      const b = this.agentBehavior.get(k)
      if (!b) continue
      // Only exclude targets of agents actively walking to leisure spots
      if (b.mode === 'walking' || b.mode === 'idle_standing' || b.mode === 'exiting') {
        targets.push({ x: b.target.x, z: b.target.z })
      }
    }
    return targets
  }

  /**
   * Request an A* path from the agent's current position to the given target.
   * Stores the result in the agent's behavior state.
   * If navGrid is not ready or no path is found, clears pathNodes (fallback to straight line).
   */
  private requestPath(key: string, targetX: number, targetZ: number): void {
    const behavior = this.agentBehavior.get(key)
    const pet = this.petMeshes.get(key)
    if (!behavior || !pet || !this.navGrid) {
      if (behavior) { behavior.pathNodes = null; behavior.pathIndex = 0 }
      return
    }

    // Collect other agents' positions as dynamic obstacles (only nearby ones)
    const dynamicObs: { x: number; z: number }[] = []
    for (const k of AGENT_ORDER) {
      if (k === key) continue
      const m = this.petMeshes.get(k)
      if (m) {
        const dx = m.position.x - pet.position.x
        const dz = m.position.z - pet.position.z
        if (Math.sqrt(dx * dx + dz * dz) < 2.0) {
          dynamicObs.push({ x: m.position.x, z: m.position.z })
        }
      }
    }

    // Try with dynamic obstacles first; fallback to without if pathfinding fails
    let path = dynamicObs.length > 0
      ? findPath(this.navGrid, pet.position.x, pet.position.z, targetX, targetZ, dynamicObs)
      : []
    if (path.length === 0) {
      path = findPath(this.navGrid, pet.position.x, pet.position.z, targetX, targetZ)
    }
    if (path.length > 0) {
      behavior.pathNodes = path
      behavior.pathIndex = 0
      console.log(`[PATH] ${key} found ${path.length} waypoints from (${pet.position.x.toFixed(2)}, ${pet.position.z.toFixed(2)}) to (${targetX.toFixed(2)}, ${targetZ.toFixed(2)})`)
    } else {
      // No path found — fallback to straight-line movement
      behavior.pathNodes = null
      behavior.pathIndex = 0
      console.warn(`[PATH] ${key} NO PATH from (${pet.position.x.toFixed(2)}, ${pet.position.z.toFixed(2)}) to (${targetX.toFixed(2)}, ${targetZ.toFixed(2)})`)
    }
  }

  /**
   * Get the current movement target for an agent:
   * - If pathNodes exists and has waypoints, return the current waypoint
   * - Otherwise return the final target
   */
  private getCurrentPathTarget(behavior: AgentBehavior): { x: number; z: number } {
    if (behavior.pathNodes && behavior.pathNodes.length > 0) {
      const idx = behavior.pathIndex ?? 0
      if (idx < behavior.pathNodes.length) {
        return { x: behavior.pathNodes[idx].x, z: behavior.pathNodes[idx].z }
      }
    }
    return { x: behavior.target.x, z: behavior.target.z }
  }

  /**
   * Advance to next waypoint if close enough to current one.
   * Returns true if the agent has reached the final path point.
   */
  private advancePath(behavior: AgentBehavior, petX: number, petZ: number, arrivalDist: number): boolean {
    if (!behavior.pathNodes || behavior.pathNodes.length === 0) {
      // No path — check direct distance to target
      const dx = behavior.target.x - petX
      const dz = behavior.target.z - petZ
      return Math.sqrt(dx * dx + dz * dz) < arrivalDist
    }

    const idx = behavior.pathIndex ?? 0
    const node = behavior.pathNodes[idx]
    if (node) {
      const dx = node.x - petX
      const dz = node.z - petZ
      if (Math.sqrt(dx * dx + dz * dz) < arrivalDist) {
        // Reached current waypoint — advance
        const nextIdx = idx + 1
        if (nextIdx >= behavior.pathNodes.length) {
          // Reached final waypoint
          return true
        }
        behavior.pathIndex = nextIdx
      }
    }
    return false
  }

  // ═══════════════════════════════════════════════
  //  Debug Visualization (toggle with D key)
  // ═══════════════════════════════════════════════

  private toggleDebugView(): void {
    if (this.debugVisible) {
      // Hide
      if (this.debugGroup) this.debugGroup.visible = false
      if (this.navGridDebugGroup) this.navGridDebugGroup.visible = false
      this.debugVisible = false
      this.needsRender = true
      return
    }

    // First time: build debug visualization
    if (!this.debugGroup) {
      this.buildDebugVisualization()
    }

    // Show
    if (this.debugGroup) this.debugGroup.visible = true
    if (this.navGridDebugGroup) this.navGridDebugGroup.visible = true
    this.debugVisible = true
    this.needsRender = true
  }

  private buildDebugVisualization(): void {
    this.debugGroup = new THREE.Group()
    this.debugGroup.name = 'CollisionDebug'
    this.scene.add(this.debugGroup)

    // ── Static obstacle visualization ──
    for (const obs of OBSTACLES) {
      if (obs.r !== undefined) {
        // Circle obstacle: ring outline + translucent fill
        const geometry = new THREE.RingGeometry(obs.r - 0.02, obs.r, 32)
        const material = new THREE.MeshBasicMaterial({
          color: 0xff0000, side: THREE.DoubleSide, transparent: true, opacity: 0.6,
        })
        const mesh = new THREE.Mesh(geometry, material)
        mesh.rotation.x = -Math.PI / 2
        mesh.position.set(obs.x, 0.01, obs.z)
        this.debugGroup.add(mesh)

        // Translucent fill
        const fill = new THREE.Mesh(
          new THREE.CircleGeometry(obs.r, 32),
          new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.15, side: THREE.DoubleSide }),
        )
        fill.rotation.x = -Math.PI / 2
        fill.position.set(obs.x, 0.01, obs.z)
        this.debugGroup.add(fill)
      } else if (obs.hw !== undefined && obs.hd !== undefined) {
        const width = obs.hw * 2
        const depth = obs.hd * 2
        const cr = obs.cr ?? 0

        if (cr > 0) {
          // Rounded rectangle obstacle: draw using THREE.Shape with rounded corners
          const shape = new THREE.Shape()
          const hw = obs.hw
          const hd = obs.hd
          // Draw rounded rectangle path (start from top-left arc end, go clockwise in 2D)
          shape.moveTo(-hw + cr, -hd)
          shape.lineTo(hw - cr, -hd)
          shape.quadraticCurveTo(hw, -hd, hw, -hd + cr)
          shape.lineTo(hw, hd - cr)
          shape.quadraticCurveTo(hw, hd, hw - cr, hd)
          shape.lineTo(-hw + cr, hd)
          shape.quadraticCurveTo(-hw, hd, -hw, hd - cr)
          shape.lineTo(-hw, -hd + cr)
          shape.quadraticCurveTo(-hw, -hd, -hw + cr, -hd)

          const fillGeo = new THREE.ShapeGeometry(shape)
          const fill = new THREE.Mesh(
            fillGeo,
            new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.15, side: THREE.DoubleSide }),
          )
          fill.rotation.x = -Math.PI / 2
          fill.position.set(obs.x, 0.01, obs.z)
          this.debugGroup.add(fill)

          // Outline using Line from shape points
          const points = shape.getPoints(4)
          const lineGeo = new THREE.BufferGeometry().setFromPoints(
            points.map(p => new THREE.Vector3(p.x, 0, p.y)),
          )
          const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xff0000 }))
          line.position.set(obs.x, 0.01, obs.z)
          this.debugGroup.add(line)
        } else {
          // Plain rectangle obstacle: edges outline + translucent fill
          const edges = new THREE.EdgesGeometry(new THREE.PlaneGeometry(width, depth))
          const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xff0000 }))
          line.rotation.x = -Math.PI / 2
          line.position.set(obs.x, 0.01, obs.z)
          this.debugGroup.add(line)

          const fill = new THREE.Mesh(
            new THREE.PlaneGeometry(width, depth),
            new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.15, side: THREE.DoubleSide }),
          )
          fill.rotation.x = -Math.PI / 2
          fill.position.set(obs.x, 0.01, obs.z)
          this.debugGroup.add(fill)
        }
      }
    }

    // ── Inflated obstacle outlines (NavGrid blocking zone) ──
    // Shows NAV_INFLATION expansion (AGENT_RADIUS + 0.12 = 0.30m) as orange outlines
    const NAV_INFL_DEBUG = AGENT_RADIUS + 0.12  // must match pathfinding.ts NAV_INFLATION
    for (const obs of OBSTACLES) {
      if (obs.r !== undefined) {
        const inflatedR = obs.r + NAV_INFL_DEBUG
        const ringGeo = new THREE.RingGeometry(inflatedR - 0.02, inflatedR, 32)
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xff8800, side: THREE.DoubleSide, transparent: true, opacity: 0.5,
        })
        const ring = new THREE.Mesh(ringGeo, ringMat)
        ring.rotation.x = -Math.PI / 2
        ring.position.set(obs.x, 0.015, obs.z)
        this.debugGroup.add(ring)
      } else if (obs.hw !== undefined && obs.hd !== undefined) {
        const hw = obs.hw + NAV_INFL_DEBUG
        const hd = obs.hd + NAV_INFL_DEBUG
        const points = [
          new THREE.Vector3(-hw, 0, -hd),
          new THREE.Vector3(hw, 0, -hd),
          new THREE.Vector3(hw, 0, hd),
          new THREE.Vector3(-hw, 0, hd),
          new THREE.Vector3(-hw, 0, -hd),
        ]
        const lineGeo = new THREE.BufferGeometry().setFromPoints(points)
        const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0xff8800 }))
        line.position.set(obs.x, 0.015, obs.z)
        this.debugGroup.add(line)
      }
    }

    // ── Boundary clamp lines ──
    // resolveCollision boundary clamp (yellow)
    const CLAMP_MIN_X = -7.58 + AGENT_RADIUS
    const CLAMP_MAX_X = 7.58 - AGENT_RADIUS
    const CLAMP_MIN_Z = -5.05 + AGENT_RADIUS
    const CLAMP_MAX_Z = 5.0 - AGENT_RADIUS
    const clampPoints = [
      new THREE.Vector3(CLAMP_MIN_X, 0.03, CLAMP_MIN_Z),
      new THREE.Vector3(CLAMP_MAX_X, 0.03, CLAMP_MIN_Z),
      new THREE.Vector3(CLAMP_MAX_X, 0.03, CLAMP_MAX_Z),
      new THREE.Vector3(CLAMP_MIN_X, 0.03, CLAMP_MAX_Z),
      new THREE.Vector3(CLAMP_MIN_X, 0.03, CLAMP_MIN_Z),
    ]
    const clampGeo = new THREE.BufferGeometry().setFromPoints(clampPoints)
    this.debugGroup.add(new THREE.Line(clampGeo, new THREE.LineBasicMaterial({ color: 0xffff00 })))

    // NavGrid walkable boundary (cyan)
    const GRID_WALK_MIN_X = -7.5 + NAV_INFL_DEBUG
    const GRID_WALK_MAX_X = 7.5 - NAV_INFL_DEBUG
    const GRID_WALK_MIN_Z = -4.5 + NAV_INFL_DEBUG
    const GRID_WALK_MAX_Z = 5.0 - NAV_INFL_DEBUG
    const gridWalkPoints = [
      new THREE.Vector3(GRID_WALK_MIN_X, 0.03, GRID_WALK_MIN_Z),
      new THREE.Vector3(GRID_WALK_MAX_X, 0.03, GRID_WALK_MIN_Z),
      new THREE.Vector3(GRID_WALK_MAX_X, 0.03, GRID_WALK_MAX_Z),
      new THREE.Vector3(GRID_WALK_MIN_X, 0.03, GRID_WALK_MAX_Z),
      new THREE.Vector3(GRID_WALK_MIN_X, 0.03, GRID_WALK_MIN_Z),
    ]
    const gridWalkGeo = new THREE.BufferGeometry().setFromPoints(gridWalkPoints)
    this.debugGroup.add(new THREE.Line(gridWalkGeo, new THREE.LineBasicMaterial({ color: 0x00ffff })))

    // ── Coordinate axes ──
    // X axis (red) from -8 to +8
    const xAxisGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-8, 0.02, 0),
      new THREE.Vector3(8, 0.02, 0),
    ])
    this.debugGroup.add(new THREE.Line(xAxisGeo, new THREE.LineBasicMaterial({ color: 0xff0000 })))

    // Z axis (blue) from -6 to +6
    const zAxisGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.02, -6),
      new THREE.Vector3(0, 0.02, 6),
    ])
    this.debugGroup.add(new THREE.Line(zAxisGeo, new THREE.LineBasicMaterial({ color: 0x0088ff })))

    // ── Axis direction labels (Canvas + Sprite) ──
    const makeAxisLabel = (text: string, color: string): THREE.Sprite => {
      const canvas = document.createElement('canvas')
      canvas.width = 64; canvas.height = 32
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = color
      ctx.font = 'bold 24px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, 32, 16)
      const tex = new THREE.CanvasTexture(canvas)
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
      const sprite = new THREE.Sprite(mat)
      sprite.scale.set(0.5, 0.25, 1)
      return sprite
    }

    const labelPosX = makeAxisLabel('+X', '#ff0000')
    labelPosX.position.set(8.3, 0.1, 0)
    this.debugGroup.add(labelPosX)

    const labelNegX = makeAxisLabel('-X', '#ff0000')
    labelNegX.position.set(-8.3, 0.1, 0)
    this.debugGroup.add(labelNegX)

    const labelPosZ = makeAxisLabel('+Z', '#0088ff')
    labelPosZ.position.set(0, 0.1, 6.3)
    this.debugGroup.add(labelPosZ)

    const labelNegZ = makeAxisLabel('-Z', '#0088ff')
    labelNegZ.position.set(0, 0.1, -6.3)
    this.debugGroup.add(labelNegZ)

    // ── Agent collision circles (green) ──
    for (const key of AGENT_ORDER) {
      const pet = this.petMeshes.get(key)
      if (!pet) continue
      const circle = new THREE.Mesh(
        new THREE.RingGeometry(AGENT_RADIUS - 0.02, AGENT_RADIUS, 32),
        new THREE.MeshBasicMaterial({ color: 0x00ff00, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }),
      )
      circle.rotation.x = -Math.PI / 2
      circle.position.set(pet.position.x, 0.02, pet.position.z)
      this.debugGroup.add(circle)
      this.agentDebugCircles.set(key, circle)
    }

    // ── Agent path lines (blue) ──
    const pathMaterial = new THREE.LineBasicMaterial({ color: 0x0088ff, transparent: true, opacity: 0.7 })
    for (const key of AGENT_ORDER) {
      const behavior = this.agentBehavior.get(key)
      const pet = this.petMeshes.get(key)
      if (!behavior || !pet) continue
      // Create an empty line; will be updated in animate loop
      const geometry = new THREE.BufferGeometry()
      const positions = new Float32Array(0)
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      const line = new THREE.Line(geometry, pathMaterial)
      this.debugGroup.add(line)
      this.agentDebugPaths.set(key, line)
    }

    // ── NavGrid visualization ──
    if (this.navGrid) {
      this.navGridDebugGroup = debugDrawGrid(this.navGrid, this.scene)
      // Initially hidden if debug is off
    }

    this.debugGroup.visible = false
    if (this.navGridDebugGroup) this.navGridDebugGroup.visible = false
  }

  private updateDebugVisualization(): void {
    if (!this.debugVisible) return

    // Update agent collision circle positions
    for (const [key, circle] of this.agentDebugCircles) {
      const pet = this.petMeshes.get(key)
      if (pet) {
        circle.position.set(pet.position.x, 0.02, pet.position.z)
      }
    }

    // Update agent path lines
    for (const [key, line] of this.agentDebugPaths) {
      const behavior = this.agentBehavior.get(key)
      const pet = this.petMeshes.get(key)
      if (!behavior || !pet) continue

      const pathNodes = behavior.pathNodes
      if (pathNodes && pathNodes.length > 1) {
        const idx = behavior.pathIndex ?? 0
        // Build line from current position through remaining waypoints
        const points: THREE.Vector3[] = [
          new THREE.Vector3(pet.position.x, 0.03, pet.position.z),
        ]
        for (let i = idx; i < pathNodes.length; i++) {
          points.push(new THREE.Vector3(pathNodes[i].x, 0.03, pathNodes[i].z))
        }
        const geometry = new THREE.BufferGeometry().setFromPoints(points)
        line.geometry.dispose()
        line.geometry = geometry
      } else {
        // No path: clear the line
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3))
        line.geometry.dispose()
        line.geometry = geometry
      }
    }
  }

  // ═══════════════════════════════════════════════
  //  Collision Scan Visualization (toggle with G key)
  // ═══════════════════════════════════════════════

  private toggleCollisionScan(): void {
    if (this.collisionScanGroup) {
      // Toggle visibility
      this.collisionScanGroup.visible = !this.collisionScanGroup.visible
      this.needsRender = true
      return
    }
    this.buildCollisionScanVisualization()
  }

  private buildCollisionScanVisualization(): void {
    if (!this.navGrid) return

    const group = new THREE.Group()
    group.name = 'CollisionScan'
    this.collisionScanGroup = group
    this.scene.add(group)

    const grid = this.navGrid
    const SCAN_STEP = 0.25  // match NavGrid cell size
    const agentR = AGENT_RADIUS

    // Counters for summary
    let matchWalk = 0, matchBlock = 0, navOkCollBlock = 0, navBlockCollOk = 0

    // BFS reachability on NavGrid from center open area (0, 1.0)
    const reachable = new Uint8Array(grid.width * grid.height)
    const startCell = worldToGrid(0, 1.0, grid)
    const queue: { col: number; row: number }[] = []
    if (isWalkable(startCell.col, startCell.row, grid)) {
      queue.push(startCell)
      reachable[startCell.row * grid.width + startCell.col] = 1
    }
    const bfsDirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]
    while (queue.length > 0) {
      const { col, row } = queue.shift()!
      for (const [dc, dr] of bfsDirs) {
        const nc = col + dc, nr = row + dr
        if (nc < 0 || nc >= grid.width || nr < 0 || nr >= grid.height) continue
        const idx = nr * grid.width + nc
        if (reachable[idx]) continue
        if (!isWalkable(nc, nr, grid)) continue
        // Diagonal: check corner cutting
        if (dc !== 0 && dr !== 0) {
          if (!isWalkable(col + dc, row, grid) || !isWalkable(col, row + dr, grid)) continue
        }
        reachable[idx] = 1
        queue.push({ col: nc, row: nr })
      }
    }

    // Shared geometries
    const geo = new THREE.PlaneGeometry(SCAN_STEP * 0.8, SCAN_STEP * 0.8)

    // Materials for different categories
    const matMatchWalk = new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.08 })
    const matMatchBlock = new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.12 })
    // Orange: NavGrid says walkable but collision blocks — INVISIBLE WALL
    const matNavOkCollBlock = new THREE.MeshBasicMaterial({ color: 0xff6600, transparent: true, opacity: 0.5 })
    // Cyan: NavGrid says blocked but collision allows — over-avoidance
    const matNavBlockCollOk = new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.5 })
    // Purple: NavGrid walkable + collision ok but unreachable from origin
    const matUnreachable = new THREE.MeshBasicMaterial({ color: 0xff00ff, transparent: true, opacity: 0.4 })

    let unreachableCount = 0

    for (let row = 0; row < grid.height; row++) {
      for (let col = 0; col < grid.width; col++) {
        const { x, z } = gridToWorld(col, row, grid)
        const navOk = isWalkable(col, row, grid)
        const collOk = !isColliding(x, z, agentR, OBSTACLES)

        if (navOk && collOk) {
          matchWalk++
          // Check reachability
          if (!reachable[row * grid.width + col]) {
            // Walkable but unreachable — draw purple
            unreachableCount++
            const mesh = new THREE.Mesh(geo, matUnreachable)
            mesh.position.set(x, 0.03, z)
            mesh.rotation.x = -Math.PI / 2
            group.add(mesh)
          }
        } else if (!navOk && !collOk) {
          matchBlock++
        } else if (navOk && !collOk) {
          // INVISIBLE WALL: NavGrid says walkable but collision blocks
          navOkCollBlock++
          const mesh = new THREE.Mesh(geo, matNavOkCollBlock)
          mesh.position.set(x, 0.03, z)
          mesh.rotation.x = -Math.PI / 2
          group.add(mesh)
        } else {
          // OVER-AVOIDANCE: NavGrid says blocked but collision allows
          navBlockCollOk++
          const mesh = new THREE.Mesh(geo, matNavBlockCollOk)
          mesh.position.set(x, 0.03, z)
          mesh.rotation.x = -Math.PI / 2
          group.add(mesh)
        }
      }
    }

    console.log(`[SCAN] NavGrid: ${grid.width}x${grid.height} = ${grid.width * grid.height} cells`)
    console.log(`[SCAN] Match walkable: ${matchWalk} | Match blocked: ${matchBlock}`)
    console.log(`[SCAN] INVISIBLE WALLS (nav=ok coll=block): ${navOkCollBlock}`)
    console.log(`[SCAN] OVER-AVOIDANCE (nav=block coll=ok): ${navBlockCollOk}`)
    console.log(`[SCAN] UNREACHABLE (walkable but no path from origin): ${unreachableCount}`)

    this.needsRender = true
  }

  // ═══════════════════════════════════════════════
  //  Animation Loop
  // ═══════════════════════════════════════════════

  private animate = () => {
    this.animFrameId = requestAnimationFrame(this.animate)

    const dt = Math.min(this.clock.getDelta(), 0.05)

    // Position snapshot for stuck detection (every 120 frames)
    if (!this._posSnapshots) this._posSnapshots = {}
    if (!this._frameCount) this._frameCount = 0
    this._frameCount++
    if (this._frameCount % 120 === 0) {
      for (const k of AGENT_ORDER) {
        const m = this.petMeshes.get(k)
        if (m) this._posSnapshots[k] = { x: m.position.x, z: m.position.z, t: Date.now() }
      }
      ;(window as any).__posSnap = this._posSnapshots
    }

    let animating = false

    // ── Walk animation helper ──
    const animateWalk = (pet: THREE.Group, parts: BlockHumanParts | undefined, walkPhase: number) => {
      const s = Math.sin(walkPhase)
      const t = (s + 1) * 0.5
      pet.position.y = STAND_Y + Math.abs(s) * 0.012
      if (parts) {
        parts.leftLegGroup.rotation.x = lerp(WR_LL_X, WL_LL_X, t)
        parts.rightLegGroup.rotation.x = lerp(WR_RL_X, WL_RL_X, t)
        parts.leftKneeGroup.rotation.x = lerp(WR_LK_X, WL_LK_X, t)
        parts.rightKneeGroup.rotation.x = lerp(WR_RK_X, WL_RK_X, t)
        parts.leftArmGroup.rotation.set(lerp(WR_LA_X, WL_LA_X, t), 0, lerp(WR_LA_Z, WL_LA_Z, t))
        parts.rightArmGroup.rotation.set(lerp(WR_RA_X, WL_RA_X, t), 0, lerp(WR_RA_Z, WL_RA_Z, t))
        parts.leftForearmGroup.rotation.set(lerp(WR_LF_X, WL_LF_X, t), 0, lerp(WR_LF_Z, WL_LF_Z, t))
        parts.rightForearmGroup.rotation.set(lerp(WR_RF_X, WL_RF_X, t), 0, lerp(WR_RF_Z, WL_RF_Z, t))
        pet.rotation.z = lerp(WR_BODY_Z, WL_BODY_Z, t)
      }
    }

    /**
     * moveWithPhysics: Three-phase collision resolution
     *
     * Phase A: Binary-search sweep along movement direction
     * Phase B: Wall sliding (try each axis independently)
     * Phase C: Agent-agent avoidance (symmetric push-apart)
     */
    const AGENT_COLLISION_RADIUS = AGENT_RADIUS
    const moveWithPhysics = (
      agentKey: string,
      behavior: AgentBehavior,
      oldX: number, oldZ: number,
      dirX: number, dirZ: number,
      step: number,
    ): [number, number] => {
      const targetX = oldX + dirX * step
      const targetZ = oldZ + dirZ * step

      // Collect other agents' current positions with keys for avoidance
      const otherPositions: { x: number; z: number; key: string }[] = []
      for (const k of AGENT_ORDER) {
        if (k === agentKey) continue
        const m = this.petMeshes.get(k)
        if (m) otherPositions.push({ x: m.position.x, z: m.position.z, key: k })
      }

      const result = resolveCollision(
        oldX, oldZ, targetX, targetZ, AGENT_COLLISION_RADIUS,
        otherPositions, agentKey,
        behavior.mode, behavior.yieldCount ?? 0,
      )
      return [result.x, result.z]
    }

    /**
     * Smoothly rotate the agent to face the movement target direction.
     * Uses angular lerp (slerp-like) to avoid jitter from collision-induced
     * displacement direction changes. The target angle is computed from the
     * agent's current position to the next waypoint or final target, NOT from
     * the actual displacement (which may differ due to wall sliding).
     */
    const rotateTowards = (pet: THREE.Group, targetX: number, targetZ: number, dt: number) => {
      const targetAngle = Math.atan2(targetX - pet.position.x, targetZ - pet.position.z)
      const diff = targetAngle - pet.rotation.y
      // Wrap angle difference to [-PI, PI]
      const wrapped = Math.atan2(Math.sin(diff), Math.cos(diff))
      pet.rotation.y += wrapped * Math.min(1, dt * 6)
    }

    /**
     * Stuck detection: if the agent barely moved, accumulate stuckTimer.
     * If stuckTimer exceeds 1.5s, trigger repath or fallback behavior.
     * Returns true if a repath was triggered.
     */
    const checkStuck = (key: string, behavior: AgentBehavior, oldX: number, oldZ: number, newX: number, newZ: number, dt: number): boolean => {
      // Compute effective displacement: component along target direction
      const targetX = behavior.target.x
      const targetZ = behavior.target.z
      const toTargetDx = targetX - oldX
      const toTargetDz = targetZ - oldZ
      const toTargetDist = Math.sqrt(toTargetDx * toTargetDx + toTargetDz * toTargetDz)

      let effectiveDisp: number
      if (toTargetDist > 0.01) {
        // Project displacement onto target direction
        const ndx = toTargetDx / toTargetDist
        const ndz = toTargetDz / toTargetDist
        const dispX = newX - oldX
        const dispZ = newZ - oldZ
        effectiveDisp = dispX * ndx + dispZ * ndz
      } else {
        // Very close to target — use raw displacement
        effectiveDisp = Math.sqrt((newX - oldX) ** 2 + (newZ - oldZ) ** 2)
      }

      if (effectiveDisp < 0.002) {
        behavior.stuckTimer = (behavior.stuckTimer ?? 0) + dt
        behavior.totalStuckTime = (behavior.totalStuckTime ?? 0) + dt
        if (behavior.stuckTimer > 0.7) {
          behavior.stuckTimer = 0
          // Diagnostic: log stuck state for open-area debugging
          const pathLen = behavior.pathNodes?.length ?? 0
          const pIdx = behavior.pathIndex ?? 0
          const inCollision = isColliding(oldX, oldZ, AGENT_COLLISION_RADIUS, OBSTACLES)
          console.warn(`[STUCK] ${key} at (${oldX.toFixed(2)}, ${oldZ.toFixed(2)}) mode=${behavior.mode} target=(${behavior.target.x.toFixed(2)}, ${behavior.target.z.toFixed(2)}) path=[${pIdx}/${pathLen}] collision=${inCollision} disp=${effectiveDisp.toFixed(4)}`)
          return true
        }
      } else {
        behavior.stuckTimer = 0
        behavior.totalStuckTime = 0
      }
      return false
    }

    /**
     * Handle repath after stuck detection.
     * Tracks consecutive repath attempts; after 3 failures, falls back to
     * idle_standing for a cooldown before trying a new target.
     */
    const repathOrFallback = (key: string, behavior: AgentBehavior, targetX: number, targetZ: number, fallbackToIdle?: () => void) => {
      // Global stuck timeout: after 10s total stuck time, teleport to open area
      if ((behavior.totalStuckTime ?? 0) > 10) {
        behavior.totalStuckTime = 0
        behavior.repathCount = 0
        behavior.stuckTimer = 0
        const pet = this.petMeshes.get(key)
        if (pet) {
          pet.position.x = 0
          pet.position.z = 1.0
        }
        this.requestPath(key, targetX, targetZ)
        return
      }

      // Escape to a walkable position first
      const pet = this.petMeshes.get(key)
      if (pet) {
        const escaped = forceEscape(pet.position.x, pet.position.z, AGENT_COLLISION_RADIUS)
        if (escaped) {
          pet.position.x = escaped.x
          pet.position.z = escaped.z
        }
      }

      behavior.repathCount = (behavior.repathCount ?? 0) + 1
      console.warn(`[REPATH] ${key} count=${behavior.repathCount} pos=(${pet?.position.x.toFixed(2)}, ${pet?.position.z.toFixed(2)}) target=(${targetX.toFixed(2)}, ${targetZ.toFixed(2)})`)

      if (behavior.repathCount > 3) {
        // Too many failures — fall back to idle or pick a completely new target
        behavior.repathCount = 0
        behavior.stuckTimer = 0
        if (fallbackToIdle) {
          fallbackToIdle()
        } else {
          const pet2 = this.petMeshes.get(key)
          if (pet2) {
            const l = pickLeisureTarget(behavior, this.getOtherAgentTargets(key))
            behavior.target.copy(l.target)
            behavior.mode = 'walking'
            behavior.idleTimer = l.duration
            this.requestPath(key, l.target.x, l.target.z)
            behavior.walkElapsed = 0
          }
        }
        return
      }

      if (!pet) return

      // Smart detour: instead of random jitter, compute a perpendicular bypass point
      const curX = pet.position.x
      const curZ = pet.position.z
      const dx = targetX - curX
      const dz = targetZ - curZ
      const dist = Math.sqrt(dx * dx + dz * dz)

      if (dist > 0.1) {
        const ndx = dx / dist
        const ndz = dz / dist

        // Two perpendicular directions
        const perp1x = -ndz
        const perp1z = ndx
        const perp2x = ndz
        const perp2z = -ndx

        // Try both perpendicular directions, pick the one that's more walkable
        const detourDist = 1.5 + behavior.repathCount * 0.5  // increase distance with each retry
        const detour1x = curX + perp1x * detourDist
        const detour1z = curZ + perp1z * detourDist
        const detour2x = curX + perp2x * detourDist
        const detour2z = curZ + perp2z * detourDist

        // Check which detour point is walkable and closer to the final target
        const walkable1 = !isColliding(detour1x, detour1z, AGENT_COLLISION_RADIUS, OBSTACLES)
        const walkable2 = !isColliding(detour2x, detour2z, AGENT_COLLISION_RADIUS, OBSTACLES)

        let detourX = 0, detourZ = 0
        if (walkable1 && walkable2) {
          // Both walkable — pick the one closer to target
          const d1 = Math.abs(detour1x - targetX) + Math.abs(detour1z - targetZ)
          const d2 = Math.abs(detour2x - targetX) + Math.abs(detour2z - targetZ)
          if (d1 < d2) { detourX = detour1x; detourZ = detour1z }
          else { detourX = detour2x; detourZ = detour2z }
        } else if (walkable1) {
          detourX = detour1x; detourZ = detour1z
        } else if (walkable2) {
          detourX = detour2x; detourZ = detour2z
        } else {
          // Neither perpendicular direction is walkable — search for a valid random point
          let found = false
          for (let attempt = 0; attempt < 8; attempt++) {
            const range = 2.0 + attempt * 0.5
            const rx = curX + (Math.random() - 0.5) * range
            const rz = curZ + (Math.random() - 0.5) * range
            const cx = Math.max(-6.5, Math.min(6.5, rx))
            const cz = Math.max(-4.8, Math.min(4.8, rz))
            if (!isColliding(cx, cz, AGENT_COLLISION_RADIUS, OBSTACLES)) {
              detourX = cx; detourZ = cz; found = true; break
            }
          }
          if (!found) {
            // Fallback: scene center open area
            detourX = 0; detourZ = 1.0
          }
        }

        // Clamp detour point within scene bounds
        detourX = Math.max(-6.5, Math.min(6.5, detourX))
        detourZ = Math.max(-4.8, Math.min(4.8, detourZ))

        // Path to detour point first — after reaching it, the normal walking logic
        // will path to the final target
        this.requestPath(key, detourX, detourZ)
      } else {
        // Already at target — random jitter
        const jx = targetX + (Math.random() - 0.5) * 1.0
        const jz = targetZ + (Math.random() - 0.5) * 1.0
        this.requestPath(key, jx, jz)
      }

      behavior.stuckTimer = 0
    }

    for (const key of AGENT_ORDER) {
      const pet = this.petMeshes.get(key)
      const behavior = this.agentBehavior.get(key)
      if (!pet || !behavior) continue
      const chair = behavior.chairMesh
      const parts = this.humanParts.get(key)

      switch (behavior.mode) {
        case 'idle_sitting': {
          behavior.idleTimer -= dt
          const phase = (this.bobPhases.get(key) ?? 0) + dt * 1.0; this.bobPhases.set(key, phase)
          pet.position.y = SIT_BODY_Y + Math.sin(phase) * 0.002
          if (parts) { parts.leftLegGroup.rotation.x = SIT_LEG_X; parts.rightLegGroup.rotation.x = SIT_LEG_X; parts.leftKneeGroup.rotation.x = SIT_KNEE_X; parts.rightKneeGroup.rotation.x = SIT_KNEE_X; parts.leftArmGroup.rotation.set(SIT_L_ARM_X, 0, SIT_L_ARM_Z); parts.rightArmGroup.rotation.set(SIT_R_ARM_X, 0, SIT_R_ARM_Z); parts.leftForearmGroup.rotation.set(SIT_L_FORE_X, 0, SIT_L_FORE_Z); parts.rightForearmGroup.rotation.set(SIT_R_FORE_X, 0, SIT_R_FORE_Z) }
          animating = true
          if (behavior.idleTimer <= 0) { behavior.mode = 'stand_up'; behavior.animProgress = 0 }
          break
        }
        case 'stand_up': {
          behavior.animProgress += dt / 0.25
          if (behavior.animProgress >= 1) {
            behavior.animProgress = 1
            // Check if this agent is being gathered for a meeting
            const meetingIdx = behavior.meetingChairIdx ?? -1
            if (meetingIdx >= 0 && this.meetingAgents.includes(key)) {
              const chair = MEETING_CHAIRS[meetingIdx]
              behavior.target = new THREE.Vector3(chair.pos[0], chair.pos[1], chair.pos[2])
              behavior.mode = 'walking_to_meeting'
              this.requestPath(key, chair.pos[0], chair.pos[2])
            } else {
              const ep = EXIT_POINTS[key]
              if (ep) {
                behavior.exitTarget = new THREE.Vector3(ep.x, STAND_Y, ep.z)
                behavior.target.set(ep.x, STAND_Y, ep.z)
                behavior.mode = 'exiting'
                this.requestPath(key, ep.x, ep.z)
              } else {
                const l = pickLeisureTarget(behavior, this.getOtherAgentTargets(key))
                behavior.target.copy(l.target)
                behavior.mode = 'walking'
                this.requestPath(key, l.target.x, l.target.z)
              }
            }
            behavior.walkElapsed = 0
            pet.position.y = STAND_Y; pet.rotation.z = 0
            if (parts) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
          } else {
            const t = behavior.animProgress; const legT = Math.min(1, t * 2.5); const bodyT = Math.max(0, (t - 0.3) / 0.7)
            pet.position.y = SIT_BODY_Y + (STAND_Y - SIT_BODY_Y) * bodyT
            if (chair) { const home = chairHomeFor(key); const back = chairBackFor(key); chair.position.x = home.x + (back.x - home.x) * t; chair.position.z = home.z + (back.z - home.z) * t }
            if (parts) { parts.leftLegGroup.rotation.x = lerp(SIT_LEG_X, 0, legT); parts.rightLegGroup.rotation.x = lerp(SIT_LEG_X, 0, legT); parts.leftKneeGroup.rotation.x = lerp(SIT_KNEE_X, 0, legT); parts.rightKneeGroup.rotation.x = lerp(SIT_KNEE_X, 0, legT); parts.leftArmGroup.rotation.x = lerp(SIT_L_ARM_X, 0, t); parts.rightArmGroup.rotation.x = lerp(SIT_R_ARM_X, 0, t); parts.leftArmGroup.rotation.z = lerp(SIT_L_ARM_Z, 0, t); parts.rightArmGroup.rotation.z = lerp(SIT_R_ARM_Z, 0, t); parts.leftForearmGroup.rotation.x = lerp(SIT_L_FORE_X, 0, t); parts.rightForearmGroup.rotation.x = lerp(SIT_R_FORE_X, 0, t); parts.leftForearmGroup.rotation.z = lerp(SIT_L_FORE_Z, 0, t); parts.rightForearmGroup.rotation.z = lerp(SIT_R_FORE_Z, 0, t) }
          }
          animating = true; break
        }
        case 'exiting': {
          // exiting: Agent walks from workstation (inside collision bodies) to EXIT_POINTS
          // NO collision detection — the whole point is to escape the dense collision area.
          // Once outside, switching to 'walking' mode re-enables collision detection.
          const exitPt = behavior.exitTarget
          if (exitPt) {
            behavior.walkElapsed = (behavior.walkElapsed ?? 0) + dt
            // Timeout: force transition if taking too long (e.g. path anomaly)
            if (behavior.walkElapsed > 60) {
              const l = pickLeisureTarget(behavior, this.getOtherAgentTargets(key)); behavior.target.copy(l.target); behavior.mode = 'walking'
              this.requestPath(key, l.target.x, l.target.z); behavior.walkElapsed = 0; break
            }
            const pt = this.getCurrentPathTarget(behavior)
            const dx = pt.x - pet.position.x; const dz = pt.z - pet.position.z; const dist = Math.sqrt(dx * dx + dz * dz)
            if (this.advancePath(behavior, pet.position.x, pet.position.z, 0.35)) {
              // Reached EXIT_POINT — now in open area, switch to walking with collision detection
              const l = pickLeisureTarget(behavior, this.getOtherAgentTargets(key)); behavior.target.copy(l.target); behavior.mode = 'walking'
              this.requestPath(key, l.target.x, l.target.z); behavior.walkElapsed = 0
            } else if (dist > 0.01) {
              // Direct movement without collision detection
              const speed = behavior.walkSpeed * dt; const step = Math.min(speed, dist)
              const newX = pet.position.x + (dx / dist) * step
              const newZ = pet.position.z + (dz / dist) * step
              // Agent-agent avoidance (skip static obstacles — agent is escaping collision zone)
              const otherPositions: { x: number; z: number; key: string }[] = []
              for (const k of AGENT_ORDER) {
                if (k === key) continue
                const m = this.petMeshes.get(k)
                if (m) otherPositions.push({ x: m.position.x, z: m.position.z, key: k })
              }
              const avoidResult = resolveCollision(newX, newZ, newX, newZ, AGENT_COLLISION_RADIUS, otherPositions, key)
              pet.position.x = avoidResult.x; pet.position.z = avoidResult.z
              // Rotate towards current path target
              rotateTowards(pet, pt.x, pt.z, dt)
              const walkPhase = (this.bobPhases.get(key) ?? 0) + dt * 22; this.bobPhases.set(key, walkPhase)
              animateWalk(pet, parts, walkPhase); animating = true
            }
          } else {
            const l = pickLeisureTarget(behavior, this.getOtherAgentTargets(key)); behavior.target.copy(l.target); behavior.mode = 'walking'
            this.requestPath(key, l.target.x, l.target.z); behavior.walkElapsed = 0
          }
          break
        }
        case 'walking': {
          behavior.walkElapsed = (behavior.walkElapsed ?? 0) + dt
          // Timeout: force new target if walking too long
          if (behavior.walkElapsed > 60) {
            const l = pickLeisureTarget(behavior, this.getOtherAgentTargets(key)); behavior.target.copy(l.target)
            this.requestPath(key, l.target.x, l.target.z); behavior.walkElapsed = 0; break
          }
          const pt = this.getCurrentPathTarget(behavior)
          const dx = pt.x - pet.position.x; const dz = pt.z - pet.position.z; const dist = Math.sqrt(dx * dx + dz * dz)
          if (this.advancePath(behavior, pet.position.x, pet.position.z, 0.35)) {
            // Reached final destination
            behavior.mode = 'idle_standing'
            const zone = behavior.wanderZone; const [min, max] = zone ? zone.duration : [3, 7]
            behavior.idleTimer = min + Math.random() * (max - min)
            behavior.pathNodes = null; behavior.pathIndex = 0; behavior.walkElapsed = 0
            pet.position.y = STAND_Y; pet.rotation.z = 0
            if (parts) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
          } else if (dist > 0.01) {
            const speed = behavior.walkSpeed * dt; const step = Math.min(speed, dist)
            const oldX = pet.position.x, oldZ = pet.position.z
            const [newX, newZ] = moveWithPhysics(key, behavior, oldX, oldZ, dx / dist, dz / dist, step)
            pet.position.x = newX; pet.position.z = newZ
            // Rotate towards current path target (not based on displacement)
            rotateTowards(pet, pt.x, pt.z, dt)
            // Update yield count
            if (behavior.yieldCount === undefined) behavior.yieldCount = 0
            const movedDx = newX - oldX
            const movedDz = newZ - oldZ
            const movedDist = Math.sqrt(movedDx * movedDx + movedDz * movedDz)
            if (movedDist > 0.02) {
              // Successfully moved — check if movement direction deviated significantly
              const movedDirX = movedDx / movedDist
              const movedDirZ = movedDz / movedDist
              const dot = movedDirX * dx / dist + movedDirZ * dz / dist
              if (dot < 0.5 && Math.abs(step) > 0.01) {
                // Movement direction deviated significantly — likely yielding
                behavior.yieldCount++
              }
              // Reset yield count after moving a decent distance in target direction
              if (movedDist > 0.1 && dot > 0.8) {
                behavior.yieldCount = 0
              }
            }
            // Stuck detection — repath only when stuck
            if (checkStuck(key, behavior, oldX, oldZ, newX, newZ, dt)) {
              repathOrFallback(key, behavior, behavior.target.x, behavior.target.z)
            }
            const walkPhase = (this.bobPhases.get(key) ?? 0) + dt * 22; this.bobPhases.set(key, walkPhase)
            animateWalk(pet, parts, walkPhase); animating = true
          }
          break
        }
        case 'idle_standing': {
          behavior.idleTimer -= dt; pet.position.y = STAND_Y
          // Passive avoidance: step aside if another agent is too close
          {
            const otherPositions: { x: number; z: number; key: string }[] = []
            for (const k of AGENT_ORDER) {
              if (k === key) continue
              const m = this.petMeshes.get(k)
              if (m) otherPositions.push({ x: m.position.x, z: m.position.z, key: k })
            }
            const avoidResult = resolveCollision(pet.position.x, pet.position.z, pet.position.x, pet.position.z, AGENT_COLLISION_RADIUS, otherPositions, key)
            if (Math.abs(avoidResult.x - pet.position.x) > 0.005 || Math.abs(avoidResult.z - pet.position.z) > 0.005) {
              pet.position.x += (avoidResult.x - pet.position.x) * Math.min(1, dt * 4)
              pet.position.z += (avoidResult.z - pet.position.z) * Math.min(1, dt * 4)
              rotateTowards(pet, avoidResult.x, avoidResult.z, dt)
              const walkPhase = (this.bobPhases.get(key) ?? 0) + dt * 22; this.bobPhases.set(key, walkPhase)
              animateWalk(pet, parts, walkPhase); animating = true
            }
          }
          const phase = (this.bobPhases.get(key) ?? 0) + dt * 0.5; this.bobPhases.set(key, phase)
          pet.rotation.y += Math.sin(phase) * 0.002
          if (parts && !animating) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
          animating = true
          if (behavior.idleTimer <= 0) {
            const l = pickLeisureTarget(behavior, this.getOtherAgentTargets(key)); behavior.target.copy(l.target); behavior.mode = 'walking'
            this.requestPath(key, l.target.x, l.target.z); behavior.walkElapsed = 0
          }
          break
        }
        case 'walking_home': {
          behavior.walkElapsed = (behavior.walkElapsed ?? 0) + dt
          const ep = EXIT_POINTS[key]
          const walkTarget = ep ? { x: ep.x, z: ep.z } : { x: behavior.homePos.x, z: behavior.homePos.z }
          // Direct distance check: close enough to target → entering
          const homeDx = walkTarget.x - pet.position.x
          const homeDz = walkTarget.z - pet.position.z
          const homeDist = Math.sqrt(homeDx * homeDx + homeDz * homeDz)
          if (homeDist < 0.5) {
            behavior.mode = 'entering'; this.requestPath(key, behavior.homePos.x, behavior.homePos.z)
            behavior.walkElapsed = 0; break
          }
          // Timeout: force entering if walking too long
          if (behavior.walkElapsed > 15) {
            behavior.mode = 'entering'; this.requestPath(key, behavior.homePos.x, behavior.homePos.z)
            behavior.walkElapsed = 0; break
          }
          const pt = this.getCurrentPathTarget(behavior)
          const dx = pt.x - pet.position.x; const dz = pt.z - pet.position.z; const dist = Math.sqrt(dx * dx + dz * dz)
          if (this.advancePath(behavior, pet.position.x, pet.position.z, 0.35)) {
            behavior.mode = 'entering'; this.requestPath(key, behavior.homePos.x, behavior.homePos.z)
            behavior.walkElapsed = 0
          } else if (dist > 0.01) {
            const speed = behavior.walkSpeed * dt; const step = Math.min(speed, dist)
            const oldX = pet.position.x, oldZ = pet.position.z
            const [newX, newZ] = moveWithPhysics(key, behavior, oldX, oldZ, dx / dist, dz / dist, step)
            pet.position.x = newX; pet.position.z = newZ
            // Rotate towards current path target (not based on displacement)
            rotateTowards(pet, pt.x, pt.z, dt)
            // Update yield count
            if (behavior.yieldCount === undefined) behavior.yieldCount = 0
            const movedDx = newX - oldX
            const movedDz = newZ - oldZ
            const movedDist = Math.sqrt(movedDx * movedDx + movedDz * movedDz)
            if (movedDist > 0.02) {
              const movedDirX = movedDx / movedDist
              const movedDirZ = movedDz / movedDist
              const dot = movedDirX * dx / dist + movedDirZ * dz / dist
              if (dot < 0.5 && Math.abs(step) > 0.01) {
                behavior.yieldCount++
              }
              if (movedDist > 0.1 && dot > 0.8) {
                behavior.yieldCount = 0
              }
            }
            // Stuck detection — repath only when stuck
            if (checkStuck(key, behavior, oldX, oldZ, newX, newZ, dt)) {
              repathOrFallback(key, behavior, walkTarget.x, walkTarget.z, () => {
                // walking_home fallback: force entering mode to get back to desk
                behavior.mode = 'entering'
                this.requestPath(key, behavior.homePos.x, behavior.homePos.z)
                behavior.walkElapsed = 0
              })
            }
            const walkPhase = (this.bobPhases.get(key) ?? 0) + dt * 22; this.bobPhases.set(key, walkPhase)
            animateWalk(pet, parts, walkPhase); animating = true
          }
          break
        }
        case 'entering': {
          // entering: Agent walks from EXIT_POINT (outside collision) back to homePos (inside workstation).
          // NO collision detection — the home position is surrounded by desk/chair collision bodies.
          // Agent needs to pass through those bodies to reach the sitting position.
          behavior.walkElapsed = (behavior.walkElapsed ?? 0) + dt
          // Timeout: force pull_chair if entering takes too long
          if (behavior.walkElapsed > 30) {
            pet.position.x = behavior.homePos.x; pet.position.z = behavior.homePos.z
            behavior.mode = 'pull_chair'; behavior.animProgress = 0; behavior.walkElapsed = 0
            const pos2 = AGENT_POSITIONS[key]; if (pos2) pet.rotation.set(...pos2.petRot)
            if (parts) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
            break
          }
          const pt = this.getCurrentPathTarget(behavior)
          const dx = pt.x - pet.position.x; const dz = pt.z - pet.position.z; const dist = Math.sqrt(dx * dx + dz * dz)
          if (this.advancePath(behavior, pet.position.x, pet.position.z, 0.35)) {
            behavior.mode = 'pull_chair'; behavior.animProgress = 0; behavior.walkElapsed = 0
            const pos2 = AGENT_POSITIONS[key]; if (pos2) pet.rotation.set(...pos2.petRot)
            if (parts) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
          } else if (dist > 0.01) {
            // Direct movement without collision detection
            const speed = behavior.walkSpeed * dt; const step = Math.min(speed, dist)
            const newX = pet.position.x + (dx / dist) * step
            const newZ = pet.position.z + (dz / dist) * step
            // Agent-agent avoidance (skip static obstacles — agent is entering collision zone)
            const otherPositions: { x: number; z: number; key: string }[] = []
            for (const k of AGENT_ORDER) {
              if (k === key) continue
              const m = this.petMeshes.get(k)
              if (m) otherPositions.push({ x: m.position.x, z: m.position.z, key: k })
            }
            const avoidResult = resolveCollision(newX, newZ, newX, newZ, AGENT_COLLISION_RADIUS, otherPositions)
            pet.position.x = avoidResult.x; pet.position.z = avoidResult.z
            // Rotate towards current path target
            rotateTowards(pet, pt.x, pt.z, dt)
            const walkPhase = (this.bobPhases.get(key) ?? 0) + dt * 22; this.bobPhases.set(key, walkPhase)
            animateWalk(pet, parts, walkPhase); animating = true
          }
          break
        }
        case 'pull_chair': {
          behavior.animProgress += dt / 0.18
          if (behavior.animProgress >= 1) { behavior.animProgress = 1; behavior.mode = 'sit_down'; behavior.animProgress = 0 }
          pet.position.x = behavior.homePos.x; pet.position.z = behavior.homePos.z; pet.position.y = STAND_Y
          const pos2 = AGENT_POSITIONS[key]; if (pos2) pet.rotation.set(...pos2.petRot)
          if (chair) { const home = chairHomeFor(key); const back = chairBackFor(key); chair.position.x = back.x + (home.x - back.x) * behavior.animProgress; chair.position.z = back.z + (home.z - back.z) * behavior.animProgress }
          animating = true; break
        }
        case 'sit_down': {
          behavior.animProgress += dt / 0.25
          if (behavior.animProgress >= 1) { behavior.animProgress = 1; behavior.mode = 'working'; pet.position.y = SIT_BODY_Y; pet.rotation.z = 0 }
          const t = behavior.animProgress; const bodyT = Math.min(1, t * 2.5); const legT = Math.max(0, (t - 0.3) / 0.7)
          pet.position.y = STAND_Y + (SIT_BODY_Y - STAND_Y) * bodyT
          if (parts) { parts.leftLegGroup.rotation.x = lerp(0, SIT_LEG_X, legT); parts.rightLegGroup.rotation.x = lerp(0, SIT_LEG_X, legT); parts.leftKneeGroup.rotation.x = lerp(0, SIT_KNEE_X, legT); parts.rightKneeGroup.rotation.x = lerp(0, SIT_KNEE_X, legT); parts.leftArmGroup.rotation.x = lerp(0, SIT_L_ARM_X, t); parts.rightArmGroup.rotation.x = lerp(0, SIT_R_ARM_X, t); parts.leftArmGroup.rotation.z = lerp(0, SIT_L_ARM_Z, t); parts.rightArmGroup.rotation.z = lerp(0, SIT_R_ARM_Z, t); parts.leftForearmGroup.rotation.x = lerp(0, SIT_L_FORE_X, t); parts.rightForearmGroup.rotation.x = lerp(0, SIT_R_FORE_X, t); parts.leftForearmGroup.rotation.z = lerp(0, SIT_L_FORE_Z, t); parts.rightForearmGroup.rotation.z = lerp(0, SIT_R_FORE_Z, t) }
          animating = true; break
        }
        case 'working': {
          const phase = (this.bobPhases.get(key) ?? 0) + dt * 3.0; this.bobPhases.set(key, phase)
          behavior.armPhase += dt * 6
          pet.position.y = SIT_BODY_Y + Math.sin(phase) * 0.003
          pet.position.x = behavior.homePos.x + Math.sin(phase * 0.7) * 0.005; pet.rotation.z = 0
          if (parts) {
            const typeL = Math.sin(behavior.armPhase) * 0.12
            const typeR = Math.sin(behavior.armPhase + 1.8) * 0.12
            parts.leftLegGroup.rotation.x = SIT_LEG_X; parts.rightLegGroup.rotation.x = SIT_LEG_X; parts.leftKneeGroup.rotation.x = SIT_KNEE_X; parts.rightKneeGroup.rotation.x = SIT_KNEE_X; parts.leftArmGroup.rotation.set(SIT_L_ARM_X, 0, SIT_L_ARM_Z); parts.rightArmGroup.rotation.set(SIT_R_ARM_X, 0, SIT_R_ARM_Z); parts.leftForearmGroup.rotation.set(SIT_L_FORE_X + typeL, 0, SIT_L_FORE_Z); parts.rightForearmGroup.rotation.set(SIT_R_FORE_X + typeR, 0, SIT_R_FORE_Z)
          }
          animating = true; break
        }
        case 'walking_to_meeting': {
          behavior.walkElapsed = (behavior.walkElapsed ?? 0) + dt
          const ci = MEETING_CHAIRS[behavior.meetingChairIdx ?? 0]
          const chairDx = ci.pos[0] - pet.position.x
          const chairDz = ci.pos[2] - pet.position.z
          const chairDist = Math.sqrt(chairDx * chairDx + chairDz * chairDz)
          // Direct snap: close enough to chair → sit down immediately
          if (chairDist < 0.5) {
            pet.position.set(ci.pos[0], STAND_Y, ci.pos[2]); pet.rotation.y = ci.rot; pet.rotation.z = 0
            if (parts) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
            behavior.mode = 'meeting_sit_down'; behavior.animProgress = 0; behavior.walkElapsed = 0
            break
          }
          // Timeout: force meeting_sit_down if walking too long
          if (behavior.walkElapsed > 15) {
            pet.position.set(ci.pos[0], STAND_Y, ci.pos[2]); pet.rotation.y = ci.rot; pet.rotation.z = 0
            if (parts) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
            behavior.mode = 'meeting_sit_down'; behavior.animProgress = 0; behavior.walkElapsed = 0
            break
          }
          // Within close range: direct movement toward chair (skip collision with furniture)
          if (chairDist < 1.2 && chairDist > 0.01) {
            const speed = behavior.walkSpeed * dt; const step = Math.min(speed, chairDist)
            pet.position.x += (chairDx / chairDist) * step
            pet.position.z += (chairDz / chairDist) * step
            rotateTowards(pet, ci.pos[0], ci.pos[2], dt)
            const walkPhase = (this.bobPhases.get(key) ?? 0) + dt * 22; this.bobPhases.set(key, walkPhase)
            animateWalk(pet, parts, walkPhase); animating = true
            break
          }
          const pt = this.getCurrentPathTarget(behavior)
          const dx = pt.x - pet.position.x; const dz = pt.z - pet.position.z; const dist = Math.sqrt(dx * dx + dz * dz)
          if (this.advancePath(behavior, pet.position.x, pet.position.z, 0.35)) {
            pet.position.set(ci.pos[0], STAND_Y, ci.pos[2]); pet.rotation.y = ci.rot; pet.rotation.z = 0
            if (parts) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
            behavior.mode = 'meeting_sit_down'; behavior.animProgress = 0; behavior.walkElapsed = 0
          } else if (dist > 0.01) {
            const speed = behavior.walkSpeed * dt; const step = Math.min(speed, dist)
            const oldX = pet.position.x, oldZ = pet.position.z
            const [newX, newZ] = moveWithPhysics(key, behavior, oldX, oldZ, dx / dist, dz / dist, step)
            pet.position.x = newX; pet.position.z = newZ
            rotateTowards(pet, pt.x, pt.z, dt)
            if (behavior.yieldCount === undefined) behavior.yieldCount = 0
            const movedDx = newX - oldX
            const movedDz = newZ - oldZ
            const movedDist = Math.sqrt(movedDx * movedDx + movedDz * movedDz)
            if (movedDist > 0.02) {
              const movedDirX = movedDx / movedDist
              const movedDirZ = movedDz / movedDist
              const dot = movedDirX * dx / dist + movedDirZ * dz / dist
              if (dot < 0.5 && Math.abs(step) > 0.01) behavior.yieldCount++
              if (movedDist > 0.1 && dot > 0.8) behavior.yieldCount = 0
            }
            if (checkStuck(key, behavior, oldX, oldZ, newX, newZ, dt)) {
              repathOrFallback(key, behavior, behavior.target.x, behavior.target.z, () => {
                pet.position.set(ci.pos[0], STAND_Y, ci.pos[2]); pet.rotation.y = ci.rot; pet.rotation.z = 0
                if (parts) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
                behavior.mode = 'meeting_sit_down'; behavior.animProgress = 0; behavior.walkElapsed = 0
              })
            }
            const walkPhase = (this.bobPhases.get(key) ?? 0) + dt * 22; this.bobPhases.set(key, walkPhase)
            animateWalk(pet, parts, walkPhase); animating = true
          }
          break
        }
        case 'meeting_sit_down': {
          // Sit down animation at meeting chair — relaxed pose, arms lower than workstation
          behavior.animProgress += dt / 0.25
          const ci = MEETING_CHAIRS[behavior.meetingChairIdx ?? 0]
          if (behavior.animProgress >= 1) {
            behavior.animProgress = 1; behavior.mode = 'meeting_sitting'
            pet.position.y = MEETING_SIT_Y; pet.rotation.z = 0
          } else {
            const t = behavior.animProgress
            const bodyT = Math.min(1, t * 2.5); const legT = Math.max(0, (t - 0.3) / 0.7)
            pet.position.y = STAND_Y + (MEETING_SIT_Y - STAND_Y) * bodyT
            if (parts) {
              parts.leftLegGroup.rotation.x = lerp(0, SIT_LEG_X, legT); parts.rightLegGroup.rotation.x = lerp(0, SIT_LEG_X, legT)
              parts.leftKneeGroup.rotation.x = lerp(0, SIT_KNEE_X, legT); parts.rightKneeGroup.rotation.x = lerp(0, SIT_KNEE_X, legT)
              parts.leftArmGroup.rotation.x = lerp(0, -0.9, t); parts.rightArmGroup.rotation.x = lerp(0, -0.9, t)
              parts.leftArmGroup.rotation.z = lerp(0, -0.2, t); parts.rightArmGroup.rotation.z = lerp(0, 0.2, t)
              parts.leftForearmGroup.rotation.x = lerp(0, -0.15, t); parts.rightForearmGroup.rotation.x = lerp(0, -0.15, t)
              parts.leftForearmGroup.rotation.z = lerp(0, 0.1, t); parts.rightForearmGroup.rotation.z = lerp(0, -0.1, t)
            }
          }
          pet.position.x = ci.pos[0]; pet.rotation.z = 0
          animating = true; break
        }
        case 'meeting_sitting': {
          const phase = (this.bobPhases.get(key) ?? 0) + dt * 1.5; this.bobPhases.set(key, phase)
          const ci = MEETING_CHAIRS[behavior.meetingChairIdx ?? 0]
          pet.position.y = MEETING_SIT_Y + Math.sin(phase) * 0.002 + Math.sin(phase * 0.5) * 0.003; pet.rotation.z = 0
          if (parts) {
            const gesture = Math.sin(behavior.armPhase + dt * 2 + (behavior.meetingChairIdx ?? 0) * 1.5) * 0.15
            behavior.armPhase += dt * 2
            parts.leftLegGroup.rotation.x = SIT_LEG_X; parts.rightLegGroup.rotation.x = SIT_LEG_X
            parts.leftKneeGroup.rotation.x = SIT_KNEE_X; parts.rightKneeGroup.rotation.x = SIT_KNEE_X
            parts.leftArmGroup.rotation.set(-0.7 + gesture, 0, -0.2); parts.rightArmGroup.rotation.set(-0.7 - gesture, 0, 0.2)
            parts.leftForearmGroup.rotation.set(-0.15, 0, 0.1); parts.rightForearmGroup.rotation.set(-0.15, 0, -0.1)
          }
          animating = true; break
        }
        case 'meeting_stand_up': {
          // Stand up animation at meeting chair — arms relax from lowered pose back to standing
          behavior.animProgress += dt / 0.25
          const ci = MEETING_CHAIRS[behavior.meetingChairIdx ?? 0]
          if (behavior.animProgress >= 1) {
            behavior.animProgress = 1
            pet.position.y = STAND_Y; pet.rotation.z = 0
            if (parts) { parts.leftLegGroup.rotation.x = 0; parts.rightLegGroup.rotation.x = 0; parts.leftKneeGroup.rotation.x = 0; parts.rightKneeGroup.rotation.x = 0; parts.leftArmGroup.rotation.set(0, 0, 0); parts.rightArmGroup.rotation.set(0, 0, 0); parts.leftForearmGroup.rotation.set(0, 0, 0); parts.rightForearmGroup.rotation.set(0, 0, 0) }
            behavior.meetingChairIdx = -1
            const l = pickLeisureTarget(behavior, this.getOtherAgentTargets(key))
            behavior.target.copy(l.target); behavior.mode = 'walking'
            behavior.idleTimer = l.duration; behavior.walkElapsed = 0
            this.requestPath(key, l.target.x, l.target.z)
          } else {
            const t = behavior.animProgress; const legT = Math.min(1, t * 2.5); const bodyT = Math.max(0, (t - 0.3) / 0.7)
            pet.position.y = MEETING_SIT_Y + (STAND_Y - MEETING_SIT_Y) * bodyT
            if (parts) {
              parts.leftLegGroup.rotation.x = lerp(SIT_LEG_X, 0, legT); parts.rightLegGroup.rotation.x = lerp(SIT_LEG_X, 0, legT)
              parts.leftKneeGroup.rotation.x = lerp(SIT_KNEE_X, 0, legT); parts.rightKneeGroup.rotation.x = lerp(SIT_KNEE_X, 0, legT)
              parts.leftArmGroup.rotation.x = lerp(-0.9, 0, t); parts.rightArmGroup.rotation.x = lerp(-0.9, 0, t)
              parts.leftArmGroup.rotation.z = lerp(-0.2, 0, t); parts.rightArmGroup.rotation.z = lerp(0.2, 0, t)
              parts.leftForearmGroup.rotation.x = lerp(-0.15, 0, t); parts.rightForearmGroup.rotation.x = lerp(-0.15, 0, t)
              parts.leftForearmGroup.rotation.z = lerp(0.1, 0, t); parts.rightForearmGroup.rotation.z = lerp(-0.1, 0, t)
            }
          }
          pet.position.x = ci.pos[0]; pet.position.z = ci.pos[2]; pet.rotation.z = 0
          animating = true; break
        }
      }  // end switch

      // Label + bubble follow
      const nameSprite = this.nameSprites.get(key)
      if (nameSprite) nameSprite.position.set(pet.position.x, pet.position.y + 0.95, pet.position.z)
      const bubble = this.taskBubbles.get(key)
      if (bubble) bubble.position.set(pet.position.x, pet.position.y + 0.95, pet.position.z)
    }

    // ── Meeting conversation bubbles (only after everyone sits down) ──
    if (this.meetingAgents.length > 0) {
      this.meetingTimer -= dt
      const allSeated = this.meetingAgents.every(k => {
        const b = this.agentBehavior.get(k)
        return b && b.mode === 'meeting_sitting'
      })
      if (allSeated) {
        this.meetingBubbleTimer -= dt
        if (this.meetingBubbleTimer <= 0) {
          const prevSpeaker = this.meetingAgents[this.meetingBubbleIdx % this.meetingAgents.length]
          this.hideTaskBubble(prevSpeaker)
          this.meetingBubbleIdx = (this.meetingBubbleIdx + 1) % this.meetingAgents.length
          const speaker = this.meetingAgents[this.meetingBubbleIdx]
          const line = MEETING_CONVO_LINES[Math.floor(Math.random() * MEETING_CONVO_LINES.length)]
          this.showTaskBubble(speaker, '💬 ' + line)
          this.meetingBubbleTimer = 2.5 + Math.random() * 2
        }
      }
      if (this.meetingTimer <= 0) {
        for (const mKey of this.meetingAgents) {
          this.hideTaskBubble(mKey)
          const b = this.agentBehavior.get(mKey)
          if (b) {
            b.mode = 'meeting_stand_up'; b.animProgress = 0; b.walkElapsed = 0
          }
        }
        this.meetingAgents = []
      }
    }

    // ── Auto-meeting trigger ──
    // When no meeting is active, count down to a spontaneous meeting.
    // Requires at least 4 idle/working agents available.
    if (this.meetingAgents.length === 0) {
      this.nextMeetingCountdown -= dt
      if (this.nextMeetingCountdown <= 0) {
        this.startMeeting()
        // Reset timer regardless of whether meeting started (don't retry every frame)
        this.nextMeetingCountdown = 30 + Math.random() * 20  // 30-50s between meetings
      }
    }

    // ── Debug visualization update ──
    this.updateDebugVisualization()

    if (animating || this.needsRender) {
      this.renderer.render(this.scene, this.camera); this.needsRender = false
    }
  }

  // ── Click detection ──
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private onPointerDown = (e: PointerEvent) => {
    const rect = this.container.getBoundingClientRect()
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    for (const [key, petGroup] of this.petMeshes) {
      if (this.raycaster.intersectObject(petGroup, true).length > 0) { this.onPetClick?.(key); return }
    }
  }
}
