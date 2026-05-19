/**
 * BlockHuman — 圆角方块风格小人（可动关节版）
 * 坐标原点在臀部，Y轴向上，Z轴朝前（面向桌子）
 *
 * 关节结构：
 *   leftLegGroup / rightLegGroup — 以髋关节为原点，rotation.x 控制大腿前后
 *     └ leftKneeGroup / rightKneeGroup — 以膝关节为原点，rotation.x 控制小腿前后
 *   leftArmGroup / rightArmGroup — 以肩关节为原点，rotation.x 控制上臂
 *     └ leftForearmGroup / rightForearmGroup — 以肘关节为原点
 */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

const SKIN_COLORS = ['#FFDBB4', '#E8B88A', '#D4956A', '#A0704E', '#6B4226']
const HAIR_COLORS = ['#2C1810', '#5A3825', '#8B6914', '#D4A76A', '#F5DEB3']
const PANTS_COLOR = '#2D3748'
const SHOE_COLOR = '#1A202C'

export interface HumanOptions {
  color: string
  skinTone?: number
  hairTone?: number
}

export interface BlockHumanParts {
  root: THREE.Group
  leftLegGroup: THREE.Group
  rightLegGroup: THREE.Group
  leftKneeGroup: THREE.Group
  rightKneeGroup: THREE.Group
  leftArmGroup: THREE.Group
  rightArmGroup: THREE.Group
  leftForearmGroup: THREE.Group
  rightForearmGroup: THREE.Group
}

function rbox(w: number, h: number, d: number, r = 0.02, seg = 2): RoundedBoxGeometry {
  return new RoundedBoxGeometry(w, h, d, seg, r)
}

/**
 * 创建可动关节的方块人物
 * 坐姿：legGroup.rotation.x = -Math.PI/2（大腿水平向前）
 * 站姿：legGroup.rotation.x = 0（大腿垂直向下）
 */
export function createBlockHuman(opts: HumanOptions): BlockHumanParts {
  const g = new THREE.Group()

  const skin = new THREE.MeshStandardMaterial({ color: SKIN_COLORS[opts.skinTone ?? 0], roughness: 0.78, metalness: 0.02 })
  const shirt = new THREE.MeshStandardMaterial({ color: opts.color, roughness: 0.72, metalness: 0.04 })
  const pants = new THREE.MeshStandardMaterial({ color: PANTS_COLOR, roughness: 0.82, metalness: 0.02 })
  const shoe = new THREE.MeshStandardMaterial({ color: SHOE_COLOR, roughness: 0.85, metalness: 0.02 })
  const hair = new THREE.MeshStandardMaterial({ color: HAIR_COLORS[opts.hairTone ?? 1], roughness: 0.88, metalness: 0.01 })
  const eyeW = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.5 })
  const eyeB = new THREE.MeshStandardMaterial({ color: '#1A1A2E', roughness: 0.4 })
  const blushMat = new THREE.MeshStandardMaterial({ color: '#FFB3B3', roughness: 0.9, transparent: true, opacity: 0.45 })
  const mouthMat = new THREE.MeshStandardMaterial({ color: '#C0392B', roughness: 0.7 })
  const jointMat = new THREE.MeshStandardMaterial({ color: opts.color, roughness: 0.7, metalness: 0.04 })

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    if (rx || ry || rz) m.rotation.set(rx, ry, rz)
    g.add(m); return m
  }

  // ═══════════════════════════════════════════════════
  //  BODY（身体 — 固定基准）
  // ═══════════════════════════════════════════════════

  add(rbox(0.17, 0.07, 0.10, 0.03), pants, 0, 0.035, 0.02)    // 骨盆
  add(rbox(0.18, 0.22, 0.10, 0.04), shirt, 0, 0.16, 0.02)    // 躯干

  // ═══════════════════════════════════════════════════
  //  NECK + HEAD（整体缩放 0.9）
  // ═══════════════════════════════════════════════════
  const headGroup = new THREE.Group()
  headGroup.scale.set(0.9, 0.9, 0.9)
  headGroup.position.set(0, 0.27, 0.02)

  const headAdd = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    if (rx || ry || rz) m.rotation.set(rx, ry, rz)
    headGroup.add(m); return m
  }

  headAdd(rbox(0.07, 0.04, 0.07, 0.01), skin, 0, 0.00, 0.00)      // 脖子
  headAdd(rbox(0.22, 0.22, 0.22, 0.05), skin, 0, 0.12, 0.00)      // 头

  // 头发
  headAdd(rbox(0.23, 0.10, 0.23, 0.04), hair, 0, 0.22, -0.01)     // 顶盖
  headAdd(rbox(0.23, 0.14, 0.06, 0.03), hair, 0, 0.16, -0.11)     // 后脑

  // 五官
  headAdd(rbox(0.045, 0.035, 0.012, 0.01), eyeW, -0.055, 0.13, 0.106)
  headAdd(rbox(0.045, 0.035, 0.012, 0.01), eyeW, 0.055, 0.13, 0.106)
  headAdd(rbox(0.022, 0.022, 0.008, 0.005), eyeB, -0.055, 0.13, 0.111)
  headAdd(rbox(0.022, 0.022, 0.008, 0.005), eyeB, 0.055, 0.13, 0.111)
  headAdd(rbox(0.035, 0.022, 0.008, 0.008), blushMat, -0.08, 0.10, 0.105)
  headAdd(rbox(0.035, 0.022, 0.008, 0.008), blushMat, 0.08, 0.10, 0.105)
  headAdd(rbox(0.05, 0.016, 0.01, 0.005), mouthMat, 0, 0.07, 0.107)

  // 耳机
  const epMat = new THREE.MeshStandardMaterial({ color: '#333333', roughness: 0.6, metalness: 0.15 })
  const bandGeo = new THREE.TorusGeometry(0.11, 0.014, 6, 16, Math.PI)
  const bandMesh = new THREE.Mesh(bandGeo, epMat)
  bandMesh.scale.set(1, 0.5, 1)
  bandMesh.position.set(0, 0.23, 0.00)
  headGroup.add(bandMesh)
  headAdd(rbox(0.014, 0.11, 0.014, 0.005), epMat, -0.12, 0.175, 0.00)
  headAdd(rbox(0.014, 0.11, 0.014, 0.005), epMat, 0.12, 0.175, 0.00)
  // 耳罩（椭圆形）
  const earCupGeo = new THREE.SphereGeometry(0.035, 8, 6)
  const leftEarCup = new THREE.Mesh(earCupGeo, epMat)
  leftEarCup.scale.set(0.5, 1, 1)
  leftEarCup.position.set(-0.12, 0.12, 0.00)
  headGroup.add(leftEarCup)
  const rightEarCup = new THREE.Mesh(earCupGeo, epMat)
  rightEarCup.scale.set(0.5, 1, 1)
  rightEarCup.position.set(0.12, 0.12, 0.00)
  headGroup.add(rightEarCup)

  g.add(headGroup)

  // ═══════════════════════════════════════════════════
  //  ARMS — 关节驱动（和腿一样 mesh 沿 Y 向下）
  //
  //  armGroup（肩关节）:
  //    rotation.x = 0        → 手臂自然下垂
  //    rotation.x = -PI/2    → 手臂水平向前（打字）
  //    rotation.z = ±外展角
  //
  //  forearmGroup（肘关节）:
  //    rotation.x = 0        → 前臂沿上臂方向（伸直）
  //    rotation.x = 正值     → 前臂向内弯
  // ═══════════════════════════════════════════════════

  const upperArmLen = 0.13
  const upperArmW = 0.055
  const foreArmLen = 0.11
  const foreArmW = 0.048
  const handW = 0.048

  // ── 左臂 ──
  const leftArmGroup = new THREE.Group()
  leftArmGroup.position.set(-0.10, 0.23, 0.02) // 肩关节位置
  // 默认姿态：坐姿（OfficeScene 中通过动画系统覆盖）
  leftArmGroup.rotation.set(-1.2, 0, -0.2)

  // 肩关节球
  const lShoulderBall = new THREE.Mesh(new THREE.SphereGeometry(0.034, 6, 4), jointMat)
  leftArmGroup.add(lShoulderBall)

  // 上臂方块 — 沿 Y 轴向下，中心在 -len/2
  const lUpperArm = new THREE.Mesh(rbox(upperArmW, upperArmLen, upperArmW, 0.016), shirt)
  lUpperArm.position.set(0, -upperArmLen / 2, 0)
  leftArmGroup.add(lUpperArm)

  // 肘关节子 Group — 在上臂末端
  const leftForearmGroup = new THREE.Group()
  leftForearmGroup.position.set(0, -upperArmLen, 0)
  // 默认坐姿：前臂水平向前时需要补偿旋转
  leftForearmGroup.rotation.set(-0.4, 0, 0.2)

  // 肘关节球
  const lElbowBall = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 4), jointMat)
  leftForearmGroup.add(lElbowBall)

  // 前臂方块 — 沿 Y 轴向下
  const lForearm = new THREE.Mesh(rbox(foreArmW, foreArmLen, foreArmW, 0.014), shirt)
  lForearm.position.set(0, -foreArmLen / 2, 0)
  leftForearmGroup.add(lForearm)

  // 手 — 在前臂末端
  const lHand = new THREE.Mesh(rbox(handW, 0.038, handW, 0.012), skin)
  lHand.position.set(0, -foreArmLen - 0.02, 0)
  leftForearmGroup.add(lHand)

  leftArmGroup.add(leftForearmGroup)
  g.add(leftArmGroup)

  // ── 右臂（镜像 X） ──
  const rightArmGroup = new THREE.Group()
  rightArmGroup.position.set(0.10, 0.23, 0.02)
  rightArmGroup.rotation.set(-1.2, 0, 0.2)

  const rShoulderBall = new THREE.Mesh(new THREE.SphereGeometry(0.034, 6, 4), jointMat)
  rightArmGroup.add(rShoulderBall)

  const rUpperArm = new THREE.Mesh(rbox(upperArmW, upperArmLen, upperArmW, 0.016), shirt)
  rUpperArm.position.set(0, -upperArmLen / 2, 0)
  rightArmGroup.add(rUpperArm)

  const rightForearmGroup = new THREE.Group()
  rightForearmGroup.position.set(0, -upperArmLen, 0)
  rightForearmGroup.rotation.set(-0.4, 0, -0.2)

  const rElbowBall = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 4), jointMat)
  rightForearmGroup.add(rElbowBall)

  const rForearm = new THREE.Mesh(rbox(foreArmW, foreArmLen, foreArmW, 0.014), shirt)
  rForearm.position.set(0, -foreArmLen / 2, 0)
  rightForearmGroup.add(rForearm)

  const rHand = new THREE.Mesh(rbox(handW, 0.038, handW, 0.012), skin)
  rHand.position.set(0, -foreArmLen - 0.02, 0)
  rightForearmGroup.add(rHand)

  rightArmGroup.add(rightForearmGroup)
  g.add(rightArmGroup)

  // ═══════════════════════════════════════════════════
  //  LEGS — 以髋关节为原点的可旋转 Group
  //
  //  坐姿：rotation.x = -PI/2（大腿从垂直旋到水平向前）
  //  站姿：rotation.x = 0（大腿自然垂直向下）
  //  走路：rotation.x 在 -0.3~0.3 间交替摆动
  //
  //  Group 内部坐标：Y轴向下=大腿方向，Z轴=小腿方向
  //  大腿方块：(0, -大腿半长, 0)，长度沿 Y
  //  膝关节Group 在大腿末端
  //  小腿方块在膝关节Group内：(0, -小腿半长, 0)
  // ═══════════════════════════════════════════════════

  const thighLen = 0.18   // 大腿长度
  const shinLen = 0.18    // 小腿长度
  const footH = 0.04      // 鞋高
  const thighW = 0.085    // 大腿宽度
  const shinW = 0.075     // 小腿宽度

  // ── 左腿 Group ──
  const leftLegGroup = new THREE.Group()
  leftLegGroup.position.set(-0.045, 0.00, 0.02)  // 髋关节世界位置（前移一点）
  // 默认坐姿：大腿水平向前（绕X轴旋转-90度）
  leftLegGroup.rotation.x = -Math.PI / 2

  // 髋关节球
  const lHipBall = new THREE.Mesh(new THREE.SphereGeometry(0.050, 6, 4), pants)
  lHipBall.position.set(0, 0, 0)
  leftLegGroup.add(lHipBall)

  // 大腿方块 — 在 Group 内沿 Y 轴向下
  const lThigh = new THREE.Mesh(rbox(thighW, thighLen, thighW, 0.02), pants)
  lThigh.position.set(0, -thighLen / 2, 0)
  leftLegGroup.add(lThigh)

  // 膝关节子 Group — 在大腿末端
  const leftKneeGroup = new THREE.Group()
  leftKneeGroup.position.set(0, -thighLen, 0)
  // 坐姿时膝关节也要补偿旋转，使小腿垂直向下
  leftKneeGroup.rotation.x = Math.PI / 2

  // 膝关节球
  const lKneeBall = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), pants)
  lKneeBall.position.set(0, 0, 0)
  leftKneeGroup.add(lKneeBall)

  // 小腿方块 — 在膝Group内沿 Y 轴向下
  const lShin = new THREE.Mesh(rbox(shinW, shinLen, shinW, 0.018), pants)
  lShin.position.set(0, -shinLen / 2, 0)
  leftKneeGroup.add(lShin)

  // 鞋
  const lFoot = new THREE.Mesh(rbox(0.08, footH, 0.12, 0.016), shoe)
  lFoot.position.set(0, -shinLen - footH / 2, 0.02)
  leftKneeGroup.add(lFoot)

  leftLegGroup.add(leftKneeGroup)
  g.add(leftLegGroup)

  // ── 右腿 Group（镜像 X） ──
  const rightLegGroup = new THREE.Group()
  rightLegGroup.position.set(0.045, 0.00, 0.02)
  rightLegGroup.rotation.x = -Math.PI / 2

  const rHipBall = new THREE.Mesh(new THREE.SphereGeometry(0.050, 6, 4), pants)
  rHipBall.position.set(0, 0, 0)
  rightLegGroup.add(rHipBall)

  const rThigh = new THREE.Mesh(rbox(thighW, thighLen, thighW, 0.02), pants)
  rThigh.position.set(0, -thighLen / 2, 0)
  rightLegGroup.add(rThigh)

  const rightKneeGroup = new THREE.Group()
  rightKneeGroup.position.set(0, -thighLen, 0)
  rightKneeGroup.rotation.x = Math.PI / 2

  const rKneeBall = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), pants)
  rKneeBall.position.set(0, 0, 0)
  rightKneeGroup.add(rKneeBall)

  const rShin = new THREE.Mesh(rbox(shinW, shinLen, shinW, 0.018), pants)
  rShin.position.set(0, -shinLen / 2, 0)
  rightKneeGroup.add(rShin)

  const rFoot = new THREE.Mesh(rbox(0.08, footH, 0.12, 0.016), shoe)
  rFoot.position.set(0, -shinLen - footH / 2, 0.02)
  rightKneeGroup.add(rFoot)

  rightLegGroup.add(rightKneeGroup)
  g.add(rightLegGroup)

  // Shadows — only on large meshes, skip tiny decorative ones (eyes, blush, mouth, joints)
  g.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.receiveShadow = true
      const geo = c.geometry
      const bbox = geo.boundingBox || (geo.computeBoundingBox(), geo.boundingBox)
      if (bbox) {
        const size = new THREE.Vector3()
        bbox.getSize(size)
        c.castShadow = size.x > 0.04 && size.y > 0.04 && size.z > 0.04
      }
    }
  })

  return {
    root: g,
    leftLegGroup,
    rightLegGroup,
    leftKneeGroup,
    rightKneeGroup,
    leftArmGroup,
    rightArmGroup,
    leftForearmGroup,
    rightForearmGroup,
  }
}

export function isHumanMode(animal: string): boolean {
  return animal === 'human'
}
