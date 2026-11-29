import { CONFIG } from '../config/config'
import { STORY } from '../config/story'

/**
 * Phase 5: the third grave from the gate. Elias warned: "Do not open the third grave." Trying to
 * open it springs the trap: a glitch and a sting, the warning "I TOLD YOU." in Creepster, and after
 * a beat Ending 5, SECRET. Pure rules (events are drained by the glue), unit tested.
 */
export type GraveTrapEvent =
  | { type: 'glitch'; shake: number; seconds: number }
  | { type: 'warning'; text: string; seconds: number }
  | { type: 'ending'; id: 'secret' }

const G = CONFIG.graveTrap

export class GraveTrap {
  state: 'idle' | 'sprung' | 'ended' = 'idle'
  private t = 0
  private events: GraveTrapEvent[] = []

  get warning(): string {
    return STORY.acts[3]!.warnings!.thirdGrave
  }

  /** E on the third grave. Returns false if the trap already went off this run. */
  trigger(): boolean {
    if (this.state !== 'idle') return false
    this.state = 'sprung'
    this.t = 0
    this.events.push({ type: 'glitch', shake: G.shakeStrength, seconds: G.shakeSeconds })
    this.events.push({ type: 'warning', text: this.warning, seconds: G.warningSeconds })
    return true
  }

  update(dt: number): void {
    if (this.state !== 'sprung') return
    this.t += dt
    if (this.t >= G.endingDelaySeconds) {
      this.state = 'ended'
      this.events.push({ type: 'ending', id: 'secret' })
    }
  }

  drain(): GraveTrapEvent[] {
    const e = this.events
    this.events = []
    return e
  }

  reset(): void {
    this.state = 'idle'
    this.t = 0
    this.events = []
  }
}

/** Which grave is the third from the entrance gate (gate on the west side, rows run east). */
export function thirdFromGate<T extends { x: number; z: number }>(row: readonly T[], gateX: number): T | null {
  const sorted = [...row].sort((a, b) => Math.abs(a.x - gateX) - Math.abs(b.x - gateX))
  return sorted[2] ?? null
}
