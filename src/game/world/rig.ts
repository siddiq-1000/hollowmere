import * as THREE from 'three'
import type { Gate } from './gates'

/**
 * The shared registry between the world builders and the quest logic. Builders put gates, pickups
 * and clue visuals into the rig; `Quest` reads them and wires interactions, HUD and powers.
 * Nothing in here knows about keys, coins or story text.
 */
export type PickupKind = 'key' | 'coin' | 'gold' | 'bottle'

export type Pickup = {
  id: string
  kind: PickupKind
  /** Key id, elemental coin id, 'gold' or 'bottle'. */
  item: string
  x: number
  z: number
  y: number
  radius?: number
  /** Where it can be taken: 'world' or a pocket id. */
  zone: string
  group: THREE.Object3D
  /** The prompt shown, "Press E ..." text without the Press E. */
  prompt: string
  /** Hidden until this returns true (the chain key only after the boat is hauled in). */
  when?: () => boolean
  taken: boolean
}

/** A clue's visible state: dirty (cover on) or restored (cover off, glyph clear). */
export type ClueVisual = {
  /** Called every frame with the clock; `restored` animates 0..1. */
  setRestored(restored: boolean, instant?: boolean): void
  update(dt: number, t: number): void
  /** World position for beacons. */
  x: number
  z: number
  y: number
}

export type Rig = {
  /** World-space parent of every pickup mesh; the world adds it to the scene. */
  root: THREE.Group
  gates: Record<string, Gate>
  pickups: Pickup[]
  clues: Record<string, ClueVisual>
  /** Free-form handles that the quest layer needs (lake haul, chest, bells, hatch...). */
  parts: Record<string, any>
  addPickup(p: Omit<Pickup, 'taken' | 'zone'> & { zone?: string }): Pickup
  update(dt: number, t: number): void
}

const sharedGlint = (() => {
  let tex: THREE.CanvasTexture | null = null
  return () => {
    if (tex) return tex
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.18, 'rgba(255,240,200,0.7)')
    grad.addColorStop(1, 'rgba(255,230,180,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 64, 64)
    // thin cross flare
    g.fillStyle = 'rgba(255,255,255,0.55)'
    g.fillRect(31, 6, 2, 52)
    g.fillRect(6, 31, 52, 2)
    tex = new THREE.CanvasTexture(c)
    return tex
  }
})()

export function makeGlint(color = 0xffe7a8, size = 0.7): THREE.Sprite {
  const m = new THREE.SpriteMaterial({ map: sharedGlint(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 })
  const s = new THREE.Sprite(m)
  s.scale.setScalar(size)
  return s
}

export function createRig(): Rig {
  const pickups: Pickup[] = []
  const root = new THREE.Group()
  root.name = 'pickups'
  return {
    root,
    gates: {},
    pickups,
    clues: {},
    parts: {},
    addPickup(p) {
      const full: Pickup = { zone: 'world', ...p, taken: false }
      full.group.position.set(p.x, p.y, p.z)
      root.add(full.group)
      pickups.push(full)
      return full
    },
    update(dt, t) {
      for (const p of pickups) {
        const show = !p.taken && (!p.when || p.when())
        p.group.visible = show
        if (!show) continue
        p.group.position.y = p.y + Math.sin(t * 1.7 + p.x) * 0.035
        p.group.rotation.y += dt * 0.9
        const glint = p.group.userData.glint as THREE.Sprite | undefined
        if (glint) glint.material.opacity = 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(t * 3.1 + p.z * 3))
      }
      for (const c of Object.values(this.clues)) c.update(dt, t)
    },
  }
}
