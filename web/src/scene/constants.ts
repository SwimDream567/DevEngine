/**
 * OfficeScene Constants — Magic numbers, heights, offsets
 * Single source of truth for all spatial parameters
 */

// ── Agent collision radius ──
// Used for: resolveCollision(), debug visualization, agent-agent avoidance.
// NavGrid inflation uses NAV_INFLATION (= AGENT_RADIUS + 0.10) for extra margin, see pathfinding.ts.
// Rapier capsule radius (physics.ts) is independent (3D vertical collision).
export const AGENT_RADIUS = 0.14

// ── Z offset for both desk clusters (move them backward) ──
export const DESK_Z_OFFSET = -2

// ── Desk surface Y (Kenney desk top ≈ 0.384) ──
export const SURFACE_Y = 0.392

// ── Animation reference heights (determined in action editor) ──
export const SIT_BODY_Y = 0.22
export const STAND_Y = 0.40

// ── Kenney chairDesk seat height ──
export const CHAIR_SEAT_Y = 0.384

// ── Active avoidance parameters ──
export const AVOIDANCE_LOOKAHEAD_DIST = 1.2     // lookahead detection distance for predictive avoidance
export const AVOIDANCE_DETECT_RANGE = 2.0      // range to detect other agents
export const AVOIDANCE_SLOW_RANGE = 1.2        // distance at which speed damping begins
export const AVOIDANCE_MIN_SPEED_RATIO = 0.3   // minimum speed ratio when very close
export const AVOIDANCE_YIELD_OFFSET = 0.5      // lateral offset when yielding
