import * as THREE from 'three'
import type { Gender } from '../survivor'

/**
 * Phase 6: procedural low-poly people for the survivor previews and the bus-stop cutscene.
 * Everything is built from a handful of primitives with flat-shaded standard materials (no files,
 * no textures). Characters stand on y = 0 and face +z.
 *
 * - MALE: a composed late-night commuter in a sharp dark tailored suit, grey shirt and black tie,
 *   slicked-back dark hair and a short beard.
 * - FEMALE: stylised anime proportions (larger head, big eyes, long legs) with long golden-blonde
 *   hair in two low tails and a dark emerald long coat over a cream top.
 * - The stalker: a tall, thin, faceless silhouette with long arms.
 */
export interface SurvivorRig {
  gender: Gender
  root: THREE.Group
  /** Sways / breathes. */
  body: THREE.Group
  head: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  phone: THREE.Mesh
  phoneScreen: THREE.MeshStandardMaterial
  /** Eye height (m) for camera framing. */
  eyeY: number
}
export interface StalkerRig {
  root: THREE.Group
  body: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  head: THREE.Group
}

const mat = (color: number, rough = 0.8, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, flatShading: true, ...extra })

function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, shadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m)
  mesh.position.set(x, y, z)
  mesh.castShadow = shadow
  mesh.receiveShadow = false
  parent.add(mesh)
  return mesh
}
const cyl = (rt: number, rb: number, h: number, seg = 6, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open)
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
/** z of the front surface of an ellipsoid head (radius r, scale s) at (x, y) from its centre. */
function frontZ(r: number, s: THREE.Vector3, x: number, y: number): number {
  const k = 1 - (x / (r * s.x)) ** 2 - (y / (r * s.y)) ** 2
  return r * s.z * Math.sqrt(Math.max(0, k))
}
/** A V-shaped triangle (shirt / top opening), pointing down, facing +z. */
function vee(w: number, h: number): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(-w / 2, 0)
  s.lineTo(w / 2, 0)
  s.lineTo(0, -h)
  s.closePath()
  return new THREE.ShapeGeometry(s)
}
function arm(parent: THREE.Object3D, x: number, y: number, len: number, rTop: number, rBot: number, sleeve: THREE.Material, cuff: THREE.Material, skin: THREE.Material): { pivot: THREE.Group; hand: THREE.Mesh } {
  const pivot = new THREE.Group()
  pivot.position.set(x, y, 0)
  parent.add(pivot)
  add(pivot, cyl(rTop, rBot, len, 6), sleeve, 0, -len / 2, 0)
  add(pivot, cyl(rBot * 1.02, rBot * 1.02, 0.035, 6), cuff, 0, -len + 0.01, 0)
  const hand = add(pivot, box(0.065, 0.1, 0.04), skin, 0, -len - 0.055, 0)
  return { pivot, hand }
}
function phoneIn(hand: THREE.Mesh): { phone: THREE.Mesh; screen: THREE.MeshStandardMaterial } {
  const screen = new THREE.MeshStandardMaterial({ color: 0x0b0f16, emissive: 0x9cc4ff, emissiveIntensity: 1.6, roughness: 0.3, flatShading: true })
  const body = mat(0x101114, 0.4)
  const phone = new THREE.Mesh(box(0.068, 0.135, 0.009), [body, body, body, body, screen, body])
  phone.position.set(0, -0.02, 0.03)
  phone.rotation.x = -0.25
  hand.add(phone)
  return { phone, screen }
}

export function buildSurvivor(g: Gender): SurvivorRig {
  return g === 'male' ? buildMale() : buildFemale()
}

function buildMale(): SurvivorRig {
  const root = new THREE.Group()
  root.name = 'survivor-male'
  const body = new THREE.Group()
  root.add(body)
  const suit = mat(0x1a1c22, 0.62)
  const satin = mat(0x262a32, 0.35)
  const shirt = mat(0x7d828c, 0.7)
  const tie = mat(0x060709, 0.4)
  const shoe = mat(0x07070a, 0.25)
  const skin = mat(0xc69a7c, 0.75)
  const hair = mat(0x120e0b, 0.55)
  const beard = mat(0x241a14, 0.9)
  const eye = mat(0x0a0a0c, 0.3)
  // legs and shoes
  for (const s of [-1, 1]) {
    add(body, box(0.11, 0.08, 0.28), shoe, s * 0.1, 0.04, 0.04)
    add(body, cyl(0.075, 0.064, 0.88, 6), suit, s * 0.1, 0.52, 0)
  }
  add(body, box(0.36, 0.17, 0.22), suit, 0, 0.97, 0)
  // jacket: tailored taper, hem, squared shoulders
  const torso = add(body, cyl(0.24, 0.19, 0.62, 6), suit, 0, 1.33, 0)
  torso.scale.z = 0.6
  const hem = add(body, cyl(0.19, 0.205, 0.2, 6), suit, 0, 0.98, 0)
  hem.scale.z = 0.62
  add(body, box(0.52, 0.09, 0.21), suit, 0, 1.62, 0)
  const zf = 0.24 * 0.6 * 0.93
  // shirt V, tie and knot, lapels
  const v = add(body, vee(0.17, 0.3), shirt, 0, 1.64, zf + 0.004, false)
  v.rotation.x = -0.08
  add(body, box(0.045, 0.25, 0.012), tie, 0, 1.47, zf + 0.012, false).rotation.x = -0.08
  add(body, box(0.05, 0.05, 0.02), tie, 0, 1.61, zf + 0.014, false)
  for (const s of [-1, 1]) {
    const lap = add(body, box(0.055, 0.3, 0.014), satin, s * 0.062, 1.5, zf + 0.012, false)
    lap.rotation.z = s * 0.32
    lap.rotation.x = -0.08
  }
  // a pocket square line on the left breast
  add(body, box(0.06, 0.012, 0.01), shirt, 0.12, 1.53, zf + 0.002, false)
  // neck, collar
  add(body, cyl(0.055, 0.058, 0.1, 6), skin, 0, 1.7, 0)
  add(body, cyl(0.07, 0.072, 0.045, 6), shirt, 0, 1.665, 0)
  // arms
  const L = arm(body, 0.265, 1.6, 0.6, 0.062, 0.052, suit, shirt, skin)
  const R = arm(body, -0.265, 1.6, 0.6, 0.062, 0.052, suit, shirt, skin)
  L.pivot.rotation.z = 0.06
  R.pivot.rotation.z = -0.06
  // head
  const head = new THREE.Group()
  head.position.set(0, 1.84, 0)
  body.add(head)
  const hs = new THREE.Vector3(0.9, 1.1, 0.98)
  const r = 0.115
  add(head, new THREE.IcosahedronGeometry(r, 2), skin).scale.copy(hs)
  // slicked-back hair: cap tilted back + a mass at the back to the collar
  const cap = add(head, new THREE.SphereGeometry(r * 1.07, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), hair)
  cap.scale.set(hs.x, hs.y * 0.95, hs.z * 1.04)
  cap.rotation.x = -0.32
  cap.position.set(0, 0.012, -0.012)
  add(head, box(0.19, 0.16, 0.07), hair, 0, -0.035, -0.085)
  // short beard and moustache
  const bz = frontZ(r, hs, 0, -0.075)
  add(head, box(0.15, 0.06, 0.05), beard, 0, -0.085, bz - 0.022)
  add(head, box(0.07, 0.014, 0.02), beard, 0, -0.045, frontZ(r, hs, 0, -0.045) - 0.002)
  for (const s of [-1, 1]) {
    // sideburn/jaw shadow
    add(head, box(0.025, 0.07, 0.06), beard, s * 0.088, -0.05, 0.03)
    // eyes and brows
    const ex = s * 0.04
    const ez = frontZ(r, hs, ex, 0.012)
    add(head, box(0.026, 0.012, 0.008), eye, ex, 0.012, ez - 0.001, false).rotation.y = s * 0.33
    add(head, box(0.036, 0.011, 0.012), hair, ex, 0.034, frontZ(r, hs, ex, 0.034) + 0.001, false).rotation.y = s * 0.33
  }
  add(head, box(0.018, 0.04, 0.02), skin, 0, -0.012, frontZ(r, hs, 0, -0.012) + 0.004)
  const { phone, screen } = phoneIn(R.hand)
  return { gender: 'male', root, body, head, armL: L.pivot, armR: R.pivot, phone, phoneScreen: screen, eyeY: 1.85 }
}

function buildFemale(): SurvivorRig {
  const root = new THREE.Group()
  root.name = 'survivor-female'
  const body = new THREE.Group()
  root.add(body)
  const coat = mat(0x0f3d2c, 0.6)
  const coatDark = mat(0x0a2b1f, 0.55)
  const top = mat(0xd9cdb6, 0.75)
  const tights = mat(0x1a1a22, 0.6)
  const boot = mat(0x2a1a14, 0.35)
  // a little self-light so the face never sinks into the lamp's under-shadow
  const skin = mat(0xf2d4c0, 0.7, { emissive: 0x5a3a30, emissiveIntensity: 0.5 })
  const hair = mat(0xe8c25a, 0.5, { emissive: 0x2a1c05, emissiveIntensity: 0.25 })
  const hairTie = mat(0x0a2b1f, 0.5)
  const gold = mat(0xc9a24a, 0.3, { metalness: 0.6 })
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.4, emissive: 0x2a2a2a })
  const iris = new THREE.MeshStandardMaterial({ color: 0x9b6a2d, roughness: 0.35, emissive: 0x24160a })
  const pupil = new THREE.MeshStandardMaterial({ color: 0x120a06, roughness: 0.3 })
  const glint = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const lip = mat(0xb5636a, 0.6)
  // long legs: knee boots, tights
  for (const s of [-1, 1]) {
    add(body, box(0.09, 0.07, 0.22), boot, s * 0.085, 0.035, 0.03)
    add(body, cyl(0.062, 0.056, 0.44, 6), boot, s * 0.085, 0.25, 0)
    add(body, cyl(0.066, 0.058, 0.36, 6), tights, s * 0.085, 0.64, 0)
  }
  // coat: fitted bodice, cinched waist with belt, long flared skirt to the knee
  const skirt = add(body, cyl(0.15, 0.3, 0.66, 8, true), coat, 0, 0.8, 0)
  skirt.scale.z = 0.78
  ;(skirt.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide
  add(body, box(0.3, 0.14, 0.2), tights, 0, 1.04, 0)
  const bodice = add(body, cyl(0.19, 0.145, 0.34, 8), coat, 0, 1.3, 0)
  bodice.scale.z = 0.66
  const belt = add(body, cyl(0.152, 0.152, 0.055, 8), coatDark, 0, 1.13, 0)
  belt.scale.z = 0.7
  add(body, box(0.045, 0.04, 0.02), gold, 0, 1.13, 0.152 * 0.7 + 0.004)
  const zf = 0.19 * 0.66 * 0.95
  const v = add(body, vee(0.15, 0.2), top, 0, 1.46, zf + 0.005, false)
  v.rotation.x = -0.1
  // big collar / lapels
  const collar = add(body, cyl(0.12, 0.2, 0.09, 8, true), coatDark, 0, 1.46, 0)
  collar.scale.z = 0.75
  ;(collar.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide
  for (const s of [-1, 1]) {
    const lap = add(body, box(0.06, 0.24, 0.014), coatDark, s * 0.06, 1.34, zf + 0.012, false)
    lap.rotation.z = s * 0.36
    lap.rotation.x = -0.1
    // shoulders
    add(body, new THREE.IcosahedronGeometry(0.075, 0), coat, s * 0.17, 1.44, 0).scale.set(1.1, 0.7, 0.9)
  }
  add(body, cyl(0.04, 0.045, 0.1, 6), skin, 0, 1.52, 0)
  const L = arm(body, 0.2, 1.43, 0.56, 0.05, 0.058, coat, coatDark, skin)
  const R = arm(body, -0.2, 1.43, 0.56, 0.05, 0.058, coat, coatDark, skin)
  L.pivot.rotation.z = 0.08
  R.pivot.rotation.z = -0.08
  // head: anime proportions (about 1/6.5 of the height), big eyes
  const head = new THREE.Group()
  head.position.set(0, 1.665, 0)
  body.add(head)
  const r = 0.135
  const hs = new THREE.Vector3(0.94, 1.04, 0.98)
  add(head, new THREE.IcosahedronGeometry(r, 2), skin).scale.copy(hs)
  // a softer chin
  add(head, new THREE.IcosahedronGeometry(0.07, 1), skin, 0, -0.085, 0.035).scale.set(1, 0.8, 0.9)
  for (const s of [-1, 1]) {
    const ex = s * 0.05
    const ey = -0.012
    const ez = frontZ(r, hs, ex, ey) + 0.002
    const eyeG = new THREE.Group()
    eyeG.position.set(ex, ey, ez)
    eyeG.rotation.y = s * Math.asin(Math.min(0.9, Math.abs(ex) / (r * hs.x))) * 1.0
    head.add(eyeG)
    const w = add(eyeG, new THREE.CircleGeometry(0.03, 14), white, 0, 0, 0, false)
    w.scale.set(0.85, 1.2, 1)
    const ir = add(eyeG, new THREE.CircleGeometry(0.022, 14), iris, s * -0.002, -0.004, 0.0015, false)
    ir.scale.set(0.9, 1.15, 1)
    add(eyeG, new THREE.CircleGeometry(0.011, 10), pupil, s * -0.002, -0.005, 0.003, false)
    add(eyeG, new THREE.CircleGeometry(0.006, 8), glint, s * 0.006, 0.01, 0.0045, false)
    // upper lash line and brow
    const lash = add(eyeG, box(0.058, 0.008, 0.004), pupil, 0, 0.036, 0.002, false)
    lash.rotation.z = s * -0.12
    const brow = add(head, box(0.045, 0.008, 0.01), mat(0xb88a35, 0.6), ex, 0.06, frontZ(r, hs, ex, 0.06) + 0.003, false)
    brow.rotation.z = s * -0.1
    brow.rotation.y = eyeG.rotation.y
  }
  add(head, box(0.012, 0.016, 0.014), skin, 0, -0.045, frontZ(r, hs, 0, -0.045) + 0.004, false)
  add(head, box(0.03, 0.007, 0.008), lip, 0, -0.078, frontZ(r, hs, 0, -0.078) + 0.002, false)
  // golden-blonde hair: cap, parted bangs, cheek locks, a back sheet and two long low tails
  const cap = add(head, new THREE.SphereGeometry(r * 1.08, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.56), hair)
  cap.scale.set(hs.x * 1.02, hs.y, hs.z * 1.04)
  cap.rotation.x = -0.22
  cap.position.set(0, 0.01, -0.006)
  const bangs = [-0.075, -0.04, -0.005, 0.03, 0.068]
  bangs.forEach((bx, i) => {
    const y = 0.075
    const z = frontZ(r, hs, bx, y) + 0.012
    const shard = add(head, new THREE.ConeGeometry(0.032, 0.12 + (i % 2) * 0.03, 4), hair, bx, y - 0.02, z, false)
    shard.rotation.set(Math.PI + 0.18, 0, (bx < 0 ? -1 : 1) * 0.22 + (i - 2) * 0.05)
  })
  for (const s of [-1, 1]) {
    const lock = add(head, new THREE.CylinderGeometry(0.03, 0.012, 0.26, 5), hair, s * 0.118, -0.06, 0.055)
    lock.rotation.z = s * 0.08
  }
  add(head, box(0.25, 0.22, 0.09), hair, 0, -0.04, -0.09)
  for (const s of [-1, 1]) {
    const tail = new THREE.Group()
    tail.position.set(s * 0.085, -0.11, -0.115)
    tail.rotation.z = s * 0.1
    tail.rotation.x = 0.12
    head.add(tail)
    add(tail, cyl(0.026, 0.026, 0.035, 6), hairTie, 0, 0, 0)
    add(tail, new THREE.CylinderGeometry(0.052, 0.018, 0.78, 6), hair, 0, -0.41, 0)
    add(tail, new THREE.ConeGeometry(0.02, 0.1, 5), hair, 0, -0.84, 0).rotation.x = Math.PI
  }
  const { phone, screen } = phoneIn(R.hand)
  return { gender: 'female', root, body, head, armL: L.pivot, armR: R.pivot, phone, phoneScreen: screen, eyeY: 1.66 }
}

/** The thing that waits behind the shelter. */
export function buildStalker(): StalkerRig {
  const root = new THREE.Group()
  root.name = 'stalker'
  const body = new THREE.Group()
  root.add(body)
  const dark = mat(0x030304, 1)
  for (const s of [-1, 1]) add(body, cyl(0.06, 0.05, 0.95, 5), dark, s * 0.11, 0.48, 0)
  add(body, cyl(0.2, 0.44, 1.45, 7), dark, 0, 1.1, 0).scale.z = 0.6
  const hunch = add(body, new THREE.IcosahedronGeometry(0.28, 0), dark, 0, 1.86, -0.05)
  hunch.scale.set(1.25, 0.7, 0.8)
  const head = new THREE.Group()
  head.position.set(0, 2.08, 0.08)
  body.add(head)
  add(head, new THREE.IcosahedronGeometry(0.14, 0), dark).scale.set(0.85, 1.35, 0.9)
  // two pale pin-points where a face should be: the only part of it the light ever catches
  const eye = new THREE.MeshBasicMaterial({ color: 0xcfc6a8 })
  for (const x of [-0.045, 0.045]) add(head, new THREE.SphereGeometry(0.021, 6, 4), eye, x, 0.04, 0.112)
  const mk = (x: number) => {
    const pivot = new THREE.Group()
    pivot.position.set(x, 1.88, 0)
    body.add(pivot)
    add(pivot, cyl(0.045, 0.03, 1.05, 5), dark, 0, -0.52, 0)
    for (let i = -1; i <= 1; i++) {
      const c = add(pivot, new THREE.ConeGeometry(0.014, 0.16, 4), dark, i * 0.025, -1.12, 0.01)
      c.rotation.x = Math.PI
    }
    return pivot
  }
  const armL = mk(0.3)
  const armR = mk(-0.3)
  return { root, body, armL, armR, head }
}
