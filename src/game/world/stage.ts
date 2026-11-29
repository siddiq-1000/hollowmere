import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import { clamp, smoothstep } from '../../core/util'
import type { BeatId } from '../cutscene'
import type { Gender } from '../survivor'
import { buildStalker, buildSurvivor, type StalkerRig, type SurvivorRig } from './characters'

/**
 * Phase 6: a small separate scene for the survivor selection previews and the bus-stop kidnap intro.
 * Built once (lazily, on the first "Click to begin") and kept for the session, so Retry and "Change
 * survivor" never allocate GPU resources; `dispose()` frees all of it when the game is torn down.
 */
export type StageMode = 'off' | 'select' | 'cutscene'

const CS = CONFIG.cutscene
const SV = CONFIG.survivor
const ease = (t: number) => smoothstep(0, 1, clamp(t, 0, 1))
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** Where the survivor stands at the bus stop (facing the road, +z). */
const STAND = v3(0.9, 0.15, -4.1)
const STALKER_HIDE = v3(-2.05, 0.15, -6.3)

interface Shot {
  from: THREE.Vector3
  to: THREE.Vector3
  lookFrom: THREE.Vector3
  lookTo: THREE.Vector3
  fovFrom: number
  fovTo: number
}
const SHOTS: Record<Exclude<BeatId, 'done'>, Shot> = {
  busstop: { from: v3(6.4, 1.7, 3.4), to: v3(4.6, 1.55, 2.0), lookFrom: v3(0.2, 1.4, -4.8), lookTo: v3(0.6, 1.35, -4.5), fovFrom: 42, fovTo: 38 },
  signal: { from: v3(1.95, 1.66, -2.45), to: v3(1.7, 1.6, -2.75), lookFrom: v3(0.85, 1.4, -4.1), lookTo: v3(0.88, 1.38, -4.05), fovFrom: 36, fovTo: 30 },
  stalk: { from: v3(2.6, 1.5, -1.3), to: v3(2.1, 1.5, -1.9), lookFrom: v3(-0.2, 1.4, -5.2), lookTo: v3(-0.1, 1.45, -5.0), fovFrom: 44, fovTo: 40 },
  lunge: { from: v3(2.1, 1.5, -1.9), to: v3(1.85, 1.45, -2.3), lookFrom: v3(-0.1, 1.45, -5.0), lookTo: v3(0.7, 1.5, -4.4), fovFrom: 40, fovTo: 30 },
  headlights: { from: v3(1.85, 1.45, -2.3), to: v3(1.8, 1.4, -2.2), lookFrom: v3(0.7, 1.5, -4.4), lookTo: v3(-14, 1.0, 1.0), fovFrom: 32, fovTo: 46 },
  black: { from: v3(1.8, 1.4, -2.2), to: v3(1.8, 1.4, -2.2), lookFrom: v3(-14, 1.0, 1.0), lookTo: v3(-14, 1.0, 1.0), fovFrom: 46, fovTo: 46 },
}

function disposeTree(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>()
  const mats = new Set<THREE.Material>()
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (m.geometry) geos.add(m.geometry)
    const mm = m.material as THREE.Material | THREE.Material[] | undefined
    if (mm) for (const x of Array.isArray(mm) ? mm : [mm]) mats.add(x)
    const l = o as THREE.SpotLight
    if (l.isLight && l.shadow?.map) l.shadow.map.dispose()
  })
  for (const m of mats) m.dispose()
  for (const g of geos) g.dispose()
}

export class Stage {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 140)
  readonly survivors: Record<Gender, SurvivorRig>
  readonly stalker: StalkerRig
  mode: StageMode = 'off'
  highlighted: Gender = 'male'
  /** 0..1 how much of the streetlamp is lit (flicker); read by the glue for the buzz. */
  lampLevel = 1
  /** 0..1 headlight glare (the UI flare follows it). */
  glare = 0
  private actor: SurvivorRig | null = null
  private readonly selectSet = new THREE.Group()
  private readonly busSet = new THREE.Group()
  private readonly fog = new THREE.FogExp2(0x0a0e15, 0.05)
  private readonly lamp: THREE.SpotLight
  private readonly lampBulb: THREE.MeshStandardMaterial
  private readonly lampFill: THREE.PointLight
  private readonly advert: THREE.MeshStandardMaterial
  private readonly advertLight: THREE.PointLight
  private readonly phoneLight: THREE.PointLight
  private readonly heads = new THREE.Group()
  private readonly headSpot: THREE.SpotLight
  private readonly headMat: THREE.MeshStandardMaterial
  private readonly selSpots: Record<Gender, THREE.SpotLight>
  private readonly plinth: Record<Gender, THREE.Vector3> = { male: v3(-1.3, 0, 0), female: v3(1.3, 0, 0) }
  private t = 0
  private readonly look = new THREE.Vector3()
  private readonly tmp = new THREE.Vector3()
  private disposed = false

  constructor(shadows = true) {
    const s = this.scene
    s.name = 'phase6-stage'
    s.background = new THREE.Color(0x07090e)
    s.fog = this.fog
    s.add(this.selectSet, this.busSet)
    this.camera.rotation.order = 'YXZ'
    s.add(this.camera)
    s.add(new THREE.HemisphereLight(0x2a3a58, 0x050506, 0.55))
    this.survivors = { male: buildSurvivor('male'), female: buildSurvivor('female') }
    this.stalker = buildStalker()

    // ---- the selection stage: two plinths in a pool of fog, one spotlight each
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.06, 28), new THREE.MeshStandardMaterial({ color: 0x0c0f15, roughness: 0.55, metalness: 0.15 }))
    floor.position.y = -0.03
    floor.receiveShadow = true
    this.selectSet.add(floor)
    const ring = new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.4, emissive: 0x3a0d0a, emissiveIntensity: 0.6 })
    const rim = new THREE.DirectionalLight(0x7f98c8, 0.9)
    rim.position.set(0, 3, -4)
    this.selectSet.add(rim, rim.target)
    // a soft, shadowless key from the camera so faces never fall into their own shadow
    const fill = new THREE.DirectionalLight(0xffe6cc, 1.2)
    fill.position.set(0, 1.7, 6)
    fill.target.position.set(0, 1.4, 0)
    this.selectSet.add(fill, fill.target)
    this.selSpots = {} as Record<Gender, THREE.SpotLight>
    for (const g of ['male', 'female'] as const) {
      const p = this.plinth[g]
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.08, 20), ring)
      disc.position.set(p.x, 0.04, p.z)
      disc.receiveShadow = true
      this.selectSet.add(disc)
      const sp = new THREE.SpotLight(g === 'male' ? 0xdfe6ff : 0xfff0d8, 40, 12, 0.36, 0.55, 1.4)
      sp.position.set(p.x * 0.6, 4.2, 2.6)
      sp.target.position.set(p.x, 0.9, p.z)
      sp.castShadow = shadows
      sp.shadow.mapSize.set(512, 512)
      sp.shadow.bias = -0.0008
      this.selectSet.add(sp, sp.target)
      this.selSpots[g] = sp
    }

    // ---- the bus stop: wet road, kerb, shelter, bench, advert, sign, buzzing sodium lamp, trees
    const B = this.busSet
    const road = new THREE.Mesh(new THREE.PlaneGeometry(90, 7), new THREE.MeshStandardMaterial({ color: 0x0e1014, roughness: 0.28, metalness: 0.25 }))
    road.rotation.x = -Math.PI / 2
    road.receiveShadow = true
    B.add(road)
    const dash = new THREE.MeshStandardMaterial({ color: 0x8a8470, roughness: 0.6 })
    for (let x = -40; x <= 40; x += 6) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.12), dash)
      d.rotation.x = -Math.PI / 2
      d.position.set(x, 0.005, 0.6)
      B.add(d)
    }
    const walk = new THREE.Mesh(new THREE.BoxGeometry(90, 0.15, 5), new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.7 }))
    walk.position.set(0, 0.075, -5.9)
    walk.receiveShadow = true
    B.add(walk)
    const kerb = new THREE.Mesh(new THREE.BoxGeometry(90, 0.17, 0.22), new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.6 }))
    kerb.position.set(0, 0.085, -3.45)
    B.add(kerb)
    const steel = new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.45, metalness: 0.6, flatShading: true })
    const glass = new THREE.MeshStandardMaterial({ color: 0x89a9bd, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false })
    for (const [x, z] of [[-1.6, -4.55], [1.6, -4.55], [-1.6, -5.95], [1.6, -5.95]] as const) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 0.08), steel)
      p.position.set(x, 1.35, z)
      p.castShadow = true
      B.add(p)
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.09, 1.7), steel)
    roof.position.set(0, 2.58, -5.25)
    roof.castShadow = true
    B.add(roof)
    const back = new THREE.Mesh(new THREE.BoxGeometry(3.15, 1.95, 0.03), glass)
    back.position.set(0, 1.35, -5.95)
    B.add(back)
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.95, 1.35), glass)
    side.position.set(-1.6, 1.35, -5.25)
    B.add(side)
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.06, 0.42), new THREE.MeshStandardMaterial({ color: 0x2c2a28, roughness: 0.6 }))
    bench.position.set(0.1, 0.62, -5.6)
    bench.castShadow = true
    B.add(bench)
    for (const x of [-0.8, 1.0]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.47, 0.36), steel)
      leg.position.set(x, 0.38, -5.6)
      B.add(leg)
    }
    // a backlit advert panel at the right end (the only steady light)
    this.advert = new THREE.MeshStandardMaterial({ color: 0x0c120e, emissive: 0x6d8f78, emissiveIntensity: 0.55, roughness: 0.3 })
    const ad = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.7, 1.2), this.advert)
    ad.position.set(1.62, 1.3, -5.25)
    B.add(ad)
    this.advertLight = new THREE.PointLight(0x7fa48a, 1.6, 4.5, 1.6)
    this.advertLight.position.set(1.3, 1.4, -5.2)
    B.add(this.advertLight)
    // bus stop sign
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.9, 6), steel)
    pole.position.set(2.5, 1.5, -3.75)
    B.add(pole)
    const sign = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 16), new THREE.MeshStandardMaterial({ color: 0x8c1d18, roughness: 0.5, emissive: 0x2a0503, emissiveIntensity: 0.6 }))
    sign.rotation.x = Math.PI / 2
    sign.position.set(2.5, 2.85, -3.75)
    B.add(sign)
    // the sodium streetlamp
    const lpole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.6, 6), steel)
    lpole.position.set(-2.8, 2.45, -3.65)
    lpole.castShadow = true
    B.add(lpole)
    const larm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.2), steel)
    larm.position.set(-2.8, 4.7, -3.1)
    B.add(larm)
    const lhead = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.6), steel)
    lhead.position.set(-2.8, 4.66, -2.55)
    B.add(lhead)
    this.lampBulb = new THREE.MeshStandardMaterial({ color: 0x1a1308, emissive: 0xffb25e, emissiveIntensity: 3 })
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.44), this.lampBulb)
    bulb.position.set(-2.8, 4.59, -2.55)
    B.add(bulb)
    this.lamp = new THREE.SpotLight(0xffb062, 70, 16, 0.78, 0.55, 1.5)
    this.lamp.position.set(-2.8, 4.55, -2.55)
    this.lamp.target.position.set(-0.9, 0, -4.4)
    this.lamp.castShadow = shadows
    this.lamp.shadow.mapSize.set(512, 512)
    this.lamp.shadow.bias = -0.0008
    B.add(this.lamp, this.lamp.target)
    this.lampFill = new THREE.PointLight(0xff9a48, 0.8, 7, 1.6)
    this.lampFill.position.set(-2.6, 3.2, -3.2)
    B.add(this.lampFill)
    // tree line behind
    const pine = new THREE.MeshStandardMaterial({ color: 0x06090b, roughness: 1, flatShading: true })
    const cone = new THREE.ConeGeometry(1.3, 6, 6)
    for (let i = 0; i < 18; i++) {
      const tr = new THREE.Mesh(cone, pine)
      const x = -26 + i * 3.1 + Math.sin(i * 7.3) * 1.2
      const sc = 0.8 + ((i * 37) % 10) / 14
      tr.position.set(x, 3 * sc, -11 - ((i * 13) % 5))
      tr.scale.setScalar(sc)
      B.add(tr)
    }
    // headlights: two glaring lamps coming down the road from the left
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 0 })
    for (const z of [-0.55, 0.55]) {
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), this.headMat)
      h.position.set(0, 0.75, z)
      this.heads.add(h)
    }
    this.headSpot = new THREE.SpotLight(0xfff4dc, 0, 60, 0.5, 0.4, 1.1)
    this.headSpot.position.set(0.3, 0.8, 0)
    this.headSpot.target.position.set(30, 0.2, -3)
    this.heads.add(this.headSpot, this.headSpot.target)
    this.heads.position.set(-40, 0, 1.3)
    B.add(this.heads)
    // the phone's glow (moves to the actor's phone)
    this.phoneLight = new THREE.PointLight(0x9cc4ff, 0.9, 1.8, 1.8)
    // the stalker waits in the dark behind the side glass
    this.stalker.root.position.copy(STALKER_HIDE)
    this.stalker.root.visible = false
    B.add(this.stalker.root)
    this.setMode('off')
  }

  setShadows(on: boolean): void {
    this.lamp.castShadow = on
    for (const sp of Object.values(this.selSpots)) sp.castShadow = on
  }
  setMode(m: StageMode): void {
    this.mode = m
    this.selectSet.visible = m === 'select'
    this.busSet.visible = m === 'cutscene'
    this.fog.density = m === 'select' ? 0.06 : 0.052
  }

  // ---- selection previews ------------------------------------------------------------------
  showSelect(highlight: Gender): void {
    this.setMode('select')
    this.highlighted = highlight
    this.actor = null
    this.stalker.root.visible = false
    for (const g of ['male', 'female'] as const) {
      const r = this.survivors[g]
      this.selectSet.add(r.root)
      r.root.visible = true
      r.root.position.copy(this.plinth[g]).setY(0.08)
      r.root.rotation.set(0, g === 'male' ? 0.35 : -0.35, 0)
      this.pose(r, 'idle', 0)
    }
    this.camera.fov = 38
    this.camera.position.set(0, 1.2, 5.6)
    this.camera.lookAt(0, 0.86, 0)
    this.camera.updateProjectionMatrix()
  }
  setHighlight(g: Gender): void {
    this.highlighted = g
  }

  // ---- the cutscene ------------------------------------------------------------------------
  startCutscene(g: Gender): void {
    this.setMode('cutscene')
    const other = this.survivors[g === 'male' ? 'female' : 'male']
    other.root.visible = false
    const a = (this.actor = this.survivors[g])
    this.busSet.add(a.root)
    a.root.visible = true
    a.root.position.copy(STAND)
    a.root.rotation.set(0, 0.25, 0)
    a.phone.add(this.phoneLight)
    this.phoneLight.position.set(0, 0, 0.12)
    this.stalker.root.visible = false
    this.stalker.root.position.copy(STALKER_HIDE)
    this.stalker.root.rotation.set(0, 1.1, 0)
    this.heads.position.x = -40
    this.headMat.emissiveIntensity = 0
    this.headSpot.intensity = 0
    this.glare = 0
    this.lampLevel = 1
  }

  /** Per frame. `beat`/`local` come from the Cutscene timeline (cutscene seconds). */
  update(dt: number, beat: BeatId | null = null, local = 0, beatLength = 1): void {
    if (this.disposed) return
    this.t += dt
    if (this.mode === 'select') this.updateSelect(dt)
    else if (this.mode === 'cutscene' && beat) this.updateCutscene(beat, local, beatLength)
  }
  private updateSelect(dt: number): void {
    const t = this.t
    for (const g of ['male', 'female'] as const) {
      const r = this.survivors[g]
      const on = g === this.highlighted
      // the highlighted survivor turns to face you; the other sways, half in shadow
      const sway = Math.sin(t * SV.previewSwaySpeed + (g === 'male' ? 0 : 1.7)) * SV.previewSway
      const target = on ? Math.sin(t * 0.5) * 0.25 : (g === 'male' ? 0.45 : -0.45) + sway * 0.5
      r.root.rotation.y += (target - r.root.rotation.y) * Math.min(1, dt * 3)
      const k = on ? 1 : 0.92
      r.root.scale.setScalar(r.root.scale.x + (k - r.root.scale.x) * Math.min(1, dt * 5))
      const sp = this.selSpots[g]
      sp.intensity += ((on ? 46 : 9) - sp.intensity) * Math.min(1, dt * 5)
      this.pose(r, 'idle', t)
    }
  }
  private updateCutscene(beat: BeatId, local: number, len: number): void {
    const a = this.actor
    if (!a) return
    const t = this.t
    const shotId = beat === 'done' ? 'black' : beat
    const shot = SHOTS[shotId]
    const k = ease(len > 0 ? local / len : 1)
    const c = this.camera
    c.position.lerpVectors(shot.from, shot.to, k)
    this.look.lerpVectors(shot.lookFrom, shot.lookTo, beat === 'headlights' ? ease(local / 0.45) : k)
    if (beat === 'signal') {
      // over the shoulder onto the phone screen itself
      // frame the face and the phone's glow, whatever the survivor's height
      const eye = STAND.y + a.eyeY
      c.position.y += eye - 0.02 - c.position.y
      this.look.y = eye - 0.22
      a.phone.getWorldPosition(this.tmp)
      this.look.lerp(this.tmp, 0.3)
    }
    c.fov = shot.fovFrom + (shot.fovTo - shot.fovFrom) * (beat === 'lunge' ? ease(local / 0.35) : k)
    // handheld drift, a hard jolt on the lunge
    const jolt = beat === 'lunge' ? Math.max(0, 1 - local / 0.8) : beat === 'headlights' ? 0.25 * Math.max(0, 1 - local) : 0
    c.position.x += Math.sin(t * 0.9) * 0.02 + Math.sin(t * 47) * 0.05 * jolt
    c.position.y += Math.sin(t * 1.3) * 0.015 + Math.cos(t * 53) * 0.04 * jolt
    c.lookAt(this.look)
    c.rotation.z += Math.sin(t * 31) * 0.04 * jolt
    c.updateProjectionMatrix()

    // the streetlamp buzzes and stutters; it dies just before the figure is there
    let lamp = 0.86 + 0.14 * Math.sin(t * 60) * Math.sin(t * 7.1)
    if (Math.sin(t * 3.7) > 0.93) lamp *= 0.35
    if (beat === 'stalk' && local > CS.lampDropoutAt && local < CS.lampDropoutAt + CS.lampDropoutSeconds) lamp = 0.03
    if (beat === 'lunge') lamp *= Math.sin(t * 40) > 0 ? 1 : 0.15
    if (beat === 'black') lamp = 0
    this.lampLevel = clamp(lamp, 0, 1)
    this.lamp.intensity = 70 * this.lampLevel
    this.lampFill.intensity = 0.8 * this.lampLevel
    this.lampBulb.emissiveIntensity = 0.2 + 2.8 * this.lampLevel

    // the survivor: phone at the side, then up to the face, then a glance back, then the grab
    const st = this.stalker
    const revealed = beat !== 'busstop' && beat !== 'signal' && !(beat === 'stalk' && local < CS.lampDropoutAt + CS.lampDropoutSeconds * 0.5)
    st.root.visible = revealed && beat !== 'black'
    if (beat === 'busstop') this.pose(a, 'idle', t)
    else if (beat === 'signal') this.pose(a, 'phone', t, ease(local / 0.8))
    else if (beat === 'stalk') this.pose(a, 'phone', t, 1, ease((local - 1.2) / 0.9))
    else this.pose(a, 'grabbed', t, 1, 1, beat === 'lunge' ? ease(local / 0.5) : 1)
    a.phoneScreen.emissiveIntensity = beat === 'black' ? 0 : 1.6
    // the stalker: still, then the lunge from behind the glass onto the survivor's back
    if (beat === 'stalk') {
      st.root.position.copy(STALKER_HIDE)
      st.root.rotation.y = 1.1
      st.body.rotation.x = 0.08 + Math.sin(t * 1.1) * 0.02
      st.armL.rotation.x = st.armR.rotation.x = 0.1
    } else if (beat === 'lunge' || beat === 'headlights') {
      const u = beat === 'lunge' ? ease(local / 0.55) : 1
      st.root.position.set(STALKER_HIDE.x + (STAND.x - 0.15 - STALKER_HIDE.x) * u, STAND.y, STALKER_HIDE.z + (STAND.z - 0.55 - STALKER_HIDE.z) * u)
      st.root.rotation.y = 1.1 - 0.75 * u
      st.body.rotation.x = 0.08 + 0.45 * u
      st.armL.rotation.x = st.armR.rotation.x = -1.5 * u
      st.armL.rotation.z = 0.35 * u
      st.armR.rotation.z = -0.35 * u
    }
    // headlights roar down the road and swallow everything
    if (beat === 'headlights' || beat === 'black') {
      const u = beat === 'headlights' ? clamp(local / len, 0, 1) : 1
      this.heads.position.x = -40 + 33 * Math.pow(u, 1.6)
      this.headMat.emissiveIntensity = 2 + 18 * u
      this.headSpot.intensity = 900 * u
      this.glare = beat === 'black' ? 0 : smoothstep(0.35, 1, u)
    } else {
      this.heads.position.x = -40
      this.headMat.emissiveIntensity = 0
      this.headSpot.intensity = 0
      this.glare = 0
    }
  }

  /** Simple procedural posing. `p1`: phone raised; `p2`: glance back; `p3`: grabbed. */
  private pose(r: SurvivorRig, mode: 'idle' | 'phone' | 'grabbed', t: number, p1 = 0, p2 = 0, p3 = 0): void {
    const breathe = Math.sin(t * 1.6 + (r.gender === 'male' ? 0 : 1)) * 0.5 + 0.5
    r.body.scale.y = 1 + breathe * 0.006
    r.body.position.y = 0
    r.head.rotation.set(0, 0, 0)
    r.armL.rotation.set(0, 0, r.gender === 'male' ? 0.06 : 0.08)
    r.armR.rotation.set(0, 0, r.gender === 'male' ? -0.06 : -0.08)
    r.body.rotation.set(0, 0, 0)
    if (mode === 'idle') {
      r.head.rotation.y = Math.sin(t * 0.37) * 0.08
      r.head.rotation.x = 0.05
      r.armR.rotation.x = -0.35
      r.armR.rotation.z = -0.12
      return
    }
    // phone up to the chest, head bowed over it
    r.armR.rotation.x = -0.35 - 0.95 * p1
    r.armR.rotation.z = -0.12 + 0.32 * p1
    r.head.rotation.x = 0.05 + 0.42 * p1 - 0.3 * p2
    r.head.rotation.y = -0.75 * p2
    if (mode === 'grabbed') {
      r.body.rotation.x = -0.22 * p3
      r.body.rotation.y = -0.5 * p3
      r.head.rotation.x = -0.35 * p3
      r.head.rotation.y = -0.9 * p3
      r.armL.rotation.x = -1.2 * p3
      r.armL.rotation.z = 0.5 * p3
      r.armR.rotation.x = -1.6 * p3
    }
  }

  /** Match the renderer's aspect (called each frame while the stage is shown). */
  resize(aspect: number): void {
    if (Math.abs(this.camera.aspect - aspect) < 1e-3) return
    this.camera.aspect = aspect
    // keep both survivors in frame on narrow screens
    if (this.mode === 'select' && aspect < 1.25) this.camera.fov = 38 + (1.25 - aspect) * 34
    this.camera.updateProjectionMatrix()
  }
  /** Back to the plinths (a new selection or the end of the cutscene). */
  park(): void {
    this.setMode('off')
    for (const g of ['male', 'female'] as const) {
      const r = this.survivors[g]
      this.selectSet.add(r.root)
      r.root.position.copy(this.plinth[g])
    }
    this.phoneLight.removeFromParent()
    this.actor = null
  }
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.phoneLight.removeFromParent()
    this.busSet.add(this.phoneLight)
    disposeTree(this.scene)
    this.scene.clear()
  }
}
