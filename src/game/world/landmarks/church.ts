import * as THREE from 'three'
import { CONFIG } from '../../../config/config'
import { Gate, type GateLeaf } from '../gates'
import { Batch, addFence, boxG, coneG, cylG, flickerMaterial, gableG, type BuildCtx, type MatKey } from '../kit'

/**
 * Gothic church exterior: nave along Z with the door on the south gable, bell tower at the
 * south-east corner, lancet windows that glow and flicker, iron-fenced churchyard with a gate.
 * Phase 4 loads the interior as a separate scene; the exterior doors are a locked prop here.
 */
export function buildChurch(ctx: BuildCtx, mats: Record<MatKey, THREE.Material>): THREE.Group {
  const L = CONFIG.landmarks.church
  const gy = ctx.heightAt(L.x, L.z)
  const b = new Batch()
  const rnd = ctx.rng

  const NW = 12 // nave width (x)
  const zFront = 7 // facade z
  const zBack = -14
  const NL = zFront - zBack
  const nz = (zFront + zBack) / 2
  const WH = 8.2 // wall height
  const stone = 0x5d5f66

  // Plinth, nave walls, roof
  b.add('stone', boxG(NW + 1, 1.0, NL + 1, 0x2c2d31, { dark: 0.5, moss: 0.4, seed: 2 }), 0, 0, nz)
  b.add('stone', boxG(NW, WH, NL, stone, { dark: 0.65, noise: 0.16, moss: 0.3, seed: 7 }), 0, 0.9, nz)
  b.add('roof', gableG(NW + 2.2, 6.2, NL + 1.6, 0x23253a, { noise: 0.12, seed: 3 }), 0, 0.9 + WH, nz)
  // Chancel at the back
  b.add('stone', boxG(7, 6.4, 5, stone, { dark: 0.6, moss: 0.3, seed: 9 }), 0, 0.9, zBack - 2.2)
  b.add('roof', gableG(8.2, 4.2, 6, 0x23253a, { seed: 5 }), 0, 0.9 + 6.4, zBack - 2.2)

  // Buttresses along both sides
  for (const side of [-1, 1]) {
    for (let z = zBack + 2; z < zFront - 1; z += 4.6) {
      b.add('stone', boxG(0.9, 5.8, 1.1, 0x4c4e55, { dark: 0.6, moss: 0.3, seed: z }), side * (NW / 2 + 0.45), 0.9, z)
    }
  }

  // Bell tower on the south-east corner
  const tx = NW / 2 + 1.6
  const tz = zFront - 1
  const TW = 5.4
  b.add('stone', boxG(TW + 0.5, 1.2, TW + 0.5, 0x2c2d31, { dark: 0.5, moss: 0.4 }), tx, 0, tz)
  b.add('stone', boxG(TW, 17, TW, 0x585a61, { dark: 0.6, noise: 0.16, moss: 0.25, seed: 14 }), tx, 1.1, tz)
  b.add('stone', boxG(TW + 0.7, 0.7, TW + 0.7, 0x484a51), tx, 18.1, tz) // cornice
  // belfry openings
  for (const [dx, dz, ry] of [[0, TW / 2 + 0.02, 0], [0, -TW / 2 - 0.02, Math.PI], [TW / 2 + 0.02, 0, Math.PI / 2], [-TW / 2 - 0.02, 0, -Math.PI / 2]] as const) {
    b.add('glass', boxG(1.4, 3.2, 0.2, 0x04060a, { noise: 0.3 }), tx + dx, 13.2, tz + dz, ry)
    b.add('stone', boxG(1.0, 1.0, 0.2, 0x04060a, { noise: 0.3 }), tx + dx, 16.3, tz + dz, ry, 0, Math.PI / 4)
  }
  // spire and cross
  b.add('roof', coneG(TW * 0.82, 10, 0x23253a, 4, { noise: 0.12 }), tx, 18.8, tz, Math.PI / 4)
  b.add('iron', boxG(0.14, 1.9, 0.14, 0x17191d), tx, 28.7, tz)
  b.add('iron', boxG(1.0, 0.14, 0.14, 0x17191d), tx, 29.8, tz)
  // narrow lights up the tower
  for (const y of [5.5, 9.5]) b.add('glass', boxG(0.55, 1.9, 0.2, 0x04060a), tx, y, tz + TW / 2 + 0.02)

  // Facade: arched double door, steps, rose window
  b.add('stone', boxG(3.8, 4.8, 0.5, 0x3b3d44, { dark: 0.3 }), 0, 0.9, zFront + 0.12)
  // The doorway: a black void with a thin line of firelight under the doors (the cue from outside)
  b.add('wood', cylG(1.45, 1.45, 0.3, 0x24180f, 14, { dark: 0.1, noise: 0.22, seed: 32 }), 0, 4.2, zFront + 0.3, 0, Math.PI / 2)
  b.add('iron', boxG(0.1, 0.1, 0.4, 0x17191d), 0, 0.9, zFront + 0.3) // threshold sill
  // Three worn steps rising to the door
  for (let i = 0; i < 3; i++) {
    b.add('stone', boxG(5 - i * 0.6, 0.3 * (i + 1), 1.2, 0x44464d, { dark: 0.3, moss: 0.2, seed: i }), 0, 0, zFront + 1.7 - i * 0.55)
  }

  const group = b.build(mats)
  // Church doors: two outward-swinging leaves (Phase 2: the bell key). A gap under them shows firelight.
  const leafBottom = 1.02
  const doorLeaf = (side: number): GateLeaf => {
    const lb = new Batch()
    const w = 1.45
    const x0 = side < 0 ? 0 : -w
    lb.add('wood', boxG(w, 3.2, 0.3, 0x24180f, { dark: 0.3, noise: 0.22, seed: 31 + side }), x0 + w / 2, 0, 0)
    lb.add('iron', boxG(w, 0.12, 0.08, 0x17191d), x0 + w / 2, 0.9, 0.18)
    lb.add('iron', boxG(w, 0.12, 0.08, 0x17191d), x0 + w / 2, 2.3, 0.18)
    lb.add('iron', boxG(0.07, 3.0, 0.08, 0x17191d), side < 0 ? w - 0.05 : -w + 0.05, 0.1, 0.18)
    const pivot = new THREE.Group()
    pivot.add(lb.build(mats))
    pivot.position.set(side * 1.45, leafBottom, zFront + 0.3)
    group.add(pivot)
    return { pivot, closed: 0, open: side < 0 ? -Math.PI / 2 : Math.PI / 2 }
  }
  const churchLeaves: GateLeaf[] = [doorLeaf(-1), doorLeaf(1)]
  const voidPanel = new THREE.Mesh(new THREE.BoxGeometry(2.9, 3.3, 0.03), new THREE.MeshBasicMaterial({ color: 0x000000 }))
  voidPanel.position.set(0, 0.9 + 1.65, zFront + 0.385)
  group.add(voidPanel)
  const strip = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.07, 0.05), flickerMaterial(ctx, 0xffa545, 2.4, 1.1, 13))
  strip.position.set(0, 0.96, zFront + 0.42)
  group.add(strip)
  ctx.rig.gates.church_doors = new Gate('church_doors', churchLeaves, [], L.x, L.z + zFront + 0.6)

  // Glowing lancet windows (flicker) on both sides, chancel and facade rose
  const glowA = flickerMaterial(ctx, 0xffb04a, 1.15, 0.5, 7)
  const glowB = flickerMaterial(ctx, 0xffa03c, 1.0, 0.6, 5)
  const glowGeo = new THREE.BoxGeometry(1.1, 3.3, 0.14)
  const tipGeo = new THREE.BoxGeometry(0.78, 0.78, 0.14)
  const windows = new THREE.Group()
  const addLancet = (x: number, y: number, z: number, ry: number, mat: THREE.Material) => {
    const w = new THREE.Group()
    const body = new THREE.Mesh(glowGeo, mat)
    const tip = new THREE.Mesh(tipGeo, mat)
    tip.position.y = 1.65
    tip.rotation.z = Math.PI / 4
    w.add(body, tip)
    w.position.set(x, y, z)
    w.rotation.y = ry
    windows.add(w)
  }
  let k = 0
  for (const side of [-1, 1]) {
    for (let z = zBack + 2.2; z < zFront - 1.5; z += 4.6) {
      addLancet(side * (NW / 2 + 0.05), 4.8, z + 2.3, side * (Math.PI / 2), k++ % 2 ? glowA : glowB)
    }
  }
  // north chancel: the confessional window, curtained from inside; only a flickering slit shows below it
  addLancet(0, 4.5, zBack - 4.72, Math.PI, flickerMaterial(ctx, 0xff9a3a, 1.5, 1.0, 17))
  const curtain = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.9, 0.12), new THREE.MeshStandardMaterial({ color: 0x120608, roughness: 1 }))
  curtain.position.set(0, 5.1, zBack - 4.84)
  windows.add(curtain)
  // facade: two flanking lancets and a rose window above the door
  addLancet(-4.1, 4.2, zFront + 0.06, 0, glowB)
  addLancet(4.1, 4.2, zFront + 0.06, 0, glowA)
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.16, 18), glowB)
  rose.rotation.x = Math.PI / 2
  rose.position.set(0, 9.6, zFront + 0.1)
  windows.add(rose)
  group.add(windows)
  group.position.set(L.x, gy, L.z)

  // Churchyard: iron fence with a south gate, stone gate posts and lanterns
  const fence = new Batch()
  const lanterns: THREE.Mesh[] = []
  const fx = 19
  const fzFront = 17
  const fzBack = -12
  const gate = 2.3
  const lines = [
    [{ x: -gate - 0.4, z: fzFront }, { x: -fx, z: fzFront }, { x: -fx, z: fzBack }, { x: fx, z: fzBack }, { x: fx, z: fzFront }, { x: gate + 0.4, z: fzFront }],
  ]
  for (const line of lines) addFence(fence, ctx, line, L, 'iron', 1.9)
  for (const side of [-1, 1]) {
    fence.add('stone', boxG(0.95, 2.9, 0.95, 0x4a4c53, { dark: 0.5, moss: 0.3, seed: side + 4 }), side * (gate + 0.7), 0, fzFront)
    fence.add('stone', boxG(1.2, 0.3, 1.2, 0x3a3c42), side * (gate + 0.7), 2.9, fzFront)
    fence.add('stone', coneG(0.5, 0.8, 0x3a3c42, 4), side * (gate + 0.7), 3.2, fzFront, Math.PI / 4)
    // open gate leaf swung inwards
    fence.add('iron', boxG(0.07, 2.0, 2.0, 0x15171b), side * (gate + 0.25), 0, fzFront - 1.05, 0.0)
    ctx.colliders.addCircle(L.x + side * (gate + 0.7), L.z + fzFront, 0.55)
    // lantern on the pillar
    const lanternGlow = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.5, 0.35), flickerMaterial(ctx, 0xffb25e, 1.6, 0.5, 11))
    lanternGlow.position.set(side * (gate + 0.7), 3.95, fzFront)
    fence.add('iron', boxG(0.5, 0.08, 0.5, 0x15171b), side * (gate + 0.7), 3.62, fzFront)
    lanterns.push(lanternGlow)
  }
  const fenceGroup = fence.build(mats)
  for (const m of lanterns) fenceGroup.add(m)
  fenceGroup.position.set(L.x, gy, L.z)

  // Flagstone path from the gate to the door
  const flags = new Batch()
  for (let z = zFront + 3.0; z < fzFront + 0.5; z += 1.6) {
    flags.add('stone', boxG(2.2 + rnd() * 0.5, 0.08, 1.2, 0x3b3d43, { noise: 0.25, seed: z }), (rnd() - 0.5) * 0.5, 0.3, z, (rnd() - 0.5) * 0.2)
  }
  const flagGroup = flags.build(mats)
  flagGroup.position.set(L.x, gy - 0.3 + 0.0, L.z)

  // Colliders: nave, chancel, tower, wall of steps at the door stays walkable
  ctx.colliders.addBox(L.x, L.z + nz, NW / 2 + 0.4, NL / 2 + 0.4)
  ctx.colliders.addBox(L.x, L.z + zBack - 2.2, 3.7, 2.7)
  ctx.colliders.addBox(L.x + tx, L.z + tz, TW / 2 + 0.3, TW / 2 + 0.3)
  ctx.colliders.addBox(L.x, L.z + zFront + 1.2, 2.6, 1.3) // the steps

  // One real light behind the east gate lantern
  const lamp = ctx.lamps[2]
  if (lamp) lamp.position.set(L.x + gate + 0.7, gy + 3.6, L.z + fzFront - 0.8)

  const out = new THREE.Group()
  out.name = 'church'
  out.add(group, fenceGroup, flagGroup)
  return out
}

export const churchAnchors = (() => {
  const L = CONFIG.landmarks.church
  return { door: { x: L.x, z: L.z + 7.6 }, northWall: { x: L.x, z: L.z - 14 } }
})()
