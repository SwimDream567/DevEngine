/**
 * Procedural Textures — Canvas-generated wood and wall textures
 */
import * as THREE from 'three'

/** 程序生成木纹 Canvas 纹理 */
export function createWoodTexture(): THREE.CanvasTexture {
  const w = 512, h = 512
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')!

  // Base color — warm light wood
  ctx.fillStyle = '#D4B896'
  ctx.fillRect(0, 0, w, h)

  // Wood grain lines
  for (let i = 0; i < 120; i++) {
    const y = Math.random() * h
    const alpha = 0.03 + Math.random() * 0.08
    ctx.strokeStyle = `rgba(139, 109, 72, ${alpha})`
    ctx.lineWidth = 0.5 + Math.random() * 2
    ctx.beginPath()
    ctx.moveTo(0, y)
    let cx = 0
    while (cx < w) {
      cx += 10 + Math.random() * 20
      const cy = y + (Math.random() - 0.5) * 4
      ctx.lineTo(cx, cy)
    }
    ctx.stroke()
  }

  // Plank seams
  const plankH = h / 7
  ctx.strokeStyle = 'rgba(100, 75, 45, 0.25)'
  ctx.lineWidth = 1.5
  for (let i = 1; i < 7; i++) {
    const y = i * plankH + (Math.random() - 0.5) * 2
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
  }

  // Knots
  for (let i = 0; i < 3; i++) {
    const kx = 50 + Math.random() * (w - 100)
    const ky = 50 + Math.random() * (h - 100)
    const kr = 3 + Math.random() * 6
    const grad = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr)
    grad.addColorStop(0, 'rgba(120, 85, 50, 0.35)')
    grad.addColorStop(1, 'rgba(120, 85, 50, 0)')
    ctx.fillStyle = grad
    ctx.beginPath(); ctx.arc(kx, ky, kr, 0, Math.PI * 2); ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 程序生成墙面 Canvas 纹理（细微颗粒质感） */
export function createWallTexture(baseColor = '#F2F5F8'): THREE.CanvasTexture {
  const w = 256, h = 256
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = baseColor
  ctx.fillRect(0, 0, w, h)

  // Noise grain
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const v = Math.random() * 12 - 6
      const a = Math.abs(v) / 255
      ctx.fillStyle = v > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`
      ctx.fillRect(x, y, 2, 2)
    }
  }

  // Horizontal brush strokes
  for (let i = 0; i < 40; i++) {
    const y = Math.random() * h
    const alpha = 0.01 + Math.random() * 0.03
    ctx.strokeStyle = `rgba(180, 190, 200, ${alpha})`
    ctx.lineWidth = 1 + Math.random() * 3
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(w, y + (Math.random() - 0.5) * 3)
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}
