import { CONFIG } from '../config/config'

/**
 * Phase 6: the bus-stop kidnap intro as a pure timeline. The renderer (world/stage.ts) and the glue
 * (phase6.ts) read `beat` / `local` and react to the beat events; this file only keeps time, so the
 * whole sequence, fast-forward and skip are unit tested without three.js.
 *
 *   busstop -> signal -> stalk -> lunge -> headlights -> black -> done
 */
export type BeatId = 'busstop' | 'signal' | 'stalk' | 'lunge' | 'headlights' | 'black' | 'done'
export const BEATS: readonly BeatId[] = ['busstop', 'signal', 'stalk', 'lunge', 'headlights', 'black', 'done']
export type CutsceneState = 'idle' | 'running' | 'done'
export type PressResult = 'fast-forward' | 'skip' | 'none'

const C = CONFIG.cutscene
export const beatTime = (b: BeatId): number => C.beats[b]

export class Cutscene {
  state: CutsceneState = 'idle'
  /** Cutscene time (seconds; runs `rate` times faster while fast-forwarding). */
  t = 0
  beat: BeatId | null = null
  rate = 1
  skipped = false
  /** Every beat entered this run, in order (tests / walkthroughs). */
  readonly history: BeatId[] = []
  private doneAt = beatTime('done')

  /** Begin at the bus stop. Returns the first beat. */
  start(): BeatId[] {
    this.reset()
    this.state = 'running'
    return this.enter('busstop')
  }
  get running(): boolean {
    return this.state === 'running'
  }
  get done(): boolean {
    return this.state === 'done'
  }
  get fastForwarding(): boolean {
    return this.running && this.rate > 1
  }
  /** Seconds since the current beat began (cutscene time). */
  get local(): number {
    return this.beat ? Math.max(0, this.t - beatTime(this.beat)) : 0
  }
  /** Length of the current beat (cutscene time). */
  get beatLength(): number {
    if (!this.beat) return 0
    const i = BEATS.indexOf(this.beat)
    const next = BEATS[i + 1]
    return next ? beatTime(next) - beatTime(this.beat) : 0
  }
  /** 0..1 through the whole sequence. */
  get progress(): number {
    return Math.min(1, this.t / this.doneAt)
  }
  /**
   * Advance by `dt` real seconds. Returns the beats entered during this step, in order (several at
   * once at high rates); 'done' is last.
   */
  update(dt: number): BeatId[] {
    if (!this.running || !(dt > 0)) return []
    this.t += dt * this.rate
    const out: BeatId[] = []
    const from = this.beat ? BEATS.indexOf(this.beat) + 1 : 0
    for (let i = from; i < BEATS.length; i++) {
      const b = BEATS[i]!
      const at = b === 'done' ? this.doneAt : beatTime(b)
      if (this.t + 1e-9 < at) break
      out.push(...this.enter(b))
    }
    return out
  }
  /**
   * Space / Enter / E / click: the first press fast-forwards, the next one skips straight to black.
   */
  press(): PressResult {
    if (!this.running) return 'none'
    if (this.rate === 1 && this.t < beatTime('black')) {
      this.rate = C.fastForwardRate
      return 'fast-forward'
    }
    this.skip()
    return 'skip'
  }
  /**
   * Cut straight to black (no beats in between fire, so no stings or roars play); 'done' follows
   * `skipBlackSeconds` later. Returns the beats entered ('black' if it had not been reached).
   */
  skip(): BeatId[] {
    if (!this.running) return []
    this.skipped = true
    this.rate = 1
    const out: BeatId[] = []
    if (this.t < beatTime('black')) {
      this.t = beatTime('black')
      out.push(...this.enter('black'))
    }
    this.doneAt = Math.min(this.doneAt, this.t + C.skipBlackSeconds)
    return out
  }
  /** Finish immediately (tests, skipToPlaying). */
  finish(): BeatId[] {
    if (!this.running) return []
    const out = this.skip()
    this.t = this.doneAt
    out.push(...this.enter('done'))
    return out
  }
  reset(): void {
    this.state = 'idle'
    this.t = 0
    this.beat = null
    this.rate = 1
    this.skipped = false
    this.history.length = 0
    this.doneAt = beatTime('done')
  }
  private enter(b: BeatId): BeatId[] {
    if (this.beat === b) return []
    this.beat = b
    this.history.push(b)
    if (b === 'done') {
      this.state = 'done'
      this.rate = 1
    }
    return [b]
  }
}
