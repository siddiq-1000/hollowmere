import { CONFIG } from '../../config/config'
import { bridgeSpec, heightAt, pathLines } from './terrain'
import { HOUSE } from './floors'

/**
 * Where everything in Phase 2 lives. Pure numbers derived from CONFIG and the terrain, so the world
 * builders, the quest logic and the unit tests all agree. Nothing here touches three.js.
 */
const LM = CONFIG.landmarks
const LK = CONFIG.terrain.lake

export type P2 = { x: number; z: number }

/** A point on the bridge in deck coordinates: `s` along the deck, `l` across it. */
export function bridgePoint(s: number, l: number): P2 {
  return { x: bridgeSpec.cx + bridgeSpec.ax * s - bridgeSpec.az * l, z: bridgeSpec.cz + bridgeSpec.az * s + bridgeSpec.ax * l }
}

/** Deck coordinates of a world point. */
export function toDeck(x: number, z: number): { s: number; l: number } {
  const dx = x - bridgeSpec.cx
  const dz = z - bridgeSpec.cz
  return { s: dx * bridgeSpec.ax + dz * bridgeSpec.az, l: -dx * bridgeSpec.az + dz * bridgeSpec.ax }
}

// ---- lake -----------------------------------------------------------------------------------
function shoreZ(x: number, zStart: number): number {
  let z = zStart
  while (z < LK.cz && heightAt(x, z) > 0.04) z += 0.2
  return z
}
const postX = -98
const postZ = shoreZ(postX, 52) - 0.9
const boatFar = { x: postX + 1.4, z: postZ + 6.2 }
const toBoat = Math.hypot(boatFar.x - postX, boatFar.z - postZ)
const bu = { x: (boatFar.x - postX) / toBoat, z: (boatFar.z - postZ) / toBoat }

export const lake = {
  post: { x: postX, z: postZ },
  boatFar,
  /** Where the boat ends up once the chain has been hauled in. */
  boatNear: { x: postX + bu.x * 2.7, z: postZ + bu.z * 2.7 },
  /** Drowned markings between the lake and the bridge, on the near bank. */
  shoreClue: bridgePoint(-20.5, 0.8),
  /** Phase 3: a thick bed of reeds on the shallows west of the post, where you can crouch. */
  reeds: { x: postX - 5.5, z: shoreZ(postX - 5.5, 52) - 0.45 },
}
/** Where the shore is at `x` (Phase 3: monsters walk along it). */
export const shorePoint = (x: number, inland = 0): P2 => ({ x, z: Math.min(LK.cz - 2, shoreZ(x, 50)) - inland })

// ---- bridge ---------------------------------------------------------------------------------
export const bridge = {
  gateS: -bridgeSpec.half + 2.2,
  gate: bridgePoint(-bridgeSpec.half + 2.2, 0),
  /** Rope tied to the parapet that leads down to the hollow under the arch. */
  rope: bridgePoint(2.4, bridgeSpec.deckHalfWidth - 0.35),
  hollow: bridgePoint(2.4, 0),
  hollowS: [1.4, 3.4] as const,
  hollowHalfL: 1.35,
  /** Rune slab lying by the parapet on the far end of the deck. */
  runes: bridgePoint(7.6, -(bridgeSpec.deckHalfWidth - 0.7)),
}

/** Clamp a world point into the hollow's footprint (player radius allowed for). */
export function clampToHollow(x: number, z: number, margin = 0.38): P2 {
  const d = toDeck(x, z)
  const s = Math.max(bridge.hollowS[0] + margin, Math.min(bridge.hollowS[1] - margin, d.s))
  const l = Math.max(-bridge.hollowHalfL + margin, Math.min(bridge.hollowHalfL - margin, d.l))
  return bridgePoint(s, l)
}

// ---- fountain -------------------------------------------------------------------------------
const F = LM.fountain
const angleTo = (p: P2) => Math.atan2(p.z - F.z, p.x - F.x)

export const fountain = {
  centre: { x: F.x, z: F.z },
  ringRadius: CONFIG.quest.plazaFenceRadius,
  gateHalf: CONFIG.quest.plazaGateHalfWidth,
  /** Angle (radians from +x towards +z) of the gate: it faces the bridge. */
  gateAngle: angleTo(bridge.gate),
  houseAngle: angleTo(LM.hauntedHouse),
  graveAngle: angleTo(LM.graveyard),
  churchAngle: angleTo(LM.church),
  /** Basin geometry shared with the builder. */
  rimRadius: 3.75,
  waterRadius: 3.4,
  waterY: 0.82,
}

export function fountainPoint(angle: number, r: number): P2 {
  return { x: F.x + Math.cos(angle) * r, z: F.z + Math.sin(angle) * r }
}

export const fountainSpots = {
  gate: fountainPoint(fountain.gateAngle, fountain.ringRadius),
  gold: [fountain.gateAngle, fountain.gateAngle + 2.1, fountain.gateAngle - 2.1].map(a => ({ ...fountainPoint(a, 2.7), angle: a })),
  ironKey: { x: F.x, z: F.z + 1.4 },
  emberAngle: 4.0,
  ember: fountainPoint(4.0, 3.75),
  arrow: fountainPoint(fountain.houseAngle, 6.1),
  slab: fountainPoint(fountain.graveAngle, 6.1),
}

// ---- house ----------------------------------------------------------------------------------
/** House-local (x east, z south) to world. */
export const houseAt = (lx: number, lz: number): P2 => ({ x: HOUSE.x + lx, z: HOUSE.z + lz })

export const house = {
  door: houseAt(0, HOUSE.halfD + 0.2),
  page: houseAt(-1.6, 3.2),
  seam: houseAt(0, -HOUSE.halfD + 0.6),
  airCoin: houseAt(-6.9, -3.5),
  hatch: houseAt(0, -2.2),
  floorY: HOUSE.floorY,
  /** Phase 3: the stairs to the bedroom, against the south wall of the back right room. */
  stairs: houseAt(5.0, -1.3),
}

// ---- pockets: sealed interior rooms parked far outside the village -----------------------------
export const pockets = {
  cellar: { x: 500, z: 500, halfX: 4.4, halfZ: 3.4, floorY: 0, ceilY: 2.7 },
  crypt: { x: 500, z: -500, halfX: 3.6, halfZ: 4.6, floorY: 0, ceilY: 3.2 },
  /** Phase 3: the bedroom above the haunted house (wardrobe and bed). */
  bedroom: { x: -500, z: 500, halfX: 4.2, halfZ: 3.4, floorY: 0, ceilY: 2.8 },
  /** Phase 4: the church nave (pews, altar, confessional, hidden booth, bell tower stairs). */
  church: { x: -500, z: -500, halfX: CONFIG.church.halfX, halfZ: CONFIG.church.halfZ, floorY: 0, ceilY: CONFIG.church.ceilY },
}

// ---- graveyard & church -----------------------------------------------------------------------
export const graveyard = {
  gate: { x: LM.graveyard.x - 16, z: LM.graveyard.z },
  gateHalf: 1.8,
  cryptDoor: { x: LM.graveyard.x + 12.4 - 2.6, z: LM.graveyard.z },
  /** Phase 3: two great monuments by the east fence; you crouch behind them (east side). */
  monuments: [
    { x: LM.graveyard.x + 11.5, z: LM.graveyard.z - 8.3 },
    { x: LM.graveyard.x + 11.5, z: LM.graveyard.z + 8.3 },
  ],
}

export const church = {
  door: { x: LM.church.x, z: LM.church.z + 7.6 },
  doorHalf: 1.45,
  /** The south gate of the churchyard, where the bell resonance is felt. */
  gate: { x: LM.church.x, z: LM.church.z + 17 },
}

/** Environmental clues: which coin repairs them and where they are. */
export const clueSpots: Record<string, P2> = {
  shore_markings: lake.shoreClue,
  bridge_runes: bridge.runes,
  fountain_slab: fountainSpots.slab,
  fountain_arrow: fountainSpots.arrow,
  house_page: house.page,
  house_seam: house.seam,
  church_resonance: church.gate,
}

// ---- Phase 3: hiding spots, patrol route, threat routes --------------------------------------------
/** Yaw that makes the camera look along (dx, dz). */
export const yawToward = (dx: number, dz: number): number => Math.atan2(-dx, -dz)
export type HideKind = 'reeds' | 'boat' | 'statue' | 'wardrobe' | 'bed' | 'tomb' | 'crypt' | 'hollow' | 'cellar' | 'confessional' | 'pew' | 'tower'
export type HideArea = 'lake' | 'bridge' | 'fountain' | 'house' | 'graveyard' | 'church'
export type HideSpotDef = {
  id: string
  kind: HideKind
  area: HideArea
  /** Where the camera sits while hiding (world, or bedroom-pocket coordinates). */
  x: number
  z: number
  /** Direction of the sheltered view. */
  yaw: number
  /** Eye height above `floorY` (or the ground). */
  floorY: number | null
  /** Where the player stands to use it, and where they come out. */
  enter: P2
  exit: P2 & { yaw: number }
  /** Where a hunter goes to look for you. */
  search: P2
  /** 'world', 'bedroom' or 'church'; null for the sealed pocket rooms that shelter you without a hide key. */
  zone: 'world' | 'bedroom' | 'church' | null
  /** Hunters only search this spot when it is in the open village. */
  searchable: boolean
  radius: number
}
const stalk = (x: number, z: number, dx: number, dz: number): P2 & { yaw: number } => ({ x, z, yaw: yawToward(dx, dz) })
const fOpp = { x: -Math.cos(fountain.gateAngle), z: -Math.sin(fountain.gateAngle) }
const BR = pockets.bedroom
const boatMid = { x: (lake.boatNear.x + lake.post.x) / 2, z: (lake.boatNear.z + lake.post.z) / 2 }
export const bedroom = {
  /** Stairs down, in the south-west corner. */
  stairs: { x: BR.x - 3.1, z: BR.z + 2.3 },
  enter: { x: BR.x - 2.3, z: BR.z + 1.7, yaw: -Math.PI / 2 },
  wardrobe: { x: BR.x - 2.4, z: BR.z - BR.halfZ + 0.5, hx: 0.85, hz: 0.45 },
  bed: { x: BR.x + 2.3, z: BR.z + 0.5, hx: 1.65, hz: 0.85 },
}
const CH = pockets.church
/** Church-pocket local (x east, z south, origin at the nave centre) to pocket coordinates. */
export const churchAt = (lx: number, lz: number): P2 => ({ x: CH.x + lx, z: CH.z + lz })
/**
 * Phase 4: the church interior, in church-pocket coordinates. The nave runs north (the altar and
 * the confessional) to south (the doors). Pews stand in two blocks either side of the aisle; the
 * confessional's penitent half has a false back panel, and behind it, between the confessional and
 * the north wall, is the wooden phone booth.
 */
export const churchInterior = {
  centre: { x: CH.x, z: CH.z },
  enter: { ...churchAt(0, CH.halfZ - 1.4), yaw: 0 },
  doors: churchAt(0, CH.halfZ - 0.7),
  /** Rows of pews (local z of each row) and the two blocks' centre x and half width. */
  pewRows: [7.6, 5.4, 3.2, 1.0, -1.2, -3.4],
  pewBlockX: 3.3,
  pewHalfW: 2.05,
  pewHalfD: 0.28,
  altar: { ...churchAt(0, -9.0), hx: 1.6, hz: 0.55 },
  /** Confessional cabinet: priest half (west, curtain you hide behind) and penitent half (east, with the false panel). */
  confessional: {
    x0: -CH.halfX, x1: -2.9, zFront: -9.1, zBack: -10.4,
    priest: churchAt(-5.6, -9.75),
    penitent: churchAt(-3.75, -9.75),
    /** The false back panel, at the back of the penitent half. */
    panel: churchAt(-3.75, -10.4),
    /** The flicker of light under the penitent curtain. */
    curtainGlow: churchAt(-3.75, -9.05),
  },
  /** The hidden booth, between the confessional's back and the north wall. */
  booth: { x0: -CH.halfX, x1: -2.9, z0: -CH.halfZ, z1: -10.4, centre: churchAt(-4.7, -11.45), phone: churchAt(-4.3, -12.15), socket: churchAt(-6.1, -11.45) },
  /** Where a hunter stands to strike the ward (in front of the penitent curtain). */
  boothFront: churchAt(-3.75, -8.2),
  /** The bell tower stairs, climbing north along the east wall. */
  tower: { x: CH.x + CH.halfX - 0.85, z0: CH.z - CH.halfZ, z1: CH.z - 4.2, foot: churchAt(4.3, -5.0) },
  /** The ringing phone, in church-pocket coordinates (louder and louder toward the north wall). */
  phone: { ...churchAt(-4.3, -12.15), y: 1.45 },
  /** Lancet windows on the east and west walls (local z). */
  windows: [8.4, 3.6, -1.2, -6.0],
  /** The Holy Ray comes down through the roof over the booth. */
  ray: churchAt(-4.7, -11.45),
  /** The aisle the hunters walk, door first. */
  aisle: [churchAt(0, CH.halfZ - 1.0), churchAt(0, 6.0), churchAt(0, -5.0), churchAt(-1.6, -7.4)],
}
/** True when a church-pocket point is inside the hidden booth. */
export function inBooth(x: number, z: number): boolean {
  const b = churchInterior.booth
  const lx = x - CH.x
  const lz = z - CH.z
  return lx > b.x0 + 0.05 && lx < b.x1 - 0.05 && lz > b.z0 + 0.05 && lz < b.z1 - 0.02
}
const pewGap = (churchInterior.pewRows[3]! + churchInterior.pewRows[4]!) / 2
const CI = churchInterior
export const churchHideSpots: HideSpotDef[] = [
  {
    id: 'church_confessional', kind: 'confessional', area: 'church', x: CI.confessional.priest.x, z: CI.confessional.priest.z + 0.15, yaw: yawToward(0, 1), floorY: 0,
    enter: churchAt(-5.6, -8.3), exit: stalk(CH.x - 5.6, CH.z - 8.2, 0, 1), search: churchAt(-5.6, -8.3), zone: 'church', searchable: false, radius: 1.8,
  },
  {
    id: 'church_pew', kind: 'pew', area: 'church', x: CH.x + CI.pewBlockX - 0.2, z: CH.z + pewGap, yaw: yawToward(-1, 0), floorY: 0,
    enter: churchAt(1.0, pewGap), exit: stalk(CH.x + 0.8, CH.z + pewGap, -1, 0), search: churchAt(1.0, pewGap), zone: 'church', searchable: false, radius: 1.8,
  },
  {
    id: 'church_tower', kind: 'tower', area: 'church', x: CI.tower.x, z: CH.z - 9.6, yaw: yawToward(-0.7, 1), floorY: 0,
    enter: CI.tower.foot, exit: stalk(CI.tower.foot.x, CI.tower.foot.z, -0.4, 1), search: CI.tower.foot, zone: 'church', searchable: false, radius: 1.9,
  },
]
export const hideSpots: HideSpotDef[] = [
  {
    id: 'lake_reeds', kind: 'reeds', area: 'lake', x: lake.reeds.x, z: lake.reeds.z, yaw: Math.PI, floorY: null,
    enter: lake.reeds, exit: stalk(lake.reeds.x, lake.reeds.z - 1.8, 0, -1), search: lake.reeds, zone: 'world', searchable: true, radius: 2.1,
  },
  {
    id: 'lake_boat', kind: 'boat', area: 'lake', x: lake.boatNear.x, z: lake.boatNear.z, yaw: yawToward(lake.boatFar.x - lake.boatNear.x, lake.boatFar.z - lake.boatNear.z), floorY: 0.02,
    enter: boatMid, exit: stalk(lake.post.x - 0.4, lake.post.z - 1.5, 0, -1), search: { x: lake.post.x, z: lake.post.z - 1.2 }, zone: 'world', searchable: true, radius: 3.3,
  },
  { id: 'bridge_hollow', kind: 'hollow', area: 'bridge', x: bridge.hollow.x, z: bridge.hollow.z, yaw: 0, floorY: null, enter: bridge.rope, exit: { ...bridge.rope, yaw: 0 }, search: bridgePoint(2.4, 0), zone: null, searchable: true, radius: 2 },
  {
    id: 'fountain_statue', kind: 'statue', area: 'fountain', x: fountain.centre.x + fOpp.x * 1.9, z: fountain.centre.z + fOpp.z * 1.9, yaw: yawToward(-fOpp.x, -fOpp.z), floorY: null,
    // the basin is solid (collider radius 4.35): you step in from its rim, and come back out onto the cobbles
    enter: { x: fountain.centre.x + fOpp.x * 5.0, z: fountain.centre.z + fOpp.z * 5.0 }, exit: stalk(fountain.centre.x + fOpp.x * 5.1, fountain.centre.z + fOpp.z * 5.1, fOpp.x, fOpp.z),
    search: { x: fountain.centre.x + fOpp.x * 5.2, z: fountain.centre.z + fOpp.z * 5.2 }, zone: 'world', searchable: true, radius: 2.2,
  },
  {
    id: 'house_wardrobe', kind: 'wardrobe', area: 'house', x: bedroom.wardrobe.x, z: bedroom.wardrobe.z + 0.05, yaw: yawToward(0, 1), floorY: BR.floorY,
    enter: { x: bedroom.wardrobe.x, z: bedroom.wardrobe.z + 1.0 }, exit: stalk(bedroom.wardrobe.x, bedroom.wardrobe.z + 1.4, 0, 1), search: house.stairs, zone: 'bedroom', searchable: false, radius: 2.1,
  },
  {
    id: 'house_bed', kind: 'bed', area: 'house', x: bedroom.bed.x, z: bedroom.bed.z, yaw: yawToward(-1, 0), floorY: BR.floorY,
    enter: { x: bedroom.bed.x - bedroom.bed.hx - 0.9, z: bedroom.bed.z }, exit: stalk(bedroom.bed.x - bedroom.bed.hx - 0.9, bedroom.bed.z, -1, 0), search: house.stairs, zone: 'bedroom', searchable: false, radius: 2.1,
  },
  { id: 'house_cellar', kind: 'cellar', area: 'house', x: house.hatch.x, z: house.hatch.z, yaw: 0, floorY: null, enter: house.hatch, exit: { ...house.hatch, yaw: 0 }, search: house.hatch, zone: null, searchable: true, radius: 2 },
  { id: 'graveyard_crypt', kind: 'crypt', area: 'graveyard', x: graveyard.cryptDoor.x, z: graveyard.cryptDoor.z, yaw: 0, floorY: null, enter: graveyard.cryptDoor, exit: { ...graveyard.cryptDoor, yaw: 0 }, search: { x: graveyard.cryptDoor.x - 1.6, z: graveyard.cryptDoor.z }, zone: null, searchable: true, radius: 2 },
  ...(['a', 'b'] as const).map((k, i): HideSpotDef => {
    const m = graveyard.monuments[i]!
    const inward = i === 0 ? 1 : -1
    return {
      id: `graveyard_tomb_${k}`, kind: 'tomb', area: 'graveyard', x: m.x + 1.9, z: m.z, yaw: yawToward(-1, 0.25 * inward), floorY: null,
      enter: { x: m.x + 1.9, z: m.z }, exit: stalk(m.x + 1.9, m.z + inward * 2.3, 0, inward), search: { x: m.x + 1.9, z: m.z }, zone: 'world', searchable: true, radius: 2.1,
    }
  }),
  ...churchHideSpots,
]
export const hideSpotById = (id: string): HideSpotDef | undefined => hideSpots.find(h => h.id === id)
/** The sealed pocket rooms count as sheltered cover: which spot each one is. */
export const pocketSpot: Record<string, string> = { hollow: 'bridge_hollow', crypt: 'graveyard_crypt', cellar: 'house_cellar' }
/** Where the world perceives a player who is inside a pocket room. */
export const pocketAnchor: Record<string, P2> = {
  hollow: bridgePoint(2.4, 0),
  crypt: { x: graveyard.cryptDoor.x, z: graveyard.cryptDoor.z },
  cellar: { x: house.hatch.x, z: house.hatch.z },
  bedroom: { x: house.stairs.x, z: house.stairs.z },
  church: { x: church.door.x, z: church.door.z },
  /** Phase 5: moved along the tunnel's route above ground every frame by the escape glue. */
  sewer: { x: CONFIG.landmarks.sewageGrate.x, z: CONFIG.landmarks.sewageGrate.z },
}

type Poly = ReadonlyArray<P2>
const polyLen = (p: Poly) => p.slice(1).reduce((a, q, i) => a + Math.hypot(q.x - p[i]!.x, q.z - p[i]!.z), 0)
/** The point `d` metres along a polyline from its start. */
export function along(poly: Poly, d: number): P2 {
  let left = Math.max(0, Math.min(d, polyLen(poly)))
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1]!
    const b = poly[i]!
    const l = Math.hypot(b.x - a.x, b.z - a.z)
    if (left <= l) return { x: a.x + ((b.x - a.x) * left) / Math.max(l, 1e-6), z: a.z + ((b.z - a.z) * left) / Math.max(l, 1e-6) }
    left -= l
  }
  return { ...poly[poly.length - 1]! }
}
const reversed = <T,>(a: readonly T[]): T[] => [...a].reverse()
const path = (name: string): P2[] => (pathLines[name] ?? []).map(p => ({ x: p.x, z: p.z }))
const houseTo = path('houseToFountain')
const bridgeFrom = reversed(path('fountainToBridge')) // bridge end first
const graveFrom = path('fountainToGraveyard')
const ringAt = (angle: number, r: number): P2 => fountainPoint(angle, r)

/** The Caretaker's rounds: the porch of the haunted house, the plaza outside the fence, the graveyard gate. */
export const caretakerRoute: P2[] = [
  houseAt(0, 12),
  houseTo[1]!,
  houseTo[2]!,
  houseTo[3]!,
  ringAt(fountain.houseAngle, 13),
  ringAt((fountain.houseAngle + fountain.graveAngle) / 2, 13),
  ringAt(fountain.graveAngle, 13),
  graveFrom[1]!,
  graveFrom[2]!,
  { x: graveyard.gate.x - 3.2, z: graveyard.gate.z },
]

/** Pure geometry of every threat beat; `threats.ts` turns them into scripts. */
export const threatLayout = {
  lake: {
    spawn: shorePoint(lake.post.x + 30, 6),
    far: shorePoint(lake.post.x + 15, 5.5),
    nearEast: shorePoint(lake.post.x + 4, 5.5),
    nearWest: shorePoint(lake.post.x - 9, 5.5),
  },
  bridge: {
    spawn: along(bridgeFrom, 30),
    fountainEnd: bridgePoint(13.2, 0),
    lakeEnd: bridgePoint(-7.4, 0),
  },
  fountain: {
    spawn: ringAt(0.25, 32),
    run: [ringAt(0.25, 19), ringAt(1.15, 15), ringAt(fountain.gateAngle - 0.45, 13.5), ringAt(fountain.gateAngle, 11.6), ringAt(fountain.gateAngle, 8.4)],
    circle: [0, 1, 2, 3, 4].map(i => ringAt(fountain.gateAngle + 0.9 + i * 1.15, 6.2)),
    leave: [ringAt(fountain.gateAngle, 8.4), ringAt(fountain.gateAngle, 11.6)],
  },
  house: {
    spawn: along(houseTo, 26),
    approach: [houseTo[1]!, houseAt(0, 12), houseAt(0, 8)],
    door: houseAt(0, 5.9),
    hall: [houseAt(0, 3.2), houseAt(0, 0.2), houseAt(2.4, -2.6), houseAt(4.6, -2.6)],
    stairs: houseAt(5.0, -2.1),
    hatch: houseAt(0, -1.0),
    out: [houseAt(0, 0.2), houseAt(0, 3.2), houseAt(0, 8), houseAt(0, 12)],
  },
  graveyard: {
    spawn: { x: LM.graveyard.x - 12.5, z: LM.graveyard.z },
    centre: { x: LM.graveyard.x, z: LM.graveyard.z },
    /** A lane through the tombstones, kept clear of the crypt door so the sentinel never stands on your doorstep. */
    patrol: [
      { x: LM.graveyard.x - 13, z: LM.graveyard.z },
      { x: LM.graveyard.x - 2, z: LM.graveyard.z },
      { x: LM.graveyard.x + 3.6, z: LM.graveyard.z },
      { x: LM.graveyard.x + 3.6, z: LM.graveyard.z - 2.2 },
      { x: LM.graveyard.x - 2, z: LM.graveyard.z - 2.2 },
      { x: LM.graveyard.x - 2, z: LM.graveyard.z + 1.6 },
    ] as P2[],
  },
}
