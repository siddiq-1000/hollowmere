import * as THREE from 'three'
import { CONFIG } from '../../../config/config'
import { Batch, boxG, addFence, flickerMaterial, gableG, type BuildCtx, type MatKey } from '../kit'

/**
 * Haunted house exterior: two decayed storeys, rear wing, porch, boarded windows and a dead
 * yard. The front door faces south (+Z) onto the path to the fountain. In Phase 1 the door is
 * a locked prop; Phase 2 hangs the iron-key lock on it (see `anchors.houseDoor`).
 */
export function buildHauntedHouse(ctx: BuildCtx, mats: Record<MatKey, THREE.Material>): THREE.Group {
  const L = CONFIG.landmarks.hauntedHouse
  const W = 20
  const D = 11
  const H = 7.4
  const floorY = 0.8
  const b = new Batch()
  const rnd = ctx.rng

  // Foundation and walls
  b.add('stone', boxG(W + 0.8, 1.0, D + 0.8, 0x2f2f33, { dark: 0.5, moss: 0.5, seed: 3 }))
  b.add('plaster', boxG(W, H, D, 0x6b6966, { dark: 0.6, noise: 0.18, moss: 0.35, seed: 5 }), 0, floorY, 0)

  // Rear wing with its own roof
  const wingX = 6.5
  const wingZ = -D / 2 - 3.1
  b.add('stone', boxG(9.6, 0.9, 7.6, 0x2f2f33, { dark: 0.5, moss: 0.4, seed: 8 }), wingX, 0, wingZ)
  b.add('plaster', boxG(9, 5.8, 7, 0x65635f, { dark: 0.6, noise: 0.18, moss: 0.3, seed: 6 }), wingX, floorY, wingZ)
  b.add('roof', gableG(10.4, 3.4, 8.4, 0x2a2838, { noise: 0.1, seed: 2 }), wingX, floorY + 5.8, wingZ)

  // Main roof (ridge along X) and chimneys
  b.add('roof', gableG(D + 2.4, 4.8, W + 2.6, 0x292737, { noise: 0.12, seed: 4 }), 0, floorY + H, 0, Math.PI / 2)
  b.add('stone', boxG(1.4, 6.4, 1.4, 0x3a3836, { dark: 0.4, moss: 0.2, seed: 11 }), -6.2, floorY + H - 0.4, -1.4)
  b.add('stone', boxG(1.4, 5.6, 1.4, 0x3a3836, { dark: 0.4, moss: 0.2, seed: 12 }), 5.4, floorY + H - 0.4, 1.2)
  b.add('stone', boxG(1.7, 0.25, 1.7, 0x2b2a29), -6.2, floorY + H + 6.0, -1.4)

  // Front windows (ground + first floor), some boarded, some with broken shutters
  const front = D / 2
  const addWindow = (x: number, y: number, z: number, ry: number, boarded: boolean, shutter: boolean) => {
    const sx = Math.cos(ry)
    const sz = -Math.sin(ry)
    b.add('wood', boxG(1.35, 2.15, 0.1, 0x2d2118, { dark: 0.2 }), x, y - 0.12, z, ry)
    b.add('glass', boxG(1.05, 1.85, 0.1, 0x070a10, { noise: 0.4 }), x + (-sz) * 0.06, y, z + sx * 0.06, ry)
    if (boarded) {
      for (let i = 0; i < 3; i++) {
        const dy = 0.45 - i * 0.45
        b.add('wood', boxG(1.7, 0.2, 0.07, 0x4a3b2c, { dark: 0.3, seed: i + x }), x + (-sz) * 0.14, y + 0.93 + dy, z + sx * 0.14, ry, 0, (rnd() - 0.5) * 0.5)
      }
    }
    if (shutter) {
      const side = rnd() > 0.5 ? 1 : -1
      b.add('wood', boxG(0.55, 1.95, 0.07, 0x1f2a2c, { dark: 0.4, seed: x }), x + sx * side * 0.95, y - 0.05, z + sz * side * 0.95 + 0.25, ry + side * 0.9, 0, side * 0.12)
    }
  }
  const groundWin = [-7.6, -4.2, 4.2, 7.6]
  const upperWin = [-8, -4, 0, 4, 8]
  groundWin.forEach((x, i) => addWindow(x, floorY + 1.3, front + 0.02, 0, i === 1 || i === 2, i === 0 || i === 3))
  upperWin.forEach((x, i) => {
    if (x === 4) return // the candle window is added below
    addWindow(x, floorY + 4.7, front + 0.02, 0, i === 2, i % 2 === 0)
  })
  // Sides and back
  for (const sx of [-1, 1]) {
    for (const z of [-3, 2.5]) {
      addWindow(sx * (W / 2 + 0.02), floorY + 1.3, z, sx * (Math.PI / 2), rnd() > 0.5, false)
      addWindow(sx * (W / 2 + 0.02), floorY + 4.7, z, sx * (Math.PI / 2), false, rnd() > 0.5)
    }
  }
  for (const x of [-7, -2.5, 2.5, 7]) addWindow(x, floorY + 4.7, -D / 2 - 0.02, Math.PI, x > 0 && x < 4, false)

  // Door, porch and steps
  b.add('wood', boxG(2.0, 2.9, 0.18, 0x2b1d13, { dark: 0.3, noise: 0.2, seed: 21 }), 0, floorY, front + 0.04)
  b.add('wood', boxG(2.5, 0.22, 0.22, 0x21160e), 0, floorY + 2.9, front + 0.05)
  b.add('iron', boxG(0.28, 0.16, 0.1, 0x25282e), 0.62, floorY + 1.4, front + 0.17) // lock plate
  b.add('wood', boxG(8.6, 0.1, 3.4, 0x3d2f23, { dark: 0.5, noise: 0.25, seed: 4 }), 0, 0.3, front + 1.7)
  for (const x of [-4.1, -1.6, 1.6, 4.1]) b.add('wood', boxG(0.24, 3.0, 0.24, 0x2f241b, { dark: 0.3, seed: x }), x, 0.34, front + 3.2)
  b.add('wood', boxG(9.0, 0.22, 3.8, 0x20262c, { dark: 0.2 }), 0, 3.4, front + 1.7, 0, -0.1)
  b.add('wood', boxG(1.6, 0.08, 0.7, 0x34281d, { dark: 0.4 }), 0, 0.3, front + 3.65)
  // Sagging porch rail with a gap in front of the steps
  b.add('wood', boxG(2.4, 0.1, 0.1, 0x2f241b), -3.0, 1.0, front + 3.2, 0, 0, -0.08)
  b.add('wood', boxG(2.4, 0.1, 0.1, 0x2f241b), 3.0, 1.0, front + 3.2, 0, 0, 0.1)

  // Ivy / rot patches that break up the wall silhouette
  for (let i = 0; i < 16; i++) {
    const onFront = i % 2 === 0
    const w = 1 + rnd() * 2.2
    const h = 1.5 + rnd() * 3
    const x = (rnd() - 0.5) * (W - 2)
    b.add('earth', boxG(w, h, 0.07, 0x1b2a19, { noise: 0.4, seed: i }), x, floorY + rnd() * 2.6, onFront ? front + 0.015 : -front - 0.015)
  }

  // Cellar bulkhead on the west side: stone cheeks, a dark stairwell and a splintered hatch
  const cx = -W / 2 - 2.4
  const cz = 1.5
  b.add('stone', boxG(0.5, 1.5, 3.2, 0x44464b, { dark: 0.5, moss: 0.4, seed: 51 }), cx, 0, cz - 1.7) // north cheek
  b.add('stone', boxG(0.5, 1.5, 3.2, 0x44464b, { dark: 0.5, moss: 0.4, seed: 52 }), cx, 0, cz + 1.7)
  b.add('earth', boxG(1.9, 0.06, 3.0, 0x020203, { noise: 0 }), cx + 0.1, 0.04, cz) // the black stairwell
  for (let i = 0; i < 5; i++) b.add('stone', boxG(0.55, 0.12 + i * 0.1, 1.5, 0x34363b, { dark: 0.4, seed: 53 + i }), cx + 0.65 - i * 0.3, 0.06, cz) // steps climbing out of the dark
  b.add('wood', boxG(1.6, 0.1, 1.5, 0x2a2118, { dark: 0.4, noise: 0.3, seed: 58 }), cx - 0.85, 1.35, cz - 0.9, 0, 0, 0.9) // hatch leaf, ajar
  b.add('wood', boxG(1.6, 0.1, 1.4, 0x2a2118, { dark: 0.4, noise: 0.3, seed: 59 }), cx + 0.3, 1.5, cz + 1.0, 0.3, 0, -0.2) // second leaf, fallen askew
  b.add('stone', boxG(0.5, 0.35, 2.6, 0x3a3c41, { dark: 0.4, seed: 60 }), cx + 0.95, 0, cz) // threshold into the house wall
  ctx.colliders.addBox(L.x + cx, L.z + cz, 1.4, 2.5)

  // A gutted wardrobe frame dragged onto the lawn (the upstairs one is Phase 3)
  const wx = -6.0
  const wz = front + 1.3
  b.add('wood', boxG(0.1, 2.15, 0.62, 0x3b2d20, { dark: 0.4, noise: 0.3, seed: 61 }), wx - 0.62, 0.3, wz)
  b.add('wood', boxG(0.1, 2.15, 0.62, 0x3b2d20, { dark: 0.4, noise: 0.3, seed: 62 }), wx + 0.62, 0.3, wz)
  b.add('wood', boxG(1.34, 0.12, 0.66, 0x34281c, { dark: 0.3, seed: 63 }), wx, 2.4, wz)
  b.add('wood', boxG(1.2, 0.08, 0.5, 0x34281c, { dark: 0.3, seed: 64 }), wx, 1.4, wz)
  b.add('wood', boxG(1.34, 0.12, 0.66, 0x2a2016, { dark: 0.5, seed: 65 }), wx, 0.2, wz)
  b.add('wood', boxG(0.7, 1.9, 0.07, 0x3b2d20, { dark: 0.5, noise: 0.3, seed: 66 }), wx + 1.1, 0.3, wz + 0.5, 0.5, 0.0, -0.22) // a door leaning off its hinges
  ctx.colliders.addBox(L.x + wx, L.z + wz, 0.75, 0.4)

  const group = b.build(mats)
  const gy = ctx.heightAt(L.x, L.z)
  group.position.set(L.x, gy, L.z)

  // A single weak candle in an upstairs window: the only light in the house
  const candle = flickerMaterial(ctx, 0xff9a3c, 0.9, 0.55, 9)
  const pane = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.85, 0.1), candle)
  pane.position.set(4, floorY + 4.7, front + 0.08)
  group.add(pane)

  // Yard fence with a gap at the path
  const fence = new Batch()
  const yard = [
    [{ x: -15, z: 14 }, { x: -15, z: -12 }, { x: 15, z: -12 }, { x: 15, z: 14 }],
    [{ x: -15, z: 14 }, { x: -3, z: 14 }],
    [{ x: 3, z: 14 }, { x: 15, z: 14 }],
  ]
  for (const line of yard) addFence(fence, ctx, line, L, 'wood', 1.4)
  const fenceGroup = fence.build(mats)
  fenceGroup.position.set(L.x, gy, L.z)

  // Colliders: main block, wing and the porch posts (the porch itself is walkable)
  ctx.colliders.addBox(L.x, L.z, W / 2 + 0.3, D / 2 + 0.3)
  ctx.colliders.addBox(L.x + wingX, L.z + wingZ, 4.7, 3.8)
  for (const x of [-4.1, -1.6, 1.6, 4.1]) ctx.colliders.addCircle(L.x + x, L.z + front + 3.2, 0.2)

  const out = new THREE.Group()
  out.name = 'hauntedHouse'
  out.add(group, fenceGroup)
  return out
}

/** Phase 2 hooks: where the locked door and cellar entrance live. */
export const houseAnchors = (() => {
  const L = CONFIG.landmarks.hauntedHouse
  return {
    door: { x: L.x, z: L.z + 5.5 + 0.2 },
    cellarStairs: { x: L.x - 10 - 2.4 + 0.2, z: L.z + 1.5 },
    wardrobeFrame: { x: L.x - 6.0, z: L.z + 5.5 + 1.3 },
    candleWindow: { x: L.x + 4, y: 0.8 + 4.7, z: L.z + 5.5 + 0.3 },
  }
})()
