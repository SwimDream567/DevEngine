/**
 * Scene type definitions
 */

export interface AgentVisualConfig {
  id: string
  name: string
  animal: string
  petModel: string
  position: [number, number, number]
  rotation: [number, number, number]
  scale: number
  color: string
  deskPosition: [number, number, number]
}

export interface FurniturePlacement {
  model: string
  position: [number, number, number]
  rotation?: [number, number, number]
  scale?: number
}
