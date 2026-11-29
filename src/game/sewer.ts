import { CONFIG } from '../config/config'
import { fountainPoint } from './world/layout'

/**
 * Phase 5: the sewage escape tunnel between the fountain plaza and the church-side grate
 * (CONFIG.landmarks.sewageGrate). Pure rules, no three.js, unit tested.
 *
 * - The church-side grate is padlocked from the church side; only the Bell Key opens it.
 * - The fountain manhole is bolted from beneath with the same bell-shaped bolt, so the tunnel
 *   can never be used before the player holds the Bell Key (it cannot skip the key chain).
 * - Once the grate is unlocked it stays open for the rest of the run (until Retry).
 */
export type SewerEnd = 'fountain' | 'church'
export type SewerUse =
  /** No Bell Key: nothing opens. */
  | 'locked'
  /** The Bell Key just turned in the padlock / bolt (first use); the player goes down next. */
  | 'unlocked'
  /** Already unlocked: go down (from above) or climb out (from below). */
  | 'pass'

export const SEWER_KEY = 'bell_key'

export class SewerRules {
  grateUnlocked = false
  manholeUnlocked = false
  /** Times the tunnel was entered this run. */
  trips = 0

  /** E on the church-side grate (from above). */
  useGrate(hasBellKey: boolean): SewerUse {
    if (this.grateUnlocked) return 'pass'
    if (!hasBellKey) return 'locked'
    this.grateUnlocked = true
    return 'unlocked'
  }

  /** E on the fountain manhole (from above). */
  useManhole(hasBellKey: boolean): SewerUse {
    if (this.manholeUnlocked) return 'pass'
    if (!hasBellKey) return 'locked'
    this.manholeUnlocked = true
    return 'unlocked'
  }

  /** E on a ladder inside the tunnel: the church grate needs the key from below too. */
  climbOut(end: SewerEnd, hasBellKey: boolean): SewerUse {
    return end === 'church' ? this.useGrate(hasBellKey) : this.useManhole(hasBellKey)
  }

  /** May the player use this end from above right now (prompt colour / tests)? */
  canPass(end: SewerEnd, hasBellKey: boolean): boolean {
    const open = end === 'church' ? this.grateUnlocked : this.manholeUnlocked
    return open || hasBellKey
  }

  entered(): void {
    this.trips++
  }

  reset(): void {
    this.grateUnlocked = false
    this.manholeUnlocked = false
    this.trips = 0
  }
}

const SW = CONFIG.sewer
const LM = CONFIG.landmarks

/** The fountain manhole in the plaza and the church-side grate, in world coordinates. */
export const sewerEnds = {
  fountain: fountainPoint(SW.manholeAngle, SW.manholeRing),
  church: { x: LM.sewageGrate.x, z: LM.sewageGrate.z },
}

/** Where the tunnel pocket lives (far from the village, like the other pockets). */
export const sewerPocket = { x: 0, z: 540, halfX: SW.halfLength, halfZ: SW.halfWidth, floorY: 0, ceilY: SW.ceilY }

/** 0 at the fountain ladder (west end) .. 1 at the church ladder (east end). */
export function tunnelFraction(px: number): number {
  const f = (px - (sewerPocket.x - sewerPocket.halfX)) / (sewerPocket.halfX * 2)
  return Math.max(0, Math.min(1, f))
}

/** The point above ground the player is under while in the tunnel (map dot and hunters' hearing). */
export function tunnelToWorld(px: number): { x: number; z: number } {
  const f = tunnelFraction(px)
  const a = sewerEnds.fountain
  const b = sewerEnds.church
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }
}

/** Ladders inside the tunnel: the player arrives just off them, facing along the tunnel. */
export const sewerLadders = {
  fountain: { x: sewerPocket.x - sewerPocket.halfX + 0.9, z: sewerPocket.z - 0.45 },
  church: { x: sewerPocket.x + sewerPocket.halfX - 0.9, z: sewerPocket.z - 0.45 },
}
export const sewerArrivals = {
  // yaw 0 looks toward -z; -PI/2 looks toward +x (east)
  fountain: { x: sewerLadders.fountain.x + 1.4, z: sewerLadders.fountain.z, yaw: -Math.PI / 2 },
  church: { x: sewerLadders.church.x - 1.4, z: sewerLadders.church.z, yaw: Math.PI / 2 },
}
