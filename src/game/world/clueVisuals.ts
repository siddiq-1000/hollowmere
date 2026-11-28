import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import { STORY } from '../../config/story'
import { mulberry32 } from '../../core/util'
import { HOUSE } from './floors'
import { bridge, church, fountain, fountainSpots, house, lake } from './layout'
import type { BuildCtx } from './kit'
import type { ClueVisual } from './rig'
import { bridgeSpec, deckHeight, heightAt } from './terrain'

/**
 * Visuals of every environmental clue. Each one has a "dirty" state (covered by mud, soot, dust, or
 * broken) and a "restored" state, and animates between them over CONFIG.quest.fadeSeconds when the
 * matching Elemental Coin is used nearby. All textures are drawn on canvases: no image files.
 */
const FONT = "'Special Elite', 'Courier New', monospace"

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** Blotchy translucent cover (mud, soot, dust). */
function blotchTex(base: string, spots: string[], seed: number, alphaEdge = true): THREE.CanvasTexture {
  const rnd = mulberry32(seed)
  return canvasTex(256, 256, g => {
    g.fillStyle = base
    g.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 90; i++) {
      g.fillStyle = spots[Math.floor(rnd() * spots.length)]!
      g.globalAlpha = 0.25 + rnd() * 0.5
      g.beginPath()
      g.ellipse(rnd() * 256, rnd() * 256, 8 + rnd() * 34, 6 + rnd() * 22, rnd() * 3, 0, Math.PI * 2)
      g.fill()
    }
    g.globalAlpha = 1
    if (alphaEdge) {
      // soft edge so the cover looks like a smear rather than a rectangle
      const grad = g.createRadialGradient(128, 128, 60, 128, 128, 128)
      grad.addColorStop(0, 'rgba(0,0,0,0)')
      grad.addColorStop(1, 'rgba(0,0,0,1)')
      g.globalCompositeOperation = 'destination-out'
      g.fillStyle = grad
      g.fillRect(0, 0, 256, 256)
      g.globalCompositeOperation = 'source-over'
    }
  })
}

function flatPlane(w: number, d: number, mat: THREE.Material, order = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat)
  m.renderOrder = order
  m.receiveShadow = false
  return m
}

const decalMat = (map: THREE.Texture, opacity = 1, extra: Partial<THREE.MeshBasicMaterialParameters> = {}): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, ...extra })

/** Builds a ClueVisual that eases `k` between 0 (dirty) and 1 (restored). */
function makeClue(x: number, y: number, z: number, apply: (k: number, t: number) => void): ClueVisual & { k: number } {
  let target = 0
  const v = {
    k: 0,
    x,
    y,
    z,
    setRestored(restored: boolean, instant = false) {
      target = restored ? 1 : 0
      if (instant) v.k = target
      apply(v.k, 0)
    },
    update(dt: number, t: number) {
      if (v.k !== target) {
        const step = dt / Math.max(0.1, CONFIG.quest.fadeSeconds)
        v.k = v.k < target ? Math.min(target, v.k + step) : Math.max(target, v.k - step)
      }
      apply(v.k, t)
    },
  }
  apply(0, 0)
  return v
}

/** An arrow, as a path in a 0..1 box pointing right (+x). */
function arrowPath(g: CanvasRenderingContext2D, w: number, h: number): void {
  const cy = h / 2
  g.beginPath()
  g.moveTo(w * 0.1, cy - h * 0.08)
  g.lineTo(w * 0.62, cy - h * 0.08)
  g.lineTo(w * 0.62, cy - h * 0.26)
  g.lineTo(w * 0.92, cy)
  g.lineTo(w * 0.62, cy + h * 0.26)
  g.lineTo(w * 0.62, cy + h * 0.08)
  g.lineTo(w * 0.1, cy + h * 0.08)
  g.closePath()
}

export function buildClueVisuals(ctx: BuildCtx): THREE.Group {
  const out = new THREE.Group()
  out.name = 'clues'
  const rig = ctx.rig
  const Q = CONFIG.quest

  // ---- 1. shore markings (Still Water washes the mud off) ---------------------------------------
  {
    const p = lake.shoreClue
    const y = heightAt(p.x, p.z) + 0.03
    const toward = Math.atan2(-(bridge.gate.z - p.z), bridge.gate.x - p.x) // mesh yaw so local +x faces the bridge
    const glyph = canvasTex(512, 256, g => {
      g.clearRect(0, 0, 512, 256)
      g.strokeStyle = '#cfe6ee'
      g.lineWidth = 7
      g.lineCap = 'round'
      // four claw gouges
      for (let i = 0; i < 4; i++) {
        g.beginPath()
        g.moveTo(40, 60 + i * 20)
        g.bezierCurveTo(120, 50 + i * 20, 160, 80 + i * 20, 230, 66 + i * 20)
        g.stroke()
      }
      // a wavering arrow towards the bridge
      g.lineWidth = 9
      g.beginPath()
      g.moveTo(250, 130)
      g.bezierCurveTo(320, 100, 380, 160, 450, 128)
      g.moveTo(450, 128)
      g.lineTo(412, 100)
      g.moveTo(450, 128)
      g.lineTo(414, 160)
      g.stroke()
      // tally marks
      g.lineWidth = 6
      for (let i = 0; i < 5; i++) {
        g.beginPath()
        g.moveTo(60 + i * 24, 180)
        g.lineTo(66 + i * 24, 232)
        g.stroke()
      }
    })
    const glyphMat = decalMat(glyph, 0.0, { color: 0x9fb4bd })
    const glyphMesh = flatPlane(3.6, 1.8, glyphMat, 1)
    const mud = decalMat(blotchTex('#2c2218', ['#3b2e20', '#1e1710', '#46372a', '#241b12'], 11), 1)
    const mudMesh = flatPlane(4.4, 2.6, mud, 2)
    const g = new THREE.Group()
    g.add(glyphMesh, mudMesh)
    mudMesh.position.y = 0.012
    g.position.set(p.x, y, p.z)
    g.rotation.y = toward
    out.add(g)
    rig.clues.shore_markings = makeClue(p.x, y, p.z, k => {
      mud.opacity = 1 - k
      mudMesh.visible = k < 0.995
      glyphMat.opacity = 0.18 + 0.82 * k
      glyphMat.color.setHex(k > 0.5 ? 0xcfe9f2 : 0x8fa3ab)
    })
  }

  // ---- slab builder shared by the bridge and the fountain (Ash & Stone mends it) --------------
  const makeSlab = (parent: THREE.Object3D, tilt: number, kind: 'runes' | 'crack'): ((k: number, t: number) => void) => {
    const w = 1.7
    const d = 1.0
    const glyph = canvasTex(512, 300, g => {
      g.fillStyle = '#4b4d53'
      g.fillRect(0, 0, 512, 300)
      const rnd = mulberry32(kind === 'runes' ? 5 : 9)
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = `rgba(${20 + rnd() * 50},${20 + rnd() * 50},${25 + rnd() * 55},0.35)`
        g.fillRect(rnd() * 512, rnd() * 300, 3, 3)
      }
      g.strokeStyle = '#d6ecff'
      g.fillStyle = '#d6ecff'
      g.lineWidth = 8
      g.lineCap = 'round'
      // a border and runic ticks
      g.strokeRect(14, 14, 484, 272)
      for (let i = 0; i < 9; i++) {
        const x = 40 + i * 52
        g.beginPath()
        g.moveTo(x, 36)
        g.lineTo(x + 14, 72)
        g.lineTo(x - 6, 92)
        g.stroke()
        g.beginPath()
        g.moveTo(x, 264)
        g.lineTo(x + 14, 226)
        g.lineTo(x - 6, 208)
        g.stroke()
      }
      g.save()
      g.translate(70, 60)
      arrowPath(g, 380, 180)
      g.fill()
      g.restore()
    })
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x4c4e54, roughness: 0.95 })
    const halves: THREE.Group[] = []
    const glow: THREE.MeshBasicMaterial[] = []
    for (const side of [-1, 1]) {
      const tex = glyph.clone()
      tex.needsUpdate = true
      tex.repeat.set(0.5, 1)
      tex.offset.set(side < 0 ? 0 : 0.5, 0)
      const half = new THREE.Group()
      const body = new THREE.Mesh(new THREE.BoxGeometry(w / 2, 0.14, d), bodyMat)
      body.position.set(0, 0.07, 0)
      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(w / 2, d).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: tex, color: 0x6b6f77, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      )
      top.position.y = 0.145
      glow.push(top.material as THREE.MeshBasicMaterial)
      half.add(body, top)
      half.position.x = side * (w / 4)
      parent.add(half)
      halves.push(half)
    }
    parent.rotation.x = tilt
    return (k, t) => {
      const e = k * k * (3 - 2 * k)
      const gap = (1 - e) * 0.62
      halves[0]!.position.x = -w / 4 - gap / 2
      halves[1]!.position.x = w / 4 + gap / 2
      halves[0]!.position.z = (1 - e) * 0.32
      halves[1]!.position.z = -(1 - e) * 0.18
      halves[0]!.rotation.y = (1 - e) * 0.16
      halves[1]!.rotation.y = -(1 - e) * 0.1
      halves[0]!.rotation.z = (1 - e) * 0.05
      const lit = k > 0.98 ? 0.8 + 0.2 * Math.sin(t * 2.2) : e
      for (const m of glow) m.color.setRGB(0.42 + 0.58 * lit, 0.44 + 0.62 * lit, 0.47 + 0.7 * lit)
    }
  }

  // ---- 2. bridge runes on the deck ------------------------------------------------------------
  {
    const s = bridge.runes
    const bg = new THREE.Group()
    bg.position.set(bridgeSpec.cx, 0, bridgeSpec.cz)
    bg.rotation.y = -bridgeSpec.angle
    // deck coordinates of the slab
    const ds = (bridge.runes.x - bridgeSpec.cx) * bridgeSpec.ax + (bridge.runes.z - bridgeSpec.cz) * bridgeSpec.az
    const dl = -(bridge.runes.x - bridgeSpec.cx) * bridgeSpec.az + (bridge.runes.z - bridgeSpec.cz) * bridgeSpec.ax
    const slope = Math.atan2(deckHeight(ds + 0.5) - deckHeight(ds - 0.5), 1)
    const slab = new THREE.Group()
    slab.position.set(ds, deckHeight(ds) + 0.01, dl)
    const apply = makeSlab(slab, 0, 'runes')
    slab.rotation.z = slope // follow the hump of the deck
    bg.add(slab)
    out.add(bg)
    rig.clues.bridge_runes = makeClue(s.x, deckHeight(ds), s.z, apply)
  }

  // ---- 3. fountain slab ---------------------------------------------------------------------------
  {
    const p = fountainSpots.slab
    const y = heightAt(p.x, p.z) + 0.04
    const g = new THREE.Group()
    g.position.set(p.x, y, p.z)
    // the arrow points along local +x: towards the graveyard
    g.rotation.y = -Math.atan2(Math.sin(fountain.graveAngle), Math.cos(fountain.graveAngle))
    const inner = new THREE.Group()
    g.add(inner)
    const apply = makeSlab(inner, 0, 'crack')
    out.add(g)
    rig.clues.fountain_slab = makeClue(p.x, y, p.z, apply)
  }

  // ---- 4. Elias's arrow, under soot (Ember burns it off) -------------------------------------
  {
    const p = fountainSpots.arrow
    const y = heightAt(p.x, p.z) + 0.05
    const g = new THREE.Group()
    g.position.set(p.x, y, p.z)
    g.rotation.y = -fountain.houseAngle
    const plate = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 1.0), new THREE.MeshStandardMaterial({ color: 0x4a4c52, roughness: 1 }))
    plate.position.y = 0.05
    const carve = canvasTex(512, 300, gc => {
      gc.fillStyle = '#0b0b0d'
      gc.fillRect(0, 0, 512, 300)
      gc.fillStyle = '#d9a064'
      gc.translate(40, 40)
      arrowPath(gc, 430, 220)
      gc.fill()
      gc.fillStyle = '#0b0b0d'
      gc.font = `32px ${FONT}`
      gc.fillText('E.C.', 330, 215)
    })
    const carveMat = new THREE.MeshBasicMaterial({ map: carve, color: 0x555555, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    const carveMesh = flatPlane(1.5, 0.88, carveMat, 1)
    carveMesh.position.y = 0.106
    const soot = decalMat(blotchTex('#050403', ['#0d0b09', '#17120e', '#000000'], 21, false), 0.98)
    const sootMesh = flatPlane(1.7, 1.0, soot, 2)
    sootMesh.position.y = 0.112
    const embers = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff7a24, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
    embers.position.y = 0.118
    g.add(plate, carveMesh, sootMesh, embers)
    out.add(g)
    rig.clues.fountain_arrow = makeClue(p.x, y, p.z, (k, t) => {
      soot.opacity = 0.98 * (1 - k)
      sootMesh.visible = k < 0.995
      const burn = Math.sin(Math.PI * Math.min(1, k)) // glow peaks mid-burn
      ;(embers.material as THREE.MeshBasicMaterial).opacity = 0.55 * burn * (0.8 + 0.2 * Math.sin(t * 17))
      const c = 0.33 + 0.67 * k
      carveMat.color.setRGB(c, c * (0.85 + 0.15 * (1 - k)), c * (0.7 + 0.3 * (1 - k)))
    })
  }

  // ---- 5. the torn page on the floor (Whispering Wind blows the dust away) -------------------------
  {
    const p = house.page
    const y = HOUSE.floorY + 0.035
    const full: string = STORY.acts[2]!.tornPageText ?? ""
    const words = full.split(' ')
    const draw = (partial: boolean) =>
      canvasTex(256, 340, g => {
        g.fillStyle = '#d8c9a2'
        // torn outline
        g.beginPath()
        g.moveTo(10, 14)
        for (let i = 0; i < 10; i++) g.lineTo(10 + i * 24 + (i % 2) * 6, 8 + ((i * 7) % 11))
        g.lineTo(246, 30)
        g.lineTo(240, 330)
        for (let i = 0; i < 9; i++) g.lineTo(240 - i * 26, 326 + ((i * 5) % 12))
        g.lineTo(14, 300)
        g.closePath()
        g.fill()
        g.fillStyle = 'rgba(70,50,20,0.25)'
        for (let i = 0; i < 18; i++) g.fillRect(((i * 53) % 220) + 10, ((i * 37) % 300) + 10, 18 + (i % 4) * 10, 14)
        g.fillStyle = '#1b130a'
        g.font = `22px ${FONT}`
        // wrap
        let line = ''
        let ly = 60
        const lines: string[] = []
        for (const w of words) {
          if ((line + ' ' + w).length > 15) {
            lines.push(line.trim())
            line = w
          } else line += ' ' + w
        }
        lines.push(line.trim())
        lines.forEach((ln, i) => {
          const show = partial ? (i === 0 ? ln.slice(0, 6) + '...' : i === 2 ? '...' + ln.slice(-3) : '') : ln
          g.fillText(show, 24, ly + i * 34)
        })
        if (!partial) {
          g.strokeStyle = '#3a1608'
          g.lineWidth = 3
          g.strokeRect(14, 40, 224, lines.length * 34 + 16)
        }
      })
    const partialTex = draw(true)
    const fullTex = draw(false)
    const mat = new THREE.MeshBasicMaterial({ map: partialTex, color: 0x9a8f78, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    const page = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.82).rotateX(-Math.PI / 2), mat)
    page.rotation.y = 0.5
    const dust = decalMat(blotchTex('#6c6862', ['#7a756d', '#58544e', '#827c72'], 31, true), 0.92)
    const dustMesh = flatPlane(0.95, 1.2, dust, 3)
    dustMesh.rotation.y = 0.5
    dustMesh.position.y = 0.006
    const g = new THREE.Group()
    g.position.set(p.x, y, p.z)
    g.add(page, dustMesh)
    out.add(g)
    rig.clues.house_page = makeClue(p.x, y, p.z, k => {
      if (k > 0.45 && mat.map !== fullTex) {
        mat.map = fullTex
        mat.needsUpdate = true
      }
      if (k < 0.45 && mat.map !== partialTex) {
        mat.map = partialTex
        mat.needsUpdate = true
      }
      mat.color.setScalar(0.6 + 0.4 * k)
      dust.opacity = 0.92 * (1 - k)
      dustMesh.visible = k < 0.995
    })
  }

  // ---- 6. the hidden seam on the back wall of the middle room ---------------------------------
  {
    const p = house.seam
    const wallZ = HOUSE.z - HOUSE.halfD + HOUSE.wall + 0.012
    const y = HOUSE.floorY + 1.25
    const tex = canvasTex(256, 512, g => {
      g.clearRect(0, 0, 256, 512)
      g.strokeStyle = '#e9d9b8'
      g.lineWidth = 6
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(40, 500)
      g.lineTo(40, 150)
      g.quadraticCurveTo(128, 20, 216, 150)
      g.lineTo(216, 500)
      g.stroke()
      g.lineWidth = 4
      g.beginPath()
      g.moveTo(128, 70)
      g.lineTo(128, 500)
      g.stroke()
      g.beginPath()
      g.arc(160, 300, 8, 0, Math.PI * 2)
      g.stroke()
      g.beginPath()
      g.moveTo(128, 180)
      g.lineTo(128, 240)
      g.moveTo(108, 205)
      g.lineTo(148, 205)
      g.stroke()
    })
    const mat = decalMat(tex, 0)
    const seam = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.3), mat)
    seam.position.set(p.x, y, wallZ)
    seam.renderOrder = 1
    const dust = decalMat(blotchTex('#6b6966', ['#77736d', '#5c5853'], 41, true), 0.95)
    const dustMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.8), dust)
    dustMesh.position.set(p.x, y, wallZ + 0.004)
    dustMesh.renderOrder = 2
    out.add(seam, dustMesh)
    rig.clues.house_seam = makeClue(p.x, y, p.z, (k, t) => {
      mat.opacity = 0.04 + 0.9 * k * (k > 0.98 ? 0.75 + 0.25 * Math.sin(t * 1.7) : 1)
      dust.opacity = 0.95 * (1 - k)
      dustMesh.visible = k < 0.995
    })
  }

  // ---- 7. the resonance at the church gate (Hollow Iron) -----------------------------------------------
  {
    const p = church.gate
    const y = heightAt(p.x, p.z) + 0.06
    const rings = new THREE.Group()
    const mats: THREE.MeshBasicMaterial[] = []
    for (let i = 0; i < 3; i++) {
      const m = new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
      mats.push(m)
      const r = new THREE.Mesh(new THREE.RingGeometry(0.9 + i * 0.7, 0.96 + i * 0.7, 48).rotateX(-Math.PI / 2), m)
      rings.add(r)
    }
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.5, 5, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    )
    beam.position.y = 2.5
    rings.add(beam)
    rings.position.set(p.x, y, p.z)
    out.add(rings)
    rig.clues.church_resonance = makeClue(p.x, y, p.z, (k, t) => {
      mats.forEach((m, i) => {
        m.opacity = k * (0.25 + 0.3 * Math.sin(t * 1.6 - i * 0.9) ** 2)
      })
      ;(beam.material as THREE.MeshBasicMaterial).opacity = k * 0.07 * (1 + Math.sin(t * 1.3))
      rings.visible = k > 0.001
    })
  }
  void Q
  return out
}
