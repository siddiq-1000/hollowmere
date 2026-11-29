import { CONFIG } from '../config/config'
import { hideSpotById, hideSpots, pocketSpot, type HideKind, type HideSpotDef } from './world/layout'

/**
 * HIDING — the pure rules. Where you can hide, what you give away while you are in there, and how
 * likely a hunter who looks into your cover is to find you. The scene, the camera and the sound
 * live in `stealth.ts`; everything here can be unit tested without a browser.
 *
 *  - E (or A / the touch button) enters cover and leaves it again;
 *  - while hidden you cannot be seen, only heard: breathing or creaking every few seconds, which a
 *    hunter within `tellRadius` hears (Whispering Wind silences it);
 *  - sliding into cover while a hunter is on your heels is witnessed: he will find you;
 *  - the sealed rooms (the hollow under the arch, the crypt, the cellar) also hide you, but you walk
 *    about inside them, so they are not "spots" you enter with a key.
 */
const S = CONFIG.stealth

export type TellKind = 'breath' | 'creak'

export type HideEvent =
  | { type: 'enter'; spot: HideSpotDef; witnessed: boolean }
  | { type: 'exit'; spot: HideSpotDef }
  | { type: 'tell'; kind: TellKind; radius: number }

export class Hiding {
  /** The cover you are in, or null. */
  spotId: string | null = null
  /** A hunter saw you slip in. */
  witnessed = false
  /** Seconds since you went in. */
  time = 0
  private tellIn = 0
  private entryNoise = 0
  private entryLeft = 0
  private events: HideEvent[] = []

  constructor(private readonly rng: () => number = Math.random) {}

  get hidden(): boolean {
    return this.spotId !== null
  }
  get spot(): HideSpotDef | null {
    return this.spotId ? (hideSpotById(this.spotId) ?? null) : null
  }
  /** What kind of cover this is ('reeds', 'bed', ...), or null. */
  get kind(): HideKind | null {
    return this.spot?.kind ?? null
  }

  /** Take cover. `witnessed`: a hunter is chasing you and close enough to see where you went. `splash`: the spot is in water. */
  enter(id: string, witnessed = false, quietWater = false): boolean {
    const spot = hideSpotById(id)
    if (!spot || spot.zone === null || this.hidden) return false
    this.spotId = id
    this.witnessed = witnessed
    this.time = 0
    this.tellIn = this.nextTell()
    if (spot.kind === 'reeds' || spot.kind === 'boat') {
      // wading into reeds or climbing into a boat is loud; the Coin of Still Water dampens it
      this.entryNoise = S.waterEntryNoise * (quietWater ? CONFIG.powers.waterNoiseScale : 1)
      this.entryLeft = 1.4
    } else {
      this.entryNoise = 0
      this.entryLeft = 0
    }
    this.events.push({ type: 'enter', spot, witnessed })
    return true
  }

  exit(): HideSpotDef | null {
    const spot = this.spot
    if (!spot) return null
    this.spotId = null
    this.witnessed = false
    this.time = 0
    this.entryNoise = 0
    this.entryLeft = 0
    this.events.push({ type: 'exit', spot })
    return spot
  }

  reset(): void {
    this.spotId = null
    this.witnessed = false
    this.time = 0
    this.tellIn = 0
    this.entryNoise = 0
    this.entryLeft = 0
    this.events = []
  }

  private nextTell(): number {
    return S.tellMinSeconds + this.rng() * (S.tellMaxSeconds - S.tellMinSeconds)
  }

  /** The sound you are making right now, as a hearing radius (0 = silent). */
  get noise(): number {
    return this.entryLeft > 0 ? this.entryNoise : 0
  }

  /**
   * Advance the clock. A tell (breath, or a creak from a bed or wardrobe) comes every few seconds
   * and carries `tellRadius`; Whispering Wind (`airActive`) swallows it completely.
   */
  update(dt: number, airActive: boolean): void {
    if (!this.hidden) return
    this.time += dt
    if (this.entryLeft > 0) this.entryLeft = Math.max(0, this.entryLeft - dt)
    this.tellIn -= dt
    if (this.tellIn > 0) return
    this.tellIn = this.nextTell()
    if (airActive) return
    const k = this.kind
    this.events.push({ type: 'tell', kind: k === 'bed' || k === 'wardrobe' || k === 'confessional' || k === 'pew' || k === 'tower' ? 'creak' : 'breath', radius: S.tellRadius })
  }

  /** The radius at which a tell is audible this instant (a short window after the tell event). */
  drain(): HideEvent[] {
    const e = this.events
    this.events = []
    return e
  }

  /** Chance that a hunter who searches this spot finds you. */
  exposure(spotId: string, airActive: boolean): number {
    const base = (S.exposure as Record<string, number>)[spotId] ?? (CONFIG.church.exposure as Record<string, number>)[spotId] ?? 0.3
    return Math.min(1, base * (airActive ? S.airExposureScale : 1))
  }

  /** Does a hunter who looked into `spotId` find you? `roll` is a 0..1 random number. */
  discovered(spotId: string, airActive: boolean, roll: number = this.rng()): boolean {
    if (this.spotId !== spotId) return false
    if (this.witnessed) return true
    return roll < this.exposure(spotId, airActive)
  }
}

/** The spot id a pocket room shelters you as (hollow, crypt, cellar), if any. */
export const spotOfPocket = (zoneId: string | null | undefined): string | null => (zoneId ? (pocketSpot[zoneId] ?? null) : null)

/** The spots you can enter with E. */
export const enterableSpots = (): HideSpotDef[] => hideSpots.filter(h => h.zone !== null)
