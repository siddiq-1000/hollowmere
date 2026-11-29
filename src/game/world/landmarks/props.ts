import * as THREE from 'three'
import { CONFIG } from '../../../config/config'
import { lerp, mulberry32, nearestOnPolyline, valueNoise } from '../../../core/util'
import { Batch, boxG, paint, type BuildCtx, type MatKey } from '../kit'
import { riverPoints } from '../terrain'

export const propAnchors = {
  /** Sewer grate by the village (Phase 5 escape tunnel starts under the fountain basin). */
  sewageGrate: { ...CONFIG.landmarks.sewageGrate },
  /** The church-side end of the same tunnel: locked from this side until the bell key. */
  churchGrate: { x: 129, z: -28 },
  boulder: { x: 38, z: -48 },
}

function grate(ctx: BuildCtx, mats: Record<MatKey, THREE.Material>, x: number, z: number, yaw: number, hinged = false): THREE.Group {
  const b = new Batch()
  // Phase 5: the escape grate's bars are their own group on a hinge so the Bell Key can swing them up
  const bars = hinged ? new Batch() : b
  const S = 2.3
  // stone kerb, black pit, rusty bars
  for (const [dx, dz, w, d] of [[0, -S / 2, S + 0.5, 0.25], [0, S / 2, S + 0.5, 0.25], [-S / 2, 0, 0.25, S], [S / 2, 0, 0.25, S]] as const) {
    b.add('stone', boxG(w, 0.16, d, 0x45474d, { dark: 0.3, moss: 0.4, seed: x + dx }), dx, 0, dz)
  }
  b.add('earth', boxG(S - 0.1, 0.03, S - 0.1, 0x020304, { noise: 0 }), 0, 0, 0)
  for (let i = 0; i < 11; i++) {
    bars.add('iron', boxG(0.07, 0.07, S, 0x4a3a2f, { dark: 0.3, noise: 0.4, seed: i }), -S / 2 + 0.2 + i * ((S - 0.4) / 10) + (hinged ? S / 2 : 0), 0.05, 0)
  }
  for (let i = 0; i < 3; i++) bars.add('iron', boxG(S, 0.06, 0.07, 0x3d3028, { noise: 0.3 }), hinged ? S / 2 : 0, 0.1, -S / 2 + 0.35 + i * 0.8)
  const g = b.build(mats)
  if (hinged) {
    const pivot = new THREE.Group()
    pivot.name = 'sewer-grate-bars'
    pivot.position.set(-S / 2, 0, 0)
    pivot.add(bars.build(mats))
    g.add(pivot)
    ctx.rig.parts.sewerGrateBars = pivot
  }
  g.position.set(x, ctx.heightAt(x, z) + 0.02, z)
  g.rotation.y = yaw
  return g
}

/** Sewer grates and rocks. */
export function buildProps(ctx: BuildCtx, mats: Record<MatKey, THREE.Material>, blocked: (x: number, z: number) => boolean): THREE.Group {
  const out = new THREE.Group()
  out.name = 'props'
  const rnd = mulberry32(2024)

  out.add(grate(ctx, mats, propAnchors.sewageGrate.x, propAnchors.sewageGrate.z, 0.2, true))
  out.add(grate(ctx, mats, propAnchors.churchGrate.x, propAnchors.churchGrate.z, -0.35))

  // Rock geometry: a lumpy icosahedron with weathered vertex colours
  const rockGeo = new THREE.IcosahedronGeometry(1, 1)
  const pos = rockGeo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const n = 0.78 + valueNoise(x * 1.7 + 3, z * 1.7 + y, 5) * 0.5
    pos.setXYZ(i, x * n, y * n * 0.7, z * n)
  }
  rockGeo.computeVertexNormals()
  const flat = rockGeo.index ? rockGeo.toNonIndexed() : rockGeo
  paint(flat, 0x6c6e74, { dark: 0.5, noise: 0.25, moss: 0.35, seed: 3 })

  const rocks: Array<{ x: number; z: number; s: number; sy: number; ry: number }> = []
  // Along the river banks
  for (let i = 0; i < 46; i++) {
    const pt = riverPoints[Math.floor(rnd() * (riverPoints.length - 1))]!
    const hit = nearestOnPolyline(pt.x + (rnd() - 0.5) * 30, pt.z + (rnd() - 0.5) * 30, riverPoints)
    const side = rnd() < 0.5 ? -1 : 1
    const off = CONFIG.terrain.riverDeepHalfWidth + 1 + rnd() * 5
    const x = hit.px - hit.tz * side * off
    const z = hit.pz + hit.tx * side * off
    if (blocked(x, z) || ctx.heightAt(x, z) < -0.2) continue
    rocks.push({ x, z, s: 0.4 + rnd() * 0.9, sy: 0.7 + rnd() * 0.6, ry: rnd() * 6 })
  }
  // Scattered about the village and around the lake
  for (let i = 0; i < 90; i++) {
    const x = (rnd() - 0.5) * (CONFIG.world.width - 24)
    const z = (rnd() - 0.5) * (CONFIG.world.depth - 24)
    if (blocked(x, z) || ctx.heightAt(x, z) < 0.05) continue
    rocks.push({ x, z, s: 0.3 + rnd() * rnd() * 1.1, sy: 0.6 + rnd() * 0.7, ry: rnd() * 6 })
  }
  // The boulder near (38, -48): big enough to hide behind
  rocks.push({ x: propAnchors.boulder.x, z: propAnchors.boulder.z, s: 3.0, sy: 0.85, ry: 1.1 })
  rocks.push({ x: propAnchors.boulder.x + 3.2, z: propAnchors.boulder.z + 1.4, s: 1.4, sy: 0.8, ry: 2.4 })

  const mesh = new THREE.InstancedMesh(flat, mats.stone, rocks.length)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const col = new THREE.Color()
  rocks.forEach((r, i) => {
    const y = ctx.heightAt(r.x, r.z) + r.s * 0.12
    q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.3, r.ry, (rnd() - 0.5) * 0.3))
    m.compose(new THREE.Vector3(r.x, y, r.z), q, new THREE.Vector3(r.s, r.s * r.sy, r.s * lerp(0.8, 1.2, rnd())))
    mesh.setMatrixAt(i, m)
    mesh.setColorAt(i, col.setScalar(0.8 + rnd() * 0.35))
    if (r.s > 0.55) ctx.colliders.addCircle(r.x, r.z, r.s * 0.85)
  })
  mesh.instanceMatrix.needsUpdate = true
  mesh.computeBoundingSphere()
  mesh.castShadow = true
  mesh.receiveShadow = true
  out.add(mesh)
  return out
}
