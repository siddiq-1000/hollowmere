import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { valueNoise } from '../../core/util'
import type { Colliders } from './collision'
import type { Rig } from './rig'

/** Everything a landmark builder needs from the world. */
export type BuildCtx = {
  colliders: Colliders
  /** Point lights that exist in the scene; builders position them. */
  lamps: THREE.PointLight[]
  /** Emissive materials that flicker (church windows, candle in the house). */
  flickers: Flicker[]
  /** Things that move: boat bob, water, etc. */
  animators: Array<(t: number, dt: number) => void>
  heightAt: (x: number, z: number) => number
  rng: () => number
  /** Phase 2: gates, pickups and clue visuals register here for the quest layer. */
  rig: Rig
}

export type Flicker = { mat: THREE.MeshStandardMaterial; base: number; amount: number; speed: number; phase: number }

export type MatKey = 'stone' | 'plaster' | 'wood' | 'roof' | 'iron' | 'glass' | 'glow' | 'earth'

export type PaintOpts = {
  /** 0..1 darkening toward the bottom of the piece (grime, damp). */
  dark?: number
  /** Brightness variation between neighbouring vertices. */
  noise?: number
  seed?: number
  /** 0..1 green moss creeping up from the bottom. */
  moss?: number
}

const MOSS = new THREE.Color(0x2a3a1f)

/** Bake weathering into vertex colours: darker at the base, mottled, optional moss. No textures. */
export function paint(geo: THREE.BufferGeometry, hex: number, o: PaintOpts = {}): THREE.BufferGeometry {
  const { dark = 0, noise = 0.12, seed = 1, moss = 0 } = o
  geo.computeBoundingBox()
  const bb = geo.boundingBox!
  const pos = geo.getAttribute('position')
  const colors = new Float32Array(pos.count * 3)
  const base = new THREE.Color(hex)
  const c = new THREE.Color()
  const span = Math.max(1e-3, bb.max.y - bb.min.y)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const t = (y - bb.min.y) / span
    const low = (1 - t) * (1 - t)
    const n = (valueNoise((x + z * 0.8) * 0.9, y * 0.9, seed) - 0.5) * 2 * noise
    const f = Math.max(0.05, 1 - dark * low + n)
    c.copy(base).multiplyScalar(f)
    if (moss > 0) c.lerp(MOSS, Math.min(1, moss * low * (0.6 + valueNoise(x * 0.6, z * 0.6 + y, seed + 9))))
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geo
}

/** Box with enough subdivisions for weathering to show, bottom edge at y = 0. */
export function boxG(w: number, h: number, d: number, hex: number, o: PaintOpts = {}): THREE.BufferGeometry {
  const seg = (n: number) => Math.min(10, Math.max(1, Math.round(n / 1.4)))
  const g = new THREE.BoxGeometry(w, h, d, seg(w), seg(h), seg(d))
  g.translate(0, h / 2, 0)
  return paint(g, hex, o)
}

export function cylG(rTop: number, rBottom: number, h: number, hex: number, radial = 8, o: PaintOpts = {}): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, radial, Math.max(1, Math.round(h / 1.6)))
  g.translate(0, h / 2, 0)
  return paint(g, hex, o)
}

export function coneG(r: number, h: number, hex: number, radial = 8, o: PaintOpts = {}): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, radial, Math.max(1, Math.round(h / 2)))
  g.translate(0, h / 2, 0)
  return paint(g, hex, o)
}

/** Triangular gable prism: base `width` along local X, ridge `height`, extruded `length` along local Z (centred). */
export function gableG(width: number, height: number, length: number, hex: number, o: PaintOpts = {}): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-width / 2, 0)
  s.lineTo(width / 2, 0)
  s.lineTo(0, height)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false })
  g.translate(0, 0, -length / 2)
  return paint(g, hex, o)
}

/** Collects many small pieces and merges them per material: a building becomes a few draw calls. */
export class Batch {
  private readonly parts = new Map<MatKey, THREE.BufferGeometry[]>()
  private readonly m = new THREE.Matrix4()
  private readonly q = new THREE.Quaternion()
  private readonly e = new THREE.Euler()
  private readonly one = new THREE.Vector3(1, 1, 1)

  add(key: MatKey, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, scale = 1): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    g.deleteAttribute('uv')
    if (!g.getAttribute('color')) paint(g, 0xffffff, { noise: 0 })
    this.e.set(rx, ry, rz, 'YXZ')
    this.q.setFromEuler(this.e)
    this.m.compose(new THREE.Vector3(x, y, z), this.q, this.one.set(scale, scale, scale))
    g.applyMatrix4(this.m)
    const list = this.parts.get(key)
    if (list) list.push(g)
    else this.parts.set(key, [g])
    return this
  }

  build(materials: Record<MatKey, THREE.Material>, castShadow: ReadonlySet<MatKey> = CASTERS): THREE.Group {
    return this.buildGroup(materials, castShadow)
  }

  /** One merged, vertex-coloured geometry of everything added under `key` (for instancing). */
  mergedGeometry(key: MatKey): THREE.BufferGeometry {
    const list = this.parts.get(key)
    const merged = list ? mergeGeometries(list, false) : null
    if (!merged) throw new Error(`Batch has no geometry for ${key}`)
    merged.computeBoundingSphere()
    merged.computeBoundingBox()
    return merged
  }

  private buildGroup(materials: Record<MatKey, THREE.Material>, castShadow: ReadonlySet<MatKey>): THREE.Group {
    const group = new THREE.Group()
    for (const [key, list] of this.parts) {
      const merged = mergeGeometries(list, false)
      if (!merged) continue
      merged.computeBoundingSphere()
      const mesh = new THREE.Mesh(merged, materials[key])
      mesh.castShadow = castShadow.has(key)
      mesh.receiveShadow = key !== 'glow'
      group.add(mesh)
    }
    return group
  }
}

const CASTERS: ReadonlySet<MatKey> = new Set<MatKey>(['stone', 'plaster', 'wood', 'roof'])

export function makeMaterials(): Record<MatKey, THREE.Material> {
  const lit = (roughness: number, metalness = 0) =>
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness })
  return {
    stone: lit(0.95),
    plaster: lit(0.9),
    wood: lit(0.88),
    roof: lit(0.78, 0.05),
    iron: lit(0.48, 0.75),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.6 }),
    glow: new THREE.MeshStandardMaterial({ color: 0x1a1006, emissive: 0xffa84a, emissiveIntensity: 1.1, roughness: 0.6 }),
    earth: lit(1),
  }
}

/** A glowing window material that flickers; registered with the world's flicker list. */
export function flickerMaterial(ctx: BuildCtx, color: number, base: number, amount: number, speed = 6): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0x1a1006, emissive: color, emissiveIntensity: base, roughness: 0.6 })
  ctx.flickers.push({ mat, base, amount, speed, phase: ctx.rng() * 100 })
  return mat
}

/** Evenly spaced points along a polyline. */
export function walkPolyline(pts: readonly { x: number; z: number }[], spacing: number, fn: (x: number, z: number, angle: number) => void): void {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!
    const b = pts[i + 1]!
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    const n = Math.max(1, Math.round(len / spacing))
    const angle = Math.atan2(-(b.z - a.z), b.x - a.x) // matches mesh.rotation.y for a local +X axis
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n
      fn(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, angle)
    }
  }
}

/**
 * Fence along a polyline: posts and rails in `batch` (local to `origin`), colliders in the world.
 * `iron` fences get close-set bars with spear finials; `wood` fences get posts and two rails.
 */
export function addFence(
  batch: Batch,
  ctx: BuildCtx,
  pts: readonly { x: number; z: number }[],
  origin: { x: number; z: number },
  style: 'iron' | 'wood',
  height = 1.8,
): void {
  const key: MatKey = style === 'iron' ? 'iron' : 'wood'
  const colour = style === 'iron' ? 0x16181d : 0x3b2f24
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!
    const b = pts[i + 1]!
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    if (len < 0.1) continue
    const ang = Math.atan2(-(b.z - a.z), b.x - a.x)
    const midX = (a.x + b.x) / 2
    const midZ = (a.z + b.z) / 2
    // rails
    batch.add(key, boxG(len, 0.08, 0.08, colour), midX, height * 0.18, midZ, ang)
    batch.add(key, boxG(len, 0.08, 0.08, colour), midX, height * 0.82, midZ, ang)
    const step = style === 'iron' ? 0.34 : 2.2
    const n = Math.max(1, Math.floor(len / step))
    const dx = (b.x - a.x) / len
    const dz = (b.z - a.z) / len
    for (let k = 0; k <= n; k++) {
      const px = a.x + dx * (len * k) / n
      const pz = a.z + dz * (len * k) / n
      if (style === 'iron') {
        batch.add('iron', boxG(0.05, height, 0.05, colour), px, 0, pz)
        batch.add('iron', coneG(0.07, 0.22, colour, 4), px, height, pz)
      } else {
        const tilt = (ctx.rng() - 0.5) * 0.12
        batch.add('wood', boxG(0.14, height * (0.85 + ctx.rng() * 0.2), 0.14, colour, { dark: 0.4, seed: k }), px, 0, pz, 0, 0, tilt)
      }
    }
    ctx.colliders.addSegment(origin.x + a.x, origin.z + a.z, origin.x + b.x, origin.z + b.z, 0.35)
  }
}

/** A barred iron gate leaf of length `len` along local +X, hinged at the origin. */
export function ironGateLeaf(mats: Record<MatKey, THREE.Material>, len: number, height = 1.9): THREE.Group {
  const lb = new Batch()
  const c = 0x1a1c20
  lb.add('iron', boxG(len, 0.1, 0.06, c), len / 2, 0.3, 0)
  lb.add('iron', boxG(len, 0.1, 0.06, c), len / 2, height - 0.2, 0)
  lb.add('iron', boxG(0.07, height, 0.07, c), 0.04, 0.05, 0)
  lb.add('iron', boxG(0.07, height, 0.07, c), len - 0.04, 0.05, 0)
  const n = Math.max(3, Math.round(len / 0.26))
  for (let i = 1; i < n; i++) {
    lb.add('iron', boxG(0.045, height - 0.1, 0.045, c), (i * len) / n, 0.05, 0)
    lb.add('iron', coneG(0.045, 0.16, c, 4), (i * len) / n, height - 0.05, 0)
  }
  return lb.build(mats)
}
