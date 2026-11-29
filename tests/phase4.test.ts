import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/config/config'
import { STORY } from '../src/config/story'
import { ChurchAssault, ChurchRules, churchWave, type GoldPurse } from '../src/game/church'
import { Hiding, enterableSpots } from '../src/game/hiding'
import { Monster, type MonsterEvent, type MonsterWorld, type Percept } from '../src/game/monster'
import { COIN_IDS, Progress } from '../src/game/puzzles'
import { churchHideSpots, churchInterior, hideSpots, inBooth, pocketAnchor, pockets } from '../src/game/world/layout'

const HR = CONFIG.holyRay
const CALL = CONFIG.call
const CH = CONFIG.church
const COST = CONFIG.coins.costPerCallAttempt

/** A purse with `n` gold coins (Progress itself is the purse in the game). */
const purse = (n: number): Progress => {
  const p = new Progress()
  p.addGold(n)
  return p
}
/** rng that returns the given values in turn, then the last one forever. */
const seq = (...v: number[]) => {
  let i = 0
  return () => v[Math.min(i++, v.length - 1)]!
}
/** A church with the panel found and the five coins in the lock; the Holy Ray fully down. */
function awakened(): ChurchRules {
  const r = new ChurchRules()
  r.enter(true)
  r.revealPanel()
  r.socket(COIN_IDS)
  run(r, HR.chargeDurationSeconds + 0.1, purse(0))
  r.drain()
  return r
}
function run(r: ChurchRules, seconds: number, p: GoldPurse, dt = 1 / 20) {
  const events: ReturnType<ChurchRules['drain']> = []
  for (let t = 0; t < seconds; t += dt) {
    r.update(dt, p)
    events.push(...r.drain())
  }
  return events
}

describe('church entry with the Bell Key', () => {
  const bell = STORY.keyChain[4]!
  it('the church doors are the fifth lock, opened by the Bell Key', () => {
    expect(bell.id).toBe('bell_key')
    const p = new Progress()
    expect(p.tryUnlock('church_doors').ok).toBe(false)
    for (const k of STORY.keyChain) p.giveKey(k.id)
    expect(p.tryUnlock('church_doors').ok).toBe(true)
  })
  it('you can only step inside once the doors are open', () => {
    const r = new ChurchRules()
    expect(r.enter(false)).toBe(false)
    expect(r.entered).toBe(false)
    expect(r.revealPanel()).toBe('outside')
    expect(r.enter(true)).toBe(true)
    expect(r.entered).toBe(true)
  })
  it('the interior is its own pocket, far from the village, anchored on the church door', () => {
    expect(Math.hypot(pockets.church.x, pockets.church.z)).toBeGreaterThan(300)
    expect(pocketAnchor.church).toBeDefined()
    // the booth's phone is on the north wall, behind the confessional
    expect(churchInterior.phone.z).toBeLessThan(churchInterior.confessional.zBack + pockets.church.z)
    expect(inBooth(churchInterior.booth.centre.x, churchInterior.booth.centre.z)).toBe(true)
    expect(inBooth(churchInterior.enter.x, churchInterior.enter.z)).toBe(false)
  })
})

describe('church hiding spots', () => {
  it('adds the confessional, the pews and the tower stairs, all enterable with E', () => {
    const ids = churchHideSpots.map(s => s.id).sort()
    expect(ids).toEqual(['church_confessional', 'church_pew', 'church_tower'])
    for (const s of churchHideSpots) {
      expect(hideSpots).toContain(s)
      expect(s.zone).toBe('church')
      expect(enterableSpots()).toContain(s)
      expect(STORY.churchHiding[s.id]).toBeTruthy()
    }
    // the seven village spots are still there
    expect(hideSpots.filter(s => s.zone !== 'church').length).toBeGreaterThanOrEqual(7)
  })
  it('creaks (not breathes) and respects Whispering Wind', () => {
    const h = new Hiding(() => 0.5)
    expect(h.enter('church_pew')).toBe(true)
    expect(h.kind).toBe('pew')
    const tells: string[] = []
    for (let t = 0; t < 30; t += 0.1) {
      h.update(0.1, false)
      for (const e of h.drain()) if (e.type === 'tell') tells.push(e.kind)
    }
    expect(tells.length).toBeGreaterThan(0)
    expect(new Set(tells)).toEqual(new Set(['creak']))
    h.exit()
    const quiet = new Hiding(() => 0)
    quiet.enter('church_tower')
    quiet.drain()
    for (let t = 0; t < 30; t += 0.1) quiet.update(0.1, true)
    expect(quiet.drain().filter(e => e.type === 'tell')).toHaveLength(0)
    expect(h.exposure('church_pew', true)).toBeLessThan(h.exposure('church_pew', false))
    expect(h.exposure('church_confessional', false)).toBeCloseTo(CH.exposure.church_confessional)
  })
})

describe('the hidden booth behind the confessional', () => {
  it('E on the false back panel reveals it, once', () => {
    const r = new ChurchRules()
    r.enter(true)
    expect(r.panelRevealed).toBe(false)
    expect(r.revealPanel()).toBe('revealed')
    expect(r.panelRevealed).toBe(true)
    expect(r.revealPanel()).toBe('already')
    expect(STORY.churchInterior.panelClue).toBe("The Confessor's door has two sides.")
  })
  it('the lock does nothing before the booth is found', () => {
    const r = new ChurchRules()
    r.enter(true)
    expect(r.socket(COIN_IDS).filled).toBe(0)
  })
})

describe('five coins -> Holy Ray and the Elemental Sanctuary Ward', () => {
  it('fills the sockets you hold coins for and waits for the rest', () => {
    const r = new ChurchRules()
    r.enter(true)
    r.revealPanel()
    const a = r.socket(COIN_IDS.slice(0, 3))
    expect(a.added.length).toBe(3)
    expect(a.complete).toBe(false)
    expect(r.ray).toBe('dormant')
    expect(r.socket(COIN_IDS.slice(0, 3)).added.length).toBe(0)
    const b = r.socket(COIN_IDS)
    expect(b.added).toEqual(COIN_IDS.slice(3))
    expect(b.complete).toBe(true)
    expect(r.ray).toBe('charging')
    expect(r.drain().map(e => e.type)).toEqual(['rayCharging'])
  })
  it('the ray charges for CONFIG.holyRay.chargeDurationSeconds, then the ward shields the booth', () => {
    const r = new ChurchRules()
    r.enter(true)
    r.revealPanel()
    r.socket(COIN_IDS)
    r.drain()
    const early = run(r, HR.chargeDurationSeconds * 0.5, purse(0))
    expect(early.length).toBe(0)
    expect(r.rayLevel).toBeGreaterThan(0.3)
    expect(r.shieldActive).toBe(false)
    const late = run(r, HR.chargeDurationSeconds * 0.6, purse(0))
    expect(late.map(e => e.type)).toContain('rayActive')
    expect(r.rayActive).toBe(true)
    expect(r.rayLevel).toBe(1)
    expect(CALL.boothShieldActiveDuringCall).toBe(true)
    expect(r.shieldActive).toBe(true)
    expect(r.safe).toBe(false)
    r.setInBooth(true)
    expect(r.safe).toBe(true)
    expect(STORY.hud.boothShieldActiveText).toMatch(/Ward Active/)
  })
})

describe('the dial: FAMILY vs FRIEND, one gold coin per attempt', () => {
  it('needs the Holy Ray before the phone has a line', () => {
    const r = new ChurchRules()
    r.enter(true)
    r.revealPanel()
    const p = purse(3)
    expect(r.dial('family', p)).toBe('noRay')
    expect(p.gold).toBe(3)
  })
  it('Progress.spendGold takes coins only when you have them', () => {
    const p = purse(2)
    const seen: string[] = []
    p.on('gold', g => seen.push(g ?? ''))
    expect(p.spendGold(1)).toBe(true)
    expect(p.gold).toBe(1)
    expect(p.spendGold(2)).toBe(false)
    expect(p.gold).toBe(1)
    expect(seen).toEqual(['1'])
  })
  it('FAMILY always answers and arrives after familyArrivalSeconds', () => {
    const r = awakened()
    r.setInBooth(true)
    const p = purse(5)
    expect(r.dial('family', p, seq(0.999))).toBe('dialing')
    expect(p.gold).toBe(5 - COST)
    expect(r.dial('friend', p)).toBe('busy')
    expect(p.gold).toBe(5 - COST)
    const ev = run(r, CH.dialSeconds + 0.1, p)
    const ans = ev.find(e => e.type === 'answered')
    expect(ans).toMatchObject({ type: 'answered', choice: 'family', tainted: false, arrivalSeconds: CALL.familyArrivalSeconds })
    expect(r.callPhase).toBe('connected')
    expect(r.arrivalLeft).toBeCloseTo(CALL.familyArrivalSeconds, 0)
  })
  it('FRIEND answers 65% of the time and comes sooner; a miss costs the coin', () => {
    expect(CALL.friendAnswerChance).toBe(0.65)
    const r = awakened()
    r.setInBooth(true)
    const p = purse(2)
    expect(r.dial('friend', p, seq(0.9))).toBe('dialing')
    const miss = run(r, CH.dialSeconds + 0.1, p)
    expect(miss.find(e => e.type === 'noAnswer')).toMatchObject({ goldLeft: 1 })
    expect(r.callPhase).toBe('idle')
    expect(r.over).toBe(false)
    expect(r.dial('friend', p, seq(0.2, 0.99))).toBe('dialing')
    expect(p.gold).toBe(0)
    const hit = run(r, CH.dialSeconds + 0.1, p)
    expect(hit.find(e => e.type === 'answered')).toMatchObject({ choice: 'friend', tainted: false, arrivalSeconds: CALL.friendArrivalSeconds })
    expect(CALL.friendArrivalSeconds).toBeLessThan(CALL.familyArrivalSeconds)
    expect(r.attempts).toBe(2)
  })
})

describe('the church assault: one monster at a time, escalating', () => {
  it('waves escalate in speed and strikes, and cycle through the hunters', () => {
    const w1 = churchWave(1)
    const w2 = churchWave(2)
    const w5 = churchWave(5)
    expect(w1.kind).toBe(CH.waveOrder[0])
    expect(w2.kind).toBe(CH.waveOrder[1])
    expect(w5.kind).toBe(CH.waveOrder[0])
    expect(w2.speedScale).toBeGreaterThan(w1.speedScale)
    expect(w5.speedScale).toBeGreaterThan(w2.speedScale)
    expect(churchWave(50).speedScale).toBeLessThanOrEqual(CH.waveMaxSpeedScale)
    expect(w1.strikes).toBe(CH.firstStrikes)
    expect(w2.strikes).toBe(CH.firstStrikes + 1)
    expect(churchWave(50).strikes).toBe(CH.maxStrikes)
    expect(w1.route.filter(p => p.event === 'strike').length).toBe(w1.strikes)
    expect(w1.route[w1.route.length - 1]!.endEvent).toBe('strikes_done')
    expect(w1.route[0]).toMatchObject({ x: churchInterior.aisle[0]!.x, z: churchInterior.aisle[0]!.z })
  })
  it('never sends the next monster until the current one has gone', () => {
    const a = new ChurchAssault()
    a.start()
    a.update(HR.waveIntervalSeconds - 0.1)
    expect(a.drain()).toEqual([])
    a.update(0.2)
    const first = a.drain()
    expect(first.map(w => w.n)).toEqual([1])
    a.update(HR.waveIntervalSeconds * 10)
    expect(a.drain()).toEqual([])
    a.attackerGone()
    a.update(HR.waveIntervalSeconds + 0.01)
    expect(a.drain().map(w => w.n)).toEqual([2])
    a.stop()
    a.attackerGone()
    a.update(100)
    expect(a.drain()).toEqual([])
  })
  it('the ray awakens the assault; waves arrive through ChurchRules events', () => {
    const r = new ChurchRules()
    r.enter(true)
    r.revealPanel()
    r.socket(COIN_IDS)
    const ev = run(r, HR.chargeDurationSeconds + HR.waveIntervalSeconds + 0.3, purse(0))
    const waves = ev.filter(e => e.type === 'wave')
    expect(waves.length).toBe(1)
    expect(r.assault.phase).toBe('attacking')
  })
  it('a church hunter walks the aisle, strikes the ward, never touches a warded player, then leaves', () => {
    const open: MonsterWorld = { isDeep: () => false, resolve: (x, z) => ({ x, z, hit: false }), sees: () => true }
    const b = churchInterior.booth.centre
    const p: Percept = { x: b.x, z: b.z, hidden: true, spotId: null, noise: 0, lit: false, ember: false, inDeep: false }
    const m = new Monster('caretaker', open, { percept: () => p, discover: () => false, spots: () => [] }, () => 0.5)
    const wave = churchWave(1)
    m.place(wave.route[0]!.x, wave.route[0]!.z, 0)
    m.startScript({ route: wave.route, speed: m.profile.patrolSpeed * wave.speedScale, then: 'leave' })
    const events: MonsterEvent[] = []
    for (let t = 0; t < 120 && !events.some(e => e.type === 'gone'); t += 1 / 30) {
      m.update(1 / 30)
      events.push(...m.drain())
    }
    const strikes = events.filter(e => e.type === 'waypoint' && e.name === 'strike').length
    expect(strikes).toBe(wave.strikes)
    expect(events.some(e => e.type === 'caught')).toBe(false)
  })
})

describe('Endings 1, 2 and 4', () => {
  it('Ending 1 RESCUED: the call connects and you wait in the warded booth', () => {
    const r = awakened()
    r.setInBooth(true)
    const p = purse(1)
    r.dial('family', p)
    const ev = run(r, CH.dialSeconds + CALL.familyArrivalSeconds + 0.2, p)
    expect(ev.find(e => e.type === 'arrived')).toMatchObject({ ending: 'rescued' })
    expect(r.ending).toBeNull()
    expect(r.endingId).toBe('rescued')
    const end = run(r, CH.headlightSeconds + 0.2, p)
    expect(end.find(e => e.type === 'ending')).toMatchObject({ id: 'rescued' })
    expect(STORY.endings.rescued.finalLine).toBe('Somebody came.')
    expect(r.assault.active).toBe(false)
  })
  it('Ending 2 RESCUED, BUT NOT ALONE: the wrong voice answered', () => {
    const r = awakened()
    r.setInBooth(true)
    const p = purse(1)
    r.dial('friend', p, seq(0.1, 0.1))
    const ev = run(r, CH.dialSeconds + CALL.friendArrivalSeconds + CH.headlightSeconds + 0.5, p)
    expect(ev.find(e => e.type === 'answered')).toMatchObject({ tainted: true })
    expect(r.ending).toBe('rescuedNotAlone')
    expect(STORY.endings.rescuedNotAlone.finalLine).toBe('Who did I really call?')
  })
  it('Ending 2 RESCUED, BUT NOT ALONE: you stepped out of the ward while the line was open', () => {
    const r = awakened()
    r.setInBooth(true)
    const p = purse(1)
    r.dial('family', p)
    run(r, CH.dialSeconds + 1, p)
    r.setInBooth(false)
    expect(r.breached).toBe(true)
    expect(r.drain().map(e => e.type)).toContain('breach')
    r.setInBooth(true)
    run(r, CALL.familyArrivalSeconds + CH.headlightSeconds + 0.5, p)
    expect(r.ending).toBe('rescuedNotAlone')
  })
  it('Ending 4 BAD CALL: the friend does not pick up and there is no gold left', () => {
    const r = awakened()
    r.setInBooth(true)
    const p = purse(1)
    r.dial('friend', p, seq(0.99))
    const ev = run(r, CH.dialSeconds + CH.badCallDelaySeconds + 0.3, p)
    expect(ev.find(e => e.type === 'noAnswer')).toMatchObject({ goldLeft: 0 })
    expect(r.ending).toBe('badCall')
    expect(STORY.endings.badCall.finalLine).toBe('No one picked up.')
  })
  it('Ending 4 BAD CALL: dialing with an empty purse', () => {
    const r = awakened()
    r.setInBooth(true)
    const p = purse(0)
    expect(r.dial('family', p)).toBe('noGold')
    run(r, CH.badCallDelaySeconds + 0.2, p)
    expect(r.ending).toBe('badCall')
    expect(r.dial('family', purse(3))).toBe('over')
  })
  it('Retry resets the church, the booth, the ray, the call timers and the waves', () => {
    const r = awakened()
    r.setInBooth(true)
    const p = purse(1)
    r.dial('friend', p, seq(0.1, 0.1))
    run(r, CH.dialSeconds + CALL.friendArrivalSeconds + CH.headlightSeconds + 0.5, p)
    expect(r.ending).toBe('rescuedNotAlone')
    r.reset()
    expect(r.entered).toBe(false)
    expect(r.panelRevealed).toBe(false)
    expect(r.socketed.size).toBe(0)
    expect(r.ray).toBe('dormant')
    expect(r.rayLevel).toBe(0)
    expect(r.callPhase).toBe('idle')
    expect(r.tainted || r.breached).toBe(false)
    expect(r.attempts).toBe(0)
    expect(r.arrivalLeft).toBe(0)
    expect(r.endingId).toBeNull()
    expect(r.assault.wave).toBe(0)
    expect(r.assault.active).toBe(false)
    expect(r.drain()).toEqual([])
    // and the whole thing can be played again
    const again = awakened()
    expect(again.rayActive).toBe(true)
  })
})
