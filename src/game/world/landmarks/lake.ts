import * as THREE from 'three'
import { CONFIG } from '../../../config/config'
import { STORY } from '../../../config/story'
import { lerp, mulberry32, nearestOnPolyline } from '../../../core/util'
import { Batch, boxG, cylG, paint, type BuildCtx, type MatKey } from '../kit'
import { riverPoints } from '../terrain'
import { makeRippleTexture } from '../textures'
import { makeSway } from '../wind'
import { lake as lakeLayout } from '../layout'
import { makeKeyMesh, makeCoinMesh } from '../pickups'

const T = CONFIG.terrain
const LK = T.lake

export const lakeAnchors = (() => {
  const L = CONFIG.landmarks.lake
  return {
    spawn: { x: L.x, z: L.z },
    /** Mooring post on the shore; the boat chain hangs from here (Phase 2 puzzle). */
    post: lakeLayout.post,
    /** Where the boat floats until the chain has been hauled in. */
    boat: lakeLayout.boatFar,
  }
})()

/**
 * Lake dressing: a half-sunk rowboat moored by a chain to a post, frightened claw scratches in the
 * mud and on the boat, thousands of swaying reeds, and slow ripples on the surface.
 */
export function buildLake(ctx: BuildCtx, mats: Record<MatKey, THREE.Material>): THREE.Group {
  const out = new THREE.Group()
  out.name = 'lake'
  const rnd = mulberry32(8123)

  // ---- locate the mooring post and boat from the actual shoreline
  const px = lakeLayout.post.x
  const pz = lakeLayout.post.z
  const bx = lakeLayout.boatFar.x
  const bz = lakeLayout.boatFar.z

  // ---- rowboat (hull from an extruded outline with the middle cut out)
  const hullShape = new THREE.Shape()
  hullShape.moveTo(-2.0, 0)
  hullShape.bezierCurveTo(-1.5, 0.9, 0.9, 0.95, 2.3, 0)
  hullShape.bezierCurveTo(0.9, -0.95, -1.5, -0.9, -2.0, 0)
  const inner = new THREE.Path()
  inner.moveTo(-1.65, 0)
  inner.bezierCurveTo(-1.3, 0.68, 0.75, 0.72, 1.85, 0)
  inner.bezierCurveTo(0.75, -0.72, -1.3, -0.68, -1.65, 0)
  hullShape.holes.push(inner)
  const hull = new THREE.ExtrudeGeometry(hullShape, { depth: 0.55, bevelEnabled: false, curveSegments: 10 })
  hull.rotateX(-Math.PI / 2)
  paint(hull, 0x3a2c20, { dark: 0.7, noise: 0.28, moss: 0.5, seed: 61 })
  const boat = new Batch()
  boat.add('wood', hull, 0, -0.25, 0)
  boat.add('wood', boxG(3.6, 0.07, 1.25, 0x2a2018, { dark: 0.5, noise: 0.3, seed: 62 }), 0.2, -0.2, 0) // floor boards
  boat.add('wood', boxG(0.14, 0.12, 1.45, 0x2e2318, { dark: 0.3, seed: 63 }), -0.3, 0.1, 0) // thwart
  boat.add('wood', boxG(0.14, 0.12, 1.2, 0x2e2318, { dark: 0.3, seed: 64 }), 0.9, 0.1, 0)
  boat.add('wood', boxG(0.07, 2.1, 0.07, 0x2a2018), -0.1, 0.0, 0.7, 0, 0.0, 1.1) // a lost oar leaning in the boat
  boat.add('iron', cylG(0.06, 0.06, 0.12, 0x24272c, 6), 2.25, 0.05, 0, 0, Math.PI / 2) // bow ring
  // frightened scratches on the gunwale: parallel gouges
  for (let g = 0; g < 3; g++) {
    for (let i = 0; i < 4; i++) {
      boat.add('iron', boxG(0.012, 0.012, 0.42 + rnd() * 0.08, 0x0b0907, { noise: 0 }), -0.6 + g * 0.35 + i * 0.045, 0.3, 0.64 + i * 0.012, 0.12, 0, 0)
    }
  }
  const boatGroup = boat.build(mats)
  boatGroup.position.set(bx, 0.02, bz)
  boatGroup.rotation.y = -Math.atan2(pz - bz, px - bx) // bow (+x local) toward the post
  out.add(boatGroup)
  const baseRy = boatGroup.rotation.y
  const boatPos = { x: bx, z: bz }
  ctx.animators.push(t => {
    boatGroup.position.x = boatPos.x
    boatGroup.position.z = boatPos.z
    boatGroup.position.y = 0.02 + Math.sin(t * 0.9) * 0.035
    boatGroup.rotation.z = Math.sin(t * 0.7 + 1.0) * 0.03
    boatGroup.rotation.x = Math.sin(t * 0.55) * 0.02
    boatGroup.rotation.y = baseRy + Math.sin(t * 0.3) * 0.04
  })

  // ---- mooring post with an iron cap
  const post = new Batch()
  post.add('wood', cylG(0.17, 0.22, 1.5, 0x2e2419, 7, { dark: 0.6, noise: 0.3, moss: 0.4, seed: 70 }), 0, -0.3, 0)
  post.add('iron', cylG(0.2, 0.2, 0.06, 0x24272c, 7), 0, 1.15, 0)
  post.add('iron', cylG(0.06, 0.06, 0.2, 0x24272c, 6), 0.2, 0.7, 0, 0, 0, Math.PI / 2) // ring bolt
  const postGroup = post.build(mats)
  postGroup.position.set(px, ctx.heightAt(px, pz), pz)
  out.add(postGroup)
  ctx.colliders.addCircle(px, pz, 0.3)

  // ---- chain: instanced links hanging from the post, sagging into the water, ending at the bow ring
  const linkGeo = new THREE.TorusGeometry(0.075, 0.019, 5, 9)
  const links = new THREE.InstancedMesh(linkGeo, new THREE.MeshStandardMaterial({ color: 0x2c2f35, roughness: 0.55, metalness: 0.85 }), 40)
  const start = new THREE.Vector3(px + 0.1, ctx.heightAt(px, pz) + 0.75, pz + 0.1)
  const m = new THREE.Matrix4()
  const qq = new THREE.Quaternion()
  const unit = new THREE.Vector3(1, 1, 1)
  const X = new THREE.Vector3(1, 0, 0)
  const bowWorld = new THREE.Vector3()
  const twist = new THREE.Quaternion()
  const p = new THREE.Vector3()
  const next = new THREE.Vector3()
  /** Lay the 40 links from the post to the boat's bow; the sag shrinks as the boat comes in. */
  const layChain = (): void => {
    bowWorld.set(boatPos.x + Math.cos(-baseRy) * 2.25, 0.07, boatPos.z + Math.sin(-baseRy) * 2.25)
    const span = Math.hypot(bowWorld.x - start.x, bowWorld.z - start.z)
    const depth = 1.05 * Math.min(1, Math.max(0.25, span / 6.2))
    for (let i = 0; i < 40; i++) {
      const t = i / 39
      p.lerpVectors(start, bowWorld, t)
      p.y -= Math.sin(t * Math.PI) * depth
      const t2 = Math.min(1, t + 0.025)
      next.lerpVectors(start, bowWorld, t2)
      next.y -= Math.sin(t2 * Math.PI) * depth
      const dir = next.sub(p).normalize()
      qq.setFromUnitVectors(X, dir)
      twist.setFromAxisAngle(dir, i % 2 ? Math.PI / 2 : 0)
      qq.premultiply(twist)
      m.compose(p, qq, unit)
      links.setMatrixAt(i, m)
    }
    links.instanceMatrix.needsUpdate = true
  }
  layChain()
  links.frustumCulled = false
  links.castShadow = true
  out.add(links)

  // ---- Phase 2: the haul. `setHaul(0..1)` drags the boat from the far water to the shore.
  let haul = 0
  const dirX = Math.cos(-baseRy)
  const dirZ = Math.sin(-baseRy)
  const haulState = { done: false }
  ctx.rig.parts.lake = {
    post: lakeLayout.post,
    get haul() {
      return haul
    },
    setHaul(t: number) {
      haul = Math.min(1, Math.max(0, t))
      boatPos.x = lerp(lakeLayout.boatFar.x, lakeLayout.boatNear.x, haul)
      boatPos.z = lerp(lakeLayout.boatFar.z, lakeLayout.boatNear.z, haul)
      layChain()
    },
    state: haulState,
    boatNear: lakeLayout.boatNear,
    /** Keeps the key and coin reachable: where they sit once the boat is in. */
    bow: { x: lakeLayout.boatNear.x + dirX * 2.0, z: lakeLayout.boatNear.z + dirZ * 2.0 },
  }
  ctx.rig.addPickup({
    id: 'pickup_rusted_chain_key', kind: 'key', item: 'rusted_chain_key',
    x: lakeLayout.boatNear.x + dirX * 1.9, z: lakeLayout.boatNear.z + dirZ * 1.9, y: 0.55, radius: 3.2,
    group: makeKeyMesh('rusted_chain_key', 1.3), prompt: STORY.lakePuzzle.keyPrompt,
    when: () => haulState.done,
  })
  ctx.rig.addPickup({
    id: 'pickup_coin_water', kind: 'coin', item: 'coin_water',
    x: lakeLayout.boatNear.x + dirX * 0.1, z: lakeLayout.boatNear.z + dirZ * 0.1, y: 0.35, radius: 3.6,
    group: makeCoinMesh('coin_water', 1.4), prompt: STORY.lakePuzzle.coinPrompt,
    when: () => haulState.done,
  })
  // ---- claw scratches in the mud around the post: bunches of four dragged lines
  const scratches = new Batch()
  for (let g = 0; g < 9; g++) {
    const gx = px - 3.8 + rnd() * 5.5
    const gz = pz - 2.2 + rnd() * 2.4
    const yaw = (rnd() - 0.5) * 1.2 + 0.4
    for (let i = 0; i < 4; i++) {
      const len = 0.9 + rnd() * 0.9
      scratches.add('earth', boxG(0.025, 0.012, len, 0x050403, { noise: 0 }), gx + Math.cos(yaw) * i * 0.07, ctx.heightAt(gx, gz) - 0.005, gz - Math.sin(yaw) * i * 0.07, yaw + (rnd() - 0.5) * 0.08)
    }
  }
  out.add(scratches.build(mats))

  // ---- reeds: tufts of three blades, thousands of instances around the shore and the river banks
  const reedB = new Batch()
  const blade = (h: number, tilt: number, ry: number, hex: number) => {
    const g = new THREE.ConeGeometry(0.03, h, 3, 3)
    g.translate(0, h / 2, 0)
    paint(g, hex, { dark: 0.55, noise: 0.2, seed: h * 10 })
    reedB.add('earth', g, 0, 0, 0, ry, 0, tilt)
  }
  blade(1.9, 0.0, 0, 0x4b5636)
  blade(1.5, 0.22, 2.1, 0x3d4a2d)
  blade(1.7, -0.2, 4.2, 0x56603c)
  const reedGeo = reedB.mergedGeometry('earth')
  const reedMat = makeSway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), 0.07, 1.6, 1.2)
  const reedMats: THREE.Matrix4[] = []
  const tryReed = (x: number, z: number, chance: number) => {
    if (rnd() > chance) return
    const h = ctx.heightAt(x, z)
    if (h < -0.5 || h > 0.3) return
    const s = lerp(0.7, 1.55, rnd())
    reedMats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.05, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 6.28, 0)), new THREE.Vector3(s, s * (0.8 + rnd() * 0.5), s)))
  }
  for (let x = LK.cx - LK.rx - 8; x < LK.cx + LK.rx + 8; x += 0.9) {
    for (let z = LK.cz - LK.rz - 8; z < LK.cz + LK.rz + 8; z += 0.9) {
      const h = ctx.heightAt(x, z)
      if (h < -0.5 || h > 0.3) continue
      // dense where the lake is shallow, thicker around the spawn so the player wakes among them
      const nearSpawn = Math.hypot(x - CONFIG.landmarks.lake.x, z - CONFIG.landmarks.lake.z) < 7 ? 0.5 : 0
      if (Math.hypot(x - CONFIG.landmarks.lake.x, z - CONFIG.landmarks.lake.z) < 1.6) continue
      tryReed(x + (rnd() - 0.5) * 0.8, z + (rnd() - 0.5) * 0.8, 0.5 + nearSpawn)
    }
  }
  for (let i = 0; i < riverPoints.length - 1; i++) {
    const a = riverPoints[i]!
    const b = riverPoints[i + 1]!
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    for (let s = 0; s < len; s += 0.8) {
      const t = s / len
      const cx = lerp(a.x, b.x, t)
      const cz = lerp(a.z, b.z, t)
      for (const off of [-1, 1]) {
        const o = T.riverDeepHalfWidth + 0.8 + rnd() * 3.6
        const hit = nearestOnPolyline(cx, cz, riverPoints)
        const nx = -hit.tz * off
        const nz = hit.tx * off
        tryReed(cx + nx * o, cz + nz * o, 0.55)
      }
    }
  }
  // Phase 3: a tall, dense bed of reeds on the west shallows where you can crouch out of sight
  {
    const rc = lakeLayout.reeds
    for (let i = 0; i < 150; i++) {
      const ang = rnd() * Math.PI * 2
      const rad = Math.sqrt(rnd()) * 2.7
      const x = rc.x + Math.cos(ang) * rad
      const z = rc.z + Math.sin(ang) * rad
      const h = ctx.heightAt(x, z)
      if (h < -0.55 || h > 0.4) continue
      const s = lerp(1.3, 1.9, rnd())
      reedMats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.05, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 6.28, 0)), new THREE.Vector3(s, s * (1.0 + rnd() * 0.4), s)))
    }
  }
  const reeds = new THREE.InstancedMesh(reedGeo, reedMat, reedMats.length)
  reedMats.forEach((mm, i) => reeds.setMatrixAt(i, mm))
  reeds.instanceMatrix.needsUpdate = true
  reeds.computeBoundingSphere()
  reeds.castShadow = false
  out.add(reeds)

  // ---- ripples drifting across the open water
  const rippleTex = makeRippleTexture()
  const ripples: THREE.Mesh[] = []
  for (let i = 0; i < CONFIG.atmosphere.rippleCount; i++) {
    const mat = new THREE.MeshBasicMaterial({ map: rippleTex, transparent: true, opacity: 0, depthWrite: false, color: 0x8fa5bb })
    const r = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat)
    r.userData = { phase: rnd() * 10, x: LK.cx + (rnd() - 0.5) * LK.rx * 1.2, z: LK.cz + (rnd() - 0.5) * LK.rz * 1.1, period: 4 + rnd() * 3 }
    r.position.set(r.userData.x, 0.03, r.userData.z)
    ripples.push(r)
    out.add(r)
  }
  ctx.animators.push(t => {
    for (const r of ripples) {
      const u = r.userData as { phase: number; x: number; z: number; period: number }
      const k = ((t + u.phase) / u.period) % 1
      if (k < 0.02) {
        u.x = LK.cx + (rnd() - 0.5) * LK.rx * 1.3
        u.z = LK.cz + (rnd() - 0.5) * LK.rz * 1.1
        r.position.x = u.x
        r.position.z = u.z
      }
      r.scale.setScalar(0.4 + k * 5.5)
      ;(r.material as THREE.MeshBasicMaterial).opacity = Math.sin(k * Math.PI) * 0.33
    }
  })
  return out
}
