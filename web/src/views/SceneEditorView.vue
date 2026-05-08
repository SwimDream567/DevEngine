<template>
  <div class="editor-page">
    <!-- Top bar -->
    <header class="editor-header">
      <h1>🎬 3D 场景编辑器</h1>
      <div class="header-actions">
        <button class="btn" @click="saveConfig" title="保存到 localStorage">💾 保存</button>
        <button class="btn" @click="loadConfig" title="从 localStorage 加载">📂 加载</button>
        <button class="btn btn-primary" @click="exportJSON" title="导出 JSON 配置">📋 导出 JSON</button>
        <button class="btn btn-danger" @click="clearAll">🗑️ 清空</button>
      </div>
    </header>

    <div class="editor-body">
      <!-- Left: item palette -->
      <aside class="palette">
        <div class="palette-section" v-for="cat in categories" :key="cat.name">
          <div class="palette-title">{{ cat.label }}</div>
          <div class="palette-items">
            <button
              v-for="item in cat.items"
              :key="item.key"
              class="palette-item"
              @click="addItem(item)"
            >{{ item.emoji }} {{ item.label }}</button>
          </div>
        </div>
      </aside>

      <!-- Center: 3D viewport -->
      <div class="viewport" ref="viewportRef">
        <div class="viewport-hint" v-if="items.length === 0">← 从左侧面板点击添加物品</div>
      </div>

      <!-- Right: properties panel -->
      <aside class="props-panel" v-if="selected">
        <div class="props-title">🔧 属性 — {{ selected.label }}</div>
        <div class="props-group">
          <label>X</label>
          <input type="number" step="0.05" v-model.number="selected.x" @input="updateSelected" />
        </div>
        <div class="props-group">
          <label>Y (高度)</label>
          <input type="number" step="0.05" v-model.number="selected.y" @input="updateSelected" />
        </div>
        <div class="props-group">
          <label>Z</label>
          <input type="number" step="0.05" v-model.number="selected.z" @input="updateSelected" />
        </div>
        <div class="props-group">
          <label>旋转 Y</label>
          <input type="range" min="-3.1416" max="3.1416" step="0.01745" v-model.number="selected.rotY" @input="updateSelected" />
          <span class="range-val">{{ (selected.rotY * 180 / Math.PI).toFixed(0) }}°</span>
        </div>
        <div class="props-group">
          <label>缩放</label>
          <input type="range" min="0.3" max="3" step="0.05" v-model.number="selected.scale" @input="updateSelected" />
          <span class="range-val">{{ selected.scale.toFixed(2) }}x</span>
        </div>
        <button class="btn btn-danger btn-sm" @click="deleteSelected">🗑️ 删除此物品</button>
        <button class="btn btn-sm" @click="duplicateSelected">📋 复制</button>
        <button class="btn btn-sm" @click="mirrorSelected">🪞 镜像</button>
      </aside>
      <aside class="props-panel props-empty" v-else>
        <div class="props-title">🔧 属性</div>
        <p>点击场景中的物品进行编辑</p>
        <p class="hint-text">拖拽：左键移动 (XZ)<br/>滚轮：调高度 (Y)<br/>右键：旋转</p>
      </aside>
    </div>

    <!-- Export modal -->
    <div class="modal-overlay" v-if="showExport" @click.self="showExport = false">
      <div class="modal">
        <div class="modal-title">导出 JSON 配置</div>
        <textarea class="export-area" readonly :value="exportText" @click="($event.target as HTMLTextAreaElement)?.select()" />
        <button class="btn btn-primary" @click="copyExport">复制到剪贴板</button>
        <button class="btn" @click="showExport = false">关闭</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, reactive } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FURNITURE_MODELS, PET_MODELS } from '../scene/assets'
import { AGENT_3D_CONFIGS } from '../scene/agent-config'
import { createBlockHuman } from '../scene/BlockHuman'

// ── Types ──
interface SceneItem {
  id: string
  key: string
  label: string
  emoji: string
  x: number; y: number; z: number
  rotY: number
  scale: number
  mirrored: boolean
  modelUrl?: string
  isHuman?: boolean
}

// ── State ──
const viewportRef = ref<HTMLDivElement>()
const items = reactive<SceneItem[]>([])
const selected = ref<SceneItem | null>(null)
const showExport = ref(false)
const exportText = ref('')
let nextId = 1

// ── 3D Engine ──
let scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, controls: OrbitControls
let gridHelper: THREE.GridHelper
const modelCache = new Map<string, THREE.Group>()
const itemMeshes = new Map<string, THREE.Group>()  // id → mesh
const loader = new GLTFLoader()
const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

let isDragging = false
let dragTarget: string | null = null
let dragOffset = new THREE.Vector3()
let needsRender = true

// ── Categories ──
const categories: { name: string; label: string; items: any[] }[] = [
  { name: 'agent', label: '👷 Agent 人物', items: [
    ...Object.entries(AGENT_3D_CONFIGS).map(([key, cfg]) => ({
      key: `human_${key}`, label: cfg.name, emoji: '🧑‍💻', modelUrl: undefined, isHuman: true, humanColor: cfg.color, agentKey: key
    })),
  ]},
  { name: 'pet', label: '🐾 宠物', items: Object.entries(PET_MODELS).map(([key]) => ({
    key: `pet_${key}`, label: key, emoji: { cat:'🐱', dog:'🐶', bunny:'🐰', tiger:'🐯', lion:'🦁', monkey:'🐵', parrot:'🦜', pig:'🐖', cow:'🐮', elephant:'🐘', fish:'🐟', giraffe:'🦒', hog:'🐷', chick:'🐥', caterpillar:'🐛' }[key] || '🐾', modelUrl: PET_MODELS[key as keyof typeof PET_MODELS] as string
  }))},
  { name: 'desk', label: '🪑 办公桌椅', items: [
    { key: 'desk', label: '桌子', emoji: '🪑', modelUrl: FURNITURE_MODELS.desk },
    { key: 'deskCorner', label: '转角桌', emoji: '📐', modelUrl: FURNITURE_MODELS.deskCorner },
    { key: 'chairDesk', label: '办公椅', emoji: '💺', modelUrl: FURNITURE_MODELS.chairDesk },
    { key: 'chair', label: '木椅', emoji: '🪑', modelUrl: FURNITURE_MODELS.chair },
    { key: 'chairCushion', label: '软垫椅', emoji: '🛋️', modelUrl: FURNITURE_MODELS.chairCushion },
    { key: 'chairRounded', label: '圆椅', emoji: '💺', modelUrl: FURNITURE_MODELS.chairRounded },
    { key: 'chairModernCushion', label: '现代软椅', emoji: '🪑', modelUrl: FURNITURE_MODELS.chairModernCushion },
    { key: 'computerScreen', label: '显示器', emoji: '🖥️', modelUrl: FURNITURE_MODELS.computerScreen },
    { key: 'computerKeyboard', label: '键盘', emoji: '⌨️', modelUrl: FURNITURE_MODELS.computerKeyboard },
    { key: 'computerMouse', label: '鼠标', emoji: '🖱️', modelUrl: FURNITURE_MODELS.computerMouse },
    { key: 'laptop', label: '笔记本', emoji: '💻', modelUrl: FURNITURE_MODELS.laptop },
  ]},
  { name: 'storage', label: '📚 书架储物', items: [
    { key: 'bookcaseOpen', label: '高书架', emoji: '📚', modelUrl: FURNITURE_MODELS.bookcaseOpen },
    { key: 'bookcaseOpenLow', label: '矮书架', emoji: '📖', modelUrl: FURNITURE_MODELS.bookcaseOpenLow },
    { key: 'bookcaseClosed', label: '封闭书架', emoji: '🗄️', modelUrl: FURNITURE_MODELS.bookcaseClosed },
    { key: 'bookcaseClosedWide', label: '宽封闭书架', emoji: '🗄️', modelUrl: FURNITURE_MODELS.bookcaseClosedWide },
    { key: 'books', label: '书本', emoji: '📕', modelUrl: FURNITURE_MODELS.books },
    { key: 'sideTableDrawers', label: '抽屉柜', emoji: '🗃️', modelUrl: FURNITURE_MODELS.sideTableDrawers },
    { key: 'cabinetTelevision', label: '电视柜', emoji: '📺', modelUrl: FURNITURE_MODELS.cabinetTelevision },
  ]},
  { name: 'lamp', label: '💡 灯具', items: [
    { key: 'lampRoundTable', label: '圆台灯', emoji: '💡', modelUrl: FURNITURE_MODELS.lampRoundTable },
    { key: 'lampRoundFloor', label: '圆落地灯', emoji: '🔦', modelUrl: FURNITURE_MODELS.lampRoundFloor },
    { key: 'lampSquareTable', label: '方台灯', emoji: '💡', modelUrl: FURNITURE_MODELS.lampSquareTable },
    { key: 'lampSquareFloor', label: '方落地灯', emoji: '🔦', modelUrl: FURNITURE_MODELS.lampSquareFloor },
    { key: 'lampSquareCeiling', label: '吸顶灯', emoji: '🔆', modelUrl: FURNITURE_MODELS.lampSquareCeiling },
    { key: 'lampWall', label: '壁灯', emoji: '🪔', modelUrl: FURNITURE_MODELS.lampWall },
  ]},
  { name: 'plant', label: '🌿 植物', items: [
    { key: 'plantSmall1', label: '小植物1', emoji: '🌱', modelUrl: FURNITURE_MODELS.plantSmall1 },
    { key: 'plantSmall2', label: '小植物2', emoji: '🌿', modelUrl: FURNITURE_MODELS.plantSmall2 },
    { key: 'plantSmall3', label: '小植物3', emoji: '☘️', modelUrl: FURNITURE_MODELS.plantSmall3 },
    { key: 'plantLarge', label: '大植物', emoji: '🌳', modelUrl: FURNITURE_MODELS.plantLarge },
    { key: 'pottedPlant', label: '盆栽', emoji: '🪴', modelUrl: FURNITURE_MODELS.pottedPlant },
  ]},
  { name: 'table', label: '🫖 桌子', items: [
    { key: 'table', label: '餐桌', emoji: '🍽️', modelUrl: FURNITURE_MODELS.table },
    { key: 'tableRound', label: '圆桌', emoji: '⚪', modelUrl: FURNITURE_MODELS.tableRound },
    { key: 'tableGlass', label: '玻璃桌', emoji: '💎', modelUrl: FURNITURE_MODELS.tableGlass },
    { key: 'tableCoffee', label: '咖啡桌', emoji: '☕', modelUrl: FURNITURE_MODELS.tableCoffee },
    { key: 'tableCoffeeSquare', label: '方咖啡桌', emoji: '🫖', modelUrl: FURNITURE_MODELS.tableCoffeeSquare },
    { key: 'tableCoffeeGlass', label: '玻璃咖啡桌', emoji: '☕', modelUrl: FURNITURE_MODELS.tableCoffeeGlass },
    { key: 'tableCoffeeGlassSquare', label: '方玻璃咖啡桌', emoji: '🫖', modelUrl: FURNITURE_MODELS.tableCoffeeGlassSquare },
    { key: 'sideTable', label: '边桌', emoji: '🪑', modelUrl: FURNITURE_MODELS.sideTable },
  ]},
  { name: 'rug', label: '🟫 地毯', items: [
    { key: 'rugRounded', label: '圆地毯', emoji: '⭕', modelUrl: FURNITURE_MODELS.rugRounded },
    { key: 'rugRectangle', label: '方地毯', emoji: '🟫', modelUrl: FURNITURE_MODELS.rugRectangle },
    { key: 'rugRound', label: '正圆地毯', emoji: '⭕', modelUrl: FURNITURE_MODELS.rugRound },
    { key: 'rugSquare', label: '正方地毯', emoji: '🟫', modelUrl: FURNITURE_MODELS.rugSquare },
    { key: 'rugDoormat', label: '门垫', emoji: '🚪', modelUrl: FURNITURE_MODELS.rugDoormat },
  ]},
  { name: 'lounge', label: '🛋️ 沙发休闲', items: [
    { key: 'loungeChair', label: '休闲椅', emoji: '🪑', modelUrl: FURNITURE_MODELS.loungeChair },
    { key: 'loungeChairRelax', label: '躺椅', emoji: '🛋️', modelUrl: FURNITURE_MODELS.loungeChairRelax },
    { key: 'loungeDesignChair', label: '设计师椅', emoji: '🪑', modelUrl: FURNITURE_MODELS.loungeDesignChair },
    { key: 'loungeSofa', label: '沙发', emoji: '🛋️', modelUrl: FURNITURE_MODELS.loungeSofa },
    { key: 'loungeSofaCorner', label: '转角沙发', emoji: '🛋️', modelUrl: FURNITURE_MODELS.loungeSofaCorner },
    { key: 'loungeSofaLong', label: '长沙发', emoji: '🛋️', modelUrl: FURNITURE_MODELS.loungeSofaLong },
    { key: 'loungeDesignSofa', label: '设计师沙发', emoji: '🛋️', modelUrl: FURNITURE_MODELS.loungeDesignSofa },
    { key: 'loungeDesignSofaCorner', label: '设计师转角沙发', emoji: '🛋️', modelUrl: FURNITURE_MODELS.loungeDesignSofaCorner },
  ]},
  { name: 'entertainment', label: '📺 娱乐', items: [
    { key: 'televisionModern', label: '电视', emoji: '📺', modelUrl: FURNITURE_MODELS.televisionModern },
    { key: 'radio', label: '收音机', emoji: '📻', modelUrl: FURNITURE_MODELS.radio },
    { key: 'speaker', label: '音箱', emoji: '🔊', modelUrl: FURNITURE_MODELS.speaker },
    { key: 'speakerSmall', label: '小音箱', emoji: '🔈', modelUrl: FURNITURE_MODELS.speakerSmall },
  ]},
  { name: 'kitchen', label: '☕ 厨房/茶水', items: [
    { key: 'kitchenCoffeeMachine', label: '咖啡机', emoji: '☕', modelUrl: FURNITURE_MODELS.kitchenCoffeeMachine },
    { key: 'kitchenMicrowave', label: '微波炉', emoji: '🔲', modelUrl: FURNITURE_MODELS.kitchenMicrowave },
    { key: 'kitchenFridge', label: '冰箱', emoji: '🧊', modelUrl: FURNITURE_MODELS.kitchenFridge },
    { key: 'kitchenFridgeSmall', label: '小冰箱', emoji: '🧊', modelUrl: FURNITURE_MODELS.kitchenFridgeSmall },
    { key: 'toaster', label: '烤面包机', emoji: '🍞', modelUrl: FURNITURE_MODELS.toaster },
    { key: 'kitchenBlender', label: '搅拌机', emoji: '🥤', modelUrl: FURNITURE_MODELS.kitchenBlender },
  ]},
  { name: 'stool', label: '🪜 吧台凳', items: [
    { key: 'stoolBar', label: '圆吧台凳', emoji: '🪜', modelUrl: FURNITURE_MODELS.stoolBar },
    { key: 'stoolBarSquare', label: '方吧台凳', emoji: '🪜', modelUrl: FURNITURE_MODELS.stoolBarSquare },
  ]},
  { name: 'misc', label: '🏠 杂项装饰', items: [
    { key: 'coatRack', label: '衣帽架', emoji: '🧥', modelUrl: FURNITURE_MODELS.coatRack },
    { key: 'coatRackStanding', label: '立式衣架', emoji: '🧥', modelUrl: FURNITURE_MODELS.coatRackStanding },
    { key: 'trashcan', label: '垃圾桶', emoji: '🗑️', modelUrl: FURNITURE_MODELS.trashcan },
    { key: 'cardboardBoxClosed', label: '纸箱', emoji: '📦', modelUrl: FURNITURE_MODELS.cardboardBoxClosed },
    { key: 'bear', label: '小熊', emoji: '🧸', modelUrl: FURNITURE_MODELS.bear },
    { key: 'pillow', label: '枕头', emoji: '🛏️', modelUrl: FURNITURE_MODELS.pillow },
    { key: 'pillowBlue', label: '蓝枕头', emoji: '🔵', modelUrl: FURNITURE_MODELS.pillowBlue },
    { key: 'paneling', label: '墙板', emoji: '🚪', modelUrl: FURNITURE_MODELS.paneling },
    { key: 'cabinetBed', label: '床头柜', emoji: '🛋️', modelUrl: FURNITURE_MODELS.cabinetBed },
  ]},
]

// ── Item management ──
function addItem(template: any) {
  const item: SceneItem = {
    id: `item_${nextId++}`,
    key: template.key,
    label: template.label,
    emoji: template.emoji,
    x: 0, y: 0, z: 0,
    rotY: 0,
    scale: 1,
    mirrored: false,
    modelUrl: template.modelUrl,
    isHuman: template.isHuman,
  }
  items.push(item)
  spawnMesh(item, template)
  // Select after a small delay to ensure mesh is loaded
  setTimeout(() => selectItem(item), 100)
}

async function spawnMesh(item: SceneItem, template?: any) {
  let mesh: THREE.Group

  if (item.isHuman) {
    const color = template?.humanColor || '#38BDF8'
    mesh = createBlockHuman({ color }).root
    mesh.scale.set(1, 1, 1)
  } else if (item.modelUrl) {
    // Load GLB
    if (!modelCache.has(item.modelUrl)) {
      try {
        const gltf = await new Promise<any>((res, rej) => loader.load(item.modelUrl!, res, undefined, rej))
        modelCache.set(item.modelUrl!, gltf.scene)
      } catch { return }
    }
    mesh = modelCache.get(item.modelUrl!)!.clone(true)
  } else {
    // Fallback: colored box
    mesh = new THREE.Group()
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.3, 0.3),
      new THREE.MeshStandardMaterial({ color: '#888' })
    )
    mesh.add(box)
  }

  mesh.position.set(item.x, item.y, item.z)
  mesh.rotation.set(0, item.rotY, 0)
  const sx = item.mirrored ? -item.scale : item.scale
  mesh.scale.set(sx, item.scale, item.scale)
  mesh.traverse(c => { if (c instanceof THREE.Mesh) { c.castShadow = true; c.receiveShadow = true } })

  // Store item id on userData
  mesh.userData.itemId = item.id

  scene.add(mesh)
  itemMeshes.set(item.id, mesh)
  needsRender = true
}

function selectItem(item: SceneItem) {
  // Deselect previous
  if (selected.value) {
    const prev = itemMeshes.get(selected.value.id)
    if (prev) prev.traverse(c => { if (c instanceof THREE.Mesh && (c.material as any)._origEmissive !== undefined) (c.material as THREE.MeshStandardMaterial).emissive.setHex((c.material as any)._origEmissive) })
  }
  selected.value = item

  // Highlight
  const mesh = itemMeshes.get(item.id)
  if (mesh) {
    mesh.traverse(c => {
      if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshStandardMaterial) {
        ;(c.material as any)._origEmissive = c.material.emissive.getHex()
        c.material.emissive.setHex(0x334455)
      }
    })
    needsRender = true
  }
}

function deselectAll() {
  if (selected.value) {
    const mesh = itemMeshes.get(selected.value.id)
    if (mesh) mesh.traverse(c => { if (c instanceof THREE.Mesh && (c.material as any)._origEmissive !== undefined) (c.material as THREE.MeshStandardMaterial).emissive.setHex((c.material as any)._origEmissive) })
  }
  selected.value = null
  needsRender = true
}

function updateSelected() {
  if (!selected.value) return
  const mesh = itemMeshes.get(selected.value.id)
  if (mesh) {
    mesh.position.set(selected.value.x, selected.value.y, selected.value.z)
    mesh.rotation.set(0, selected.value.rotY, 0)
    const sx = selected.value.mirrored ? -selected.value.scale : selected.value.scale
    mesh.scale.set(sx, selected.value.scale, selected.value.scale)
    needsRender = true
  }
}

function deleteSelected() {
  if (!selected.value) return
  const mesh = itemMeshes.get(selected.value.id)
  if (mesh) { scene.remove(mesh); itemMeshes.delete(selected.value.id) }
  const idx = items.findIndex(i => i.id === selected.value!.id)
  if (idx >= 0) items.splice(idx, 1)
  selected.value = null
  needsRender = true
}

function duplicateSelected() {
  if (!selected.value) return
  const src = selected.value
  const template = categories.flatMap(c => c.items).find(t => t.key === src.key)
  const item: SceneItem = {
    id: `item_${nextId++}`, key: src.key, label: src.label, emoji: src.emoji,
    x: src.x + 0.3, y: src.y, z: src.z + 0.3,
    rotY: src.rotY, scale: src.scale, mirrored: src.mirrored,
    modelUrl: src.modelUrl, isHuman: src.isHuman,
  }
  items.push(item)
  spawnMesh(item, template)
  selectItem(item)
}

function mirrorSelected() {
  if (!selected.value) return
  const mesh = itemMeshes.get(selected.value.id)
  if (!mesh) return
  selected.value.mirrored = !selected.value.mirrored
  const sx = selected.value.mirrored ? -selected.value.scale : selected.value.scale
  mesh.scale.set(sx, selected.value.scale, selected.value.scale)
  needsRender = true
}

// ── Save / Load / Export ──
const STORAGE_KEY = 'devengine-scene-editor'

function saveConfig() {
  const data = items.map(i => ({ ...i }))
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  alert(`已保存 ${data.length} 个物品`)
}

async function loadConfig() {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) { alert('没有保存的配置'); return }
  clearAll()
  const data: SceneItem[] = JSON.parse(raw)
  for (const item of data) {
    items.push(item)
    const template = categories.flatMap(c => c.items).find(t => t.key === item.key)
    await spawnMesh(item, template)
  }
  nextId = Math.max(...items.map(i => parseInt(i.id.split('_')[1]) || 0)) + 1
}

function exportJSON() {
  const data = items.map(i => ({
    key: i.key, label: i.label,
    position: [+i.x.toFixed(2), +i.y.toFixed(2), +i.z.toFixed(2)],
    rotation: [0, +i.rotY.toFixed(3), 0],
    scale: +i.scale.toFixed(2),
    mirrored: i.mirrored || undefined,
    modelUrl: i.modelUrl || undefined,
    isHuman: i.isHuman || undefined,
  }))
  exportText.value = JSON.stringify(data, null, 2)
  showExport.value = true
}

function copyExport() {
  navigator.clipboard.writeText(exportText.value)
  alert('已复制到剪贴板！')
}

function clearAll() {
  for (const [, mesh] of itemMeshes) scene.remove(mesh)
  itemMeshes.clear()
  items.splice(0, items.length)
  selected.value = null
  needsRender = true
}

// ── Pointer events ──
function onPointerDown(e: PointerEvent) {
  if (!viewportRef.value) return
  const rect = viewportRef.value.getBoundingClientRect()
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointer, camera)

  // Collect ALL meshes from all items and raycast once
  const allObjects: THREE.Object3D[] = []
  for (const group of itemMeshes.values()) {
    group.traverse(c => { if (c instanceof THREE.Mesh) allObjects.push(c) })
  }

  const hits = raycaster.intersectObjects(allObjects, false)
  for (const hit of hits) {
    // Walk up from hit.object to find the group with itemId
    const itemId = findItemId(hit.object)
    if (!itemId) continue
    const item = items.find(i => i.id === itemId)
    if (!item) continue

    selectItem(item)
    isDragging = true
    dragTarget = itemId
    controls.enabled = false

    // Calculate offset on ground plane
    const intersect = new THREE.Vector3()
    raycaster.ray.intersectPlane(groundPlane, intersect)
    if (intersect) {
      const mesh = itemMeshes.get(itemId)!
      dragOffset.copy(intersect).sub(mesh.position)
      dragOffset.y = 0
    }
    return
  }
  // Clicked empty space
  deselectAll()
}

function onPointerMove(e: PointerEvent) {
  if (!isDragging || !dragTarget || !viewportRef.value) return
  const rect = viewportRef.value.getBoundingClientRect()
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointer, camera)

  const intersect = new THREE.Vector3()
  raycaster.ray.intersectPlane(groundPlane, intersect)
  if (!intersect) return

  const mesh = itemMeshes.get(dragTarget)
  const item = items.find(i => i.id === dragTarget)
  if (!mesh || !item) return

  const newPos = intersect.sub(dragOffset)
  mesh.position.x = newPos.x
  mesh.position.z = newPos.z
  item.x = +newPos.x.toFixed(3)
  item.z = +newPos.z.toFixed(3)
  needsRender = true
}

function onPointerUp() {
  isDragging = false
  dragTarget = null
  controls.enabled = true
}

function onWheel(e: WheelEvent) {
  if (!selected.value) return
  const mesh = itemMeshes.get(selected.value.id)
  if (!mesh) return
  const delta = e.deltaY > 0 ? -0.05 : 0.05
  selected.value.y = Math.max(0, +(selected.value.y + delta).toFixed(3))
  mesh.position.y = selected.value.y
  needsRender = true
}

function onContextMenu(e: MouseEvent) {
  if (!selected.value) return
  e.preventDefault()
  const mesh = itemMeshes.get(selected.value.id)
  if (!mesh) return
  selected.value.rotY += Math.PI / 180  // 1 degree
  mesh.rotation.y = selected.value.rotY
  needsRender = true
}

function findItemId(obj: THREE.Object3D): string | null {
  let cur: THREE.Object3D | null = obj
  while (cur) {
    if (cur.userData?.itemId) return cur.userData.itemId
    cur = cur.parent
  }
  return null
}

// ── Init ──
onMounted(() => {
  if (!viewportRef.value) return
  const container = viewportRef.value

  scene = new THREE.Scene()
  scene.background = new THREE.Color('#1a1a2e')

  camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.5, 100)
  camera.position.set(0, 5, 8)
  camera.lookAt(0, 0, 0)

  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setSize(container.clientWidth, container.clientHeight)
  renderer.setPixelRatio(1)
  renderer.shadowMap.enabled = true
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  container.appendChild(renderer.domElement)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 0, 0)
  controls.enableDamping = false
  controls.minPolarAngle = 0.2
  controls.maxPolarAngle = Math.PI / 2.1
  controls.minDistance = 3
  controls.maxDistance = 30
  controls.update()
  controls.addEventListener('change', () => { needsRender = true })

  // Lights
  scene.add(new THREE.AmbientLight('#ffffff', 0.6))
  scene.add(new THREE.HemisphereLight('#ddeeff', '#8899aa', 0.4))
  const dir = new THREE.DirectionalLight('#ffffff', 0.8)
  dir.position.set(-5, 10, 5); dir.castShadow = true
  dir.shadow.mapSize.set(1024, 1024)
  dir.shadow.camera.left = -10; dir.shadow.camera.right = 10
  dir.shadow.camera.top = 10; dir.shadow.camera.bottom = -10
  scene.add(dir)

  // Grid
  gridHelper = new THREE.GridHelper(20, 20, '#445566', '#2a3344')
  scene.add(gridHelper)

  // Ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20),
    new THREE.MeshStandardMaterial({ color: '#1e2a3a', roughness: 0.9 })
  )
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.01; ground.receiveShadow = true
  scene.add(ground)

  // Axis helper (small)
  const axes = new THREE.AxesHelper(1)
  scene.add(axes)

  // Events
  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  renderer.domElement.addEventListener('wheel', onWheel as any)
  renderer.domElement.addEventListener('contextmenu', onContextMenu)

  // WASD keyboard camera movement
  const keysDown = new Set<string>()
  const SPEED = 0.15
  const onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase()
    if (['w','a','s','d','q','e'].includes(k)) { keysDown.add(k); e.preventDefault() }
  }
  const onKeyUp = (e: KeyboardEvent) => { keysDown.delete(e.key.toLowerCase()) }
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)

  // Resize
  const onResize = () => {
    camera.aspect = container.clientWidth / container.clientHeight
    camera.updateProjectionMatrix()
    renderer.setSize(container.clientWidth, container.clientHeight)
    needsRender = true
  }
  window.addEventListener('resize', onResize)

  // Render loop
  const animate = () => {
    requestAnimationFrame(animate)

    // WASD camera movement
    if (keysDown.size > 0) {
      const forward = new THREE.Vector3()
      camera.getWorldDirection(forward)
      forward.y = 0; forward.normalize()
      const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize()

      if (keysDown.has('w')) { camera.position.addScaledVector(forward, SPEED); controls.target.addScaledVector(forward, SPEED) }
      if (keysDown.has('s')) { camera.position.addScaledVector(forward, -SPEED); controls.target.addScaledVector(forward, -SPEED) }
      if (keysDown.has('a')) { camera.position.addScaledVector(right, -SPEED); controls.target.addScaledVector(right, -SPEED) }
      if (keysDown.has('d')) { camera.position.addScaledVector(right, SPEED); controls.target.addScaledVector(right, SPEED) }
      if (keysDown.has('q')) { camera.position.y += SPEED; controls.target.y += SPEED }
      if (keysDown.has('e')) { camera.position.y -= SPEED; controls.target.y -= SPEED }
      controls.update()
      needsRender = true
    }

    if (needsRender) {
      renderer.render(scene, camera)
      needsRender = false
    }
  }
  animate()
})

onUnmounted(() => {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
})
</script>

<style scoped>
.editor-page { height: 100vh; display: flex; flex-direction: column; background: #0d1117; color: #e6edf3; overflow: hidden; }
.editor-header { display: flex; align-items: center; justify-content: space-between; padding: 8px 16px; background: #161b22; border-bottom: 1px solid #30363d; flex-shrink: 0; }
.editor-header h1 { font-size: 15px; font-weight: 700; margin: 0; }
.header-actions { display: flex; gap: 6px; }

.editor-body { flex: 1; display: flex; min-height: 0; overflow: hidden; }

/* Palette */
.palette { width: 200px; background: #161b22; border-right: 1px solid #30363d; overflow-y: auto; flex-shrink: 0; padding: 8px; max-height: 100%; }
.palette-section { margin-bottom: 10px; }
.palette-title { font-size: 11px; font-weight: 700; color: #8b949e; margin-bottom: 4px; text-transform: uppercase; letter-spacing: 0.5px; }
.palette-items { display: flex; flex-direction: column; gap: 2px; }
.palette-item { font-size: 12px; padding: 5px 8px; background: #0d1117; border: 1px solid #21262d; border-radius: 4px; color: #c9d1d9; cursor: pointer; text-align: left; transition: all 0.15s; }
.palette-item:hover { background: #1c2433; border-color: #388bfd; color: #fff; }

/* Viewport */
.viewport { flex: 1; position: relative; overflow: hidden; background: #0a0e14; }
.viewport canvas { display: block; }
.viewport-hint { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); color: #484f58; font-size: 16px; pointer-events: none; }

/* Properties */
.props-panel { width: 220px; background: #161b22; border-left: 1px solid #30363d; padding: 12px; flex-shrink: 0; overflow-y: auto; max-height: 100%; }
.props-title { font-size: 13px; font-weight: 700; margin-bottom: 10px; color: #e6edf3; }
.props-group { margin-bottom: 8px; }
.props-group label { display: block; font-size: 11px; color: #8b949e; margin-bottom: 2px; }
.props-group input[type="number"] { width: 100%; background: #0d1117; border: 1px solid #30363d; border-radius: 4px; color: #e6edf3; padding: 4px 8px; font-size: 13px; }
.props-group input[type="range"] { width: 120px; }
.range-val { font-size: 11px; color: #8b949e; margin-left: 4px; }
.props-empty p { font-size: 12px; color: #484f58; margin: 4px 0; }
.hint-text { font-size: 11px; color: #388bfd; margin-top: 12px; line-height: 1.6; }

/* Buttons */
.btn { font-size: 12px; padding: 5px 12px; border: 1px solid #30363d; border-radius: 4px; background: #21262d; color: #c9d1d9; cursor: pointer; transition: all 0.15s; }
.btn:hover { background: #30363d; color: #fff; }
.btn-primary { background: #238636; border-color: #238636; color: #fff; }
.btn-primary:hover { background: #2ea043; }
.btn-danger { color: #f85149; }
.btn-danger:hover { background: #3d1a1a; border-color: #f85149; }
.btn-sm { font-size: 11px; padding: 3px 8px; margin-right: 4px; margin-top: 8px; }

/* Modal */
.modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.6); display: flex; align-items: center; justify-content: center; z-index: 100; }
.modal { background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 16px; max-width: 600px; width: 90%; }
.modal-title { font-size: 15px; font-weight: 700; margin-bottom: 10px; }
.export-area { width: 100%; height: 300px; background: #0d1117; border: 1px solid #30363d; border-radius: 4px; color: #c9d1d9; font-family: Consolas, monospace; font-size: 11px; padding: 8px; resize: none; margin-bottom: 10px; }

.palette::-webkit-scrollbar, .props-panel::-webkit-scrollbar { width: 4px; }
.palette::-webkit-scrollbar-thumb, .props-panel::-webkit-scrollbar-thumb { background: #30363d; border-radius: 2px; }
</style>
