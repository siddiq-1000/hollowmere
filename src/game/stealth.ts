import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import { clamp } from '../core/util'
import type { AudioEngine } from './audio'
import type { Flashlight } from './flashlight'
import { Hiding, enterableSpots, spotOfPocket } from './hiding'
import type { Interactions } from './items'
import { Monster, type MonsterEvent, type MonsterKind, type MonsterWorld, type Percept } from './monster'
import type { Player } from './player'
import type { Quest } from './quest'
import { ThreatDirector, type ThreatPlan } from './threats'
import type { Ui } from './ui'
import { HOUSE } from './world/floors'
import type { ChurchWave } from './church'
import { churchHideSpots, churchInterior, fountain, fountainSpots, graveyard, hideSpots, houseAt, pocketAnchor, type HideSpotDef } from './world/layout'
import type { ChurchParts } from './world/churchInterior'
import { MonsterView } from './world/monsterView'
import { bridgeSpec, deckAt, heightAt } from './world/terrain'
import type { World } from './world/world'

const S = CONFIG.stealth
const M = CONFIG.monsters
const T = CONFIG.threats
const KINDS: MonsterKind[] = ['caretaker', 'lurker', 'stalker', 'sentinel']
/** The fenced graveyard: centre and half extents (matches the graveyard builder). */
const LM_GRAVE = { x: CONFIG.landmarks.graveyard.x, z: CONFIG.landmarks.graveyard.z, hx: 16, hz: 14 }
// Phase 5: the sewage tunnel is sealed from the hunters like the other pocket rooms
const SHELTERED = new Set(['hollow', 'crypt', 'cellar', 'sewer'])
/** How much each state frightens: a hunter who has seen you is worst. */
const STATE_FEAR: Record<string, number> = { chase: 1, search: 0.8, investigate: 0.65, patrol: 0.5, script: 0.55, leave: 0.35, dormant: 0 }
const angleDiff = (a: number, b: number): number => {
  const t = Math.PI * 2
  let d = (b - a) % t
  if (d > Math.PI) d -= t
  if (d < -Math.PI) d += t
  return d
}

export type StealthHost = {
  world: World
  player: Player
  flashlight: Flashlight
  audio: AudioEngine
  ui: Ui
  quest: Quest
  interactions: Interactions
  method: () => 'keyboard' | 'gamepad' | 'touch'
}

/**
 * Phase 3 glue. Owns the hiding rules, the four monsters (and their silhouettes), the coin-triggered
 * threat beats and the CAUGHT hand-off. The pure rules live in hiding.ts / monster.ts / threats.ts;
 * this file only connects them to the world, the player, the audio and the HUD.
 */
export class Stealth {
  readonly hiding = new Hiding()
  readonly director = new ThreatDirector()
  readonly monsters: Record<MonsterKind, Monster>
  private readonly views: Record<MonsterKind, MonsterView>
  /** 0..1: how close and how hostile the nearest monster is (drives heartbeat, vignette, shake). */
  fear = 0
  /** Set once the player has been caught this run; the game takes over from here. */
  caught = false
  caughtBy: { x: number; z: number } | null = null
  /** Called (once) when a monster gets the player. */
  onCaught: ((by: { x: number; z: number }, how: 'contact' | 'search') => void) | null = null
  private pendingCaught: { by: { x: number; z: number }; how: 'contact' | 'search' } | null = null
  private tellLeft = 0
  private bellT = 0
  private noted = false
  private time = 0
  private overhead: { left: number; step: number; exposed: number } | null = null
  private readonly stride: Record<MonsterKind, number> = { caretaker: 0, lurker: 0, stalker: 0, sentinel: 0 }
  private readonly blockers: Array<{ active: boolean }>
  private readonly saved: boolean[]
  private readonly unregister: Array<() => void> = []
  private epoch = 0
  // ---- Phase 4: the church assault ----------------------------------------------------------
  /** The hunters that come into the church one by one (their own copies, walking the church pocket). */
  readonly churchMonsters: Record<MonsterKind, Monster>
  private readonly churchViews: Record<MonsterKind, MonsterView>
  private readonly churchStride: Record<MonsterKind, number> = { caretaker: 0, lurker: 0, stalker: 0, sentinel: 0 }
  /** True while the player stands in the booth under the Elemental Sanctuary Ward. */
  churchSafe: () => boolean = () => false
  /** A church hunter struck the ward. */
  onChurchStrike: ((kind: MonsterKind) => void) | null = null
  /** The church hunter of the current wave has left. */
  onChurchGone: ((kind: MonsterKind) => void) | null = null
  private readonly churchSpots = churchHideSpots.map(s => ({ id: s.id, x: s.search.x, z: s.search.z }))

  constructor(private readonly h: StealthHost) {
    const w = h.world
    this.blockers = Object.values(w.rig.gates).flatMap(g => g.blockers)
    this.saved = this.blockers.map(() => true)
    const mw = this.monsterWorld()
    const host = {
      percept: () => this.percept(),
      discover: (id: string) => this.roll(id),
      spots: () => this.searchSpots,
    }
    this.monsters = {} as Record<MonsterKind, Monster>
    this.views = {} as Record<MonsterKind, MonsterView>
    for (const k of KINDS) {
      const m = new Monster(k, mw, host)
      this.monsters[k] = m
      const v = new MonsterView(k)
      v.group.visible = false
      w.scene.add(v.group)
      this.views[k] = v
    }
    const cw = this.churchWorld()
    const chost = {
      percept: () => this.churchPercept(),
      discover: (id: string) => this.hiding.spotId === id && this.hiding.discovered(id, this.air),
      spots: () => this.churchSpots,
    }
    this.churchMonsters = {} as Record<MonsterKind, Monster>
    this.churchViews = {} as Record<MonsterKind, MonsterView>
    for (const k of KINDS) {
      this.churchMonsters[k] = new Monster(k, cw, chost)
      const v = new MonsterView(k)
      v.group.visible = false
      w.scene.add(v.group)
      this.churchViews[k] = v
    }
    this.registerHideSpots()
    h.quest.onCoinCollected = id => {
      this.director.trigger(id)
    }
  }

  private readonly searchSpots = hideSpots.filter(s => s.searchable).map(s => ({ id: s.id, x: s.search.x, z: s.search.z }))

  // ---- world as the monsters see it --------------------------------------------------------
  private monsterWorld(): MonsterWorld {
    const w = this.h.world
    const deepAt = CONFIG.monsters.deepWaterHeight
    const rawResolve = (x: number, z: number, r: number) => w.colliders.resolve(x, z, r)
    const withGatesOpen = <R,>(fn: () => R): R => {
      for (let i = 0; i < this.blockers.length; i++) {
        this.saved[i] = this.blockers[i]!.active
        this.blockers[i]!.active = false
      }
      const out = fn()
      for (let i = 0; i < this.blockers.length; i++) this.blockers[i]!.active = this.saved[i]!
      return out
    }
    const margin = 0.9
    const F = fountain
    const gp = fountainSpots.gate
    const HW = HOUSE.halfW
    const HD = HOUSE.halfD
    const GX = graveyard.gate.x
    const gc = LM_GRAVE
    const plazaSide = (x: number, z: number): number => {
      const d = Math.hypot(x - F.centre.x, z - F.centre.z)
      return d < F.ringRadius - margin ? -1 : d > F.ringRadius + margin ? 1 : 0
    }
    const yardSide = (x: number, z: number): number => {
      const dx = Math.abs(x - gc.x)
      const dz = Math.abs(z - gc.z)
      if (dx < gc.hx - margin && dz < gc.hz - margin) return -1
      return dx > gc.hx + margin || dz > gc.hz + margin ? 1 : 0
    }
    const houseSide = (x: number, z: number): number => {
      const dx = Math.abs(x - HOUSE.x)
      const dz = Math.abs(z - HOUSE.z)
      if (dx < HW - margin && dz < HD - margin) return -1
      return dx > HW + margin || dz > HD + margin ? 1 : 0
    }
    const doorOut = houseAt(0, HD + 1.6)
    const doorIn = houseAt(0, HD - 1.6)
    const yardGateOut = { x: GX - 2.2, z: gc.z }
    const yardGateIn = { x: GX + 2.2, z: gc.z }
    return {
      isDeep: (x, z) => {
        const d = deckAt(x, z)
        if (d && Math.abs(d.l) <= bridgeSpec.deckHalfWidth + 0.05) return false
        return heightAt(x, z) < deepAt
      },
      resolve: (x, z, r) => withGatesOpen(() => rawResolve(x, z, r)),
      sees: (x0, z0, x1, z1) =>
        withGatesOpen(() => {
          const d = Math.hypot(x1 - x0, z1 - z0)
          const n = Math.ceil(d / 0.35)
          for (let i = 1; i < n; i++) {
            const t = i / n
            const x = x0 + (x1 - x0) * t
            const z = z0 + (z1 - z0) * t
            if (rawResolve(x, z, 0.12).hit) return false
          }
          return true
        }),
      via: (x0, z0, x1, z1) => {
        const a = plazaSide(x0, z0)
        const b = plazaSide(x1, z1)
        if (a !== 0 && b !== 0 && a !== b) return { x: gp.x, z: gp.z }
        const c = yardSide(x0, z0)
        const d = yardSide(x1, z1)
        if (c !== 0 && d !== 0 && c !== d) return c > 0 ? yardGateOut : yardGateIn
        const e = houseSide(x0, z0)
        const f = houseSide(x1, z1)
        if (e !== 0 && f !== 0 && e !== f) return e > 0 ? doorOut : doorIn
        return null
      },
      slow: (x, z) => {
        const dk = deckAt(x, z)
        if (dk && Math.abs(dk.l) <= bridgeSpec.deckHalfWidth + 0.05) return 1
        return heightAt(x, z) < -0.02 ? M.wadeSpeedScale : 1
      },
    }
  }

  // ---- percept -----------------------------------------------------------------------------
  private get air(): boolean {
    return this.h.quest.powers.isActive('coin_air')
  }
  private get zoneId(): string | null {
    return this.h.player.zone?.id ?? null
  }
  /** Where the hunters believe the player is (a sealed room is perceived at its doorway). */
  perceivedPos(): { x: number; z: number } {
    const p = this.h.player
    const z = this.zoneId
    const a = z ? pocketAnchor[z] : undefined
    return a ? { x: a.x, z: a.z } : { x: p.x, z: p.z }
  }
  percept(): Percept {
    const p = this.h.player
    const zone = this.zoneId
    const pos = this.perceivedPos()
    let hidden = false
    let spotId: string | null = null
    let noise = p.noiseRadius
    if (this.hiding.hidden) {
      hidden = true
      spotId = this.hiding.spotId
      noise = Math.max(this.hiding.noise, this.tellLeft > 0 ? S.tellRadius : 0)
    } else if (zone && SHELTERED.has(zone)) {
      hidden = true
      spotId = spotOfPocket(zone)
      noise = p.noiseRadius * 0.35
    } else if (zone === 'bedroom') {
      noise = p.noiseRadius * 0.6
    } else if (zone === 'church') {
      // hallowed ground: the village hunters do not follow you in (the church has its own assault)
      hidden = true
      noise = 0
    }
    const d = deckAt(p.x, p.z)
    const onDeck = !!d && Math.abs(d.l) <= bridgeSpec.deckHalfWidth + 0.05
    const inDeep = !zone && !onDeck && heightAt(p.x, p.z) < M.deepWaterHeight
    return {
      x: pos.x,
      z: pos.z,
      hidden,
      spotId,
      noise,
      lit: this.h.flashlight.battery.on && !(zone && (SHELTERED.has(zone) || zone === 'church')),
      ember: this.h.quest.powers.isActive('coin_ember'),
      inDeep,
    }
  }
  /** A hunter looked into `spotId`: do they find the player? */
  private roll(spotId: string): boolean {
    if (this.hiding.spotId === spotId) return this.hiding.discovered(spotId, this.air)
    const zone = this.zoneId
    if (zone && spotOfPocket(zone) === spotId) return Math.random() < this.hiding.exposure(spotId, this.air)
    return false
  }

  // ---- hiding ------------------------------------------------------------------------------
  get hidden(): boolean {
    return this.hiding.hidden
  }
  get spot(): HideSpotDef | null {
    return this.hiding.spot
  }
  private registerHideSpots(): void {
    const h = this.h
    for (const spot of enterableSpots()) {
      this.unregister.push(
        h.interactions.register({
          id: `hide-${spot.id}`,
          x: spot.enter.x,
          z: spot.enter.z,
          radius: S.interactRadius,
          zone: spot.zone ?? 'world',
          available: () => !this.hiding.hidden && !this.caught && !h.quest.busy && this.spotOpen(spot),
          prompt: () => h.ui.promptFor(h.method(), `${STORY.hud.interactPrompt} - ${STORY.hiding.prompts[spot.id] ?? STORY.churchHiding[spot.id] ?? 'Hide'}`),
          onUse: () => this.enter(spot),
        }),
      )
    }
  }
  private spotOpen(spot: HideSpotDef): boolean {
    if (spot.id === 'lake_boat') return !!(this.h.world.rig.parts.lake as { state?: { done?: boolean } } | undefined)?.state?.done
    return true
  }
  /** The prompt shown while in cover. */
  leavePrompt(): string {
    return this.h.ui.promptFor(this.h.method(), `${STORY.hud.interactPrompt} - ${STORY.hiding.leavePrompt}`)
  }
  private witnessedNow(): boolean {
    for (const k of KINDS) {
      const m = this.monsters[k]
      if (m.state === 'chase' && m.distance <= S.witnessRange) return true
    }
    return false
  }
  enter(spot: HideSpotDef): void {
    const h = this.h
    if (h.quest.busy || this.hiding.hidden || this.caught) return
    const witnessed = this.witnessedNow()
    const quiet = h.quest.powers.isActive('coin_water')
    const epoch = this.epoch
    void h.quest.transition(
      () => {
        if (epoch !== this.epoch || this.caught) return
        const p = h.player
        p.frozen = true
        p.eyeOverride = (S.hideEye as Record<string, number>)[spot.kind] ?? (CONFIG.church.hideEye as Record<string, number>)[spot.kind] ?? 1.2
        p.floorOverride = spot.kind === 'boat' ? (spot.floorY ?? 0.02) : null
        p.place(spot.x, spot.z, spot.yaw, spot.zone && spot.zone !== 'world' ? p.zone : null)
        p.pitch = 0
        this.hiding.enter(spot.id, witnessed, quiet)
        h.ui.setHideView(spot.kind)
        h.audio.setMuffle(true)
        if (spot.kind === 'reeds' || spot.kind === 'boat') h.audio.splash(quiet ? CONFIG.powers.waterNoiseScale : 1)
        if (witnessed) h.ui.showToast(STORY.hiding.witnessed, 2600)
        else if (!this.noted) {
          this.noted = true
          h.ui.showToast(STORY.hiding.hiddenNote, 3200)
        }
      },
      S.enterSeconds / 2,
      S.enterSeconds / 2,
      0,
    )
  }
  /** Come out of cover (E while hidden). */
  leave(): void {
    const h = this.h
    if (h.quest.busy || !this.hiding.hidden) return
    const epoch = this.epoch
    void h.quest.transition(
      () => {
        if (epoch !== this.epoch) return
        this.releasePlayer()
      },
      S.enterSeconds / 2,
      S.enterSeconds / 2,
      0,
    )
  }
  private releasePlayer(): void {
    const h = this.h
    const p = h.player
    const spot = this.hiding.exit()
    p.frozen = false
    p.eyeOverride = null
    p.floorOverride = null
    if (spot) p.place(spot.exit.x, spot.exit.z, spot.exit.yaw, spot.zone && spot.zone !== 'world' ? p.zone : null)
    p.pitch = 0
    h.ui.setHideView(null)
    h.audio.setMuffle(false)
    this.tellLeft = 0
  }
  /** Keep the head within the cover's peephole while hidden. */
  clampLook(): void {
    const spot = this.hiding.spot
    if (!spot) return
    const p = this.h.player
    p.yaw = spot.yaw + clamp(angleDiff(spot.yaw, p.yaw), -S.lookYawRange, S.lookYawRange)
    p.pitch = clamp(p.pitch, -S.lookPitchRange, S.lookPitchRange)
  }

  // ---- audio helpers -----------------------------------------------------------------------
  /** A village position as the audio engine should hear it (sealed rooms are mapped onto their doorway). */
  private audible(x: number, z: number): { x: number; z: number } {
    const p = this.h.player
    const a = this.zoneId ? pocketAnchor[this.zoneId] : undefined
    return a ? { x: x - a.x + p.x, z: z - a.z + p.z } : { x, z }
  }
  private panOf(x: number, z: number): number {
    const q = this.audible(x, z)
    return this.h.audio.panTo(q.x, q.z)
  }

  // ---- waves -------------------------------------------------------------------------------
  private launch(plan: ThreatPlan): void {
    const m = this.monsters[plan.monster]
    if (m.state === 'chase' || m.state === 'investigate' || m.state === 'search') return
    m.reset()
    const first = plan.route[0] ?? plan.patrol[0] ?? plan.spawn
    m.place(plan.spawn.x, plan.spawn.z, Math.atan2(first.x - plan.spawn.x, first.z - plan.spawn.z))
    if (plan.persistent) {
      const c = LM_GRAVE
      m.setLeash(c.x, c.z, M.kinds.sentinel.leash)
      m.startPatrol(plan.patrol)
    } else {
      m.setPatrolRoute(plan.patrol)
      m.setLife(plan.seconds + 25)
      m.startScript({ route: plan.route, then: plan.then })
    }
    this.stride[plan.monster] = 0
    const a = this.h.audio
    const q = this.audible(plan.spawn.x, plan.spawn.z)
    if (plan.cue === 'gravel') a.monsterStep(q.x, q.z, 'lurker', false)
    else if (plan.cue === 'thunder') a.overheadStep(1.4)
    else if (plan.cue === 'rush') a.stalkerRush(q.x, q.z)
    else if (plan.cue === 'iron') a.hollowChime(0, 1)
  }
  private onWaypoint(m: Monster, name: string): void {
    const h = this.h
    if (name === 'door') {
      h.audio.doorSlam()
      h.world.rig.gates.house_door?.setOpen(true)
    } else if (name === 'upstairs') {
      this.overhead = { left: T.houseUpstairsSeconds, step: 0, exposed: 0 }
    } else if (name === 'upstairs_done') {
      this.overhead = null
      if (this.zoneId === 'bedroom') {
        if (!this.hiding.hidden) this.catch(m, 'search')
        else if (this.roll(this.hiding.spotId!)) this.catch(m, 'search')
      }
    } else if (name === 'hatch_done') {
      if (this.zoneId === 'cellar' && this.roll('house_cellar')) this.catch(m, 'search')
    }
  }
  private catch(m: Monster, how: 'contact' | 'search'): void {
    if (this.caught) return
    const by = this.audible(m.x, m.z)
    if (this.h.quest.busy) {
      this.pendingCaught = { by, how }
      return
    }
    this.fire(by, how)
  }
  /** A church hunter got the player: its position is already in church-pocket coordinates. */
  private catchRaw(m: Monster, how: 'contact' | 'search'): void {
    if (this.caught) return
    const by = { x: m.x, z: m.z }
    if (this.h.quest.busy) {
      this.pendingCaught = { by, how }
      return
    }
    this.fire(by, how)
  }
  private fire(by: { x: number; z: number }, how: 'contact' | 'search'): void {
    if (this.caught) return
    this.caught = true
    this.caughtBy = by
    this.pendingCaught = null
    this.onCaught?.(by, how)
  }

  // ---- per frame ---------------------------------------------------------------------------
  update(dt: number): void {
    const h = this.h
    this.time += dt
    if (this.caught) {
      this.updateViews(dt)
      return
    }
    if (this.pendingCaught && !h.quest.busy) this.fire(this.pendingCaught.by, this.pendingCaught.how)
    if (this.caught) return
    // coin-triggered beats
    this.director.update(dt)
    for (const e of this.director.drain()) {
      if (e.type === 'warning') {
        h.ui.showThreat(STORY.hud.monsterIncomingWarning, e.plan.note, T.warningSeconds)
        h.audio.hollowChime(0, 0.8)
      } else this.launch(e.plan)
    }
    // hiding tells
    this.hiding.update(dt, this.air)
    if (this.tellLeft > 0) this.tellLeft -= dt
    for (const e of this.hiding.drain()) {
      if (e.type === 'tell') {
        this.tellLeft = 0.9
        h.audio.hideTell(e.kind)
      }
    }
    // monsters
    let nearest: Monster | null = null
    let fear = 0
    for (const k of KINDS) {
      const m = this.monsters[k]
      if (!m.active) continue
      m.update(dt)
      for (const e of m.drain()) this.onMonsterEvent(m, e)
      if (this.caught || this.pendingCaught) break
      const d = m.distance
      if (m.state !== 'dormant') {
        const f = clamp(1 - d / CONFIG.audio.heartbeatNearRadius, 0, 1)
        fear = Math.max(fear, Math.pow(f, 1.1) * (STATE_FEAR[m.state] ?? 0.5))
        if (!nearest || d < nearest.distance) nearest = m
      }
      this.footsteps(m, k, dt)
    }
    for (const k of KINDS) {
      if (this.caught || this.pendingCaught) break
      const m = this.churchMonsters[k]
      if (!m.active) continue
      m.update(dt)
      for (const e of m.drain()) this.onChurchEvent(m, e)
      if (this.caught || this.pendingCaught) break
      if (m.state !== 'dormant' && this.zoneId === 'church') {
        const f = clamp(1 - m.distance / CONFIG.audio.heartbeatNearRadius, 0, 1)
        fear = Math.max(fear, Math.pow(f, 1.1) * (STATE_FEAR[m.state] ?? 0.5))
        if (!nearest || m.distance < nearest.distance) nearest = m
      }
      this.churchFootsteps(m, k, dt)
    }
    this.fear = this.hiding.hidden || this.churchSafe() ? fear * 0.85 : fear
    this.updateOverhead(dt)
    this.updateBreath(nearest)
    this.updateBell(dt, nearest)
    this.updateViews(dt)
  }
  private onMonsterEvent(m: Monster, e: MonsterEvent): void {
    if (e.type === 'caught') this.catch(m, e.how)
    else if (e.type === 'waypoint') this.onWaypoint(m, e.name)
    else if (e.type === 'state' && e.to === 'chase') this.h.ui.pulseThreatTick(this.panOf(m.x, m.z))
  }
  private footsteps(m: Monster, k: MonsterKind, dt: number): void {
    if (m.speed < 0.3 || !m.visible) {
      this.stride[k] = 0
      return
    }
    const running = m.state === 'chase' || m.speed > 4
    this.stride[k] += m.speed * dt
    const len = running ? 2.7 : 1.9
    if (this.stride[k] >= len) {
      this.stride[k] -= len
      const q = this.audible(m.x, m.z)
      this.h.audio.monsterStep(q.x, q.z, k, running)
    }
  }
  private updateOverhead(dt: number): void {
    const o = this.overhead
    if (!o) return
    o.left -= dt
    o.step -= dt
    if (o.step <= 0) {
      o.step = 0.75 + Math.random() * 0.4
      this.h.audio.overheadStep(0.7 + Math.random() * 0.4)
    }
    // standing in the bedroom in plain sight while he searches it
    if (this.zoneId === 'bedroom' && !this.hiding.hidden) {
      o.exposed += dt
      if (o.exposed > 3) this.catch(this.monsters.caretaker, 'search')
    } else o.exposed = 0
  }
  private updateBreath(nearest: Monster | null): void {
    const a = this.h.audio
    if (!nearest || !nearest.visible || nearest.state === 'dormant') {
      a.monsterBreath(0, 0)
      return
    }
    const level = clamp(1 - nearest.distance / T.breathRange, 0, 1)
    const church = this.isChurchMonster(nearest)
    a.monsterBreath(level, level > 0 ? (church ? a.panTo(nearest.x, nearest.z) : this.panOf(nearest.x, nearest.z)) : 0)
  }
  /** Coin of Hollow Iron: a soft directional chime when something comes close to your cover. */
  private updateBell(dt: number, nearest: Monster | null): void {
    this.bellT = Math.max(0, this.bellT - dt)
    const z = this.zoneId
    const sheltered = this.hiding.hidden || (!!z && SHELTERED.has(z)) || this.churchSafe()
    if (!sheltered || !this.h.quest.powers.isActive('coin_bell') || !nearest || this.bellT > 0) return
    if (nearest.distance > S.bellWarnRadius) return
    const pan = this.isChurchMonster(nearest) ? this.h.audio.panTo(nearest.x, nearest.z) : this.panOf(nearest.x, nearest.z)
    this.h.audio.hollowChime(pan, 1 - nearest.distance / S.bellWarnRadius * 0.6)
    this.h.ui.pulseThreatTick(pan)
    this.bellT = S.bellChimeSeconds
  }
  private updateViews(dt: number): void {
    const w = this.h.world
    for (const k of KINDS) {
      const m = this.monsters[k]
      const v = this.views[k]
      if (!m.active) {
        if (v.group.visible) v.group.visible = false
        continue
      }
      v.update(m, w.groundY(m.x, m.z), this.time, dt)
    }
    for (const k of KINDS) {
      const m = this.churchMonsters[k]
      const v = this.churchViews[k]
      if (!m.active) {
        if (v.group.visible) v.group.visible = false
        continue
      }
      v.update(m, 0, this.time, dt)
    }
  }

  // ---- Phase 4: the church assault -----------------------------------------------------------
  private get churchParts(): ChurchParts | undefined {
    return this.h.world.rig.parts.church as ChurchParts | undefined
  }
  private isChurchMonster(m: Monster): boolean {
    return this.churchMonsters[m.kind] === m
  }
  /** The church pocket as the hunters walk it: its own walls and pews, its own line of sight. */
  private churchWorld(): MonsterWorld {
    const zone = this.h.world.pockets.church.zone
    const clampZ = zone.clamp
    return {
      isDeep: () => false,
      resolve: (x, z, r) => {
        const q = zone.colliders.resolve(x, z, r)
        const c = clampZ ? clampZ(q.x, q.z) : q
        return { x: c.x, z: c.z, hit: q.hit || c.x !== q.x || c.z !== q.z }
      },
      sees: (x0, z0, x1, z1) => {
        const sight = this.churchParts?.sight
        if (!sight) return true
        const d = Math.hypot(x1 - x0, z1 - z0)
        const n = Math.ceil(d / 0.35)
        for (let i = 1; i < n; i++) {
          const t = i / n
          if (sight.resolve(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, 0.1).hit) return false
        }
        return true
      },
    }
  }
  /** What a church hunter perceives: the player where they really stand in the church (or nowhere). */
  churchPercept(): Percept {
    const p = this.h.player
    if (this.zoneId !== 'church') {
      const d = churchInterior.doors
      return { x: d.x, z: d.z + 4000, hidden: true, spotId: null, noise: 0, lit: false, ember: false, inDeep: false }
    }
    const safe = this.churchSafe()
    const hidden = this.hiding.hidden || safe
    return {
      x: p.x,
      z: p.z,
      hidden,
      spotId: this.hiding.spotId,
      noise: this.hiding.hidden ? Math.max(this.hiding.noise, this.tellLeft > 0 ? S.tellRadius : 0) : safe ? 0 : p.noiseRadius,
      lit: this.h.flashlight.battery.on && !hidden,
      ember: this.h.quest.powers.isActive('coin_ember'),
      inDeep: false,
    }
  }
  private onChurchEvent(m: Monster, e: MonsterEvent): void {
    if (e.type === 'caught') this.catchRaw(m, e.how)
    else if (e.type === 'waypoint' && e.name === 'strike') this.onChurchStrike?.(m.kind)
    else if (e.type === 'gone') {
      this.churchViews[m.kind].group.visible = false
      this.onChurchGone?.(m.kind)
    } else if (e.type === 'state' && e.to === 'chase') this.h.ui.pulseThreatTick(this.h.audio.panTo(m.x, m.z))
  }
  private churchFootsteps(m: Monster, k: MonsterKind, dt: number): void {
    if (m.speed < 0.3 || !m.visible || this.zoneId !== 'church') {
      this.churchStride[k] = 0
      return
    }
    const running = m.state === 'chase' || m.speed > 4
    this.churchStride[k] += m.speed * dt
    const len = running ? 2.7 : 1.9
    if (this.churchStride[k] >= len) {
      this.churchStride[k] -= len
      this.h.audio.monsterStep(m.x, m.z, k, running)
    }
  }
  /** The next hunter comes through the church doors and walks the aisle to strike the ward. */
  launchChurchWave(wave: ChurchWave): Monster {
    const m = this.churchMonsters[wave.kind]
    m.reset()
    const door = churchInterior.aisle[0]!
    const next = wave.route[1] ?? wave.route[0]!
    m.place(door.x, door.z, Math.atan2(next.x - door.x, next.z - door.z))
    m.startScript({ route: wave.route, speed: m.profile.patrolSpeed * wave.speedScale, then: 'leave' })
    this.churchStride[wave.kind] = 0
    this.h.audio.doorSlam()
    return m
  }
  /** Rescue came (or a retry): every church hunter is gone at once. */
  clearChurch(): void {
    for (const k of KINDS) {
      this.churchMonsters[k].reset()
      this.churchViews[k].group.visible = false
      this.churchStride[k] = 0
    }
  }
  /** The Holy Ray draws every hunter of the village to the church: the open village falls quiet. */
  clearVillage(): void {
    this.director.reset()
    this.overhead = null
    for (const k of KINDS) {
      this.monsters[k].reset()
      this.views[k].group.visible = false
      this.stride[k] = 0
    }
  }
  /** The church hunter currently inside, if any. */
  get churchAttacker(): Monster | null {
    for (const k of KINDS) if (this.churchMonsters[k].active) return this.churchMonsters[k]
    return null
  }

  // ---- retry -------------------------------------------------------------------------------
  /** Forget everything: nobody hides, nobody hunts, every beat can be triggered again. */
  reset(): void {
    this.epoch++
    const p = this.h.player
    p.frozen = false
    p.eyeOverride = null
    p.floorOverride = null
    this.hiding.reset()
    this.director.reset()
    for (const k of KINDS) {
      this.monsters[k].reset()
      this.views[k].group.visible = false
      this.stride[k] = 0
    }
    this.clearChurch()
    this.caught = false
    this.caughtBy = null
    this.pendingCaught = null
    this.overhead = null
    this.tellLeft = 0
    this.bellT = 0
    this.fear = 0
    this.h.ui.setHideView(null)
    this.h.ui.resetStealthUi()
    this.h.audio.setMuffle(false)
    this.h.audio.resetPhase3()
  }
  /** Walkthrough hook: trigger a coin's beat at once (no delay). */
  debugWave(coinId: string): ThreatPlan | null {
    const plan = this.director.trigger(coinId)
    if (plan) this.director.update(T.startDelaySeconds + 0.01)
    return plan
  }
  /** Walkthrough hook: put a hunter right here, right now. */
  debugSpawn(kind: MonsterKind, x: number, z: number, mode: 'patrol' | 'chase' = 'patrol'): Monster {
    const m = this.monsters[kind]
    m.reset()
    m.place(x, z, 0)
    m.startPatrol([{ x, z }, { x: x + 4, z }])
    if (mode === 'chase') m.hear(this.perceivedPos().x, this.perceivedPos().z)
    return m
  }
  get stats(): { active: number; hidden: boolean; spot: string | null; fear: number } {
    return { active: KINDS.filter(k => this.monsters[k].active).length, hidden: this.hidden, spot: this.hiding.spotId, fear: this.fear }
  }
  dispose(): void {
    for (const u of this.unregister) u()
    this.unregister.length = 0
    for (const k of KINDS) {
      this.h.world.scene.remove(this.views[k].group)
      this.views[k].dispose()
      this.churchViews[k].dispose()
    }
  }
}
