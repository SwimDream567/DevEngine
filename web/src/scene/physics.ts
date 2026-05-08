/**
 * PhysicsWorld — Rapier 3D physics wrapper for DevEngine office scene
 *
 * Replaces hand-written circle+rect collision with Rapier WASM engine.
 * - Obstacles: Fixed rigid bodies (cuboid / ball)
 * - Agents:    KinematicPositionBased rigid bodies (capsule)
 * - Gravity:   (0, 0, 0) — top-down office, no vertical physics
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { type Obstacle } from './obstacles'
import { STAND_Y } from './constants'

/** Agent capsule parameters (half-height 0.15, hemisphere radius 0.12) */
export const CAPSULE_HALF_HEIGHT = 0.15
export const CAPSULE_RADIUS = 0.12

/**
 * Effective XZ radius for agent-agent separation in Rapier physics.
 * NOTE: This is the 3D capsule radius. For 2D XZ-plane collision and NavGrid,
 * use AGENT_RADIUS from constants.ts instead.
 */
export const PHYSICS_AGENT_RADIUS = CAPSULE_RADIUS

/** Height at which obstacle colliders sit on the XZ plane */
const OBSTACLE_Y = 0.5

export interface AgentEntry {
  body: RAPIER.RigidBody
  collider: RAPIER.Collider
  /** Track whether the agent collided in the last step */
  collided: boolean
}

export class PhysicsWorld {
  world: RAPIER.World | null = null
  agents: Map<string, AgentEntry> = new Map()
  obstacleBodies: RAPIER.RigidBody[] = []

  /**
   * Async init: load WASM, create World with zero gravity.
   * Must be called (and awaited) before any other method.
   */
  async init(): Promise<void> {
    await RAPIER.init()

    const gravity = { x: 0, y: 0, z: 0 }
    this.world = new RAPIER.World(gravity)
    this.agents = new Map()
    this.obstacleBodies = []
  }

  /**
   * Set the simulation timestep (default 1/60).
   * Must be called after init().
   */
  setTimestep(dt: number): void {
    if (this.world) {
      this.world.timestep = dt
    }
  }

  /**
   * Build fixed rigid bodies from obstacle data.
   * - Circle (r present)  -> ball(radius)
   * - Rectangle (hw+hd)   -> cuboid(hw, halfH, hd)
   *
   * Rigid bodies are placed at Y = OBSTACLE_Y (0.5). The cuboid half-height
   * is OBSTACLE_Y / 2 so the bottom touches the floor plane.
   * Agent capsule centre is at STAND_Y (0.4) so both overlap in Y.
   */
  createObstacleColliders(obstacles: Obstacle[]): void {
    if (!this.world) throw new Error('PhysicsWorld not initialised — call init() first')

    for (const obs of obstacles) {
      const bodyDesc = RAPIER.RigidBodyDesc.fixed()
      const halfH = OBSTACLE_Y / 2

      if (obs.r !== undefined) {
        // Circle obstacle -> ball
        bodyDesc.setTranslation(obs.x, OBSTACLE_Y, obs.z)
        const body = this.world.createRigidBody(bodyDesc)

        const colliderDesc = RAPIER.ColliderDesc.ball(obs.r)
          .setTranslation(0, 0, 0)
        this.world.createCollider(colliderDesc, body)
        this.obstacleBodies.push(body)
      } else if (obs.hw !== undefined && obs.hd !== undefined) {
        // Rectangle obstacle -> cuboid (with optional rounded corners)
        bodyDesc.setTranslation(obs.x, OBSTACLE_Y, obs.z)
        const body = this.world.createRigidBody(bodyDesc)

        const cr = obs.cr ?? 0
        let colliderDesc: RAPIER.ColliderDesc
        if (cr > 0) {
          // Rounded rectangle -> roundCuboid
          colliderDesc = RAPIER.ColliderDesc.roundCuboid(obs.hw, halfH, obs.hd, cr)
        } else {
          colliderDesc = RAPIER.ColliderDesc.cuboid(obs.hw, halfH, obs.hd)
        }
        colliderDesc.setTranslation(0, 0, 0)
        this.world.createCollider(colliderDesc, body)
        this.obstacleBodies.push(body)
      }
    }
  }

  /**
   * Register a kinematic agent with a capsule collider.
   * Uses KinematicPositionBased so the caller controls position each frame.
   * CCD is enabled to prevent tunnelling through thin walls.
   */
  registerAgent(key: string, x: number, z: number): void {
    if (!this.world) throw new Error('PhysicsWorld not initialised — call init() first')

    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(x, STAND_Y, z)
      .setCcdEnabled(true)
    const body = this.world.createRigidBody(bodyDesc)

    const colliderDesc = RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS)
      .setTranslation(0, 0, 0)
    const collider = this.world.createCollider(colliderDesc, body)

    this.agents.set(key, { body, collider, collided: false })
  }

  /**
   * Step the physics world forward.
   * Returns a map of agent key -> { x, z, collided } for position sync.
   *
   * For kinematic agents, Rapier does not push them out of overlaps
   * automatically. We detect penetration via contact pair queries and
   * report `collided` so the caller can apply resolution logic.
   */
  step(): Map<string, { x: number; z: number; collided: boolean }> {
    if (!this.world) return new Map()

    // Reset collision flags
    for (const entry of this.agents.values()) {
      entry.collided = false
    }

    this.world.step()

    const results = new Map<string, { x: number; z: number; collided: boolean }>()

    for (const [key, entry] of this.agents) {
      const pos = entry.body.translation()
      const x = pos.x
      const z = pos.z

      // Check if this agent is in contact with any obstacle
      entry.collided = this.isAgentColliding(key)

      results.set(key, { x, z, collided: entry.collided })
    }

    return results
  }

  /**
   * Set the target position for a kinematic agent.
   * The body will teleport to this position on the next step().
   * Collision detection runs against the new position.
   */
  setAgentPosition(key: string, x: number, z: number): void {
    const entry = this.agents.get(key)
    if (!entry) return
    const pos = entry.body.translation()
    entry.body.setNextKinematicTranslation({ x, y: pos.y, z })
  }

  /**
   * Read the current position of an agent after stepping.
   */
  getAgentPosition(key: string): { x: number; z: number } | null {
    const entry = this.agents.get(key)
    if (!entry) return null
    const pos = entry.body.translation()
    return { x: pos.x, z: pos.z }
  }

  /**
   * Cast the agent's capsule shape along a direction and find the maximum
   * distance it can travel before hitting an obstacle.
   *
   * Uses Rapier's World.castShape for a "sweep test" — the shape is moved
   * virtually along the direction and the first Time Of Impact (TOI) is
   * returned. This is the core of the "detect before move" collision strategy.
   *
   * @param key - Agent key registered via registerAgent()
   * @param dirX - Normalized X component of movement direction
   * @param dirZ - Normalized Z component of movement direction
   * @param maxDist - Maximum distance to test
   * @returns null if no collision within maxDist, otherwise { distance, normalX, normalZ }
   */
  castShape(
    key: string,
    dirX: number, dirZ: number,
    maxDist: number,
  ): { distance: number; normalX: number; normalZ: number } | null {
    const entry = this.agents.get(key)
    if (!entry || !this.world) return null

    // Get collider world-space position and shape
    const colliderPos = entry.collider.translation()
    const shape = entry.collider.shape

    // Agent is on XZ plane; origin for castShape is the collider's world position
    const origin = new RAPIER.Vector3(colliderPos.x, colliderPos.y, colliderPos.z)
    // No rotation in this 2D scenario
    const rot = RAPIER.RotationOps.identity()
    // Velocity direction: shapeVel * maxToi = total displacement
    const shapeVel = new RAPIER.Vector3(dirX, 0, dirZ)

    // Exclude the agent's own collider from the query
    //
    // IMPORTANT: stopAtPenetration = false
    // When the agent is already penetrating an obstacle (e.g. spawned on a
    // chair collider), setting stopAtPenetration=true makes castShape return
    // distance=0 immediately, which prevents ANY movement.  With false,
    // castShape skips the initial overlap and reports the distance to the
    // *next* collision along the sweep direction, allowing the agent to move
    // out of penetration.
    const result = this.world.castShape(
      origin, rot, shapeVel, shape,
      maxDist,
      false, // stopAtPenetration: allow movement out of penetration
      undefined, undefined, // filterFlags, filterGroups
      entry.collider, // exclude own collider
      entry.body, // exclude own rigid body
    )

    if (!result) return null

    // normal1 is the local-space normal on the cast shape at TOI.
    // For the agent's capsule it is in world space since there is no rotation.
    return {
      distance: result.toi,
      normalX: result.normal1.x,
      normalZ: result.normal1.z,
    }
  }

  /**
   * Check if the given agent is currently penetrating any collider.
   * Uses contactPairsWith which enumerates all colliders in contact with
   * the agent's collider (obstacles and other agents).
   */
  private isAgentColliding(key: string): boolean {
    const entry = this.agents.get(key)
    if (!entry || !this.world) return false

    let collided = false
    this.world.contactPairsWith(entry.collider, (_other: RAPIER.Collider) => {
      collided = true
    })
    return collided
  }

  /**
   * Clean up all Rapier resources.
   */
  dispose(): void {
    if (this.world) {
      this.world.free()
      this.world = null
    }
    this.agents.clear()
    this.obstacleBodies = []
  }
}

/** Singleton physics world instance */
export const physicsWorld = new PhysicsWorld()
