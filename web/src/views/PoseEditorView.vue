<template>
  <div class="pose-editor">
    <!-- 3D 视口 -->
    <div ref="viewportRef" class="viewport"></div>

    <!-- 右侧控制面板 -->
    <div class="panel">
      <h3>动作编辑器</h3>

      <!-- 预设姿势 -->
      <div class="section">
        <div class="section-title">预设姿势</div>
        <div class="preset-btns">
          <button v-for="p in presets" :key="p.name" @click="applyPreset(p)" :class="{ active: currentPreset === p.name }">
            {{ p.label }}
          </button>
        </div>
      </div>

      <!-- 关节滑块 -->
      <div class="section">
        <div class="section-title">左腿</div>
        <SliderGroup label="髋关节 X" v-model="pose.leftLeg.x" :min="-2" :max="2" :step="0.01" />
        <SliderGroup label="髋关节 Z" v-model="pose.leftLeg.z" :min="-1" :max="1" :step="0.01" />
        <SliderGroup label="膝关节 X" v-model="pose.leftKnee.x" :min="-2" :max="2" :step="0.01" />
      </div>

      <div class="section">
        <div class="section-title">右腿</div>
        <SliderGroup label="髋关节 X" v-model="pose.rightLeg.x" :min="-2" :max="2" :step="0.01" />
        <SliderGroup label="髋关节 Z" v-model="pose.rightLeg.z" :min="-1" :max="1" :step="0.01" />
        <SliderGroup label="膝关节 X" v-model="pose.rightKnee.x" :min="-2" :max="2" :step="0.01" />
      </div>

      <div class="section">
        <div class="section-title">左臂</div>
        <SliderGroup label="肩关节 X" v-model="pose.leftArm.x" :min="-2" :max="2" :step="0.01" />
        <SliderGroup label="肩关节 Z" v-model="pose.leftArm.z" :min="-1" :max="1" :step="0.01" />
        <SliderGroup label="肘关节 X" v-model="pose.leftForearm.x" :min="-2" :max="2" :step="0.01" />
        <SliderGroup label="肘关节 Z" v-model="pose.leftForearm.z" :min="-1" :max="1" :step="0.01" />
      </div>

      <div class="section">
        <div class="section-title">右臂</div>
        <SliderGroup label="肩关节 X" v-model="pose.rightArm.x" :min="-2" :max="2" :step="0.01" />
        <SliderGroup label="肩关节 Z" v-model="pose.rightArm.z" :min="-1" :max="1" :step="0.01" />
        <SliderGroup label="肘关节 X" v-model="pose.rightForearm.x" :min="-2" :max="2" :step="0.01" />
        <SliderGroup label="肘关节 Z" v-model="pose.rightForearm.z" :min="-1" :max="1" :step="0.01" />
      </div>

      <div class="section">
        <div class="section-title">整体</div>
        <SliderGroup label="身体 Y (高度)" v-model="pose.bodyY" :min="0" :max="0.6" :step="0.01" />
        <SliderGroup label="身体旋转 Z" v-model="pose.bodyRotZ" :min="-0.5" :max="0.5" :step="0.01" />
      </div>

      <!-- 导出 -->
      <div class="section">
        <div class="section-title">导出</div>
        <div class="export-btns">
          <button @click="exportJSON">复制 JSON</button>
          <button @click="exportTS">复制 TS 常量</button>
          <button @click="copyStatus = ''">清除</button>
        </div>
        <div v-if="copyStatus" class="copy-status">{{ copyStatus }}</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, onUnmounted, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createBlockHuman, type BlockHumanParts } from '../scene/BlockHuman'

// 滑块组件内联
const SliderGroup = defineComponent({
  props: {
    label: String,
    modelValue: Number,
    min: { type: Number, default: -2 },
    max: { type: Number, default: 2 },
    step: { type: Number, default: 0.01 },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () => h('div', { class: 'slider-row' }, [
      h('label', props.label),
      h('input', {
        type: 'range',
        min: props.min,
        max: props.max,
        step: props.step,
        value: props.modelValue,
        onInput: (e: Event) => emit('update:modelValue', parseFloat((e.target as HTMLInputElement).value)),
      }),
      h('span', { class: 'slider-val' }, props.modelValue?.toFixed(2) ?? '0.00'),
    ])
  },
})

import { defineComponent, h } from 'vue'

const viewportRef = ref<HTMLDivElement>()
let renderer: THREE.WebGLRenderer
let scene: THREE.Scene
let camera: THREE.PerspectiveCamera
let controls: OrbitControls
let parts: BlockHumanParts
let animFrameId = 0

// 姿势数据（默认坐姿 = 用户最终确定的参数）
const pose = reactive({
  leftLeg: { x: -Math.PI / 2, z: 0 },
  rightLeg: { x: -Math.PI / 2, z: 0 },
  leftKnee: { x: Math.PI / 2 },
  rightKnee: { x: Math.PI / 2 },
  leftArm: { x: -1.2, z: -0.2 },
  rightArm: { x: -1.2, z: 0.2 },
  leftForearm: { x: -0.4, z: 0.2 },
  rightForearm: { x: -0.4, z: -0.2 },
  bodyY: 0.22,
  bodyRotZ: 0,
})

const currentPreset = ref('sitting')
const copyStatus = ref('')

// 预设姿势（用户在动作编辑器中确定的最终参数）
const presets = [
  {
    name: 'sitting',
    label: '🪑 坐着',
    values: {
      leftLeg: { x: -Math.PI / 2, z: 0 }, rightLeg: { x: -Math.PI / 2, z: 0 },
      leftKnee: { x: Math.PI / 2 }, rightKnee: { x: Math.PI / 2 },
      leftArm: { x: -1.2, z: -0.2 }, rightArm: { x: -1.2, z: 0.2 },
      leftForearm: { x: -0.4, z: 0.2 }, rightForearm: { x: -0.4, z: -0.2 },
      bodyY: 0.22, bodyRotZ: 0,
    }
  },
  {
    name: 'standing',
    label: '🧍 站立',
    values: {
      leftLeg: { x: 0, z: 0 }, rightLeg: { x: 0, z: 0 },
      leftKnee: { x: 0 }, rightKnee: { x: 0 },
      leftArm: { x: 0, z: 0 }, rightArm: { x: 0, z: 0 },
      leftForearm: { x: 0, z: 0 }, rightForearm: { x: 0, z: 0 },
      bodyY: 0.40, bodyRotZ: 0,
    }
  },
  {
    name: 'walking_L',
    label: '🚶 走路(左)',
    values: {
      leftLeg: { x: 0.02, z: 0 }, rightLeg: { x: -0.47, z: 0 },
      leftKnee: { x: 0.15 }, rightKnee: { x: 0.49 },
      leftArm: { x: -0.45, z: -0.03 }, rightArm: { x: 0.56, z: -0.07 },
      leftForearm: { x: -0.47, z: 0 }, rightForearm: { x: -0.03, z: 0 },
      bodyY: 0.40, bodyRotZ: 0.03,
    }
  },
  {
    name: 'walking_R',
    label: '🚶 走路(右)',
    values: {
      leftLeg: { x: -0.47, z: 0 }, rightLeg: { x: -0.02, z: 0 },
      leftKnee: { x: 0.49 }, rightKnee: { x: 0.15 },
      leftArm: { x: 0.56, z: -0.07 }, rightArm: { x: -0.45, z: 0.03 },
      leftForearm: { x: -0.03, z: 0 }, rightForearm: { x: -0.47, z: 0 },
      bodyY: 0.40, bodyRotZ: -0.03,
    }
  },
]

function applyPreset(p: typeof presets[0]) {
  currentPreset.value = p.name
  const v = p.values
  Object.assign(pose.leftLeg, v.leftLeg)
  Object.assign(pose.rightLeg, v.rightLeg)
  Object.assign(pose.leftKnee, v.leftKnee)
  Object.assign(pose.rightKnee, v.rightKnee)
  Object.assign(pose.leftArm, v.leftArm)
  Object.assign(pose.rightArm, v.rightArm)
  Object.assign(pose.leftForearm, v.leftForearm)
  Object.assign(pose.rightForearm, v.rightForearm)
  pose.bodyY = v.bodyY
  pose.bodyRotZ = v.bodyRotZ
}

function applyPoseToModel() {
  if (!parts) return
  const root = parts.root

  root.position.y = pose.bodyY
  root.rotation.z = pose.bodyRotZ

  parts.leftLegGroup.rotation.set(pose.leftLeg.x, 0, pose.leftLeg.z)
  parts.rightLegGroup.rotation.set(pose.rightLeg.x, 0, pose.rightLeg.z)
  parts.leftKneeGroup.rotation.set(pose.leftKnee.x, 0, 0)
  parts.rightKneeGroup.rotation.set(pose.rightKnee.x, 0, 0)
  parts.leftArmGroup.rotation.set(pose.leftArm.x, 0, pose.leftArm.z)
  parts.rightArmGroup.rotation.set(pose.rightArm.x, 0, pose.rightArm.z)
  parts.leftForearmGroup.rotation.set(pose.leftForearm.x, 0, pose.leftForearm.z)
  parts.rightForearmGroup.rotation.set(pose.rightForearm.x, 0, pose.rightForearm.z)
}

function animate() {
  animFrameId = requestAnimationFrame(animate)
  applyPoseToModel()
  renderer.render(scene, camera)
}

function exportJSON() {
  const data = JSON.parse(JSON.stringify(pose))
  navigator.clipboard.writeText(JSON.stringify(data, null, 2))
  copyStatus.value = '✅ JSON 已复制到剪贴板'
}

function exportTS() {
  const ts = `// 姿势参数 (${currentPreset.value})
const POSE = {
  leftLeg: { x: ${pose.leftLeg.x.toFixed(4)}, z: ${pose.leftLeg.z.toFixed(4)} },
  rightLeg: { x: ${pose.rightLeg.x.toFixed(4)}, z: ${pose.rightLeg.z.toFixed(4)} },
  leftKnee: { x: ${pose.leftKnee.x.toFixed(4)} },
  rightKnee: { x: ${pose.rightKnee.x.toFixed(4)} },
  leftArm: { x: ${pose.leftArm.x.toFixed(4)}, z: ${pose.leftArm.z.toFixed(4)} },
  rightArm: { x: ${pose.rightArm.x.toFixed(4)}, z: ${pose.rightArm.z.toFixed(4)} },
  leftForearm: { x: ${pose.leftForearm.x.toFixed(4)}, z: ${pose.leftForearm.z.toFixed(4)} },
  rightForearm: { x: ${pose.rightForearm.x.toFixed(4)}, z: ${pose.rightForearm.z.toFixed(4)} },
  bodyY: ${pose.bodyY.toFixed(4)},
  bodyRotZ: ${pose.bodyRotZ.toFixed(4)},
}`
  navigator.clipboard.writeText(ts)
  copyStatus.value = '✅ TS 常量已复制到剪贴板'
}

onMounted(() => {
  if (!viewportRef.value) return

  // Three.js 初始化
  scene = new THREE.Scene()
  scene.background = new THREE.Color(0xf0f0f0)

  camera = new THREE.PerspectiveCamera(45, viewportRef.value.clientWidth / viewportRef.value.clientHeight, 0.1, 100)
  camera.position.set(0, 0.5, 1.2)

  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setSize(viewportRef.value.clientWidth, viewportRef.value.clientHeight)
  renderer.setPixelRatio(window.devicePixelRatio)
  renderer.shadowMap.enabled = true
  viewportRef.value.appendChild(renderer.domElement)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 0.3, 0)
  controls.enableDamping = true
  controls.update()

  // 灯光
  const ambient = new THREE.AmbientLight(0xffffff, 0.6)
  scene.add(ambient)
  const dir = new THREE.DirectionalLight(0xffffff, 0.8)
  dir.position.set(2, 3, 2)
  scene.add(dir)

  // 地面网格
  const grid = new THREE.GridHelper(2, 20, 0xcccccc, 0xe0e0e0)
  scene.add(grid)

  // 创建人物
  parts = createBlockHuman({ color: '#38BDF8' })
  scene.add(parts.root)

  // 初始姿势
  applyPreset(presets[0])
  animate()
})

onUnmounted(() => {
  cancelAnimationFrame(animFrameId)
  renderer?.dispose()
  controls?.dispose()
})
</script>

<style scoped>
.pose-editor {
  display: flex;
  height: 100vh;
  width: 100%;
}
.viewport {
  flex: 1;
  min-width: 0;
  background: #f0f0f0;
}
.panel {
  width: 340px;
  overflow-y: auto;
  padding: 16px;
  background: #fff;
  border-left: 1px solid #e0e0e0;
  font-size: 13px;
}
.panel h3 {
  margin: 0 0 12px;
  font-size: 16px;
}
.section {
  margin-bottom: 16px;
  border: 1px solid #eee;
  border-radius: 6px;
  padding: 10px;
}
.section-title {
  font-weight: 600;
  margin-bottom: 8px;
  font-size: 13px;
  color: #333;
}
.preset-btns {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.preset-btns button {
  padding: 4px 10px;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: #fff;
  cursor: pointer;
  font-size: 12px;
}
.preset-btns button.active {
  background: #38BDF8;
  color: #fff;
  border-color: #38BDF8;
}
.slider-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}
.slider-row label {
  width: 80px;
  font-size: 12px;
  color: #555;
  flex-shrink: 0;
}
.slider-row input[type="range"] {
  flex: 1;
  height: 4px;
}
.slider-val {
  width: 40px;
  text-align: right;
  font-family: monospace;
  font-size: 11px;
  color: #666;
}
.export-btns {
  display: flex;
  gap: 6px;
}
.export-btns button {
  padding: 4px 10px;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: #fff;
  cursor: pointer;
  font-size: 12px;
}
.export-btns button:hover {
  background: #f5f5f5;
}
.copy-status {
  margin-top: 6px;
  font-size: 12px;
  color: #22c55e;
}
</style>
