import { CONFIG } from '../config/config'
import { clamp } from '../core/util'
import type { Colliders } from './world/collision'
import { surfaceAt, type Surface } from './world/terrain'

/** What the world must provide for a walker. The real world and the unit tests both satisfy it. */
export type WalkWorld = {
  colliders: Colliders
  limits: { x: number; z: number }
  groundY(x: number, z: number): number
  isDeepWater(x: number, z: number): boolean
}

/** One frame of intent from any input method, already merged. Axes are -1..1. */
export type MoveIntent = {
  /** Strafe: +1 is right. */
  moveX: number
  /** Forward: +1 is forward. */
  moveY: number
  run: boolean
}

/**
 * A sealed pocket the player can be placed in (cellar, crypt, the hollow under the bridge arch).
 * While a zone is set the world ground, world limits and deep water are ignored.
 */
export type Zone = {
  id: string
  colliders: Colliders
  floorY: number
  surface: Surface
  /** Keeps (x, z) inside the zone. */
  clamp(x: number, z: number): { x: number; z: number }
  /** Eye height above the zone floor (defaults to the standing eye height). */
  eye?: number
}
export type StepEvent = { surface: Surface; running: boolean }

const P = CONFIG.player
const W = CONFIG.world

/**
 * First-person walker: acceleration, 5 s of sprint stamina with an exhaustion lockout, wading,
 * collision against the village, head bob and footstep events. No rendering dependencies.
 */
export class Player {
  x: number
  z: number
  /** Eye height above the world origin (follows terrain, bridge deck and head bob). */
  eyeY: number
  yaw = 0
  pitch = 0
  vx = 0
  vz = 0
  /** 0..1. */
  stamina = 1
  exhausted = false
  running = false
  moving = false
  surface: Surface = 'grass'
  /** Current ground speed in metres per second. */
  speed = 0
  /** Bob phase in radians; the camera reads `bobY` and `bobX`. */
  bobPhase = 0
  bobY = 0
  bobX = 0
  /** Radius within which the player can be heard (0 when standing still). Phase 3 reads this. */
  noiseRadius = 0
  /** Multiplier on `noiseRadius` (the Still Water coin lowers it near water). */
  noiseMultiplier = 1
  /** Pocket the player is currently in, or null for the open village. */
  zone: Zone | null = null
  /** Phase 3: true while hiding or caught; movement input is ignored and the player makes no noise. */
  frozen = false
  /** Phase 3: eye height above the floor while hiding (null = standing). */
  eyeOverride: number | null = null
  /** Phase 3: a fixed floor height (the rowboat sits above deep water); null = the real ground. */
  floorOverride: number | null = null
  /** Set to the step that just landed during the last `update`, otherwise null. */
  step: StepEvent | null = null
  private stride = 0
  private groundEye: number

  constructor(private readonly world: WalkWorld, x: number, z: number, yaw = 0) {
    this.x = x
    this.z = z
    this.yaw = yaw
    this.groundEye = world.groundY(x, z) + W.eyeHeight
    this.eyeY = this.groundEye
  }

  private floor(x: number, z: number): number {
    if (this.floorOverride !== null) return this.floorOverride
    return this.zone ? this.zone.floorY : this.world.groundY(x, z)
  }
  private get eyeHeight(): number {
    return this.eyeOverride ?? this.zone?.eye ?? W.eyeHeight
  }
  get forward(): { x: number; z: number } {
    return { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) }
  }

  /** Teleport (retry, scripted moments). */
  place(x: number, z: number, yaw = this.yaw, zone: Zone | null = null): void {
    this.zone = zone
    this.x = x
    this.z = z
    this.yaw = yaw
    this.vx = this.vz = 0
    this.groundEye = this.floor(x, z) + this.eyeHeight
    this.eyeY = this.groundEye
  }

  update(dt: number, intent: MoveIntent, speedScale = 1): void {
    this.step = null
    if (this.frozen) {
      intent = { moveX: 0, moveY: 0, run: false }
      this.vx = this.vz = 0
    }
    let mx = intent.moveX
    let my = intent.moveY
    const mag = Math.hypot(mx, my)
    if (mag > 1) {
      mx /= mag
      my /= mag
    }
    const wantsMove = mag > 0.05
    this.surface = this.zone ? this.zone.surface : surfaceAt(this.x, this.z)
    const wading = this.surface === 'water'

    // Stamina: running drains it over `runStaminaSeconds`; resting refills over `staminaRecoverySeconds`.
    const canRun = !this.exhausted && this.stamina > 0
    this.running = intent.run && wantsMove && canRun
    if (this.running) {
      this.stamina = Math.max(0, this.stamina - dt / W.runStaminaSeconds)
      if (this.stamina <= 0) this.exhausted = true
    } else {
      const rate = wantsMove ? 0.6 : 1
      this.stamina = Math.min(1, this.stamina + (dt / W.staminaRecoverySeconds) * rate)
      if (this.exhausted && this.stamina >= P.exhaustedResumeFraction) this.exhausted = false
    }

    // Desired velocity in world space
    let target = this.running ? W.runSpeed : W.walkSpeed
    if (wading) target *= P.wadeSpeedMultiplier
    target *= speedScale
    const f = this.forward
    const rx = Math.cos(this.yaw)
    const rz = -Math.sin(this.yaw)
    const tvx = (f.x * my + rx * mx) * target
    const tvz = (f.z * my + rz * mx) * target
    const accel = wantsMove ? P.acceleration : P.deceleration
    const k = Math.min(1, accel * dt / Math.max(0.1, target))
    this.vx += (tvx - this.vx) * k
    this.vz += (tvz - this.vz) * k
    if (!wantsMove && Math.hypot(this.vx, this.vz) < 0.05) this.vx = this.vz = 0

    // Move with sliding: try the full step, then each axis on its own
    const startX = this.x
    const startZ = this.z
    const nx = this.x + this.vx * dt
    const nz = this.z + this.vz * dt
    const ok = (x: number, z: number) => !!this.zone || !this.world.isDeepWater(x, z)
    let px = this.x
    let pz = this.z
    if (ok(nx, nz)) {
      px = nx
      pz = nz
    } else if (ok(nx, this.z)) {
      px = nx
      this.vz = 0
    } else if (ok(this.x, nz)) {
      pz = nz
      this.vx = 0
    } else {
      this.vx = this.vz = 0
    }
    if (this.zone) {
      const c = this.zone.clamp(px, pz)
      px = c.x
      pz = c.z
    } else {
      px = clamp(px, -this.world.limits.x, this.world.limits.x)
      pz = clamp(pz, -this.world.limits.z, this.world.limits.z)
    }
    const r = (this.zone ? this.zone.colliders : this.world.colliders).resolve(px, pz, P.radius)
    if (ok(r.x, r.z)) {
      px = r.x
      pz = r.z
    }
    this.x = px
    this.z = pz
    const moved = Math.hypot(this.x - startX, this.z - startZ)
    this.speed = dt > 0 ? moved / dt : 0
    this.moving = this.speed > 0.4

    // Eye height: follow the ground smoothly (bridge hump, banks), then add the head bob
    const ground = this.floor(this.x, this.z) + this.eyeHeight - (wading ? 0.12 : 0)
    this.groundEye += (ground - this.groundEye) * Math.min(1, 14 * dt)
    const stride = this.running ? P.strideRun : P.strideWalk
    if (this.moving) {
      this.bobPhase += (moved / stride) * Math.PI
      this.stride += moved
      if (this.stride >= stride) {
        this.stride -= stride
        this.step = { surface: this.surface, running: this.running }
      }
    } else {
      this.stride = stride * 0.5
    }
    const amp = this.moving ? (this.running ? P.bobRun : P.bobWalk) : 0
    const breathe = Math.sin(performance.now() * 0.0016) * 0.006
    const targetBobY = Math.abs(Math.sin(this.bobPhase)) * amp * 2 - amp + breathe
    const targetBobX = Math.sin(this.bobPhase) * amp * 0.9
    this.bobY += (targetBobY - this.bobY) * Math.min(1, 18 * dt)
    this.bobX += (targetBobX - this.bobX) * Math.min(1, 18 * dt)
    this.eyeY = this.groundEye + this.bobY

    // Noise: what the Caretaker will be able to hear (Phase 3)
    const loud = wading ? 1.35 : 1
    this.noiseRadius = !this.moving || this.frozen ? 0 : (this.running ? CONFIG.audio.runHearRadius : CONFIG.audio.walkHearRadius) * loud * this.noiseMultiplier
  }
}
