import * as THREE from 'three'
import { CONFIG } from '../../../config/config'
import { Gate } from '../gates'
import { bridge as bridgeLayout, bridgePoint } from '../layout'
import { makeCoinMesh, makeKeyMesh } from '../pickups'
import { STORY } from '../../../config/story'
import { Batch, boxG, cylG, flickerMaterial, paint, type BuildCtx, type MatKey } from '../kit'
import { bridgeSpec, deckHeight } from '../terrain'

/**
 * Stone arch bridge over the river. The deck follows `deckHeight`, the side walls have the
 * river passing through an arch, and an iron gate stands at the south-west (lake) end. In
 * Phase 1 the gate is swung open; Phase 2 closes it and locks it with the rusted chain key.
 */
export type BridgeGate = {
  leaves: THREE.Group[]
  /** Swing both leaves open (true) or shut (false). */
  setOpen(open: boolean): void
  /** World position of the gate for interaction prompts. */
  position: { x: number; z: number }
}

export function buildBridge(ctx: BuildCtx, mats: Record<MatKey, THREE.Material>): { group: THREE.Group; gate: BridgeGate } {
  const B = CONFIG.bridge
  const { half, deckHalfWidth: hw, length } = bridgeSpec
  const b = new Batch()

  // Deck: a curved top surface and its underside
  const N = 48
  const strip = (drop: number, up: boolean, hex: number): THREE.BufferGeometry => {
    const pos: number[] = []
    const idx: number[] = []
    for (let i = 0; i <= N; i++) {
      const s = -half + (length * i) / N
      const y = deckHeight(s) - drop
      pos.push(s, y, -hw, s, y, hw)
    }
    for (let i = 0; i < N; i++) {
      const a = 2 * i
      if (up) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    return paint(g, hex, { noise: 0.3, seed: 17 })
  }
  b.add('stone', strip(0, true, 0x4b4b50))
  b.add('stone', strip(B.thickness, false, 0x25262a))

  // Side walls: parapet + spandrel with the river arch cut through
  const wallShape = new THREE.Shape()
  wallShape.moveTo(-half, -3)
  wallShape.lineTo(half, -3)
  const topY = (s: number) => deckHeight(s) + 0.95
  for (let i = 0; i <= N; i++) {
    const s = half - (length * i) / N
    wallShape.lineTo(s, topY(s))
  }
  wallShape.closePath()
  const arch = new THREE.Path()
  const steps = 28
  for (let i = 0; i <= steps; i++) {
    const th = Math.PI - (Math.PI * i) / steps
    const x = B.archRx * Math.cos(th)
    const y = B.archCy + B.archRy * Math.sin(th)
    if (i === 0) arch.moveTo(x, y)
    else arch.lineTo(x, y)
  }
  arch.closePath()
  wallShape.holes.push(arch)
  const wallGeo = new THREE.ExtrudeGeometry(wallShape, { depth: B.parapetWidth, bevelEnabled: false })
  paint(wallGeo, 0x56585f, { dark: 0.55, noise: 0.2, moss: 0.4, seed: 23 })
  b.add('stone', wallGeo, 0, 0, hw) // +l side
  b.add('stone', wallGeo, 0, 0, -hw - B.parapetWidth) // -l side

  // Coping stones along both parapets
  for (let s = -half + 1.2; s < half - 0.8; s += 1.6) {
    const slope = Math.atan2(deckHeight(s + 0.5) - deckHeight(s - 0.5), 1)
    for (const side of [-1, 1]) {
      b.add('stone', boxG(1.5, 0.2, B.parapetWidth + 0.25, 0x606268, { noise: 0.2, seed: s * 3 }), s, topY(s) - 0.02, side * (hw + B.parapetWidth / 2), 0, 0, slope)
    }
  }

  // The hollow under the arch: a stone shelf wedged in the span, just under the deck and
  // out of sight from above. Phase 3 lets the player hide here; Phase 2 hides the brass key.
  b.add('stone', boxG(2.0, 2.5, 2 * hw - 0.3, 0x3d3f45, { dark: 0.7, moss: 0.6, noise: 0.2, seed: 77 }), 2.4, -2.3, 0)
  b.add('stone', boxG(0.5, 0.25, 0.8, 0x34363b, { dark: 0.5, moss: 0.4, seed: 78 }), 2.0, 0.2, 0.2, 0.3) // loose stone on the shelf

  // Lantern posts on the parapets
  const lampSpots: Array<{ s: number; side: number }> = [
    { s: -4.6, side: 1 }, { s: 4.6, side: -1 }, { s: -4.6, side: -1 }, { s: 4.6, side: 1 },
  ]
  const glowGroup = new THREE.Group()
  lampSpots.forEach(({ s, side }, i) => {
    const l = side * (hw + B.parapetWidth / 2)
    const y = topY(s)
    b.add('iron', cylG(0.05, 0.08, 1.5, 0x15171b, 6), s, y, l)
    b.add('iron', boxG(0.34, 0.06, 0.34, 0x15171b), s, y + 1.5, l)
    b.add('iron', boxG(0.34, 0.06, 0.34, 0x15171b), s, y + 1.98, l)
    const glow = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.42, 0.26), flickerMaterial(ctx, 0xffae58, 1.8, 0.35, 8 + i))
    glow.position.set(s, y + 1.75, l)
    glowGroup.add(glow)
    const lamp = ctx.lamps[i < 2 ? i : -1]
    if (lamp) {
      lamp.position.set(
        bridgeSpec.cx + bridgeSpec.ax * s - bridgeSpec.az * l,
        y + 1.9,
        bridgeSpec.cz + bridgeSpec.az * s + bridgeSpec.ax * l,
      )
    }
  })

  // Gate at the south-west end: stone posts and two iron leaves
  const gs = -half + 2.2
  const gy = deckHeight(gs)
  for (const side of [-1, 1]) {
    const l = side * (hw + B.parapetWidth / 2)
    b.add('stone', boxG(0.8, 2.9, 0.8, 0x4a4c52, { dark: 0.4, moss: 0.25, seed: side + 31 }), gs, gy - 0.3, l)
    b.add('stone', boxG(1.0, 0.2, 1.0, 0x3b3d42), gs, gy + 2.6, l)
  }
  const group = b.build(mats)
  group.add(glowGroup)

  const leafBatchFor = (): THREE.Group => {
    const lb = new Batch()
    const len = hw - 0.05
    lb.add('iron', boxG(len, 0.1, 0.07, 0x16181c), len / 2, 0.2, 0)
    lb.add('iron', boxG(len, 0.1, 0.07, 0x16181c), len / 2, 1.7, 0)
    lb.add('iron', boxG(0.09, 1.9, 0.09, 0x16181c), 0.05, 0.1, 0)
    lb.add('iron', boxG(0.09, 1.9, 0.09, 0x16181c), len - 0.05, 0.1, 0)
    for (let x = 0.25; x < len - 0.1; x += 0.22) {
      lb.add('iron', boxG(0.045, 1.8, 0.045, 0x16181c), x, 0.1, 0)
      lb.add('iron', coneG4(), x, 1.9, 0)
    }
    return lb.build(mats)
  }
  const leaves: THREE.Group[] = []
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group()
    pivot.position.set(gs, gy, side * (hw - 0.02))
    pivot.add(leafBatchFor())
    group.add(pivot)
    leaves.push(pivot)
  }
  // Closed and locked: the rusted chain key (Phase 2). A collider spans the deck while the leaves are shut.
  const closedAngle = (side: number) => (side < 0 ? -Math.PI / 2 : Math.PI / 2)
  const p0 = bridgePoint(gs, -hw)
  const p1 = bridgePoint(gs, hw)
  const blocker = ctx.colliders.addSegment(p0.x, p0.z, p1.x, p1.z, 0.4)
  const gateObj = new Gate(
    'bridge_gate',
    leaves.map((pivot, i) => ({ pivot, closed: closedAngle(i === 0 ? -1 : 1), open: 0 })),
    blocker ? [blocker] : [],
    bridgeLayout.gate.x,
    bridgeLayout.gate.z,
  )
  ctx.rig.gates.bridge_gate = gateObj
  const gate: BridgeGate = {
    leaves,
    position: { x: bridgeLayout.gate.x, z: bridgeLayout.gate.z },
    setOpen(open: boolean) {
      gateObj.setOpen(open, true)
    },
  }
  gate.setOpen(false)
  // Rope: tied to a ring bolt on the deck, over the parapet and down to the hollow under the arch
  {
    const rb = new Batch()
    const ry = deckHeight(2.4)
    rb.add('iron', boxG(0.28, 0.1, 0.28, 0x1c1e22), 2.4, ry, hw - 0.35)
    rb.add('iron', cylG(0.09, 0.09, 0.06, 0x24272c, 8), 2.4, ry + 0.1, hw - 0.35)
    const g2 = rb.build(mats)
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x6d5b3c, roughness: 1 })
    const seg = (ax: number, ay: number, az: number, bx2: number, by: number, bz: number): THREE.Mesh => {
      const len = Math.hypot(bx2 - ax, by - ay, bz - az)
      const m2 = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, len, 6), ropeMat)
      m2.position.set((ax + bx2) / 2, (ay + by) / 2, (az + bz) / 2)
      m2.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(bx2 - ax, by - ay, bz - az).normalize())
      return m2
    }
    const topY = deckHeight(2.4) + 0.98
    g2.add(seg(2.4, ry + 0.12, hw - 0.35, 2.4, topY, hw + B.parapetWidth * 0.3))
    g2.add(seg(2.4, topY, hw + B.parapetWidth * 0.3, 2.4, topY - 0.05, hw + B.parapetWidth + 0.06))
    g2.add(seg(2.4, topY - 0.05, hw + B.parapetWidth + 0.06, 2.4, 0.5, hw + B.parapetWidth + 0.1))
    group.add(g2)
  }
  // Hidden on the shelf: the brass key and the Coin of Ash & Stone (reachable only by the rope)
  const hk = bridgePoint(2.4, -0.55)
  const hc = bridgePoint(2.4, 0.55)
  ctx.rig.addPickup({
    id: 'pickup_brass_key', kind: 'key', item: 'brass_key', x: hk.x, z: hk.z, y: 0.55, radius: 1.8, zone: 'hollow',
    group: makeKeyMesh('brass_key', 1.2), prompt: STORY.lakePuzzle.keyPrompt.replace('chain', 'shelf'),
  })
  ctx.rig.addPickup({
    id: 'pickup_coin_earth', kind: 'coin', item: 'coin_earth', x: hc.x, z: hc.z, y: 0.5, radius: 1.8, zone: 'hollow',
    group: makeCoinMesh('coin_earth', 1.4), prompt: STORY.lakePuzzle.coinPrompt.replace('from the boat', 'from the shelf'),
  })
  group.position.set(bridgeSpec.cx, 0, bridgeSpec.cz)
  group.rotation.y = -bridgeSpec.angle
  group.name = 'bridge'

  // Parapet colliders (the deck between them stays walkable)
  const off = hw + B.parapetWidth / 2
  for (const side of [-1, 1]) {
    ctx.colliders.addBox(
      bridgeSpec.cx - bridgeSpec.az * side * off,
      bridgeSpec.cz + bridgeSpec.ax * side * off,
      half,
      B.parapetWidth / 2,
      -bridgeSpec.angle,
    )
  }
  return { group, gate }
}

function coneG4(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.045, 0.14, 4)
  g.translate(0, 0.07, 0)
  return paint(g, 0x16181c, { noise: 0 })
}

/** World positions other systems need. */
export const bridgeAnchors = {
  /** The hollow under the arch (shelf top), in world coordinates. */
  hollow: { x: bridgeSpec.cx + bridgeSpec.ax * 2.4, z: bridgeSpec.cz + bridgeSpec.az * 2.4 },
  gate: { x: bridgeSpec.cx + bridgeSpec.ax * (-bridgeSpec.half + 2.2), z: bridgeSpec.cz + bridgeSpec.az * (-bridgeSpec.half + 2.2) },
}
