/**
 * Office Scene Theme — Scandinavian Warm Minimalism
 * Ported from cube-pets-office
 */
import * as THREE from 'three'

export const OFFICE_COLORS = {
  sceneBackground: '#F8FBFF',
  ambient: '#FFFFFF',
  hemisphereSky: '#FBFDFF',
  hemisphereGround: '#DDEAF5',
  keyLight: '#FFFFFF',
  fillLight: '#EAF6FF',
  practicalLight: '#DDF3FF',
  floorBase: '#F3F7FB',
  floorInset: '#EAF1F7',
  floorGlass: '#FFFFFF',
  floorLine: '#94A3B8',
  wall: '#F7FAFC',
  wallSide: '#EEF4F8',
  wallTrim: '#DCE8F2',
  panel: '#EDF4FA',
  panelFrame: '#C9D8E6',
  furniture: '#E2EAF3',
  furnitureAlt: '#D7E2EC',
  furnitureTrim: '#C2D1DE',
  fabric: '#E8EEF7',
  rug: '#E6F0F8',
  plant: '#9BE8D3',
  book: '#DDE9F5',
  paper: '#FFFFFF',
  screen: '#132238',
  cyan: '#38BDF8',
  mint: '#2DD4BF',
  violet: '#A78BFA',
  rose: '#FB7185',
  green: '#34D399',
  slate: '#64748B',
} as const

export const DEPARTMENT_COLORS = [
  OFFICE_COLORS.cyan,
  OFFICE_COLORS.violet,
  OFFICE_COLORS.mint,
  OFFICE_COLORS.rose,
] as const

type ThemeableMaterial = THREE.Material & {
  color?: THREE.Color
  emissive?: THREE.Color
  emissiveIntensity?: number
  envMapIntensity?: number
  metalness?: number
  opacity?: number
  roughness?: number
  transparent?: boolean
}

function includesAny(value: string, needles: string[]) {
  return needles.some(n => value.includes(n))
}

function setColor(mat: ThemeableMaterial, color: string) {
  if (mat.color) mat.color.set(color)
}

export function rethemeFurnitureMaterial(
  material: THREE.Material,
  meshName: string,
  url: string
) {
  const m = material as ThemeableMaterial
  const key = `${url} ${meshName} ${material.name}`.toLowerCase()

  if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 0.24
  if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, 0.72)
  if (typeof m.metalness === 'number') m.metalness = Math.min(m.metalness, 0.18)

  if (includesAny(key, ['screen', 'display', 'monitor', 'keyboard', 'mouse'])) {
    setColor(m, OFFICE_COLORS.screen)
    if (m.emissive) {
      m.emissive.set(OFFICE_COLORS.cyan)
      m.emissiveIntensity = includesAny(key, ['screen', 'display', 'monitor']) ? 0.22 : 0.08
    }
    if (typeof m.roughness === 'number') m.roughness = 0.38
    if (typeof m.metalness === 'number') m.metalness = 0.16
    return
  }

  if (includesAny(key, ['floor', 'rug'])) {
    setColor(m, key.includes('rug') ? '#1C1C1C' : OFFICE_COLORS.floorInset)
    if (typeof m.roughness === 'number') m.roughness = 0.9
    if (typeof m.metalness === 'number') m.metalness = 0.04
    return
  }

  if (includesAny(key, ['wall', 'doorway', 'window'])) {
    setColor(m, includesAny(key, ['corner', 'frame', 'doorway']) ? OFFICE_COLORS.wallTrim : OFFICE_COLORS.wall)
    if (typeof m.roughness === 'number') m.roughness = 0.86
    return
  }

  if (includesAny(key, ['plant', 'leaf', 'leaves'])) {
    setColor(m, OFFICE_COLORS.plant)
    if (m.emissive) { m.emissive.set(OFFICE_COLORS.mint); m.emissiveIntensity = 0.03 }
    return
  }

  if (includesAny(key, ['book', 'paper', 'document'])) {
    setColor(m, key.includes('paper') ? '#FFFFFF' : OFFICE_COLORS.book)
    return
  }

  if (includesAny(key, ['chair', 'sofa', 'lounge'])) {
    setColor(m, '#1C1C1C')
    return
  }

  if (includesAny(key, ['lamp', 'light'])) {
    setColor(m, OFFICE_COLORS.wallTrim)
    if (m.emissive) { m.emissive.set('#DDF3FF'); m.emissiveIntensity = 0.16 }
    if (typeof m.metalness === 'number') m.metalness = 0.22
    return
  }

  if (includesAny(key, ['desk', 'table', 'bookcase', 'shelf', 'storage', 'cabinet'])) {
    setColor(m, OFFICE_COLORS.furniture)
    return
  }

  setColor(m, OFFICE_COLORS.furnitureAlt)
}
