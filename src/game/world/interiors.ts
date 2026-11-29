import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import { STORY } from '../../config/story'
import type { Zone } from '../player'
import { Colliders } from './collision'
import type { BuildCtx } from './kit'
import { buildChurchInterior } from './churchInterior'
import { bedroom, churchInterior, house, pockets } from './layout'
import { makeBottleMesh, makeCoinMesh, makeGoldMesh, makeKeyMesh } from './pickups'
import { makeCobbleTexture } from './textures'

/**
 * Two sealed interior rooms, parked far outside the village so they never show in the open world:
 *  - the cellar under the haunted house (stairs, the old chest, the skeleton in a rotting coat);
 *  - the crypt at the end of the graveyard (a rope that sets the toll, three bells, a latched niche).
 * The player is teleported in with a fade; each room has its own colliders and floor height.
 */
export type Pocket = {
  id: 'cellar' | 'crypt' | 'bedroom' | 'church' | 'sewer'
  zone: Zone
  /** Where the player appears when entering, and where the exit prompt lives. */
  enter: { x: number; z: number; yaw: number }
  exitSpot: { x: number; z: number }
  /** World points where the two pocket lamps go while the player is inside. */
  lights: Array<{ x: number; y: number; z: number }>
}

const std = (hex: number, rough = 0.95, metal = 0) => new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal })

function roomShell(cx: number, cz: number, hx: number, hz: number, h: number, tint: number): THREE.Group {
  const g = new THREE.Group()
  const wallTex = makeCobbleTexture()
  wallTex.repeat.set(hx, h / 1.2)
  const floorTex = wallTex.clone()
  floorTex.repeat.set(hx, hz)
  floorTex.needsUpdate = true
  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(hx * 2, h, hz * 2),
    new THREE.MeshStandardMaterial({ map: wallTex, color: tint, roughness: 1, side: THREE.BackSide }),
  )
  shell.position.set(cx, h / 2, cz)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorTex, color: tint, roughness: 1 }))
  floor.position.set(cx, 0.01, cz)
  g.add(shell, floor)
  return g
}

function makeZone(id: string, cx: number, cz: number, hx: number, hz: number, colliders: Colliders, eye?: number, surface: Zone['surface'] = 'stone'): Zone {
  const m = 0.45
  return {
    id,
    colliders,
    floorY: 0,
    surface,
    eye,
    clamp: (x, z) => ({ x: Math.max(cx - hx + m, Math.min(cx + hx - m, x)), z: Math.max(cz - hz + m, Math.min(cz + hz - m, z)) }),
  }
}

/** A low-poly skeleton lying in the chest, in the rags of a coat, one hand closed round a bottle. */
function skeleton(): THREE.Group {
  const g = new THREE.Group()
  const bone = std(0xcfc6ac, 0.8)
  const coat = std(0x2a1d14, 1)
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
    mesh.position.set(x, y, z)
    mesh.rotation.set(rx, ry, rz)
    g.add(mesh)
    return mesh
  }
  // skull and jaw
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.12, 9, 7), bone)
  skull.position.set(-0.78, 0.1, 0.02)
  skull.scale.set(1, 0.95, 0.9)
  g.add(skull)
  box(0.1, 0.05, 0.12, bone, -0.7, -0.01, 0.02)
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 5, 4), std(0x050505))
    eye.position.set(-0.69, 0.13, s * 0.045)
    g.add(eye)
  }
  // spine and ribs
  box(0.7, 0.04, 0.05, bone, -0.2, 0.0, 0.0)
  for (let i = 0; i < 5; i++) {
    for (const s of [-1, 1]) box(0.025, 0.04, 0.3, bone, -0.5 + i * 0.1, 0.04, s * 0.13, s * 0.35)
  }
  // pelvis and legs, knees drawn up
  box(0.12, 0.05, 0.26, bone, 0.22, 0.0, 0)
  for (const s of [-1, 1]) {
    box(0.4, 0.045, 0.045, bone, 0.45, 0.04, s * 0.11, 0, s * 0.2, 0)
    box(0.35, 0.04, 0.04, bone, 0.7, 0.08, s * 0.15, 0, s * -0.3, 0.2)
  }
  // arms, folded on the chest; the right hand holds the bottle's place
  box(0.3, 0.04, 0.04, bone, -0.4, 0.11, -0.17, 0, 0.6, 0)
  box(0.3, 0.04, 0.04, bone, -0.4, 0.11, 0.17, 0, -0.6, 0)
  // the rotting coat: draped patches, with holes where the cloth is gone
  box(0.62, 0.08, 0.5, coat, -0.15, 0.06, 0, 0, 0.1, 0.03)
  box(0.34, 0.06, 0.22, coat, 0.4, 0.04, 0.12, 0, -0.2, 0)
  box(0.3, 0.05, 0.16, coat, -0.55, 0.05, -0.16, 0, 0.3, 0)
  box(0.12, 0.05, 0.4, coat, -0.35, 0.08, 0.28, 0, 0.1, 0.1)
  return g
}

export function buildInteriors(ctx: BuildCtx): { group: THREE.Group; cellar: Pocket; crypt: Pocket; bedroom: Pocket; church: Pocket } {
  const group = new THREE.Group()
  group.name = 'interiors'
  const rig = ctx.rig

  // ===== CELLAR ====================================================================================
  const C = pockets.cellar
  const cCol = new Colliders()
  group.add(roomShell(C.x, C.z, C.halfX, C.halfZ, C.ceilY, 0x8a8f96))
  // stairs against the east wall, rising towards a square of dim light (the open hatch)
  const stairs = new THREE.Group()
  for (let i = 0; i < 6; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.3 * (i + 1), 1.5), std(0x5a4a38, 1))
    step.position.set(C.x + C.halfX - 0.22 - (5 - i) * 0.0 - (5 - i) * 0.45 + 0.0, 0.15 * (i + 1), C.z)
    stairs.add(step)
  }
  const hatchGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.2).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a3340 }))
  hatchGlow.position.set(C.x + C.halfX - 0.8, C.ceilY - 0.02, C.z)
  group.add(stairs, hatchGlow)
  // barrels, crates and a shelf along the north wall
  const wood = std(0x3b2b1d, 1)
  const barrel = (x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.9, 10), wood)
    m.position.set(C.x + x, 0.45, C.z + z)
    group.add(m)
    cCol.addCircle(C.x + x, C.z + z, 0.4)
  }
  barrel(-3.7, 2.7)
  barrel(-3.0, 2.9)
  barrel(0.4, 2.8)
  const crate = (x: number, z: number, s: number, ry: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), wood)
    m.position.set(C.x + x, s / 2, C.z + z)
    m.rotation.y = ry
    group.add(m)
    cCol.addCircle(C.x + x, C.z + z, s * 0.7)
  }
  crate(2.2, 2.7, 0.8, 0.3)
  crate(3.0, -2.6, 0.7, 0.8)
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.8, 0.4), wood)
  shelf.position.set(C.x + 0.4, 0.9, C.z - C.halfZ + 0.25)
  group.add(shelf)
  cCol.addBox(C.x + 0.4, C.z - C.halfZ + 0.25, 1.5, 0.2)
  for (let i = 0; i < 5; i++) {
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.22, 7), std(0x6f8a7a, 0.3))
    jar.position.set(C.x - 0.8 + i * 0.45, 1.25 + (i % 2) * 0.4, C.z - C.halfZ + 0.4)
    group.add(jar)
  }
  // the old chest: a trunk with a hinged lid
  const chestX = C.x - 2.5
  const chestZ = C.z - 0.6
  const chest = new THREE.Group()
  const iron = std(0x1d1f23, 0.5, 0.7)
  chest.position.set(chestX, 0, chestZ)
  const shellW = 2.1
  const shellD = 1.0
  const shellH = 0.8
  const parts: Array<[number, number, number, number, number, number]> = [
    [shellW, 0.08, shellD, 0, 0.04, 0], // bottom
    [shellW, shellH, 0.08, 0, shellH / 2, -shellD / 2 + 0.04], // back
    [shellW, shellH, 0.08, 0, shellH / 2, shellD / 2 - 0.04], // front
    [0.08, shellH, shellD, -shellW / 2 + 0.04, shellH / 2, 0],
    [0.08, shellH, shellD, shellW / 2 - 0.04, shellH / 2, 0],
  ]
  for (const [w, h, d, x, y, z] of parts) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wood)
    m.position.set(x, y, z)
    chest.add(m)
  }
  for (const x of [-0.8, 0.8]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.1, shellH + 0.02, shellD + 0.03), iron)
    band.position.set(x, shellH / 2, 0)
    chest.add(band)
  }
  const sk = skeleton()
  sk.position.set(0, 0.12, 0)
  chest.add(sk)
  const lid = new THREE.Group()
  lid.position.set(0, shellH, -shellD / 2)
  const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(shellW + 0.06, 0.1, shellD + 0.06), wood)
  lidMesh.position.set(0, 0.05, shellD / 2)
  const lidArch = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, shellW + 0.06, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), wood)
  lidArch.position.set(0, 0.08, shellD / 2)
  lidArch.scale.set(1, 0.3, 1)
  lid.add(lidMesh, lidArch)
  for (const x of [-0.8, 0.8]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, shellD + 0.1), iron)
    band.position.set(x, 0.07, shellD / 2)
    lid.add(band)
  }
  const hasp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.05), iron)
  hasp.position.set(0, -0.08, shellD + 0.03)
  lid.add(hasp)
  chest.add(lid)
  group.add(chest)
  cCol.addBox(chestX, chestZ, shellW / 2, shellD / 2)
  let chestOpen = 0
  let chestTarget = 0
  ctx.animators.push((_t, dt) => {
    if (chestOpen === chestTarget) return
    chestOpen += Math.sign(chestTarget - chestOpen) * Math.min(Math.abs(chestTarget - chestOpen), dt * 0.9)
    const e = chestOpen * chestOpen * (3 - 2 * chestOpen)
    lid.rotation.x = e * 1.95
  })
  const chestOpened = { value: false }
  rig.parts.cellar = {
    chest: {
      x: chestX,
      z: chestZ + shellD / 2 + 0.5,
      setOpen(o: boolean) {
        chestTarget = o ? 1 : 0
        chestOpened.value = o
      },
      get opened() {
        return chestOpened.value
      },
    },
    stairs: { x: C.x + C.halfX - 1.7, z: C.z },
  }
  // what the chest holds (visible only once the lid is up)
  const inChest = () => chestOpened.value
  const chestTop = shellH + 0.1
  rig.addPickup({ id: 'pickup_bottle', kind: 'bottle', item: 'bottle', x: chestX - 0.55, z: chestZ + 0.08, y: chestTop - 0.35, radius: 2.6, zone: 'cellar', group: makeBottleMesh(1.4), prompt: STORY.houseLines.bottlePrompt, when: inChest })
  rig.addPickup({ id: 'pickup_cemetery_key', kind: 'key', item: 'cemetery_key', x: chestX + 0.5, z: chestZ + 0.2, y: chestTop - 0.38, radius: 2.6, zone: 'cellar', group: makeKeyMesh('cemetery_key', 1.3), prompt: 'Take the key from the chest', when: inChest })
  for (let i = 0; i < 2; i++) {
    rig.addPickup({ id: `pickup_gold_chest_${i}`, kind: 'gold', item: 'gold', x: chestX + 0.1 + i * 0.35, z: chestZ - 0.25 + i * 0.1, y: chestTop - 0.4, radius: 2.6, zone: 'cellar', group: makeGoldMesh(1.5), prompt: STORY.pickups.goldTaken, when: inChest })
  }
  const cellar: Pocket = {
    id: 'cellar',
    zone: makeZone('cellar', C.x, C.z, C.halfX, C.halfZ, cCol),
    enter: { x: C.x + C.halfX - 1.6, z: C.z, yaw: Math.PI / 2 },
    exitSpot: { x: C.x + C.halfX - 1.7, z: C.z },
    lights: [
      { x: C.x - 1.0, y: 2.0, z: C.z + 0.4 },
      { x: C.x + 2.6, y: 2.2, z: C.z - 1.0 },
    ],
  }

  // ===== CRYPT ======================================================================================
  const K = pockets.crypt
  const kCol = new Colliders()
  group.add(roomShell(K.x, K.z, K.halfX, K.halfZ, K.ceilY, 0x7b8088))
  const stone = std(0x55575d, 1)
  const dark = std(0x2c2d31, 1)
  // sarcophagi along the side walls
  for (const sx of [-1, 1]) {
    for (const zz of [-1.6, 1.0]) {
      const sar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.7, 2.0), stone)
      sar.position.set(K.x + sx * 2.5, 0.35, K.z + zz)
      group.add(sar)
      const lidS = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.14, 2.1), dark)
      lidS.position.set(K.x + sx * 2.5, 0.77, K.z + zz)
      lidS.rotation.y = sx * 0.04
      group.add(lidS)
      kCol.addBox(K.x + sx * 2.5, K.z + zz, 0.55, 1.05)
    }
  }
  // the bells: three bronze bells on a rail along the south wall; low, middle, high
  const bronze = std(0x8a6a34, 0.35, 0.8)
  const bellDefs = [
    { x: -1.5, r: 0.46, h: 0.72 },
    { x: 0, r: 0.36, h: 0.58 },
    { x: 1.5, r: 0.28, h: 0.46 },
  ]
  const rail = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.12, 0.12), std(0x1d1f23, 0.5, 0.7))
  rail.position.set(K.x, 2.35, K.z + K.halfZ - 0.7)
  group.add(rail)
  const bells: Array<{ x: number; z: number; ring(): void; pivot: THREE.Group }> = []
  const swings: Array<{ pivot: THREE.Group; t: number }> = []
  bellDefs.forEach((b, i) => {
    const pivot = new THREE.Group()
    pivot.position.set(K.x + b.x, 2.35, K.z + K.halfZ - 0.7)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.35, b.r, b.h, 14, 1, true), bronze)
    body.position.y = -0.5 - b.h / 2
    const crown = new THREE.Mesh(new THREE.SphereGeometry(b.r * 0.38, 8, 6), bronze)
    crown.position.y = -0.5
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 5), std(0x1d1f23))
    rope.position.y = -0.25
    const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), std(0x1d1f23, 0.5, 0.7))
    clapper.position.y = -0.5 - b.h + 0.05
    pivot.add(body, crown, rope, clapper)
    group.add(pivot)
    const sw = { pivot, t: 99 }
    swings.push(sw)
    bells.push({
      x: K.x + b.x,
      z: K.z + K.halfZ - 1.5,
      pivot,
      ring: () => {
        sw.t = 0
      },
    })
    void i
  })
  // the toll rope on the west wall, near the door: a rope that, pulled, sets the toll
  const tollRope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), std(0x6d5b3c))
  tollRope.position.set(K.x - K.halfX + 0.5, 1.5, K.z + 2.9)
  const tollKnot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 5), std(0x6d5b3c))
  tollKnot.position.set(K.x - K.halfX + 0.5, 0.35, K.z + 2.9)
  group.add(tollRope, tollKnot)
  // the niche in the north wall, shut by a sliding stone with an iron latch
  const nicheZ = K.z - K.halfZ + 0.45
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 0.9), dark)
  ledge.position.set(K.x, 0.45, nicheZ)
  group.add(ledge)
  const door = new THREE.Group()
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.3, 0.25), std(0x4e5056, 1))
  slab.position.set(0, 1.15, 0)
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.08), std(0x1d1f23, 0.4, 0.8))
  latch.position.set(0, 1.2, 0.16)
  const lampRed = new THREE.MeshBasicMaterial({ color: 0x6a1010 })
  const lampGreen = new THREE.MeshBasicMaterial({ color: 0x3aa860 })
  const latchLamp = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), lampRed)
  latchLamp.position.set(0.3, 1.2, 0.15)
  door.add(slab, latch, latchLamp)
  door.position.set(K.x, 0, K.z - K.halfZ + 1.0)
  group.add(door)
  kCol.addBox(K.x, K.z - K.halfZ + 1.0, 0.9, 0.2)
  const nicheState = { open: false }
  let nicheT = 0
  ctx.animators.push((t, dt) => {
    // bells swing and settle
    for (const s of swings) {
      if (s.t < 4) {
        s.t += dt
        s.pivot.rotation.z = Math.sin(s.t * 13) * Math.exp(-s.t * 1.8) * 0.28
      } else s.pivot.rotation.z = 0
    }
    const target = nicheState.open ? 1 : 0
    if (nicheT !== target) {
      nicheT += Math.sign(target - nicheT) * Math.min(Math.abs(target - nicheT), dt / 1.6)
      door.position.y = nicheT * 2.2
      latchLamp.material = nicheState.open ? lampGreen : lampRed
    }
    void t
  })
  const cryptOpen = () => nicheState.open
  const NX = K.x
  rig.addPickup({ id: 'pickup_bell_key', kind: 'key', item: 'bell_key', x: NX - 0.4, z: nicheZ + 0.0, y: 1.25, radius: 3.0, zone: 'crypt', group: makeKeyMesh('bell_key', 1.3), prompt: 'Take the bell key', when: cryptOpen })
  rig.addPickup({ id: 'pickup_coin_bell', kind: 'coin', item: 'coin_bell', x: NX + 0.4, z: nicheZ + 0.0, y: 1.25, radius: 3.0, zone: 'crypt', group: makeCoinMesh('coin_bell', 1.4), prompt: STORY.cryptLines.nichePrompt, when: cryptOpen })
  rig.parts.crypt = {
    bells: bells.map(b => ({ x: b.x, z: b.z, ring: b.ring })),
    rope: { x: K.x - K.halfX + 0.9, z: K.z + 2.9, pull: () => void 0 },
    niche: { setOpen: (o: boolean) => (nicheState.open = o), get open() { return nicheState.open } },
    sequence: CONFIG.quest.chimes.sequence,
  }
  const crypt: Pocket = {
    id: 'crypt',
    zone: makeZone('crypt', K.x, K.z, K.halfX, K.halfZ, kCol),
    enter: { x: K.x - K.halfX + 1.2, z: K.z + 0.2, yaw: -Math.PI / 2 },
    exitSpot: { x: K.x - K.halfX + 1.0, z: K.z + 0.2 },
    lights: [
      { x: K.x, y: 2.6, z: K.z + 0.6 },
      { x: K.x, y: 2.4, z: K.z - 2.6 },
    ],
  }

  // ===== BEDROOM (Phase 3) ==========================================================================
  // The room above the haunted house: a tall wardrobe against the north wall, a bed with a skirt
  // you can crawl under, a candle on a nightstand, and the stairs back down in the south-west corner.
  const B = pockets.bedroom
  const bCol = new Colliders()
  group.add(roomShell(B.x, B.z, B.halfX, B.halfZ, B.ceilY, 0x8a6d4e))
  const oak = std(0x3a2a1c, 0.9)
  const oakDark = std(0x241a11, 1)
  const cloth = std(0x5b4a43, 1)
  const W0 = bedroom.wardrobe
  const ward = new THREE.Group()
  ward.position.set(W0.x, 0, W0.z)
  const wBody = new THREE.Mesh(new THREE.BoxGeometry(W0.hx * 2, 2.25, W0.hz * 2), oak)
  wBody.position.y = 1.125
  const wCrown = new THREE.Mesh(new THREE.BoxGeometry(W0.hx * 2 + 0.16, 0.14, W0.hz * 2 + 0.1), oakDark)
  wCrown.position.y = 2.3
  ward.add(wBody, wCrown)
  for (const sx of [-1, 1]) {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(W0.hx - 0.06, 2.0, 0.05), oakDark)
    leaf.position.set(sx * (W0.hx / 2), 1.15, W0.hz + 0.02)
    leaf.rotation.y = sx * (sx < 0 ? 0.0 : 0.38)
    ward.add(leaf)
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), std(0x9a8a5a, 0.4, 0.6))
    knob.position.set(sx * 0.08, 1.1, W0.hz + 0.07)
    ward.add(knob)
  }
  group.add(ward)
  bCol.addBox(W0.x, W0.z, W0.hx, W0.hz)
  const D0 = bedroom.bed
  const bed = new THREE.Group()
  bed.position.set(D0.x, 0, D0.z)
  const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(D0.hx * 2, 0.12, D0.hz * 2), oakDark)
  bedFrame.position.y = 0.44
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(D0.hx * 2 - 0.1, 0.2, D0.hz * 2 - 0.1), cloth)
  mattress.position.y = 0.58
  const headboard = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.0, D0.hz * 2), oak)
  headboard.position.set(D0.hx - 0.05, 0.85, 0)
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.6), std(0x74685f, 1))
  pillow.position.set(D0.hx - 0.4, 0.74, 0)
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(D0.hx * 1.2, 0.05, D0.hz * 2 - 0.02), std(0x3c3430, 1))
  sheet.position.set(-D0.hx * 0.35, 0.7, 0)
  sheet.rotation.z = 0.02
  bed.add(bedFrame, mattress, headboard, pillow, sheet)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.4, 0.1), oakDark)
    leg.position.set(sx * (D0.hx - 0.08), 0.2, sz * (D0.hz - 0.08))
    bed.add(leg)
  }
  // a dark valance hanging from the frame: the gloom you hide in
  for (const sz of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(D0.hx * 2, 0.36, 0.03), std(0x1b1512, 1))
    skirt.position.set(0, 0.24, sz * D0.hz)
    bed.add(skirt)
  }
  group.add(bed)
  bCol.addBox(D0.x, D0.z, D0.hx, D0.hz)
  // nightstand and candle
  const nsX = D0.x
  const nsZ = D0.z - D0.hz - 0.45
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.45), oak)
  stand.position.set(nsX + 1.0, 0.3, nsZ)
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 6), std(0xcdbf9a, 1))
  candle.position.set(nsX + 1.0, 0.68, nsZ)
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffb35a }))
  flame.position.set(nsX + 1.0, 0.8, nsZ)
  group.add(stand, candle, flame)
  bCol.addBox(nsX + 1.0, nsZ, 0.3, 0.23)
  // boarded window on the east wall, with a sliver of moon
  const win = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.3), new THREE.MeshBasicMaterial({ color: 0x1b2430 }))
  win.position.set(B.x + B.halfX - 0.02, 1.6, B.z - 1.6)
  win.rotation.y = -Math.PI / 2
  group.add(win)
  for (let i = 0; i < 3; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 1.15), oakDark)
    plank.position.set(B.x + B.halfX - 0.07, 1.25 + i * 0.32, B.z - 1.6)
    plank.rotation.x = (i - 1) * 0.12
    group.add(plank)
  }
  // the stairs down, in the south-west corner: a dark well with three steps
  const wellX = bedroom.stairs.x
  const wellZ = bedroom.stairs.z
  const well = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.02, 1.2), new THREE.MeshBasicMaterial({ color: 0x050403 }))
  well.position.set(wellX - 0.35, 0.03, wellZ)
  group.add(well)
  for (let i = 0; i < 3; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 1.2), oakDark)
    step.position.set(wellX + 0.1 + i * 0.4, 0.03 - i * 0.0, wellZ)
    group.add(step)
  }
  const bedroomPocket: Pocket = {
    id: 'bedroom',
    zone: makeZone('bedroom', B.x, B.z, B.halfX, B.halfZ, bCol, undefined, 'wood'),
    enter: bedroom.enter,
    exitSpot: bedroom.stairs,
    lights: [
      { x: nsX + 1.0, y: 1.2, z: nsZ + 0.3 },
      { x: B.x - 1.5, y: 2.3, z: B.z + 0.6 },
    ],
  }
  // ===== CHURCH (Phase 4) ===========================================================================
  const ch = buildChurchInterior(ctx)
  group.add(ch.group)
  rig.parts.church = ch.parts
  const churchPocket: Pocket = {
    id: 'church',
    zone: ch.zone,
    enter: churchInterior.enter,
    exitSpot: churchInterior.doors,
    lights: ch.lights,
  }
  void house
  return { group, cellar, crypt, bedroom: bedroomPocket, church: churchPocket }
}
