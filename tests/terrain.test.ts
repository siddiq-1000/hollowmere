import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/config/config'
import { STORY } from '../src/config/story'
import { pctToWorld, worldToPct } from '../src/core/util'
import {
  bridgeSpec, deckAt, groundY, heightAt, isDeepWater, landmarkRegionAt, surfaceAt, waterProximity,
} from '../src/game/world/terrain'

describe('master-prompt CONFIG / STORY', () => {
  it('keeps the supplied landmark coordinates consistent with the percent formula', () => {
    for (const [name, lm] of Object.entries(CONFIG.landmarks)) {
      const w = pctToWorld(lm.xPct, lm.yPct)
      expect(Math.abs(w.x - lm.x), `${name} x`).toBeLessThan(0.6)
      expect(Math.abs(w.z - lm.z), `${name} z`).toBeLessThan(0.6)
    }
  })
  it('keeps the headline tuning values from the brief', () => {
    expect(CONFIG.world).toMatchObject({ width: 320, depth: 180, eyeHeight: 1.7, walkSpeed: 4, runSpeed: 7, fogDensity: 0.024 })
    expect(CONFIG.world.runStaminaSeconds).toBe(5)
    expect(CONFIG.world.staminaRecoverySeconds).toBe(2.5)
    expect(CONFIG.audio).toEqual({ walkHearRadius: 10, runHearRadius: 28, heartbeatNearRadius: 22 })
    expect(CONFIG.caretaker).toEqual({ patrolSpeed: 2.2, chaseSpeed: 5.5, searchDurationSeconds: 8, sightRange: 18, closeRange: 3.5 })
    expect(CONFIG.call.familyArrivalSeconds).toBe(50)
    expect(CONFIG.call.friendAnswerChance).toBe(0.65)
    expect(CONFIG.ui.typewriterLineDelayMs).toBe(450)
  })
  it('keeps the story chain intact', () => {
    expect(STORY.keyChain.map(k => k.id)).toEqual(['rusted_chain_key', 'brass_key', 'iron_key', 'cemetery_key', 'bell_key'])
    expect(STORY.elementalCoins).toHaveLength(5)
    expect(Object.keys(STORY.endings)).toHaveLength(5)
    expect(STORY.acts).toHaveLength(5)
    expect(STORY.hud.defaultObjective).toBe('Find the phone. Call for help.')
    expect(STORY.acts[0]!.openingSubtitle).toBe('No road. No signal. Only a ringing phone, somewhere far away.')
  })
  it('round-trips world and map percentages', () => {
    const p = worldToPct(-16, 0)
    expect(p.xPct).toBeCloseTo(45, 5)
    expect(p.yPct).toBeCloseTo(50, 5)
    const w = pctToWorld(p.xPct, p.yPct)
    expect(w.x).toBeCloseTo(-16, 5)
    expect(w.z).toBeCloseTo(0, 5)
  })
})

describe('terrain', () => {
  const spawn = CONFIG.landmarks.lake
  it('spawns the player on dry ground beside the lake', () => {
    expect(heightAt(spawn.x, spawn.z)).toBeGreaterThan(0.05)
    expect(surfaceAt(spawn.x, spawn.z)).not.toBe('water')
    expect(isDeepWater(spawn.x, spawn.z)).toBe(false)
    expect(waterProximity(spawn.x, spawn.z)).toBeGreaterThan(0.6)
  })
  it('has deep water in the middle of the lake and river', () => {
    expect(isDeepWater(-112, 76)).toBe(true)
    expect(isDeepWater(bridgeSpec.cx + bridgeSpec.ax * 0.1 + -bridgeSpec.az * 2.5, bridgeSpec.cz + bridgeSpec.az * 0.1 + bridgeSpec.ax * 2.5)).toBe(true)
  })
  it('puts the fountain, house, graveyard and church on dry flat ground', () => {
    for (const key of ['fountain', 'hauntedHouse', 'graveyard', 'church'] as const) {
      const p = CONFIG.landmarks[key]
      expect(heightAt(p.x, p.z)).toBeCloseTo(CONFIG.terrain.flatHeight, 1)
      expect(isDeepWater(p.x, p.z)).toBe(false)
    }
  })
  it('lets the player cross the river only by the bridge deck', () => {
    const { cx, cz, ax, az, half } = bridgeSpec
    let wet = 0
    let deepOffDeck = 0
    for (let s = -half - 6; s <= half + 6; s += 0.5) {
      const x = cx + ax * s
      const z = cz + az * s
      if (!deckAt(x, z)) deepOffDeck += isDeepWater(x, z) ? 1 : 0
      expect(isDeepWater(x, z), `deck blocks at s=${s}`).toBe(false)
      if (heightAt(x, z) < 0) wet++
    }
    expect(wet).toBeGreaterThan(8) // the river really is underneath
    expect(deepOffDeck).toBe(0) // …but the approach along the axis is dry or wadeable
    // a parallel line 6 m upstream crosses deep water with no deck
    const ux = cx - az * 0, uz = cz
    let blocked = 0
    for (let s = -half; s <= half; s += 0.5) {
      const x = ux + ax * s + bridgeSpec.ax * 0
      const z = uz + az * s - 8
      if (isDeepWater(x, z)) blocked++
    }
    expect(blocked).toBeGreaterThan(4)
  })
  it('arches the deck above the water and meets the ground at both ends', () => {
    const { cx, cz, ax, az, half } = bridgeSpec
    const mid = deckAt(cx, cz)!
    expect(mid.y).toBeGreaterThan(2)
    const end = deckAt(cx + ax * (half - 0.2), cz + az * (half - 0.2))!
    expect(Math.abs(end.y - heightAt(cx + ax * half, cz + az * half))).toBeLessThan(0.6)
    expect(groundY(cx, cz)).toBeCloseTo(mid.y, 5)
  })
  it('identifies landmark regions for location titles', () => {
    expect(landmarkRegionAt(CONFIG.landmarks.fountain.x, CONFIG.landmarks.fountain.z)?.markId).toBe(3)
    expect(landmarkRegionAt(0, 80)).toBeNull()
  })
})
