import { CONFIG } from '../config/config'
import { clamp } from '../core/util'

/**
 * THE HUNTERS — the Caretaker and the lesser monsters share one state machine:
 *
 *   dormant -> patrol -> investigate -> chase -> search -> patrol
 *
 * plus `script` (a walked route, used by the coin-triggered threat beats) and `leave` (walk home
 * and vanish). Everything here is pure maths: no three.js, no audio. The game supplies a world
 * (water, collision, line of sight, gates) and a host (what the player is doing right now).
 *
 * Rules the tests pin down:
 *  - walking within `player.noiseRadius` is heard (10 m walking, 28 m running, less with Still
 *    Water); a patrolling monster goes to investigate;
 *  - being lit by the flashlight inside `sightRange`, or simply getting within `closeRange`, starts
 *    a chase; a hidden player is never seen;
 *  - a chase ends after `loseSightSeconds` without sight; he then searches for
 *    `searchDurationSeconds`, inspecting nearby hiding spots, and goes back to patrol;
 *  - monsters never enter deep water, and give up when the player stands in it.
 */
export type Vec = { x: number; z: number }
export type MonsterKind = keyof typeof CONFIG.monsters.kinds
export type MonsterState = 'dormant' | 'patrol' | 'investigate' | 'chase' | 'search' | 'script' | 'leave'

export type MonsterWorld = {
  /** True where a monster must never step (deep water). */
  isDeep(x: number, z: number): boolean
  /** Pushes a circle out of walls, fences and closed gates. */
  resolve(x: number, z: number, r: number): { x: number; z: number; hit: boolean }
  /** True when nothing blocks the view between two points. */
  sees(x0: number, z0: number, x1: number, z1: number): boolean
  /** A gate to head for first when a fence or wall is between the two points, or null. */
  via?(x0: number, z0: number, x1: number, z1: number): Vec | null
  /** 1 on dry land, lower when wading. */
  slow?(x: number, z: number): number
}

/** What the monster perceives of the player this frame. `x, z` is the perceived world position. */
export type Percept = {
  x: number
  z: number
  /** In cover (or sealed away in a room): never seen, never caught by contact. */
  hidden: boolean
  /** Which hiding spot the player is in, if any. */
  spotId: string | null
  /** Hearing radius right now: the player's noise (0 when still), or a breath/creak "tell". */
  noise: number
  /** The flashlight is on (the beam gives you away). */
  lit: boolean
  /** Gleaming Ember is active: distant silhouettes are masked. */
  ember: boolean
  /** The player is standing in water too deep for a monster. */
  inDeep: boolean
}

export type SearchSpot = { id: string; x: number; z: number }

export type MonsterHost = {
  percept(): Percept
  /** The monster has inspected the spot the player is hiding in: true if he is found. */
  discover(spotId: string, by: Monster): boolean
  /** Every place a hunter might look. */
  spots(): readonly SearchSpot[]
}

export type Waypoint = Vec & {
  /** Seconds to stand here. */
  wait?: number
  /** Emitted on arrival. */
  event?: string
  /** Emitted when the wait is over. */
  endEvent?: string
  /** Invisible (upstairs, behind a door) while waiting. */
  vanish?: boolean
  /** Walking speed to this point (defaults to the script speed). */
  speed?: number
}

export type ScriptOptions = {
  route: Waypoint[]
  speed?: number
  /** What he does when the route is done and nobody has been seen. */
  then?: 'patrol' | 'leave' | 'despawn'
}

export type MonsterEvent =
  | { type: 'state'; from: MonsterState; to: MonsterState }
  | { type: 'caught'; how: 'contact' | 'search' }
  | { type: 'inspect'; spot: SearchSpot }
  | { type: 'waypoint'; name: string }
  | { type: 'gone' }

export type Profile = { patrolSpeed: number; chaseSpeed: number; sightRange: number; closeRange: number; scale: number; leash: number }

/** The Caretaker's numbers come straight from the master CONFIG.caretaker block. */
export function profileFor(kind: MonsterKind): Profile {
  const k = CONFIG.monsters.kinds[kind]
  if (kind !== 'caretaker') return { ...k }
  const c = CONFIG.caretaker
  return { ...k, patrolSpeed: c.patrolSpeed, chaseSpeed: c.chaseSpeed, sightRange: c.sightRange, closeRange: c.closeRange }
}

const M = CONFIG.monsters
const TAU = Math.PI * 2
const angleDiff = (a: number, b: number): number => {
  let d = (b - a) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return d
}
/** Heading of a direction: 0 faces +z, positive turns towards +x. */
export const headingOf = (dx: number, dz: number): number => Math.atan2(dx, dz)

export class Monster {
  x = 0
  z = 0
  yaw = 0
  state: MonsterState = 'dormant'
  /** Current ground speed, for footsteps and animation. */
  speed = 0
  visible = true
  readonly profile: Profile
  /** Seconds in the current state. */
  stateTime = 0
  /** Distance to the perceived player, refreshed every update. */
  distance = Infinity
  caught = false
  /** Where he went last time he heard or saw the player. */
  lastKnown: Vec = { x: 0, z: 0 }
  private events: MonsterEvent[] = []
  // patrol
  private route: Vec[] = []
  private routeIdx = 0
  private routeDir = 1
  private pause = 0
  // script
  private script: ScriptOptions | null = null
  private scriptIdx = 0
  private waitLeft = 0
  private waiting: Waypoint | null = null
  // investigate / chase
  private target: Vec = { x: 0, z: 0 }
  private lostT = 0
  private waterT = 0
  private calm = 0
  // search
  private searchLeft = 0
  private plan: SearchSpot[] = []
  private planIdx = 0
  private inspectT = -1
  private lookPhase = 0
  // movement bookkeeping
  private stuckT = 0
  private bias = 1
  private home: Vec = { x: 0, z: 0 }
  private fallback: 'patrol' | 'leave' | 'despawn' = 'patrol'
  private life = Infinity
  private leash: (Vec & { r: number }) | null = null
  private clock = 0

  constructor(
    readonly kind: MonsterKind,
    private readonly world: MonsterWorld,
    private readonly host: MonsterHost,
    rng: () => number = Math.random,
  ) {
    this.profile = profileFor(kind)
    this.lookPhase = rng() * 6
  }

  // ---- setup -------------------------------------------------------------------------------
  /** Put him somewhere and wake him up as dormant (invisible, idle). */
  place(x: number, z: number, yaw = 0): void {
    this.x = x
    this.z = z
    this.yaw = yaw
    this.home = { x, z }
    this.speed = 0
    this.visible = true
  }
  setHome(x: number, z: number): void {
    this.home = { x, z }
  }
  setLeash(x: number, z: number, r: number): void {
    this.leash = { x, z, r }
  }
  /** Seconds before he walks home even if undisturbed. */
  setLife(seconds: number): void {
    this.life = seconds
  }
  /** Remember a patrol loop without starting it (a threat beat ends by joining it). */
  setPatrolRoute(route: readonly Vec[]): void {
    this.route = route.map(p => ({ x: p.x, z: p.z }))
  }
  /** Loop a route forever (ping-pong), pausing at each end. */
  startPatrol(route: readonly Vec[]): void {
    this.route = route.map(p => ({ x: p.x, z: p.z }))
    this.fallback = 'patrol'
    if (!this.route.length) return
    let best = 0
    let bd = Infinity
    this.route.forEach((p, i) => {
      const d = Math.hypot(p.x - this.x, p.z - this.z)
      if (d < bd) {
        bd = d
        best = i
      }
    })
    this.routeIdx = best
    this.routeDir = best >= this.route.length - 1 ? -1 : 1
    this.pause = 0
    this.setState('patrol')
  }
  /** Walk a scripted route (a threat beat), then do `then`. He still notices you on the way. */
  startScript(opts: ScriptOptions): void {
    this.script = { ...opts, route: opts.route.map(w => ({ ...w })) }
    this.scriptIdx = 0
    this.waiting = null
    this.waitLeft = 0
    this.fallback = opts.then ?? 'leave'
    this.setState('script')
  }
  /** Back to nothing: invisible and idle (a retry, or a wave that is over). */
  reset(): void {
    this.state = 'dormant'
    this.stateTime = 0
    this.speed = 0
    this.caught = false
    this.visible = true
    this.route = []
    this.script = null
    this.waiting = null
    this.plan = []
    this.events = []
    this.stuckT = this.lostT = this.waterT = this.calm = 0
    this.life = Infinity
    this.leash = null
    this.fallback = 'patrol'
  }
  get active(): boolean {
    return this.state !== 'dormant'
  }
  /** Events since the last call. */
  drain(): MonsterEvent[] {
    const e = this.events
    this.events = []
    return e
  }
  private setState(to: MonsterState): void {
    if (to === this.state) return
    const from = this.state
    this.state = to
    this.stateTime = 0
    this.stuckT = 0
    this.events.push({ type: 'state', from, to })
  }
  /** Force the "heard something" reaction (a slammed door, a dropped coin). */
  hear(x: number, z: number): void {
    if (this.state === 'dormant' || this.state === 'chase') return
    this.target = { x, z }
    this.lastKnown = { x, z }
    this.setState('investigate')
  }

  // ---- perception --------------------------------------------------------------------------
  private canSee(p: Percept, d: number): boolean {
    if (p.hidden) return false
    const k = this.profile
    if (this.calm > 0) return d <= 2.0
    if (d <= k.closeRange) return d <= 1.6 || this.world.sees(this.x, this.z, p.x, p.z)
    if (this.state === 'chase') return d <= k.sightRange * 1.25 && this.world.sees(this.x, this.z, p.x, p.z)
    const range = k.sightRange * (p.ember ? M.emberSightScale : 1)
    if (!p.lit || d > range) return false
    const facing = Math.abs(angleDiff(this.yaw, headingOf(p.x - this.x, p.z - this.z)))
    if (facing > M.viewHalfAngle) return false
    return this.world.sees(this.x, this.z, p.x, p.z)
  }

  // ---- movement ----------------------------------------------------------------------------
  /**
   * Walk towards a point at `speed`, steering round trees and walls and never into deep water.
   * Returns how far he actually moved and whether nothing was free to walk into.
   */
  private walk(tx: number, tz: number, speed: number, dt: number): { moved: number; dist: number; blocked: boolean } {
    let gx = tx
    let gz = tz
    const via = this.world.via?.(this.x, this.z, tx, tz)
    if (via) {
      gx = via.x
      gz = via.z
    }
    const dx = gx - this.x
    const dz = gz - this.z
    const dist = Math.hypot(dx, dz)
    if (dist < 0.02) return { moved: 0, dist, blocked: false }
    const want = headingOf(dx, dz)
    const slow = this.world.slow?.(this.x, this.z) ?? 1
    const v = speed * slow
    const look = Math.max(0.9, v * dt * 3)
    // pick the first free heading, preferring the side that worked last time
    const offsets = [0, 0.5 * this.bias, -0.5 * this.bias, 1.0 * this.bias, -1.0 * this.bias, 1.6 * this.bias, -1.6 * this.bias, 2.4 * this.bias]
    let steer = want
    let free = false
    for (const off of offsets) {
      const a = want + off
      const px = this.x + Math.sin(a) * look
      const pz = this.z + Math.cos(a) * look
      if (this.world.isDeep(px, pz)) continue
      const r = this.world.resolve(px, pz, M.radius)
      if (r.hit && Math.hypot(r.x - px, r.z - pz) > 0.12) continue
      steer = a
      free = true
      if (off !== 0) this.bias = off > 0 ? 1 : -1
      break
    }
    if (!free) {
      this.speed = 0
      this.yaw += clamp(angleDiff(this.yaw, want), -M.turnRate * dt, M.turnRate * dt)
      return { moved: 0, dist, blocked: true }
    }
    const turn = M.turnRate * (this.state === 'chase' ? 1.8 : 1) * dt
    this.yaw += clamp(angleDiff(this.yaw, steer), -turn, turn)
    const align = Math.max(0, Math.cos(angleDiff(this.yaw, steer)))
    const step = Math.min(v * dt * (0.3 + 0.7 * align), dist)
    const nx = this.x + Math.sin(this.yaw) * step
    const nz = this.z + Math.cos(this.yaw) * step
    let px = nx
    let pz = nz
    const r = this.world.resolve(nx, nz, M.radius)
    if (r.hit) {
      px = r.x
      pz = r.z
    }
    if (this.world.isDeep(px, pz)) {
      this.speed = 0
      return { moved: 0, dist, blocked: true }
    }
    const moved = Math.hypot(px - this.x, pz - this.z)
    this.x = px
    this.z = pz
    this.speed = dt > 0 ? moved / dt : 0
    return { moved, dist: Math.hypot(gx - this.x, gz - this.z), blocked: moved < step * 0.15 }
  }

  /** Idle: turn slowly to look around. */
  private lookAround(dt: number): void {
    this.lookPhase += dt
    this.yaw += Math.sin(this.lookPhase * 1.3) * 0.9 * dt
    this.speed = 0
  }

  private trackStuck(r: { blocked: boolean }, dt: number): boolean {
    if (r.blocked) this.stuckT += dt
    else this.stuckT = Math.max(0, this.stuckT - dt * 2)
    if (this.stuckT >= M.stuckSeconds) {
      this.stuckT = 0
      return true
    }
    return false
  }

  // ---- the machine -------------------------------------------------------------------------
  update(dtRaw: number): void {
    if (this.state === 'dormant') return
    const dt = Math.min(dtRaw, 0.1)
    this.clock += dt
    this.stateTime += dt
    this.life -= dt
    this.calm = Math.max(0, this.calm - dt)
    const p = this.host.percept()
    const d = Math.hypot(p.x - this.x, p.z - this.z)
    this.distance = d
    if (this.caught) return
    // contact: unhidden and within reach
    if (!p.hidden && d <= M.catchRadius && this.visible) {
      this.caught = true
      this.events.push({ type: 'caught', how: 'contact' })
      return
    }
    // upstairs, behind a door: he perceives nothing until he is back
    if (!this.visible) {
      if (this.state === 'script') this.updateScript(dt)
      return
    }
    const sees = this.canSee(p, d)
    const heard = p.noise > 0 && d <= p.noise
    const leashed = this.leash ? Math.hypot(p.x - this.leash.x, p.z - this.leash.z) > this.leash.r : false
    if (sees && !leashed && this.state !== 'chase') {
      this.lastKnown = { x: p.x, z: p.z }
      this.lostT = 0
      this.waterT = 0
      this.setState('chase')
    } else if (heard && !leashed && (this.state === 'patrol' || this.state === 'leave' || this.state === 'search' || this.state === 'script')) {
      this.lastKnown = { x: p.x, z: p.z }
      this.target = { x: p.x, z: p.z }
      this.setState('investigate')
    }
    // life of a wave monster that nobody noticed
    if (this.life <= 0 && (this.state === 'patrol' || this.state === 'script' || this.state === 'search') && this.fallback !== 'patrol') {
      this.life = Infinity
      this.setState('leave')
    }
    switch (this.state) {
      case 'patrol':
        this.updatePatrol(dt)
        break
      case 'script':
        this.updateScript(dt)
        break
      case 'investigate':
        this.updateInvestigate(dt, p, heard)
        break
      case 'chase':
        this.updateChase(dt, p, sees, leashed)
        break
      case 'search':
        this.updateSearch(dt, p)
        break
      case 'leave':
        this.updateLeave(dt)
        break
    }
  }

  private updatePatrol(dt: number): void {
    if (!this.route.length) {
      this.lookAround(dt)
      return
    }
    if (this.pause > 0) {
      this.pause -= dt
      this.lookAround(dt)
      return
    }
    const t = this.route[this.routeIdx]!
    const r = this.walk(t.x, t.z, this.profile.patrolSpeed, dt)
    const arrived = r.dist <= M.arriveRadius
    const stuck = this.trackStuck(r, dt)
    if (arrived || stuck) {
      let n = this.routeIdx + this.routeDir
      if (n < 0 || n >= this.route.length) {
        this.routeDir = -this.routeDir
        n = this.routeIdx + this.routeDir
        this.pause = M.patrolPauseSeconds
      }
      // a locked gate (stuck): turn round and walk the other way
      if (stuck && !arrived) {
        this.routeDir = -this.routeDir
        n = clamp(this.routeIdx + this.routeDir, 0, this.route.length - 1)
        this.pause = M.patrolPauseSeconds * 0.5
      }
      this.routeIdx = clamp(n, 0, this.route.length - 1)
    }
  }

  private updateScript(dt: number): void {
    const s = this.script
    if (!s) {
      this.finishScript()
      return
    }
    if (this.waiting) {
      this.waitLeft -= dt
      this.lookAround(dt)
      if (this.waitLeft <= 0) {
        const w = this.waiting
        this.waiting = null
        this.visible = true
        if (w.endEvent) this.events.push({ type: 'waypoint', name: w.endEvent })
        this.scriptIdx++
      }
      return
    }
    const w = s.route[this.scriptIdx]
    if (!w) {
      this.finishScript()
      return
    }
    const r = this.walk(w.x, w.z, w.speed ?? s.speed ?? this.profile.patrolSpeed, dt)
    const stuck = this.trackStuck(r, dt)
    if (r.dist <= M.arriveRadius || stuck) {
      if (w.event) this.events.push({ type: 'waypoint', name: w.event })
      if (w.wait && w.wait > 0) {
        this.waiting = w
        this.waitLeft = w.wait
        if (w.vanish) this.visible = false
      } else this.scriptIdx++
    }
  }

  private finishScript(): void {
    const then = this.script?.then ?? 'leave'
    this.script = null
    this.afterwards(then)
  }

  /** What he does when whatever he was busy with is over. */
  private afterwards(then: 'patrol' | 'leave' | 'despawn'): void {
    if (then === 'patrol' && this.route.length) this.startPatrol(this.route)
    else if (then === 'despawn') this.vanish()
    else this.setState('leave')
  }

  private vanish(): void {
    this.state = 'dormant'
    this.speed = 0
    this.events.push({ type: 'gone' })
  }

  private updateInvestigate(dt: number, p: Percept, heard: boolean): void {
    if (heard) {
      this.target = { x: p.x, z: p.z }
      this.lastKnown = { x: p.x, z: p.z }
    }
    const r = this.walk(this.target.x, this.target.z, M.investigateSpeed, dt)
    const stuck = this.trackStuck(r, dt)
    if (r.dist <= M.arriveRadius || stuck || this.stateTime > M.investigateGiveUpSeconds) {
      this.beginSearch(this.target.x, this.target.z)
    }
  }

  private updateChase(dt: number, p: Percept, sees: boolean, leashed: boolean): void {
    if (sees && !leashed) {
      this.lastKnown = { x: p.x, z: p.z }
      this.lostT = 0
    } else this.lostT += dt
    const goal = sees && !leashed ? p : this.lastKnown
    const r = this.walk(goal.x, goal.z, this.profile.chaseSpeed, dt)
    // he stops at the water's edge: the player is out of reach
    if (p.inDeep && r.blocked) this.waterT += dt
    else this.waterT = Math.max(0, this.waterT - dt)
    const stuck = this.trackStuck(r, dt)
    const gaveUpOnWater = this.waterT >= M.waterGiveUpSeconds
    if (this.lostT >= M.loseSightSeconds || gaveUpOnWater || leashed || (stuck && !sees)) {
      if (gaveUpOnWater || leashed) this.calm = 4
      this.beginSearch(this.lastKnown.x, this.lastKnown.z)
    } else if (!sees && r.dist <= M.arriveRadius) {
      this.beginSearch(this.lastKnown.x, this.lastKnown.z)
    }
  }

  /** Spots near the last known position, nearest first, at most `searchMaxSpots`. */
  private beginSearch(cx: number, cz: number): void {
    this.setState('search')
    this.searchLeft = CONFIG.caretaker.searchDurationSeconds
    const near = this.host
      .spots()
      .filter(s => Math.hypot(s.x - cx, s.z - cz) <= M.searchSpotRadius)
      .sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))
      .slice(0, M.searchMaxSpots)
    this.plan = [{ id: '@here', x: cx, z: cz }, ...near]
    this.planIdx = 0
    this.inspectT = -1
    this.waterT = 0
  }

  private updateSearch(dt: number, p: Percept): void {
    this.searchLeft -= dt
    const stop = this.plan[this.planIdx]
    if (this.searchLeft <= 0 && this.inspectT < 0) {
      this.afterSearch()
      return
    }
    if (!stop) {
      // every stop inspected: stand and listen out the rest of the search
      this.lookAround(dt)
      return
    }
    if (this.inspectT >= 0) {
      this.inspectT -= dt
      this.lookAround(dt)
      if (this.inspectT <= 0) {
        this.inspectT = -1
        this.planIdx++
        if (stop.id !== '@here' && p.spotId === stop.id && this.host.discover(stop.id, this)) {
          this.caught = true
          this.events.push({ type: 'caught', how: 'search' })
        }
      }
      return
    }
    const r = this.walk(stop.x, stop.z, M.searchSpeed, dt)
    const stuck = this.trackStuck(r, dt)
    if (r.dist <= (stop.id === '@here' ? M.arriveRadius : 1.6) || stuck) {
      this.inspectT = stop.id === '@here' ? M.searchInspectSeconds * 0.6 : M.searchInspectSeconds
      if (stop.id !== '@here') this.events.push({ type: 'inspect', spot: stop })
    }
  }

  private afterSearch(): void {
    this.plan = []
    if (this.route.length && this.fallback === 'patrol') {
      // resume the loop at the nearest point
      this.startPatrol(this.route)
    } else if (this.fallback === 'despawn') this.vanish()
    else this.setState('leave')
  }

  private updateLeave(dt: number): void {
    const r = this.walk(this.home.x, this.home.z, this.profile.patrolSpeed, dt)
    const stuck = this.trackStuck(r, dt)
    if (r.dist <= 2 || stuck || this.stateTime > 40) this.vanish()
  }
}
