import { CONFIG } from '../../config/config'
import { clamp, fbm, lerp, nearestOnPolyline, pctToWorld, smoothstep, type Vec2 } from '../../core/util'
import { houseFloorAt } from './floors'

/**
 * Pure terrain model (no three.js): the single source of truth for ground height, water,
 * walkability, surface type, paths and the bridge deck. The renderer, the player and the
 * audio all ask this module what is under a given (x, z).
 */
export type Surface = 'grass' | 'gravel' | 'stone' | 'water' | 'wood'

const T = CONFIG.terrain
const LM = CONFIG.landmarks

const toWorld = (pts: readonly (readonly number[])[]): Vec2[] => pts.map(p => pctToWorld(p[0]!, p[1]!))

export const riverPoints = toWorld(T.riverPct)
export const channelPoints = toWorld(T.channelPct)
export const pathLines: Record<string, Vec2[]> = Object.fromEntries(
  Object.entries(T.pathsPct).map(([name, pts]) => [name, toWorld(pts)]),
)

type FlatSpot = { x: number; z: number; inner: number; outer: number }
const flatSpots: FlatSpot[] = [
  { ...LM.fountain, ...T.flatten.fountain },
  { ...LM.hauntedHouse, ...T.flatten.hauntedHouse },
  { ...LM.graveyard, ...T.flatten.graveyard },
  { ...LM.church, ...T.flatten.church },
]

/** Bridge geometry derived from the river: the deck runs perpendicular to the current. */
const riverAtBridge = nearestOnPolyline(LM.bridge.x, LM.bridge.z, riverPoints)
export const bridgeSpec = (() => {
  // Unit axis along the deck (south-west end -> north-east end).
  let ax = riverAtBridge.tz
  let az = -riverAtBridge.tx
  if (ax < 0) {
    ax = -ax
    az = -az
  }
  const B = CONFIG.bridge
  return {
    cx: LM.bridge.x,
    cz: LM.bridge.z,
    ax,
    az,
    angle: Math.atan2(az, ax),
    length: B.length,
    half: B.length / 2,
    deckHalfWidth: B.deckHalfWidth,
    outerHalfWidth: B.deckHalfWidth + B.parapetWidth,
    baseY: B.baseY,
    hump: B.hump,
  }
})()

/** Deck surface height at distance `s` along the bridge axis from its centre. */
export function deckHeight(s: number): number {
  const u = (2 * s) / bridgeSpec.length
  return bridgeSpec.baseY + bridgeSpec.hump * (1 - u * u)
}

export type DeckHit = { s: number; l: number; y: number }

/** If (x, z) is over the bridge footprint, return its axial/lateral coordinates and deck height. */
export function deckAt(x: number, z: number): DeckHit | null {
  const dx = x - bridgeSpec.cx
  const dz = z - bridgeSpec.cz
  const s = dx * bridgeSpec.ax + dz * bridgeSpec.az
  const l = -dx * bridgeSpec.az + dz * bridgeSpec.ax
  if (Math.abs(s) > bridgeSpec.half || Math.abs(l) > bridgeSpec.outerHalfWidth) return null
  return { s, l, y: deckHeight(s) }
}

function landHeight(x: number, z: number): number {
  let h =
    T.landBase +
    (fbm(x * 0.03, z * 0.03, T.seed, 4) - 0.5) * T.landAmplitude +
    (fbm(x * 0.16, z * 0.16, T.seed + 7, 2) - 0.5) * T.landBump * 2
  let flat = 0
  for (const f of flatSpots) {
    flat = Math.max(flat, 1 - smoothstep(f.inner, f.outer, Math.hypot(x - f.x, z - f.z)))
  }
  h = lerp(h, T.flatHeight, flat)
  return h
}

/** 0 on dry land, 1 in the deepest water. Drives the height profile of river, channel and lake. */
function waterCarve(x: number, z: number): number {
  const river = nearestOnPolyline(x, z, riverPoints).dist
  const wobble = (fbm(x * 0.07, z * 0.07, T.seed + 11, 2) - 0.5) * 2.4
  let c = 1 - smoothstep(T.riverDeepHalfWidth + wobble * 0.5, T.riverBankOuter + wobble, river)

  const channel = nearestOnPolyline(x, z, channelPoints).dist
  c = Math.max(c, 1 - smoothstep(T.channelDeepHalfWidth, T.channelBankOuter, channel))

  const L = T.lake
  const dx = (x - L.cx) / L.rx
  const dz = (z - L.cz) / L.rz
  const n = Math.hypot(dx, dz) + (fbm(x * 0.045, z * 0.045, T.seed + 3, 3) - 0.5) * L.wobble
  c = Math.max(c, 1 - smoothstep(L.deepN, L.shoreN, n))
  return c
}

/** Ground height (ignores the bridge). Negative values are under water; the water plane is y = 0. */
export function heightAt(x: number, z: number): number {
  const land = landHeight(x, z)
  const c = waterCarve(x, z)
  if (c <= 0) return land
  const floor = T.floorDepth + (fbm(x * 0.09, z * 0.09, T.seed + 5, 2) - 0.5) * 0.5
  return land * (1 - c) + floor * c * c
}

/** Height the feet stand on: the bridge deck if over it, otherwise the ground. */
export function groundY(x: number, z: number): number {
  const floor = houseFloorAt(x, z)
  if (floor !== null) return floor
  const deck = deckAt(x, z)
  if (deck && Math.abs(deck.l) <= bridgeSpec.deckHalfWidth + 0.05) return deck.y
  return heightAt(x, z)
}

/** True where the water is too deep to wade (and the player is not on the bridge). */
export function isDeepWater(x: number, z: number): boolean {
  const deck = deckAt(x, z)
  if (deck && Math.abs(deck.l) <= bridgeSpec.deckHalfWidth + 0.05) return false
  return heightAt(x, z) < T.deepBlockHeight
}

/** 0..1 strength of the packed-earth footpaths. */
export function pathMask(x: number, z: number): number {
  let m = 0
  const half = T.pathWidth * 0.5
  for (const pts of Object.values(pathLines)) {
    const d = nearestOnPolyline(x, z, pts).dist
    m = Math.max(m, 1 - smoothstep(half, half + 1.3, d))
  }
  return m
}

/** 0..1 strength of the cobbled plaza around the fountain. */
export function plazaMask(x: number, z: number): number {
  return 1 - smoothstep(T.plazaRadius, T.plazaRadius + 0.9, Math.hypot(x - LM.fountain.x, z - LM.fountain.z))
}

/** What the player is walking on, for footstep sounds and wading. */
export function surfaceAt(x: number, z: number): Surface {
  if (houseFloorAt(x, z) !== null) return 'wood'
  if (deckAt(x, z)) return 'stone'
  if (heightAt(x, z) < -0.02) return 'water'
  if (plazaMask(x, z) > 0.5) return 'stone'
  if (pathMask(x, z) > 0.5) return 'gravel'
  return 'grass'
}

/** 0..1: how close the water is (1 at the water's edge). Drives the lapping-water ambience. */
export function waterProximity(x: number, z: number): number {
  const river = nearestOnPolyline(x, z, riverPoints).dist
  const channel = nearestOnPolyline(x, z, channelPoints).dist
  const L = T.lake
  const lake = (Math.hypot((x - L.cx) / L.rx, (z - L.cz) / L.rz) - 1) * L.rz
  const d = Math.min(river - T.riverDeepHalfWidth, channel - T.channelDeepHalfWidth, lake)
  return clamp(1 - d / 16, 0, 1)
}

/**
 * Landmark regions for location titles. `markId` is the id of the matching entry in
 * STORY.mapMarks, which owns the place name.
 */
export const LANDMARK_REGIONS: { key: keyof typeof LM; markId: number; radius: number }[] = [
  { key: 'lake', markId: 1, radius: 20 },
  { key: 'bridge', markId: 2, radius: 17 },
  { key: 'fountain', markId: 3, radius: 13 },
  { key: 'hauntedHouse', markId: 4, radius: 26 },
  { key: 'graveyard', markId: 5, radius: 28 },
  { key: 'church', markId: 6, radius: 28 },
]

export function landmarkRegionAt(x: number, z: number): (typeof LANDMARK_REGIONS)[number] | null {
  let best: (typeof LANDMARK_REGIONS)[number] | null = null
  let bestScore = Infinity
  for (const r of LANDMARK_REGIONS) {
    const p = LM[r.key]
    const d = Math.hypot(x - p.x, z - p.z)
    if (d < r.radius && d / r.radius < bestScore) {
      best = r
      bestScore = d / r.radius
    }
  }
  return best
}
