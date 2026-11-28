/**
 * Interactables: anything the player can use with E / gamepad A / the touch E button.
 * Phase 1 only builds the machinery (nearest-in-front selection and the prompt); no interactable is
 * registered yet. Phase 2 registers gates, keys, coins and the chest through `register`.
 */
import { CONFIG } from '../config/config'

export type Interactable = {
  id: string
  x: number
  z: number
  /** Use radius in metres (defaults to CONFIG.interaction.range). */
  radius?: number
  /** Text for the prompt, e.g. STORY.hud.interactPrompt or a locked-gate message. */
  prompt: () => string
  /** Which place it works in: 'world' (default) or a pocket id such as 'cellar'. */
  zone?: string
  /** Hidden or disabled interactables return false. */
  available?: () => boolean
  onUse: () => void
}

export type Facing = { x: number; z: number; fx: number; fz: number }

export class Interactions {
  private readonly list = new Map<string, Interactable>()
  current: Interactable | null = null

  register(item: Interactable): () => void {
    this.list.set(item.id, item)
    return () => this.list.delete(item.id)
  }

  clear(): void {
    this.list.clear()
    this.current = null
  }

  get count(): number {
    return this.list.size
  }

  /** Pick the closest available item that is in range and roughly in front of the player. */
  update(at: Facing, zone = 'world'): Interactable | null {
    let best: Interactable | null = null
    let bestScore = Infinity
    for (const it of this.list.values()) {
      if ((it.zone ?? 'world') !== zone) continue
      if (it.available && !it.available()) continue
      const dx = it.x - at.x
      const dz = it.z - at.z
      const d = Math.hypot(dx, dz)
      if (d > (it.radius ?? CONFIG.interaction.range)) continue
      const dot = d < 0.6 ? 1 : (dx * at.fx + dz * at.fz) / d
      if (dot < CONFIG.interaction.facingDot) continue
      const score = d - dot
      if (score < bestScore) {
        best = it
        bestScore = score
      }
    }
    this.current = best
    return best
  }

  /** Use whatever `update` last selected. Returns true if something happened. */
  use(): boolean {
    const it = this.current
    if (!it) return false
    it.onUse()
    return true
  }

  prompt(): string | null {
    return this.current ? this.current.prompt() : null
  }
}
