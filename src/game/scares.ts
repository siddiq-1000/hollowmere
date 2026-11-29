import { CONFIG } from '../config/config'

const SC = CONFIG.scares
const RF = CONFIG.rayFlicker

/** What the window-glimpse scheduler needs to know about the player this frame. */
export type GlimpseView = {
  /** Metres from the player to the candle window. */
  distance: number
  /** Dot of the view direction and the direction to the window (1 = staring at it). */
  facing: number
  /** Outside in the village (not in a pocket, not hiding, not in a chase). */
  eligible: boolean
}

/**
 * Phase 5: the rare shadow behind the haunted house's candle window. It may only happen while you
 * are looking at the window from outside, at a fair distance, and never more than
 * CONFIG.scares.windowMaxPerRun times per run, with a long cooldown in between. Pure, unit tested.
 */
export class WindowGlimpse {
  count = 0
  private check = SC.windowCheckSeconds
  private cooldown = 0

  constructor(private readonly rng: () => number = Math.random) {}

  /** Returns true on the frame a glimpse should start. */
  update(dt: number, v: GlimpseView): boolean {
    this.cooldown = Math.max(0, this.cooldown - dt)
    this.check -= dt
    if (this.check > 0) return false
    this.check = SC.windowCheckSeconds
    if (!this.ready(v)) return false
    if (this.rng() >= SC.windowChance) return false
    this.count++
    this.cooldown = SC.windowCooldownSeconds
    return true
  }

  ready(v: GlimpseView): boolean {
    return (
      v.eligible &&
      this.count < SC.windowMaxPerRun &&
      this.cooldown <= 0 &&
      v.distance >= SC.windowMinDistance &&
      v.distance <= SC.windowMaxDistance &&
      v.facing >= SC.windowFacingDot
    )
  }

  reset(): void {
    this.count = 0
    this.check = SC.windowCheckSeconds
    this.cooldown = 0
  }
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

/**
 * The Holy Ray's stutter: a multiplier 0..1 at time `t` for a ray at `level`. Mostly a soft
 * shimmer of CONFIG.rayFlicker.depth, with rare hard dropouts. Deterministic in `t`.
 */
export function rayFlicker(t: number, level: number): number {
  if (level <= 0) return 0
  const w = 0.5 + 0.5 * Math.sin(t * RF.speed) * Math.sin(t * RF.speed * 0.37 + 1.7)
  let k = 1 - RF.depth * w
  if (hash(Math.floor(t * 18)) < RF.dropoutChance) k *= 0.3
  return Math.max(0, Math.min(1, level * k))
}

/** Lamp multiplier for the church lights while the ray burns (1 when the ray is dark). */
export function lampFlicker(t: number, level: number): number {
  if (level <= 0) return 1
  const k = rayFlicker(t * 0.8 + 3.1, 1)
  return Math.max(0.15, Math.min(1, 1 - RF.lampDepth * Math.min(1, level) * (1 - k) * 2.2))
}
