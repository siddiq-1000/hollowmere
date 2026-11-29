import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import { mulberry32, valueNoise } from '../../core/util'
import { buildAtmosphere } from './atmosphere'
import { Colliders } from './collision'
import { buildForest, edgeDistance } from './forest'
import { makeMaterials, type BuildCtx, type Flicker } from './kit'
import { buildBridge, bridgeAnchors, type BridgeGate } from './landmarks/bridge'
import { Beacons } from './beacons'
import { buildClueVisuals } from './clueVisuals'
import { buildInteriors, type Pocket } from './interiors'
import { buildPhase5 } from './phase5'
import { sewerArrivals, sewerLadders } from '../sewer'
import { createRig } from './rig'
import { buildChurch, churchAnchors } from './landmarks/church'
import { buildFountain, fountainAnchors } from './landmarks/fountain'
import { buildGraveyard, graveyardAnchors } from './landmarks/graveyard'
import { buildHauntedHouse, houseAnchors } from './landmarks/hauntedHouse'
import { buildLake, lakeAnchors } from './landmarks/lake'
import { buildProps, propAnchors } from './landmarks/props'
import { buildSky, buildTerrainMesh, buildWater } from './environment'
import { deckAt, groundY, heightAt, isDeepWater, pathMask, plazaMask } from './terrain'
import { windTime } from './wind'

const LM = CONFIG.landmarks
const LC = CONFIG.lighting

/** Everything in the village, assembled. Owns the scene; the game owns the camera and renderer. */
export type World = ReturnType<typeof createWorld>

export function createWorld() {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(LC.fogColor)
  scene.fog = new THREE.FogExp2(LC.fogColor, CONFIG.world.fogDensity)

  const colliders = new Colliders()
  const flickers: Flicker[] = []
  const animators: Array<(t: number, dt: number) => void> = []
  const rng = mulberry32(1031)
  const mats = makeMaterials()

  // Four warm point lights: bridge x2, church gate, house candle. Builders position them.
  const lamps: THREE.PointLight[] = []
  for (let i = 0; i < 4; i++) {
    const l = new THREE.PointLight(LC.lampColor, i === 3 ? LC.lampIntensity * 0.5 : LC.lampIntensity, i === 3 ? LC.lampDistance * 0.8 : LC.lampDistance, 2)
    l.position.set(0, -50, 0)
    lamps.push(l)
    scene.add(l)
  }

  // Lights
  const hemi = new THREE.HemisphereLight(LC.hemiSky, LC.hemiGround, LC.hemiIntensity)
  scene.add(hemi)
  const sky = buildSky()
  const moonLight = new THREE.DirectionalLight(LC.moonColor, LC.moonIntensity)
  moonLight.position.copy(sky.moonDir).multiplyScalar(60)
  scene.add(moonLight, moonLight.target)
  scene.add(sky.group)

  // Ground and water
  scene.add(buildTerrainMesh())
  const waterClock = { value: 0 }
  scene.add(buildWater(waterClock))

  const rig = createRig()
  scene.add(rig.root)
  const ctx: BuildCtx = { colliders, lamps, flickers, animators, heightAt, rng, rig }

  // Where trees may not grow: water, paths, plazas, bridge, and a clearing around every landmark
  const clearings: Array<[number, number, number]> = [
    [LM.fountain.x, LM.fountain.z, 16],
    [LM.hauntedHouse.x, LM.hauntedHouse.z, 25],
    [LM.graveyard.x, LM.graveyard.z, 30],
    [LM.church.x, LM.church.z, 28],
    [LM.bridge.x, LM.bridge.z, 20],
    [LM.lake.x, LM.lake.z, 9],
    [LM.sewageGrate.x, LM.sewageGrate.z, 4.5],
    [propAnchors.churchGrate.x, propAnchors.churchGrate.z, 4.5],
    [propAnchors.boulder.x, propAnchors.boulder.z, 6],
  ]
  const blocked = (x: number, z: number): boolean => {
    if (heightAt(x, z) < 0.1) return true
    if (pathMask(x, z) > 0.05 || plazaMask(x, z) > 0) return true
    for (const [cx, cz, r] of clearings) if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true
    return false
  }

  // Landmarks
  const bridge = buildBridge(ctx, mats)
  scene.add(bridge.group)
  scene.add(buildLake(ctx, mats))
  scene.add(buildFountain(ctx, mats))
  scene.add(buildHauntedHouse(ctx, mats))
  scene.add(buildGraveyard(ctx, mats))
  scene.add(buildChurch(ctx, mats))
  scene.add(buildProps(ctx, mats, blocked))

  scene.add(buildClueVisuals(ctx))
  const interiors = buildInteriors(ctx)
  scene.add(interiors.group)
  // Phase 5: the sewage escape tunnel, the manhole and grate lock, the window shadow
  const p5 = buildPhase5(ctx, mats)
  scene.add(p5.group)
  rig.parts.phase5 = p5.parts
  ctx.animators.push((t, dt) => p5.parts.update(dt, t))
  const sewerPocketDef: Pocket = { id: 'sewer', zone: p5.zone, enter: sewerArrivals.fountain, exitSpot: sewerLadders.fountain, lights: p5.lights }
  const beacons = new Beacons()
  scene.add(beacons.group)
  // The candle upstairs: the one warm light in the house
  lamps[3]!.position.set(houseAnchors.candleWindow.x, heightAt(LM.hauntedHouse.x, LM.hauntedHouse.z) + houseAnchors.candleWindow.y, houseAnchors.candleWindow.z + 1.4)

  // Forest ring
  const forest = buildForest(ctx, blocked)
  scene.add(forest.group)

  const atmosphere = buildAtmosphere(heightAt)
  scene.add(atmosphere.group)

  // The invisible boundary: stay clampInset inside the world edge
  const limX = CONFIG.world.width / 2 - CONFIG.forest.clampInset
  const limZ = CONFIG.world.depth / 2 - CONFIG.forest.clampInset

  const anchors = {
    spawn: { x: LM.lake.x, z: LM.lake.z },
    bridge: bridgeAnchors,
    lake: lakeAnchors,
    fountain: fountainAnchors,
    house: houseAnchors,
    graveyard: graveyardAnchors,
    church: churchAnchors,
    props: propAnchors,
    /** Positional ringing phone: inside the church, by the north wall. */
    phone: { x: LM.church.x, z: LM.church.z - 6, y: 1.4 },
  }

  const baseLamp = lamps.map(l => l.intensity)
  const baseHemi = hemi.intensity
  const baseMoon = moonLight.intensity
  const lampHome = lamps.map(l => l.position.clone())
  let pocket: Pocket | null = null
  /** Phase 5: the Holy Ray makes the two pocket lamps (the church lights) stutter. */
  let pocketLampScale = 1
  let indoorDim = 1

  return {
    scene,
    colliders,
    anchors,
    gate: bridge.gate as BridgeGate,
    lamps,
    hemi,
    moonLight,
    rig,
    beacons,
    pockets: { cellar: interiors.cellar, crypt: interiors.crypt, bedroom: interiors.bedroom, church: interiors.church, sewer: sewerPocketDef },
    get pocket() {
      return pocket
    },
    /** Move the pocket lamps into a sealed room (or back home with null); hides the village weather. */
    setPocket(p: Pocket | null) {
      pocket = p
      p5.parts.setTunnelActive(p?.id === 'sewer')
      atmosphere.group.visible = !p
      forest.group.visible = !p
      for (let i = 0; i < 2; i++) {
        const l = lamps[i]!
        if (p) l.position.set(p.lights[i]!.x, p.lights[i]!.y, p.lights[i]!.z)
        else l.position.copy(lampHome[i]!)
      }
      hemi.intensity = p ? 0.05 : baseHemi * indoorDim
      moonLight.intensity = p ? 0 : baseMoon * indoorDim
    },
    /** 1 outside, lower inside the house walls (moon and sky light fall off). */
    setIndoorDim(f: number) {
      indoorDim = f
      if (!pocket) {
        hemi.intensity = baseHemi * f
        moonLight.intensity = baseMoon * f
      }
    },
    treeCount: forest.treeCount,
    colliderCount: colliders.count,
    limits: { x: limX, z: limZ },
    /** Keeps a position inside the walkable rectangle. */
    clampToBounds(x: number, z: number) {
      return { x: Math.max(-limX, Math.min(limX, x)), z: Math.max(-limZ, Math.min(limZ, z)) }
    },
    heightAt,
    groundY,
    isDeepWater,
    deckAt,
    edgeDistance,
    /** Phase 5: multiplier on the two pocket lamps (1 = normal); the ray flicker drives it. */
    setPocketLampScale(k: number) {
      pocketLampScale = k
    },
    /** Phase 5: graphics quality thins the mist and leaves (0..1). */
    setMistDensity(f: number) {
      atmosphere.setDensity(f)
    },
    get mistDensity() {
      return atmosphere.density
    },
    setFogDensity(d: number) {
      ;(scene.fog as THREE.FogExp2).density = d
    },
    get gust() {
      return atmosphere.gust
    },
    update(t: number, dt: number, cam: THREE.Vector3) {
      windTime.value = t
      waterClock.value = t
      sky.follow(cam)
      for (const f of flickers) {
        const n = valueNoise(t * f.speed * 0.55 + f.phase, f.phase, 7)
        const n2 = valueNoise(t * f.speed * 1.9 + f.phase, 3, 11)
        f.mat.emissiveIntensity = Math.max(0.15, f.base + (n - 0.5) * 2 * f.amount + (n2 - 0.5) * f.amount * 0.6)
      }
      for (let i = 0; i < lamps.length; i++) {
        const n = valueNoise(t * 4.2 + i * 17, i, 5)
        lamps[i]!.intensity = baseLamp[i]! * (0.82 + n * 0.32) * (i < 2 ? pocketLampScale * (pocket?.id === 'sewer' ? 0.5 : 1) : 1)
      }
      for (const a of animators) a(t, dt)
      for (const g of Object.values(rig.gates)) g.update(dt)
      rig.update(dt, t)
      beacons.update(dt, t)
      forest.update(cam.x, cam.z)
      atmosphere.update(t, dt, cam)
    },
  }
}
