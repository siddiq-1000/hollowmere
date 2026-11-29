import * as THREE from 'three'
import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import { clamp, smoothstep } from '../core/util'
import { GameLoop } from '../engine/loop'
import { AudioEngine } from './audio'
import { Controls, type FrameInput } from './controls'
import { Flashlight } from './flashlight'
import { Interactions } from './items'
import { MapScreen } from './map'
import { Player, type MoveIntent } from './player'
import { Quest } from './quest'
import type { ChurchEndingId } from './church'
import { Phase5 } from './phase5'
import { Phase6 } from './phase6'
import type { Gender } from './survivor'
import { Sanctuary } from './sanctuary'
import { Settings, qualityProfile, type QualityProfile } from './settings'
import { CameraShake } from './shake'
import { Stealth } from './stealth'
import { Ui } from './ui'
import { createWorld, type World } from './world/world'
import { landmarkRegionAt, waterProximity } from './world/terrain'

export type GameState = 'title' | 'select' | 'cutscene' | 'prologue' | 'intro' | 'playing' | 'caught' | 'ended'
/** Phase 5: the church endings plus Ending 5, SECRET (the third grave). */
export type EndingId = ChurchEndingId | 'secret'

const LM = CONFIG.landmarks
const IDLE: MoveIntent = { moveX: 0, moveY: 0, run: false }
/** localStorage when the browser allows it (private mode / sandboxed iframes may throw). */
function safeStorage(): Storage | null {
  try {
    const s = window.localStorage
    const k = '__hm_probe'
    s.setItem(k, '1')
    s.removeItem(k)
    return s
  } catch {
    return null
  }
}
const angleDiff = (a: number, b: number): number => {
  const t = Math.PI * 2
  let d = (b - a) % t
  if (d > Math.PI) d -= t
  if (d < -Math.PI) d += t
  return d
}

/**
 * The whole game: renderer, camera, world, player, flashlight, audio, HUD, map. It owns the state
 * machine (title -> prologue -> intro -> playing) and a pause overlay that sits on top of it.
 */
export class Game {
  readonly renderer: THREE.WebGLRenderer
  readonly camera: THREE.PerspectiveCamera
  readonly world: World
  readonly player: Player
  readonly controls: Controls
  readonly flashlight: Flashlight
  readonly audio = new AudioEngine()
  readonly map: MapScreen
  readonly interactions = new Interactions()
  readonly shake = new CameraShake()
  /** Keys, gates, coins, clues, puzzles (Phase 2). */
  readonly quest: Quest
  /** Hiding, the hunters, the coin-triggered beats and the CAUGHT hand-off (Phase 3). */
  readonly stealth: Stealth
  /** The church interior, the hidden booth, the Holy Ray, the call and its endings (Phase 4). */
  readonly sanctuary: Sanctuary
  /** Phase 5: the sewage escape tunnel, the third-grave trap and the rare scripted scares. */
  readonly phase5: Phase5
  /** Phase 5: master volume, look sensitivity and graphics quality (pause overlay). */
  readonly settings: Settings
  /** Phase 6: survivor selection, the bus-stop cutscene and the survivor's voice. */
  readonly phase6: Phase6
  /** Which main ending was reached last (null while playing). */
  endingId: EndingId | null = null
  readonly loop: GameLoop
  state: GameState = 'title'
  paused = false
  time = 0
  /** Fixed-step interpolation state. */
  private prev = { x: 0, z: 0, eye: 0 }
  private cur = { x: 0, z: 0, eye: 0 }
  private frame: FrameInput | null = null
  private intent: MoveIntent = IDLE
  private introT = 0
  private introTimers: number[] = []
  private region: string | null = 'lake'
  private maxPR: number
  private pr: number
  private perf = { acc: 0, n: 0, since: 0 }
  private wasLocked = false
  private pausedAt = -1
  /** Set when a pointer-lock loss paused the game; the same Esc keydown must not toggle it back. */
  private lockPaused = false
  private spawnYaw: number
  private lastHeartbeat = 0
  private lastBreath = 0
  private disposed = false
  private caughtT = 0
  private endingAt = 0
  private endTimers: number[] = []

  constructor(readonly canvas: HTMLCanvasElement, readonly ui: Ui, readonly uiRoot: HTMLElement) {
    const R = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }))
    this.maxPR = Math.min(window.devicePixelRatio || 1, CONFIG.world.maxPixelRatio)
    this.pr = this.maxPR
    R.setPixelRatio(this.pr)
    R.outputColorSpace = THREE.SRGBColorSpace
    R.toneMapping = THREE.ACESFilmicToneMapping
    R.toneMappingExposure = CONFIG.lighting.exposure
    R.shadowMap.enabled = true
    R.shadowMap.type = THREE.PCFShadowMap
    R.setClearColor(CONFIG.lighting.fogColor)
    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, CONFIG.camera.near, CONFIG.camera.far)
    this.camera.rotation.order = 'YXZ'

    this.world = createWorld()
    this.world.scene.add(this.camera)
    const sp = this.world.anchors.spawn
    const br = LM.bridge
    this.spawnYaw = Math.atan2(-(br.x - sp.x), -(br.z - sp.z))
    this.player = new Player(this.world, sp.x, sp.z, this.spawnYaw)
    this.snapPrev()
    this.flashlight = new Flashlight(this.world.scene)
    this.controls = new Controls(canvas, uiRoot)
    this.controls.enabled = false
    this.map = new MapScreen(uiRoot)
    this.quest = new Quest({
      ui: this.ui,
      audio: this.audio,
      world: this.world,
      player: this.player,
      interactions: this.interactions,
      map: this.map,
      shake: this.shake,
      method: () => this.frame?.method ?? 'keyboard',
      teleported: () => this.snapPrev(),
    })
    this.stealth = new Stealth({
      world: this.world,
      player: this.player,
      flashlight: this.flashlight,
      audio: this.audio,
      ui: this.ui,
      quest: this.quest,
      interactions: this.interactions,
      method: () => this.frame?.method ?? 'keyboard',
    })
    this.stealth.onCaught = by => this.onCaught(by)
    this.sanctuary = new Sanctuary({
      world: this.world,
      player: this.player,
      quest: this.quest,
      stealth: this.stealth,
      ui: this.ui,
      audio: this.audio,
      interactions: this.interactions,
      shake: this.shake,
      method: () => this.frame?.method ?? 'keyboard',
    })
    this.sanctuary.onEnding = id => this.onEnding(id)
    this.phase5 = new Phase5({
      world: this.world,
      player: this.player,
      quest: this.quest,
      stealth: this.stealth,
      ui: this.ui,
      audio: this.audio,
      interactions: this.interactions,
      shake: this.shake,
      camera: this.camera,
      method: () => this.frame?.method ?? 'keyboard',
      playing: () => this.state === 'playing',
    })
    this.phase5.onSecret = () => this.onEnding('secret')
    this.settings = new Settings(safeStorage())
    this.settings.onChange((st, changed) => {
      this.applySettings(changed === 'quality')
      this.ui.showSettings(st)
    })
    this.ui.bindSettings(this.settings.state, {
      volume: v => this.settings.setVolume(v),
      sensitivity: v => this.settings.setSensitivity(v),
      quality: q => this.settings.setQuality(q),
    })
    this.phase6 = new Phase6({
      ui: this.ui,
      audio: this.audio,
      storage: safeStorage(),
      shadows: () => this.quality.shadows,
    })
    this.sanctuary.onStrikeFelt = () => this.phase6.pain('jolt')
    this.phase5.onTrapSprung = () => this.phase6.pain('jolt', true)
    this.ui.onChangeSurvivor = () => this.changeSurvivor()
    this.applySettings(true)
    this.ui.onCoinTap(n => this.quest.pressSlot(n))

    this.loop = new GameLoop({
      beforeFrame: dt => this.beforeFrame(dt),
      step: dt => this.step(dt),
      render: (alpha, dt) => this.render(alpha, dt),
    }, CONFIG.player.stepHz)

    window.addEventListener('resize', this.onResize)
    document.addEventListener('visibilitychange', this.onVisibility)
    document.addEventListener('pointerlockchange', this.onLockChange)
    canvas.addEventListener('mousedown', this.onCanvasDown)
    this.onResize()
  }

  /** Compile every shader (flashlight lit and unlit) so nothing hitches on first use. */
  async warmUp(): Promise<void> {
    this.placeCamera(1)
    this.flashlight.light.visible = true
    this.flashlight.light.intensity = 1
    try {
      await this.renderer.compileAsync(this.world.scene, this.camera)
    } catch {
      /* compile is only a warm-up */
    }
    this.renderer.render(this.world.scene, this.camera)
    this.flashlight.light.visible = false
    this.flashlight.light.intensity = 0
    this.renderer.render(this.world.scene, this.camera)
  }

  start(): void {
    this.ui.setVignette(0.45, 0)
    this.loop.start()
  }

  // ---- title / prologue / intro -------------------------------------------------------------
  /**
   * Called inside the "Click to begin" gesture: unlock audio, then (Phase 6) the survivor selection,
   * the bus-stop cutscene, the prologue text and the wake-up by the lake.
   */
  begin(): void {
    if (this.state !== 'title') return
    this.audio.unlock()
    this.audio.setMasterVolume(this.settings.state.masterVolume)
    this.openSelect(false)
  }

  // ---- Phase 6: survivor selection and the bus-stop cutscene ---------------------------------
  /** The survivor being played ("male" / "female"); null until one is confirmed. */
  get survivor(): Gender | null {
    return this.phase6.choice.chosen
  }
  /** `again`: from the ending card's "Change survivor" (the prologue text is not repeated). */
  private openSelect(again: boolean): void {
    this.state = 'select'
    this.controls.enabled = false
    this.ui.setHudVisible(false)
    this.ui.setPrompt(null)
    // a Retry leaves the eyelids shut for the wake-up; the selection needs them open
    this.ui.setEyelid(1)
    this.phase6.openSelect(g => this.onSurvivorChosen(g, again))
  }
  private onSurvivorChosen(_g: Gender, again: boolean): void {
    if (this.disposed || this.state !== 'select') return
    // the confirm is a user gesture: grab the pointer now, for the wake-up later
    if (!this.controls.touchActive) this.controls.lockPointer()
    this.state = 'cutscene'
    this.phase6.playCutscene(() => this.onCutsceneDone(again))
  }
  private onCutsceneDone(again: boolean): void {
    if (this.disposed || this.state !== 'cutscene') return
    this.state = 'prologue'
    if (again) {
      this.startIntro()
      return
    }
    void this.ui.playPrologue().then(() => this.startIntro())
  }
  /** Ending card: "Change survivor" resets the run, then selection -> cutscene -> wake-up. */
  changeSurvivor(): void {
    if (this.state !== 'caught' && this.state !== 'ended') return
    this.resetRun()
    this.audio.quietBeds()
    void this.ui.fade(false, CONFIG.caught.retryFadeSeconds)
    this.openSelect(true)
  }

  private startIntro(): void {
    if (this.disposed || this.state !== 'prologue') return
    this.state = 'intro'
    this.introT = 0
    this.player.place(this.world.anchors.spawn.x, this.world.anchors.spawn.z, this.spawnYaw)
    this.player.pitch = 0
    this.snapPrev()
    this.ui.setHudVisible(true)
    this.ui.setObjective('')
    this.ui.setEyelid(0)
    if (this.controls.touchActive) this.controls.setTouchVisible(true)
    const I = CONFIG.intro
    const A = STORY.acts[0]!
    const opening = (A as { openingSubtitle?: string }).openingSubtitle ?? ''
    const at = (sec: number, fn: () => void) => this.introTimers.push(window.setTimeout(fn, sec * 1000))
    at(I.actCardDelaySeconds, () => this.ui.showActCard(A.actNumber, A.title, I.actCardSeconds))
    at(I.subtitleDelaySeconds + I.actCardSeconds * 0.6, () => this.ui.showSubtitle(opening, I.subtitleHoldSeconds))
    at(I.objectiveDelaySeconds + I.actCardSeconds * 0.6, () => this.ui.setObjective(A.objective))
  }

  /** Skip straight to play (used by tests and by the dev hook). */
  skipToPlaying(): void {
    for (const t of this.introTimers) clearTimeout(t)
    this.introTimers = []
    if (this.state === 'title') this.begin()
    // Phase 6: an open selection takes the highlighted survivor; the cutscene is cut silently
    this.phase6.abort()
    this.ui.abortPrologue()
    this.ui.setHudVisible(true)
    this.ui.setObjective(STORY.hud.defaultObjective)
    this.ui.setEyelid(1)
    this.introT = CONFIG.intro.seconds + 1
    this.state = 'playing'
    this.controls.enabled = true
  }

  // ---- caught / retry ------------------------------------------------------------------------
  private later(ms: number, fn: () => void): void {
    this.endTimers.push(window.setTimeout(fn, ms))
  }
  /** A hunter got you: sting, lunge, fade to black, then the CAUGHT card with a Retry button. */
  private onCaught(_by: { x: number; z: number }): void {
    if (this.state !== 'playing') return
    const C = CONFIG.caught
    this.state = 'caught'
    this.caughtT = 0
    this.quest.cancelChain()
    this.map.close()
    this.ui.closeLetter()
    this.ui.setPrompt(null)
    this.ui.setHideView(null)
    this.audio.setMuffle(false)
    this.audio.scareSting()
    this.phase6.pain('hit', true)
    this.later(C.lungeSeconds * 700, () => void this.ui.fade(true, C.fadeSeconds))
    this.later((C.lungeSeconds * 0.7 + C.fadeSeconds) * 1000 + 350, () => {
      this.controls.unlockPointer()
      this.endingAt = performance.now()
      this.ui.showEnding(STORY.endings.caught, () => this.restart())
    })
  }
  /**
   * Phase 4: RESCUED, RESCUED BUT NOT ALONE or BAD CALL; Phase 5: SECRET (the third grave).
   * Fade to black, then the card with Retry.
   */
  private onEnding(id: EndingId): void {
    if (this.state !== 'playing') return
    this.state = 'ended'
    this.endingId = id
    this.quest.cancelChain()
    this.map.close()
    this.ui.closeLetter()
    this.ui.hideDial()
    this.ui.setPrompt(null)
    this.ui.setHideView(null)
    this.audio.setMuffle(false)
    const fade = CONFIG.caught.fadeSeconds + 0.4
    void this.ui.fade(true, fade)
    this.later(fade * 1000 + 300, () => {
      this.controls.unlockPointer()
      this.endingAt = performance.now()
      this.ui.hideGlitchWarning()
      this.ui.showEnding(STORY.endings[id], () => this.restart())
    })
  }
  /**
   * Retry after CAUGHT: everything goes back to the first minute of the game (player, stamina, battery,
   * keys, coins, puzzles, hiding, every hunter) in place, with no world rebuild and no new GPU resources.
   */
  restart(): void {
    if (this.state !== 'caught' && this.state !== 'ended') return
    this.resetRun()
    this.state = 'prologue'
    this.startIntro()
    void this.ui.fade(false, CONFIG.caught.retryFadeSeconds)
    if (!this.controls.touchActive) this.controls.lockPointer()
  }
  /** Everything back to the first minute (shared by Retry and Phase 6's "Change survivor"). */
  private resetRun(): void {
    for (const t of this.endTimers) clearTimeout(t)
    this.endTimers = []
    this.ui.hideEnding()
    this.stealth.reset()
    this.quest.reset()
    this.sanctuary.reset()
    this.phase5.reset()
    this.phase6.reset()
    this.shake.reset()
    this.endingId = null
    this.flashlight.reset()
    this.map.close()
    this.ui.closeLetter()
    const p = this.player
    p.stamina = 1
    p.exhausted = false
    p.noiseMultiplier = 1
    const sp = this.world.anchors.spawn
    p.place(sp.x, sp.z, this.spawnYaw, null)
    p.pitch = 0
    this.snapPrev()
    this.lastHeartbeat = 0
    this.lastBreath = 0
    this.region = null
    this.caughtT = 0
    this.controls.enabled = false
    this.ui.setEyelid(0)
  }
  // ---- pause ---------------------------------------------------------------------------------
  private get canPause(): boolean {
    return this.state === 'intro' || this.state === 'playing'
  }

  pause(): void {
    if (this.paused || !this.canPause) return
    this.paused = true
    this.quest.cancelChain()
    this.pausedAt = performance.now()
    this.loop.paused = true
    this.audio.setPaused(true)
    this.map.close()
    this.controls.unlockPointer()
    this.ui.showPause(() => this.resume())
  }

  resume(): void {
    if (!this.paused) return
    this.paused = false
    this.pausedAt = performance.now()
    this.loop.paused = false
    this.loop.resetAccumulator()
    this.audio.setPaused(false)
    this.ui.hidePause()
    if (!this.controls.touchActive) this.controls.lockPointer()
  }

  private readonly onVisibility = (): void => {
    if (document.hidden) this.pause()
  }
  private readonly onLockChange = (): void => {
    const locked = document.pointerLockElement === this.canvas
    // Esc while the letter is open only closes the letter; it does not pause.
    if (this.wasLocked && !locked && this.ui.letterOpen) {
      this.ui.closeLetter()
      this.pausedAt = performance.now()
      this.wasLocked = locked
      return
    }
    if (this.wasLocked && !locked && this.state === 'cutscene') this.phase6.skipCutscene()
    if (this.wasLocked && !locked && this.canPause && !this.paused) {
      this.pause()
      this.lockPaused = true
    }
    this.wasLocked = locked
  }
  private readonly onCanvasDown = (): void => {
    if (this.paused || !this.canPause || this.controls.touchActive) return
    if (document.pointerLockElement !== this.canvas) this.controls.lockPointer()
  }
  private readonly onResize = (): void => {
    const w = window.innerWidth
    const h = window.innerHeight
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / Math.max(1, h)
    this.camera.updateProjectionMatrix()
  }

  // ---- per-frame input -----------------------------------------------------------------------
  private beforeFrame(dt: number): void {
    const f = (this.frame = this.controls.poll(dt))
    this.ui.setInputMethod(f.method)
    const now = performance.now()
    if (f.pause && this.ui.letterOpen) {
      this.ui.closeLetter()
      this.pausedAt = now
    } else if (f.pause && this.lockPaused && this.paused) {
      // Esc both released the pointer lock (already paused) and arrived as a keydown
      this.pausedAt = now
    } else if (f.pause && this.canPause && now - this.pausedAt > 250) {
      if (this.paused) this.resume()
      else this.pause()
    }
    this.lockPaused = false
    if (this.state === 'select') {
      // the selection overlay reads its own keys / clicks
      this.intent = IDLE
      return
    }
    if (this.state === 'cutscene') {
      this.intent = IDLE
      if (f.pause) this.phase6.skipCutscene()
      else if (f.skip || f.interact) this.phase6.pressCutscene()
      return
    }
    if (this.state === 'caught' || this.state === 'ended') {
      this.intent = IDLE
      if (this.ui.endingVisible && now - this.endingAt > 1200 && (f.skip || f.interact)) this.ui.retryEnding()
      return
    }
    if (this.paused || !this.canPause) {
      this.intent = IDLE
      return
    }
    const frozen = this.quest.busy || this.ui.letterOpen || this.phase5.locked
    this.intent = frozen ? IDLE : f.move
    const p = this.player
    if (!frozen) {
      p.yaw += f.lookYaw
      p.pitch = clamp(p.pitch + f.lookPitch, -CONFIG.player.pitchLimit, CONFIG.player.pitchLimit)
      if (this.stealth.hidden) this.stealth.clampLook()
    }
    if (f.map && !this.ui.letterOpen) this.map.toggle()
    else if (f.anyPress && this.map.isOpen && f.skip) this.map.close()
    if (f.flashlight) this.audio.flashlightClick(this.flashlight.toggle())
    if (this.ui.dialOpen && this.state === 'playing') {
      // the booth's dial: 1/2 pick, E hangs up (movement still works and walking out closes it)
      if (f.coinSlot) this.ui.pickDial(f.coinSlot)
      if (f.interact || f.skip) this.ui.hideDial()
      return
    }
    if (f.interact && this.state === 'playing') {
      if (this.stealth.hidden && !this.quest.busy && !this.ui.letterOpen) this.stealth.leave()
      else if (!this.quest.handleInteract()) this.interactions.use()
    }
    if (f.coinSlot && this.state === 'playing') this.quest.pressSlot(f.coinSlot)
  }

  // ---- fixed step ----------------------------------------------------------------------------
  private step(dt: number): void {
    this.prev = this.cur
    if (this.canPause) this.player.update(dt, this.controls.enabled ? this.intent : IDLE)
    this.cur = { x: this.player.x, z: this.player.z, eye: this.player.eyeY + this.player.bobY }
    const s = this.player.step
    if (s) {
      this.audio.footstep(s.surface, s.running)
      // old boards: a groan under some steps (Whispering Wind hushes it inside the audio engine)
      if (s.surface === 'wood' && Math.random() < CONFIG.quest.creakChancePerStep) this.audio.floorCreak()
    }
  }

  private snapPrev(): void {
    const p = this.player
    this.cur = { x: p.x, z: p.z, eye: p.eyeY + p.bobY }
    this.prev = this.cur
  }

  private placeCamera(alpha: number): void {
    const c = this.camera
    const a = this.prev
    const b = this.cur
    const p = this.player
    let eye = a.eye + (b.eye - a.eye) * alpha
    let pitch = p.pitch
    let roll = p.bobX * 0.6
    if (this.state === 'title' || this.state === 'prologue' || this.state === 'select' || this.state === 'cutscene') {
      // slow idle drift while the title is up
      const t = this.time
      c.position.set(a.x, a.eye, a.z)
      c.rotation.set(Math.sin(t * 0.21) * 0.025, p.yaw + Math.sin(t * 0.13) * 0.07, 0)
      return
    }
    if (this.state === 'intro') {
      const I = CONFIG.intro
      const e = 1 - Math.pow(1 - clamp(this.introT / I.seconds, 0, 1), 3)
      eye -= (1 - e) * (CONFIG.world.eyeHeight - I.startEyeHeight)
      pitch += I.startPitch * (1 - e)
      roll += Math.sin(this.introT * 2.1) * 0.05 * (1 - e)
    }
    let px = a.x + (b.x - a.x) * alpha
    let pz = a.z + (b.z - a.z) * alpha
    let yaw = p.yaw
    const by = this.state === 'caught' ? this.stealth.caughtBy : null
    if (by) {
      // the hunter lunges: snap towards him, rush in a little, dip and shudder
      const k = smoothstep(0, 1, clamp(this.caughtT / CONFIG.caught.lungeSeconds, 0, 1))
      const dx = by.x - px
      const dz = by.z - pz
      const dist = Math.max(0.01, Math.hypot(dx, dz))
      yaw += angleDiff(p.yaw, Math.atan2(-dx, -dz)) * k
      const rush = Math.min(0.55, Math.max(0, dist - 0.7)) * k
      px += (dx / dist) * rush
      pz += (dz / dist) * rush
      pitch += 0.28 * k
      eye -= 0.22 * k
      roll += Math.sin(this.caughtT * 41) * 0.05 * k
    }
    c.position.set(px, eye, pz)
    c.rotation.set(pitch + this.shake.pitch, yaw + this.shake.yaw, roll + this.shake.roll)
  }

  // ---- render --------------------------------------------------------------------------------
  private render(alpha: number, dt: number): void {
    if (this.state === 'select' || this.state === 'cutscene') {
      // Phase 6: the stage replaces the village; the village's beds stay silent
      this.time += dt
      this.phase6.updateStage(dt, this.camera.aspect)
      if (this.phase6.renderStage(this.renderer)) {
        this.adaptResolution(dt)
        return
      }
    }
    if (!this.paused) {
      this.time += dt
      this.tickIntro(dt)
      if (this.state === 'playing') {
        this.quest.update(dt)
        // the third grave's trap holds the hunters while it plays out (the SECRET ending is certain)
        if (!this.phase5.locked) this.stealth.update(dt)
        if (this.state === 'playing') this.sanctuary.update(dt)
        if (this.state === 'playing') this.phase5.update(dt)
        if (this.state === 'playing') this.updateVoice(dt)
      } else if (this.state === 'caught') {
        this.caughtT += dt
        this.stealth.update(dt)
      }
      this.shake.update(dt, this.state === 'playing' || this.state === 'caught' ? Math.max(this.lastHeartbeat, this.player.exhausted ? 0.5 : 0) : 0)
      this.placeCamera(alpha)
      this.world.update(this.time, dt, this.camera.position)
      this.flashlight.update(dt, this.camera)
      this.updateHud(dt)
      this.updateAudio(dt)
    }
    const under = this.phase5.mapPosition()
    this.map.update(dt, under ? under.x : this.player.x, under ? under.z : this.player.z, this.player.yaw)
    this.renderer.render(this.world.scene, this.camera)
    this.adaptResolution(dt)
  }

  private tickIntro(dt: number): void {
    if (this.state === 'title' || this.state === 'prologue' || this.state === 'select' || this.state === 'cutscene') return
    if (this.state === 'intro') {
      this.introT += dt
      const I = CONFIG.intro
      // eyelids: a first heavy blink, a half-open flutter, then wide open
      const t = this.introT
      let open = 0
      if (t > 0.5) open = smoothstep(0.5, 1.1, t) * 0.34
      if (t > 1.3) open = 0.34 - smoothstep(1.3, 1.55, t) * 0.26 + smoothstep(1.55, I.frozenSeconds, t) * 0.92
      this.ui.setEyelid(clamp(open, 0, 1))
      if (t >= I.frozenSeconds && !this.controls.enabled) this.controls.enabled = true
      if (t >= I.seconds) {
        this.state = 'playing'
        this.ui.setEyelid(1)
      }
    }
  }

  private updateHud(dt: number): void {
    const p = this.player
    const b = this.flashlight.battery
    this.ui.setBattery(b.charge, b.on, b.low)
    this.ui.setStamina(p.stamina, p.exhausted, this.time)
    // edge vignette: steady dark edges, pulsing with the heart
    const fear = Math.max(this.lastHeartbeat, p.exhausted ? 0.5 : 0)
    const bpm = 62 + fear * 80
    const beat = Math.max(0, Math.sin(this.time * Math.PI * 2 * (bpm / 60)))
    const idle = 0.12 + 0.08 * Math.sin(this.time * 0.9)
    this.ui.setVignette(0.42 + (1 - p.stamina) * 0.25 + (b.low && b.on ? 0.1 : 0), idle + fear * beat * 0.9)
    // which interactable (if any) is in reach
    if (this.state === 'playing' && !this.quest.busy && !this.ui.letterOpen) {
      const fw = p.forward
      if (this.stealth.hidden) this.ui.setPrompt(this.stealth.leavePrompt())
      else {
        this.interactions.update({ x: p.x, z: p.z, fx: fw.x, fz: fw.z }, p.zone?.id ?? 'world')
        this.ui.setPrompt(this.interactions.prompt())
      }
    } else {
      this.ui.setPrompt(null)
    }
    // location titles
    const r = landmarkRegionAt(p.x, p.z)
    const key = r ? r.key : null
    if (key !== this.region) {
      this.region = key
      if (r && this.state === 'playing') {
        const mark = STORY.mapMarks.find(m => m.id === r.markId)
        if (mark) this.ui.showLocation(mark.place)
      }
    }
    void dt
  }

  /** Phase 6: stumbles, grazes and the repeating panic lines while playing. */
  private updateVoice(dt: number): void {
    const p = this.player
    const st = this.stealth
    const threats = [...Object.values(st.monsters), ...(this.sanctuary.inside ? Object.values(st.churchMonsters) : [])]
    this.phase6.update(
      dt,
      { stamina: p.stamina, exhausted: p.exhausted, batteryLow: this.flashlight.battery.low, fear: st.fear },
      threats,
    )
  }

  private updateAudio(dt: number): void {
    const p = this.player
    const S = CONFIG.soundscape
    const tired = p.stamina < S.breathStaminaFraction
    this.lastBreath = tired || p.exhausted ? clamp(1 - p.stamina / S.breathStaminaFraction, 0.25, 1) : p.running ? 0.3 : 0
    this.lastHeartbeat = Math.max(p.running || p.stamina < 0.7 ? clamp((1 - p.stamina) * 1.1, 0, 1) : 0, this.state === 'playing' || this.state === 'caught' ? this.stealth.fear : 0)
    this.audio.update(dt, {
      x: this.camera.position.x,
      y: this.camera.position.y,
      z: this.camera.position.z,
      yaw: p.yaw,
      pitch: p.pitch,
      waterNear: waterProximity(p.x, p.z),
      gust: this.world.gust,
      heartbeat: this.lastHeartbeat,
      breath: this.lastBreath,
      indoors: this.quest.indoors,
    })
  }

  /** Dynamic resolution: trade pixels for frame time on slow devices, never above the cap. */
  private adaptResolution(dt: number): void {
    const R = CONFIG.render
    if (!R.dynamicResolution || this.paused) return
    const q = this.perf
    q.acc += dt * 1000
    q.n++
    q.since += dt
    if (q.since < R.adjustWindowSeconds) return
    const avg = q.acc / q.n
    q.acc = q.n = 0
    q.since = 0
    let next = this.pr
    if (avg > R.slowFrameMs) next = Math.max(R.minPixelRatio, this.pr - 0.25)
    else if (avg < R.fastFrameMs) next = Math.min(this.maxPR, this.pr + 0.25)
    if (next !== this.pr) {
      this.pr = next
      this.renderer.setPixelRatio(next)
      this.renderer.setSize(window.innerWidth, window.innerHeight, false)
      this.flashlight.setShadowSize(Math.min(next < 1.25 ? 512 : CONFIG.flashlight.shadowMapSize, this.quality.shadowMapSize))
    }
  }

  // ---- Phase 5: settings -----------------------------------------------------------------------
  /** The active graphics profile (pixel ratio cap, shadows, mist). */
  quality: QualityProfile = qualityProfile('high')
  /**
   * Push the settings into the engine. Volume and sensitivity are instant; quality re-caps the
   * pixel ratio (never above CONFIG.world.maxPixelRatio), toggles the flashlight shadow, resizes
   * its shadow map and thins the mist / leaves. No GPU resources are created by any of it.
   */
  applySettings(quality = true): void {
    const s = this.settings.state
    this.audio.setMasterVolume(s.masterVolume)
    this.controls.sensitivityScale = s.sensitivity
    if (!quality) return
    const q = (this.quality = qualityProfile(s.quality, window.devicePixelRatio || 1))
    this.maxPR = Math.min(window.devicePixelRatio || 1, q.pixelRatio, CONFIG.world.maxPixelRatio)
    this.pr = this.maxPR
    this.renderer.setPixelRatio(this.pr)
    this.renderer.setSize(window.innerWidth, window.innerHeight, false)
    this.flashlight.light.castShadow = q.shadows
    this.flashlight.setShadowSize(Math.min(this.pr < 1.25 ? 512 : CONFIG.flashlight.shadowMapSize, q.shadowMapSize))
    this.world.setMistDensity(q.mistDensity)
    this.phase6?.setShadows(q.shadows)
    this.perf = { acc: 0, n: 0, since: 0 }
  }

  /** GPU memory as three.js counts it (the walk scripts check it stays flat across retries). */
  get gpuMemory(): { geometries: number; textures: number; programs: number } {
    const i = this.renderer.info
    return { geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0 }
  }

  /**
   * How visible the player's light makes them to the Caretaker (Phase 3 reads this): 1 while the
   * flashlight is on, 0 in the dark. The Coin of Gleaming Ember parts the fog without adding any.
   */
  get lightExposure(): number {
    return this.flashlight.battery.on ? 1 : 0
  }

  get pixelRatio(): number {
    return this.pr
  }

  dispose(): void {
    this.disposed = true
    for (const t of this.endTimers) clearTimeout(t)
    this.stealth.dispose()
    this.sanctuary.dispose()
    this.phase5.dispose()
    this.phase6.dispose()
    this.loop.stop()
    this.controls.dispose()
    window.removeEventListener('resize', this.onResize)
    document.removeEventListener('visibilitychange', this.onVisibility)
    document.removeEventListener('pointerlockchange', this.onLockChange)
    this.canvas.removeEventListener('mousedown', this.onCanvasDown)
    // free every geometry, material and texture the world built (the scene is never rebuilt)
    disposeObject(this.world.scene)
    this.renderer.dispose()
  }
}

/** Dispose every geometry, material and texture under `root` (each shared resource once). */
export function disposeObject(root: THREE.Object3D): { geometries: number; materials: number; textures: number } {
  const geos = new Set<THREE.BufferGeometry>()
  const mats = new Set<THREE.Material>()
  const texs = new Set<THREE.Texture>()
  root.traverse(o => {
    const m = o as THREE.Mesh
    if (m.geometry) geos.add(m.geometry)
    const mm = m.material as THREE.Material | THREE.Material[] | undefined
    if (mm) for (const x of Array.isArray(mm) ? mm : [mm]) mats.add(x)
  })
  for (const m of mats) {
    for (const v of Object.values(m as unknown as Record<string, unknown>)) if (v instanceof THREE.Texture) texs.add(v)
    m.dispose()
  }
  for (const g of geos) g.dispose()
  for (const t of texs) t.dispose()
  return { geometries: geos.size, materials: mats.size, textures: texs.size }
}
