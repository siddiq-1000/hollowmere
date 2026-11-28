import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import { lerp, mulberry32, smoothstep } from '../../core/util'
import { Batch, boxG, coneG, cylG, type BuildCtx } from './kit'
import { makeSway } from './wind'

const F = CONFIG.forest
const W = CONFIG.world.width
const D = CONFIG.world.depth

/** Distance in metres from (x, z) to the world rectangle's edge; negative outside it. */
export function edgeDistance(x: number, z: number): number {
  return Math.min(W / 2 - Math.abs(x), D / 2 - Math.abs(z))
}

/** A conifer: trunk plus four stacked, drooping cones. About 9 m tall at scale 1. */
function pineGeometry(): THREE.BufferGeometry {
  const b = new Batch()
  b.add('wood', cylG(0.2, 0.38, 3.4, 0x2b2118, 6, { dark: 0.4, noise: 0.2, seed: 2 }))
  const tiers: Array<[number, number, number, number]> = [
    [1.8, 2.7, 3.6, 0x14241a],
    [3.7, 2.15, 3.2, 0x16281c],
    [5.3, 1.65, 2.8, 0x182c1f],
    [6.8, 1.1, 2.5, 0x1b3022],
  ]
  tiers.forEach(([y, r, h, hex], i) => b.add('wood', coneG(r, h, hex, 7, { dark: 0.55, noise: 0.22, seed: 5 + i }), 0, y, 0, i * 0.7))
  return b.mergedGeometry('wood')
}

/** A bare, broken tree: crooked trunk and a handful of snapped branches. */
function deadTreeGeometry(): THREE.BufferGeometry {
  const b = new Batch()
  b.add('wood', cylG(0.1, 0.34, 6.8, 0x2d2823, 6, { dark: 0.35, noise: 0.25, seed: 9 }), 0, 0, 0, 0, 0.0, 0.06)
  const branches: Array<[number, number, number, number]> = [
    [3.0, 1.0, 1.9, 0.0],
    [3.9, -0.9, 1.6, 2.1],
    [4.8, 0.8, 1.5, 4.0],
    [5.6, -0.7, 1.2, 5.3],
    [6.3, 0.6, 0.9, 1.1],
  ]
  for (const [y, tilt, len, ry] of branches) {
    b.add('wood', boxG(0.09, len, 0.09, 0x35302a, { noise: 0.2, seed: y }), 0, y, 0, ry, 0, tilt)
  }
  return b.mergedGeometry('wood')
}

type Placed = { x: number; z: number; ry: number; s: number }

/**
 * The forest ring: thousands of trees as chunked instanced meshes (one draw call per chunk per
 * species, frustum-culled per chunk). Colliders are only registered where the player can reach.
 */
export function buildForest(ctx: BuildCtx, blocked: (x: number, z: number) => boolean) {
  const group = new THREE.Group()
  group.name = 'forest'
  const rnd = mulberry32(F.seed)
  const pine = pineGeometry()
  const dead = deadTreeGeometry()
  const mat = makeSway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), F.swayAmount, 1.15, 1.35)

  const half = { x: W / 2 + CONFIG.terrain.margin, z: D / 2 + CONFIG.terrain.margin }
  const chunks = new Map<string, { pines: Placed[]; deads: Placed[]; cx: number; cz: number }>()
  const chunkOf = (x: number, z: number) => {
    const cx = Math.floor((x + half.x) / F.chunk)
    const cz = Math.floor((z + half.z) / F.chunk)
    const key = `${cx},${cz}`
    let c = chunks.get(key)
    if (!c) {
      c = { pines: [], deads: [], cx, cz }
      chunks.set(key, c)
    }
    return c
  }

  let total = 0
  for (let gx = -half.x; gx < half.x; gx += F.cell) {
    for (let gz = -half.z; gz < half.z; gz += F.cell) {
      const r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd()
      const x = gx + r1 * F.cell
      const z = gz + r2 * F.cell
      const d = edgeDistance(x, z)
      const chance = d < F.edgeFull ? F.edgeChance : lerp(F.edgeChance, F.interiorChance, smoothstep(F.edgeFull, F.edgeFade, d))
      if (r3 > chance) continue
      if (blocked(x, z)) continue
      const s = lerp(F.scaleMin, F.scaleMax, r4)
      const isDead = r5 < F.deadTreeChance * (d < F.edgeFull ? 0.5 : 2.2)
      const c = chunkOf(x, z)
      ;(isDead ? c.deads : c.pines).push({ x, z, ry: r1 * 40 + r2 * 9, s })
      total++
      if (d > F.clampInset - 3) ctx.colliders.addCircle(x, z, F.trunkRadius * Math.min(1.2, s))
    }
  }

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const pos = new THREE.Vector3()
  const scl = new THREE.Vector3()
  const centres: Array<{ mesh: THREE.InstancedMesh; x: number; z: number }> = []
  const fill = (geo: THREE.BufferGeometry, list: Placed[], heightOf: number) => {
    if (!list.length) return
    const mesh = new THREE.InstancedMesh(geo, mat, list.length)
    let sx = 0
    let sz = 0
    list.forEach((p, i) => {
      e.set((Math.sin(p.x * 12.9) * 0.5) * 0.05, p.ry, (Math.cos(p.z * 7.7) * 0.5) * 0.05)
      q.setFromEuler(e)
      pos.set(p.x, ctx.heightAt(p.x, p.z) - 0.15, p.z)
      scl.set(p.s, p.s * (0.9 + (p.ry % 1) * 0.25), p.s)
      m4.compose(pos, q, scl)
      mesh.setMatrixAt(i, m4)
      sx += p.x
      sz += p.z
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
    mesh.boundingSphere!.radius += heightOf * 0.4
    mesh.castShadow = false
    mesh.receiveShadow = false
    group.add(mesh)
    centres.push({ mesh, x: sx / list.length, z: sz / list.length })
  }
  for (const c of chunks.values()) {
    fill(pine, c.pines, 3)
    fill(dead, c.deads, 3)
  }

  const far = CONFIG.camera.far + F.chunk
  return {
    group,
    treeCount: total,
    /** Hide whole chunks that are beyond the fog; the frustum culls the rest. */
    update(camX: number, camZ: number): void {
      for (const c of centres) {
        const dx = c.x - camX
        const dz = c.z - camZ
        c.mesh.visible = dx * dx + dz * dz < far * far
      }
    },
  }
}
