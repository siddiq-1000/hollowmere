import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import { worldToPct } from '../core/util'
import type { AudioEngine } from './audio'
import type { InputMethod } from './controls'
import type { Interactions } from './items'
import type { MapScreen } from './map'
import type { Player, Zone } from './player'
import {
  ChainPuzzle,
  ChimePuzzle,
  ClueBoard,
  COIN_IDS,
  CoinPowers,
  clueRepairedMessage,
  LOCK_IDS,
  Progress,
  visibleMapMarks,
  type LockId,
} from './puzzles'
import type { CameraShake } from './shake'
import type { Ui } from './ui'
import { Colliders } from './world/collision'
import { insideHouse } from './world/floors'
import { bridge, church, clampToHollow, graveyard, house, lake, bridgePoint } from './world/layout'
import type { Pickup } from './world/rig'
import type { Pocket } from './world/interiors'
import type { World } from './world/world'
import { COIN_COLOURS } from './world/pickups'

const Q = CONFIG.quest
const PW = CONFIG.powers
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`

/** What the quest layer needs from the game. */
export type QuestHost = {
  ui: Ui
  audio: AudioEngine
  world: World
  player: Player
  interactions: Interactions
  map: MapScreen
  shake: CameraShake
  method(): InputMethod
  /** Called after the player was teleported (so the camera does not interpolate across the world). */
  teleported(): void
}

const interact = (text: string) => `${STORY.hud.interactPrompt} - ${text}`

/**
 * Phase 2 glue: registers every interactable (gates, pickups, post, hatch, chest, bells...), owns
 * the Progress / CoinPowers / ClueBoard rules, applies the coin powers and drives the HUD for them.
 * The rules themselves live in `puzzles.ts` and are unit tested; this file only connects them.
 */
export class Quest {
  readonly progress = new Progress()
  readonly powers = new CoinPowers()
  readonly board = new ClueBoard()
  readonly chain = new ChainPuzzle()
  readonly chime = new ChimePuzzle()
  /** True while a fade transition runs: input and interaction are ignored. */
  busy = false
  /** Phase 3 hook: an elemental coin was picked up (a wave is triggered by it). */
  onCoinCollected: ((coinId: string) => void) | null = null
  /** Phase 3 hook: a power was started. */
  onPowerStarted: ((coinId: string) => void) | null = null
  /** Phase 4 hook: use on the open church doors (walks into the church interior). */
  onChurchDoors: (() => void) | null = null
  /** Phase 4 hook: the Bell Key just unlocked the church doors. */
  onChurchUnlocked: (() => void) | null = null
  private readonly hollow: Zone
  private haulShown = 0
  private haulTarget = 0
  private emberFactor = 1
  private tremorTimer = 0
  private clock = 0
  private lastChime = -999
  private tollPlaying = false
  private firstCoinTold = false
  private slotKey = ['', '', '', '', '']
  private cryptHintShown = false
  private bellPoints: Array<{ x: number; y: number; z: number }> = []

  constructor(private readonly h: QuestHost) {
    this.hollow = {
      id: 'hollow',
      colliders: new Colliders(),
      floorY: 0.2,
      surface: 'stone',
      eye: Q.hollowCrouchEye,
      clamp: (x, z) => clampToHollow(x, z),
    }
    this.tremorTimer = this.nextTremor()
    this.registerGates()
    this.registerPickups()
    this.registerLake()
    this.registerBridge()
    this.registerHouse()
    this.registerCrypt()
    this.wire()
    this.refreshKeys()
    h.ui.setGold(0)
    for (let i = 1; i <= 5; i++) this.paintSlot(i, true)
  }

  private get w() {
    return this.h.world
  }
  private get ui() {
    return this.h.ui
  }
  private get audio() {
    return this.h.audio
  }
  private prompt(text: string): string {
    return this.ui.promptFor(this.h.method(), interact(text))
  }
  private nextTremor(): number {
    return PW.ambientTremorMinSeconds + Math.random() * (PW.ambientTremorMaxSeconds - PW.ambientTremorMinSeconds)
  }

  // ---- progress events -> HUD ----------------------------------------------------------------
  private wire(): void {
    const p = this.progress
    p.on('key', () => this.refreshKeys())
    p.on('unlock', () => this.refreshKeys())
    p.on('gold', () => this.ui.setGold(p.gold))
    p.on('letter', () => this.refreshMap())
  }

  private refreshKeys(): void {
    const owned = STORY.keyChain.map(k => this.progress.hasKey(k.id))
    const used = LOCK_IDS.map(id => this.progress.isUnlocked(id))
    this.ui.setKeys(owned, used)
  }

  private refreshMap(): void {
    const m = visibleMapMarks(this.progress)
    this.h.map.setMarks(m.numbered, m.sewage)
  }

  // ---- teleports -----------------------------------------------------------------------------
  /** Fade out, run `fn` (which moves the player), fade in. Input is blocked meanwhile. */
  async transition(fn: () => void, fadeOut = 0.45, fadeIn = 0.55, holdMs = 140): Promise<void> {
    if (this.busy) return
    this.busy = true
    await this.ui.fade(true, fadeOut)
    fn()
    this.h.teleported()
    await sleep(holdMs)
    await this.ui.fade(false, fadeIn)
    this.busy = false
  }

  enterPocket(p: Pocket): void {
    this.w.setPocket(p)
    this.h.player.place(p.enter.x, p.enter.z, p.enter.yaw, p.zone)
    this.h.player.pitch = 0
  }

  leavePocket(x: number, z: number, yaw: number): void {
    this.w.setPocket(null)
    this.h.player.place(x, z, yaw, null)
    this.h.player.pitch = 0
  }

  // ---- gates ---------------------------------------------------------------------------------
  private registerGates(): void {
    const { rig } = this.w
    for (const id of LOCK_IDS) {
      const gate = rig.gates[id]
      if (!gate) continue
      const def = STORY.gates[id]
      const isChurch = id === 'church_doors'
      this.h.interactions.register({
        id: `gate_${id}`,
        x: gate.x,
        z: gate.z,
        radius: id === 'house_door' ? 2.8 : 3.4,
        available: () => !gate.open || isChurch,
        prompt: () => this.prompt(gate.open ? (isChurch && this.onChurchDoors ? STORY.churchInterior.enterPrompt : 'Look inside') : def.prompt),
        onUse: () => this.useGate(id as LockId),
      })
    }
  }

  private useGate(id: LockId): void {
    if (this.busy) return
    const gate = this.w.rig.gates[id]!
    if (gate.open) {
      if (id === 'church_doors') {
        if (this.onChurchDoors) this.onChurchDoors()
        else this.ui.showMessage(STORY.churchLines.darkInside, 4200)
      }
      return
    }
    const r = this.progress.tryUnlock(id)
    if (!r.ok) {
      this.audio.lockedRattle()
      this.ui.showMessage(r.message)
      return
    }
    this.audio.gateOpen(id !== 'house_door')
    gate.setOpen(true)
    this.ui.showToast(STORY.pickups.gateOpened.replace('{gate}', STORY.gates[id].name))
    if (id === 'church_doors') this.onChurchUnlocked?.()
  }

  // ---- pickups -------------------------------------------------------------------------------
  private registerPickups(): void {
    for (const p of this.w.rig.pickups) this.registerPickup(p)
  }

  private registerPickup(p: Pickup): void {
    this.h.interactions.register({
      id: p.id,
      x: p.x,
      z: p.z,
      radius: p.radius ?? 2.4,
      zone: p.zone,
      available: () => !p.taken && (!p.when || p.when()),
      prompt: () => this.prompt(p.prompt),
      onUse: () => this.take(p),
    })
  }

  private take(p: Pickup): void {
    if (this.busy || p.taken) return
    const pr = this.progress
    switch (p.kind) {
      case 'key': {
        p.taken = true
        pr.giveKey(p.item)
        const def = STORY.keyChain.find(k => k.id === p.item)
        this.audio.keyChime()
        this.ui.showToast(STORY.pickups.keyTaken.replace('{keyName}', def?.name ?? 'strange'), 3200)
        break
      }
      case 'coin': {
        p.taken = true
        pr.giveCoin(p.item)
        this.powers.give(p.item)
        const idx = COIN_IDS.indexOf(p.item)
        const def = STORY.elementalCoins.find(c => c.id === p.item)
        this.audio.coinChime()
        this.ui.showToast(STORY.pickups.coinTaken.replace('{coinName}', def?.name ?? 'a coin').replace('{slot}', String(idx + 1)), 4200)
        this.paintSlot(idx + 1, true)
        if (!this.firstCoinTold) {
          this.firstCoinTold = true
          setTimeout(() => this.ui.showSubtitle(STORY.hud.useCoinPrompt, 4), 2200)
        }
        if (p.item === 'coin_earth') {
          this.h.shake.addTremor(1, PW.tremorSeconds)
          this.audio.tremor(1, PW.tremorSeconds)
        }
        this.onCoinCollected?.(p.item)
        break
      }
      case 'gold': {
        p.taken = true
        pr.addGold(1)
        this.audio.goldClink()
        this.ui.showToast(STORY.pickups.goldTaken)
        // the third coin in the fountain: the player speaks
        if (/^pickup_gold_\d$/.test(p.id) && this.w.rig.pickups.filter(q => /^pickup_gold_\d$/.test(q.id) && q.taken).length === CONFIG.coins.fountainGoldCoins) {
          setTimeout(() => this.ui.showSubtitle((STORY.acts[1] as unknown as { playerLines: { onTakeCoins: string } }).playerLines.onTakeCoins, 3.6), 600)
        }
        break
      }
      case 'bottle': {
        p.taken = true
        pr.flags.bottleTaken = true
        this.audio.pageRustle()
        this.ui.showToast(STORY.pickups.bottleTaken, 2400)
        this.openLetter()
        break
      }
    }
  }

  // ---- the letter ----------------------------------------------------------------------------
  private openLetter(): void {
    const L = Q.letter
    this.ui.openLetter(STORY.letter.lines, L.lineSeconds, L.blankLineSeconds, this.h.method(), () => this.afterLetter())
  }

  private afterLetter(): void {
    this.audio.pageRustle()
    this.progress.readLetter()
    this.ui.showSubtitle((STORY.acts[2] as unknown as { playerLines: { afterReadingBottle: string } }).playerLines.afterReadingBottle, 4.2)
  }

  get letterOpen(): boolean {
    return this.ui.letterOpen
  }

  // ---- lake: the mooring chain ---------------------------------------------------------------
  private registerLake(): void {
    this.h.interactions.register({
      id: 'boat-post',
      x: lake.post.x,
      z: lake.post.z,
      radius: 3.0,
      available: () => !this.chain.done,
      prompt: () => this.prompt(this.chain.running ? 'Pull the chain' : STORY.lakePuzzle.prompt),
      onUse: () => {
        if (this.busy) return
        if (this.chain.running) this.pullChain()
        else this.startChain()
      },
    })
  }

  private startChain(): void {
    this.chain.start()
    this.ui.showGauge(true, STORY.lakePuzzle.gaugeHint)
    this.audio.chainHaul()
  }

  private stopChain(): void {
    this.chain.cancel()
    this.ui.showGauge(false)
  }

  private pullChain(): void {
    const r = this.chain.pull()
    const part = this.w.rig.parts.lake
    this.haulTarget = this.chain.progress
    if (r === 'good') {
      this.audio.chainHaul()
      this.ui.showToast(STORY.lakePuzzle.pulled, 1400)
    } else if (r === 'slip') {
      this.audio.chainSlip()
      this.ui.showToast(STORY.lakePuzzle.slipped, 1400)
    } else if (r === 'done') {
      this.audio.chainHaul()
      this.haulTarget = 1
      part.state.done = true
      this.progress.flags.chainSolved = true
      this.ui.showGauge(false)
      this.ui.showMessage(STORY.lakePuzzle.done, 4200)
    }
  }

  // ---- bridge: the hollow under the arch ------------------------------------------------------
  private registerBridge(): void {
    this.h.interactions.register({
      id: 'bridge-rope',
      x: bridge.rope.x,
      z: bridge.rope.z,
      radius: 2.0,
      available: () => this.progress.isUnlocked('bridge_gate') || this.w.rig.gates.bridge_gate!.open,
      prompt: () => this.prompt(STORY.bridgeLines.ropePrompt),
      onUse: () => {
        if (this.busy) return
        const a = bridgePoint(2.4, 0.0)
        const b = bridgePoint(2.4, -1)
        const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z))
        void this.transition(() => {
          this.h.player.place(a.x, a.z, yaw, this.hollow)
          this.ui.showToast(STORY.bridgeLines.hollowNote, 2600)
        })
      },
    })
    const exit = bridgePoint(2.4, 0.95)
    this.h.interactions.register({
      id: 'hollow-exit',
      x: exit.x,
      z: exit.z,
      radius: 0.85,
      zone: 'hollow',
      prompt: () => this.prompt(STORY.bridgeLines.climbUpPrompt),
      onUse: () => {
        if (this.busy) return
        const up = bridgePoint(2.4, 0.0)
        const away = bridgePoint(2.4 - 1, 0.0)
        const yaw = Math.atan2(-(away.x - up.x), -(away.z - up.z))
        void this.transition(() => this.h.player.place(up.x, up.z, yaw, null))
      },
    })
  }

  // ---- house, cellar -------------------------------------------------------------------------
  private registerHouse(): void {
    const { rig } = this.w
    const hatch = rig.parts.house.hatch
    const cellar = this.w.pockets.cellar
    this.h.interactions.register({
      id: 'cellar-hatch',
      x: house.hatch.x,
      z: house.hatch.z,
      radius: 2.2,
      available: () => insideHouse(this.h.player.x, this.h.player.z),
      prompt: () => this.prompt(STORY.houseLines.cellarPrompt),
      onUse: () => {
        if (this.busy) return
        hatch.setOpen(true)
        this.audio.gateOpen(false)
        void (async () => {
          await sleep(700)
          await this.transition(() => this.enterPocket(cellar))
        })()
      },
    })
    this.h.interactions.register({
      id: 'cellar-stairs',
      x: cellar.exitSpot.x,
      z: cellar.exitSpot.z,
      radius: 1.9,
      zone: 'cellar',
      prompt: () => this.prompt(STORY.houseLines.stairsUpPrompt),
      onUse: () => {
        if (this.busy) return
        void this.transition(() => this.leavePocket(house.hatch.x, house.hatch.z + 1.5, 0))
      },
    })
    const chest = rig.parts.cellar.chest
    // Phase 3: the stairs up to the bedroom (wardrobe and bed), and back down
    const bedroomPocket = this.w.pockets.bedroom
    this.h.interactions.register({
      id: 'house-stairs',
      x: house.stairs.x,
      z: house.stairs.z,
      radius: 1.9,
      available: () => insideHouse(this.h.player.x, this.h.player.z),
      prompt: () => this.prompt(STORY.hiding.stairsUpPrompt),
      onUse: () => {
        if (this.busy) return
        this.audio.floorCreak()
        void this.transition(() => {
          this.enterPocket(bedroomPocket)
          this.ui.showToast(STORY.hiding.upstairsNote, 3600)
        })
      },
    })
    this.h.interactions.register({
      id: 'bedroom-stairs',
      x: bedroomPocket.exitSpot.x,
      z: bedroomPocket.exitSpot.z,
      radius: 1.7,
      zone: 'bedroom',
      prompt: () => this.prompt(STORY.hiding.stairsDownPrompt),
      onUse: () => {
        if (this.busy) return
        void this.transition(() => this.leavePocket(house.stairs.x, house.stairs.z, Math.PI))
      },
    })
    this.h.interactions.register({
      id: 'cellar-chest',
      x: chest.x,
      z: chest.z,
      radius: 2.3,
      zone: 'cellar',
      available: () => !chest.opened,
      prompt: () => this.prompt(STORY.houseLines.chestPrompt),
      onUse: () => {
        if (this.busy || chest.opened) return
        chest.setOpen(true)
        this.progress.flags.chestOpened = true
        this.audio.chestLid()
      },
    })
    // the torn page on the floor
    this.h.interactions.register({
      id: 'torn-page',
      x: house.page.x,
      z: house.page.z,
      radius: 1.9,
      available: () => insideHouse(this.h.player.x, this.h.player.z),
      prompt: () => this.prompt(STORY.houseLines.pageDustyPrompt),
      onUse: () => {
        this.audio.pageRustle()
        if (this.progress.clues.has('house_page')) this.ui.showMessage(`"${STORY.acts[2]!.tornPageText}"`, 4200)
        else this.ui.showMessage(STORY.houseLines.pageRead, 3200)
      },
    })
  }

  // ---- crypt ---------------------------------------------------------------------------------
  private registerCrypt(): void {
    const { rig } = this.w
    const crypt = this.w.pockets.crypt
    const door = rig.gates.crypt_door!
    const enter = () => {
      void this.transition(() => {
        this.enterPocket(crypt)
        this.chime.reset()
        if (!this.cryptHintShown && !this.chime.solved) {
          this.cryptHintShown = true
          setTimeout(() => this.ui.showMessage(STORY.cryptLines.hint, 4600), 900)
        }
      })
    }
    this.h.interactions.register({
      id: 'crypt-door',
      x: graveyard.cryptDoor.x,
      z: graveyard.cryptDoor.z,
      radius: 2.8,
      prompt: () => this.prompt(door.open ? STORY.cryptLines.enterPrompt : STORY.gates.crypt_door.prompt),
      onUse: () => {
        if (this.busy) return
        if (!door.open) {
          this.audio.gateOpen(true)
          door.setOpen(true)
          void sleep(1100).then(enter)
        } else enter()
      },
    })
    this.h.interactions.register({
      id: 'crypt-exit',
      x: crypt.exitSpot.x,
      z: crypt.exitSpot.z,
      radius: 1.7,
      zone: 'crypt',
      prompt: () => this.prompt(STORY.cryptLines.leavePrompt),
      onUse: () => {
        if (this.busy || this.tollPlaying) return
        void this.transition(() => this.leavePocket(graveyard.cryptDoor.x - 1.6, graveyard.cryptDoor.z, Math.PI / 2))
      },
    })
    const part = rig.parts.crypt
    this.h.interactions.register({
      id: 'crypt-rope',
      x: part.rope.x,
      z: part.rope.z,
      radius: 2.0,
      zone: 'crypt',
      prompt: () => this.prompt(STORY.cryptLines.tollPrompt),
      onUse: () => this.playToll(),
    })
    ;(part.bells as Array<{ x: number; z: number; ring(): void }>).forEach((b, i) => {
      this.h.interactions.register({
        id: `crypt-bell-${i}`,
        x: b.x,
        z: b.z,
        radius: 1.35,
        zone: 'crypt',
        available: () => !this.chime.solved,
        prompt: () => this.prompt(STORY.cryptLines.bellPrompt),
        onUse: () => this.strikeBell(i),
      })
    })
  }

  private async playToll(): Promise<void> {
    if (this.tollPlaying || this.busy) return
    this.tollPlaying = true
    const part = this.w.rig.parts.crypt
    const C = Q.chimes
    this.chime.reset()
    for (const i of C.sequence) {
      part.bells[i].ring()
      this.audio.bellTone(C.frequencies[i]!, 0.9)
      await sleep(C.stepSeconds * 1000)
    }
    this.tollPlaying = false
    this.lastChime = this.clock
  }

  private strikeBell(i: number): void {
    if (this.busy || this.tollPlaying) return
    const part = this.w.rig.parts.crypt
    part.bells[i].ring()
    this.audio.bellTone(Q.chimes.frequencies[i]!)
    this.lastChime = this.clock
    const r = this.chime.press(i)
    if (r === 'wrong') {
      this.audio.deny()
      setTimeout(() => this.ui.showMessage(STORY.cryptLines.wrong, 3200), 700)
    } else if (r === 'solved') {
      this.progress.flags.cryptSolved = true
      setTimeout(() => {
        this.audio.stoneSlide()
        part.niche.setOpen(true)
        this.ui.showMessage(STORY.cryptLines.solved, 3800)
      }, 900)
    }
  }

  // ---- coins ---------------------------------------------------------------------------------
  /** Keys 1-5 and a tap on the HUD slot. */
  pressSlot(n: number): void {
    if (this.busy || this.ui.letterOpen) return
    const id = this.powers.idForSlot(n)
    if (!id) return
    const r = this.powers.activate(id)
    const def = STORY.elementalCoins.find(c => c.id === id)
    if (r === 'locked') {
      this.ui.pressSlot(n)
      this.audio.deny()
    } else if (r === 'cooldown') {
      this.audio.deny()
      this.ui.showToast(STORY.hud.coinCooldownTemplate.replace('{coinName}', def?.name ?? 'Coin').replace('{seconds}', String(Math.ceil(this.powers.cooldownLeft(id)))), 1800)
    } else if (r === 'started') {
      this.audio.coinChime()
      this.startPower(id)
    }
  }

  private startPower(id: string): void {
    const p = this.h.player
    if (id === 'coin_bell') {
      this.ui.bellRing()
      this.pulseBeacons()
      this.showRoute(false)
    }
    this.sweepClues(id)
    this.ui.setPower(id)
    this.onPowerStarted?.(id)
    void p
  }

  private endPower(id: string): void {
    if (id === 'coin_bell') {
      this.w.beacons.show([], false)
      this.ui.setBellArrow(null)
      if (!this.board.isRestored('church_resonance')) this.h.map.setRoute(null)
    }
    if (this.activeCoin() === null) this.ui.setPower('')
  }

  private activeCoin(): string | null {
    for (const id of COIN_IDS) if (this.powers.isActive(id)) return id
    return null
  }

  /** Repair every clue of this coin that is in reach. */
  private sweepClues(coinId: string): void {
    const p = this.h.player
    if (p.zone && p.zone.id !== 'hollow') return
    for (const d of this.board.tryRestore(coinId, p.x, p.z)) {
      this.progress.restoreClue(d.id)
      this.w.rig.clues[d.id]?.setRestored(true)
      this.ui.showClue(clueRepairedMessage(d.result))
      if (d.id === 'house_page') this.audio.pageRustle()
      if (d.id === 'bridge_runes' || d.id === 'fountain_slab') this.audio.stoneSlide()
      if (d.id === 'church_resonance') this.showRoute(true)
    }
  }

  private pulseBeacons(): void {
    const p = this.h.player
    const pts: Array<{ x: number; y: number; z: number }> = []
    const near = (x: number, z: number) => Math.hypot(x - p.x, z - p.z) <= PW.pulseRadius
    for (const d of this.board.pending()) if (near(d.x, d.z)) pts.push({ x: d.x, y: this.w.groundY(d.x, d.z), z: d.z })
    const L = CONFIG.landmarks
    for (const k of ['lake', 'bridge', 'fountain', 'hauntedHouse', 'graveyard', 'church'] as const) {
      if (near(L[k].x, L[k].z)) pts.push({ x: L[k].x, y: this.w.groundY(L[k].x, L[k].z), z: L[k].z })
    }
    this.bellPoints = pts
    this.w.beacons.show(pts, true)
  }

  /** The map route towards the church: from the fountain along the church path, or from you. */
  private showRoute(sticky: boolean): void {
    const pts: Array<[number, number]> = []
    if (!sticky) {
      const me = worldToPct(this.h.player.x, this.h.player.z)
      pts.push([me.xPct, me.yPct])
    }
    for (const q of CONFIG.terrain.pathsPct.fountainToChurch) pts.push([q[0]!, q[1]!])
    pts.push([CONFIG.landmarks.church.xPct, CONFIG.landmarks.church.yPct])
    this.h.map.setRoute(pts, sticky)
  }

  // ---- slots ---------------------------------------------------------------------------------
  private paintSlot(n: number, force = false): void {
    const id = COIN_IDS[n - 1]!
    const st = this.powers.state(id)
    const f = Math.round(this.powers.fraction(id) * 100) / 100
    const secs = st === 'active' ? this.powers.activeLeft(id) : st === 'cooldown' ? this.powers.cooldownLeft(id) : 0
    const key = `${st}|${f}|${Math.ceil(secs)}`
    if (!force && this.slotKey[n - 1] === key) return
    this.slotKey[n - 1] = key
    this.ui.setCoinSlot(n, st, f, secs, hex(COIN_COLOURS[id] ?? 0xffffff))
  }

  // ---- frame ---------------------------------------------------------------------------------
  update(dt: number): void {
    this.clock += dt
    const p = this.h.player
    const w = this.w
    // coin timers
    for (const ev of this.powers.update(dt)) {
      if (ev.type === 'ended') this.endPower(ev.id)
      else {
        this.audio.coinReady()
        const n = COIN_IDS.indexOf(ev.id) + 1
        this.paintSlot(n, true)
      }
    }
    for (let i = 1; i <= 5; i++) this.paintSlot(i)
    // power effects
    const water = this.powers.isActive('coin_water')
    this.audio.mods.water = water
    this.audio.mods.waterStep = PW.waterFootstepScale
    this.audio.mods.reedStep = PW.waterReedStepScale
    p.noiseMultiplier = water ? PW.waterNoiseScale : 1
    this.h.shake.damp = this.powers.isActive('coin_earth') ? PW.shakeDamp : 1
    this.audio.mods.air = this.powers.isActive('coin_air')
    this.applyEmber(dt)
    // clues are repaired while their coin is active and you are close
    for (const id of COIN_IDS) if (this.powers.isActive(id)) this.sweepClues(id)
    // bell pulse: arrow to the church and a stable beacon set
    if (this.powers.isActive('coin_bell')) {
      const c = church.gate
      const dx = c.x - p.x
      const dz = c.z - p.z
      const fx = -Math.sin(p.yaw)
      const fz = -Math.cos(p.yaw)
      const rx = Math.cos(p.yaw)
      const rz = -Math.sin(p.yaw)
      this.ui.setBellArrow(Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz), Math.hypot(dx, dz))
    }
    // the chain puzzle
    if (this.chain.running) {
      this.chain.update(dt)
      this.ui.setGauge(this.chain.marker, Q.chain.zoneCentre, Q.chain.zoneHalfWidth, this.chain.pulls, Q.chain.pullsNeeded)
      if (Math.hypot(p.x - lake.post.x, p.z - lake.post.z) > Q.chain.cancelDistance) this.stopChain()
    }
    const part = w.rig.parts.lake
    if (Math.abs(this.haulShown - this.haulTarget) > 0.0005) {
      const k = Math.min(1, dt / Math.max(0.05, Q.chain.haulSeconds) * 1.2)
      this.haulShown += (this.haulTarget - this.haulShown) * k
      if (Math.abs(this.haulShown - this.haulTarget) < 0.003) this.haulShown = this.haulTarget
      part.setHaul(this.haulShown)
    }
    // the crypt latches again if you wander off mid-sequence
    if (!this.chime.solved && this.chime.pos > 0 && this.clock - this.lastChime > Q.chimes.resetSeconds) this.chime.reset()
    // ambient tremors, only in the open village
    if (!p.zone) {
      this.tremorTimer -= dt
      if (this.tremorTimer <= 0) {
        this.tremorTimer = this.nextTremor()
        this.h.shake.addTremor(0.8, PW.tremorSeconds)
        this.audio.tremor(0.7 * this.h.shake.damp + 0.1, PW.tremorSeconds)
      }
    }
    // light falls off inside the house
    const inside = !p.zone && insideHouse(p.x, p.z)
    this.dim += ((inside ? 0.3 : 1) - this.dim) * Math.min(1, dt * 3)
    w.setIndoorDim(this.dim)
  }

  private dim = 1

  private applyEmber(dt: number): void {
    const target = this.powers.isActive('coin_ember') ? PW.emberFogScale : 1
    const next = this.emberFactor + Math.sign(target - this.emberFactor) * Math.min(Math.abs(target - this.emberFactor), dt * ((1 - PW.emberFogScale) / PW.emberFogFade))
    if (next !== this.emberFactor) {
      const fog = this.w.scene.fog as { density: number }
      fog.density = (fog.density / this.emberFactor) * next
      this.emberFactor = next
    }
  }

  /** True when the player is indoors for audio purposes (house or any pocket). */
  get indoors(): boolean {
    const p = this.h.player
    return !!p.zone && p.zone.id !== 'hollow' ? true : !p.zone && insideHouse(p.x, p.z)
  }

  /** Esc, a lost pointer lock or walking away ends the chain puzzle. */
  cancelChain(): void {
    if (this.chain.running) this.stopChain()
  }

  /** The interact key while the letter is open closes it; while the chain runs, it pulls. */
  handleInteract(): boolean {
    if (this.ui.letterOpen) {
      this.ui.closeLetter()
      return true
    }
    if (this.busy) return true
    if (this.chain.running) {
      this.pullChain()
      return true
    }
    return false
  }

  /**
   * Retry after CAUGHT: every puzzle, key, coin, gate, pickup and clue goes back to how the game
   * began. The world's meshes and the audio graph are reused, so nothing is created or leaked.
   */
  reset(): void {
    this.busy = false
    this.progress.reset()
    this.powers.reset()
    this.board.reset()
    this.chain.reset()
    this.chime.resetAll()
    const { rig } = this.w
    for (const g of Object.values(rig.gates)) g.setOpen(false, true)
    for (const p of rig.pickups) p.taken = false
    for (const c of Object.values(rig.clues)) c.setRestored(false, true)
    const lakePart = rig.parts.lake
    lakePart.state.done = false
    lakePart.setHaul(0)
    this.haulShown = this.haulTarget = 0
    rig.parts.cellar.chest.setOpen(false)
    rig.parts.crypt.niche.setOpen(false)
    rig.parts.house.hatch.setOpen(false)
    rig.parts.church?.reset()
    this.w.setPocket(null)
    this.w.beacons.show([], false)
    this.bellPoints = []
    // fog and screen tints from the Ember and Hollow Iron coins
    const fog = this.w.scene.fog as { density: number }
    fog.density = fog.density / this.emberFactor
    this.emberFactor = 1
    this.ui.setPower('')
    this.ui.setBellArrow(null)
    this.ui.showGauge(false)
    this.h.map.setRoute(null)
    this.h.shake.damp = 1
    this.firstCoinTold = false
    this.cryptHintShown = false
    this.tollPlaying = false
    this.lastChime = -999
    this.tremorTimer = this.nextTremor()
    this.dim = 1
    this.refreshKeys()
    this.refreshMap()
    this.ui.setGold(0)
    for (let i = 1; i <= 5; i++) this.paintSlot(i, true)
  }

  /** Debug: the points the last bell pulse lit. */
  get lastBeaconCount(): number {
    return this.bellPoints.length
  }
}
