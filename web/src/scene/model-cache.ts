/**
 * Model Cache — Shared GLTF loader and model cache
 * Centralized model loading to avoid duplicate instances
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const loader = new GLTFLoader()
const modelCache = new Map<string, THREE.Group>()

export { modelCache }

export function loadCached(url: string): Promise<THREE.Group> {
  const cached = modelCache.get(url)
  if (cached) return Promise.resolve(cached.clone(true))
  return new Promise((resolve, reject) => {
    loader.load(url, (gltf) => {
      modelCache.set(url, gltf.scene)
      resolve(gltf.scene.clone(true))
    }, undefined, reject)
  })
}
