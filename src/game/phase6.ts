import type * as THREE from 'three'
import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import type { AudioEngine } from './audio'
import { Cutscene, type BeatId, type PressResult } from './cutscene'
import { SurvivorChoice, type Gender, type SurvivorStorage } from './survivor'
import type { Ui } from './ui'
import { VoiceDirector, painLine, painPlan, type PainKind, type VoiceConditions, type VoiceEvent } from './voice'
import { Stage } from './world/stage'

const V = CONFIG.voice
const CAP = STORY.busStop.captions as Record<string, string>

/** A hunter as the voice sees it (active, chasing, how far away). */
export interface Threat {
  active: boolean
  state: string
  distance: number
}
export interface Phase6Host {
  ui: Ui
  audio: AudioEngine
  storage: SurvivorStorage | null
  /** Shadows on the stage's lamps (graphics quality). */
  shadows: () => boolean
}

/**
 * Phase 6: the survivor selection, the bus-stop kidnap cutscene and the survivor's voice.
 * The stage (two survivors, the bus stop, the stalker) is built once on first use and only
 * shown / hidden afterwards, so retries and new selections allocate no GPU resources.
 */
export class Phase6 {
  readonly choice: SurvivorChoice
  readonly cutscene = new Cutscene()
  readonly voice: VoiceDirector
  /** Built lazily (first selection); counts builds so the walks can check it is never rebuilt. */
  stageBuilds = 0
  private stageObj: Stage | null = null
  private onDone: (() => void) | null = null
  private onChosen: ((g: Gender) => void) | null = null
  private armedAt = 0
  private lastLamp = 1
  private wasExhausted = false
  private grazeT = 0
  /** Debug / walks: the pain and panic cues emitted this run. */
  readonly log: { type: string; text: string }[] = []

  constructor(private readonly h: Phase6Host) {
    this.choice = new SurvivorChoice(h.storage)
    this.voice = new VoiceDirector(this.choice.gender)
  }
  /** The survivor being played (the last confirmed choice, else the highlighted one). */
  get gender(): Gender {
    return this.choice.gender
  }
  get stage(): Stage {
    if (!this.stageObj) {
      this.stageObj = new Stage(this.h.shadows())
      this.stageBuilds++
    }
    return this.stageObj
  }
  get stageActive(): boolean {
    return !!this.stageObj && this.stageObj.mode !== 'off'
  }

  // ---- selection ------------------------------------------------------------------------------
  /** Show the two survivors; `onChosen` runs once, on Enter / Space / E / click. */
  openSelect(onChosen: (g: Gender) => void): void {
    this.choice.reset()
    this.onChosen = onChosen
    const st = this.stage
    st.showSelect(this.choice.highlighted)
    this.h.ui.showSurvivorSelect(this.choice.highlighted, {
      highlight: g => this.highlight(g),
      choose: g => this.choose(g),
    })
  }
  highlight(g: Gender): void {
    if (!this.onChosen) return
    if (this.choice.highlight(g)) {
      this.stageObj?.setHighlight(g)
      this.h.ui.setSurvivorHighlight(g)
    }
  }
  /** Confirm (keyboard / click / skipToPlaying). Returns the survivor. */
  choose(g: Gender = this.choice.highlighted): Gender {
    const chosen = this.choice.choose(g)
    this.voice.setGender(chosen)
    this.stageObj?.setHighlight(chosen)
    this.h.ui.setSurvivorHighlight(chosen)
    this.h.ui.hideSurvivorSelect()
    const cb = this.onChosen
    this.onChosen = null
    cb?.(chosen)
    return chosen
  }
  get selecting(): boolean {
    return !!this.onChosen
  }

  // ---- the cutscene ---------------------------------------------------------------------------
  playCutscene(onDone: () => void): void {
    this.onDone = onDone
    this.cutscene.reset()
    this.stage.startCutscene(this.gender)
    this.armedAt = performance.now() + 450
    this.lastLamp = 1
    this.h.ui.showCutscene()
    this.onBeats(this.cutscene.start())
  }
  /** Space / Enter / E / click: fast-forward, then skip. */
  pressCutscene(): PressResult {
    if (!this.cutscene.running || performance.now() < this.armedAt) return 'none'
    const r = this.cutscene.press()
    if (r === 'skip') this.h.audio.stopScene()
    this.onBeats(this.cutscene.history.length && r === 'skip' ? ['black'] : [])
    return r
  }
  /** Esc (or losing the pointer): straight to black. */
  skipCutscene(): void {
    if (!this.cutscene.running) return
    this.h.audio.stopScene()
    this.onBeats(this.cutscene.skip())
  }
  private onBeats(beats: readonly BeatId[]): void {
    const { ui, audio } = this.h
    for (const b of beats) {
      ui.setCutsceneBeat(b)
      if (b in CAP) ui.setCutsceneCaption(CAP[b] ?? '')
      const ff = this.cutscene.skipped
      switch (b) {
        case 'busstop':
          ui.setCutscenePhone(false)
          audio.startLampBuzz()
          break
        case 'signal':
          ui.setCutscenePhone(true)
          ui.setCutsceneSignal(4, false)
          if (!ff) audio.signalDrop()
          break
        case 'stalk':
          break
        case 'lunge':
          if (ff) break
          ui.setCutscenePhone(false)
          audio.scareSting()
          audio.speak(painPlan('jolt', this.gender))
          ui.voiceLine(painLine('jolt'), 'pain', V.painSubtitleSeconds)
          break
        case 'headlights':
          if (ff) break
          audio.engineRoar(this.cutscene.beatLength / Math.max(1, this.cutscene.rate))
          break
        case 'black':
          ui.setCutscenePhone(false)
          ui.setCutsceneCaption('')
          ui.setCutsceneGlare(0)
          ui.setCutsceneBlack(true)
          if (ff) audio.stopScene()
          else audio.cutToBlack()
          break
        case 'done':
          this.finishCutscene()
          return
      }
    }
  }
  private finishCutscene(): void {
    this.h.audio.stopScene()
    this.h.ui.hideCutscene()
    this.stageObj?.park()
    const cb = this.onDone
    this.onDone = null
    cb?.()
  }
  /** Per frame while the stage shows (select or cutscene). */
  updateStage(dt: number, aspect: number): void {
    const st = this.stageObj
    if (!st || st.mode === 'off') return
    st.resize(aspect)
    if (st.mode === 'select') {
      st.update(dt)
      return
    }
    const cs = this.cutscene
    const beats = cs.update(dt)
    if (cs.running || beats.includes('done')) {
      st.update(dt * cs.rate, cs.beat, cs.local, cs.beatLength)
    }
    if (beats.length) this.onBeats(beats)
    if (!cs.running) return
    const { ui, audio } = this.h
    // the phone loses its bars one by one, then "No service"
    if (cs.beat === 'signal') {
      const l = cs.local
      ui.setCutsceneSignal(Math.max(0, 3 - Math.floor(l / 0.55)), l > 1.9)
    }
    audio.setLampBuzz(st.lampLevel)
    if (st.lampLevel < 0.2 && this.lastLamp >= 0.2 && cs.beat !== 'black') audio.lampCrackle()
    this.lastLamp = st.lampLevel
    ui.setCutsceneGlare(st.glare)
    ui.setCutsceneHint(cs.fastForwarding ? STORY.busStop.fastForward : STORY.busStop.skipHint, cs.fastForwarding)
  }
  /** Render the stage instead of the village (select / cutscene). */
  renderStage(renderer: THREE.WebGLRenderer): boolean {
    const st = this.stageObj
    if (!st || st.mode === 'off') return false
    renderer.render(st.scene, st.camera)
    return true
  }
  /**
   * Leave the selection / cutscene at once without their callbacks (skipToPlaying, teardown).
   * An unconfirmed selection takes the highlighted survivor.
   */
  abort(): void {
    if (this.onChosen) {
      this.onChosen = null
      const g = this.choice.choose(this.choice.highlighted)
      this.voice.setGender(g)
    }
    this.onDone = null
    if (this.cutscene.running) this.cutscene.finish()
    this.h.ui.hideSurvivorSelect()
    this.h.ui.hideCutscene()
    this.h.audio.stopScene()
    this.stageObj?.park()
  }

  // ---- the voice -------------------------------------------------------------------------------
  /** A pain cue (hit / jolt / stumble): a gendered cry, a red flash and its subtitle. */
  pain(kind: PainKind, force = false): boolean {
    const e = this.voice.pain(kind, force)
    if (!e) return false
    this.play(e)
    return true
  }
  /**
   * While playing: stumbles (running out of breath), grazes (a chasing hunter within reach) and
   * the repeating panic lines with their breath / murmur cues.
   */
  update(dt: number, c: VoiceConditions, threats: Iterable<Threat>): void {
    if (c.exhausted && !this.wasExhausted) this.pain('stumble')
    this.wasExhausted = c.exhausted
    this.grazeT = Math.max(0, this.grazeT - dt)
    if (this.grazeT <= 0) {
      for (const m of threats) {
        if (m.active && m.state === 'chase' && m.distance < V.grazeRange) {
          if (this.pain('hit')) this.grazeT = V.grazeCooldownSeconds
          break
        }
      }
    }
    for (const e of this.voice.update(dt, c)) this.play(e)
  }
  private play(e: VoiceEvent): void {
    const { ui, audio } = this.h
    if (e.type === 'pain') {
      audio.speak(e.plan)
      ui.voiceLine(e.text, 'pain', V.painSubtitleSeconds)
      ui.painFlash()
      this.log.push({ type: 'pain', text: e.text })
    } else if (e.type === 'panic') {
      audio.speak(e.breath)
      audio.speak(e.plan)
      ui.voiceLine(e.text, 'panic', V.panic.subtitleSeconds)
      this.log.push({ type: 'panic', text: e.text })
    } else {
      audio.speak(e.plan)
    }
    if (this.log.length > 40) this.log.splice(0, this.log.length - 40)
  }
  /** Retry / new survivor: voices stop, the lines start over; the survivor is kept. */
  reset(): void {
    this.voice.reset()
    this.wasExhausted = false
    this.grazeT = 0
    this.log.length = 0
    this.h.audio.resetPhase6()
    this.h.ui.clearVoiceLine()
  }
  setShadows(on: boolean): void {
    this.stageObj?.setShadows(on)
  }
  /** Debug / walks. */
  get stats(): {
    gender: Gender
    chosen: Gender | null
    beat: BeatId | null
    cutscene: string
    stageBuilds: number
    voice: VoiceDirector['stats']
    injury: number
    lineIndex: number
    secondsToPanic: number
    audio: AudioEngine['voiceStats'] & { active: number; scene: number }
  } {
    return {
      gender: this.gender,
      chosen: this.choice.chosen,
      beat: this.cutscene.beat,
      cutscene: this.cutscene.state,
      stageBuilds: this.stageBuilds,
      voice: { ...this.voice.stats },
      injury: this.voice.injury,
      lineIndex: this.voice.lineIndex,
      secondsToPanic: this.voice.secondsToPanic,
      audio: { ...this.h.audio.voiceStats, active: this.h.audio.activeVoices, scene: this.h.audio.activeSceneSounds },
    }
  }
  dispose(): void {
    this.abort()
    this.h.audio.resetPhase6()
    this.stageObj?.dispose()
    this.stageObj = null
  }
}
