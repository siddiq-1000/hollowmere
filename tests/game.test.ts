import { describe, expect, it } from 'vitest'
import { CONFIG } from '../src/config/config'
import { worldToPct } from '../src/core/util'
import { Battery } from '../src/game/flashlight'
import { Interactions } from '../src/game/items'
import { Player, type WalkWorld } from '../src/game/player'
import { Colliders } from '../src/game/world/collision'

function flatWorld(deep: (x: number, z: number) => boolean = () => false): WalkWorld & { colliders: Colliders } {
  return { colliders: new Colliders(), limits: { x: 100, z: 60 }, groundY: () => 0.3, isDeepWater: deep }
}
const FORWARD = { moveX: 0, moveY: 1, run: false }
const RUN = { moveX: 0, moveY: 1, run: true }
function simulate(p: Player, seconds: number, intent = FORWARD) {
  for (let t = 0; t < seconds; t += 1 / 60) p.update(1 / 60, intent)
}

describe('Player', () => {
  it('walks at roughly the configured speed and runs faster', () => {
    const w = new Player(flatWorld(), 0, 0, 0)
    simulate(w, 3)
    const walked = Math.hypot(w.x, w.z)
    const r = new Player(flatWorld(), 0, 0, 0)
    simulate(r, 3, RUN)
    const ran = Math.hypot(r.x, r.z)
    expect(walked).toBeGreaterThan(CONFIG.world.walkSpeed * 3 * 0.8)
    expect(walked).toBeLessThan(CONFIG.world.walkSpeed * 3 * 1.05)
    expect(ran).toBeGreaterThan(walked * 1.4)
  })
  it('faces -z (north) at yaw 0 and turns with yaw', () => {
    const p = new Player(flatWorld(), 0, 0, 0)
    simulate(p, 1)
    expect(p.z).toBeLessThan(-2)
    const q = new Player(flatWorld(), 0, 0, Math.PI / 2)
    simulate(q, 1)
    expect(q.x).toBeLessThan(-2) // yaw +90 deg turns left, to -x
  })
  it('drains stamina over ~5 s of running, locks out, then recovers', () => {
    const p = new Player(flatWorld(), 0, 0, 0)
    simulate(p, 2.5, RUN)
    expect(p.stamina).toBeGreaterThan(0.4)
    expect(p.stamina).toBeLessThan(0.6)
    simulate(p, 2.6, RUN)
    expect(p.stamina).toBeLessThan(0.1)
    expect(p.exhausted).toBe(true)
    expect(p.running).toBe(false)
    simulate(p, 0.5, RUN)
    expect(p.running).toBe(false)
    simulate(p, 6, { moveX: 0, moveY: 0, run: false })
    expect(p.stamina).toBe(1)
    expect(p.exhausted).toBe(false)
  })
  it('is stopped by colliders and by deep water, and clamped to the world limits', () => {
    const wall = flatWorld()
    wall.colliders.addBox(0, -5, 4, 0.5)
    const p = new Player(wall, 0, 0, 0)
    simulate(p, 4)
    expect(p.z).toBeGreaterThan(-4.5)
    const lake = new Player(flatWorld((_x, z) => z < -3), 0, 0, 0)
    simulate(lake, 4)
    expect(lake.z).toBeGreaterThan(-3.2)
    const edge = new Player(flatWorld(), 0, 0, 0)
    simulate(edge, 30)
    expect(edge.z).toBeGreaterThanOrEqual(-60.001)
  })
  it('exposes a noise radius for later phases: silent when still, wider when running', () => {
    const p = new Player(flatWorld(), 0, 0, 0)
    simulate(p, 0.5, { moveX: 0, moveY: 0, run: false })
    expect(p.noiseRadius).toBe(0)
    simulate(p, 1, FORWARD)
    expect(p.noiseRadius).toBeLessThanOrEqual(CONFIG.audio.walkHearRadius)
    expect(p.noiseRadius).toBeGreaterThan(0)
    simulate(p, 1, RUN)
    expect(p.noiseRadius).toBe(CONFIG.audio.runHearRadius)
  })
  it('emits footstep events while moving', () => {
    const p = new Player(flatWorld(), 0, 0, 0)
    let steps = 0
    for (let t = 0; t < 4; t += 1 / 60) {
      p.update(1 / 60, FORWARD)
      if (p.step) steps++
    }
    expect(steps).toBeGreaterThan(4)
  })
})

describe('Battery', () => {
  it('drains while the light is on and recharges slowly while off', () => {
    const b = new Battery()
    expect(b.toggle()).toBe(true)
    for (let t = 0; t < 60; t += 0.1) b.update(0.1)
    expect(b.charge).toBeCloseTo(1 - 60 / CONFIG.flashlight.batteryDrainSeconds, 1)
    b.toggle()
    const low = b.charge
    for (let t = 0; t < 60; t += 0.1) b.update(0.1)
    expect(b.charge).toBeGreaterThan(low)
  })
  it('dies at zero and needs a little charge before it works again', () => {
    const b = new Battery()
    b.toggle()
    b.update(CONFIG.flashlight.batteryDrainSeconds + 1)
    expect(b.on).toBe(false)
    expect(b.dead).toBe(true)
    expect(b.toggle()).toBe(false)
    b.update(CONFIG.flashlight.batteryReenableFraction * CONFIG.flashlight.batteryRechargeSeconds + 1)
    expect(b.toggle()).toBe(true)
  })
  it('reports low battery below the threshold', () => {
    const b = new Battery()
    expect(b.low).toBe(false)
    b.charge = CONFIG.flashlight.lowBatteryFraction - 0.01
    expect(b.low).toBe(true)
  })
})

describe('Interactions (Phase 1 machinery)', () => {
  it('has nothing registered by default and E does nothing', () => {
    const i = new Interactions()
    expect(i.update({ x: 0, z: 0, fx: 0, fz: -1 })).toBeNull()
    expect(i.use()).toBe(false)
    expect(i.prompt()).toBeNull()
  })
  it('selects an item in range and in front, and uses it', () => {
    const i = new Interactions()
    let used = 0
    i.register({ id: 'door', x: 0, z: -2, prompt: () => 'Press E', onUse: () => used++ })
    expect(i.update({ x: 0, z: 0, fx: 0, fz: -1 })?.id).toBe('door')
    expect(i.prompt()).toBe('Press E')
    expect(i.use()).toBe(true)
    expect(used).toBe(1)
  })
  it('ignores items behind the player, out of range or unavailable', () => {
    const i = new Interactions()
    let open = false
    i.register({ id: 'a', x: 0, z: 2, prompt: () => 'x', onUse: () => {} })
    i.register({ id: 'b', x: 0, z: -20, prompt: () => 'x', onUse: () => {} })
    i.register({ id: 'c', x: 0, z: -1, prompt: () => 'x', available: () => open, onUse: () => {} })
    expect(i.update({ x: 0, z: 0, fx: 0, fz: -1 })).toBeNull()
    open = true
    expect(i.update({ x: 0, z: 0, fx: 0, fz: -1 })?.id).toBe('c')
  })
})

describe('Map marker coordinates', () => {
  it('maps the spawn and the church to their landmark percentages', () => {
    const lake = worldToPct(CONFIG.landmarks.lake.x, CONFIG.landmarks.lake.z)
    expect(lake.xPct).toBeCloseTo(CONFIG.landmarks.lake.xPct, 0)
    expect(lake.yPct).toBeCloseTo(CONFIG.landmarks.lake.yPct, 0)
    const church = worldToPct(CONFIG.landmarks.church.x, CONFIG.landmarks.church.z)
    expect(church.xPct).toBeCloseTo(CONFIG.landmarks.church.xPct, 0)
    expect(church.yPct).toBeCloseTo(CONFIG.landmarks.church.yPct, 0)
  })
})
