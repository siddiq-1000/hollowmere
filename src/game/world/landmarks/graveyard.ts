import * as THREE from 'three'
import { CONFIG } from '../../../config/config'
import { mulberry32 } from '../../../core/util'
import { Gate, type GateLeaf } from '../gates'
import { graveyard as graveyardMonuments0 } from '../layout'
import { Batch, addFence, boxG, coneG, cylG, gableG, type BuildCtx, type MatKey } from '../kit'

const L = CONFIG.landmarks.graveyard
const FX = 16 // half width of the fenced yard (x)
const FZ = 14 // half depth (z)
const GATE = 1.8 // half width of the west gate (closed and locked until the cemetery key is used)
const ROW_Z = [-11.5, -8, -4.5, 6, 9.5, 2.5] // local rows; the path to the crypt runs along z = 0
const COL_X = [-12, -8.4, -4.8, -1.2, 2.4, 6]

/**
 * Graveyard: crooked instanced tombstones in rows, an iron fence with the west gate standing
 * open, and a stone crypt at the east end with a closed iron door.
 * `graveyardAnchors.thirdGrave` is the third stone from the gate on the row z = -4.5 (Phase 5).
 */
export function buildGraveyard(ctx: BuildCtx, mats: Record<MatKey, THREE.Material>): THREE.Group {
  const gy = ctx.heightAt(L.x, L.z)
  const rnd = mulberry32(4401)
  const out = new THREE.Group()
  out.name = 'graveyard'

  // Tombstone species, each a single merged geometry
  const species = {
    slab: (() => {
      const b = new Batch()
      b.add('stone', boxG(0.95, 1.05, 0.24, 0x7a7c82, { dark: 0.5, noise: 0.18, moss: 0.4, seed: 1 }))
      b.add('stone', cylG(0.475, 0.475, 0.24, 0x7a7c82, 10, { dark: 0, noise: 0.18, seed: 2 }), 0, 1.05, 0.12, 0, Math.PI / 2)
      return b.mergedGeometry('stone')
    })(),
    cross: (() => {
      const b = new Batch()
      b.add('stone', boxG(0.3, 1.7, 0.22, 0x73757b, { dark: 0.5, noise: 0.18, moss: 0.4, seed: 3 }))
      b.add('stone', boxG(1.0, 0.28, 0.22, 0x73757b, { dark: 0.2, noise: 0.18, seed: 4 }), 0, 1.0, 0)
      b.add('stone', boxG(0.7, 0.25, 0.7, 0x5c5e64, { dark: 0.4, seed: 5 }), 0, -0.1, 0)
      return b.mergedGeometry('stone')
    })(),
    obelisk: (() => {
      const b = new Batch()
      b.add('stone', cylG(0.2, 0.36, 1.9, 0x797b81, 4, { dark: 0.55, noise: 0.18, moss: 0.3, seed: 6 }), 0, 0, 0, Math.PI / 4)
      b.add('stone', coneG(0.28, 0.45, 0x797b81, 4, { noise: 0.1, seed: 7 }), 0, 1.9, 0, Math.PI / 4)
      b.add('stone', boxG(0.8, 0.3, 0.8, 0x5c5e64, { dark: 0.4, seed: 8 }), 0, -0.1, 0)
      return b.mergedGeometry('stone')
    })(),
    broken: (() => {
      const b = new Batch()
      b.add('stone', boxG(0.9, 0.55, 0.24, 0x6d6f75, { dark: 0.5, noise: 0.2, moss: 0.5, seed: 9 }))
      b.add('stone', boxG(0.5, 0.5, 0.24, 0x6d6f75, { dark: 0.2, noise: 0.2, seed: 10 }), 0.1, 0.55, 0, 0, 0, -0.45)
      return b.mergedGeometry('stone')
    })(),
  }
  const moundGeo = new Batch().add('earth', boxG(0.85, 0.2, 1.9, 0x2b2318, { noise: 0.3, seed: 11 })).mergedGeometry('earth')

  const lists: Record<keyof typeof species, THREE.Matrix4[]> = { slab: [], cross: [], obelisk: [], broken: [] }
  const mounds: THREE.Matrix4[] = []
  const kinds = Object.keys(species) as Array<keyof typeof species>
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const found: Array<{ x: number; z: number; index: number }> = []
  let counter = 0

  for (const zl of ROW_Z) {
    COL_X.forEach((xl, ci) => {
      // The odd missing stone makes the rows feel old rather than gridded
      if (rnd() < 0.1 && !(zl === -4.5 && ci === 2)) return
      const x = L.x + xl + (rnd() - 0.5) * 0.7
      const z = L.z + zl + (rnd() - 0.5) * 0.6
      const kind = zl === -4.5 && ci === 2 ? 'slab' : kinds[Math.floor(rnd() * kinds.length)]!
      const yaw = -Math.PI / 2 + (rnd() - 0.5) * 0.3 // stones face the path (west)
      e.set((rnd() - 0.5) * 0.14, yaw, (rnd() - 0.5) * 0.28)
      q.setFromEuler(e)
      const y = ctx.heightAt(x, z) - 0.08
      const s = 0.9 + rnd() * 0.3
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s))
      lists[kind].push(m.clone())
      mounds.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 1.15, ctx.heightAt(x + 1.15, z) - 0.04, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2 + (rnd() - 0.5) * 0.1, 0)), new THREE.Vector3(1, 1, 1)))
      ctx.colliders.addCircle(x, z, 0.5)
      if (zl === -4.5 && ci === 2) {
        found.push({ x, z, index: counter })
      }
      counter++
    })
  }
  const third = found[0]
  if (!third) throw new Error('graveyard: third grave missing')
  graveyardAnchors.thirdGrave = { x: third.x, z: third.z }
  graveyardAnchors.thirdGraveIndex = third.index

  const col = new THREE.Color()
  const addInstances = (geo: THREE.BufferGeometry, mats4: THREE.Matrix4[], mat: THREE.Material, shadow: boolean, tint: boolean) => {
    if (!mats4.length) return
    const mesh = new THREE.InstancedMesh(geo, mat, mats4.length)
    mats4.forEach((mm, i) => {
      mesh.setMatrixAt(i, mm)
      if (tint) mesh.setColorAt(i, col.setScalar(0.82 + rnd() * 0.3))
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    out.add(mesh)
  }
  for (const k of kinds) addInstances(species[k], lists[k], mats.stone, true, true)
  addInstances(moundGeo, mounds, mats.earth, false, false)

  // Phase 3: two great monuments by the east fence. You crouch behind them to hide from the Sentinel.
  const mon = new Batch()
  for (const m0 of graveyardMonuments0.monuments) {
    const lx = m0.x - L.x
    const lz = m0.z - L.z
    mon.add('stone', boxG(1.4, 0.35, 3.0, 0x3c3e44, { dark: 0.4, moss: 0.5, seed: 41 }), lx, 0, lz)
    mon.add('stone', boxG(0.8, 2.7, 2.5, 0x6a6c72, { dark: 0.55, noise: 0.18, moss: 0.4, seed: 42 }), lx, 0.3, lz, 0, 0.05)
    mon.add('stone', boxG(1.0, 0.25, 2.8, 0x55575d, { dark: 0.3, noise: 0.2, seed: 43 }), lx, 3.0, lz)
    mon.add('stone', boxG(0.3, 1.1, 0.3, 0x55575d, { dark: 0.4, seed: 44 }), lx - 0.1, 3.25, lz)
    mon.add('stone', boxG(0.9, 0.28, 0.3, 0x55575d, { dark: 0.4, seed: 45 }), lx - 0.1, 3.85, lz)
    ctx.colliders.addBox(m0.x, m0.z, 0.65, 1.55)
  }
  const monGroup = mon.build(mats)
  monGroup.position.set(L.x, gy, L.z)
  out.add(monGroup)
  // Iron fence with an open gate to the west and stone posts; a dead tree inside the yard
  const fence = new Batch()
  const lines = [[{ x: -FX, z: -GATE }, { x: -FX, z: -FZ }, { x: FX, z: -FZ }, { x: FX, z: FZ }, { x: -FX, z: FZ }, { x: -FX, z: GATE }]]
  for (const line of lines) addFence(fence, ctx, line, L, 'iron', 1.9)
  for (const side of [-1, 1]) {
    fence.add('stone', boxG(0.9, 2.7, 0.9, 0x4d4f56, { dark: 0.5, moss: 0.3, seed: side + 20 }), -FX, 0, side * (GATE + 0.45))
    fence.add('stone', boxG(1.15, 0.28, 1.15, 0x3c3e44), -FX, 2.7, side * (GATE + 0.45))
    fence.add('stone', coneG(0.5, 0.7, 0x3c3e44, 4, { seed: 3 }), -FX, 2.98, side * (GATE + 0.45), Math.PI / 4)
    ctx.colliders.addCircle(L.x - FX, L.z + side * (GATE + 0.45), 0.55)
  }
  const fenceGroup = fence.build(mats)
  fenceGroup.position.set(L.x, gy, L.z)
  out.add(fenceGroup)
  // The gate: two iron leaves hinged on the posts, closed and locked (Phase 2: the cemetery key)
  const leafGeo = (len: number): THREE.Group => {
    const lb = new Batch()
    lb.add('iron', boxG(len, 0.1, 0.06, 0x1a1c20), len / 2, 0.3, 0)
    lb.add('iron', boxG(len, 0.1, 0.06, 0x1a1c20), len / 2, 1.7, 0)
    lb.add('iron', boxG(0.07, 1.9, 0.07, 0x1a1c20), 0.04, 0.15, 0)
    lb.add('iron', boxG(0.07, 1.9, 0.07, 0x1a1c20), len - 0.04, 0.15, 0)
    for (let i = 1; i < 7; i++) {
      lb.add('iron', boxG(0.05, 1.8, 0.05, 0x1a1c20), (i * len) / 7, 0.1, 0)
      lb.add('iron', coneG(0.045, 0.16, 0x1a1c20, 4), (i * len) / 7, 1.9, 0)
    }
    return lb.build(mats)
  }
  const gateLeaves: GateLeaf[] = []
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group()
    pivot.position.set(-FX, 0, side * GATE)
    pivot.add(leafGeo(GATE))
    fenceGroup.add(pivot)
    gateLeaves.push({ pivot, closed: side * (Math.PI / 2), open: 0 })
  }
  const gateBlock = ctx.colliders.addSegment(L.x - FX, L.z - GATE, L.x - FX, L.z + GATE, 0.3)
  ctx.rig.gates.graveyard_gate = new Gate('graveyard_gate', gateLeaves, gateBlock ? [gateBlock] : [], L.x - FX, L.z)

  // Crypt at the east end, door facing west onto the path
  const crypt = new Batch()
  const cx = 12.4
  crypt.add('stone', boxG(6.0, 0.6, 5.6, 0x2c2d31, { dark: 0.5, moss: 0.5, seed: 31 }), cx, 0, 0)
  crypt.add('stone', boxG(5.2, 3.4, 4.8, 0x5a5c62, { dark: 0.65, noise: 0.18, moss: 0.4, seed: 32 }), cx, 0.5, 0)
  crypt.add('roof', gableG(6.0, 1.8, 5.8, 0x32343b, { dark: 0.3, noise: 0.15, moss: 0.5, seed: 33 }), cx, 3.9, 0, Math.PI / 2)
  // door recess, lintel, columns
  const dx = cx - 2.4 - 0.1
  crypt.add('iron', boxG(0.2, 2.5, 1.9, 0x0b0c0e, { noise: 0.2, seed: 34 }), dx, 0.5, 0)
  for (const side of [-1, 1]) {
    crypt.add('stone', cylG(0.28, 0.32, 3.2, 0x66686e, 8, { dark: 0.5, seed: 35 }), cx - 2.75, 0.6, side * 1.3)
  }
  crypt.add('stone', boxG(0.9, 0.5, 3.6, 0x4e5056, { dark: 0.3, seed: 36 }), cx - 2.75, 3.7, 0)
  for (let i = 0; i < 3; i++) crypt.add('stone', boxG(1.0, 0.18 * (i + 1), 3.0 - i * 0.2, 0x4a4c52, { dark: 0.4, moss: 0.3, seed: i }), cx - 3.6 + i * 0.3, 0, 0)
  // an iron bell hung over the door, a hint for the bell key
  crypt.add('iron', coneG(0.28, 0.4, 0x2a2c31, 8, { noise: 0.2, seed: 37 }), cx - 2.9, 3.0, 0)
  crypt.add('iron', boxG(0.04, 0.5, 0.04, 0x15171b), cx - 2.9, 3.4, 0)
  const cryptGroup = crypt.build(mats)
  cryptGroup.position.set(L.x, gy, L.z)
  out.add(cryptGroup)
  // The crypt's iron door: a barred leaf hinged on the north side, swings outward onto the steps.
  // No key: it simply opens (the puzzle is inside).
  const door = new THREE.Group()
  const doorBatch = new Batch()
  for (let i = 0; i < 7; i++) doorBatch.add('iron', boxG(0.07, 2.4, 0.07, 0x15171b), 0, 0.05, 0.1 + i * 0.285)
  doorBatch.add('iron', boxG(0.07, 0.1, 1.9, 0x15171b), 0, 1.7, 0.95)
  doorBatch.add('iron', boxG(0.07, 0.1, 1.9, 0x15171b), 0, 0.4, 0.95)
  door.add(doorBatch.build(mats))
  door.position.set(dx - 0.1, 0.5, -0.95)
  cryptGroup.add(door)
  // closed: leaf spans +z from the hinge; open: swung out to the west (-x)
  ctx.rig.gates.crypt_door = new Gate('crypt_door', [{ pivot: door, closed: 0, open: -Math.PI / 2 }], [], L.x + dx - 0.1, L.z)
  ctx.colliders.addBox(L.x + cx, L.z, 3.0, 2.9)
  ctx.colliders.addBox(L.x + cx - 3.4, L.z, 1.0, 1.7) // steps

  return out
}

export const graveyardAnchors: {
  gate: { x: number; z: number }
  crypt: { x: number; z: number }
  cryptDoor: { x: number; z: number }
  thirdGrave: { x: number; z: number }
  thirdGraveIndex: number
} = {
  gate: { x: L.x - FX, z: L.z },
  crypt: { x: L.x + 12.4, z: L.z },
  cryptDoor: { x: L.x + 12.4 - 2.6, z: L.z },
  thirdGrave: { x: L.x + COL_X[2]!, z: L.z + ROW_Z[2]! },
  thirdGraveIndex: -1,
}
