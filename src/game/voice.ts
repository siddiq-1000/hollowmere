import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import type { Gender } from './survivor'

/**
 * Phase 6: the survivor's voice, as data. Everything audible is synthesised by the audio engine from
 * these plans (a glottal sawtooth through three formant band-passes plus breath noise); this file
 * decides *what* is said, by whom and when, and is unit tested without WebAudio.
 *
 * - `formants(gender, vowel)`  male / female formant tables
 * - `painPlan(kind, gender)`   "Ouch!", "Ooh—!", "Ngh!"
 * - `murmurPlan(text, gender)` a half-voiced murmur under a panic line
 * - `breathPlan(gender)`       a shaky in/out breath
 * - `VoiceDirector`            injury (shock) level, pain cooldown, repeating panic lines
 */
export type Vowel = 'a' | 'o' | 'u' | 'uh' | 'i' | 'ng'
export type PainKind = 'hit' | 'jolt' | 'stumble'
export const PAIN_KINDS: readonly PainKind[] = ['hit', 'jolt', 'stumble']
export type Formants = readonly [number, number, number]

export interface VoiceSegment {
  vowel: Vowel
  seconds: number
  f0From: number
  f0To: number
  /** 0..1 relative loudness of the segment. */
  gain: number
  /** false: breath only (no glottal buzz). */
  voiced: boolean
}
/** A noise burst (the "ch" of "Ouch!"). */
export interface Consonant {
  at: number
  seconds: number
  hz: number
  gain: number
}
export interface VoicePlan {
  kind: 'pain' | 'murmur' | 'breath'
  gender: Gender
  text: string
  /** Base glottal pitch of this speaker (Hz). */
  f0: number
  breathiness: number
  gain: number
  tiltHz: number
  vibratoHz: number
  /** Extra low-pass for murmurs (closed mouth). */
  lowpassHz: number
  segments: VoiceSegment[]
  consonants: Consonant[]
  seconds: number
}

const V = CONFIG.voice
type Rng = () => number

export function voiceProfile(g: Gender): { f0: number; breathiness: number; gain: number; tiltHz: number; vibratoHz: number } {
  return V.profiles[g]
}
export function formants(g: Gender, v: Vowel): Formants {
  const f = V.formants[g][v]
  return [f[0]!, f[1]!, f[2]!]
}
/** Bandpass Q for each formant (centre / bandwidth); female bandwidths scale with the formants. */
export function formantQ(g: Gender, v: Vowel): Formants {
  const f = formants(g, v)
  const k = g === 'female' ? 1.12 : 1
  return [f[0] / (V.formantBandwidths[0]! * k), f[1] / (V.formantBandwidths[1]! * k), f[2] / (V.formantBandwidths[2]! * k)]
}
export const planSeconds = (segs: readonly VoiceSegment[]): number => segs.reduce((s, x) => s + x.seconds, 0)

function base(kind: VoicePlan['kind'], g: Gender, text: string, segments: VoiceSegment[], consonants: Consonant[] = [], extra: Partial<VoicePlan> = {}): VoicePlan {
  const p = voiceProfile(g)
  const seconds = Math.max(planSeconds(segments), ...consonants.map(c => c.at + c.seconds))
  return { kind, gender: g, text, f0: p.f0, breathiness: p.breathiness, gain: p.gain, tiltHz: p.tiltHz, vibratoHz: p.vibratoHz, lowpassHz: 20000, segments, consonants, seconds, ...extra }
}
const seg = (vowel: Vowel, seconds: number, f0From: number, f0To: number, gain: number, voiced = true): VoiceSegment => ({ vowel, seconds, f0From, f0To, gain, voiced })

/** The line shown with a pain cue. */
export function painLine(kind: PainKind): string {
  return STORY.voiceLines.pain[kind]
}

/**
 * A short pain vocalisation. Same shapes for both survivors; pitch, formants and breathiness come
 * from the speaker, so the male and female cries are clearly different voices.
 */
export function painPlan(kind: PainKind, g: Gender, rng: Rng = Math.random): VoicePlan {
  const f = voiceProfile(g).f0 * (1 + (rng() - 0.5) * 0.08)
  const text = painLine(kind)
  if (kind === 'hit') {
    // "Ouch!": a bright /a/ sliding into /u/, then the "ch"
    const segs = [seg('a', 0.075, f * 1.55, f * 1.72, 1), seg('u', 0.14, f * 1.68, f * 1.18, 0.85), seg('uh', 0.05, f * 1.1, f, 0.15, false)]
    return base('pain', g, text, segs, [{ at: 0.2, seconds: 0.09, hz: g === 'female' ? 3900 : 3200, gain: 0.32 }])
  }
  if (kind === 'jolt') {
    // "Ooh—!": a caught breath, then a long rounded /u/ that rises and falls away
    const segs = [seg('uh', 0.06, f, f, 0.45, false), seg('u', 0.1, f * 1.25, f * 1.6, 0.8), seg('u', 0.34, f * 1.6, f * 1.05, 1), seg('u', 0.12, f * 1.05, f * 0.88, 0.35)]
    return base('pain', g, text, segs)
  }
  // "Ngh!": a strained, closed-mouth grunt
  const segs = [seg('ng', 0.05, f * 1.1, f * 1.35, 0.6), seg('ng', 0.18, f * 1.35, f * 0.98, 1), seg('uh', 0.07, f, f, 0.4, false)]
  return base('pain', g, text, segs, [], { breathiness: voiceProfile(g).breathiness * 1.6 })
}

const VOWEL_OF: Record<string, Vowel> = { a: 'a', e: 'uh', i: 'i', o: 'o', u: 'u', y: 'i' }
/** The vowel a word is murmured on (its first vowel letter; 'uh' if none). */
export function wordVowel(word: string): Vowel {
  const m = /[aeiouy]/i.exec(word)
  return m ? VOWEL_OF[m[0].toLowerCase()]! : 'uh'
}
/**
 * A murmur under a panic line: one muffled syllable per word on a falling contour, rising at the end
 * of a question. Unintelligible on purpose (the subtitle carries the words).
 */
export function murmurPlan(text: string, g: Gender, rng: Rng = Math.random): VoicePlan {
  const f = voiceProfile(g).f0
  const words = text.split(/\s+/).filter(w => /[a-z]/i.test(w))
  const question = /\?\s*$/.test(text)
  const n = Math.max(1, words.length)
  const segs: VoiceSegment[] = []
  words.forEach((w, i) => {
    const k = i / Math.max(1, n - 1)
    const from = f * (1.08 - 0.16 * k)
    let to = from * 0.94
    if (question && i === n - 1) to = from * 1.28
    const len = V.murmur.syllableSeconds * (0.8 + rng() * 0.4) * (w.replace(/[^a-z]/gi, '').length > 4 ? 1.3 : 1)
    segs.push(seg(wordVowel(w), len, from, to, 0.8 + rng() * 0.2))
    if (i < n - 1) segs.push(seg('uh', 0.045, to, to, 0.08, false))
  })
  return base('murmur', g, text, segs, [], { gain: V.murmur.gain, lowpassHz: V.murmur.lowpassHz })
}
/** A shaky breath in and out (unvoiced, shaped by the speaker's formants). */
export function breathPlan(g: Gender, level = 1, rng: Rng = Math.random): VoicePlan {
  const f = voiceProfile(g).f0
  const l = Math.min(1, Math.max(0, level))
  const segs = [seg('uh', 0.3 + rng() * 0.1, f, f, 0.65, false), seg('uh', 0.06, f, f, 0.1, false), seg('a', 0.42 + rng() * 0.12, f, f, 1, false)]
  return base('breath', g, '', segs, [], { breathiness: 1, gain: V.breath.gain * (0.5 + 0.5 * l) })
}

export interface VoiceConditions {
  stamina: number
  exhausted: boolean
  batteryLow: boolean
  /** The hunters' combined menace 0..1 (stealth.fear). */
  fear: number
}
export type DistressReason = 'injured' | 'exhausted' | 'stamina' | 'battery' | 'stalked'
export type VoiceEvent =
  | { type: 'pain'; kind: PainKind; text: string; plan: VoicePlan }
  | { type: 'panic'; text: string; reason: DistressReason; plan: VoicePlan; breath: VoicePlan }
  | { type: 'breath'; reason: DistressReason; plan: VoicePlan }

/**
 * Decides when the survivor cries out and when they mutter to themselves.
 * - `pain(kind)` (hit / jolt / stumble) raises a short-lived shock level and returns the cue, unless
 *   another cry played within `painCooldownSeconds` (forced cues ignore the cooldown).
 * - While distressed (shaken, exhausted, out of breath, battery low, or stalked) `update` produces a
 *   panic line every 26-38 s (the first after 6 s), cycling through the three lines and repeating,
 *   each paired with a murmur and a breath; and a quiet breath every 5-9 s in between.
 */
export class VoiceDirector {
  injury = 0
  /** Next panic line index (cycles through STORY.voiceLines.panic). */
  lineIndex = 0
  readonly stats = { pains: 0, panics: 0, breaths: 0, suppressed: 0 }
  private sincePain = Infinity
  private untilPanic: number = V.panic.firstDelaySeconds
  private untilBreath: number = V.breath.minSeconds

  constructor(
    public gender: Gender = 'male',
    private readonly rng: Rng = Math.random,
  ) {}

  get lines(): readonly string[] {
    return STORY.voiceLines.panic
  }
  get injured(): boolean {
    return this.injury >= V.injury.injuredAt
  }
  /** Seconds until the next panic line if the distress lasts (debug / walkthroughs). */
  get secondsToPanic(): number {
    return this.untilPanic
  }
  setGender(g: Gender): void {
    this.gender = g
  }
  pain(kind: PainKind, force = false): VoiceEvent | null {
    if (!force && this.sincePain < V.painCooldownSeconds) {
      this.stats.suppressed++
      return null
    }
    this.sincePain = 0
    this.injury = Math.min(1, this.injury + V.injury[kind])
    this.stats.pains++
    // a fright brings the next panic line closer
    this.untilPanic = Math.min(this.untilPanic, V.panic.firstDelaySeconds * 0.5)
    return { type: 'pain', kind, text: painLine(kind), plan: painPlan(kind, this.gender, this.rng) }
  }
  /** Why the survivor is distressed right now (null: they are holding it together). */
  distress(c: VoiceConditions): DistressReason | null {
    if (this.injured) return 'injured'
    if (c.exhausted) return 'exhausted'
    if (c.fear >= V.panic.stalkedFear) return 'stalked'
    if (c.stamina <= V.panic.lowStamina) return 'stamina'
    if (c.batteryLow) return 'battery'
    return null
  }
  /** The next panic line (and advance the cycle). */
  nextLine(): string {
    const l = this.lines[this.lineIndex % this.lines.length]!
    this.lineIndex = (this.lineIndex + 1) % this.lines.length
    return l
  }
  update(dt: number, c: VoiceConditions): VoiceEvent[] {
    if (!(dt > 0)) return []
    this.sincePain += dt
    this.injury = Math.max(0, this.injury - V.injury.decayPerSecond * dt)
    const why = this.distress(c)
    if (!why) {
      this.untilPanic = Math.max(this.untilPanic, V.panic.firstDelaySeconds)
      this.untilBreath = Math.max(this.untilBreath, V.breath.minSeconds)
      return []
    }
    const out: VoiceEvent[] = []
    this.untilPanic -= dt
    this.untilBreath -= dt
    if (this.untilPanic <= 0) {
      const text = this.nextLine()
      this.untilPanic = V.panic.minIntervalSeconds + this.rng() * (V.panic.maxIntervalSeconds - V.panic.minIntervalSeconds)
      this.untilBreath = Math.max(this.untilBreath, 3)
      this.stats.panics++
      out.push({ type: 'panic', text, reason: why, plan: murmurPlan(text, this.gender, this.rng), breath: breathPlan(this.gender, 0.8, this.rng) })
    } else if (this.untilBreath <= 0) {
      this.untilBreath = V.breath.minSeconds + this.rng() * (V.breath.maxSeconds - V.breath.minSeconds)
      this.stats.breaths++
      out.push({ type: 'breath', reason: why, plan: breathPlan(this.gender, why === 'exhausted' || why === 'injured' ? 1 : 0.6, this.rng) })
    }
    return out
  }
  /** Retry: calm again, the lines start over. The survivor (gender) is kept. */
  reset(): void {
    this.injury = 0
    this.lineIndex = 0
    this.sincePain = Infinity
    this.untilPanic = V.panic.firstDelaySeconds
    this.untilBreath = V.breath.minSeconds
    this.stats.pains = 0
    this.stats.panics = 0
    this.stats.breaths = 0
    this.stats.suppressed = 0
  }
}
