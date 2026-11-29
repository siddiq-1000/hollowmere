import * as THREE from 'three'
import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import type { AudioEngine } from './audio'
import type { InputMethod } from './controls'
import { GraveTrap } from './graveTrap'
import type { Interactions } from './items'
import type { Player } from './player'
import type { Quest } from './quest'
import { WindowGlimpse } from './scares'
import { SewerRules, sewerArrivals, sewerEnds, sewerLadders, tunnelFraction, tunnelToWorld, type SewerEnd } from './sewer'
import type { CameraShake } from './shake'
import type { Stealth } from './stealth'
import type { Ui } from './ui'
import { pocketAnchor } from './world/layout'
import type { Phase5Parts } from './world/phase5'
import { houseAnchors } from './world/landmarks/hauntedHouse'
import type { World } from './world/world'

const SW = CONFIG.sewer
const SC = CONFIG.scares
const GT = CONFIG.graveTrap
const T = STORY.sewerLines
const interact = (text: string) => `${STORY.hud.interactPrompt} - ${text}`
const rand = (a: number, b: number) => a + Math.random() * (b - a)

export type Phase5Host = {
  world: World
  player: Player
  quest: Quest
  stealth: Stealth
  ui: Ui
  audio: AudioEngine
  interactions: Interactions
  shake: CameraShake
  camera: THREE.Camera
  method(): InputMethod
  /** True while the game is in its 'playing' state. */
  playing(): boolean
}

/**
 * Phase 5 glue: the sewage escape tunnel (fountain manhole <-> church-side grate, both opened only
 * by the Bell Key), the third-grave trap that leads to the SECRET ending, the rare shadow in the
 * haunted house window, the figure in the tunnel and the pre-scare silences. The rules live in
 * `sewer.ts`, `graveTrap.ts` and `scares.ts` (unit tested); this file connects them.
 */
export class Phase5 {
  readonly sewer = new SewerRules()
  readonly trap = new GraveTrap()
  readonly glimpse = new WindowGlimpse()
  /** Fired when the trap's ending is due (the game shows the SECRET card). */
  onSecret: (() => void) | null = null
  /** Debug counters for the walk scripts. */
  stats = { glimpses: 0, figures: 0, drips: 0, knocks: 0, trips: 0 }
  private unregister: Array<() => void> = []
  private timers: number[] = []
  private dripT = 0
  private knockT = 0
  private figureShown = false
  private enterTold = false
  private whisperIdx = 0
  private readonly cam = new THREE.Vector3()
  private readonly dir = new THREE.Vector3()
  private readonly to = new THREE.Vector3()
  private readonly windowPos: THREE.Vector3

  constructor(private readonly h: Phase5Host) {
    const cw = houseAnchors.candleWindow
    const L = CONFIG.landmarks.hauntedHouse
    this.windowPos = new THREE.Vector3(cw.x, h.world.heightAt(L.x, L.z) + cw.y, cw.z)
    this.registerSewer()
    this.registerGrave()
    this.resetTimers()
  }

  private get parts(): Phase5Parts {
    return this.h.world.rig.parts.phase5 as Phase5Parts
  }
  private prompt(text: string): string {
    return this.h.ui.promptFor(this.h.method(), interact(text))
  }
  private hasBell(): boolean {
    return this.h.quest.progress.hasKey('bell_key')
  }
  private later(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms))
  }
  private resetTimers(): void {
    this.dripT = rand(SW.dripMinSeconds, SW.dripMaxSeconds)
    this.knockT = rand(SW.knockMinSeconds, SW.knockMaxSeconds)
  }

  /** True while the trap is playing out (input frozen, hunters held). */
  get locked(): boolean {
    return this.trap.state !== 'idle'
  }
  get inSewer(): boolean {
    return this.h.player.zone?.id === 'sewer'
  }
  /** Where the map dot goes while underground (along the dashed route), or null above ground. */
  mapPosition(): { x: number; z: number } | null {
    return this.inSewer ? tunnelToWorld(this.h.player.x) : null
  }

  // ---- the sewage tunnel ---------------------------------------------------------------------
  private registerSewer(): void {
    const { interactions } = this.h
    const F = sewerEnds.fountain
    const G = sewerEnds.church
    this.unregister.push(
      interactions.register({
        id: 'sewer-manhole',
        x: F.x,
        z: F.z,
        radius: SW.useRadius,
        prompt: () => this.prompt(this.parts.manhole.open ? T.descendPrompt : T.manholePrompt),
        onUse: () => this.useTop('fountain'),
      }),
      interactions.register({
        id: 'sewer-grate',
        x: G.x,
        z: G.z,
        radius: SW.useRadius,
        prompt: () => this.prompt(this.parts.grate.open ? T.descendPrompt : T.gratePrompt),
        onUse: () => this.useTop('church'),
      }),
      interactions.register({
        id: 'sewer-ladder-fountain',
        x: sewerLadders.fountain.x,
        z: sewerLadders.fountain.z,
        radius: 1.9,
        zone: 'sewer',
        prompt: () => this.prompt(T.climbFountain),
        onUse: () => this.climbOut('fountain'),
      }),
      interactions.register({
        id: 'sewer-ladder-church',
        x: sewerLadders.church.x,
        z: sewerLadders.church.z,
        radius: 1.9,
        zone: 'sewer',
        prompt: () => this.prompt(T.climbChurch),
        onUse: () => this.climbOut('church'),
      }),
    )
  }

  /** E on the manhole or the grate from above. */
  useTop(end: SewerEnd): 'locked' | 'unlocked' | 'pass' | 'busy' {
    if (this.h.quest.busy || this.locked) return 'busy'
    const r = end === 'church' ? this.sewer.useGrate(this.hasBell()) : this.sewer.useManhole(this.hasBell())
    const { ui, audio } = this.h
    if (r === 'locked') {
      audio.deny()
      ui.showMessage(end === 'church' ? T.grateLocked : T.manholeSealed, 4200)
      ui.glitchBurst(ui.root.querySelector<HTMLElement>('#message')!, 0.35)
      return r
    }
    if (r === 'unlocked') {
      const part = end === 'church' ? this.parts.grate : this.parts.manhole
      part.setOpen(true)
      audio.sewerHatch(end === 'church')
      ui.showMessage(end === 'church' ? T.grateUnlocked : T.manholeOpen, 3400)
      this.later(1300, () => this.descend(end))
      return r
    }
    this.descend(end)
    return r
  }

  private descend(end: SewerEnd): void {
    if (!this.h.playing()) return
    const q = this.h.quest
    if (this.h.stealth.hidden) this.h.stealth.leave()
    void q.transition(() => {
      const pocket = this.h.world.pockets.sewer
      const a = sewerArrivals[end]
      q.enterPocket({ ...pocket, enter: a })
      this.sewer.entered()
      this.stats.trips++
      this.syncAnchor()
      if (!this.enterTold) {
        this.enterTold = true
        this.later(700, () => this.h.ui.showMessage(T.enterNote, 3600))
      }
    }, 0.5, 0.7, 260)
  }

  /** E on a ladder inside the tunnel. */
  climbOut(end: SewerEnd): 'locked' | 'unlocked' | 'pass' | 'busy' {
    if (this.h.quest.busy || this.locked) return 'busy'
    const r = this.sewer.climbOut(end, this.hasBell())
    if (r === 'locked') {
      this.h.audio.deny()
      this.h.ui.showMessage(end === 'church' ? T.grateLocked : T.manholeSealed, 3600)
      return r
    }
    const part = end === 'church' ? this.parts.grate : this.parts.manhole
    if (!part.open) {
      part.setOpen(true, true)
      this.h.audio.sewerHatch(end === 'church')
    }
    const top = sewerEnds[end]
    // step off the hatch, facing away from it along the route
    const other = sewerEnds[end === 'church' ? 'fountain' : 'church']
    const dx = top.x - other.x
    const dz = top.z - other.z
    const d = Math.hypot(dx, dz) || 1
    const x = top.x + (dx / d) * 1.8
    const z = top.z + (dz / d) * 1.8
    const yaw = Math.atan2(-dx, -dz)
    void this.h.quest.transition(() => this.h.quest.leavePocket(x, z, yaw), 0.5, 0.6, 220)
    return r
  }

  private syncAnchor(): void {
    const a = tunnelToWorld(this.h.player.x)
    pocketAnchor.sewer!.x = a.x
    pocketAnchor.sewer!.z = a.z
  }

  private updateSewer(dt: number): void {
    if (!this.inSewer) return
    this.syncAnchor()
    const { audio, player } = this.h
    this.dripT -= dt
    if (this.dripT <= 0) {
      this.dripT = rand(SW.dripMinSeconds, SW.dripMaxSeconds)
      audio.sewerDrip(rand(-0.8, 0.8))
      this.stats.drips++
    }
    this.knockT -= dt
    if (this.knockT <= 0) {
      this.knockT = rand(SW.knockMinSeconds, SW.knockMaxSeconds)
      audio.sewerKnock(rand(-0.6, 0.6), 2 + Math.floor(Math.random() * 3))
      this.stats.knocks++
      // a line now and then, never twice in a row
      if (Math.random() < 0.5) {
        const lines = T.tunnelWhispers
        this.h.ui.showSubtitle(lines[this.whisperIdx++ % lines.length]!, 2.6)
      }
    }
    // once a run: halfway along, a figure under the far ladder, gone when the lamp steadies
    const f = tunnelFraction(player.x)
    if (!this.figureShown && Math.abs(f - 0.5) < 0.5 - SW.figureAtFraction) {
      this.figureShown = true
      const facingEast = player.forward.x > 0
      const end: SewerEnd = facingEast ? 'church' : 'fountain'
      const delay = audio.preScareDip(SC.dipSeconds * 0.8)
      this.later(delay, () => {
        if (!this.inSewer) return
        this.parts.figure.show(end, SW.figureSeconds)
        audio.glimpseSwell(0)
        this.stats.figures++
      })
    }
  }

  // ---- the third grave -----------------------------------------------------------------------
  private registerGrave(): void {
    const g = this.h.world.anchors.graveyard.thirdGrave
    this.unregister.push(
      this.h.interactions.register({
        id: 'third-grave',
        x: g.x + 1.15,
        z: g.z,
        radius: GT.radius,
        available: () => this.trap.state === 'idle',
        prompt: () => this.prompt(STORY.graveTrapLines.prompt),
        onUse: () => this.openThirdGrave(),
      }),
    )
  }

  /** E on the third grave from the gate. Elias told you not to. */
  /** Phase 6: the grave's trap sprang on the survivor (a pain cue). */
  onTrapSprung: (() => void) | null = null
  openThirdGrave(): boolean {
    if (this.h.quest.busy || !this.h.playing()) return false
    if (!this.trap.trigger()) return false
    const { ui, audio, shake } = this.h
    ui.setPrompt(null)
    if (this.h.stealth.hidden) this.h.stealth.leave()
    ui.showMessage(STORY.graveTrapLines.note, 900)
    // a breath of silence, then everything at once
    const delay = audio.preScareDip(0.45, 0.08)
    const events = this.trap.drain()
    this.later(delay, () => {
      for (const e of events) {
        if (e.type === 'glitch') {
          shake.addTremor(e.shake, e.seconds)
          this.onTrapSprung?.()
          audio.glitchSting()
          audio.stoneSlide()
        } else if (e.type === 'warning') {
          ui.showGlitchWarning(e.text, e.seconds)
        }
      }
    })
    return true
  }

  // ---- the haunted house window --------------------------------------------------------------
  private updateGlimpse(dt: number): void {
    const { player, stealth, camera } = this.h
    camera.getWorldPosition(this.cam)
    camera.getWorldDirection(this.dir)
    const to = this.to.copy(this.windowPos).sub(this.cam)
    const distance = to.length()
    const facing = distance > 0 ? to.divideScalar(distance).dot(this.dir) : 0
    const eligible = !player.zone && !stealth.hidden && stealth.fear < 0.6 && !this.h.quest.busy && !this.locked
    if (this.glimpse.update(dt, { distance, facing, eligible })) this.playGlimpse()
  }

  /** The shadow behind the candle window (also callable from the debug hook). */
  playGlimpse(): void {
    const { audio } = this.h
    const delay = audio.preScareDip()
    this.later(delay, () => {
      this.parts.windowShadow.play(SC.glimpseSeconds)
      audio.glimpseSwell(audio.panTo(this.windowPos.x, this.windowPos.z))
      this.stats.glimpses++
    })
  }

  // ---- per frame -----------------------------------------------------------------------------
  update(dt: number): void {
    if (this.trap.state === 'sprung') {
      this.trap.update(dt)
      for (const e of this.trap.drain()) if (e.type === 'ending') this.onSecret?.()
      return
    }
    this.updateSewer(dt)
    this.updateGlimpse(dt)
  }

  /** Retry: the tunnel locks again, the grave waits, the scares re-arm. Nothing is rebuilt. */
  reset(): void {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
    this.sewer.reset()
    this.trap.reset()
    this.glimpse.reset()
    this.parts.reset()
    this.figureShown = false
    this.enterTold = false
    this.whisperIdx = 0
    this.resetTimers()
    pocketAnchor.sewer!.x = sewerEnds.church.x
    pocketAnchor.sewer!.z = sewerEnds.church.z
    this.h.ui.hideGlitchWarning()
    this.h.audio.resetPhase5()
    this.stats = { glimpses: 0, figures: 0, drips: 0, knocks: 0, trips: 0 }
  }

  dispose(): void {
    for (const t of this.timers) clearTimeout(t)
    for (const u of this.unregister) u()
  }
}
