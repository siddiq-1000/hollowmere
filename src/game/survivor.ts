import { CONFIG } from '../config/config'

/**
 * Phase 6: who the player is. The survivor is chosen on the selection screen after "Click to begin"
 * and drives the preview model, the bus-stop cutscene and the synthesised voice. Pure (no three.js,
 * no DOM), unit tested.
 */
export type Gender = 'male' | 'female'
export const GENDERS: readonly Gender[] = ['male', 'female']

export function isGender(v: unknown): v is Gender {
  return v === 'male' || v === 'female'
}

/** Minimal storage (localStorage or a test double). */
export interface SurvivorStorage {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
}

const DEFAULT: Gender = isGender(CONFIG.survivor.defaultGender) ? CONFIG.survivor.defaultGender : 'male'

/**
 * Selection-screen state: which card is highlighted, and the survivor chosen for this run.
 * `chosen` is null until the player confirms; Retry keeps it, "Change survivor" re-offers the screen.
 * The last confirmed choice is remembered (highlighted first next time), never forced.
 */
export class SurvivorChoice {
  highlighted: Gender = DEFAULT
  chosen: Gender | null = null
  /** How many times a survivor has been confirmed this session (tests / debug). */
  confirms = 0

  constructor(private readonly storage: SurvivorStorage | null = null) {
    try {
      const v = storage?.getItem(CONFIG.survivor.storageKey)
      if (isGender(v)) this.highlighted = v
    } catch {
      /* storage may be blocked */
    }
  }
  /** The survivor in play (the highlighted card until one is confirmed). */
  get gender(): Gender {
    return this.chosen ?? this.highlighted
  }
  highlight(g: Gender): boolean {
    if (!isGender(g) || g === this.highlighted) return false
    this.highlighted = g
    return true
  }
  /** Left / right on the selection screen (male is on the left, female on the right). */
  move(dir: -1 | 1): Gender {
    this.highlight(dir < 0 ? 'male' : 'female')
    return this.highlighted
  }
  toggle(): Gender {
    this.highlight(this.highlighted === 'male' ? 'female' : 'male')
    return this.highlighted
  }
  /** Confirm a survivor (default: the highlighted one). Invalid input falls back to the highlight. */
  choose(g: Gender = this.highlighted): Gender {
    const pick = isGender(g) ? g : this.highlighted
    this.highlighted = pick
    this.chosen = pick
    this.confirms++
    try {
      this.storage?.setItem(CONFIG.survivor.storageKey, pick)
    } catch {
      /* ignore */
    }
    return pick
  }
  /** Back to "nobody chosen" (the selection screen is about to be re-offered). */
  reset(): void {
    this.chosen = null
  }
}
