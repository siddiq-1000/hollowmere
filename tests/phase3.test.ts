import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/config/config'
import { STORY } from '../src/config/story'
import { Hiding, enterableSpots, spotOfPocket } from '../src/game/hiding'
import { Monster, headingOf, type MonsterEvent, type MonsterHost, type MonsterWorld, type Percept, type SearchSpot } from '../src/game/monster'
import { ChainPuzzle, ChimePuzzle, ClueBoard, COIN_IDS, CoinPowers, Progress } from '../src/game/puzzles'
import { ThreatDirector, planFor } from '../src/game/threats'
import { hideSpots, threatLayout } from '../src/game/world/layout'
import { heightAt } from '../src/game/world/terrain'

/** A flat field, deep water from x = 40 on. */
const field = (over: Partial<MonsterWorld> = {}): MonsterWorld => ({
  isDeep: x => x > 40,
  resolve: (x, z) => ({ x, z, hit: false }),
  sees: () => true,
  ...over,
})

const still = (over: Partial<Percept> = {}): Percept => ({ x: 200, z: 200, hidden: false, spotId: null, noise: 0, lit: false, ember: false, inDeep: false, ...over })

function setup(opts: { world?: MonsterWorld; spots?: SearchSpot[]; discover?: boolean; kind?: 'caretaker' | 'lurker' | 'stalker' | 'sentinel' } = {}) {
  const state = { p: still(), discover: opts.discover ?? false, asked: [] as string[] }
  const host: MonsterHost = {
    percept: () => state.p,
    discover: id => {
      state.asked.push(id)
      return state.discover
    },
    spots: () => opts.spots ?? [],
  }
  const m = new Monster(opts.kind ?? 'caretaker', opts.world ?? field(), host, () => 0.5)
  const log: string[] = []
  const events: MonsterEvent[] = []
  const run = (seconds: number, dt = 1 / 30) => {
    for (let t = 0; t < seconds; t += dt) {
      m.update(dt)
      for (const e of m.drain()) {
        events.push(e)
        if (e.type === 'state') log.push(e.to)
      }
    }
  }
  return { m, state, run, log, events }
}

describe('hiding spots', () => {
  it('covers every village location the brief names', () => {
    const ids = hideSpots.map(h => h.id)
    for (const id of ['lake_reeds', 'lake_boat', 'bridge_hollow', 'fountain_statue', 'house_wardrobe', 'house_bed', 'graveyard_crypt', 'graveyard_tomb_a', 'graveyard_tomb_b']) expect(ids).toContain(id)
    expect(enterableSpots().map(h => h.id)).not.toContain('graveyard_crypt')
  })

  it('enters and exits cover, and refuses a second spot while hidden', () => {
    const h = new Hiding(() => 0.5)
    expect(h.hidden).toBe(false)
    expect(h.enter('fountain_statue')).toBe(true)
    expect(h.hidden).toBe(true)
    expect(h.kind).toBe('statue')
    expect(h.enter('lake_reeds')).toBe(false)
    expect(h.exit()?.id).toBe('fountain_statue')
    expect(h.hidden).toBe(false)
    expect(h.exit()).toBeNull()
    // the sealed pocket rooms are not entered with the hide key
    expect(h.enter('graveyard_crypt')).toBe(false)
    expect(h.enter('nowhere')).toBe(false)
    expect(spotOfPocket('crypt')).toBe('graveyard_crypt')
    expect(spotOfPocket('hollow')).toBe('bridge_hollow')
    expect(spotOfPocket(null)).toBeNull()
  })

  it('breathes every few seconds, and Whispering Wind keeps it silent', () => {
    const loud = new Hiding(() => 0)
    loud.enter('house_wardrobe')
    loud.drain()
    for (let t = 0; t < 5; t += 0.1) loud.update(0.1, false)
    const tells = loud.drain().filter(e => e.type === 'tell')
    expect(tells.length).toBe(1)
    expect(tells[0]).toMatchObject({ kind: 'creak', radius: CONFIG.stealth.tellRadius })
    const quiet = new Hiding(() => 0)
    quiet.enter('lake_reeds')
    quiet.drain()
    for (let t = 0; t < 30; t += 0.1) quiet.update(0.1, true)
    expect(quiet.drain().filter(e => e.type === 'tell')).toHaveLength(0)
  })

  it('wading into reeds is loud, and the Coin of Still Water dampens it', () => {
    const a = new Hiding()
    a.enter('lake_reeds', false, false)
    const b = new Hiding()
    b.enter('lake_reeds', false, true)
    expect(a.noise).toBe(CONFIG.stealth.waterEntryNoise)
    expect(b.noise).toBeLessThan(a.noise)
    for (let t = 0; t < 2; t += 0.1) a.update(0.1, false)
    expect(a.noise).toBe(0)
    const c = new Hiding()
    c.enter('fountain_statue')
    expect(c.noise).toBe(0)
  })

  it('a close search finds you by chance, certainly if you were seen, less often with Whispering Wind', () => {
    const h = new Hiding()
    h.enter('house_bed')
    const base = CONFIG.stealth.exposure.house_bed
    expect(h.discovered('house_bed', false, base - 0.01)).toBe(true)
    expect(h.discovered('house_bed', false, base + 0.01)).toBe(false)
    expect(h.discovered('house_bed', true, base * 0.9)).toBe(false)
    expect(h.exposure('house_bed', true)).toBeLessThan(h.exposure('house_bed', false))
    expect(h.discovered('lake_reeds', false, 0)).toBe(false)
    h.exit()
    h.enter('house_bed', true)
    expect(h.discovered('house_bed', true, 0.999)).toBe(true)
  })
})

describe('Caretaker state machine', () => {
  const route = [{ x: 0, z: 0 }, { x: 30, z: 0 }]

  it('uses the master numbers from CONFIG.caretaker', () => {
    const { m } = setup()
    expect(m.profile.patrolSpeed).toBe(CONFIG.caretaker.patrolSpeed)
    expect(m.profile.chaseSpeed).toBe(CONFIG.caretaker.chaseSpeed)
    expect(m.profile.sightRange).toBe(CONFIG.caretaker.sightRange)
    expect(m.profile.closeRange).toBe(CONFIG.caretaker.closeRange)
    expect(CONFIG.caretaker.chaseSpeed).toBeLessThan(CONFIG.world.runSpeed)
  })

  it('loops along its route at the patrol speed', () => {
    const { m, run } = setup()
    m.place(0, 0, headingOf(1, 0))
    m.startPatrol(route)
    run(4)
    expect(m.state).toBe('patrol')
    expect(m.x).toBeGreaterThan(CONFIG.caretaker.patrolSpeed * 4 * 0.7)
    expect(m.x).toBeLessThan(CONFIG.caretaker.patrolSpeed * 4 * 1.05)
  })

  it('goes Patrol -> Investigate -> Chase -> Search -> Patrol', () => {
    const { m, state, run, log } = setup()
    m.place(0, 0, headingOf(1, 0))
    m.startPatrol(route)
    run(1)
    expect(m.state).toBe('patrol')
    // a runner far to the side is heard (28 m) but not seen
    state.p = still({ x: 10, z: 22, noise: CONFIG.audio.runHearRadius })
    run(0.5)
    expect(m.state).toBe('investigate')
    // the flashlight beam falls on the player inside sight range
    state.p = still({ x: m.x + 8, z: m.z, noise: 0, lit: true })
    m.yaw = headingOf(1, 0)
    run(0.2)
    expect(m.state).toBe('chase')
    // the player dives into cover: sight is lost, then he searches
    state.p = still({ x: m.x + 8, z: m.z, hidden: true, spotId: 'x' })
    run(CONFIG.monsters.loseSightSeconds + 0.6)
    expect(m.state).toBe('search')
    // after the search duration he is back on patrol
    run(CONFIG.caretaker.searchDurationSeconds + 6)
    expect(m.state).toBe('patrol')
    expect(log).toEqual(['patrol', 'investigate', 'chase', 'search', 'patrol'])
  })

  it('hears walking within 10 m and running within 28 m, and no further', () => {
    const walk = setup()
    walk.m.place(0, 0)
    walk.m.startPatrol([{ x: 0, z: 0 }])
    walk.state.p = still({ x: 0, z: CONFIG.audio.walkHearRadius + 2, noise: CONFIG.audio.walkHearRadius })
    walk.run(0.3)
    expect(walk.m.state).toBe('patrol')
    walk.state.p = still({ x: 0, z: CONFIG.audio.walkHearRadius - 1, noise: CONFIG.audio.walkHearRadius })
    walk.run(0.3)
    expect(walk.m.state).toBe('investigate')
    const run = setup()
    run.m.place(0, 0)
    run.m.startPatrol([{ x: 0, z: 0 }])
    run.state.p = still({ x: 0, z: 26, noise: CONFIG.audio.runHearRadius })
    run.run(0.3)
    expect(run.m.state).toBe('investigate')
  })

  it('chases when you get close even in the dark, but never sees a hidden player', () => {
    const a = setup()
    a.m.place(0, 0, headingOf(0, 1))
    a.m.startPatrol(route)
    a.state.p = still({ x: 0, z: CONFIG.caretaker.closeRange - 0.5 })
    a.run(0.2)
    expect(a.m.state).toBe('chase')
    const b = setup()
    b.m.place(0, 0, headingOf(0, 1))
    b.m.startPatrol(route)
    b.state.p = still({ x: 0, z: 2, hidden: true, spotId: 'lake_reeds', lit: true })
    b.run(1)
    expect(b.m.state).toBe('patrol')
    expect(b.m.caught).toBe(false)
  })

  it('does not see a light behind him or out of range, and the Ember coin masks distant aggro', () => {
    const behind = setup()
    behind.m.place(0, 0, headingOf(0, -1))
    behind.m.startPatrol([{ x: 0, z: 0 }])
    behind.state.p = still({ x: 0, z: 10, lit: true })
    behind.run(0.05)
    expect(behind.m.state).toBe('patrol')
    const far = setup()
    far.m.place(0, 0, headingOf(0, 1))
    far.m.startPatrol([{ x: 0, z: 0 }])
    far.state.p = still({ x: 0, z: CONFIG.caretaker.sightRange + 4, lit: true })
    far.run(0.05)
    expect(far.m.state).toBe('patrol')
    const lit = setup()
    lit.m.place(0, 0, headingOf(0, 1))
    lit.m.startPatrol([{ x: 0, z: 0 }])
    lit.state.p = still({ x: 0, z: 12, lit: true })
    lit.run(0.05)
    expect(lit.m.state).toBe('chase')
    const ember = setup()
    ember.m.place(0, 0, headingOf(0, 1))
    ember.m.startPatrol([{ x: 0, z: 0 }])
    ember.state.p = still({ x: 0, z: 12, lit: true, ember: true })
    ember.run(0.05)
    expect(ember.m.state).toBe('patrol')
  })

  it('catches on contact when unhidden, never when hidden', () => {
    const a = setup()
    a.m.place(0, 0, 0)
    a.m.startPatrol(route)
    a.state.p = still({ x: 0.6, z: 0.4 })
    a.run(0.1)
    expect(a.m.caught).toBe(true)
    expect(a.events.some(e => e.type === 'caught' && e.how === 'contact')).toBe(true)
    const b = setup()
    b.m.place(0, 0, 0)
    b.m.startPatrol(route)
    b.state.p = still({ x: 0.6, z: 0.4, hidden: true, spotId: 'fountain_statue' })
    b.run(0.1)
    expect(b.m.caught).toBe(false)
  })

  it('searches nearby hiding spots, and a close search can discover you', () => {
    const spots = [{ id: 'fountain_statue', x: 6, z: 0 }]
    const found = setup({ spots, discover: true })
    found.m.place(0, 0, headingOf(1, 0))
    found.m.startPatrol(route)
    found.state.p = still({ x: 6, z: 0.5, hidden: true, spotId: 'fountain_statue', noise: 40 })
    found.run(1)
    found.state.p = still({ x: 6, z: 0.5, hidden: true, spotId: 'fountain_statue', noise: 0 })
    found.run(14)
    expect(found.state.asked).toContain('fountain_statue')
    expect(found.events.some(e => e.type === 'inspect')).toBe(true)
    expect(found.events.some(e => e.type === 'caught' && e.how === 'search')).toBe(true)
    expect(found.m.caught).toBe(true)
    const missed = setup({ spots, discover: false })
    missed.m.place(0, 0, headingOf(1, 0))
    missed.m.startPatrol(route)
    missed.state.p = still({ x: 6, z: 0.5, hidden: true, spotId: 'fountain_statue', noise: 40 })
    missed.run(1)
    missed.state.p = still({ x: 6, z: 0.5, hidden: true, spotId: 'fountain_statue', noise: 0 })
    missed.run(20)
    expect(missed.state.asked).toContain('fountain_statue')
    expect(missed.m.caught).toBe(false)
    expect(missed.m.state).toBe('patrol')
  })
})

describe('deep water rule', () => {
  it('never enters deep water, however hard it is chasing', () => {
    const { m, state, run } = setup()
    m.place(0, 0, headingOf(1, 0))
    m.startPatrol([{ x: 0, z: 0 }])
    state.p = still({ x: 60, z: 0, lit: true, noise: 28, inDeep: true })
    let maxX = 0
    for (let i = 0; i < 40; i++) {
      run(0.5)
      maxX = Math.max(maxX, m.x)
    }
    expect(maxX).toBeLessThan(40)
    expect(m.x).toBeLessThan(40)
    // he gave up on the swimmer instead of hovering at the shore
    expect(m.state).not.toBe('chase')
  })

  it('treats the real lake as deep: the shore stops him, the village terrain does not', () => {
    const deep = (x: number, z: number) => heightAt(x, z) < CONFIG.monsters.deepWaterHeight
    expect(deep(threatLayout.lake.spawn.x, threatLayout.lake.spawn.z)).toBe(false)
    expect(deep(-100, 66)).toBe(true) // open lake water
    expect(deep(CONFIG.landmarks.fountain.x, CONFIG.landmarks.fountain.z)).toBe(false)
  })

  it('a patrolling monster that is walled in turns round instead of freezing', () => {
    const wall = field({ resolve: (x, z) => (x > 10 ? { x: 10, z, hit: true } : { x, z, hit: false }) })
    const { m, run } = setup({ world: wall })
    m.place(0, 0, headingOf(1, 0))
    m.startPatrol([{ x: 0, z: 0 }, { x: 30, z: 0 }])
    run(20)
    expect(m.x).toBeLessThan(11)
    expect(m.state).toBe('patrol')
  })
})

describe('coin pickups trigger attacks', () => {
  it('maps every Elemental Coin to its zone beat and monster', () => {
    const expected: Record<string, [string, string]> = {
      coin_water: ['lake', 'lurker'],
      coin_earth: ['bridge', 'caretaker'],
      coin_ember: ['fountain', 'stalker'],
      coin_air: ['house', 'caretaker'],
      coin_bell: ['graveyard', 'sentinel'],
    }
    for (const id of COIN_IDS) {
      const plan = planFor(id)!
      expect(plan, id).not.toBeNull()
      expect([plan.area, plan.monster]).toEqual(expected[id])
      expect(plan.note.length).toBeGreaterThan(10)
      if (!plan.persistent) expect(plan.route.length).toBeGreaterThan(2)
    }
    expect(planFor('coin_nothing')).toBeNull()
  })

  it('the bridge beat crosses the span and the house beat breaches the door and goes upstairs', () => {
    const bridge = planFor('coin_earth')!
    expect(bridge.route.some(w => w.wait === CONFIG.threats.bridgeTurnWaitSeconds)).toBe(true)
    const house = planFor('coin_air')!
    const events = house.route.map(w => w.event).filter(Boolean)
    expect(events).toEqual(['door', 'upstairs', 'hatch'])
    expect(house.route.find(w => w.event === 'upstairs')?.wait).toBe(CONFIG.threats.houseUpstairsSeconds)
    expect(planFor('coin_bell')!.persistent).toBe(true)
  })

  it('shows the warning at once and starts the beat after the delay, once per coin', () => {
    const d = new ThreatDirector()
    const plan = d.trigger('coin_water')
    expect(plan?.monster).toBe('lurker')
    const first = d.drain()
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ type: 'warning' })
    expect(STORY.hud.monsterIncomingWarning).toMatch(/HIDE/)
    d.update(CONFIG.threats.startDelaySeconds - 0.5)
    expect(d.drain()).toHaveLength(0)
    d.update(0.6)
    const launched = d.drain()
    expect(launched).toHaveLength(1)
    expect(launched[0]).toMatchObject({ type: 'launch' })
    expect(d.launched).toBe(1)
    expect(d.trigger('coin_water')).toBeNull()
    expect(d.trigger('coin_other')).toBeNull()
    for (const id of ['coin_earth', 'coin_ember', 'coin_air', 'coin_bell']) expect(d.trigger(id)).not.toBeNull()
    d.update(10)
    expect(d.drain().filter(e => e.type === 'launch')).toHaveLength(4)
  })
})

describe('CAUGHT -> Retry resets everything', () => {
  it('forgets progress, coins, hiding and every monster', () => {
    // a run in progress
    const progress = new Progress()
    progress.giveKey('rusted_gate')
    progress.giveCoin('coin_water')
    progress.addGold(3)
    progress.restoreClue('house_page')
    progress.flags.chestOpened = true
    const powers = new CoinPowers()
    powers.give('coin_water')
    powers.activate('coin_water')
    const board = new ClueBoard()
    board.restored.add('house_page')
    const chain = new ChainPuzzle()
    chain.pulls = 3
    chain.done = true
    const chime = new ChimePuzzle()
    chime.solved = true
    const hiding = new Hiding()
    hiding.enter('lake_reeds')
    const director = new ThreatDirector()
    director.trigger('coin_water')
    const { m, state, run } = setup()
    m.place(0, 0, 0)
    m.startPatrol([{ x: 0, z: 0 }])
    state.p = still({ x: 0.5, z: 0.5 })
    run(0.1)
    expect(m.caught).toBe(true)

    // Retry
    progress.reset()
    powers.reset()
    board.reset()
    chain.reset()
    chime.resetAll()
    hiding.reset()
    director.reset()
    m.reset()

    expect(progress.keys.size + progress.used.size + progress.coins.size + progress.clues.size).toBe(0)
    expect(progress.gold).toBe(0)
    expect(Object.values(progress.flags).every(v => v === false)).toBe(true)
    for (const id of COIN_IDS) expect(powers.state(id)).toBe('unowned')
    expect(board.restored.size).toBe(0)
    expect([chain.pulls, chain.done, chain.running]).toEqual([0, false, false])
    expect([chime.pos, chime.solved]).toEqual([0, false])
    expect(hiding.hidden).toBe(false)
    expect(hiding.noise).toBe(0)
    expect(director.waiting).toBe(0)
    expect(director.has('coin_water')).toBe(false)
    expect(m.caught).toBe(false)
    expect(m.state).toBe('dormant')
    // and it can all be played again
    expect(director.trigger('coin_water')).not.toBeNull()
    expect(hiding.enter('lake_reeds')).toBe(true)
    run(1)
    expect(m.state).toBe('dormant')
  })
})
