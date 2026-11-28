import * as THREE from 'three'
import { CONFIG } from '../../../config/config'
import { Gate, type GateLeaf } from '../gates'
import { fountain as fountainLayout, fountainSpots } from '../layout'
import { makeCoinMesh, makeGoldMesh, makeKeyMesh } from '../pickups'
import { STORY } from '../../../config/story'
import { Batch, addFence, boxG, coneG, cylG, flickerMaterial, ironGateLeaf, paint, type BuildCtx, type MatKey } from '../kit'
import { makeCobbleTexture } from '../textures'

/**
 * Village fountain: cracked stone basin, black water, a pedestal and a weeping angel with her face
 * in her hands. A cobbled plaza ring surrounds it. Phase 2 hides the Iron Key at the statue's feet
 * and floats three gold coins in the water (see `fountainAnchors`).
 */
export function buildFountain(ctx: BuildCtx, mats: Record<MatKey, THREE.Material>): THREE.Group {
  const L = CONFIG.landmarks.fountain
  const gy = ctx.heightAt(L.x, L.z)
  const b = new Batch()

  // Basin: a lathe profile, outer wall, rim and a sunken floor
  const prof: THREE.Vector2[] = [
    [0.01, 0.0], [4.1, 0.0], [4.1, 0.95], [3.95, 1.1], [3.55, 1.1], [3.45, 0.95], [3.45, 0.42], [0.01, 0.42],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const basin = new THREE.LatheGeometry(prof, 28)
  paint(basin, 0x5b5d63, { dark: 0.55, noise: 0.2, moss: 0.35, seed: 41 })
  b.add('stone', basin)

  // Cracks across the rim and a chipped gap
  const crackAngles = [0.4, 1.9, 3.3, 4.6, 5.5]
  crackAngles.forEach((a, i) => {
    b.add('iron', boxG(0.07, 0.04, 0.7 + (i % 3) * 0.25, 0x050607, { noise: 0 }), Math.cos(a) * 3.75, 1.09, Math.sin(a) * 3.75, -a + Math.PI / 2 + (i - 2) * 0.12)
  })
  b.add('stone', boxG(0.9, 0.4, 0.5, 0x4a4c52, { dark: 0.4, seed: 3 }), Math.cos(2.5) * 4.9, 0, Math.sin(2.5) * 4.9, -2.5, 0, 0.25) // fallen chunk

  // Pedestal and tiers
  b.add('stone', cylG(1.55, 1.85, 0.5, 0x4d4f55, 12, { dark: 0.5, moss: 0.3, seed: 8 }), 0, 0.4, 0)
  b.add('stone', cylG(0.78, 1.0, 2.5, 0x585a60, 10, { dark: 0.55, noise: 0.18, moss: 0.35, seed: 12 }), 0, 0.85, 0)
  b.add('stone', cylG(1.05, 0.9, 0.3, 0x4d4f55, 10, { dark: 0.2, seed: 13 }), 0, 3.3, 0)

  // The angel: draped robe, bowed head, hands over the face, one whole wing and one broken
  const sy = 3.6
  b.add('stone', coneG(0.78, 2.5, 0x6a6c72, 9, { dark: 0.4, noise: 0.18, moss: 0.2, seed: 22 }), 0, sy, 0)
  b.add('stone', cylG(0.3, 0.42, 0.55, 0x6a6c72, 8, { dark: 0.2, seed: 23 }), 0, sy + 1.9, 0)
  b.add('stone', paint(new THREE.SphereGeometry(0.28, 9, 7).translate(0, sy + 2.62, 0.08), 0x6a6c72, { noise: 0.1, seed: 24 }))
  b.add('stone', boxG(0.42, 0.3, 0.2, 0x6a6c72, { seed: 25 }), 0, sy + 2.35, 0.34, 0, -0.35) // hands
  b.add('stone', boxG(0.14, 0.55, 0.14, 0x6a6c72, { seed: 26 }), -0.28, sy + 1.95, 0.24, 0, -0.5, 0.15)
  b.add('stone', boxG(0.14, 0.55, 0.14, 0x6a6c72, { seed: 27 }), 0.28, sy + 1.95, 0.24, 0, -0.5, -0.15)
  for (let i = 0; i < 5; i++) {
    b.add('stone', boxG(0.14, 1.95 - i * 0.18, 0.07, 0x5e6066, { dark: 0.3, noise: 0.2, seed: 30 + i }), -0.35 - i * 0.15, sy + 1.55 + i * 0.1, -0.3, 0.35, 0.25, 0.7 + i * 0.08) // left wing feathers
  }
  for (let i = 0; i < 3; i++) {
    b.add('stone', boxG(0.14, 1.35 - i * 0.3, 0.07, 0x5e6066, { dark: 0.4, noise: 0.2, seed: 40 + i }), 0.35 + i * 0.15, sy + 1.55 + i * 0.1, -0.3, -0.35, 0.25, -0.7 - i * 0.08) // broken right wing
  }
  b.add('stone', boxG(0.5, 0.18, 0.1, 0x45474d, { seed: 6 }), 0.95, sy + 1.2, -0.45, -0.3, 0.1, -0.6) // chunk of fallen wing

  const group = b.build(mats)

  // Water: dark, faintly reflective
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(3.5, 32).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x07121a, roughness: 0.06, metalness: 0.5, transparent: true, opacity: 0.94 }),
  )
  water.position.y = 0.82
  water.receiveShadow = true
  group.add(water)

  // Ripple that breathes in the basin
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 0.96, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x7e93a8, transparent: true, opacity: 0.0, depthWrite: false }),
  )
  ring.position.y = 0.84
  group.add(ring)
  ctx.animators.push(t => {
    const k = (t * 0.28) % 1
    ring.scale.setScalar(0.8 + k * 3.2)
    ;(ring.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.22
  })

  group.position.set(L.x, gy, L.z)
  group.name = 'fountain'

  // Cobbled plaza ring (a flat textured disc sitting just above the terrain)
  const cobbles = makeCobbleTexture()
  const R = CONFIG.terrain.plazaRadius
  cobbles.repeat.set(R / 2.2, R / 2.2)
  const plaza = new THREE.Mesh(
    new THREE.CircleGeometry(R, 56).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: cobbles, roughness: 0.95, color: 0xb8bcc4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  )
  plaza.geometry.setAttribute('uv', new THREE.BufferAttribute(circleUV(plaza.geometry), 2))
  plaza.position.set(L.x, gy + 0.025, L.z)
  plaza.receiveShadow = true

  // Two iron lamp posts at the plaza edge with flickering lanterns (emissive only: cheap)
  const posts = new Batch()
  const lampGlow = new THREE.Group()
  ;[0.6, 3.75].forEach((a, i) => {
    const px = Math.cos(a) * (R - 0.8)
    const pz = Math.sin(a) * (R - 0.8)
    posts.add('iron', cylG(0.07, 0.12, 3.3, 0x14161a, 6), px, 0, pz)
    posts.add('iron', boxG(0.5, 0.1, 0.5, 0x14161a), px, 3.3, pz)
    posts.add('iron', coneG(0.4, 0.4, 0x14161a, 4), px, 4.05, pz, Math.PI / 4)
    const g = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.6, 0.32), flickerMaterial(ctx, 0xffb25e, 1.4, 0.5, 9 + i * 2))
    g.position.set(px, 3.7, pz)
    lampGlow.add(g)
    ctx.colliders.addCircle(L.x + px, L.z + pz, 0.2)
  })
  const postGroup = posts.build(mats)
  postGroup.add(lampGlow)
  postGroup.position.set(L.x, gy, L.z)

  ctx.colliders.addCircle(L.x, L.z, 4.35)

  // ---- Phase 2: the plaza gate. An iron ring fence with ONE gate facing the bridge.
  const RR = fountainLayout.ringRadius
  const gA = fountainLayout.gateAngle
  const half = fountainLayout.gateHalf
  const gapAng = Math.asin(half / RR)
  const ringPts: Array<{ x: number; z: number }> = []
  const a0 = gA + gapAng
  const a1 = gA + Math.PI * 2 - gapAng
  const nSeg = Math.ceil((a1 - a0) / 0.13)
  for (let i = 0; i <= nSeg; i++) {
    const a = a0 + ((a1 - a0) * i) / nSeg
    ringPts.push({ x: Math.cos(a) * RR, z: Math.sin(a) * RR })
  }
  const fenceB = new Batch()
  addFence(fenceB, ctx, ringPts, L, 'iron', 1.9)
  const u = { x: Math.cos(gA), z: Math.sin(gA) }
  const tng = { x: -Math.sin(gA), z: Math.cos(gA) }
  const gc = { x: u.x * RR, z: u.z * RR }
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
  for (const side of [-1, 1]) {
    const hx = gc.x + tng.x * half * side
    const hz = gc.z + tng.z * half * side
    // stone post at each side of the gate
    fenceB.add('stone', boxG(0.8, 2.6, 0.8, 0x4a4c52, { dark: 0.45, moss: 0.3, seed: side + 50 }), hx + tng.x * side * 0.4, 0, hz + tng.z * side * 0.4, Math.atan2(-tng.z, tng.x))
    fenceB.add('stone', coneG(0.46, 0.6, 0x3a3c42, 4, { seed: 5 }), hx + tng.x * side * 0.4, 2.6, hz + tng.z * side * 0.4, Math.PI / 4)
    ctx.colliders.addCircle(L.x + hx + tng.x * side * 0.4, L.z + hz + tng.z * side * 0.4, 0.5)
  }
  const ringGroup = fenceB.build(mats)
  const leaves: GateLeaf[] = []
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group()
    pivot.position.set(gc.x + tng.x * half * side, 0, gc.z + tng.z * half * side)
    pivot.add(ironGateLeaf(mats, half - 0.04, 1.9))
    ringGroup.add(pivot)
    const closed = Math.atan2(tng.z * side, -tng.x * side) // along -side * tangent
    const openRaw = Math.atan2(u.z, -u.x) // inward, toward the statue (-u)
    leaves.push({ pivot, closed, open: closed + wrap(openRaw - closed) })
  }
  const blockSeg = ctx.colliders.addSegment(L.x + gc.x - tng.x * half, L.z + gc.z - tng.z * half, L.x + gc.x + tng.x * half, L.z + gc.z + tng.z * half, 0.3)
  ctx.rig.gates.fountain_gate = new Gate('fountain_gate', leaves, blockSeg ? [blockSeg] : [], L.x + gc.x, L.z + gc.z)
  ringGroup.position.set(L.x, gy, L.z)
  // ---- Phase 2 pickups: three gold coins in the water, the iron key at the statue's feet, the Ember coin on the rim
  fountainSpots.gold.forEach((g, i) => {
    ctx.rig.addPickup({ id: `pickup_gold_${i}`, kind: 'gold', item: 'gold', x: g.x, z: g.z, y: gy + 0.95, radius: 3.3, group: makeGoldMesh(1.5), prompt: STORY.pickups.goldTaken })
  })
  ctx.rig.addPickup({
    id: 'pickup_iron_key', kind: 'key', item: 'iron_key', x: fountainSpots.ironKey.x, z: fountainSpots.ironKey.z, y: gy + 1.08, radius: 3.6,
    group: makeKeyMesh('iron_key', 1.3), prompt: 'Take the key at the statue\'s feet',
  })
  ctx.rig.addPickup({
    id: 'pickup_coin_ember', kind: 'coin', item: 'coin_ember', x: fountainSpots.ember.x, z: fountainSpots.ember.z, y: gy + 1.32, radius: 3,
    group: makeCoinMesh('coin_ember', 1.4), prompt: 'Take the coin from the rim',
  })
  const out = new THREE.Group()
  out.name = 'fountain'
  out.add(group, plaza, postGroup, ringGroup)
  return out
}

function circleUV(g: THREE.BufferGeometry): Float32Array {
  const pos = g.getAttribute('position')
  const uv = new Float32Array(pos.count * 2)
  const R = CONFIG.terrain.plazaRadius
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / R * 0.5 + 0.5
    uv[i * 2 + 1] = pos.getZ(i) / R * 0.5 + 0.5
  }
  return uv
}

export const fountainAnchors = (() => {
  const L = CONFIG.landmarks.fountain
  return {
    centre: { x: L.x, z: L.z },
    /** Phase 2: the Iron Key lies here, between the statue's feet. */
    statueFeet: { x: L.x, z: L.z + 1.0 },
    /** Phase 2: three gold coins sit in the water. */
    water: { x: L.x, z: L.z, radius: 3.4 },
    /** Phase 3: hide behind the statue (north side, away from the path to the bridge). */
    hideBehindStatue: { x: L.x, z: L.z - 1.9 },
  }
})()
