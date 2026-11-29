import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import type { Zone } from '../player'
import { sewerEnds, sewerLadders, sewerPocket } from '../sewer'
import { Colliders } from './collision'
import { Batch, boxG, cylG, type BuildCtx, type MatKey } from './kit'
import { houseAnchors } from './landmarks/hauntedHouse'
import { makeCobbleTexture, makeSoftSprite } from './textures'

/**
 * Phase 5 world pieces:
 * - the sewage escape tunnel (a pocket room like the crypt and the cellar), dark, arched, with an
 *   ankle-deep channel, dripping pipes and a ladder at each end;
 * - the fountain manhole and the padlock on the church-side grate (CONFIG.landmarks.sewageGrate);
 * - the shadow that passes behind the haunted house's candle window, and the figure in the tunnel.
 * Every geometry, material and texture here is created once at load; nothing is built at runtime.
 */
export type Phase5Parts = {
  manhole: { setOpen(open: boolean, instant?: boolean): void; readonly open: boolean }
  grate: { setOpen(open: boolean, instant?: boolean): void; readonly open: boolean }
  /** The shadow behind the candle window: plays once for `seconds`. */
  windowShadow: { play(seconds: number): void; readonly playing: boolean; stop(): void }
  /** The figure under the far ladder in the tunnel: `end` is where it stands. */
  figure: { show(end: 'fountain' | 'church', seconds: number): void; readonly visible: boolean; stop(): void }
  /** Only animate the tunnel water and drips while the player is down there. */
  setTunnelActive(on: boolean): void
  /** Moving water in the tunnel and the hinge animations. */
  update(dt: number, t: number): void
  reset(): void
}

/** A flat shape of a standing man in a long coat and a hat, for silhouettes. */
function silhouetteGeo(h: number): THREE.ShapeGeometry {
  const s = new THREE.Shape()
  const w = h * 0.2
  s.moveTo(-w * 1.1, 0)
  s.lineTo(-w * 1.25, h * 0.55)
  s.lineTo(-w * 1.3, h * 0.72)
  s.quadraticCurveTo(-w * 1.2, h * 0.8, -w * 0.45, h * 0.8)
  s.lineTo(-w * 0.32, h * 0.84)
  s.lineTo(-w * 0.8, h * 0.88)
  s.lineTo(-w * 0.75, h * 0.9)
  s.lineTo(-w * 0.42, h * 0.91)
  s.lineTo(-w * 0.38, h * 1.0)
  s.lineTo(w * 0.38, h * 1.0)
  s.lineTo(w * 0.42, h * 0.91)
  s.lineTo(w * 0.75, h * 0.9)
  s.lineTo(w * 0.8, h * 0.88)
  s.lineTo(w * 0.32, h * 0.84)
  s.lineTo(w * 0.45, h * 0.8)
  s.quadraticCurveTo(w * 1.2, h * 0.8, w * 1.3, h * 0.72)
  s.lineTo(w * 1.25, h * 0.55)
  s.lineTo(w * 1.1, 0)
  s.lineTo(-w * 1.1, 0)
  return new THREE.ShapeGeometry(s, 4)
}

export function buildPhase5(ctx: BuildCtx, mats: Record<MatKey, THREE.Material>): {
  group: THREE.Group
  zone: Zone
  lights: Array<{ x: number; y: number; z: number }>
  parts: Phase5Parts
} {
  const group = new THREE.Group()
  group.name = 'phase5'
  const P = sewerPocket
  const L = P.halfX
  const W = P.halfZ
  const wallH = 1.55
  const archR = W

  // ===== the tunnel ==============================================================================
  const tunnel = new THREE.Group()
  tunnel.name = 'sewer-tunnel'
  tunnel.position.set(P.x, 0, P.z)
  const brick = makeCobbleTexture(256)
  brick.repeat.set(L * 1.2, 1.4)
  const wallMat = new THREE.MeshStandardMaterial({ map: brick, color: 0x4f5a4e, roughness: 0.92, side: THREE.BackSide })
  // straight side walls (they run down into the channel) + an arched roof; end walls below
  const sideMat = new THREE.MeshStandardMaterial({ map: brick, color: 0x4f5a4e, roughness: 0.92 })
  const wallGeo = new THREE.PlaneGeometry(L * 2, wallH + 0.4)
  const northWall = new THREE.Mesh(wallGeo, sideMat)
  northWall.position.set(0, (wallH - 0.4) / 2, -W)
  const southWall = new THREE.Mesh(wallGeo, sideMat)
  southWall.position.set(0, (wallH - 0.4) / 2, W)
  southWall.rotation.y = Math.PI
  const arch = new THREE.Mesh(new THREE.CylinderGeometry(archR, archR, L * 2, 14, 1, true, 0, Math.PI), wallMat)
  arch.rotation.z = Math.PI / 2
  arch.position.y = wallH
  const walls = new THREE.Group()
  walls.add(northWall, southWall)
  // the ledge you walk on (north half) and the sunken channel (south half)
  const floorTex = brick.clone()
  floorTex.repeat.set(L, 0.8)
  floorTex.needsUpdate = true
  const ledgeMat = new THREE.MeshStandardMaterial({ map: floorTex, color: 0x3c443d, roughness: 0.6, metalness: 0.05 })
  const ledge = new THREE.Mesh(new THREE.PlaneGeometry(L * 2, W + 0.35).rotateX(-Math.PI / 2), ledgeMat)
  ledge.position.y = 0.01
  ledge.position.z = -W + (W + 0.35) / 2
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x0d1512, roughness: 0.08, metalness: 0.65, transparent: true, opacity: 0.94 })
  const water = new THREE.Mesh(new THREE.PlaneGeometry(L * 2, W - 0.35, 24, 2).rotateX(-Math.PI / 2), waterMat)
  water.position.set(0, -0.18, 0.35 + (W - 0.35) / 2)
  const kerb = new Batch()
  kerb.add('stone', boxG(L * 2, 0.26, 0.16, 0x3a3f3a, { dark: 0.4, moss: 0.5, seed: 9 }), 0, -0.12, 0.35)
  kerb.add('earth', boxG(L * 2, 0.04, W - 0.35, 0x050807, { noise: 0 }), 0, -0.34, 0.35 + (W - 0.35) / 2)
  // pipes along the north wall, rusty collars every few metres, and outfalls over the channel
  for (const [y, r] of [[1.95, 0.13], [1.55, 0.09]] as const) {
    const pipe = cylG(r, r, L * 2, 0x3b3128, 8, { dark: 0.4, noise: 0.45, seed: y * 10 })
    kerb.add('iron', pipe, 0, y, -W + r + 0.04, 0, 0, Math.PI / 2)
    for (let x = -L + 2; x < L - 1; x += 3.4) kerb.add('iron', cylG(r + 0.04, r + 0.04, 0.12, 0x2a221c, 8), x, y, -W + r + 0.04, 0, 0, Math.PI / 2)
  }
  for (let x = -L + 4.5; x < L - 3; x += 7.5) {
    kerb.add('iron', cylG(0.18, 0.18, 0.5, 0x2e2a24, 10, { dark: 0.5 }), x, 0.9, W - 0.2, 0, Math.PI / 2, 0)
    kerb.add('earth', cylG(0.13, 0.13, 0.02, 0x000000, 10), x, 0.9, W - 0.46, 0, Math.PI / 2, 0)
  }
  // a ladder at each end into a shaft of night
  for (const end of [sewerLadders.fountain, sewerLadders.church]) {
    const lx = end.x - P.x
    const lz = end.z - P.z
    const side = lx < 0 ? -1 : 1
    const wx = side * (L - 0.12)
    for (const dz of [-0.28, 0.28]) kerb.add('iron', boxG(0.06, 3.1, 0.06, 0x3a2e24, { noise: 0.4 }), wx, 1.55, lz + dz)
    for (let i = 0; i < 9; i++) kerb.add('iron', boxG(0.05, 0.05, 0.56, 0x4a3a2f, { noise: 0.4, seed: i }), wx, 0.25 + i * 0.33, lz)
    kerb.add('earth', boxG(0.9, 0.1, 0.9, 0x000000, { noise: 0 }), wx - side * 0.3, wallH + archR - 0.04, lz)
  }
  // end walls
  for (const side of [-1, 1]) kerb.add('stone', boxG(0.2, wallH + archR, W * 2, 0x323832, { dark: 0.5, moss: 0.4, seed: side + 3 }), side * (L + 0.05), (wallH + archR) / 2, 0)
  const kerbGroup = kerb.build(mats)
  // shafts of grey moonlight under each hatch
  const shaftMat = new THREE.MeshBasicMaterial({ color: 0x6f86a0, transparent: true, opacity: 0.075, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
  const shaftGeo = new THREE.CylinderGeometry(0.3, 0.75, wallH + archR, 10, 1, true)
  for (const end of [sewerLadders.fountain, sewerLadders.church]) {
    const s = new THREE.Mesh(shaftGeo, shaftMat)
    const lx = end.x - P.x
    s.position.set(lx - Math.sign(lx) * 0.45, (wallH + archR) / 2, end.z - P.z)
    tunnel.add(s)
  }
  // the figure that stands under a ladder for a breath
  const figMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false })
  const figGeo = silhouetteGeo(1.85)
  const figure = new THREE.Mesh(figGeo, figMat)
  figure.visible = false
  figure.rotation.y = Math.PI / 2
  tunnel.add(walls, arch, ledge, water, kerbGroup, figure)
  group.add(tunnel)

  const zone: Zone = {
    id: 'sewer',
    colliders: new Colliders(),
    floorY: 0,
    surface: 'stone',
    eye: CONFIG.world.eyeHeight - 0.12,
    // the north ledge only: the channel is deeper than it looks
    clamp: (x, z) => ({ x: Math.max(P.x - L + 0.55, Math.min(P.x + L - 0.55, x)), z: Math.max(P.z - W + 0.42, Math.min(P.z + 0.22, z)) }),
  }
  const lights = [
    { x: sewerLadders.fountain.x + 0.6, y: 2.4, z: P.z - 0.2 },
    { x: sewerLadders.church.x - 0.6, y: 2.4, z: P.z - 0.2 },
  ]

  // ===== the fountain manhole ====================================================================
  const F = sewerEnds.fountain
  const mh = new THREE.Group()
  mh.name = 'sewer-manhole'
  mh.position.set(F.x, ctx.heightAt(F.x, F.z) + 0.03, F.z)
  const mb = new Batch()
  mb.add('stone', cylG(0.82, 0.86, 0.08, 0x3d3f44, 16, { dark: 0.3, moss: 0.4 }), 0, 0, 0)
  mb.add('earth', cylG(0.58, 0.58, 0.1, 0x000000, 16, { noise: 0 }), 0, 0.005, 0)
  const rimGroup = mb.build(mats)
  const lb = new Batch()
  lb.add('iron', cylG(0.6, 0.6, 0.06, 0x2b2622, 18, { dark: 0.4, noise: 0.35 }), 0, 0.06, 0)
  for (let i = -2; i <= 2; i++) lb.add('iron', boxG(1.0 - Math.abs(i) * 0.14, 0.02, 0.05, 0x3d342c, { noise: 0.3 }), 0, 0.1, i * 0.18)
  lb.add('iron', boxG(0.12, 0.05, 0.12, 0x6b5a3a, { noise: 0.2 }), 0.42, 0.11, 0)
  const lid = lb.build(mats)
  mh.add(rimGroup, lid)
  group.add(mh)
  ctx.colliders.addCircle(F.x, F.z, 0.01)

  // ===== the church-side grate: hasp and bell padlock ============================================
  const G = sewerEnds.church
  const bars = ctx.rig.parts.sewerGrateBars as THREE.Group | undefined
  const lockG = new THREE.Group()
  lockG.name = 'sewer-padlock'
  lockG.position.set(G.x, ctx.heightAt(G.x, G.z) + 0.02, G.z)
  lockG.rotation.y = 0.2
  const pb = new Batch()
  pb.add('iron', boxG(0.1, 0.1, 0.5, 0x2f2a24, { noise: 0.3 }), 1.15, 0.12, 0)
  pb.add('glow', boxG(0.2, 0.24, 0.08, 0x7a6234, { noise: 0.2 }), 1.27, 0.08, 0, 0, 0, Math.PI / 2)
  const padlock = pb.build(mats)
  lockG.add(padlock)
  group.add(lockG)

  // ===== the shadow behind the candle window =====================================================
  const HL = CONFIG.landmarks.hauntedHouse
  const cw = houseAnchors.candleWindow
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false })
  const shadow = new THREE.Mesh(silhouetteGeo(1.55), shadowMat)
  const shadowBase = { x: cw.x, y: ctx.heightAt(HL.x, HL.z) + cw.y - 0.92, z: HL.z + 11 / 2 + 0.14 }
  shadow.position.set(shadowBase.x, shadowBase.y, shadowBase.z)
  shadow.visible = false
  shadow.renderOrder = 2
  group.add(shadow)

  // drifting drip sprite reused for the tunnel's falling drops (a handful of points)
  const dripGeo = new THREE.BufferGeometry()
  const DRIPS = 10
  const dripPos = new Float32Array(DRIPS * 3)
  const dripSeed = Array.from({ length: DRIPS }, (_, i) => ({ x: -L + 2 + ((i * 37) % (L * 2 - 4)), z: -W + 0.6 + ((i * 13) % 5) * 0.4, ph: i * 0.77 }))
  dripGeo.setAttribute('position', new THREE.BufferAttribute(dripPos, 3))
  const dripMat = new THREE.PointsMaterial({ map: makeSoftSprite(32), color: 0x9fb4a8, size: 0.06, transparent: true, opacity: 0.7, depthWrite: false })
  const drips = new THREE.Points(dripGeo, dripMat)
  drips.frustumCulled = false
  tunnel.add(drips)

  // ===== animation state =========================================================================
  let tunnelActive = false
  const st = { manhole: 0, manholeTo: 0, grate: 0, grateTo: 0, shadowT: -1, shadowDur: 1, figT: -1, figDur: 1 }
  const applyManhole = () => {
    const k = st.manhole
    lid.position.set(0.95 * k, 0.02 * Math.sin(k * Math.PI), 0.25 * k)
    lid.rotation.y = 0.6 * k
  }
  const applyGrate = () => {
    if (bars) bars.rotation.z = (Math.PI * 0.58) * st.grate
    padlock.visible = st.grate < 0.05
  }
  applyManhole()
  applyGrate()
  const waterPos = water.geometry.getAttribute('position') as THREE.BufferAttribute
  const waterBase = Float32Array.from(waterPos.array as Float32Array)

  const parts: Phase5Parts = {
    manhole: {
      setOpen(open, instant = false) {
        st.manholeTo = open ? 1 : 0
        if (instant) {
          st.manhole = st.manholeTo
          applyManhole()
        }
      },
      get open() {
        return st.manholeTo === 1
      },
    },
    grate: {
      setOpen(open, instant = false) {
        st.grateTo = open ? 1 : 0
        if (instant) {
          st.grate = st.grateTo
          applyGrate()
        }
      },
      get open() {
        return st.grateTo === 1
      },
    },
    windowShadow: {
      play(seconds) {
        st.shadowT = 0
        st.shadowDur = Math.max(0.2, seconds)
        shadow.visible = true
      },
      get playing() {
        return st.shadowT >= 0
      },
      stop() {
        st.shadowT = -1
        shadow.visible = false
        shadowMat.opacity = 0
      },
    },
    figure: {
      show(end, seconds) {
        const lad = end === 'church' ? sewerLadders.church : sewerLadders.fountain
        figure.position.set(lad.x - P.x - Math.sign(lad.x - P.x) * 0.7, 0, -0.35)
        figure.rotation.y = lad.x > P.x ? -Math.PI / 2 : Math.PI / 2
        st.figT = 0
        st.figDur = Math.max(0.2, seconds)
        figure.visible = true
      },
      get visible() {
        return st.figT >= 0
      },
      stop() {
        st.figT = -1
        figure.visible = false
        figMat.opacity = 0
      },
    },
    setTunnelActive(on) {
      tunnelActive = on
    },
    update(dt, t) {
      if (st.manhole !== st.manholeTo) {
        st.manhole += Math.sign(st.manholeTo - st.manhole) * Math.min(Math.abs(st.manholeTo - st.manhole), dt / 0.9)
        applyManhole()
      }
      if (st.grate !== st.grateTo) {
        st.grate += Math.sign(st.grateTo - st.grate) * Math.min(Math.abs(st.grateTo - st.grate), dt / 1.2)
        applyGrate()
      }
      if (st.shadowT >= 0) {
        st.shadowT += dt
        const k = st.shadowT / st.shadowDur
        // a shape steps in from the left, pauses as if looking out, and is gone
        shadowMat.opacity = 0.9 * Math.min(1, k * 5, (1 - k) * 4)
        shadow.position.x = shadowBase.x - 0.3 + Math.min(1, k * 1.6) * 0.3 + Math.max(0, k - 0.7) * 1.2
        if (k >= 1) parts.windowShadow.stop()
      }
      if (st.figT >= 0) {
        st.figT += dt
        const k = st.figT / st.figDur
        figMat.opacity = 0.95 * Math.min(1, k * 8, (1 - k) * 6)
        if (k >= 1) parts.figure.stop()
      }
      if (tunnelActive) {
        // a slow current in the channel and the drips falling from the roof
        for (let i = 0; i < waterPos.count; i++) {
          const x = waterBase[i * 3]!
          waterPos.setY(i, Math.sin(x * 0.9 + t * 1.3) * 0.012)
        }
        waterPos.needsUpdate = true
        for (let i = 0; i < DRIPS; i++) {
          const d = dripSeed[i]!
          const f = (t * 0.6 + d.ph) % 1
          dripPos[i * 3] = d.x
          dripPos[i * 3 + 1] = wallH + archR * 0.8 - f * (wallH + archR * 0.8 + 0.1)
          dripPos[i * 3 + 2] = d.z
        }
        ;(dripGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true
      }
    },
    reset() {
      parts.manhole.setOpen(false, true)
      parts.grate.setOpen(false, true)
      parts.windowShadow.stop()
      parts.figure.stop()
    },
  }
  return { group, zone, lights, parts }
}
