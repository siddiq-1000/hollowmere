import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import type { Monster, MonsterKind } from '../monster'

/**
 * The four Hollowmere creatures as tall dark silhouettes (no textures, no shadows, nothing the
 * player can read at close range: just a shape and two dull eyes). They use the scene fog, so they
 * show only at the edge of the fog.
 */
type Look = {
  height: number
  hunch: number
  coat: number
  skin: number
  eye: number
  hat: boolean
  armLen: number
  legLen: number
  bulk: number
  hood: boolean
  staff: boolean
}

const LOOKS: Record<MonsterKind, Look> = {
  caretaker: { height: 2.55, hunch: 0.12, coat: 0x060708, skin: 0x0e0e10, eye: 0xb02020, hat: true, armLen: 1.25, legLen: 1.0, bulk: 1.0, hood: false, staff: false },
  lurker: { height: 1.95, hunch: 0.55, coat: 0x070a08, skin: 0x0d130f, eye: 0x7acb5a, hat: false, armLen: 1.5, legLen: 0.8, bulk: 0.95, hood: false, staff: false },
  stalker: { height: 2.35, hunch: 0.28, coat: 0x08060a, skin: 0x17141a, eye: 0xd8d0c0, hat: false, armLen: 1.55, legLen: 1.15, bulk: 0.72, hood: false, staff: false },
  sentinel: { height: 2.6, hunch: 0.05, coat: 0x0a0b0d, skin: 0x15161a, eye: 0x8aa0c8, hat: false, armLen: 1.2, legLen: 0.95, bulk: 1.35, hood: true, staff: true },
}

const shared = {
  sphere: new THREE.SphereGeometry(0.5, 10, 8),
  box: new THREE.BoxGeometry(1, 1, 1),
  cone: new THREE.CylinderGeometry(0.34, 0.62, 1, 10),
  limb: new THREE.CylinderGeometry(0.5, 0.35, 1, 6),
  hat: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
}
const matCache = new Map<number, THREE.MeshBasicMaterial>()
const dark = (hex: number): THREE.MeshBasicMaterial => {
  let m = matCache.get(hex)
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: hex })
    matCache.set(hex, m)
  }
  return m
}

export class MonsterView {
  readonly group = new THREE.Group()
  private readonly body = new THREE.Group()
  private readonly armL = new THREE.Group()
  private readonly armR = new THREE.Group()
  private readonly legL = new THREE.Group()
  private readonly legR = new THREE.Group()
  private readonly head = new THREE.Group()
  private readonly look: Look
  private phase = 0
  private readonly seed: number
  constructor(readonly kind: MonsterKind) {
    const L = (this.look = LOOKS[kind])
    this.seed = kind.length * 1.7
    const scale = CONFIG.monsters.kinds[kind].scale
    const coat = dark(L.coat)
    const skin = dark(L.skin)
    const h = L.height
    const hipY = L.legLen
    const torsoH = h - L.legLen - 0.55
    // legs, hinged at the hips
    for (const [leg, sx] of [[this.legL, -1], [this.legR, 1]] as const) {
      leg.position.set(sx * 0.18 * L.bulk, hipY, 0)
      const m = new THREE.Mesh(shared.limb, coat)
      m.scale.set(0.2 * L.bulk, hipY, 0.22 * L.bulk)
      m.position.y = -hipY / 2
      leg.add(m)
      this.body.add(leg)
    }
    // torso: a long coat, narrower at the shoulders
    const torso = new THREE.Mesh(shared.cone, coat)
    torso.scale.set(L.bulk * 1.05, torsoH + 0.3, L.bulk * 0.8)
    torso.position.set(0, hipY + torsoH / 2 - 0.1, 0)
    torso.rotation.y = Math.PI / 2
    this.body.add(torso)
    // shoulders and arms: long, hanging, hinged at the shoulders
    const shoulderY = hipY + torsoH - 0.1
    for (const [arm, sx] of [[this.armL, -1], [this.armR, 1]] as const) {
      arm.position.set(sx * 0.4 * L.bulk, shoulderY, 0)
      const m = new THREE.Mesh(shared.limb, skin)
      m.scale.set(0.13 * L.bulk, L.armLen, 0.13 * L.bulk)
      m.position.y = -L.armLen / 2
      arm.add(m)
      const hand = new THREE.Mesh(shared.sphere, skin)
      hand.scale.set(0.16, 0.3, 0.12)
      hand.position.y = -L.armLen - 0.05
      arm.add(hand)
      this.body.add(arm)
    }
    // head with two dull eyes (and a hat or a hood)
    this.head.position.set(0, shoulderY + 0.28, 0.06)
    const skull = new THREE.Mesh(shared.sphere, skin)
    skull.scale.set(0.34, 0.44, 0.36)
    this.head.add(skull)
    const eyeMat = dark(L.eye)
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(shared.sphere, eyeMat)
      eye.scale.set(0.07, 0.04, 0.04)
      eye.position.set(sx * 0.1, 0.05, 0.17)
      this.head.add(eye)
    }
    if (L.hat) {
      const brim = new THREE.Mesh(shared.hat, coat)
      brim.scale.set(0.9, 0.04, 0.9)
      brim.position.y = 0.2
      const crown = new THREE.Mesh(shared.hat, coat)
      crown.scale.set(0.42, 0.34, 0.42)
      crown.position.y = 0.38
      this.head.add(brim, crown)
    }
    if (L.hood) {
      const hood = new THREE.Mesh(shared.cone, coat)
      hood.scale.set(0.85, 0.85, 0.85)
      hood.position.set(0, 0.0, -0.04)
      hood.rotation.x = 0.1
      this.head.add(hood)
    }
    this.body.add(this.head)
    if (L.staff) {
      const staff = new THREE.Mesh(shared.limb, dark(0x1c1d21))
      staff.scale.set(0.07, 3.0, 0.07)
      staff.position.set(0, -L.armLen + 1.2, 0.05)
      this.armR.add(staff)
    }
    this.body.scale.setScalar(scale)
    this.group.add(this.body)
    this.group.visible = false
    this.group.traverse(o => {
      o.castShadow = false
      o.receiveShadow = false
    })
  }

  /** Place the silhouette on the Monster's state and animate the limbs from its speed. */
  update(m: Monster, groundY: number, t: number, dt: number): void {
    const on = m.state !== 'dormant' && m.visible
    this.group.visible = on
    if (!on) return
    this.group.position.set(m.x, groundY, m.z)
    this.group.rotation.y = m.yaw
    const v = m.speed
    this.phase += dt * (1.2 + v * 1.25)
    const amp = Math.min(0.75, v * 0.18)
    const swing = Math.sin(this.phase)
    this.legL.rotation.x = swing * amp
    this.legR.rotation.x = -swing * amp
    const sway = v > 0.3 ? 0.55 : 0.07
    this.armL.rotation.x = -swing * amp * sway * 2 + Math.sin(t * 0.7 + this.seed) * 0.04
    this.armR.rotation.x = swing * amp * sway * 2 + Math.cos(t * 0.6 + this.seed) * 0.04
    const chase = m.state === 'chase'
    const lean = this.look.hunch + (chase ? 0.25 : 0) + Math.min(0.2, v * 0.03)
    this.body.rotation.x = lean * 0.5
    this.body.position.y = Math.abs(swing) * amp * 0.12
    // the head tilts, searching, while he is not on the move
    this.head.rotation.y = v < 0.3 ? Math.sin(t * 0.9 + this.seed) * 0.5 : 0
    this.head.rotation.x = -lean * 0.4
  }

  dispose(): void {
    // geometries and materials are shared across views (module level), nothing per instance to free
    this.group.removeFromParent()
  }
}
