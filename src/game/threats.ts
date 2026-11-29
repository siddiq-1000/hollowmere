import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import type { MonsterKind, Waypoint } from './monster'
import { caretakerRoute, threatLayout, type P2 } from './world/layout'

/**
 * THREATS — what happens when an Elemental Coin is claimed. Every coin wakes something in the area
 * it lies in; the warning shows at once and the beat itself begins `startDelaySeconds` later, so
 * the player has a few seconds to find cover. `planFor` is pure data (a route to walk) and the
 * `ThreatDirector` only keeps the clock, so both are unit tested without a browser.
 */
const T = CONFIG.threats

export type ThreatArea = 'lake' | 'bridge' | 'fountain' | 'house' | 'graveyard'

export type ThreatPlan = {
  coinId: string
  area: ThreatArea
  monster: MonsterKind
  /** Where he appears, and the way he is facing. */
  spawn: P2
  /** A scripted route; empty for a monster that simply starts patrolling. */
  route: Waypoint[]
  /** Patrol this loop instead of / after the script. */
  patrol: P2[]
  /** What he does when the route is done. */
  then: 'patrol' | 'leave' | 'despawn'
  /** Total seconds the beat is meant to last (for the HUD and the tests). */
  seconds: number
  /** The sentinel never leaves. */
  persistent: boolean
  /** Shown under the warning. */
  note: string
  /** For the audio cue that opens the beat. */
  cue: 'gravel' | 'thunder' | 'rush' | 'door' | 'iron'
}

const wp = (p: P2, extra: Partial<Waypoint> = {}): Waypoint => ({ x: p.x, z: p.z, ...extra })
const routeLength = (start: P2, route: readonly Waypoint[]): number => {
  let d = 0
  let at = start
  for (const w of route) {
    d += Math.hypot(w.x - at.x, w.z - at.z)
    at = w
  }
  return d
}

/** The beat for one coin, or null for something that is not an Elemental Coin. */
export function planFor(coinId: string): ThreatPlan | null {
  const beat = STORY.threatBeats[coinId]
  if (!beat) return null
  const L = threatLayout
  const base = { coinId, note: beat.note, patrol: [] as P2[], persistent: false }
  const kind = beat.monster as MonsterKind
  switch (coinId) {
    case 'coin_water': {
      // The Mire Lurker drags itself along the shore, passes the post, turns, lingers and returns.
      const route = [wp(L.lake.far), wp(L.lake.nearEast), wp(L.lake.nearWest, { wait: T.lurkerLingerSeconds * 0.5 }), wp(L.lake.nearEast, { wait: T.lurkerLingerSeconds * 0.3 }), wp(L.lake.far), wp(L.lake.spawn)]
      return { ...base, area: 'lake', monster: kind, spawn: L.lake.spawn, route, then: 'despawn', seconds: routeLength(L.lake.spawn, route) / CONFIG.monsters.kinds.lurker.patrolSpeed + T.lurkerLingerSeconds * 0.8, cue: 'gravel' }
    }
    case 'coin_earth': {
      // Heavy footsteps thunder over the bridge from the fountain end; he turns at the far end and comes back.
      const route = [wp(L.bridge.fountainEnd, { speed: 3.4 }), wp(L.bridge.lakeEnd, { wait: T.bridgeTurnWaitSeconds, speed: 3.4 }), wp(L.bridge.fountainEnd, { speed: 3.4 })]
      return { ...base, area: 'bridge', monster: kind, spawn: L.bridge.spawn, route, patrol: caretakerRoute, then: 'patrol', seconds: routeLength(L.bridge.spawn, route) / 3.4 + T.bridgeTurnWaitSeconds, cue: 'thunder' }
    }
    case 'coin_ember': {
      // The Hollow Stalker bursts from the eastern treeline, runs round the fence to the gate and prowls the plaza.
      const run = L.fountain.run.map(p => wp(p, { speed: CONFIG.monsters.kinds.stalker.chaseSpeed * 0.82 }))
      const waits = [2.5, 3, 3, 3, 2.5].map(w => (w / 14) * T.stalkerLingerSeconds)
      const circle = L.fountain.circle.map((p, i) => wp(p, { wait: waits[i]! }))
      const leave = L.fountain.leave.map(p => wp(p, { speed: CONFIG.monsters.kinds.stalker.chaseSpeed * 0.7 }))
      const route = [...run, ...circle, ...leave, wp(L.fountain.spawn)]
      return { ...base, area: 'fountain', monster: kind, spawn: L.fountain.spawn, route, then: 'despawn', seconds: routeLength(L.fountain.spawn, route) / (CONFIG.monsters.kinds.stalker.chaseSpeed * 0.8) + T.stalkerLingerSeconds, cue: 'rush' }
    }
    case 'coin_air': {
      // The front door is breached; heavy steps cross the hall and crash up the stairs; he searches above, then the cellar hatch.
      const route: Waypoint[] = [
        ...L.house.approach.map(p => wp(p, { speed: 3.6 })),
        wp(L.house.door, { event: 'door', wait: 0.9, speed: 3.6 }),
        ...L.house.hall.map(p => wp(p, { speed: 3.4 })),
        wp(L.house.stairs, { event: 'upstairs', endEvent: 'upstairs_done', wait: T.houseUpstairsSeconds, vanish: true, speed: 3.4 }),
        wp(L.house.hatch, { event: 'hatch', endEvent: 'hatch_done', wait: 3, speed: 3.2 }),
        ...L.house.out.map(p => wp(p, { speed: 2.6 })),
      ]
      return { ...base, area: 'house', monster: kind, spawn: L.house.spawn, route, patrol: caretakerRoute, then: 'patrol', seconds: routeLength(L.house.spawn, route) / 3.4 + T.houseUpstairsSeconds + 4, cue: 'door' }
    }
    case 'coin_bell': {
      // The Crypt Sentinel stalks the tombstones for good.
      return { ...base, area: 'graveyard', monster: kind, spawn: L.graveyard.spawn, route: [], patrol: L.graveyard.patrol, then: 'patrol', seconds: Infinity, persistent: true, cue: 'iron' }
    }
    default:
      return null
  }
}

export type DirectorEvent =
  | { type: 'warning'; plan: ThreatPlan }
  | { type: 'launch'; plan: ThreatPlan }

/**
 * Keeps the clock between "the coin was taken" and "the beat starts". The warning fires at once;
 * `launch` follows `startDelaySeconds` later. A coin only ever triggers its beat once per run.
 */
export class ThreatDirector {
  private pending: Array<{ plan: ThreatPlan; left: number }> = []
  private done = new Set<string>()
  private out: DirectorEvent[] = []
  /** How many beats have been launched this run. */
  launched = 0

  /** A coin was claimed. Returns the plan (for the warning text) or null if it triggers nothing. */
  trigger(coinId: string): ThreatPlan | null {
    if (this.done.has(coinId)) return null
    const plan = planFor(coinId)
    if (!plan) return null
    this.done.add(coinId)
    this.pending.push({ plan, left: T.startDelaySeconds })
    this.out.push({ type: 'warning', plan })
    return plan
  }

  update(dt: number): void {
    for (const p of this.pending) p.left -= dt
    const ready = this.pending.filter(p => p.left <= 0)
    this.pending = this.pending.filter(p => p.left > 0)
    for (const p of ready) {
      this.launched++
      this.out.push({ type: 'launch', plan: p.plan })
    }
  }

  drain(): DirectorEvent[] {
    const e = this.out
    this.out = []
    return e
  }

  get waiting(): number {
    return this.pending.length
  }
  has(coinId: string): boolean {
    return this.done.has(coinId)
  }

  /** Retry: forget everything. */
  reset(): void {
    this.pending = []
    this.done.clear()
    this.out = []
    this.launched = 0
  }
}
