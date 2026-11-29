import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CONFIG } from '../src/config/config'
import { STORY } from '../src/config/story'
import { UI_TEXT } from '../src/config/ui-text'
import { BEATS, Cutscene, beatTime } from '../src/game/cutscene'
import { GENDERS, SurvivorChoice, isGender, type Gender } from '../src/game/survivor'
import {
  PAIN_KINDS,
  VoiceDirector,
  breathPlan,
  formantQ,
  formants,
  murmurPlan,
  painLine,
  painPlan,
  planSeconds,
  voiceProfile,
  wordVowel,
  type VoiceConditions,
  type Vowel,
} from '../src/game/voice'
import { Settings } from '../src/game/settings'

const CS = CONFIG.cutscene
const V = CONFIG.voice
const PANIC = ['Why am I here?', 'I have to go home...', 'Is there any way to get out of this place?']
const VOWELS: Vowel[] = ['a', 'o', 'u', 'uh', 'i', 'ng']
const CALM: VoiceConditions = { stamina: 1, exhausted: false, batteryLow: false, fear: 0 }
/** Deterministic rng. */
const fixed = (v = 0.5) => () => v
function memoryStorage(seed: Record<string, string> = {}) {
  const m = new Map(Object.entries(seed))
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    map: m,
  }
}
/** Step a director `seconds` forward in `dt` steps, collecting events. */
function run(d: VoiceDirector, seconds: number, c: VoiceConditions, dt = 0.1) {
  const out = []
  for (let t = 0; t < seconds - 1e-9; t += dt) out.push(...d.update(dt, c))
  return out
}

// ---- 1. survivor selection ---------------------------------------------------------------------
describe('Phase 6: survivor selection ("male" / "female")', () => {
  it('offers exactly male and female', () => {
    expect(GENDERS).toEqual(['male', 'female'])
    expect(isGender('male')).toBe(true)
    expect(isGender('female')).toBe(true)
    for (const bad of ['MALE', 'other', '', null, undefined, 1, {}]) expect(isGender(bad)).toBe(false)
  })
  it('starts with nothing chosen and the default survivor highlighted', () => {
    const c = new SurvivorChoice()
    expect(c.chosen).toBeNull()
    expect(c.highlighted).toBe(CONFIG.survivor.defaultGender)
    expect(c.gender).toBe('male')
  })
  it('chooses male or female and stores the choice as the exact string', () => {
    for (const g of GENDERS) {
      const st = memoryStorage()
      const c = new SurvivorChoice(st)
      expect(c.choose(g)).toBe(g)
      expect(c.chosen).toBe(g)
      expect(c.gender).toBe(g)
      expect(st.map.get(CONFIG.survivor.storageKey)).toBe(g)
    }
  })
  it('moves left to MALE and right to FEMALE; toggle flips; Enter confirms the highlight', () => {
    const c = new SurvivorChoice()
    expect(c.move(1)).toBe('female')
    expect(c.move(1)).toBe('female')
    expect(c.move(-1)).toBe('male')
    expect(c.toggle()).toBe('female')
    expect(c.chosen).toBeNull()
    expect(c.choose()).toBe('female')
    expect(c.confirms).toBe(1)
  })
  it('highlight reports changes only', () => {
    const c = new SurvivorChoice()
    expect(c.highlight('male')).toBe(false)
    expect(c.highlight('female')).toBe(true)
    expect(c.highlight('female')).toBe(false)
    expect(c.highlight('robot' as Gender)).toBe(false)
    expect(c.highlighted).toBe('female')
  })
  it('falls back to the highlight on invalid input', () => {
    const c = new SurvivorChoice()
    c.highlight('female')
    expect(c.choose('nonsense' as Gender)).toBe('female')
  })
  it('remembers the last survivor as the first highlight next session, but never pre-chooses', () => {
    const st = memoryStorage({ [CONFIG.survivor.storageKey]: 'female' })
    const c = new SurvivorChoice(st)
    expect(c.highlighted).toBe('female')
    expect(c.chosen).toBeNull()
    const junk = new SurvivorChoice(memoryStorage({ [CONFIG.survivor.storageKey]: 'zombie' }))
    expect(junk.highlighted).toBe('male')
  })
  it('survives blocked storage', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    const c = new SurvivorChoice(throwing)
    expect(c.highlighted).toBe('male')
    expect(c.choose('female')).toBe('female')
  })
  it('reset re-offers the choice (Change survivor) and keeps the last one highlighted', () => {
    const c = new SurvivorChoice()
    c.choose('female')
    c.reset()
    expect(c.chosen).toBeNull()
    expect(c.highlighted).toBe('female')
    expect(c.choose('male')).toBe('male')
    expect(c.confirms).toBe(2)
  })
  it('has the selection copy for both survivors', () => {
    expect(STORY.survivors.title).toBe('CHOOSE YOUR SURVIVOR')
    expect(STORY.survivors.male.label).toBe('MALE')
    expect(STORY.survivors.female.label).toBe('FEMALE')
    expect(STORY.survivors.male.blurb).toMatch(/suit/i)
    expect(STORY.survivors.female.blurb).toMatch(/golden/i)
    expect(STORY.survivors.female.blurb).toMatch(/emerald/i)
    expect(UI_TEXT.changeSurvivor).toBe('Change survivor')
  })
})

// ---- 2. intro cutscene state transitions -------------------------------------------------------
describe('Phase 6: the bus-stop kidnap cutscene', () => {
  it('has the beats in story order with rising start times', () => {
    expect(BEATS).toEqual(['busstop', 'signal', 'stalk', 'lunge', 'headlights', 'black', 'done'])
    for (let i = 1; i < BEATS.length; i++) expect(beatTime(BEATS[i]!)).toBeGreaterThan(beatTime(BEATS[i - 1]!))
  })
  it('idle -> running -> done, firing every beat once and in order', () => {
    const c = new Cutscene()
    expect(c.state).toBe('idle')
    expect(c.update(1)).toEqual([])
    expect(c.start()).toEqual(['busstop'])
    expect(c.running).toBe(true)
    const seen: string[] = ['busstop']
    for (let i = 0; i < 200 && !c.done; i++) seen.push(...c.update(0.1))
    expect(seen).toEqual([...BEATS])
    expect(c.history).toEqual([...BEATS])
    expect(c.state).toBe('done')
    expect(c.update(1)).toEqual([])
  })
  it('reports the beat-local time and length', () => {
    const c = new Cutscene()
    c.start()
    c.update(beatTime('signal') + 0.5)
    expect(c.beat).toBe('signal')
    expect(c.local).toBeCloseTo(0.5, 5)
    expect(c.beatLength).toBeCloseTo(beatTime('stalk') - beatTime('signal'), 5)
    expect(c.progress).toBeGreaterThan(0)
    expect(c.progress).toBeLessThan(1)
  })
  it('several beats in one large step still arrive in order', () => {
    const c = new Cutscene()
    c.start()
    expect(c.update(beatTime('lunge') + 0.01)).toEqual(['signal', 'stalk', 'lunge'])
  })
  it('first press fast-forwards (beats still play), the second skips to black then done', () => {
    const c = new Cutscene()
    c.start()
    c.update(1)
    expect(c.press()).toBe('fast-forward')
    expect(c.fastForwarding).toBe(true)
    expect(c.rate).toBe(CS.fastForwardRate)
    const ff = c.update(1)
    expect(ff).toContain('signal')
    expect(c.press()).toBe('skip')
    expect(c.beat).toBe('black')
    expect(c.skipped).toBe(true)
    expect(c.fastForwarding).toBe(false)
    expect(c.history).not.toContain('lunge')
    const rest = c.update(CS.skipBlackSeconds + 0.01)
    expect(rest).toEqual(['done'])
    expect(c.done).toBe(true)
  })
  it('skip from the start jumps to black without firing the beats in between', () => {
    const c = new Cutscene()
    c.start()
    expect(c.skip()).toEqual(['black'])
    expect(c.history).toEqual(['busstop', 'black'])
    expect(c.update(CS.skipBlackSeconds * 0.5)).toEqual([])
    expect(c.update(CS.skipBlackSeconds)).toEqual(['done'])
  })
  it('finish() ends at once (skipToPlaying); presses do nothing when not running', () => {
    const c = new Cutscene()
    expect(c.press()).toBe('none')
    c.start()
    const out = c.finish()
    expect(out[out.length - 1]).toBe('done')
    expect(c.done).toBe(true)
    expect(c.press()).toBe('none')
    expect(c.finish()).toEqual([])
  })
  it('reset makes it replayable (Change survivor plays it again)', () => {
    const c = new Cutscene()
    c.start()
    c.finish()
    c.reset()
    expect(c.state).toBe('idle')
    expect(c.history).toEqual([])
    expect(c.start()).toEqual(['busstop'])
    let n = 0
    while (!c.done && n++ < 500) c.update(0.05)
    expect(c.history).toEqual([...BEATS])
  })
  it('has captions for the bus stop, the signal and the stalker', () => {
    expect(STORY.busStop.captions.busstop).toMatch(/bus/i)
    expect(STORY.busStop.captions.signal.length).toBeGreaterThan(0)
    expect(STORY.busStop.captions.stalk).toMatch(/streetlamp/i)
    expect(STORY.busStop.noService).toBe('NO SERVICE')
  })
})

// ---- 3. gendered voice formants ----------------------------------------------------------------
describe('Phase 6: gendered voice formant selection', () => {
  it('female pitch is about an octave above male', () => {
    const m = voiceProfile('male')
    const f = voiceProfile('female')
    expect(f.f0 / m.f0).toBeGreaterThan(1.7)
    expect(f.f0 / m.f0).toBeLessThan(2.3)
    expect(f.breathiness).toBeGreaterThan(m.breathiness)
    expect(f.tiltHz).toBeGreaterThan(m.tiltHz)
  })
  it('picks a distinct formant table per survivor; female formants are higher for every vowel', () => {
    for (const v of VOWELS) {
      const m = formants('male', v)
      const f = formants('female', v)
      expect(m).toEqual(V.formants.male[v])
      expect(f).toEqual(V.formants.female[v])
      for (let i = 0; i < 3; i++) expect(f[i]).toBeGreaterThan(m[i]!)
      expect(m[0]).toBeLessThan(m[1]!)
      expect(m[1]).toBeLessThan(m[2]!)
    }
  })
  it('vowels differ: /i/ has a low F1 and a high F2, /a/ the opposite', () => {
    for (const g of GENDERS) {
      expect(formants(g, 'i')[0]).toBeLessThan(formants(g, 'a')[0])
      expect(formants(g, 'i')[1]).toBeGreaterThan(formants(g, 'a')[1])
    }
  })
  it('band-pass Q values are positive and finite', () => {
    for (const g of GENDERS)
      for (const v of VOWELS) for (const q of formantQ(g, v)) {
        expect(q).toBeGreaterThan(0.5)
        expect(Number.isFinite(q)).toBe(true)
      }
  })
  it('wordVowel maps a word onto its first vowel', () => {
    expect(wordVowel('home')).toBe('o')
    expect(wordVowel('Why')).toBe('i')
    expect(wordVowel('get')).toBe('uh')
    expect(wordVowel('out')).toBe('o')
    expect(wordVowel('...')).toBe('uh')
  })
})

// ---- 4. pain vocalisations ---------------------------------------------------------------------
describe('Phase 6: pain vocalisations', () => {
  it('maps hit / jolt / stumble to "Ouch!" / "Ooh—!" / "Ngh!"', () => {
    expect(PAIN_KINDS).toEqual(['hit', 'jolt', 'stumble'])
    expect(painLine('hit')).toBe('Ouch!')
    expect(painLine('jolt')).toBe('Ooh\u2014!')
    expect(painLine('stumble')).toBe('Ngh!')
  })
  it('each cry is short, voiced and carries its subtitle text', () => {
    for (const g of GENDERS)
      for (const k of PAIN_KINDS) {
        const p = painPlan(k, g, fixed())
        expect(p.kind).toBe('pain')
        expect(p.gender).toBe(g)
        expect(p.text).toBe(painLine(k))
        expect(p.seconds).toBeGreaterThan(0.15)
        expect(p.seconds).toBeLessThan(1)
        expect(p.seconds).toBeGreaterThanOrEqual(planSeconds(p.segments) - 1e-9)
        expect(p.segments.some(s => s.voiced)).toBe(true)
      }
  })
  it('the female cry is pitched higher than the male one for the same pain', () => {
    for (const k of PAIN_KINDS) {
      const m = painPlan(k, 'male', fixed())
      const f = painPlan(k, 'female', fixed())
      const peak = (p: typeof m) => Math.max(...p.segments.map(s => Math.max(s.f0From, s.f0To)))
      expect(peak(f)).toBeGreaterThan(peak(m) * 1.6)
    }
  })
  it('"Ouch!" ends with the "ch" burst; "Ngh!" is nasal', () => {
    expect(painPlan('hit', 'male', fixed()).consonants.length).toBe(1)
    expect(painPlan('stumble', 'female', fixed()).segments.some(s => s.vowel === 'ng')).toBe(true)
    expect(painPlan('jolt', 'male', fixed()).segments.filter(s => s.voiced).every(s => s.vowel === 'u')).toBe(true)
  })
  it('the director holds back a second cry inside the cooldown (unless forced)', () => {
    const d = new VoiceDirector('female', fixed())
    const a = d.pain('hit')
    expect(a?.type).toBe('pain')
    expect(a && a.type === 'pain' && a.text).toBe('Ouch!')
    expect(d.pain('jolt')).toBeNull()
    expect(d.stats.suppressed).toBe(1)
    expect(d.pain('stumble', true)?.type).toBe('pain')
    run(d, V.painCooldownSeconds + 0.1, CALM)
    const b = d.pain('jolt')
    expect(b && b.type === 'pain' && b.plan.gender).toBe('female')
    expect(d.stats.pains).toBe(3)
  })
  it('pain shakes the survivor (injury) and the shock wears off', () => {
    const d = new VoiceDirector('male', fixed())
    d.pain('hit')
    expect(d.injury).toBeCloseTo(V.injury.hit, 5)
    expect(d.injured).toBe(true)
    run(d, 30, CALM, 0.5)
    expect(d.injury).toBeLessThan(V.injury.hit)
    for (let i = 0; i < 6; i++) d.pain('hit', true)
    expect(d.injury).toBeLessThanOrEqual(1)
  })
  it('setGender switches the voice of later cries', () => {
    const d = new VoiceDirector('male', fixed())
    d.setGender('female')
    const e = d.pain('hit')
    expect(e && e.type === 'pain' && e.plan.f0).toBe(voiceProfile('female').f0)
  })
})

// ---- 5. repeating panic lines ------------------------------------------------------------------
describe('Phase 6: repeating panic lines', () => {
  it('has the three lines in order', () => {
    expect(STORY.voiceLines.panic).toEqual(PANIC)
  })
  it('stays quiet while the survivor is calm', () => {
    const d = new VoiceDirector('male', fixed())
    expect(d.distress(CALM)).toBeNull()
    expect(run(d, 120, CALM, 0.25)).toEqual([])
  })
  it('names the distress: injured, exhausted, stalked, low stamina, low battery', () => {
    const d = new VoiceDirector('male', fixed())
    expect(d.distress({ ...CALM, exhausted: true })).toBe('exhausted')
    expect(d.distress({ ...CALM, fear: V.panic.stalkedFear })).toBe('stalked')
    expect(d.distress({ ...CALM, stamina: V.panic.lowStamina })).toBe('stamina')
    expect(d.distress({ ...CALM, batteryLow: true })).toBe('battery')
    d.pain('hit')
    expect(d.distress(CALM)).toBe('injured')
  })
  it('the first line comes after the first delay, then every 26-38 s', () => {
    const d = new VoiceDirector('female', fixed(0.5))
    const c = { ...CALM, batteryLow: true }
    expect(run(d, V.panic.firstDelaySeconds - 0.5, c).filter(e => e.type === 'panic')).toEqual([])
    const first = run(d, 1, c).filter(e => e.type === 'panic')
    expect(first.length).toBe(1)
    const gap = V.panic.minIntervalSeconds + 0.5 * (V.panic.maxIntervalSeconds - V.panic.minIntervalSeconds)
    expect(run(d, gap - 0.5, c).filter(e => e.type === 'panic')).toEqual([])
    expect(run(d, 1, c).filter(e => e.type === 'panic').length).toBe(1)
  })
  it('cycles the three lines and repeats, each with a murmur and a breath in the same voice', () => {
    const d = new VoiceDirector('female', fixed(0))
    const c = { ...CALM, fear: 0.9 }
    const lines = run(d, 400, c, 0.5).filter(e => e.type === 'panic')
    expect(lines.length).toBeGreaterThanOrEqual(7)
    lines.forEach((e, i) => {
      if (e.type !== 'panic') return
      expect(e.text).toBe(PANIC[i % 3])
      expect(e.reason).toBe('stalked')
      expect(e.plan.kind).toBe('murmur')
      expect(e.plan.gender).toBe('female')
      expect(e.breath.kind).toBe('breath')
      expect(e.breath.gender).toBe('female')
    })
  })
  it('quiet breaths fill the gaps between lines while distressed', () => {
    const d = new VoiceDirector('male', fixed(0.5))
    const ev = run(d, 60, { ...CALM, exhausted: true, stamina: 0 }, 0.25)
    const breaths = ev.filter(e => e.type === 'breath')
    expect(breaths.length).toBeGreaterThanOrEqual(3)
    expect(d.stats.breaths).toBe(breaths.length)
  })
  it('a pain cue brings the next line closer', () => {
    const d = new VoiceDirector('male', fixed())
    expect(d.secondsToPanic).toBe(V.panic.firstDelaySeconds)
    d.pain('jolt')
    expect(d.secondsToPanic).toBeLessThan(V.panic.firstDelaySeconds)
  })
  it('murmurs one syllable per word and rise at the end of a question', () => {
    for (const g of GENDERS) {
      const q = murmurPlan(PANIC[0]!, g, fixed())
      const voiced = q.segments.filter(s => s.voiced)
      expect(voiced.length).toBe(4)
      const last = voiced[voiced.length - 1]!
      expect(last.f0To).toBeGreaterThan(last.f0From)
      const s = murmurPlan(PANIC[1]!, g, fixed())
      const sv = s.segments.filter(x => x.voiced)
      expect(sv.length).toBe(5)
      expect(sv[sv.length - 1]!.f0To).toBeLessThan(sv[sv.length - 1]!.f0From)
      expect(q.gain).toBe(V.murmur.gain)
      expect(q.lowpassHz).toBe(V.murmur.lowpassHz)
    }
    expect(murmurPlan(PANIC[2]!, 'male', fixed()).segments.filter(s => s.voiced).length).toBe(10)
  })
  it('breaths are unvoiced and scale with how bad it is', () => {
    const soft = breathPlan('female', 0.2, fixed())
    const hard = breathPlan('female', 1, fixed())
    expect(soft.segments.every(s => !s.voiced)).toBe(true)
    expect(hard.gain).toBeGreaterThan(soft.gain)
    expect(hard.gain).toBeLessThanOrEqual(V.breath.gain)
  })
  it('reset (Retry) starts the lines over and keeps the survivor', () => {
    const d = new VoiceDirector('female', fixed(0))
    run(d, 100, { ...CALM, fear: 1 }, 0.5)
    d.pain('hit', true)
    expect(d.lineIndex).not.toBe(0)
    d.reset()
    expect(d.lineIndex).toBe(0)
    expect(d.injury).toBe(0)
    expect(d.stats).toEqual({ pains: 0, panics: 0, breaths: 0, suppressed: 0 })
    expect(d.gender).toBe('female')
    expect(d.nextLine()).toBe(PANIC[0])
  })
})

// ---- 6. the audio engine: voice nodes, master volume and disposal -------------------------------
/** A tiny stand-in for the Web Audio API: every node records its connections. */
class FakeParam {
  value = 0
  setValueAtTime(v: number) {
    this.value = v
    return this
  }
  linearRampToValueAtTime(v: number) {
    this.value = v
    return this
  }
  exponentialRampToValueAtTime(v: number) {
    this.value = v
    return this
  }
  setTargetAtTime(v: number) {
    this.value = v
    return this
  }
  cancelScheduledValues() {
    return this
  }
}
const NODES: FakeNode[] = []
class FakeNode {
  [k: string]: unknown;
  out = new Set<unknown>()
  started = false
  stopped = false
  onended: (() => void) | null = null
  buffer: unknown = null
  loop = false
  type = ''
  constructor(readonly kind: string) {
    for (const p of ['gain', 'frequency', 'Q', 'detune', 'pan', 'delayTime', 'threshold', 'ratio', 'knee', 'attack', 'release', 'playbackRate', 'positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ']) this[p] = new FakeParam()
    NODES.push(this)
  }
  connect(n: unknown) {
    this.out.add(n)
    return n
  }
  disconnect() {
    this.out.clear()
  }
  start() {
    this.started = true
  }
  stop() {
    this.stopped = true
  }
  setPosition() {}
  setOrientation() {}
}
class FakeCtx {
  currentTime = 0
  sampleRate = 8000
  state = 'running'
  destination = new FakeNode('destination')
  listener = new FakeNode('listener')
  createBuffer(_c: number, n: number) {
    const d = new Float32Array(n)
    return { getChannelData: () => d, duration: n / 8000 }
  }
  resume() {
    return Promise.resolve()
  }
  suspend() {
    return Promise.resolve()
  }
}
for (const m of ['Gain', 'BiquadFilter', 'Oscillator', 'BufferSource', 'Delay', 'DynamicsCompressor', 'Panner', 'StereoPanner', 'WaveShaper', 'Convolver'])
  (FakeCtx.prototype as unknown as Record<string, () => FakeNode>)[`create${m}`] = () => new FakeNode(m)

describe('Phase 6: the synthesised voice in the audio engine', () => {
  const g = globalThis as unknown as { window?: unknown }
  let had: unknown
  beforeEach(() => {
    had = g.window
    g.window = { AudioContext: FakeCtx, setTimeout, clearTimeout }
    NODES.length = 0
  })
  afterEach(() => {
    g.window = had
  })
  async function engine() {
    const { AudioEngine } = await import('../src/game/audio')
    const a = new AudioEngine()
    a.unlock()
    return a
  }
  it('speaks through three formant band-passes tuned to the survivor', async () => {
    const a = await engine()
    const before = NODES.length
    const ms = a.speak(painPlan('hit', 'female', fixed()))
    expect(ms).toBeGreaterThan(0)
    const made = NODES.slice(before)
    const bp = made.filter(n => n.kind === 'BiquadFilter' && n.type === 'bandpass')
    expect(bp.length).toBe(3)
    expect(made.some(n => n.kind === 'Oscillator' && n.type === 'sawtooth')).toBe(true)
    expect(a.activeVoices).toBe(1)
    expect(a.voiceStats.pain).toBe(1)
  })
  it('male and female cries get different formant frequencies', async () => {
    const a = await engine()
    const f1 = (g: Gender) => {
      const before = NODES.length
      a.speak(painPlan('jolt', g, fixed()))
      const bp = NODES.slice(before).filter(n => n.kind === 'BiquadFilter' && n.type === 'bandpass')
      return (bp[0]!.frequency as FakeParam).value
    }
    expect(f1('female')).toBeGreaterThan(f1('male'))
  })
  it('stopVoices / resetPhase6 disconnect every voice node', async () => {
    const a = await engine()
    const before = NODES.length
    a.speak(painPlan('hit', 'male', fixed()))
    a.speak(murmurPlan(PANIC[2]!, 'male', fixed()))
    a.speak(breathPlan('male', 1, fixed()))
    expect(a.activeVoices).toBe(3)
    const made = NODES.slice(before)
    expect(made.some(n => n.out.size > 0)).toBe(true)
    a.resetPhase6()
    expect(a.activeVoices).toBe(0)
    expect(a.voiceStats.released).toBe(3)
    expect(made.every(n => n.out.size === 0)).toBe(true)
    expect(made.filter(n => n.kind === 'Oscillator' || n.kind === 'BufferSource').every(n => n.stopped)).toBe(true)
  })
  it('a voice that ends on its own releases its nodes', async () => {
    const a = await engine()
    const before = NODES.length
    a.speak(painPlan('stumble', 'female', fixed()))
    const osc = NODES.slice(before).find(n => n.kind === 'Oscillator' && n.type === 'sawtooth')!
    osc.onended?.()
    expect(a.activeVoices).toBe(0)
  })
  it('follows the master volume and mute; muted survivors stay silent', async () => {
    const a = await engine()
    const before = NODES.length
    a.setMasterVolume(0.5)
    const gains = NODES.slice(0, before).filter(n => n.kind === 'Gain')
    // the voice bus is a gain whose level matches master * the configured level
    const lvl = gains.map(n => (n.gain as FakeParam).value)
    expect(lvl.some(v => v > 0 && v <= 1)).toBe(true)
    ;(a as unknown as { muted: boolean }).muted = true
    expect(a.speak(painPlan('hit', 'male', fixed()))).toBe(0)
  })
  it('cutscene sounds (lamp buzz, engine) stop at the cut to black and on reset', async () => {
    const a = await engine()
    a.startLampBuzz()
    a.setLampBuzz(0.5)
    a.engineRoar(1)
    expect(a.activeSceneSounds).toBe(2)
    a.cutToBlack()
    expect(a.activeSceneSounds).toBe(0)
    a.startLampBuzz()
    a.resetPhase6()
    expect(a.activeSceneSounds).toBe(0)
  })
})

// ---- 7. Phase 1-5 regression ------------------------------------------------------------------
describe('Phase 6: Phase 1-5 regression checks', () => {
  it('keeps the earlier config and story entries', () => {
    expect(CONFIG.landmarks.sewageGrate).toMatchObject({ x: 48, z: 25 })
    expect((STORY.acts[3] as { warnings: { thirdGrave: string } }).warnings.thirdGrave).toBe('I TOLD YOU.')
    expect(STORY.endings.secret.finalLine).toBe('Every visitor becomes a keeper.')
    expect(STORY.endings.caught).toBeTruthy()
    expect(CONFIG.intro.seconds).toBeGreaterThan(0)
  })
  it('settings still persist', () => {
    const st = memoryStorage()
    const s = new Settings(st)
    s.setVolume(0.3)
    expect(new Settings(st).state.masterVolume).toBeCloseTo(0.3, 5)
  })
  it('the survivor key does not collide with the settings key', () => {
    const st = memoryStorage()
    new Settings(st).setVolume(0.4)
    new SurvivorChoice(st).choose('female')
    expect(new Settings(st).state.masterVolume).toBeCloseTo(0.4, 5)
    expect(new SurvivorChoice(st).highlighted).toBe('female')
  })
})
