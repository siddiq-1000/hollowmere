import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/config/config'
import { STORY } from '../src/config/story'
import {
  ChainPuzzle, ChimePuzzle, ClueBoard, CoinPowers, COIN_IDS, KEY_IDS, LOCKS, LOCK_IDS, Progress,
  clueRepairedMessage, lockedMessage, visibleMapMarks,
} from '../src/game/puzzles'
import { CameraShake } from '../src/game/shake'
import { Colliders } from '../src/game/world/collision'
import { HOUSE, houseFloorAt, insideHouse } from '../src/game/world/floors'
import { bridge, clampToHollow, clueSpots, fountain, house, lake, toDeck, bridgePoint } from '../src/game/world/layout'
import { groundY, heightAt, isDeepWater, surfaceAt } from '../src/game/world/terrain'

describe('5-key lock chain', () => {
  it('maps lock i to key i of STORY.keyChain', () => {
    expect(LOCK_IDS).toHaveLength(5)
    LOCKS.forEach((l, i) => {
      expect(l.keyId).toBe(STORY.keyChain[i]!.id)
      expect(l.keyName).toBe(STORY.keyChain[i]!.name)
    })
  })
  it('refuses without the key and shows the locked template, then opens with it', () => {
    const p = new Progress()
    for (const l of LOCKS) {
      const no = p.tryUnlock(l.id)
      expect(no.ok).toBe(false)
      if (!no.ok) expect(no.message).toBe(lockedMessage(l.keyName))
      expect(p.giveKey(l.keyId)).toBe(true)
      const yes = p.tryUnlock(l.id)
      expect(yes.ok).toBe(true)
      expect(p.isUnlocked(l.id)).toBe(true)
      const again = p.tryUnlock(l.id)
      expect(again.ok && again.already).toBe(true)
    }
  })
  it('a key does not open the wrong lock', () => {
    const p = new Progress()
    p.giveKey(KEY_IDS[3]!)
    expect(p.tryUnlock('bridge_gate').ok).toBe(false)
    expect(p.tryUnlock('graveyard_gate').ok).toBe(true)
  })
  it('does not give unknown or duplicate keys', () => {
    const p = new Progress()
    expect(p.giveKey('nope')).toBe(false)
    expect(p.giveKey(KEY_IDS[0]!)).toBe(true)
    expect(p.giveKey(KEY_IDS[0]!)).toBe(false)
  })
})

describe('gold coins', () => {
  it('3 in the fountain + 2 in the cellar make 5 and never more', () => {
    const p = new Progress()
    expect(CONFIG.coins.fountainGoldCoins + CONFIG.coins.houseGoldCoins).toBe(5)
    expect(p.addGold(1) + p.addGold(1) + p.addGold(1)).toBe(3)
    expect(p.gold).toBe(3)
    expect(p.addGold(2)).toBe(2)
    expect(p.gold).toBe(5)
    expect(p.addGold(1)).toBe(0)
    expect(p.gold).toBe(5)
  })
})

describe('Elemental Coin powers', () => {
  it('stays locked until the coin is owned', () => {
    const c = new CoinPowers()
    expect(c.activate('coin_water')).toBe('locked')
    c.give('coin_water')
    expect(c.state('coin_water')).toBe('ready')
  })
  it('runs for its active seconds, then cools down for its cooldown seconds', () => {
    const c = new CoinPowers()
    for (const id of COIN_IDS) {
      c.give(id)
      expect(c.activate(id)).toBe('started')
      expect(c.activate(id)).toBe('active')
      const act = (CONFIG.coins.activeDurationSeconds as Record<string, number>)[id]!
      const cool = (CONFIG.coins.cooldownsSeconds as Record<string, number>)[id]!
      expect(act).toBeGreaterThanOrEqual(5)
      expect(act).toBeLessThanOrEqual(7)
      for (let t = 0; t < act - 0.1; t += 0.1) c.update(0.1)
      expect(c.isActive(id)).toBe(true)
      c.update(0.3)
      expect(c.state(id)).toBe('cooldown')
      expect(c.activate(id)).toBe('cooldown')
      expect(c.cooldownLeft(id)).toBeCloseTo(cool, 0)
      const events: string[] = []
      for (let t = 0; t < cool + 0.5; t += 0.1) c.update(0.1).forEach(e => events.push(e.type))
      expect(events).toContain('ready')
      expect(c.state(id)).toBe('ready')
    }
  })
  it('keys 1-5 follow the STORY coin order', () => {
    const c = new CoinPowers()
    expect([1, 2, 3, 4, 5].map(n => c.idForSlot(n))).toEqual(COIN_IDS)
    expect(c.idForSlot(6)).toBeNull()
  })
})

describe('clue restoration', () => {
  it('only the matching coin, within range, restores a clue; each only once', () => {
    const b = new ClueBoard()
    const mud = b.def('shore_markings')!
    expect(b.tryRestore('coin_earth', mud.x, mud.z)).toHaveLength(0)
    expect(b.tryRestore('coin_water', mud.x + 200, mud.z)).toHaveLength(0)
    expect(b.tryRestore('coin_water', mud.x, mud.z).map(d => d.id)).toEqual(['shore_markings'])
    expect(b.isRestored('shore_markings')).toBe(true)
    expect(b.tryRestore('coin_water', mud.x, mud.z)).toHaveLength(0)
  })
  it('has a clue for each of the five coins, in the right place', () => {
    const b = new ClueBoard()
    expect(new Set(b.defs.map(d => d.coin))).toEqual(new Set(COIN_IDS))
    expect(b.def('fountain_arrow')!.coin).toBe('coin_ember')
    expect(b.def('house_page')!.coin).toBe('coin_air')
    expect(b.def('bridge_runes')!.coin).toBe('coin_earth')
    expect(b.pending('coin_earth')).toHaveLength(2)
  })
  it('announces repairs with the HUD template', () => {
    expect(clueRepairedMessage('x')).toBe('Clue restored: x')
  })
  it('the Air coin reveals the torn page text', () => {
    expect(STORY.acts[2]!.tornPageText).toContain("Confessor's door")
  })
})

describe('Elias letter and map marks', () => {
  it('shows nothing until the letter has been read, then six marks and the sewage note', () => {
    const p = new Progress()
    expect(visibleMapMarks(p).numbered).toHaveLength(0)
    expect(visibleMapMarks(p).sewage).toBeNull()
    p.flags.bottleTaken = true
    expect(p.marksUnlocked).toBe(false)
    let fired = 0
    p.on('letter', () => fired++)
    p.readLetter()
    p.readLetter()
    expect(fired).toBe(1)
    const v = visibleMapMarks(p)
    expect(v.numbered.map(m => m.id)).toEqual([1, 2, 3, 4, 5, 6])
    expect(v.sewage?.id).toBe('sewage_dashed')
  })
})

describe('lake chain puzzle', () => {
  it('needs the configured number of good pulls; slips cost one', () => {
    const c = new ChainPuzzle()
    expect(c.pull()).toBe('idle')
    c.start()
    c.setClock(CONFIG.quest.chain.sweepSeconds / 2) // marker = 1, outside the zone
    expect(c.pull()).toBe('slip')
    c.setClock(CONFIG.quest.chain.sweepSeconds / 4) // marker = .5, centre
    expect(c.pull()).toBe('good')
    expect(c.pull()).toBe('good')
    c.setClock(0)
    expect(c.pull()).toBe('slip')
    expect(c.pulls).toBe(1)
    c.setClock(CONFIG.quest.chain.sweepSeconds / 4)
    expect(c.pull()).toBe('good')
    expect(c.pull()).toBe('done')
    expect(c.done).toBe(true)
  })
})

describe('crypt chime puzzle', () => {
  it('needs the toll answered in order, and resets on a wrong strike', () => {
    const c = new ChimePuzzle()
    const seq = CONFIG.quest.chimes.sequence
    expect(c.press(seq[0]! === 0 ? 1 : 0)).toBe('wrong')
    seq.forEach((n, i) => expect(c.press(n)).toBe(i === seq.length - 1 ? 'solved' : 'ok'))
    expect(c.solved).toBe(true)
    expect(c.press(0)).toBe('done')
  })
})

describe('camera shake', () => {
  it('Ash & Stone damps fear shake and tremors', () => {
    const s = new CameraShake()
    s.update(0.016, 1)
    const base = s.amplitude()
    s.damp = CONFIG.powers.shakeDamp
    expect(s.amplitude()).toBeCloseTo(base * CONFIG.powers.shakeDamp, 6)
    s.damp = 1
    s.addTremor(1)
    s.update(CONFIG.powers.tremorSeconds / 2, 0)
    expect(s.tremoring).toBe(true)
    const t = s.rawAmplitude()
    s.damp = CONFIG.powers.shakeDamp
    expect(s.amplitude()).toBeLessThan(t)
    s.update(CONFIG.powers.tremorSeconds, 0)
    expect(s.tremoring).toBe(false)
  })
})

describe('house floor and layout', () => {
  it('the house interior is a raised wooden floor with a ramp through the doorway', () => {
    expect(insideHouse(HOUSE.x, HOUSE.z)).toBe(true)
    expect(houseFloorAt(HOUSE.x, HOUSE.z)).toBeCloseTo(HOUSE.floorY, 5)
    expect(groundY(HOUSE.x, HOUSE.z)).toBeCloseTo(HOUSE.floorY, 5)
    expect(surfaceAt(HOUSE.x, HOUSE.z)).toBe('wood')
    expect(houseFloorAt(HOUSE.x + 40, HOUSE.z)).toBeNull()
    expect(surfaceAt(HOUSE.x + 40, HOUSE.z)).not.toBe('wood')
  })
  it('the shore clue is on dry land and the fountain gate faces the bridge', () => {
    expect(heightAt(lake.shoreClue.x, lake.shoreClue.z)).toBeGreaterThan(0.1)
    expect(isDeepWater(lake.shoreClue.x, lake.shoreClue.z)).toBe(false)
    const bg = toDeck(bridge.gate.x, bridge.gate.z)
    expect(bg.s).toBeLessThan(0)
    expect(Math.hypot(fountain.centre.x - bridge.gate.x, fountain.centre.z - bridge.gate.z)).toBeGreaterThan(fountain.ringRadius)
  })
  it('every clue has a spot, and the hollow clamp keeps the player under the arch', () => {
    for (const c of STORY.clues) expect(clueSpots[c.id]).toBeTruthy()
    const p = clampToHollow(bridgePoint(20, 5).x, bridgePoint(20, 5).z)
    const d = toDeck(p.x, p.z)
    expect(d.s).toBeGreaterThanOrEqual(bridge.hollowS[0])
    expect(d.s).toBeLessThanOrEqual(bridge.hollowS[1])
    expect(house.hatch.x).toBeCloseTo(HOUSE.x, 3)
  })
})

describe('collider handles', () => {
  it('an inactive collider no longer blocks (gates opening update collision)', () => {
    const c = new Colliders()
    const h = c.addBox(0, 0, 1, 1, 0)
    const hit = c.resolve(0.2, 0, 0.3)
    expect(hit.hit).toBe(true)
    h.active = false
    const free = c.resolve(0.2, 0, 0.3)
    expect(free.hit).toBe(false)
    expect(free.x).toBeCloseTo(0.2, 6)
  })
})
