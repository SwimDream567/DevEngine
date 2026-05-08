/**
 * Pixel sprite data — directly from pixel-agents (MIT License)
 * https://github.com/MaximonVT/pixel-agents
 *
 * 角色: 16×24 模板 + 6 调色板
 * 家具: 桌子/椅子/显示器/台灯/植物/书架
 */

export type SpriteData = string[][]

const _ = ''
const H = 'hair' as const
const K = 'skin' as const
const S = 'shirt' as const
const P = 'pants' as const
const O = 'shoes' as const
const E = '#FFFFFF'
type Cell = typeof H | typeof K | typeof S | typeof P | typeof O | typeof E | typeof _

interface Palette { skin: string; shirt: string; pants: string; hair: string; shoes: string }

export const PALETTES: readonly Palette[] = [
  { skin: '#FFCC99', shirt: '#4488CC', pants: '#334466', hair: '#553322', shoes: '#222222' },
  { skin: '#FFCC99', shirt: '#CC4444', pants: '#333333', hair: '#FFD700', shoes: '#222222' },
  { skin: '#DEB887', shirt: '#44AA66', pants: '#334444', hair: '#222222', shoes: '#333333' },
  { skin: '#FFCC99', shirt: '#AA55CC', pants: '#443355', hair: '#AA4422', shoes: '#222222' },
  { skin: '#DEB887', shirt: '#CCAA33', pants: '#444433', hair: '#553322', shoes: '#333333' },
  { skin: '#FFCC99', shirt: '#FF8844', pants: '#443322', hair: '#111111', shoes: '#222222' },
]

function resolve(t: Cell[][], p: Palette): SpriteData {
  return t.map(row => row.map(c => {
    if (c === _) return ''
    if (c === E) return E
    if (c === H) return p.hair
    if (c === K) return p.skin
    if (c === S) return p.shirt
    if (c === P) return p.pants
    if (c === O) return p.shoes
    return c
  }))
}

// ── 角色模板 (DOWN 面向) ──

const T_DOWN_TYPE_1: Cell[][] = [
  [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
  [_,_,_,_,_,_,H,H,H,H,_,_,_,_,_,_],[_,_,_,_,_,H,H,H,H,H,H,_,_,_,_,_],
  [_,_,_,_,_,H,H,H,H,H,H,_,_,_,_,_],[_,_,_,_,_,K,K,K,K,K,K,_,_,_,_,_],
  [_,_,_,_,_,K,E,K,K,E,K,_,_,_,_,_],[_,_,_,_,_,K,K,K,K,K,K,_,_,_,_,_],
  [_,_,_,_,_,K,K,K,K,K,K,_,_,_,_,_],[_,_,_,_,_,_,S,S,S,S,_,_,_,_,_,_],
  [_,_,_,_,_,S,S,S,S,S,S,_,_,_,_,_],[_,_,_,_,S,S,S,S,S,S,S,S,_,_,_,_],
  [_,_,_,K,K,S,S,S,S,S,S,K,K,_,_,_],[_,_,_,_,K,S,S,S,S,S,S,K,_,_,_,_],
  [_,_,_,_,_,S,S,S,S,S,S,_,_,_,_,_],[_,_,_,_,_,_,P,P,P,P,_,_,_,_,_,_],
  [_,_,_,_,_,P,P,P,P,P,P,_,_,_,_,_],[_,_,_,_,_,P,P,P,P,P,P,_,_,_,_,_],
  [_,_,_,_,_,P,P,_,_,P,P,_,_,_,_,_],[_,_,_,_,_,O,O,_,_,O,O,_,_,_,_,_],
  [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
  [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
]

const T_DOWN_TYPE_2: Cell[][] = [
  [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
  [_,_,_,_,_,_,H,H,H,H,_,_,_,_,_,_],[_,_,_,_,_,H,H,H,H,H,H,_,_,_,_,_],
  [_,_,_,_,_,H,H,H,H,H,H,_,_,_,_,_],[_,_,_,_,_,K,K,K,K,K,K,_,_,_,_,_],
  [_,_,_,_,_,K,E,K,K,E,K,_,_,_,_,_],[_,_,_,_,_,K,K,K,K,K,K,_,_,_,_,_],
  [_,_,_,_,_,K,K,K,K,K,K,_,_,_,_,_],[_,_,_,_,_,_,S,S,S,S,_,_,_,_,_,_],
  [_,_,_,_,_,S,S,S,S,S,S,_,_,_,_,_],[_,_,_,_,S,S,S,S,S,S,S,S,_,_,_,_],
  [_,_,_,_,K,S,S,S,S,S,S,K,K,_,_,_],[_,_,_,_,K,S,S,S,S,S,S,_,K,_,_,_],
  [_,_,_,_,_,S,S,S,S,S,S,_,_,_,_,_],[_,_,_,_,_,_,P,P,P,P,_,_,_,_,_,_],
  [_,_,_,_,_,P,P,P,P,P,P,_,_,_,_,_],[_,_,_,_,_,P,P,P,P,P,P,_,_,_,_,_],
  [_,_,_,_,_,P,P,_,_,P,P,_,_,_,_,_],[_,_,_,_,_,O,O,_,_,O,O,_,_,_,_,_],
  [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
  [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
]

const T_DOWN_IDLE: Cell[][] = [
  [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
  [_,_,_,_,_,_,H,H,H,H,_,_,_,_,_,_],[_,_,_,_,_,H,H,H,H,H,H,_,_,_,_,_],
  [_,_,_,_,_,H,H,H,H,H,H,_,_,_,_,_],[_,_,_,_,_,K,K,K,K,K,K,_,_,_,_,_],
  [_,_,_,_,_,K,E,K,K,E,K,_,_,_,_,_],[_,_,_,_,_,K,K,K,K,K,K,_,_,_,_,_],
  [_,_,_,_,_,K,K,K,K,K,K,_,_,_,_,_],[_,_,_,_,_,_,S,S,S,S,_,_,_,_,_,_],
  [_,_,_,_,_,S,S,S,S,S,S,_,_,_,_,_],[_,_,_,_,S,S,S,S,S,S,S,S,_,_,_,_],
  [_,_,_,_,S,S,S,S,S,S,S,S,_,_,_,_],[_,_,_,_,K,S,S,S,S,S,S,K,_,_,_,_],
  [_,_,_,_,_,S,S,S,S,S,S,_,_,_,_,_],[_,_,_,_,_,_,P,P,P,P,_,_,_,_,_,_],
  [_,_,_,_,_,P,P,P,P,P,P,_,_,_,_,_],[_,_,_,_,_,P,P,P,P,P,P,_,_,_,_,_],
  [_,_,_,_,_,P,P,_,_,P,P,_,_,_,_,_],[_,_,_,_,_,O,O,_,_,O,O,_,_,_,_,_],
  [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
  [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
]

// ── 家具 Sprite ──

export const FURNITURE = {
  /** 椅子 16×16 */
  chair: (() => {
    const D='#6B4E0A',B='#5C3D0A',S='#A07828',W='#8B6914'
    return [
      [_,_,_,_,_,D,D,D,D,D,D,_,_,_,_,_],[_,_,_,_,D,B,B,B,B,B,B,D,_,_,_,_],
      [_,_,_,_,D,B,S,S,S,S,B,D,_,_,_,_],[_,_,_,_,D,B,S,S,S,S,B,D,_,_,_,_],
      [_,_,_,_,D,B,S,S,S,S,B,D,_,_,_,_],[_,_,_,_,D,B,S,S,S,S,B,D,_,_,_,_],
      [_,_,_,_,D,B,S,S,S,S,B,D,_,_,_,_],[_,_,_,_,D,B,S,S,S,S,B,D,_,_,_,_],
      [_,_,_,_,D,B,S,S,S,S,B,D,_,_,_,_],[_,_,_,_,D,B,B,B,B,B,B,D,_,_,_,_],
      [_,_,_,_,_,D,D,D,D,D,D,_,_,_,_,_],[_,_,_,_,_,_,D,W,W,D,_,_,_,_,_,_],
      [_,_,_,_,_,_,D,W,W,D,_,_,_,_,_,_],[_,_,_,_,_,D,D,D,D,D,D,_,_,_,_,_],
      [_,_,_,_,_,D,_,_,_,_,D,_,_,_,_,_],[_,_,_,_,_,D,_,_,_,_,D,_,_,_,_,_],
    ] as SpriteData
  })(),
  /** 电脑显示器 16×16 */
  pc: (() => {
    const F='#555555',Sc='#3A3A5C',B='#6688CC',D='#444444'
    return [
      [_,_,_,F,F,F,F,F,F,F,F,F,F,_,_,_],[_,_,_,F,Sc,Sc,Sc,Sc,Sc,Sc,Sc,Sc,F,_,_,_],
      [_,_,_,F,Sc,B,B,B,B,B,B,Sc,F,_,_,_],[_,_,_,F,Sc,B,B,B,B,B,B,Sc,F,_,_,_],
      [_,_,_,F,Sc,B,B,B,B,B,B,Sc,F,_,_,_],[_,_,_,F,Sc,B,B,B,B,B,B,Sc,F,_,_,_],
      [_,_,_,F,Sc,B,B,B,B,B,B,Sc,F,_,_,_],[_,_,_,F,Sc,B,B,B,B,B,B,Sc,F,_,_,_],
      [_,_,_,F,Sc,Sc,Sc,Sc,Sc,Sc,Sc,Sc,F,_,_,_],[_,_,_,F,F,F,F,F,F,F,F,F,F,_,_,_],
      [_,_,_,_,_,_,_,D,D,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,D,D,_,_,_,_,_,_,_],
      [_,_,_,_,_,_,D,D,D,D,_,_,_,_,_,_],[_,_,_,_,_,D,D,D,D,D,D,_,_,_,_,_],
      [_,_,_,_,_,D,D,D,D,D,D,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
    ] as SpriteData
  })(),
  /** 台灯 16×16 */
  lamp: (() => {
    const Y='#FFDD55',L='#FFEE88',D='#888888',B='#555555',G='#FFFFCC'
    return [
      [_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],[_,_,_,_,_,_,G,G,G,G,_,_,_,_,_,_],
      [_,_,_,_,_,G,Y,Y,Y,Y,G,_,_,_,_,_],[_,_,_,_,G,Y,Y,L,L,Y,Y,G,_,_,_,_],
      [_,_,_,_,Y,Y,L,L,L,L,Y,Y,_,_,_,_],[_,_,_,_,Y,Y,L,L,L,L,Y,Y,_,_,_,_],
      [_,_,_,_,_,Y,Y,Y,Y,Y,Y,_,_,_,_,_],[_,_,_,_,_,_,D,D,D,D,_,_,_,_,_,_],
      [_,_,_,_,_,_,_,D,D,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,D,D,_,_,_,_,_,_,_],
      [_,_,_,_,_,_,_,D,D,_,_,_,_,_,_,_],[_,_,_,_,_,_,_,D,D,_,_,_,_,_,_,_],
      [_,_,_,_,_,_,D,D,D,D,_,_,_,_,_,_],[_,_,_,_,_,B,B,B,B,B,B,_,_,_,_,_],
      [_,_,_,_,_,B,B,B,B,B,B,_,_,_,_,_],[_,_,_,_,_,_,_,_,_,_,_,_,_,_,_,_],
    ] as SpriteData
  })(),
  /** 植物 16×16 */
  plant: (() => {
    const G='#3D8B37',D='#2D6B27',T='#6B4E0A',P='#B85C3A',R='#8B4422'
    return [
      [_,_,_,_,_,_,G,G,_,_,_,_,_,_,_,_],[_,_,_,_,_,G,G,G,G,_,_,_,_,_,_,_],
      [_,_,_,_,G,G,D,G,G,G,_,_,_,_,_,_],[_,_,_,G,G,D,G,G,D,G,G,_,_,_,_],
      [_,_,G,G,G,G,G,G,G,G,G,G,_,_,_,_],[_,G,G,D,G,G,G,G,G,G,D,G,G,_,_,_],
      [_,G,G,G,G,D,G,G,D,G,G,G,G,_,_,_],[_,_,G,G,G,G,G,G,G,G,G,G,_,_,_,_],
      [_,_,_,G,G,G,D,G,G,G,G,_,_,_,_,_],[_,_,_,_,G,G,G,G,G,G,_,_,_,_,_,_],
      [_,_,_,_,_,G,G,G,G,_,_,_,_,_,_,_],[_,_,_,_,_,_,T,T,_,_,_,_,_,_,_,_],
      [_,_,_,_,_,_,T,T,_,_,_,_,_,_,_,_],[_,_,_,_,R,R,R,R,R,_,_,_,_,_,_,_],
      [_,_,_,R,P,P,P,P,P,R,_,_,_,_,_,_],[_,_,_,R,R,R,R,R,R,_,_,_,_,_,_,_],
    ] as SpriteData
  })(),
  /** 书架 16×16 (缩略版) */
  bookshelf: (() => {
    const W='#8B6914',D='#6B4E0A',R='#CC4444',B='#4477AA',G='#44AA66',Y='#CCAA33'
    return [
      [_,W,W,W,W,W,W,W,W,W,W,W,W,W,W,_],[W,D,D,D,D,D,D,D,D,D,D,D,D,D,D,W],
      [W,D,R,R,B,B,G,G,Y,Y,R,R,B,B,D,W],[W,D,R,R,B,B,G,G,Y,Y,R,R,B,B,D,W],
      [W,D,R,R,B,B,G,G,Y,Y,R,R,B,B,D,W],[W,D,R,R,B,B,G,G,Y,Y,R,R,B,B,D,W],
      [W,W,W,W,W,W,W,W,W,W,W,W,W,W,W,W],[W,D,D,D,D,D,D,D,D,D,D,D,D,D,D,W],
      [W,D,Y,Y,B,B,G,G,R,R,Y,Y,B,B,D,W],[W,D,Y,Y,B,B,G,G,R,R,Y,Y,B,B,D,W],
      [W,D,Y,Y,B,B,G,G,R,R,Y,Y,B,B,D,W],[W,D,Y,Y,B,B,G,G,R,R,Y,Y,B,B,D,W],
      [W,W,W,W,W,W,W,W,W,W,W,W,W,W,W,W],[W,D,D,D,D,D,D,D,D,D,D,D,D,D,D,W],
      [W,D,D,D,D,D,D,D,D,D,D,D,D,D,D,W],[_,W,W,W,W,W,W,W,W,W,W,W,W,W,W,_],
    ] as SpriteData
  })(),
}

// ── 公开 API ──

export function getCharSprite(paletteIdx: number, action: 'typing' | 'idle', frame: number): SpriteData {
  const p = PALETTES[paletteIdx % PALETTES.length]
  if (action === 'typing') {
    return frame % 2 === 0 ? resolve(T_DOWN_TYPE_1, p) : resolve(T_DOWN_TYPE_2, p)
  }
  return resolve(T_DOWN_IDLE, p)
}

/** Agent key → 调色板映射 */
const MAP: Record<string, number> = {
  planner: 0, scaffold: 1, backend_coder: 2,
  frontend_coder: 3, api_tester: 4, ui_tester: 5, reviewer: 0,
}
export function agentPalette(key: string): number { return MAP[key] ?? 0 }

// ── Canvas 缓存 ──
const cache = new WeakMap<SpriteData, HTMLCanvasElement>()

export function spriteToCanvas(sprite: SpriteData, zoom: number): HTMLCanvasElement {
  const c = cache.get(sprite)
  if (c) return c
  const rows = sprite.length, cols = sprite[0].length
  const cv = document.createElement('canvas')
  cv.width = cols * zoom; cv.height = rows * zoom
  const ctx = cv.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  for (let r = 0; r < rows; r++)
    for (let c2 = 0; c2 < cols; c2++) {
      const color = sprite[r][c2]
      if (!color) continue
      ctx.fillStyle = color
      ctx.fillRect(c2 * zoom, r * zoom, zoom, zoom)
    }
  cache.set(sprite, cv)
  return cv
}
