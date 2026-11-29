import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import { COIN_IDS } from '../puzzles'
import type { Zone } from '../player'
import { Colliders, type ColliderHandle } from './collision'
import type { BuildCtx } from './kit'
import { churchInterior, pockets } from './layout'
import { COIN_COLOURS } from './pickups'
import { makeCobbleTexture } from './textures'
/**
 * PHASE 4: the church interior, a sealed pocket room like the cellar and the crypt (the exterior's
 * collider fills the nave, so the inside is parked far from the village and entered with a fade).
 *
 * A tall Gothic nave: stone walls and pillars, lancet windows, roof beams, two blocks of pews, the
 * altar under a cross, the bell tower stairs climbing the east wall and, against the north wall, the
 * confessional. Its penitent half has a false back panel; behind it the wooden phone booth waits,
 * with its telephone and the five-coin lock. A thin light flickers under the penitent's curtain.
 *
 * Handles for the glue layer go to `rig.parts.church` (panel, sockets, Holy Ray, ward, headlights).
 */
const C = pockets.church
const CI = churchInterior
const CC = CONFIG.church
const std = (hex: number, rough = 0.95, metal = 0) => new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal })
const glow = (hex: number, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })

export type ChurchParts = {
  panel: { setOpen(o: boolean, instant?: boolean): void; readonly opened: boolean }
  sockets: { setFilled(ids: readonly string[]): void }
  ray: { setLevel(level: number): void }
  ward: { setOn(on: boolean): void; flash(): void }
  headlights: { start(): void; stop(): void; readonly running: boolean }
  /** Hunters' sight is blocked by these (pews are low and do not block it). */
  sight: Colliders
  reset(): void
}

export function buildChurchInterior(ctx: BuildCtx): {
  group: THREE.Group
  zone: Zone
  parts: ChurchParts
  lights: Array<{ x: number; y: number; z: number }>
} {
  const group = new THREE.Group()
  group.name = 'church-interior'
  const col = new Colliders()
  const sight = new Colliders()
  const L = (lx: number, lz: number) => ({ x: C.x + lx, z: C.z + lz })
  const H = C.ceilY
  // ---- shell: stone walls and floor flags -------------------------------------------------------
  const wallTex = makeCobbleTexture()
  wallTex.repeat.set(C.halfZ / 1.4, H / 1.4)
  const floorTex = wallTex.clone()
  floorTex.repeat.set(C.halfX, C.halfZ)
  floorTex.needsUpdate = true
  const shell = new THREE.Mesh(new THREE.BoxGeometry(C.halfX * 2, H, C.halfZ * 2), new THREE.MeshStandardMaterial({ map: wallTex, color: 0x777b86, roughness: 1, side: THREE.BackSide }))
  shell.position.set(C.x, H / 2, C.z)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(C.halfX * 2, C.halfZ * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorTex, color: 0x6d6a66, roughness: 1 }))
  floor.position.set(C.x, 0.01, C.z)
  group.add(shell, floor)
  // a worn red runner down the aisle
  const runner = new THREE.Mesh(new THREE.PlaneGeometry(1.3, C.halfZ * 2 - 4).rotateX(-Math.PI / 2), std(0x3a1012, 1))
  runner.position.set(C.x, 0.02, C.z + 1.2)
  group.add(runner)
  // ---- pillars and roof beams -----------------------------------------------------------------
  const stone = std(0x5d6068, 1)
  const darkStone = std(0x3a3c42, 1)
  const oak = std(0x3a2816, 0.9)
  const oakDark = std(0x22170d, 1)
  for (const sx of [-1, 1]) {
    for (const lz of [10.2, 5.8, 1.4, -3.0]) {
      if (sx > 0 && lz < -2) continue // the tower stairs are there
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, H - 0.4, 8), stone)
      p.position.set(C.x + sx * (C.halfX - 0.42), (H - 0.4) / 2, C.z + lz)
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 0.9), darkStone)
      cap.position.set(p.position.x, H - 0.55, p.position.z)
      group.add(p, cap)
      col.addCircle(p.position.x, p.position.z, 0.42)
      sight.addCircle(p.position.x, p.position.z, 0.36)
    }
  }
  for (let i = 0; i < 7; i++) {
    const lz = C.halfZ - 1.6 - i * 3.6
    const beam = new THREE.Mesh(new THREE.BoxGeometry(C.halfX * 2, 0.28, 0.32), oakDark)
    beam.position.set(C.x, H - 0.7, C.z + lz)
    group.add(beam)
    // the pointed arch of the roof truss
    for (const sx of [-1, 1]) {
      const rafter = new THREE.Mesh(new THREE.BoxGeometry(C.halfX * 1.08, 0.2, 0.24), oakDark)
      rafter.position.set(C.x + sx * C.halfX * 0.48, H - 0.35, C.z + lz)
      rafter.rotation.z = sx * -0.11
      group.add(rafter)
    }
  }
  // ---- lancet windows on the long walls -------------------------------------------------------------
  const windowMats: THREE.MeshBasicMaterial[] = []
  const winBase = new THREE.Color(0x1a2436)
  for (const sx of [-1, 1]) {
    for (const lz of CI.windows) {
      if (sx < 0 && lz < -9) continue
      const m = new THREE.MeshBasicMaterial({ color: winBase.clone() })
      windowMats.push(m)
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 3.0), m)
      const top = new THREE.Mesh(new THREE.CircleGeometry(0.55, 12, 0, Math.PI), m)
      const x = C.x + sx * (C.halfX - 0.03)
      pane.position.set(x, 4.0, C.z + lz)
      top.position.set(x, 5.5, C.z + lz)
      pane.rotation.y = top.rotation.y = -sx * Math.PI / 2
      // lead lines: a cross of mullions
      const mull = new THREE.Mesh(new THREE.BoxGeometry(0.05, 3.5, 0.06), darkStone)
      mull.position.set(x - sx * 0.02, 4.2, C.z + lz)
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 1.12), darkStone)
      bar.position.set(x - sx * 0.02, 4.4, C.z + lz)
      group.add(pane, top, mull, bar)
    }
  }
  // ---- pews ---------------------------------------------------------------------------------------
  for (const lz of CI.pewRows) {
    for (const sx of [-1, 1]) {
      const x = C.x + sx * CI.pewBlockX
      const z = C.z + lz
      const pew = new THREE.Group()
      pew.position.set(x, 0, z)
      const seat = new THREE.Mesh(new THREE.BoxGeometry(CI.pewHalfW * 2, 0.08, 0.46), oak)
      seat.position.set(0, 0.46, 0)
      const back = new THREE.Mesh(new THREE.BoxGeometry(CI.pewHalfW * 2, 0.62, 0.07), oak)
      back.position.set(0, 0.82, 0.24)
      back.rotation.x = -0.08
      pew.add(seat, back)
      for (const ex of [-1, 1]) {
        const end = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.56), oakDark)
        end.position.set(ex * (CI.pewHalfW - 0.04), 0.52, 0.03)
        pew.add(end)
      }
      group.add(pew)
      col.addBox(x, z, CI.pewHalfW, CI.pewHalfD)
    }
  }
  // ---- altar, cross, candles ------------------------------------------------------------------------
  const dais = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.16, 2.6), darkStone)
  dais.position.set(C.x, 0.08, CI.altar.z - 0.3)
  const altar = new THREE.Mesh(new THREE.BoxGeometry(CI.altar.hx * 2, 1.0, CI.altar.hz * 2), stone)
  altar.position.set(CI.altar.x, 0.5 + 0.16, CI.altar.z)
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(CI.altar.hx * 2 + 0.06, 0.04, CI.altar.hz * 2 + 0.06), std(0x5d5246, 1))
  cloth.position.set(CI.altar.x, 1.18, CI.altar.z)
  group.add(dais, altar, cloth)
  col.addBox(CI.altar.x, CI.altar.z, CI.altar.hx, CI.altar.hz)
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.8, 0.12), oakDark)
  crossV.position.set(C.x, 4.6, C.z - C.halfZ + 0.08)
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 0.12), oakDark)
  crossH.position.set(C.x, 5.3, C.z - C.halfZ + 0.08)
  group.add(crossV, crossH)
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffb35a })
  const flames: THREE.Mesh[] = []
  for (const dx of [-1.2, -0.6, 0.6, 1.2]) {
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.28, 6), std(0xcdbf9a, 1))
    candle.position.set(CI.altar.x + dx, 1.34, CI.altar.z)
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), flameMat)
    f.position.set(CI.altar.x + dx, 1.52, CI.altar.z)
    flames.push(f)
    group.add(candle, f)
  }
  // ---- bell tower stairs along the east wall -----------------------------------------------------------
  const T = CI.tower
  const steps = 14
  const run = T.z1 - T.z0
  for (let i = 0; i < steps; i++) {
    const h = 0.32 * (i + 1)
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.6, h, run / steps + 0.02), darkStone)
    step.position.set(T.x, h / 2, T.z1 - (i + 0.5) * (run / steps))
    group.add(step)
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, Math.hypot(run, 0.32 * steps)), oakDark)
  rail.position.set(T.x - 0.82, 0.32 * steps * 0.5 + 0.9, (T.z0 + T.z1) / 2)
  rail.rotation.x = -Math.atan2(0.32 * steps, run)
  const towerDark = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.4), new THREE.MeshBasicMaterial({ color: 0x030304 }))
  towerDark.position.set(T.x, H - 1.3, T.z0 + 0.03)
  const bellRope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 4.0, 5), std(0x6d5b3c))
  bellRope.position.set(T.x - 0.3, H - 2.2, T.z0 + 0.6)
  group.add(rail, towerDark, bellRope)
  col.addBox(T.x, (T.z0 + T.z1) / 2, 0.85, run / 2)
  sight.addBox(T.x, (T.z0 + T.z1) / 2, 0.8, run / 2)
  // ---- the confessional ----------------------------------------------------------------------------
  const K = CI.confessional
  const kx0 = C.x + K.x0
  const kx1 = C.x + K.x1
  const kzF = C.z + K.zFront
  const kzB = C.z + K.zBack
  const kH = 2.7
  const midX = C.x - 4.7
  const conf = new THREE.Group()
  // roof and cornice over both halves
  const roof = new THREE.Mesh(new THREE.BoxGeometry(kx1 - kx0 + 0.2, 0.18, kzF - kzB + 0.3), oakDark)
  roof.position.set((kx0 + kx1) / 2, kH, (kzF + kzB) / 2)
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.7, 4), oakDark)
  crest.position.set((kx0 + kx1) / 2, kH + 0.42, kzF - 0.1)
  crest.rotation.y = Math.PI / 4
  conf.add(roof, crest)
  // priest's half: a solid box of carved wood with a curtain front
  const priest = new THREE.Mesh(new THREE.BoxGeometry(midX - kx0, kH, kzF - kzB), oak)
  priest.position.set((kx0 + midX) / 2, kH / 2, (kzF + kzB) / 2)
  const priestCurtain = new THREE.Mesh(new THREE.PlaneGeometry(midX - kx0 - 0.3, kH - 0.5), std(0x3b0f14, 1))
  priestCurtain.position.set((kx0 + midX) / 2, (kH - 0.5) / 2 + 0.25, kzF + 0.015)
  conf.add(priest, priestCurtain)
  // the grille between the halves
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.5), std(0x111111, 0.6, 0.4))
  grille.position.set(midX + 0.04, 1.5, (kzF + kzB) / 2)
  conf.add(grille)
  // penitent's half: open, a side wall to the east, a curtain half drawn
  const pWall = new THREE.Mesh(new THREE.BoxGeometry(0.12, kH, C.z + K.zFront - (C.z - C.halfZ)), oak)
  pWall.position.set(kx1, kH / 2, (kzF + C.z - C.halfZ) / 2)
  const pCurtain = new THREE.Mesh(new THREE.PlaneGeometry(0.55, kH - 0.5), std(0x3b0f14, 1))
  pCurtain.position.set(kx1 - 0.35, (kH - 0.5) / 2 + 0.35, kzF + 0.02)
  const kneeler = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.18, 0.3), oakDark)
  kneeler.position.set((midX + kx1) / 2, 0.09, kzF - 0.25)
  conf.add(pWall, pCurtain, kneeler)
  // the thin flickering light under the penitent curtain (it leaks from the booth behind the panel)
  const glowMat = glow(0xffd8a0, 0.7)
  const glowStrip = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.55).rotateX(-Math.PI / 2), glowMat)
  glowStrip.position.set((midX + kx1) / 2, 0.025, kzF + 0.05)
  const seamMat = glow(0xffd8a0, 0.5)
  const seam = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.05), seamMat)
  seam.position.set((midX + kx1) / 2, 0.04, kzB + 0.08)
  conf.add(glowStrip, seam)
  // the false back panel: hinged on its west edge, it swings back into the booth
  const panelPivot = new THREE.Group()
  panelPivot.position.set(midX + 0.02, 0, kzB)
  const panelMesh = new THREE.Mesh(new THREE.BoxGeometry(kx1 - midX - 0.08, kH - 0.1, 0.08), oak)
  panelMesh.position.set((kx1 - midX) / 2, (kH - 0.1) / 2, 0)
  const panelCarve = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.2, 0.02), oakDark)
  panelCarve.position.set((kx1 - midX) / 2, 1.4, 0.05)
  panelPivot.add(panelMesh, panelCarve)
  conf.add(panelPivot)
  group.add(conf)
  col.addBox((kx0 + midX) / 2, (kzF + kzB) / 2, (midX - kx0) / 2, (kzF - kzB) / 2)
  sight.addBox((kx0 + midX) / 2, (kzF + kzB) / 2, (midX - kx0) / 2, (kzF - kzB) / 2)
  col.addBox(kx1, (kzF + C.z - C.halfZ) / 2, 0.08, (kzF - (C.z - C.halfZ)) / 2)
  sight.addBox(kx1, (kzF + C.z - C.halfZ) / 2, 0.08, (kzF - (C.z - C.halfZ)) / 2)
  const panelBlock: ColliderHandle[] = [col.addBox((midX + kx1) / 2, kzB, (kx1 - midX) / 2, 0.07), sight.addBox((midX + kx1) / 2, kzB, (kx1 - midX) / 2, 0.07)]
  // ---- the hidden booth ----------------------------------------------------------------------------
  const B = CI.booth
  const bx0 = C.x + B.x0
  const bx1 = C.x + B.x1
  const bz0 = C.z + B.z0
  const bz1 = C.z + B.z1
  const boothWood = std(0x4a3220, 0.85)
  const back = new THREE.Mesh(new THREE.BoxGeometry(bx1 - bx0, kH, 0.06), boothWood)
  back.position.set((bx0 + bx1) / 2, kH / 2, bz0 + 0.04)
  const side = new THREE.Mesh(new THREE.BoxGeometry(0.06, kH, bz1 - bz0), boothWood)
  side.position.set(bx0 + 0.04, kH / 2, (bz0 + bz1) / 2)
  const boothRoof = new THREE.Mesh(new THREE.BoxGeometry(bx1 - bx0, 0.1, bz1 - bz0), oakDark)
  boothRoof.position.set((bx0 + bx1) / 2, kH - 0.05, (bz0 + bz1) / 2)
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe2b0 }))
  bulb.position.set((bx0 + bx1) / 2, kH - 0.22, (bz0 + bz1) / 2)
  group.add(back, side, boothRoof, bulb)
  // the telephone: a black wall set, the receiver on its hook, the dial and a coin slot
  const P = B.phone
  const black = std(0x0c0c0e, 0.35, 0.3)
  const phoneBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, 0.16), black)
  phoneBox.position.set(P.x, 1.45, bz0 + 0.14)
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 16).rotateX(Math.PI / 2), std(0xb8b0a0, 0.4, 0.6))
  dial.position.set(P.x, 1.42, bz0 + 0.23)
  const receiver = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.3, 4, 8), black)
  receiver.position.set(P.x + 0.27, 1.5, bz0 + 0.2)
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.015, 0.02), std(0x9a8a5a, 0.4, 0.7))
  slot.position.set(P.x, 1.66, bz0 + 0.23)
  group.add(phoneBox, dial, receiver, slot)
  // the five-coin lock on the booth's west wall
  const S0 = B.socket
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 1.25), std(0x2a2b30, 0.5, 0.7))
  plate.position.set(bx0 + 0.09, 1.35, S0.z)
  group.add(plate)
  const socketMats: THREE.MeshStandardMaterial[] = []
  COIN_IDS.forEach((id, i) => {
    const m = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.4, metalness: 0.8, emissive: new THREE.Color(COIN_COLOURS[id] ?? 0xffffff), emissiveIntensity: 0 })
    socketMats.push(m)
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 14).rotateZ(Math.PI / 2), m)
    s.position.set(bx0 + 0.12, 1.35 + Math.sin(a) * 0.28, S0.z + Math.cos(a) * 0.28)
    group.add(s)
  })
  // ---- the Holy Ray: down through the roof onto the booth, and up out of the church into the sky --------
  const rayMat = glow(0xfff1c8, 0)
  const coreMat = glow(0xffffff, 0)
  const R = CI.ray
  const ray = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.25, H, 20, 1, true), rayMat)
  ray.position.set(R.x, H / 2, R.z)
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, H, 12, 1, true), coreMat)
  core.position.copy(ray.position)
  const holeMat = glow(0xfff6dd, 0)
  const hole = new THREE.Mesh(new THREE.CircleGeometry(1.35, 20).rotateX(Math.PI / 2), holeMat)
  hole.position.set(R.x, H - 0.03, R.z)
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1.4, 20).rotateX(-Math.PI / 2), glow(0xfff0c0, 0))
  pool.position.set(R.x, 0.03, R.z)
  group.add(ray, core, hole, pool)
  // outside: a pillar of light over the church roof that the whole village can see
  const LM = CONFIG.landmarks.church
  const gy = ctx.heightAt(LM.x, LM.z)
  const skyMat = glow(0xfff1c8, 0)
  const sky = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.4, 120, 18, 1, true), skyMat)
  sky.position.set(LM.x - 3.8, gy + 60, LM.z - 9)
  sky.visible = false
  group.add(sky)
  const rayLight = new THREE.PointLight(0xfff0c8, 0, 22, 1.6)
  rayLight.position.set(R.x + 0.6, 4.2, R.z + 2.2)
  group.add(rayLight)
  // ---- the Elemental Sanctuary Ward: a pale shell over the booth and the confessional -----------------
  const wardMat = glow(0x9fd6ff, 0)
  const ward = new THREE.Mesh(new THREE.BoxGeometry(bx1 - bx0 + 0.3, kH + 0.5, kzF - bz0 + 0.5), wardMat)
  ward.position.set((bx0 + bx1) / 2, (kH + 0.5) / 2, (bz0 + kzF) / 2 + 0.2)
  ward.visible = false
  group.add(ward)
  group.traverse(o => {
    o.castShadow = false
    o.receiveShadow = false
  })
  // ---- animation ---------------------------------------------------------------------------------------
  const st = { panel: 0, panelTarget: 0, ray: 0, ward: false, flash: 0, head: -1 }
  const winTmp = new THREE.Color()
  const warm = new THREE.Color(0xfff0d0)
  ctx.animators.push((t, dt) => {
    // the light under the curtain: an unsteady bulb on the far side of the panel
    const n = 0.5 + 0.5 * Math.sin(t * CC.flickerSpeed) * Math.sin(t * CC.flickerSpeed * 0.37 + 1.3)
    const stutter = Math.sin(t * 23.0) > 0.92 ? 0.2 : 1
    const f = Math.max(CC.flickerFloor, n * stutter)
    glowMat.opacity = 0.65 * f * (st.panel > 0.5 ? 0.3 : 1)
    seamMat.opacity = 0.6 * f * (st.panel > 0.5 ? 0 : 1)
    for (const fl of flames) fl.scale.setScalar(0.85 + 0.3 * Math.sin(t * 9 + fl.position.x * 7))
    // the false panel swings open
    if (st.panel !== st.panelTarget) {
      st.panel += Math.sign(st.panelTarget - st.panel) * Math.min(Math.abs(st.panelTarget - st.panel), dt / 1.3)
      const e = st.panel * st.panel * (3 - 2 * st.panel)
      panelPivot.rotation.y = e * 1.7
    }
    // the ray breathes
    const r = st.ray
    const pulse = 0.85 + 0.15 * Math.sin(t * 2.3)
    rayMat.opacity = 0.32 * r * pulse
    coreMat.opacity = 0.55 * r * pulse
    holeMat.opacity = 0.9 * r
    ;(pool.material as THREE.MeshBasicMaterial).opacity = 0.5 * r * pulse
    skyMat.opacity = 0.35 * r * pulse
    sky.visible = r > 0.01
    rayLight.intensity = 26 * r * pulse
    ray.rotation.y += dt * 0.3
    // the ward shimmers, and flares where it is struck
    st.flash = Math.max(0, st.flash - dt * 2.2)
    ward.visible = st.ward || st.flash > 0
    wardMat.opacity = (st.ward ? 0.07 + 0.03 * Math.sin(t * 3.1) : 0) + st.flash * 0.45
    // headlights sweeping the windows, south to north, twice
    if (st.head >= 0) {
      st.head += dt
      const k = (st.head / CC.headlightSeconds) * 2
      windowMats.forEach((m, i) => {
        const pos = (i % CI.windows.length) / (CI.windows.length - 1)
        const along = (k % 1) * 1.6 - 0.3
        const g = Math.exp(-Math.pow((along - pos) * 4, 2)) * Math.min(1, st.head * 2)
        winTmp.copy(winBase).lerp(warm, g)
        m.color.copy(winTmp)
      })
    }
  })
  const parts: ChurchParts = {
    panel: {
      setOpen(o, instant = false) {
        st.panelTarget = o ? 1 : 0
        for (const b of panelBlock) b.active = !o
        if (instant) {
          st.panel = st.panelTarget
          panelPivot.rotation.y = o ? 1.7 : 0
        }
      },
      get opened() {
        return st.panelTarget === 1
      },
    },
    sockets: {
      setFilled(ids) {
        COIN_IDS.forEach((id, i) => {
          socketMats[i]!.emissiveIntensity = ids.includes(id) ? 1.6 : 0
        })
      },
    },
    ray: {
      setLevel(level) {
        st.ray = Math.max(0, Math.min(1, level))
      },
    },
    ward: {
      setOn(on) {
        st.ward = on
      },
      flash() {
        st.flash = 1
      },
    },
    headlights: {
      start() {
        if (st.head < 0) st.head = 0
      },
      stop() {
        st.head = -1
        for (const m of windowMats) m.color.copy(winBase)
      },
      get running() {
        return st.head >= 0
      },
    },
    sight,
    reset() {
      this.panel.setOpen(false, true)
      this.sockets.setFilled([])
      this.ray.setLevel(0)
      this.ward.setOn(false)
      st.flash = 0
      this.headlights.stop()
      rayMat.opacity = coreMat.opacity = holeMat.opacity = skyMat.opacity = 0
      sky.visible = false
      ward.visible = false
      rayLight.intensity = 0
    },
  }
  const m = 0.45
  const zone: Zone = {
    id: 'church',
    colliders: col,
    floorY: 0,
    surface: 'stone',
    clamp: (x, z) => ({ x: Math.max(C.x - C.halfX + m, Math.min(C.x + C.halfX - m, x)), z: Math.max(C.z - C.halfZ + m, Math.min(C.z + C.halfZ - m, z)) }),
  }
  void L
  return {
    group,
    zone,
    parts,
    lights: [
      { x: C.x - 3.6, y: 2.2, z: C.z - 8.6 },
      { x: C.x + 1.5, y: 5.5, z: C.z + 2.0 },
    ],
  }
}
