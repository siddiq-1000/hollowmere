/**
 * PUZZLES — the pure rules of Phase 2, with no rendering and no DOM so they can be unit tested:
 *  - `Progress`: the 5-key chain (STORY.keyChain), gold (3 fountain + 2 cellar), elemental coins,
 *    restored clues, and whether Elias's letter has been read (which reveals the map marks);
 *  - `CoinPowers`: keys 1-5, active period then cooldown (CONFIG.coins);
 *  - `ClueBoard`: which coin repairs which clue, and from how far away;
 *  - `ChainPuzzle`: the lake's mooring-chain timing puzzle;
 *  - `ChimePuzzle`: the crypt's bell sequence.
 */
import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import { clueSpots } from './world/layout'

// ---- keys and locks -----------------------------------------------------------------------------
export const LOCK_IDS = ['bridge_gate', 'fountain_gate', 'house_door', 'graveyard_gate', 'church_doors'] as const
export type LockId = (typeof LOCK_IDS)[number]

export type LockDef = { id: LockId; keyId: string; keyName: string; opens: string }

/** Lock i is opened by key i of STORY.keyChain. */
export const LOCKS: readonly LockDef[] = LOCK_IDS.map((id, i) => {
  const k = STORY.keyChain[i]!
  return { id, keyId: k.id, keyName: k.name, opens: k.opens }
})

export const KEY_IDS: readonly string[] = STORY.keyChain.map(k => k.id)
export const COIN_IDS: readonly string[] = STORY.elementalCoins.map(c => c.id)

export const lockedMessage = (keyName: string): string => STORY.hud.lockedGateTemplate.replace('{keyName}', keyName)

export type UnlockResult = { ok: true; already: boolean; keyName: string } | { ok: false; message: string; keyName: string }

export type ProgressEvent = 'key' | 'gold' | 'coin' | 'clue' | 'unlock' | 'letter'

export class Progress {
  readonly keys = new Set<string>()
  readonly used = new Set<string>()
  readonly coins = new Set<string>()
  readonly clues = new Set<string>()
  gold = 0
  flags = { chainSolved: false, cryptSolved: false, chestOpened: false, bottleTaken: false, letterRead: false }
  private readonly listeners = new Map<ProgressEvent, Array<(arg?: string) => void>>()

  on(ev: ProgressEvent, fn: (arg?: string) => void): void {
    const list = this.listeners.get(ev)
    if (list) list.push(fn)
    else this.listeners.set(ev, [fn])
  }

  private emit(ev: ProgressEvent, arg?: string): void {
    for (const fn of this.listeners.get(ev) ?? []) fn(arg)
  }

  // keys
  giveKey(id: string): boolean {
    if (!KEY_IDS.includes(id) || this.keys.has(id)) return false
    this.keys.add(id)
    this.emit('key', id)
    return true
  }
  hasKey(id: string): boolean {
    return this.keys.has(id)
  }
  lock(id: LockId): LockDef {
    return LOCKS.find(l => l.id === id)!
  }
  isUnlocked(id: LockId): boolean {
    return this.used.has(id)
  }
  /** Try the lock with whatever the player holds. A used lock stays open. */
  tryUnlock(id: LockId): UnlockResult {
    const L = this.lock(id)
    if (this.used.has(id)) return { ok: true, already: true, keyName: L.keyName }
    if (!this.keys.has(L.keyId)) return { ok: false, message: lockedMessage(L.keyName), keyName: L.keyName }
    this.used.add(id)
    this.emit('unlock', id)
    return { ok: true, already: false, keyName: L.keyName }
  }

  // gold
  /** Returns how many coins were actually added (the total never passes CONFIG.coins.totalGoldCoins). */
  addGold(n: number): number {
    const room = CONFIG.coins.totalGoldCoins - this.gold
    const add = Math.max(0, Math.min(n, room))
    if (add) {
      this.gold += add
      this.emit('gold', String(this.gold))
    }
    return add
  }

  /** Phase 4: drop `n` gold coins in the booth's slot. False (and nothing spent) if you have too few. */
  spendGold(n: number): boolean {
    if (n <= 0) return true
    if (this.gold < n) return false
    this.gold -= n
    this.emit('gold', String(this.gold))
    return true
  }

  // elemental coins
  giveCoin(id: string): boolean {
    if (!COIN_IDS.includes(id) || this.coins.has(id)) return false
    this.coins.add(id)
    this.emit('coin', id)
    return true
  }
  hasCoin(id: string): boolean {
    return this.coins.has(id)
  }

  // letter and map
  readLetter(): void {
    if (this.flags.letterRead) return
    this.flags.letterRead = true
    this.emit('letter')
  }
  /** Elias's marks stay on the map for good once the bottle has been read. */
  get marksUnlocked(): boolean {
    return this.flags.letterRead
  }
  restoreClue(id: string): void {
    if (this.clues.has(id)) return
    this.clues.add(id)
    this.emit('clue', id)
  }
  /** Retry: back to an empty pocket and no progress (listeners stay wired). */
  reset(): void {
    this.keys.clear()
    this.used.clear()
    this.coins.clear()
    this.clues.clear()
    this.gold = 0
    this.flags = { chainSolved: false, cryptSolved: false, chestOpened: false, bottleTaken: false, letterRead: false }
    this.emit('gold')
    this.emit('key')
    this.emit('unlock')
  }
}

export type MapMark = { id: number | string; place: string; note: string }

/** The six numbered marks and the dashed sewage note, or nothing until the letter has been read. */
export function visibleMapMarks(p: Progress): { numbered: MapMark[]; sewage: MapMark | null } {
  if (!p.marksUnlocked) return { numbered: [], sewage: null }
  const marks = STORY.mapMarks as readonly MapMark[]
  return {
    numbered: marks.filter(m => typeof m.id === 'number'),
    sewage: marks.find(m => m.id === 'sewage_dashed') ?? null,
  }
}

// ---- elemental coin powers -----------------------------------------------------------------------
export type CoinState = 'unowned' | 'ready' | 'active' | 'cooldown'
export type ActivateResult = 'locked' | 'active' | 'cooldown' | 'started'
export type CoinEvent = { id: string; type: 'ended' | 'ready' }

type Slot = { owned: boolean; active: number; cooldown: number }

export class CoinPowers {
  private readonly s = new Map<string, Slot>()

  constructor(
    private readonly activeSeconds: Record<string, number> = CONFIG.coins.activeDurationSeconds,
    private readonly cooldownSeconds: Record<string, number> = CONFIG.coins.cooldownsSeconds,
  ) {
    for (const id of COIN_IDS) this.s.set(id, { owned: false, active: 0, cooldown: 0 })
  }

  idForSlot(n: number): string | null {
    return COIN_IDS[n - 1] ?? null
  }
  /** Retry: every coin is lost again and every timer is cleared. */
  reset(): void {
    for (const s of this.s.values()) {
      s.owned = false
      s.active = 0
      s.cooldown = 0
    }
  }

  give(id: string): void {
    const s = this.s.get(id)
    if (s) s.owned = true
  }
  owned(id: string): boolean {
    return !!this.s.get(id)?.owned
  }

  /** Press key n. The power runs for its active seconds, then the cooldown starts. */
  activate(id: string): ActivateResult {
    const s = this.s.get(id)
    if (!s || !s.owned) return 'locked'
    if (s.active > 0) return 'active'
    if (s.cooldown > 0) return 'cooldown'
    s.active = this.activeSeconds[id] ?? 5
    return 'started'
  }

  update(dt: number): CoinEvent[] {
    const out: CoinEvent[] = []
    for (const [id, s] of this.s) {
      if (s.active > 0) {
        s.active -= dt
        if (s.active <= 0) {
          s.active = 0
          s.cooldown = this.cooldownSeconds[id] ?? 20
          out.push({ id, type: 'ended' })
        }
      } else if (s.cooldown > 0) {
        s.cooldown -= dt
        if (s.cooldown <= 0) {
          s.cooldown = 0
          out.push({ id, type: 'ready' })
        }
      }
    }
    return out
  }

  state(id: string): CoinState {
    const s = this.s.get(id)
    if (!s || !s.owned) return 'unowned'
    if (s.active > 0) return 'active'
    if (s.cooldown > 0) return 'cooldown'
    return 'ready'
  }
  isActive(id: string): boolean {
    return this.state(id) === 'active'
  }
  activeLeft(id: string): number {
    return this.s.get(id)?.active ?? 0
  }
  cooldownLeft(id: string): number {
    return this.s.get(id)?.cooldown ?? 0
  }
  /** 0..1 progress for the HUD sweep: remaining active time, or cooldown elapsed. */
  fraction(id: string): number {
    const s = this.s.get(id)
    if (!s) return 0
    if (s.active > 0) return s.active / (this.activeSeconds[id] ?? 5)
    if (s.cooldown > 0) return 1 - s.cooldown / (this.cooldownSeconds[id] ?? 20)
    return 1
  }
}

// ---- clues -----------------------------------------------------------------------------------------
export type ClueDef = { id: string; coin: string; place: string; result: string; x: number; z: number }

export function buildClueDefs(): ClueDef[] {
  return STORY.clues.map(c => {
    const p = clueSpots[c.id]
    if (!p) throw new Error(`clue ${c.id} has no spot in layout.ts`)
    return { id: c.id, coin: c.coin, place: c.place, result: c.result, x: p.x, z: p.z }
  })
}

export const clueRepairedMessage = (result: string): string => STORY.hud.clueRepairedTemplate.replace('{clueResult}', result)

export class ClueBoard {
  readonly restored = new Set<string>()

  constructor(
    readonly defs: readonly ClueDef[] = buildClueDefs(),
    private readonly range: Record<string, number> = CONFIG.powers.clueRange,
  ) {}

  reset(): void {
    this.restored.clear()
  }
  def(id: string): ClueDef | undefined {
    return this.defs.find(d => d.id === id)
  }
  isRestored(id: string): boolean {
    return this.restored.has(id)
  }
  inRange(d: ClueDef, x: number, z: number): boolean {
    return Math.hypot(d.x - x, d.z - z) <= (this.range[d.coin] ?? 15)
  }
  /** Repair every unrepaired clue of this coin within reach of (x, z); returns the newly repaired ones. */
  tryRestore(coinId: string, x: number, z: number): ClueDef[] {
    const fixed: ClueDef[] = []
    for (const d of this.defs) {
      if (d.coin !== coinId || this.restored.has(d.id) || !this.inRange(d, x, z)) continue
      this.restored.add(d.id)
      fixed.push(d)
    }
    return fixed
  }
  /** Unrepaired clues (used by the bell pulse to point at things worth finding). */
  pending(coinId?: string): ClueDef[] {
    return this.defs.filter(d => !this.restored.has(d.id) && (!coinId || d.coin === coinId))
  }
  get count(): number {
    return this.restored.size
  }
}

// ---- lake: mooring chain ---------------------------------------------------------------------------
export type PullResult = 'idle' | 'good' | 'slip' | 'done'

export class ChainPuzzle {
  pulls = 0
  done = false
  running = false
  private t = 0

  constructor(private readonly cfg = CONFIG.quest.chain) {}

  start(): void {
    if (this.done) return
    this.running = true
    this.t = 0
  }
  cancel(): void {
    this.running = false
  }
  /** Retry: the boat is out in the water again. */
  reset(): void {
    this.pulls = 0
    this.done = false
    this.running = false
    this.t = 0
  }
  update(dt: number): void {
    if (this.running) this.t += dt
  }
  /** 0..1 position of the sweeping mark. */
  get marker(): number {
    return 0.5 - 0.5 * Math.cos((2 * Math.PI * this.t) / this.cfg.sweepSeconds)
  }
  /** Set the clock directly (tests). */
  setClock(seconds: number): void {
    this.t = seconds
  }
  inZone(m = this.marker): boolean {
    return Math.abs(m - this.cfg.zoneCentre) <= this.cfg.zoneHalfWidth
  }
  get progress(): number {
    return this.done ? 1 : this.pulls / this.cfg.pullsNeeded
  }
  /** One pull: inside the green counts, outside slips the chain back. */
  pull(): PullResult {
    if (this.done || !this.running) return 'idle'
    if (this.inZone()) {
      this.pulls++
      if (this.pulls >= this.cfg.pullsNeeded) {
        this.done = true
        this.running = false
        return 'done'
      }
      return 'good'
    }
    this.pulls = Math.max(0, this.pulls - this.cfg.slipPenalty)
    return 'slip'
  }
}

// ---- crypt: bell chimes -------------------------------------------------------------------------------
export type ChimeResult = 'ok' | 'solved' | 'wrong' | 'done'

export class ChimePuzzle {
  pos = 0
  solved = false

  constructor(readonly sequence: readonly number[] = CONFIG.quest.chimes.sequence) {}

  reset(): void {
    this.pos = 0
  }
  /** Retry: the crypt is latched again. */
  resetAll(): void {
    this.pos = 0
    this.solved = false
  }
  /** Strike bell `i` (0 low, 1 mid, 2 high). */
  press(i: number): ChimeResult {
    if (this.solved) return 'done'
    if (this.sequence[this.pos] === i) {
      this.pos++
      if (this.pos >= this.sequence.length) {
        this.solved = true
        return 'solved'
      }
      return 'ok'
    }
    this.pos = 0
    return 'wrong'
  }
}
