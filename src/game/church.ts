import { CONFIG } from '../config/config'
import type { MonsterKind, Waypoint } from './monster'
import { COIN_IDS } from './puzzles'
import { churchInterior } from './world/layout'
/**
 * CHURCH — the Phase 4 rules, pure and unit tested (no three.js, no DOM, no audio).
 *
 *  - The Bell Key opens the church doors; stepping inside puts you in the church pocket.
 *  - The confessional's false back panel hides the wooden phone booth ("The Confessor's door has
 *    two sides"). Press E on it from the penitent's side to reveal the booth.
 *  - The booth's lock takes the five Elemental Coins. With all five slotted the Holy Ray charges
 *    (CONFIG.holyRay.chargeDurationSeconds) and then pierces the roof: the Elemental Sanctuary Ward
 *    shields whoever stands inside the booth (CONFIG.call.boothShieldActiveDuringCall).
 *  - The ray draws the village's monsters: they come through the doors ONE BY ONE, a new one
 *    CONFIG.holyRay.waveIntervalSeconds after the last has gone, each faster and striking the ward
 *    more often than the one before.
 *  - The dial costs CONFIG.coins.costPerCallAttempt gold per attempt. FAMILY always answers
 *    (CONFIG.call.familyAnswerChance) and arrives after familyArrivalSeconds; FRIEND answers 65% of
 *    the time and arrives sooner (friendArrivalSeconds), but the voice is not always theirs.
 *  - Endings: RESCUED (the call connects and you live until the headlights come), RESCUED, BUT NOT
 *    ALONE (the wrong voice answered, or you stepped out of the ward while the line was open) and
 *    BAD CALL (no gold left to dial, or the last call went unanswered).
 */
const HR = CONFIG.holyRay
const CALL = CONFIG.call
const CH = CONFIG.church

export type DialChoice = 'family' | 'friend'
export type ChurchEndingId = 'rescued' | 'rescuedNotAlone' | 'badCall'
export type RayState = 'dormant' | 'charging' | 'active'
export type CallPhase = 'idle' | 'dialing' | 'connected' | 'arrived'
export type ChurchEvent =
  | { type: 'rayCharging' }
  | { type: 'rayActive' }
  | { type: 'wave'; wave: ChurchWave }
  | { type: 'answered'; choice: DialChoice; tainted: boolean; arrivalSeconds: number }
  | { type: 'noAnswer'; goldLeft: number }
  | { type: 'breach' }
  | { type: 'arrived'; ending: ChurchEndingId }
  | { type: 'ending'; id: ChurchEndingId }
export type DialResult = 'dialing' | 'noRay' | 'busy' | 'noGold' | 'over'
export type SocketResult = { added: string[]; filled: number; complete: boolean }
/** Anything that holds the player's gold (Progress in the game, a stub in the tests). */
export type GoldPurse = { readonly gold: number; spendGold(n: number): boolean }

// ---- waves ---------------------------------------------------------------------------------------
export type ChurchWave = {
  /** 1-based: the n-th monster through the doors. */
  n: number
  kind: MonsterKind
  /** Multiplies the monster's walking speed on its way to the booth. */
  speedScale: number
  /** How many times it strikes the ward before it gives up and leaves. */
  strikes: number
  /** From the doors up the aisle to the booth, striking it at the end. */
  route: Waypoint[]
}
/** The n-th church wave: who comes, how fast, how many blows (pure, deterministic). */
export function churchWave(n: number): ChurchWave {
  const order = CH.waveOrder as readonly MonsterKind[]
  const kind = order[(n - 1) % order.length]!
  const speedScale = Math.min(CH.waveMaxSpeedScale, 1 + (n - 1) * CH.waveSpeedStep)
  const strikes = Math.min(CH.maxStrikes, CH.firstStrikes + (n - 1))
  const CI = churchInterior
  const route: Waypoint[] = CI.aisle.map(p => ({ x: p.x, z: p.z }))
  const f = CI.boothFront
  for (let i = 0; i < strikes; i++) {
    const side = i % 2 === 0 ? -1 : 1
    const w: Waypoint = { x: f.x + side * 0.35, z: f.z, wait: CH.strikeSeconds, event: 'strike' }
    if (i === strikes - 1) w.endEvent = 'strikes_done'
    route.push(w)
  }
  return { n, kind, speedScale, strikes, route }
}

/**
 * One monster at a time. The first comes `waveIntervalSeconds` after the ray awakens; the next comes
 * that long after the previous one has left. Never two at once.
 */
export class ChurchAssault {
  active = false
  /** Waves launched so far. */
  wave = 0
  phase: 'idle' | 'waiting' | 'attacking' = 'idle'
  /** Seconds until the next monster comes through the doors. */
  timer = 0
  private events: ChurchWave[] = []

  start(): void {
    if (this.active) return
    this.active = true
    this.phase = 'waiting'
    this.timer = HR.waveIntervalSeconds
  }
  update(dt: number): void {
    if (!this.active || this.phase !== 'waiting') return
    this.timer -= dt
    if (this.timer <= 0) {
      this.wave++
      this.phase = 'attacking'
      this.events.push(churchWave(this.wave))
    }
  }
  /** The current monster has left the church (or vanished): start the clock for the next. */
  attackerGone(): void {
    if (!this.active || this.phase !== 'attacking') return
    this.phase = 'waiting'
    this.timer = HR.waveIntervalSeconds
  }
  /** Rescue came (or the run ended): no more waves. */
  stop(): void {
    this.active = false
    this.phase = 'idle'
    this.timer = 0
  }
  drain(): ChurchWave[] {
    const e = this.events
    this.events = []
    return e
  }
  reset(): void {
    this.stop()
    this.wave = 0
    this.events = []
  }
}

// ---- the church as a whole ---------------------------------------------------------------------
export class ChurchRules {
  /** Has the player been inside (after the Bell Key opened the doors)? */
  entered = false
  /** The confessional's false back panel has been found. */
  panelRevealed = false
  /** Coins slotted into the booth's lock. */
  readonly socketed = new Set<string>()
  ray: RayState = 'dormant'
  /** 0..1: how far the Holy Ray has come down (charging), 1 once active. */
  rayLevel = 0
  /** Where the player is: inside the booth (behind the panel). */
  inBooth = false
  callPhase: CallPhase = 'idle'
  choice: DialChoice | null = null
  /** The connected voice was not the one you called. */
  tainted = false
  /** You stepped out of the ward while the line was open. */
  breached = false
  attempts = 0
  /** Seconds left: dialing, then until the rescue arrives. */
  dialLeft = 0
  arrivalLeft = 0
  ending: ChurchEndingId | null = null
  readonly assault = new ChurchAssault()
  private pendingEnding: { id: ChurchEndingId; left: number } | null = null
  private answer: { ok: boolean; tainted: boolean } | null = null
  private events: ChurchEvent[] = []

  /** The church doors are open (Bell Key) and the player steps inside. */
  enter(doorsOpen: boolean): boolean {
    if (!doorsOpen) return false
    this.entered = true
    return true
  }
  /** E on the false back panel. Only from inside the church. */
  revealPanel(): 'revealed' | 'already' | 'outside' {
    if (!this.entered) return 'outside'
    if (this.panelRevealed) return 'already'
    this.panelRevealed = true
    return 'revealed'
  }
  /** Slot every coin the player holds into the booth's lock. All five awaken the Holy Ray. */
  socket(held: Iterable<string>): SocketResult {
    const added: string[] = []
    if (!this.panelRevealed) return { added, filled: this.socketed.size, complete: false }
    const have = new Set(held)
    for (const id of COIN_IDS) {
      if (have.has(id) && !this.socketed.has(id)) {
        this.socketed.add(id)
        added.push(id)
      }
    }
    const complete = this.socketed.size === COIN_IDS.length
    if (complete && this.ray === 'dormant') {
      this.ray = 'charging'
      this.rayLevel = 0
      this.events.push({ type: 'rayCharging' })
    }
    return { added, filled: this.socketed.size, complete }
  }
  get rayActive(): boolean {
    return this.ray === 'active'
  }
  /** The Elemental Sanctuary Ward is up over the booth. */
  get shieldActive(): boolean {
    if (this.ray !== 'active') return false
    return CALL.boothShieldActiveDuringCall || this.callPhase === 'connected' || this.callPhase === 'arrived'
  }
  /** The player cannot be touched: inside the booth while the ward holds. */
  get safe(): boolean {
    return this.inBooth && this.shieldActive
  }
  /** The line is live (dialing or connected) and nobody has arrived yet. */
  get callLive(): boolean {
    return this.callPhase === 'dialing' || this.callPhase === 'connected'
  }
  /** An ending has been decided (it may still be playing out: headlights, a dead line). */
  get over(): boolean {
    return this.ending !== null || this.pendingEnding !== null
  }
  setInBooth(v: boolean): void {
    if (v === this.inBooth) return
    this.inBooth = v
    if (!v && this.callPhase === 'connected' && !this.breached && !this.over) {
      this.breached = true
      this.events.push({ type: 'breach' })
    }
  }
  /**
   * Drop a gold coin in the slot and dial. `rng` decides whether anyone answers and, for a friend,
   * whether the voice is really theirs. Dialing with an empty purse is the BAD CALL ending.
   */
  dial(choice: DialChoice, purse: GoldPurse, rng: () => number = Math.random): DialResult {
    if (this.over) return 'over'
    if (this.ray !== 'active') return 'noRay'
    if (this.callPhase !== 'idle') return 'busy'
    const cost = CONFIG.coins.costPerCallAttempt
    if (purse.gold < cost || !purse.spendGold(cost)) {
      this.endIn('badCall', CH.badCallDelaySeconds)
      return 'noGold'
    }
    this.attempts++
    this.choice = choice
    const chance = choice === 'family' ? CALL.familyAnswerChance : CALL.friendAnswerChance
    const ok = rng() < chance
    const tainted = ok && choice === 'friend' && rng() < CH.friendWrongVoiceChance
    this.answer = { ok, tainted }
    this.callPhase = 'dialing'
    this.dialLeft = CH.dialSeconds
    return 'dialing'
  }
  private endIn(id: ChurchEndingId, seconds: number): void {
    if (this.over) return
    this.pendingEnding = { id, left: seconds }
  }
  /** The ending once the rescue arrives. */
  arrivalEnding(): ChurchEndingId {
    return this.tainted || this.breached ? 'rescuedNotAlone' : 'rescued'
  }
  /** Advance the ray, the waves, the call and the ending delay; `purse` is checked after a failed call. */
  update(dt: number, purse: GoldPurse): void {
    if (this.ending) return
    if (this.ray === 'charging') {
      this.rayLevel = Math.min(1, this.rayLevel + dt / HR.chargeDurationSeconds)
      if (this.rayLevel >= 1) {
        this.ray = 'active'
        this.events.push({ type: 'rayActive' })
        this.assault.start()
      }
    }
    if (this.callPhase === 'dialing') {
      this.dialLeft -= dt
      if (this.dialLeft <= 0) {
        const a = this.answer ?? { ok: false, tainted: false }
        this.answer = null
        if (a.ok) {
          this.callPhase = 'connected'
          this.tainted = a.tainted
          this.arrivalLeft = this.choice === 'family' ? CALL.familyArrivalSeconds : CALL.friendArrivalSeconds
          this.events.push({ type: 'answered', choice: this.choice!, tainted: a.tainted, arrivalSeconds: this.arrivalLeft })
          if (!this.inBooth && !this.breached) {
            this.breached = true
            this.events.push({ type: 'breach' })
          }
        } else {
          this.callPhase = 'idle'
          this.events.push({ type: 'noAnswer', goldLeft: purse.gold })
          if (purse.gold < CONFIG.coins.costPerCallAttempt) this.endIn('badCall', CH.badCallDelaySeconds)
        }
      }
    } else if (this.callPhase === 'connected') {
      this.arrivalLeft = Math.max(0, this.arrivalLeft - dt)
      if (this.arrivalLeft <= 0) {
        this.callPhase = 'arrived'
        const id = this.arrivalEnding()
        this.assault.stop()
        this.events.push({ type: 'arrived', ending: id })
        this.endIn(id, CH.headlightSeconds)
      }
    }
    if (this.callPhase !== 'arrived' && !this.pendingEnding) this.assault.update(dt)
    if (this.pendingEnding) {
      this.pendingEnding.left -= dt
      if (this.pendingEnding.left <= 0) {
        this.ending = this.pendingEnding.id
        this.pendingEnding = null
        this.assault.stop()
        this.events.push({ type: 'ending', id: this.ending })
      }
    }
    for (const w of this.assault.drain()) this.events.push({ type: 'wave', wave: w })
  }
  /** The ending that is coming (or has come), if any. */
  get endingId(): ChurchEndingId | null {
    return this.ending ?? this.pendingEnding?.id ?? null
  }
  drain(): ChurchEvent[] {
    const e = this.events
    this.events = []
    return e
  }
  /** Retry: the church goes back to how it was before you first opened the doors. */
  reset(): void {
    this.entered = false
    this.panelRevealed = false
    this.socketed.clear()
    this.ray = 'dormant'
    this.rayLevel = 0
    this.inBooth = false
    this.callPhase = 'idle'
    this.choice = null
    this.tainted = false
    this.breached = false
    this.attempts = 0
    this.dialLeft = 0
    this.arrivalLeft = 0
    this.ending = null
    this.pendingEnding = null
    this.answer = null
    this.events = []
    this.assault.reset()
  }
}
export const CHURCH_INTERIOR_PHASE = 4
