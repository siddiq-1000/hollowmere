import { CONFIG } from '../config/config'

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** Hermite smoothstep. Works in either direction (edge0 > edge1 inverts the ramp). */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Small deterministic PRNG so the village is identical on every run. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Smooth 2D value noise in [0, 1]. */
export function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const ux = fx * fx * (3 - 2 * fx)
  const uz = fz * fz * (3 - 2 * fz)
  const a = hash2(ix, iz, seed)
  const b = hash2(ix + 1, iz, seed)
  const c = hash2(ix, iz + 1, seed)
  const d = hash2(ix + 1, iz + 1, seed)
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz)
}

/** Fractal noise in roughly [0, 1]. */
export function fbm(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0
  let amp = 0.5
  let freq = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, z * freq, seed + i * 101) * amp
    norm += amp
    amp *= 0.5
    freq *= 2
  }
  return sum / norm
}

export type Vec2 = { x: number; z: number }

/** Map percentages (the uploaded map image) to world units: x = (xPct-50)/100*W, z = (yPct-50)/100*D. */
export function pctToWorld(xPct: number, yPct: number): Vec2 {
  return { x: ((xPct - 50) / 100) * CONFIG.world.width, z: ((yPct - 50) / 100) * CONFIG.world.depth }
}

/** Inverse of pctToWorld: where a world position sits on the map image, in percent. */
export function worldToPct(x: number, z: number): { xPct: number; yPct: number } {
  return { xPct: (x / CONFIG.world.width) * 100 + 50, yPct: (z / CONFIG.world.depth) * 100 + 50 }
}

export type PolyHit = { dist: number; tx: number; tz: number; px: number; pz: number }

/** Closest point on a polyline: distance, unit tangent of the nearest segment and the point itself. */
export function nearestOnPolyline(x: number, z: number, pts: readonly Vec2[]): PolyHit {
  let best: PolyHit = { dist: Infinity, tx: 1, tz: 0, px: 0, pz: 0 }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!
    const b = pts[i + 1]!
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len2 = dx * dx + dz * dz
    const t = len2 === 0 ? 0 : clamp(((x - a.x) * dx + (z - a.z) * dz) / len2, 0, 1)
    const px = a.x + dx * t
    const pz = a.z + dz * t
    const d = Math.hypot(x - px, z - pz)
    if (d < best.dist) {
      const len = Math.sqrt(len2) || 1
      best = { dist: d, tx: dx / len, tz: dz / len, px, pz }
    }
  }
  return best
}
