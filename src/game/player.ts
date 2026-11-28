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

  get forward(): { x: number; z: number } {
    return { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) }
  }

  /** Teleport (retry, scripted moments). */
  place(x: number, z: number, yaw = this.yaw): void {
    this.x = x
    this.z = z
    this.yaw = yaw
    this.vx = this.vz = 0
    this.groundEye = this.world.groundY(x, z) + W.eyeHeight
    this.eyeY = this.groundEye
  }

  update(dt: number, intent: MoveIntent, speedScale = 1): void {
    this.step = null
    let mx = intent.moveX
    let my = intent.moveY
    const mag = Math.hypot(mx, my)
    if (mag > 1) {
      mx /= mag
      my /= mag
    }
    const wantsMove = mag > 0.05
    this.surface = surfaceAt(this.x, this.z)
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
    const ok = (x: number, z: number) => !this.world.isDeepWater(x, z)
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
    px = clamp(px, -this.world.limits.x, this.world.limits.x)
    pz = clamp(pz, -this.world.limits.z, this.world.limits.z)
    const r = this.world.colliders.resolve(px, pz, P.radius)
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
    const ground = this.world.groundY(this.x, this.z) + W.eyeHeight - (wading ? 0.12 : 0)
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
    this.noiseRadius = !this.moving ? 0 : (this.running ? CONFIG.audio.runHearRadius : CONFIG.audio.walkHearRadius) * loud
  }
}
