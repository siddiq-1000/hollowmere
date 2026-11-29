import { CONFIG } from '../config/config'
import { clamp, lerp, mulberry32 } from '../core/util'
import type { Surface } from './world/terrain'
import { formantQ, formants, type VoicePlan } from './voice'

const S = CONFIG.soundscape

type Ctx = AudioContext

/** Rendered white noise reused by every noisy sound. */
function makeNoise(ctx: Ctx, seconds = 3): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate)
  const d = buf.getChannelData(0)
  const r = mulberry32(1234)
  let b0 = 0
  let b1 = 0
  let b2 = 0
  for (let i = 0; i < d.length; i++) {
    // pink-ish: three leaky integrators of white noise
    const w = r() * 2 - 1
    b0 = 0.997 * b0 + w * 0.05
    b1 = 0.985 * b1 + w * 0.1
    b2 = 0.9 * b2 + w * 0.3
    d[i] = (b0 + b1 + b2 + w * 0.2) * 0.45
  }
  return buf
}

/**
 * All sound is synthesised: wind, a low drone, lapping water, owls and crows, creaks, footsteps by
 * surface, the flashlight click, a positional ringing phone, a heartbeat and laboured breathing.
 * Nothing here loads a file. Call `unlock()` from a user gesture.
 */
export class AudioEngine {
  ctx: Ctx | null = null
  private master!: GainNode
  /** Phase 3: lowpass between the master gain and the compressor; closes while hiding. */
  private muffle!: BiquadFilterNode
  private monsterBreathNode: { gain: GainNode; pan: StereoPannerNode; lfo: OscillatorNode } | null = null
  private pose = { x: 0, z: 0, yaw: 0 }
  private noise!: AudioBuffer
  private wind!: { gain: GainNode; filter: BiquadFilterNode; whistle: GainNode }
  private water!: { gain: GainNode }
  private breath!: { gain: GainNode; lfoGain: GainNode; lfo: OscillatorNode }
  private phone!: { panner: PannerNode; lowpass: BiquadFilterNode; gain: GainNode }
  private rnd = mulberry32(777)
  private nextEvent = 6
  private clock = 0
  private beatTimer = 0
  private heart = 0
  private breathLevel = 0
  private ringT = 0
  private masterVolume = 1
  private dip: GainNode | null = null
  /** Phase 6: the world mix ducks under the survivor's voice (between master and dip). */
  private duck: GainNode | null = null
  /** Phase 6: the survivor's voice bus, following the master volume / mute / pause. */
  private voiceVol: GainNode | null = null
  private readonly voices = new Set<{ nodes: AudioNode[]; srcs: AudioScheduledSourceNode[]; kind: VoicePlan['kind'] }>()
  /** Phase 6: persistent cutscene sounds (lamp buzz, engine roar), stopped on cut / skip / reset. */
  private sceneNodes: { nodes: AudioNode[]; srcs: AudioScheduledSourceNode[]; gain: GainNode }[] = []
  private buzz: { gain: GainNode; nodes: AudioNode[]; srcs: AudioScheduledSourceNode[] } | null = null
  /** Debug / tests: what the survivor has said and how many voices were released. */
  readonly voiceStats = { spoken: 0, pain: 0, murmur: 0, breath: 0, released: 0, scene: 0 }
  /** Coin powers: Water hushes wet steps, Air mutes breath and floor creaks. Set by the quest layer. */
  mods = { water: false, waterNear: 0, air: false, waterStep: 0.12, reedStep: 0.4 }
  muted = false
  private pausedFlag = false
  unlocked = false
  /** Where the phone is, for the panner. */
  phonePos = { x: CONFIG.landmarks.church.x, y: 1.4, z: CONFIG.landmarks.church.z - 6 }
  /** Phase 4: the phone stops ringing once somebody has picked it up. */
  phoneSilenced = false
  /** Metres over which the ring brightens (170 outdoors; much shorter inside the church). */
  private phoneNear = 170
  private readonly phoneHome = { ...this.phonePos }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running'
  }

  /** Create (or resume) the audio graph. Safe to call repeatedly. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      this.ctx = new Ctor({ latencyHint: 'interactive' })
      this.build(this.ctx)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    this.unlocked = true
  }

  private build(ctx: Ctx): void {
    this.noise = makeNoise(ctx)
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 4
    this.master = ctx.createGain()
    this.master.gain.value = 0
    this.muffle = ctx.createBiquadFilter()
    this.muffle.type = 'lowpass'
    this.muffle.frequency.value = 20000
    this.muffle.Q.value = 0.5
    // Phase 5: a dip stage for pre-scare silences (independent of the master volume)
    this.dip = ctx.createGain()
    this.dip.gain.value = 1
    // Phase 6: duck stage for the world under the survivor's voice; the voice joins after it
    this.duck = ctx.createGain()
    this.duck.gain.value = 1
    this.voiceVol = ctx.createGain()
    this.voiceVol.gain.value = 0
    this.master.connect(this.duck).connect(this.dip).connect(this.muffle).connect(comp).connect(ctx.destination)
    this.voiceVol.connect(this.dip)
    this.voiceVol.gain.linearRampToValueAtTime(S.masterVolume * this.masterVolume, ctx.currentTime + 1.5)
    this.master.gain.linearRampToValueAtTime(S.masterVolume * this.masterVolume, ctx.currentTime + 4)

    // ---- wind: two bandpassed noise layers, slow gusts via LFOs
    const windSrc = this.loop(ctx)
    const windBand = ctx.createBiquadFilter()
    windBand.type = 'bandpass'
    windBand.frequency.value = 380
    windBand.Q.value = 0.55
    const windGain = ctx.createGain()
    windGain.gain.value = 0.0
    windSrc.connect(windBand).connect(windGain).connect(this.master)
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 0.07
    const lfoDepth = ctx.createGain()
    lfoDepth.gain.value = 170
    lfo.connect(lfoDepth).connect(windBand.frequency)
    lfo.start()
    const whistleSrc = this.loop(ctx, 1.7)
    const whistle = ctx.createBiquadFilter()
    whistle.type = 'bandpass'
    whistle.frequency.value = 1150
    whistle.Q.value = 9
    const whistleGain = ctx.createGain()
    whistleGain.gain.value = 0
    whistleSrc.connect(whistle).connect(whistleGain).connect(this.master)
    const lfo2 = ctx.createOscillator()
    lfo2.frequency.value = 0.043
    const lfo2Depth = ctx.createGain()
    lfo2Depth.gain.value = 260
    lfo2.connect(lfo2Depth).connect(whistle.frequency)
    lfo2.start()
    this.wind = { gain: windGain, filter: windBand, whistle: whistleGain }

    // ---- drone: detuned low oscillators with a slow tremolo, plus a thin cold fifth
    const droneGain = ctx.createGain()
    droneGain.gain.value = 0
    const droneLow = ctx.createBiquadFilter()
    droneLow.type = 'lowpass'
    droneLow.frequency.value = 210
    droneLow.connect(droneGain).connect(this.master)
    for (const [f, type, g] of [[55, 'sawtooth', 0.5], [55.45, 'sawtooth', 0.5], [82.4, 'sine', 0.3], [110.9, 'sine', 0.12]] as const) {
      const o = ctx.createOscillator()
      o.type = type
      o.frequency.value = f
      const og = ctx.createGain()
      og.gain.value = g
      o.connect(og).connect(droneLow)
      o.start()
    }
    const trem = ctx.createOscillator()
    trem.frequency.value = 0.11
    const tremDepth = ctx.createGain()
    tremDepth.gain.value = 0.35
    trem.connect(tremDepth).connect(droneGain.gain)
    trem.start()

    // ---- water lapping: lowpassed noise with a swell
    const waterSrc = this.loop(ctx, 2.3)
    const waterLow = ctx.createBiquadFilter()
    waterLow.type = 'lowpass'
    waterLow.frequency.value = 650
    const waterGain = ctx.createGain()
    waterGain.gain.value = 0
    const swell = ctx.createGain()
    swell.gain.value = 0.6
    const swellLfo = ctx.createOscillator()
    swellLfo.frequency.value = 0.29
    const swellDepth = ctx.createGain()
    swellDepth.gain.value = 0.4
    swellLfo.connect(swellDepth).connect(swell.gain)
    swellLfo.start()
    waterSrc.connect(waterLow).connect(swell).connect(waterGain).connect(this.master)
    this.water = { gain: waterGain }

    // ---- breathing: noise through a formant filter, gated by a breathing LFO
    const breathSrc = this.loop(ctx, 1.1)
    const breathBand = ctx.createBiquadFilter()
    breathBand.type = 'bandpass'
    breathBand.frequency.value = 820
    breathBand.Q.value = 1.1
    const breathGain = ctx.createGain()
    breathGain.gain.value = 0
    const breathLfo = ctx.createOscillator()
    breathLfo.frequency.value = 0.8
    const breathLfoGain = ctx.createGain()
    breathLfoGain.gain.value = 0
    breathLfo.connect(breathLfoGain).connect(breathGain.gain)
    breathLfo.start()
    breathSrc.connect(breathBand).connect(breathGain).connect(this.master)
    this.breath = { gain: breathGain, lfoGain: breathLfoGain, lfo: breathLfo }

    // ---- the ringing phone, positional
    const panner = ctx.createPanner()
    panner.panningModel = 'HRTF'
    panner.distanceModel = 'inverse'
    panner.refDistance = S.ringRefDistance
    panner.rolloffFactor = S.ringRolloff
    panner.maxDistance = 600
    const phoneLow = ctx.createBiquadFilter()
    phoneLow.type = 'lowpass'
    phoneLow.frequency.value = 500
    phoneLow.Q.value = 0.4
    const phoneGain = ctx.createGain()
    phoneGain.gain.value = 0
    const phoneEcho = ctx.createDelay(1)
    phoneEcho.delayTime.value = 0.23
    const echoFeedback = ctx.createGain()
    echoFeedback.gain.value = 0.32
    const echoSend = ctx.createGain()
    echoSend.gain.value = 0.4
    phoneGain.connect(phoneLow)
    phoneLow.connect(panner)
    phoneLow.connect(echoSend).connect(phoneEcho).connect(panner)
    phoneEcho.connect(echoFeedback).connect(phoneEcho)
    panner.connect(this.master)
    // the bell: three partials, hammered 22 times a second by a square LFO
    const trill = ctx.createGain()
    trill.gain.value = 0.55
    const trillLfo = ctx.createOscillator()
    trillLfo.type = 'square'
    trillLfo.frequency.value = 22
    const trillDepth = ctx.createGain()
    trillDepth.gain.value = 0.45
    trillLfo.connect(trillDepth).connect(trill.gain)
    trillLfo.start()
    trill.connect(phoneGain)
    for (const f of [1318, 1568, 2093]) {
      const o = ctx.createOscillator()
      o.type = 'square'
      o.frequency.value = f
      const og = ctx.createGain()
      og.gain.value = 0.045
      o.connect(og).connect(trill)
      o.start()
    }
    this.phone = { panner, lowpass: phoneLow, gain: phoneGain }
    this.setPhonePosition(this.phonePos.x, this.phonePos.y, this.phonePos.z)

    // fade the layers in so the world does not start with a bang
    const now = ctx.currentTime
    windGain.gain.setTargetAtTime(S.windGain * 0.5, now + 0.5, 3)
    whistleGain.gain.setTargetAtTime(S.windGain * 0.08, now + 1, 4)
    droneGain.gain.setTargetAtTime(S.droneGain, now + 1, 4)
  }

  private loop(ctx: Ctx, rate = 1): AudioBufferSourceNode {
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    src.loop = true
    src.playbackRate.value = rate
    src.start(0, this.rnd() * 2)
    return src
  }

  private setPhonePosition(x: number, y: number, z: number): void {
    const p = this.phone.panner
    if (p.positionX) {
      p.positionX.value = x
      p.positionY.value = y
      p.positionZ.value = z
    } else {
      ;(p as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z)
    }
  }

  // ---- control ----------------------------------------------------------------------------

  setMasterVolume(v: number): void {
    this.masterVolume = clamp(v, 0, 1)
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : S.masterVolume * this.masterVolume, this.ctx.currentTime, 0.1)
    if (this.ctx && this.voiceVol) this.voiceVol.gain.setTargetAtTime(this.muted ? 0 : S.masterVolume * this.masterVolume, this.ctx.currentTime, 0.1)
  }

  /** Pause (menu) fades everything out and suspends the clock; resume brings it back. */
  setPaused(paused: boolean): void {
    this.pausedFlag = paused
    const ctx = this.ctx
    if (!ctx) return
    if (paused) {
      this.master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05)
      this.voiceVol?.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05)
      window.setTimeout(() => {
        if (this.pausedFlag && ctx.state === 'running') void ctx.suspend()
      }, 220)
    } else {
      void ctx.resume()
      this.master.gain.setTargetAtTime(this.muted ? 0 : S.masterVolume * this.masterVolume, ctx.currentTime, 0.15)
      this.voiceVol?.gain.setTargetAtTime(this.muted ? 0 : S.masterVolume * this.masterVolume, ctx.currentTime, 0.15)
    }
  }

  // ---- per frame --------------------------------------------------------------------------

  /** `listener` is the camera; `waterNear` is 0..1; `gust` 0..1; `dist` the metres to the phone. */
  update(dt: number, s: { x: number; y: number; z: number; yaw: number; pitch: number; waterNear: number; gust: number; heartbeat: number; breath: number; indoors?: boolean }): void {
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    this.clock += dt
    const now = ctx.currentTime
    this.pose.x = s.x
    this.pose.z = s.z
    this.pose.yaw = s.yaw

    // listener
    const L = ctx.listener
    const fx = -Math.sin(s.yaw) * Math.cos(s.pitch)
    const fy = Math.sin(s.pitch)
    const fz = -Math.cos(s.yaw) * Math.cos(s.pitch)
    if (L.positionX) {
      L.positionX.value = s.x
      L.positionY.value = s.y
      L.positionZ.value = s.z
      L.forwardX.value = fx
      L.forwardY.value = fy
      L.forwardZ.value = fz
      L.upX.value = 0
      L.upY.value = 1
      L.upZ.value = 0
    } else {
      ;(L as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(s.x, s.y, s.z)
      ;(L as unknown as { setOrientation(...a: number[]): void }).setOrientation(fx, fy, fz, 0, 1, 0)
    }

    // wind follows the gusts; water follows the shore
    this.wind.gain.gain.setTargetAtTime(S.windGain * (0.35 + 0.65 * s.gust), now, 0.6)
    this.wind.whistle.gain.setTargetAtTime(S.windGain * 0.1 * s.gust * s.gust, now, 0.8)
    this.water.gain.gain.setTargetAtTime(S.waterGain * s.waterNear * s.waterNear, now, 0.5)

    // phone: double ring, then silence; gets brighter and clearer the closer you are
    const d = Math.hypot(s.x - this.phonePos.x, s.z - this.phonePos.z)
    const near = clamp(1 - d / this.phoneNear, 0, 1)
    this.phone.lowpass.frequency.setTargetAtTime(lerp(380, 7000, near * near), now, 0.2)
    this.ringT = (this.ringT + dt) % S.ringCycleSeconds
    const t = this.ringT
    const ringing = (t < 0.42) || (t > 0.62 && t < 1.04)
    const ringGain = this.phoneNear < 170 ? S.ringGain * 1.15 : S.ringGain * (s.indoors ? 0.7 : 1)
    this.phone.gain.gain.setTargetAtTime(ringing && !this.phoneSilenced ? ringGain : 0, now, 0.01)

    // heartbeat and breathing
    this.heart = lerp(this.heart, s.heartbeat, 1 - Math.exp(-3 * dt))
    if (this.heart > 0.03) {
      const bpm = lerp(S.heartbeatBaseBpm, S.heartbeatMaxBpm, this.heart)
      this.beatTimer -= dt
      if (this.beatTimer <= 0) {
        this.beatTimer += 60 / bpm
        this.beat(this.heart)
      }
    } else {
      this.beatTimer = 0
    }
    this.breathLevel = lerp(this.breathLevel, s.breath, 1 - Math.exp(-4 * dt))
    this.breath.lfo.frequency.setTargetAtTime(lerp(0.7, 1.6, this.breathLevel), now, 0.3)
    const bg = 0.35 * this.breathLevel * (this.mods.air ? 0.04 : 1)
    this.mods.waterNear = s.waterNear
    this.breath.gain.gain.setTargetAtTime(bg, now, 0.2)
    this.breath.lfoGain.gain.setTargetAtTime(bg, now, 0.2)

    // random events
    this.nextEvent -= dt
    if (this.nextEvent <= 0) {
      this.nextEvent = lerp(S.eventMinSeconds, S.eventMaxSeconds, this.rnd())
      const r = this.rnd()
      if (r < 0.38) this.owl()
      else if (r < 0.62) this.crow()
      else if (r < 0.88) {
        if (!this.mods.air) this.creak()
      }
      else this.snap()
    }
  }

  // ---- one-shots --------------------------------------------------------------------------

  private out(pan = 0, lowpass = 20000): AudioNode {
    const ctx = this.ctx!
    const p = ctx.createStereoPanner()
    p.pan.value = pan
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = lowpass
    lp.connect(p).connect(this.master)
    return lp
  }

  private env(g: GainNode, t0: number, attack: number, peak: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.linearRampToValueAtTime(peak, t0 + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay)
  }

  private burst(t0: number, dur: number, peak: number, filter: BiquadFilterType, freq: number, q: number, dest: AudioNode, attack = 0.005): void {
    const ctx = this.ctx!
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const f = ctx.createBiquadFilter()
    f.type = filter
    f.frequency.value = freq
    f.Q.value = q
    const g = ctx.createGain()
    this.env(g, t0, attack, peak, dur)
    src.connect(f).connect(g).connect(dest)
    src.start(t0, this.rnd() * 2, dur + attack + 0.05)
  }

  private thump(t0: number, f0: number, f1: number, dur: number, peak: number, dest: AudioNode): void {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(f0, t0)
    o.frequency.exponentialRampToValueAtTime(f1, t0 + dur)
    const g = ctx.createGain()
    this.env(g, t0, 0.004, peak, dur)
    o.connect(g).connect(dest)
    o.start(t0)
    o.stop(t0 + dur + 0.05)
  }

  /** A footstep on `surface`; louder and sharper when running. */
  footstep(surface: Surface, running: boolean): void {
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    const t = ctx.currentTime + 0.005
    let v = S.footstepGain * (running ? 1.0 : 0.62) * (0.85 + this.rnd() * 0.3)
    if (this.mods.water) {
      if (surface === 'water') v *= this.mods.waterStep
      else if (this.mods.waterNear > 0.3 && (surface === 'grass' || surface === 'gravel')) v *= this.mods.reedStep
    }
    const dest = this.out((this.rnd() - 0.5) * 0.2)
    const j = 0.88 + this.rnd() * 0.25
    switch (surface) {
      case 'grass':
        this.burst(t, 0.13, 0.5 * v, 'lowpass', 900 * j, 0.7, dest, 0.012)
        this.burst(t, 0.07, 0.18 * v, 'highpass', 3500, 0.7, dest, 0.01)
        this.thump(t, 95 * j, 48, 0.1, 0.5 * v, dest)
        break
      case 'gravel':
        for (let i = 0; i < 4; i++) this.burst(t + i * 0.022, 0.05 + this.rnd() * 0.04, 0.5 * v, 'bandpass', (2400 + this.rnd() * 2400) * j, 1.2, dest, 0.002)
        this.thump(t, 110 * j, 55, 0.09, 0.35 * v, dest)
        break
      case 'stone':
        this.burst(t, 0.045, 0.7 * v, 'bandpass', 1900 * j, 1.5, dest, 0.001)
        this.thump(t, 150 * j, 70, 0.11, 0.55 * v, dest)
        this.burst(t + 0.05, 0.22, 0.12 * v, 'bandpass', 900, 3, dest, 0.01) // a touch of room
        break
      case 'wood':
        this.burst(t, 0.06, 0.5 * v, 'bandpass', 700 * j, 1.8, dest, 0.002)
        this.thump(t, 190 * j, 85, 0.12, 0.62 * v, dest)
        this.burst(t + 0.03, 0.2, 0.14 * v, 'bandpass', 420, 4, dest, 0.01)
        break
      case 'water':
        this.burst(t, 0.3, 0.55 * v * 1.25, 'lowpass', 1500 * j, 0.6, dest, 0.02)
        this.burst(t + 0.02, 0.18, 0.4 * v, 'highpass', 2600, 0.8, dest, 0.01)
        this.thump(t, 330 * j, 150, 0.14, 0.4 * v, dest)
        this.thump(t + 0.09, 480, 240, 0.1, 0.18 * v, dest)
        break
    }
  }

  // ---- Phase 2 cues ------------------------------------------------------------------------

  private live(): AudioContext | null {
    const ctx = this.ctx
    return ctx && ctx.state === 'running' ? ctx : null
  }

  /** Iron latch: a sharp click, then the long groan of a heavy hinge. */
  gateOpen(heavy = true): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 3200)
    this.burst(t, 0.035, 0.7, 'highpass', 2200, 0.9, dest, 0.001)
    this.thump(t, 420, 130, 0.07, 0.5, dest)
    this.burst(t + 0.09, 0.03, 0.5, 'bandpass', 1500, 2, dest, 0.001)
    // the hinge: a sawtooth that wanders, chopped by a fast tremolo
    const dur = heavy ? 1.5 : 1.0
    const t1 = t + 0.16
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    const f0 = heavy ? 70 : 110
    o.frequency.setValueAtTime(f0, t1)
    o.frequency.linearRampToValueAtTime(f0 * 1.9, t1 + dur * 0.55)
    o.frequency.linearRampToValueAtTime(f0 * 1.3, t1 + dur)
    const am = ctx.createOscillator()
    am.frequency.value = 23
    const amg = ctx.createGain()
    amg.gain.value = 0.45
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 700
    bp.Q.value = 7
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t1)
    g.gain.linearRampToValueAtTime(0.16, t1 + dur * 0.3)
    g.gain.exponentialRampToValueAtTime(0.0001, t1 + dur)
    am.connect(amg).connect(g.gain)
    o.connect(bp).connect(g).connect(dest)
    o.start(t1)
    am.start(t1)
    o.stop(t1 + dur + 0.1)
    am.stop(t1 + dur + 0.1)
  }

  /** Short, dry rattle of a lock that will not give. */
  lockedRattle(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.005
    const dest = this.out(0, 3000)
    for (let i = 0; i < 3; i++) {
      this.burst(t + i * 0.07, 0.03, 0.5, 'bandpass', 1700 + i * 300, 3, dest, 0.001)
      this.thump(t + i * 0.07, 260, 110, 0.05, 0.3, dest)
    }
  }

  /** A single floorboard groan (house). Muted by Whispering Wind. */
  floorCreak(): void {
    if (this.mods.air || !this.live()) return
    this.creak()
  }

  /** Metal and a little glass: a key taken. */
  keyChime(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 9000)
    this.burst(t, 0.03, 0.4, 'highpass', 3000, 0.8, dest, 0.001)
    ;[1568, 2349, 3136].forEach((f, i) => this.tone(f, t + i * 0.06, 0.9, 0.12 - i * 0.025, dest))
  }

  /** A brighter, longer shimmer for an elemental coin. */
  coinChime(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 10000)
    ;[523, 784, 1047, 1568].forEach((f, i) => this.tone(f, t + i * 0.09, 1.6, 0.15 - i * 0.02, dest))
  }

  /** Gold: two quick ticks of metal. */
  goldClink(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 9000)
    this.tone(2637, t, 0.35, 0.12, dest)
    this.tone(3520, t + 0.07, 0.45, 0.1, dest)
    this.burst(t, 0.02, 0.3, 'highpass', 4000, 0.8, dest, 0.001)
  }

  /** One pure bell strike; the crypt puzzle passes the pitch. */
  bellTone(freq: number, volume = 1): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 6000)
    this.thump(t, 140, 60, 0.08, 0.3 * volume, dest)
    ;[1, 2.01, 2.76, 4.07].forEach((m, i) => this.tone(freq * m, t, 2.6 / (1 + i * 0.7), (0.3 / (1 + i * 1.3)) * volume, dest))
  }

  private tone(freq: number, t0: number, dur: number, peak: number, dest: AudioNode): void {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.value = freq
    const g = ctx.createGain()
    this.env(g, t0, 0.004, peak, dur)
    o.connect(g).connect(dest)
    o.start(t0)
    o.stop(t0 + dur + 0.05)
  }

  /** The lid of the chest: wood groan then a dull thud. */
  chestLid(): void {
    const ctx = this.live()
    if (!ctx) return
    this.gateOpen(false)
    this.thump(ctx.currentTime + 1.0, 120, 50, 0.15, 0.5, this.out(0, 900))
  }

  /** Dry paper. */
  pageRustle(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0.1, 9000)
    for (let i = 0; i < 5; i++) this.burst(t + i * 0.06, 0.07, 0.22, 'bandpass', 3800 + this.rnd() * 2500, 1.5, dest, 0.01)
  }

  /** The ground trembles: low rumble with grit. `strength` 0..1. */
  tremor(strength = 1, seconds = 2.2): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.02
    const dest = this.out(0, 400)
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(34, t)
    o.frequency.linearRampToValueAtTime(26, t + seconds)
    const g = ctx.createGain()
    this.env(g, t, 0.35, 0.5 * strength, seconds)
    o.connect(g).connect(dest)
    o.start(t)
    o.stop(t + seconds + 0.4)
    this.burst(t, seconds, 0.25 * strength, 'lowpass', 220, 0.8, dest, 0.3)
  }

  /** Stone sliding against stone (the niche, the slab). */
  stoneSlide(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    this.burst(t, 1.5, 0.35, 'lowpass', 500, 0.8, this.out(0, 700), 0.15)
    this.thump(t + 1.4, 90, 40, 0.2, 0.5, this.out(0, 500))
  }

  /** The chain being hauled: iron links dragging. */
  chainHaul(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 5000)
    for (let i = 0; i < 7; i++) {
      this.burst(t + i * 0.1, 0.05, 0.4, 'bandpass', 2300 + this.rnd() * 1500, 3, dest, 0.001)
      this.thump(t + i * 0.1, 300 + this.rnd() * 100, 140, 0.04, 0.2, dest)
    }
  }

  chainSlip(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 5000)
    this.burst(t, 0.5, 0.45, 'bandpass', 3000, 1.5, dest, 0.01)
    this.thump(t + 0.35, 90, 45, 0.15, 0.4, this.out(0, 600))
  }

  /** A soft, flat tap: the coin is not ready. */
  deny(): void {
    const ctx = this.live()
    if (!ctx) return
    this.thump(ctx.currentTime, 200, 90, 0.08, 0.2, this.out(0, 800))
  }

  /** The coin is ready again: one quiet high note. */
  coinReady(): void {
    const ctx = this.live()
    if (!ctx) return
    this.tone(1319, ctx.currentTime + 0.01, 0.7, 0.07, this.out(0, 9000))
  }

  flashlightClick(on: boolean): void {
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    const t = ctx.currentTime
    const dest = this.out(0.1)
    this.burst(t, 0.03, 0.55, 'highpass', 2500, 0.8, dest, 0.001)
    this.thump(t, on ? 1500 : 900, on ? 700 : 350, 0.035, 0.3, dest)
    this.burst(t + 0.045, 0.025, 0.3, 'bandpass', 3200, 2, dest, 0.001)
  }

  /** A single dull knock for UI feedback (locked slot, closed door). */
  knock(): void {
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    this.thump(ctx.currentTime, 130, 60, 0.12, 0.35, this.out())
  }

  // ---- Phase 3 cues: hiding and the creatures ------------------------------------------------

  // ---- Phase 4: the church, the booth and the call -----------------------------------------
  /**
   * Inside the church the ring comes from the booth behind the confessional, with a much steeper
   * fall-off so it grows distinctly louder toward the north wall. `null` puts it back outdoors.
   */
  setPhoneInterior(pos: { x: number; y: number; z: number } | null): void {
    const p = pos ?? this.phoneHome
    this.phonePos = { x: p.x, y: p.y, z: p.z }
    this.phoneNear = pos ? CONFIG.church.ringNearRange : 170
    if (!this.phone) return
    this.phone.panner.refDistance = pos ? CONFIG.church.ringRefDistance : S.ringRefDistance
    this.phone.panner.rolloffFactor = pos ? CONFIG.church.ringRolloff : S.ringRolloff
    this.setPhonePosition(p.x, p.y, p.z)
  }
  /** How loud the ring is at the listener right now (0..1, the panner's inverse law). For tests and the walkthrough. */
  phoneLoudnessAt(x: number, z: number): number {
    const d = Math.hypot(x - this.phonePos.x, z - this.phonePos.z)
    const ref = this.phoneNear < 170 ? CONFIG.church.ringRefDistance : S.ringRefDistance
    const roll = this.phoneNear < 170 ? CONFIG.church.ringRolloff : S.ringRolloff
    return ref / (ref + roll * Math.max(0, d - ref))
  }
  /** The five coins blaze and the light gathers: a rising, swelling chord. */
  holyRayCharge(seconds: number): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 7000)
    for (const f of [196, 293.7, 392, 587.3]) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(f * 0.5, t)
      o.frequency.exponentialRampToValueAtTime(f, t + seconds)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.05, t + seconds)
      g.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.6)
      o.connect(g).connect(dest)
      o.start(t)
      o.stop(t + seconds + 0.7)
    }
    this.burst(t, seconds, 0.25, 'bandpass', 3000, 0.6, dest, seconds * 0.8)
  }
  /** The ray strikes: a deep hit and a bright choir-like chord that rings out. */
  holyRayStrike(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 9000)
    this.thump(t, 70, 30, 1.2, 1.2, dest)
    ;[261.6, 329.6, 392, 523.3, 784].forEach((f, i) => this.tone(f, t + i * 0.02, 4.5, 0.12 / (1 + i * 0.4), dest))
  }
  /** A blow on the ward: a dull impact under a glassy shimmer. */
  wardStrike(pan = 0): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(clamp(pan, -1, 1), 6000)
    this.thump(t, 110, 40, 0.4, 1.2, dest)
    this.burst(t, 0.35, 0.5, 'bandpass', 900, 1.4, dest, 0.003)
    ;[1244, 1661, 2489].forEach((f, i) => this.tone(f, t + 0.01 * i, 0.9, 0.05, dest))
  }
  /** The coin drops and the line rings out (one burr). */
  dialRing(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 3400)
    for (const f of [400, 450]) {
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency.value = f
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.07, t + 0.03)
      g.gain.setValueAtTime(0.07, t + 0.4)
      g.gain.linearRampToValueAtTime(0.0001, t + 0.45)
      g.gain.setValueAtTime(0.0001, t + 0.6)
      g.gain.linearRampToValueAtTime(0.07, t + 0.63)
      g.gain.setValueAtTime(0.07, t + 1.0)
      g.gain.linearRampToValueAtTime(0.0001, t + 1.05)
      o.connect(g).connect(dest)
      o.start(t)
      o.stop(t + 1.1)
    }
  }
  /** The receiver lifted / somebody answers: a click and a hiss of line noise. */
  callClick(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 4000)
    this.burst(t, 0.03, 0.6, 'highpass', 2000, 0.7, dest, 0.001)
    this.burst(t + 0.05, 1.4, 0.08, 'bandpass', 1800, 0.5, dest, 0.2)
  }
  /** A dead line: a flat hum. */
  deadLine(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 2000)
    this.tone(120, t, 2.4, 0.08, dest)
    this.tone(180, t, 2.4, 0.04, dest)
  }
  /** Rescue: an engine coming up the road, tyres on gravel and a horn. */
  headlights(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0.3, 1800)
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(42, t)
    o.frequency.linearRampToValueAtTime(70, t + 2.4)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.12, t + 2.0)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2)
    o.connect(g).connect(dest)
    o.start(t)
    o.stop(t + 3.3)
    this.burst(t + 1.4, 1.6, 0.25, 'lowpass', 900, 0.6, dest, 0.3)
    for (const dt of [2.5, 2.85]) {
      ;[370, 440].forEach(f => this.tone(f, t + dt, 0.28, 0.06, dest))
    }
  }
  /** Back to a clean slate for a retry: the phone rings from the church again, outdoors. */
  resetPhase4(): void {
    this.phoneSilenced = false
    this.setPhoneInterior(null)
  }
  /** Muffled hearing while hiding: the whole mix goes behind a wall of cloth, wood or reeds. */
  setMuffle(on: boolean): void {
    const ctx = this.ctx
    if (!ctx || !this.muffle) return
    this.muffle.frequency.cancelScheduledValues(ctx.currentTime)
    this.muffle.frequency.setTargetAtTime(on ? CONFIG.stealth.muffleHz : 20000, ctx.currentTime, CONFIG.stealth.muffleSeconds / 3)
  }
  /** Back to a clean slate for a retry: no muffle, no coin mods, creature breath silent. */
  resetPhase3(): void {
    this.mods.water = false
    this.mods.air = false
    this.mods.waterNear = 0
    const ctx = this.ctx
    if (!ctx) return
    if (this.muffle) {
      this.muffle.frequency.cancelScheduledValues(ctx.currentTime)
      this.muffle.frequency.setValueAtTime(20000, ctx.currentTime)
    }
    this.monsterBreath(0, 0)
  }
  /** Pan (-1..1) and 0..1 nearness of a world point relative to the listener. */
  private place(x: number, z: number, range: number): { pan: number; near: number; dist: number } {
    const dx = x - this.pose.x
    const dz = z - this.pose.z
    const dist = Math.hypot(dx, dz)
    const rx = Math.cos(this.pose.yaw)
    const rz = -Math.sin(this.pose.yaw)
    const pan = dist > 0.01 ? clamp((dx * rx + dz * rz) / dist, -1, 1) * 0.9 : 0
    return { pan, near: clamp(1 - dist / range, 0, 1), dist }
  }
  /** A heavy creature footstep somewhere in the village, louder and brighter as it nears. */
  monsterStep(x: number, z: number, kind: string, running: boolean): void {
    const ctx = this.live()
    if (!ctx) return
    const range = CONFIG.threats.footstepRange
    const p = this.place(x, z, range)
    if (p.near <= 0.01) return
    const t = ctx.currentTime + 0.005
    const v = Math.pow(p.near, 1.4) * (running ? 1.15 : 0.85) * (0.9 + this.rnd() * 0.2)
    const dest = this.out(p.pan, lerp(380, 3200, p.near))
    const j = 0.9 + this.rnd() * 0.2
    this.thump(t, 78 * j, 36, 0.2, 1.1 * v, dest)
    if (kind === 'lurker') {
      // wet gravel
      for (let i = 0; i < 3; i++) this.burst(t + i * 0.03, 0.08, 0.5 * v, 'bandpass', 1800 + this.rnd() * 1800, 1.2, dest, 0.003)
      this.burst(t, 0.3, 0.35 * v, 'lowpass', 700, 0.6, dest, 0.02)
    } else if (kind === 'sentinel') {
      this.burst(t, 0.05, 0.7 * v, 'bandpass', 1500 * j, 1.6, dest, 0.001)
      this.burst(t + 0.05, 0.3, 0.16 * v, 'bandpass', 700, 3, dest, 0.01)
    } else if (kind === 'stalker') {
      this.burst(t, 0.1, 0.5 * v, 'lowpass', 1400, 0.7, dest, 0.006)
      this.thump(t + 0.02, 140 * j, 60, 0.1, 0.35 * v, dest)
    } else {
      this.burst(t, 0.14, 0.55 * v, 'lowpass', 900 * j, 0.7, dest, 0.012)
      this.burst(t + 0.02, 0.07, 0.28 * v, 'highpass', 3000, 0.7, dest, 0.006)
    }
  }
  /** A continuous raspy breath that follows the nearest creature; call every frame (level 0 = off). */
  monsterBreath(level: number, pan: number): void {
    const ctx = this.live()
    if (!ctx) return
    if (!this.monsterBreathNode) {
      const src = this.loop(ctx, 0.8)
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.value = 1500
      band.Q.value = 1.1
      const rasp = ctx.createBiquadFilter()
      rasp.type = 'highpass'
      rasp.frequency.value = 600
      const gain = ctx.createGain()
      gain.gain.value = 0
      const swell = ctx.createGain()
      swell.gain.value = 0.55
      const panner = ctx.createStereoPanner()
      const lfo = ctx.createOscillator()
      lfo.type = 'sine'
      lfo.frequency.value = 0.55
      const depth = ctx.createGain()
      depth.gain.value = 0.45
      lfo.connect(depth).connect(swell.gain)
      lfo.start()
      src.connect(band).connect(rasp).connect(swell).connect(gain).connect(panner).connect(this.master)
      this.monsterBreathNode = { gain, pan: panner, lfo }
    }
    const n = this.monsterBreathNode
    const now = ctx.currentTime
    n.gain.gain.setTargetAtTime(0.36 * level * level, now, 0.15)
    n.pan.pan.setTargetAtTime(pan, now, 0.15)
    n.lfo.frequency.setTargetAtTime(0.5 + level * 0.9, now, 0.3)
  }
  /** Where a world point lies relative to the listener, for sounds that follow a creature. */
  panTo(x: number, z: number): number {
    return this.place(x, z, 100).pan
  }
  /** The CAUGHT sting: a dissonant shriek over a hard sub hit. */
  scareSting(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 9000)
    this.thump(t, 90, 28, 0.9, 1.4, dest)
    for (const [f0, f1] of [[880, 410], [932, 433], [1318, 640]] as const) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(f0, t)
      o.frequency.exponentialRampToValueAtTime(f1, t + CONFIG.caught.stingSeconds)
      const g = ctx.createGain()
      this.env(g, t, 0.01, 0.16, CONFIG.caught.stingSeconds)
      o.connect(g).connect(dest)
      o.start(t)
      o.stop(t + CONFIG.caught.stingSeconds + 0.1)
    }
    this.burst(t, 1.2, 0.8, 'bandpass', 2200, 0.8, dest, 0.004)
  }
  /** Wading into reeds or water: a splash scaled 0..1 (the Still Water coin passes a small value). */
  splash(strength = 1): void {
    const ctx = this.live()
    if (!ctx || strength <= 0.01) return
    const t = ctx.currentTime + 0.005
    const dest = this.out((this.rnd() - 0.5) * 0.3, 5000)
    this.burst(t, 0.45, 0.6 * strength, 'lowpass', 1600, 0.6, dest, 0.02)
    this.burst(t + 0.02, 0.25, 0.45 * strength, 'highpass', 2500, 0.8, dest, 0.01)
    this.thump(t, 300, 120, 0.2, 0.4 * strength, dest)
  }
  /** A held breath let go: a soft exhale, or a board shifting. Both are silenced by Whispering Wind. */
  hideTell(kind: 'breath' | 'creak'): void {
    if (this.mods.air) return
    const ctx = this.live()
    if (!ctx) return
    if (kind === 'creak') {
      this.creak()
      return
    }
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 3000)
    this.burst(t, 0.9, 0.22, 'bandpass', 1100, 0.9, dest, 0.25)
  }
  /** Hollow Iron: a soft bell off to one side, pointing at the threat (pan -1..1, 0..1 strength). */
  hollowChime(pan: number, strength = 1): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(clamp(pan, -1, 1), 5000)
    ;[392, 588, 1176].forEach((f, i) => this.tone(f, t + i * 0.015, 1.7 / (1 + i * 0.5), (0.16 / (1 + i * 0.8)) * strength, dest))
  }
  /** The front door of the house, broken open. */
  doorSlam(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const p = this.place(CONFIG.landmarks.hauntedHouse.x, CONFIG.landmarks.hauntedHouse.z + 6, 120)
    const v = 0.35 + p.near * 0.65
    const dest = this.out(p.pan, lerp(500, 4000, p.near))
    this.thump(t, 120, 32, 0.5, 1.3 * v, dest)
    this.burst(t, 0.5, 0.8 * v, 'bandpass', 420, 1.2, dest, 0.002)
    this.burst(t + 0.04, 0.18, 0.5 * v, 'highpass', 2500, 0.8, dest, 0.001)
  }
  /** Thuds from the floor above (the Caretaker pacing upstairs while you hide below, or in the room). */
  overheadStep(strength = 1): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out((this.rnd() - 0.5) * 0.5, 320)
    this.thump(t, 70, 34, 0.25, 1.0 * strength, dest)
    this.burst(t, 0.25, 0.3 * strength, 'lowpass', 400, 0.8, dest, 0.01)
  }
  /** The Stalker bursting out of the treeline: a low growl and a rush of air. */
  stalkerRush(x: number, z: number): void {
    const ctx = this.live()
    if (!ctx) return
    const p = this.place(x, z, 90)
    if (p.near <= 0.02) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(p.pan, lerp(500, 3500, p.near))
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(95, t)
    o.frequency.exponentialRampToValueAtTime(48, t + 1.4)
    const wob = ctx.createOscillator()
    wob.frequency.value = 17
    const wobG = ctx.createGain()
    wobG.gain.value = 18
    wob.connect(wobG).connect(o.frequency)
    const g = ctx.createGain()
    this.env(g, t, 0.15, 0.4 * Math.pow(p.near, 0.8), 1.3)
    o.connect(g).connect(dest)
    o.start(t)
    wob.start(t)
    o.stop(t + 1.5)
    wob.stop(t + 1.5)
    this.burst(t, 1.2, 0.5 * p.near, 'bandpass', 700, 0.8, dest, 0.3)
  }
  private beat(intensity: number): void {
    const ctx = this.ctx!
    const t = ctx.currentTime + 0.01
    const v = 0.35 + intensity * 0.65
    const dest = this.out(0, 400)
    this.thump(t, 62, 38, 0.16, 0.9 * v, dest)
    this.thump(t + 0.17, 54, 34, 0.14, 0.62 * v, dest)
  }

  private owl(): void {
    const ctx = this.ctx!
    const t = ctx.currentTime + 0.05
    const pan = (this.rnd() - 0.5) * 1.6
    const dest = this.out(pan, 1500)
    const hoots = this.rnd() < 0.5 ? [0, 0.55] : [0, 0.4, 1.2]
    hoots.forEach((dt, i) => {
      const f = 360 - i * 25
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency.setValueAtTime(f * 1.12, t + dt)
      o.frequency.exponentialRampToValueAtTime(f, t + dt + 0.12)
      o.frequency.exponentialRampToValueAtTime(f * 0.9, t + dt + 0.4)
      const vib = ctx.createOscillator()
      vib.frequency.value = 7
      const vg = ctx.createGain()
      vg.gain.value = 5
      vib.connect(vg).connect(o.frequency)
      const g = ctx.createGain()
      this.env(g, t + dt, 0.06, 0.22, 0.38)
      o.connect(g).connect(dest)
      vib.start(t + dt)
      o.start(t + dt)
      o.stop(t + dt + 0.55)
      vib.stop(t + dt + 0.55)
    })
  }

  private crow(): void {
    const ctx = this.ctx!
    const t = ctx.currentTime + 0.05
    const dest = this.out((this.rnd() - 0.5) * 1.8, 2600)
    const n = 2 + Math.floor(this.rnd() * 3)
    for (let i = 0; i < n; i++) {
      const t0 = t + i * (0.32 + this.rnd() * 0.08)
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(620, t0)
      o.frequency.exponentialRampToValueAtTime(380, t0 + 0.2)
      const f = ctx.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = 1100
      f.Q.value = 2.5
      const g = ctx.createGain()
      this.env(g, t0, 0.015, 0.16, 0.2)
      o.connect(f).connect(g).connect(dest)
      o.start(t0)
      o.stop(t0 + 0.28)
    }
  }

  private creak(): void {
    const ctx = this.ctx!
    const t = ctx.currentTime + 0.05
    const dest = this.out((this.rnd() - 0.5) * 1.6, 1800)
    const dur = 0.9 + this.rnd() * 1.1
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    const f0 = 90 + this.rnd() * 90
    o.frequency.setValueAtTime(f0, t)
    o.frequency.linearRampToValueAtTime(f0 * (0.6 + this.rnd() * 0.9), t + dur)
    const am = ctx.createOscillator()
    am.frequency.value = 18 + this.rnd() * 30
    const amg = ctx.createGain()
    amg.gain.value = 0.5
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 600 + this.rnd() * 600
    bp.Q.value = 6
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.1, t + dur * 0.3)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    am.connect(amg).connect(g.gain)
    o.connect(bp).connect(g).connect(dest)
    o.start(t)
    am.start(t)
    o.stop(t + dur + 0.1)
    am.stop(t + dur + 0.1)
  }

  private snap(): void {
    const ctx = this.ctx!
    const t = ctx.currentTime + 0.05
    const dest = this.out((this.rnd() - 0.5) * 1.8, 3000)
    this.burst(t, 0.05, 0.5, 'bandpass', 1400, 1.2, dest, 0.001)
    this.thump(t, 220, 90, 0.08, 0.3, dest)
    this.burst(t + 0.12, 0.3, 0.1, 'lowpass', 600, 0.6, dest, 0.02)
  }
  // ---- Phase 5 ------------------------------------------------------------------------------
  /**
   * Pre-scare silence: the whole mix sinks to `level` for `seconds` and snaps back right as the
   * sting lands. Returns the delay (ms) after which the caller should fire its sting.
   */
  preScareDip(seconds: number = CONFIG.scares.dipSeconds, level: number = CONFIG.scares.dipLevel): number {
    const ctx = this.live()
    if (!ctx || !this.dip) return 0
    const t = ctx.currentTime
    const g = this.dip.gain
    g.cancelScheduledValues(t)
    g.setValueAtTime(g.value, t)
    g.linearRampToValueAtTime(level, t + Math.min(0.25, seconds * 0.35))
    g.setValueAtTime(level, t + seconds)
    g.linearRampToValueAtTime(1, t + seconds + 0.04)
    this.dips++
    return seconds * 1000
  }
  /** Debug / tests: how many pre-scare dips have run. */
  dips = 0
  /** The third grave: a torn digital shriek and a bass drop, harsher than the CAUGHT sting. */
  glitchSting(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 12000)
    this.thump(t, 140, 22, 1.4, 1.5, dest)
    for (let i = 0; i < 9; i++) {
      const o = ctx.createOscillator()
      o.type = i % 2 ? 'square' : 'sawtooth'
      const f = 300 + this.rnd() * 2400
      const t0 = t + i * 0.055
      o.frequency.setValueAtTime(f, t0)
      o.frequency.exponentialRampToValueAtTime(f * (0.4 + this.rnd() * 0.3), t0 + 0.09)
      const g = ctx.createGain()
      this.env(g, t0, 0.002, 0.09, 0.09)
      o.connect(g).connect(dest)
      o.start(t0)
      o.stop(t0 + 0.12)
    }
    this.burst(t, 0.55, 0.9, 'highpass', 3000, 0.7, dest, 0.001)
    this.burst(t + 0.5, 1.6, 0.35, 'bandpass', 520, 2.5, dest, 0.02)
  }
  /** A drop of water somewhere in the tunnel. */
  sewerDrip(pan = 0): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.005
    const dest = this.out(pan, 6000)
    const o = ctx.createOscillator()
    const f = 900 + this.rnd() * 700
    o.frequency.setValueAtTime(f, t)
    o.frequency.exponentialRampToValueAtTime(f * 2.1, t + 0.06)
    const g = ctx.createGain()
    this.env(g, t, 0.002, 0.08, 0.09)
    o.connect(g).connect(dest)
    o.start(t)
    o.stop(t + 0.12)
  }
  /** Something knocks on the pipes far down the tunnel (or footsteps cross the street above). */
  sewerKnock(pan = 0, count = 3): void {
    const ctx = this.live()
    if (!ctx) return
    const dest = this.out(pan, 900)
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + 0.02 + i * (0.42 + this.rnd() * 0.12)
      this.thump(t, 120, 55, 0.25, 0.5, dest)
      this.burst(t, 0.12, 0.12, 'bandpass', 380, 1.5, dest, 0.002)
    }
  }
  /** A heavy iron cover scraped aside, or a rusted grate swinging up. */
  sewerHatch(grate: boolean): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(0, 5000)
    if (grate) {
      // the padlock gives, then the hinge groans
      this.burst(t, 0.06, 0.6, 'bandpass', 2600, 2, dest, 0.001)
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(170, t + 0.25)
      o.frequency.linearRampToValueAtTime(115, t + 1.3)
      const f = ctx.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = 700
      f.Q.value = 6
      const g = ctx.createGain()
      this.env(g, t + 0.25, 0.15, 0.12, 1.0)
      o.connect(f).connect(g).connect(dest)
      o.start(t + 0.25)
      o.stop(t + 1.5)
      this.thump(t + 1.25, 80, 40, 0.3, 0.6, dest)
    } else {
      this.burst(t, 0.9, 0.35, 'bandpass', 900, 0.9, dest, 0.05)
      this.thump(t + 0.85, 70, 35, 0.3, 0.7, dest)
    }
  }
  /** The window glimpse: no shriek, just a low swell and a held breath. */
  glimpseSwell(pan = 0): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(pan, 2400)
    for (const f of [55, 58.3, 82.4]) {
      const o = ctx.createOscillator()
      o.type = 'triangle'
      o.frequency.value = f
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.14, t + 0.5)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6)
      o.connect(g).connect(dest)
      o.start(t)
      o.stop(t + 2.7)
    }
    this.burst(t, 0.4, 0.08, 'highpass', 5000, 0.5, dest, 0.08)
  }
  /** Retry: the dip is lifted at once. */
  resetPhase5(): void {
    const ctx = this.ctx
    if (ctx && this.dip) {
      this.dip.gain.cancelScheduledValues(ctx.currentTime)
      this.dip.gain.setValueAtTime(1, ctx.currentTime)
    }
  }
  // ---- Phase 6: the survivor's voice ------------------------------------------------------
  /**
   * Speak a voice plan: a sawtooth glottal source (with vibrato and spectral tilt) and breath noise,
   * both through three parallel formant band-passes that glide from vowel to vowel. Every node is
   * tracked and disconnected when the voice ends (or on `stopVoices`). Returns its length in ms.
   */
  speak(plan: VoicePlan, pan = 0): number {
    const ctx = this.live()
    if (!ctx || !this.voiceVol || this.muted || !plan.segments.length) return 0
    const V = CONFIG.voice
    const t0 = ctx.currentTime + 0.02
    const nodes: AudioNode[] = []
    const srcs: AudioScheduledSourceNode[] = []
    const out = ctx.createGain()
    out.gain.value = plan.gain
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = Math.min(plan.lowpassHz, plan.tiltHz * 2.4)
    const pn = ctx.createStereoPanner()
    pn.pan.value = clamp(pan, -1, 1)
    out.connect(lp).connect(pn).connect(this.voiceVol)
    // excitation: voiced buzz and breath
    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    const tilt = ctx.createBiquadFilter()
    tilt.type = 'lowpass'
    tilt.frequency.value = plan.tiltHz
    tilt.Q.value = 0.5
    const amp = ctx.createGain()
    amp.gain.value = 0
    osc.connect(tilt).connect(amp)
    const vib = ctx.createOscillator()
    vib.frequency.value = plan.vibratoHz
    const vibG = ctx.createGain()
    vibG.gain.value = plan.f0 * 0.014
    vib.connect(vibG).connect(osc.frequency)
    const noise = ctx.createBufferSource()
    noise.buffer = this.noise
    noise.loop = true
    const nhp = ctx.createBiquadFilter()
    nhp.type = 'highpass'
    nhp.frequency.value = 700
    const nAmp = ctx.createGain()
    nAmp.gain.value = 0
    noise.connect(nhp).connect(nAmp)
    nodes.push(out, lp, pn, tilt, amp, vibG, nhp, nAmp)
    srcs.push(osc, vib, noise)
    // the vocal tract: three formants
    const bank = [0, 1, 2].map(i => {
      const f = ctx.createBiquadFilter()
      f.type = 'bandpass'
      const g = ctx.createGain()
      g.gain.value = V.formantGains[i]! * (i === 0 ? 2.2 : 3)
      amp.connect(f)
      nAmp.connect(f)
      f.connect(g).connect(out)
      nodes.push(f, g)
      return f
    })
    let t = t0
    plan.segments.forEach((sg, n) => {
      const F = formants(plan.gender, sg.vowel)
      const Q = formantQ(plan.gender, sg.vowel)
      bank.forEach((f, i) => {
        if (n === 0) {
          f.frequency.setValueAtTime(F[i]!, t)
          f.Q.setValueAtTime(Q[i]!, t)
        } else {
          f.frequency.setTargetAtTime(F[i]!, t, 0.025)
          f.Q.setTargetAtTime(Q[i]!, t, 0.03)
        }
      })
      osc.frequency.setValueAtTime(sg.f0From, t)
      osc.frequency.linearRampToValueAtTime(sg.f0To, t + sg.seconds)
      amp.gain.setTargetAtTime(sg.voiced ? sg.gain : 0, t, 0.012)
      nAmp.gain.setTargetAtTime(sg.gain * plan.breathiness * (sg.voiced ? 0.5 : 1.8), t, 0.015)
      t += sg.seconds
    })
    amp.gain.setTargetAtTime(0, t, 0.03)
    nAmp.gain.setTargetAtTime(0, t, 0.04)
    // consonant bursts ("ch"): tracked with the voice so a reset releases them too
    for (const c of plan.consonants) {
      const src = ctx.createBufferSource()
      src.buffer = this.noise
      const f = ctx.createBiquadFilter()
      f.type = 'highpass'
      f.frequency.value = c.hz
      f.Q.value = 0.7
      const g = ctx.createGain()
      this.env(g, t0 + c.at, 0.004, c.gain, c.seconds)
      src.connect(f).connect(g).connect(lp)
      src.start(t0 + c.at, this.rnd() * 2)
      nodes.push(f, g)
      srcs.push(src)
    }
    const end = Math.max(t, t0 + plan.seconds) + 0.3
    osc.start(t0)
    vib.start(t0)
    noise.start(t0, this.rnd() * 2)
    for (const x of srcs) x.stop(end)
    const v = { nodes, srcs, kind: plan.kind }
    this.voices.add(v)
    osc.onended = () => this.releaseVoice(v)
    this.voiceStats.spoken++
    this.voiceStats[plan.kind]++
    if (plan.kind !== 'breath') this.duckFor(end - t0)
    return (end - t0) * 1000
  }
  private releaseVoice(v: { nodes: AudioNode[]; srcs: AudioScheduledSourceNode[] }): void {
    if (!this.voices.delete(v as never)) return
    for (const x of v.srcs) {
      x.onended = null
      try {
        x.stop()
      } catch {
        /* already stopped */
      }
      x.disconnect()
    }
    for (const n of v.nodes) n.disconnect()
    this.voiceStats.released++
  }
  /** Voices currently holding audio nodes (0 after a reset). */
  get activeVoices(): number {
    return this.voices.size
  }
  /** Stop and disconnect every voice now (Retry, change of survivor, teardown). */
  stopVoices(): void {
    for (const v of Array.from(this.voices)) this.releaseVoice(v)
    const ctx = this.ctx
    if (ctx && this.duck) {
      this.duck.gain.cancelScheduledValues(ctx.currentTime)
      this.duck.gain.setValueAtTime(1, ctx.currentTime)
    }
  }
  /** The world sinks a little under the voice, then comes back. */
  private duckFor(seconds: number): void {
    const ctx = this.ctx
    if (!ctx || !this.duck) return
    const t = ctx.currentTime
    const g = this.duck.gain
    g.cancelScheduledValues(t)
    g.setValueAtTime(g.value, t)
    g.setTargetAtTime(CONFIG.voice.duckLevel, t, 0.04)
    g.setTargetAtTime(1, t + seconds, 0.25)
  }
  // ---- Phase 6: the bus-stop cutscene ------------------------------------------------------
  private sceneVoice(nodes: AudioNode[], srcs: AudioScheduledSourceNode[], gain: GainNode): void {
    this.sceneNodes.push({ nodes, srcs, gain })
    this.voiceStats.scene++
  }
  /** The sodium lamp's mains buzz (on until `stopScene`); `setLampBuzz` follows its flicker. */
  startLampBuzz(): void {
    const ctx = this.live()
    if (!ctx || this.buzz) return
    const hz = CONFIG.cutscene.lampBuzzHz
    const a = ctx.createOscillator()
    a.type = 'sawtooth'
    a.frequency.value = hz
    const b = ctx.createOscillator()
    b.type = 'square'
    b.frequency.value = hz * 2
    const bg = ctx.createGain()
    bg.gain.value = 0.3
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 1600
    bp.Q.value = 0.7
    const g = ctx.createGain()
    g.gain.value = 0
    a.connect(bp)
    b.connect(bg).connect(bp)
    bp.connect(g).connect(this.out(-0.35, 6000))
    a.start()
    b.start()
    g.gain.setTargetAtTime(0.03, ctx.currentTime, 0.3)
    this.buzz = { gain: g, nodes: [bg, bp, g], srcs: [a, b] }
  }
  setLampBuzz(level: number): void {
    const ctx = this.ctx
    if (!ctx || !this.buzz) return
    this.buzz.gain.gain.setTargetAtTime(0.034 * clamp(level, 0, 1), ctx.currentTime, 0.015)
  }
  /** A crackle in the lamp as it stutters. */
  lampCrackle(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const dest = this.out(-0.35, 9000)
    for (let i = 0; i < 3; i++) this.burst(t + i * 0.035, 0.03, 0.08, 'highpass', 3500, 0.8, dest)
  }
  /** Phone UI: the bars drop one by one, then a dead two-tone for "No service". */
  signalDrop(): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.05
    const dest = this.out(0.2, 8000)
    ;[1320, 1100, 880].forEach((f, i) => this.tone(f, t + i * 0.55, 0.09, 0.05, dest))
    this.tone(440, t + 1.9, 0.22, 0.05, dest)
    this.tone(330, t + 2.15, 0.34, 0.05, dest)
  }
  /** Headlights: an engine roaring up the road (cut off by `cutToBlack`). */
  engineRoar(seconds = 1.2): void {
    const ctx = this.live()
    if (!ctx) return
    const t = ctx.currentTime + 0.01
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.34, t + seconds)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(500, t)
    lp.frequency.exponentialRampToValueAtTime(2200, t + seconds)
    g.connect(lp).connect(this.out(-0.6, 9000))
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(34, t)
    o.frequency.exponentialRampToValueAtTime(118, t + seconds)
    const o2 = ctx.createOscillator()
    o2.type = 'square'
    o2.frequency.setValueAtTime(51, t)
    o2.frequency.exponentialRampToValueAtTime(176, t + seconds)
    const o2g = ctx.createGain()
    o2g.gain.value = 0.35
    const n = this.loop(ctx, 0.7)
    const ng = ctx.createGain()
    ng.gain.value = 0.9
    o.connect(g)
    o2.connect(o2g).connect(g)
    n.connect(ng).connect(g)
    o.start(t)
    o2.start(t)
    this.sceneVoice([g, lp, o2g, ng], [o, o2, n], g)
  }
  /** Hard cut: every cutscene sound stops at once, one low thud, then silence. */
  cutToBlack(): void {
    const ctx = this.live()
    this.stopScene()
    if (!ctx) return
    this.thump(ctx.currentTime + 0.01, 70, 28, 0.6, 0.35, this.out(0, 400))
  }
  /** Stop the lamp buzz and any engine without a sound (skip / reset / teardown). */
  stopScene(): void {
    const all = this.sceneNodes.splice(0)
    if (this.buzz) all.push(this.buzz)
    this.buzz = null
    for (const v of all) {
      for (const x of v.srcs) {
        try {
          x.stop()
        } catch {
          /* already stopped */
        }
        x.disconnect()
      }
      for (const n of v.nodes) n.disconnect()
    }
  }
  /** Cutscene sounds still holding nodes (0 after a cut or skip). */
  get activeSceneSounds(): number {
    return this.sceneNodes.length + (this.buzz ? 1 : 0)
  }
  /** The village's beds (wind, water, breath) sink while the bus stop plays after a retry. */
  quietBeds(): void {
    const ctx = this.ctx
    if (!ctx || !this.wind) return
    const t = ctx.currentTime
    this.wind.gain.gain.setTargetAtTime(0, t, 0.2)
    this.wind.whistle.gain.setTargetAtTime(0, t, 0.2)
    this.water.gain.gain.setTargetAtTime(0, t, 0.2)
    this.breath.gain.gain.setTargetAtTime(0, t, 0.2)
  }
  /** Retry / new survivor: no voice or cutscene sound survives. */
  resetPhase6(): void {
    this.stopVoices()
    this.stopScene()
  }
}
