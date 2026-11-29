import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import type { AudioEngine } from './audio'
import { ChurchRules, type ChurchEndingId, type ChurchEvent, type DialChoice } from './church'
import type { InputMethod } from './controls'
import type { Interactions } from './items'
import type { MonsterKind } from './monster'
import type { Player } from './player'
import { COIN_IDS } from './puzzles'
import type { Quest } from './quest'
import type { CameraShake } from './shake'
import type { Stealth } from './stealth'
import type { Ui } from './ui'
import { lampFlicker, rayFlicker } from './scares'
import type { ChurchParts } from './world/churchInterior'
import { church, churchInterior, inBooth } from './world/layout'
import type { World } from './world/world'

const CH = CONFIG.church
const CI = churchInterior
const T = STORY.churchInterior

export type SanctuaryHost = {
  world: World
  player: Player
  quest: Quest
  stealth: Stealth
  ui: Ui
  audio: AudioEngine
  interactions: Interactions
  shake: CameraShake
  method(): InputMethod
}

/**
 * Phase 4 glue: the church interior, the hidden booth, the five-coin lock, the Holy Ray and its
 * ward, the dial, the one-by-one assault and the three endings. The rules live in `church.ts`
 * (pure, unit tested); this only connects them to the world, the HUD, the audio and the hunters.
 */
export class Sanctuary {
  readonly rules = new ChurchRules()
  /** An ending has come (the game shows the card). */
  onEnding: ((id: ChurchEndingId) => void) | null = null
  private autoEnterLeft = -1
  private wasInside = false
  private curtainTold = false
  private wardShown = false
  private flickerT = 0
  /** Phase 5: the ray level actually drawn this frame (with the flicker). */
  rayShown = 0
  private lineLeft = -1
  private lastHud = ''
  private readonly unregister: Array<() => void> = []

  constructor(private readonly h: SanctuaryHost) {
    h.quest.onChurchDoors = () => this.enter()
    h.quest.onChurchUnlocked = () => {
      this.autoEnterLeft = 1.1
    }
    h.stealth.churchSafe = () => this.rules.safe
    h.stealth.onChurchStrike = kind => this.onStrike(kind)
    h.stealth.onChurchGone = () => this.rules.assault.attackerGone()
    this.registerInteractions()
  }

  private get parts(): ChurchParts {
    return this.h.world.rig.parts.church as ChurchParts
  }
  private prompt(text: string): string {
    return this.h.ui.promptFor(this.h.method(), `${STORY.hud.interactPrompt} - ${text}`)
  }
  /** The player is in the church pocket. */
  get inside(): boolean {
    return this.h.player.zone?.id === 'church'
  }
  /** Standing inside the booth (not hiding). */
  get inBooth(): boolean {
    const p = this.h.player
    return this.inside && !this.h.stealth.hidden && inBooth(p.x, p.z)
  }

  // ---- entering and leaving -------------------------------------------------------------------
  /** Through the open church doors into the nave. */
  enter(): boolean {
    const q = this.h.quest
    const gate = this.h.world.rig.gates.church_doors
    if (q.busy || this.inside || !this.rules.enter(!!gate?.open)) return false
    this.autoEnterLeft = -1
    void q.transition(() => {
      q.enterPocket(this.h.world.pockets.church)
      this.h.audio.setPhoneInterior(CI.phone)
    }, 0.5, 0.7, 220).then(() => {
      if (this.inside) this.h.ui.showMessage(T.enterNote, 4200)
    })
    return true
  }
  /** Back out through the doors into the churchyard. */
  leave(): void {
    const q = this.h.quest
    if (q.busy) return
    this.h.ui.hideDial()
    void q.transition(() => {
      q.leavePocket(church.door.x, church.door.z + 2.4, Math.PI)
      this.h.audio.setPhoneInterior(null)
    })
  }

  private registerInteractions(): void {
    const reg = this.h.interactions
    const zone = 'church'
    this.unregister.push(
      reg.register({
        id: 'church-exit',
        x: CI.doors.x,
        z: CI.doors.z,
        radius: 2.4,
        zone,
        available: () => !this.rules.over,
        prompt: () => this.prompt(T.leavePrompt),
        onUse: () => this.leave(),
      }),
      reg.register({
        id: 'church-panel',
        x: CI.confessional.penitent.x,
        z: CI.confessional.penitent.z,
        radius: 1.5,
        zone,
        available: () => !this.rules.panelRevealed,
        prompt: () => this.prompt(T.panelPrompt),
        onUse: () => this.revealPanel(),
      }),
      reg.register({
        id: 'booth-socket',
        x: CI.booth.socket.x,
        z: CI.booth.socket.z,
        radius: 1.7,
        zone,
        available: () => this.rules.panelRevealed && this.rules.ray === 'dormant',
        prompt: () => this.prompt(STORY.hud.boothSocketPrompt),
        onUse: () => this.socket(),
      }),
      reg.register({
        id: 'booth-phone',
        x: CI.booth.phone.x,
        z: CI.booth.phone.z,
        radius: 1.7,
        zone,
        available: () => this.rules.panelRevealed && !this.rules.over && this.rules.callPhase !== 'connected',
        prompt: () => this.prompt(T.dialPrompt),
        onUse: () => this.usePhone(),
      }),
    )
  }

  // ---- the confessional, the lock, the phone ----------------------------------------------------
  revealPanel(): void {
    if (this.rules.revealPanel() !== 'revealed') return
    this.parts.panel.setOpen(true)
    this.h.audio.stoneSlide()
    this.h.audio.floorCreak()
    this.h.ui.showMessage(T.panelRevealed, 4600)
    this.h.ui.showClue(T.panelClue, 4200)
  }

  socket(): void {
    const r = this.rules.socket(this.h.quest.progress.coins)
    this.parts.sockets.setFilled([...this.rules.socketed])
    if (r.added.length) {
      this.h.audio.coinChime()
      const names = r.added.map(id => STORY.elementalCoins.find(c => c.id === id)?.name ?? id)
      this.h.ui.showToast(T.socketAdded.replace('{coinName}', names.join(', ')), 3200)
    } else this.h.audio.deny()
    if (!r.complete) this.h.ui.showMessage(T.socketMissing.replace('{count}', String(r.filled)), 3600)
  }

  usePhone(): void {
    const r = this.rules
    if (r.ray === 'charging') return this.h.ui.showMessage(T.holyRayCharging)
    if (r.ray !== 'active') return this.h.ui.showMessage(T.phoneDead, 3600)
    this.openDial()
  }

  openDial(): void {
    const ui = this.h.ui
    const opts = STORY.hud.dialOptions
    this.h.audio.callClick()
    ui.showDial(
      STORY.hud.boothDialPrompt,
      [
        { id: 'family', label: opts.family },
        { id: 'friend', label: opts.friend },
      ],
      this.goldText(),
      this.h.method() === 'touch' ? T.dialMenuTouch : T.dialMenuKeys,
      id => this.dial(id as DialChoice),
    )
    ui.setDialBusy(this.rules.callPhase !== 'idle')
  }

  private goldText(): string {
    return T.goldLeft.replace('{gold}', String(this.h.quest.progress.gold))
  }

  dial(choice: DialChoice): void {
    const ui = this.h.ui
    const res = this.rules.dial(choice, this.h.quest.progress)
    ui.setDialGold(this.goldText())
    if (res === 'dialing') {
      this.h.audio.dialRing()
      ui.setDialBusy(true)
      ui.showMessage(T.dialing, 3000)
    } else if (res === 'noGold') {
      this.h.audio.deny()
      this.h.audio.deadLine()
      ui.hideDial()
      ui.showMessage(T.noGold, 3200)
    }
  }

  // ---- per frame ----------------------------------------------------------------------------------
  update(dt: number): void {
    const h = this.h
    const r = this.rules
    const inside = this.inside
    if (inside !== this.wasInside) {
      this.wasInside = inside
      h.audio.setPhoneInterior(inside ? CI.phone : null)
      if (!inside) {
        h.ui.hideDial()
        h.ui.setWard(null)
      }
    }
    if (this.autoEnterLeft > 0) {
      this.autoEnterLeft -= dt
      if (this.autoEnterLeft <= 0) {
        if (!this.enter()) this.autoEnterLeft = h.quest.busy ? 0.3 : -1
      }
    }
    r.setInBooth(this.inBooth)
    r.update(dt, h.quest.progress)
    for (const e of r.drain()) this.onEvent(e)
    // the light under the curtain
    if (inside && !this.curtainTold && !r.panelRevealed) {
      const p = h.player
      if (Math.hypot(p.x - CI.confessional.penitent.x, p.z - CI.confessional.penitent.z) < 4.5) {
        this.curtainTold = true
        h.ui.showMessage(T.curtainNote, 3800)
      }
    }
    // the dial closes when you step out of the booth
    if (h.ui.dialOpen && (!this.inBooth || r.over)) h.ui.hideDial()
    // visuals
    // Phase 5: the ray (and the church lamps) stutter while it charges and burns
    this.flickerT += dt
    this.rayShown = rayFlicker(this.flickerT, r.rayLevel)
    this.parts.ray.setLevel(this.rayShown)
    h.world.setPocketLampScale(inside ? lampFlicker(this.flickerT, r.rayLevel) : 1)
    const ward = r.shieldActive
    if (ward !== this.wardShown) {
      this.wardShown = ward
      this.parts.ward.setOn(ward)
    }
    h.ui.setWard(inside && ward ? (this.inBooth ? STORY.hud.boothShieldActiveText : T.outsideWard) : null)
    // the call
    let hud = ''
    if (r.callPhase === 'dialing') hud = T.dialing
    else if (r.callPhase === 'connected') hud = T.countdown.replace('{seconds}', String(Math.ceil(r.arrivalLeft)))
    if (hud !== this.lastHud) {
      this.lastHud = hud
      h.ui.setCallHud(hud || null)
    }
    if (this.lineLeft > 0) {
      this.lineLeft -= dt
      if (this.lineLeft <= 0) h.ui.showMessage(r.tainted ? T.wrongVoice : T.lineOpen, 3600)
    }
  }

  private onEvent(e: ChurchEvent): void {
    const { ui, audio, shake, stealth } = this.h
    switch (e.type) {
      case 'rayCharging':
        audio.holyRayCharge(CONFIG.holyRay.chargeDurationSeconds)
        ui.showMessage(T.holyRayCharging, 3800)
        shake.addTremor(0.45, CONFIG.holyRay.chargeDurationSeconds)
        break
      case 'rayActive':
        audio.holyRayStrike()
        shake.addTremor(1, 1.2)
        stealth.clearVillage()
        ui.showThreat(STORY.hud.holyRayWarning, STORY.hud.boothShieldActiveText, 5)
        break
      case 'wave': {
        stealth.launchChurchWave(e.wave)
        const name = (STORY.monsters as Record<string, { name: string }>)[e.wave.kind]?.name ?? e.wave.kind
        ui.showThreat(T.waveTitle, T.waveNote.replace('{name}', name).replace('{n}', String(e.wave.n)), 3.2)
        break
      }
      case 'answered':
        audio.callClick()
        audio.phoneSilenced = true
        ui.hideDial()
        ui.showSubtitle(e.choice === 'family' ? T.answeredFamily : T.answeredFriend, 4.2)
        this.lineLeft = 4.6
        break
      case 'noAnswer':
        audio.deadLine()
        ui.setDialBusy(false)
        ui.setDialGold(this.goldText())
        if (e.goldLeft < CONFIG.coins.costPerCallAttempt) {
          ui.hideDial()
          ui.showMessage(`${T.noAnswer} ${T.noGold}`, 3600)
        } else ui.showMessage(T.noAnswer, 3000)
        break
      case 'breach':
        audio.deny()
        ui.showMessage(T.outsideWard, 3200)
        break
      case 'arrived':
        stealth.clearChurch()
        this.parts.headlights.start()
        ui.headlightSweep(CH.headlightSeconds)
        audio.headlights()
        ui.setCallHud(null)
        ui.showMessage(T.headlights, CH.headlightSeconds * 1000)
        break
      case 'ending':
        ui.hideDial()
        this.onEnding?.(e.id)
        break
    }
  }

  /** Phase 6: the ward strike shook the survivor (inside the church). */
  onStrikeFelt: (() => void) | null = null
  private onStrike(kind: MonsterKind): void {
    const { audio, ui, shake, player } = this.h
    this.parts.ward.flash()
    const m = this.h.stealth.churchMonsters[kind]
    audio.wardStrike(audio.panTo(m.x, m.z))
    shake.addTremor(this.inside ? 0.7 : 0.1, 0.45)
    if (this.inside) this.onStrikeFelt?.()
    if (this.inside) {
      ui.setWard(this.inBooth ? STORY.hud.boothShieldActiveText : T.outsideWard, true)
      if (this.inBooth) ui.showToast(T.strike, 1200)
    }
    void player
  }

  /** Every coin is in the lock (debug/walkthrough helper). */
  get socketsFull(): boolean {
    return this.rules.socketed.size === COIN_IDS.length
  }

  /** Retry: the church, the booth, the ray, the call and its HUD back to how they began. */
  reset(): void {
    this.rules.reset()
    this.flickerT = 0
    this.rayShown = 0
    this.h.world.setPocketLampScale(1)
    this.autoEnterLeft = -1
    this.wasInside = false
    this.curtainTold = false
    this.wardShown = false
    this.lineLeft = -1
    this.lastHud = ''
    this.h.ui.resetChurchUi()
    this.h.audio.resetPhase4()
    this.h.stealth.clearChurch()
  }

  dispose(): void {
    for (const u of this.unregister) u()
  }
}
