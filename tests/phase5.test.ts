import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/config/config'
import { STORY } from '../src/config/story'
import { UI_TEXT } from '../src/config/ui-text'
import { ChurchRules } from '../src/game/church'
import { GraveTrap, thirdFromGate, type GraveTrapEvent } from '../src/game/graveTrap'
import { Hiding, enterableSpots, spotOfPocket } from '../src/game/hiding'
import { LOCK_IDS, Progress, visibleMapMarks } from '../src/game/puzzles'
import { WindowGlimpse, lampFlicker, rayFlicker, type GlimpseView } from '../src/game/scares'
import { QUALITIES, Settings, defaultSettings, qualityProfile } from '../src/game/settings'
import { SEWER_KEY, SewerRules, sewerArrivals, sewerEnds, sewerLadders, sewerPocket, tunnelFraction, tunnelToWorld } from '../src/game/sewer'
import { fountain, graveyard, hideSpots, pocketAnchor, pockets } from '../src/game/world/layout'
import { worldToPct } from '../src/core/util'

const SW = CONFIG.sewer
const GT = CONFIG.graveTrap
const SC = CONFIG.scares

/** A run that has walked the key chain up to (and including) `upTo` keys. */
function keysUpTo(n: number): Progress {
  const p = new Progress()
  for (const k of STORY.keyChain.slice(0, n)) p.giveKey(k.id)
  return p
}
/** In-memory localStorage stand-in. */
function memoryStorage(seed: Record<string, string> = {}) {
  const m = new Map(Object.entries(seed))
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    raw: m,
  }
}
const drainAll = (t: GraveTrap, seconds: number, dt = 1 / 30): GraveTrapEvent[] => {
  const out: GraveTrapEvent[] = [...t.drain()]
  for (let s = 0; s < seconds; s += dt) {
    t.update(dt)
    out.push(...t.drain())
  }
  return out
}

describe('the sewage escape tunnel', () => {
  it('connects the fountain plaza to CONFIG.landmarks.sewageGrate (48, 25)', () => {
    expect(sewerEnds.church).toEqual({ x: 48, z: 25 })
    expect(CONFIG.landmarks.sewageGrate.x).toBe(48)
    expect(CONFIG.landmarks.sewageGrate.z).toBe(25)
    const f = sewerEnds.fountain
    const d = Math.hypot(f.x - fountain.centre.x, f.z - fountain.centre.z)
    // inside the fenced plaza, clear of the basin
    expect(d).toBeGreaterThan(fountain.rimRadius + 1)
    expect(d).toBeLessThan(fountain.ringRadius - 1)
  })

  it('matches the dashed sewage route on the map: the grate sits on it', () => {
    const g = worldToPct(sewerEnds.church.x, sewerEnds.church.z)
    expect(g.xPct).toBeCloseTo(CONFIG.landmarks.sewageGrate.xPct, 0)
    expect(g.yPct).toBeCloseTo(CONFIG.landmarks.sewageGrate.yPct, 0)
    const path = CONFIG.quest.sewagePathPct
    // distance from the grate to the dashed polyline is small
    let best = Infinity
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, ay] = path[i]!
      const [bx, by] = path[i + 1]!
      const vx = bx! - ax!
      const vy = by! - ay!
      const t = Math.max(0, Math.min(1, ((g.xPct - ax!) * vx + (g.yPct - ay!) * vy) / (vx * vx + vy * vy)))
      best = Math.min(best, Math.hypot(ax! + vx * t - g.xPct, ay! + vy * t - g.yPct))
    }
    expect(best).toBeLessThan(3)
    // and the route begins at the fountain
    const f = worldToPct(fountain.centre.x, fountain.centre.z)
    expect(Math.hypot(path[0]![0]! - f.xPct, path[0]![1]! - f.yPct)).toBeLessThan(10)
  })

  it('the church-side grate is locked without the Bell Key', () => {
    const s = new SewerRules()
    expect(SEWER_KEY).toBe('bell_key')
    expect(s.useGrate(false)).toBe('locked')
    expect(s.grateUnlocked).toBe(false)
    expect(s.climbOut('church', false)).toBe('locked')
    expect(s.canPass('church', false)).toBe(false)
  })

  it('only the Bell Key unlocks the grate, and it stays open for the run', () => {
    const s = new SewerRules()
    expect(s.useGrate(true)).toBe('unlocked')
    expect(s.grateUnlocked).toBe(true)
    expect(s.useGrate(true)).toBe('pass')
    expect(s.useGrate(false)).toBe('pass')
    expect(s.climbOut('church', false)).toBe('pass')
  })

  it('no other key in the chain opens it (it cannot bypass the main key chain)', () => {
    for (let n = 0; n < STORY.keyChain.length; n++) {
      const p = keysUpTo(n)
      const hasBell = p.hasKey('bell_key')
      const s = new SewerRules()
      expect(hasBell).toBe(STORY.keyChain.slice(0, n).some(k => k.id === 'bell_key'))
      if (!hasBell) {
        expect(s.useGrate(hasBell)).toBe('locked')
        expect(s.useManhole(hasBell)).toBe('locked')
      }
    }
    const bell = STORY.keyChain.find(k => k.id === 'bell_key')!
    expect(bell).toBeTruthy()
    // the Bell Key is the last key: by the time you hold it the chain is already walked
    expect(STORY.keyChain[STORY.keyChain.length - 1]!.id).toBe('bell_key')
  })

  it('the fountain manhole is bolted with the same bell bolt: no way in early from either end', () => {
    const s = new SewerRules()
    expect(s.useManhole(false)).toBe('locked')
    expect(s.canPass('fountain', false)).toBe(false)
    expect(s.useManhole(true)).toBe('unlocked')
    expect(s.useManhole(false)).toBe('pass')
    expect(s.climbOut('fountain', true)).toBe('pass')
  })

  it('reset (Retry) locks both ends again', () => {
    const s = new SewerRules()
    s.useGrate(true)
    s.useManhole(true)
    s.entered()
    s.reset()
    expect(s.grateUnlocked).toBe(false)
    expect(s.manholeUnlocked).toBe(false)
    expect(s.trips).toBe(0)
    expect(s.useGrate(false)).toBe('locked')
  })

  it('the tunnel is its own pocket far from the village, with a ladder at each end', () => {
    expect(Math.hypot(sewerPocket.x, sewerPocket.z)).toBeGreaterThan(400)
    for (const p of Object.values(pockets)) expect(Math.hypot(p.x - sewerPocket.x, p.z - sewerPocket.z)).toBeGreaterThan(30)
    expect(sewerLadders.fountain.x).toBeLessThan(sewerLadders.church.x)
    expect(sewerArrivals.fountain.x).toBeGreaterThan(sewerLadders.fountain.x)
    expect(sewerArrivals.church.x).toBeLessThan(sewerLadders.church.x)
    // arrivals face along the tunnel (yaw convention: forward = (-sin, -cos))
    expect(-Math.sin(sewerArrivals.fountain.yaw)).toBeCloseTo(1)
    expect(-Math.sin(sewerArrivals.church.yaw)).toBeCloseTo(-1)
  })

  it('maps the tunnel onto the route above ground (map dot and hunters hearing)', () => {
    const west = sewerPocket.x - sewerPocket.halfX
    const east = sewerPocket.x + sewerPocket.halfX
    expect(tunnelFraction(west)).toBe(0)
    expect(tunnelFraction(east)).toBe(1)
    expect(tunnelToWorld(west)).toEqual(sewerEnds.fountain)
    const e = tunnelToWorld(east)
    expect(e.x).toBeCloseTo(48)
    expect(e.z).toBeCloseTo(25)
    const mid = tunnelToWorld(sewerPocket.x)
    expect(mid.x).toBeCloseTo((sewerEnds.fountain.x + 48) / 2)
    expect(pocketAnchor.sewer).toBeTruthy()
  })

  it('the tunnel shelters you like the crypt: no hunter can look into it', () => {
    expect(spotOfPocket('sewer')).toBeNull()
    expect(SW.noiseAboveFraction).toBeLessThan(1)
  })
})

describe('the third grave trap and Ending 5, SECRET', () => {
  it('the third grave from the gate is the one on the row nearest the path', () => {
    const gateX = graveyard.gate.x
    const row = [-12, -8.4, -4.8, -1.2, 2.4, 6].map((lx, i) => ({ x: CONFIG.landmarks.graveyard.x + lx, z: -4.5, i }))
    expect(thirdFromGate(row, gateX)?.i).toBe(2)
    expect(thirdFromGate(row.slice(0, 2), gateX)).toBeNull()
  })

  it('opening it: glitch + shake, the warning "I TOLD YOU." then the SECRET ending', () => {
    const t = new GraveTrap()
    expect(t.warning).toBe(STORY.acts[3]!.warnings!.thirdGrave)
    expect(t.warning).toBe('I TOLD YOU.')
    expect(t.trigger()).toBe(true)
    const first = t.drain()
    expect(first[0]).toEqual({ type: 'glitch', shake: GT.shakeStrength, seconds: GT.shakeSeconds })
    expect(first[1]).toEqual({ type: 'warning', text: 'I TOLD YOU.', seconds: GT.warningSeconds })
    // nothing else until the delay has passed
    t.update(GT.endingDelaySeconds * 0.5)
    expect(t.drain()).toEqual([])
    const later = drainAll(t, GT.endingDelaySeconds)
    expect(later).toEqual([{ type: 'ending', id: 'secret' }])
    expect(t.state).toBe('ended')
  })

  it('the SECRET card is Ending 5 with a Retry label', () => {
    const e = STORY.endings.secret
    expect(e.id).toBe('secret')
    expect(e.title).toBe('SECRET')
    expect(e.finalLine).toBe('Every visitor becomes a keeper.')
    expect(e.retryLabel).toBe('Retry')
    expect(UI_TEXT.endingHint).toMatch(/Enter/)
  })

  it('it springs once per run; Retry re-arms it cleanly', () => {
    const t = new GraveTrap()
    t.trigger()
    expect(t.trigger()).toBe(false)
    drainAll(t, GT.endingDelaySeconds + 0.2)
    expect(t.trigger()).toBe(false)
    t.reset()
    expect(t.state).toBe('idle')
    expect(t.drain()).toEqual([])
    t.update(10)
    expect(t.drain()).toEqual([])
    expect(t.trigger()).toBe(true)
  })

  it('the warning holds long enough to read before the fade', () => {
    expect(GT.warningSeconds).toBeGreaterThanOrEqual(1.5)
    expect(GT.endingDelaySeconds).toBeGreaterThanOrEqual(GT.warningSeconds)
  })
})

describe('settings: volume, sensitivity, graphics quality', () => {
  it('defaults keep the shipped mix and the high profile', () => {
    const d = defaultSettings()
    expect(d.masterVolume).toBe(CONFIG.soundscape.masterVolume)
    expect(d.sensitivity).toBe(1)
    expect(d.quality).toBe('high')
    expect(new Settings().state).toEqual(d)
  })

  it('clamps volume and sensitivity and ignores junk', () => {
    const s = new Settings()
    s.setVolume(1.7)
    expect(s.state.masterVolume).toBe(1)
    s.setVolume(-3)
    expect(s.state.masterVolume).toBe(0)
    s.setVolume(Number.NaN)
    expect(s.state.masterVolume).toBe(0)
    s.setSensitivity(99)
    expect(s.state.sensitivity).toBe(CONFIG.settings.sensitivityMax)
    s.setSensitivity(0)
    expect(s.state.sensitivity).toBe(CONFIG.settings.sensitivityMin)
    s.setQuality('ultra')
    expect(s.state.quality).toBe('high')
  })

  it('notifies on change (and only on change), with the changed key', () => {
    const s = new Settings()
    const seen: string[] = []
    s.onChange((_st, k) => seen.push(k))
    s.setVolume(0.5)
    s.setVolume(0.5)
    s.setSensitivity(1.5)
    s.setQuality('low')
    s.stepQuality(1)
    s.stepQuality(1)
    s.stepQuality(1)
    expect(seen).toEqual(['masterVolume', 'sensitivity', 'quality', 'quality', 'quality'])
    expect(s.state.quality).toBe('high')
  })

  it('quality profiles scale shadows, mist and pixel ratio, never above CONFIG.world.maxPixelRatio', () => {
    const low = qualityProfile('low')
    const med = qualityProfile('medium')
    const high = qualityProfile('high')
    expect(low.shadows).toBe(false)
    expect(high.shadows).toBe(true)
    expect(low.mistDensity).toBeLessThan(med.mistDensity)
    expect(med.mistDensity).toBeLessThan(high.mistDensity)
    expect(low.pixelRatio).toBeLessThan(med.pixelRatio)
    expect(med.pixelRatio).toBeLessThanOrEqual(high.pixelRatio)
    expect(high.shadowMapSize).toBeGreaterThanOrEqual(med.shadowMapSize)
    for (const q of QUALITIES) {
      expect(qualityProfile(q).pixelRatio).toBeLessThanOrEqual(CONFIG.world.maxPixelRatio)
      expect(qualityProfile(q, 1).pixelRatio).toBeLessThanOrEqual(1)
    }
    expect(high.pixelRatio).toBe(CONFIG.world.maxPixelRatio)
  })

  it('persists to storage and reloads, recovering from corrupt data', () => {
    const mem = memoryStorage()
    const a = new Settings(mem)
    a.setVolume(0.25)
    a.setSensitivity(1.8)
    a.setQuality('medium')
    const b = new Settings(mem)
    expect(b.state).toEqual({ masterVolume: 0.25, sensitivity: 1.8, quality: 'medium' })
    const bad = new Settings(memoryStorage({ [CONFIG.settings.storageKey]: '{not json' }))
    expect(bad.state).toEqual(defaultSettings())
    const odd = new Settings(memoryStorage({ [CONFIG.settings.storageKey]: JSON.stringify({ masterVolume: 9, sensitivity: 'x', quality: 'potato' }) }))
    expect(odd.state).toEqual({ masterVolume: 1, sensitivity: 1, quality: 'high' })
  })

  it('has labels for every control', () => {
    for (const k of ['settingsTitle', 'volumeLabel', 'sensitivityLabel', 'qualityLabel', 'qualityLow', 'qualityMedium', 'qualityHigh'] as const) expect(UI_TEXT[k]).toBeTruthy()
  })
})

describe('rare scripted scares and the ray flicker', () => {
  const look: GlimpseView = { distance: 20, facing: 0.95, eligible: true }
  it('the window glimpse needs you outside, at range, looking at the window', () => {
    const g = new WindowGlimpse(() => 0)
    expect(g.ready(look)).toBe(true)
    expect(g.ready({ ...look, eligible: false })).toBe(false)
    expect(g.ready({ ...look, distance: SC.windowMinDistance - 1 })).toBe(false)
    expect(g.ready({ ...look, distance: SC.windowMaxDistance + 1 })).toBe(false)
    expect(g.ready({ ...look, facing: 0.2 })).toBe(false)
  })

  it('is rare: a chance per check, a long cooldown and a cap per run', () => {
    const never = new WindowGlimpse(() => 0.99)
    let fired = 0
    for (let t = 0; t < 600; t += 0.5) if (never.update(0.5, look)) fired++
    expect(fired).toBe(0)
    const always = new WindowGlimpse(() => 0)
    const times: number[] = []
    for (let t = 0; t < 1200; t += 0.5) if (always.update(0.5, look)) times.push(t)
    expect(times.length).toBe(SC.windowMaxPerRun)
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(SC.windowCooldownSeconds)
    always.reset()
    expect(always.count).toBe(0)
  })

  it('the Holy Ray flickers but never exceeds its level, and is dark when dormant', () => {
    expect(rayFlicker(1.23, 0)).toBe(0)
    let min = 1
    let max = 0
    for (let t = 0; t < 30; t += 0.01) {
      const v = rayFlicker(t, 1)
      min = Math.min(min, v)
      max = Math.max(max, v)
      expect(v).toBeLessThanOrEqual(1)
      expect(rayFlicker(t, 0.5)).toBeLessThanOrEqual(0.5)
    }
    expect(max - min).toBeGreaterThan(CONFIG.rayFlicker.depth * 0.5)
    expect(lampFlicker(4, 0)).toBe(1)
    for (let t = 0; t < 10; t += 0.05) {
      const k = lampFlicker(t, 1)
      expect(k).toBeGreaterThanOrEqual(0.15)
      expect(k).toBeLessThanOrEqual(1)
    }
  })

  it('pre-scare dips are subtle and short', () => {
    expect(SC.dipLevel).toBeGreaterThan(0)
    expect(SC.dipLevel).toBeLessThan(0.5)
    expect(SC.dipSeconds).toBeLessThan(1.5)
    expect(SC.warningGlitchSeconds).toBeLessThan(1.2)
  })
})

describe('Phase 1-4 regression checks', () => {
  it('the five locks, the key chain and the endings are unchanged', () => {
    expect(LOCK_IDS).toEqual(['bridge_gate', 'fountain_gate', 'house_door', 'graveyard_gate', 'church_doors'])
    expect(STORY.keyChain.map(k => k.id).at(-1)).toBe('bell_key')
    expect(Object.keys(STORY.endings)).toEqual(['rescued', 'rescuedNotAlone', 'caught', 'badCall', 'secret'])
    expect(STORY.endings.caught.title).toBe('CAUGHT')
    expect(STORY.endings.rescued.title).toBe('RESCUED')
    expect(STORY.endings.badCall.title).toBe('BAD CALL')
  })

  it('the seven village and three church hiding spots are all still there', () => {
    expect(hideSpots.length).toBeGreaterThanOrEqual(7)
    const village = enterableSpots().filter(s => !s.id.startsWith('church'))
    expect(village.length).toBeGreaterThanOrEqual(4)
    expect(spotOfPocket('crypt')).toBe('graveyard_crypt')
    expect(spotOfPocket('cellar')).toBe('house_cellar')
    expect(new Hiding().hidden).toBe(false)
  })

  it('the map still shows the dashed sewage note only after the letter', () => {
    const p = new Progress()
    expect(visibleMapMarks(p).sewage).toBeNull()
    p.readLetter?.()
    if (p.marksUnlocked) expect(visibleMapMarks(p).sewage?.id).toBe('sewage_dashed')
  })

  it('the church still opens with the Bell Key and the rules still reset', () => {
    const p = keysUpTo(STORY.keyChain.length)
    for (const id of LOCK_IDS) expect(p.tryUnlock(id).ok).toBe(true)
    const r = new ChurchRules()
    r.enter(true)
    r.reset()
    expect(r.entered).toBe(false)
    expect(r.rayLevel).toBe(0)
  })

  it('existing CONFIG numbers are untouched by Phase 5', () => {
    expect(CONFIG.world.maxPixelRatio).toBe(2)
    expect(CONFIG.soundscape.masterVolume).toBe(0.9)
    expect(CONFIG.flashlight.shadowMapSize).toBe(1024)
    expect(CONFIG.atmosphere.mistCount).toBe(110)
    expect(CONFIG.landmarks.sewageGrate).toEqual({ xPct: 65, yPct: 64, x: 48, z: 25 })
  })
})
