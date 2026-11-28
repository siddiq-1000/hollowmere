import { CONFIG } from '../../config/config'
import { bridgeSpec, heightAt } from './terrain'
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
}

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
}

// ---- pockets: sealed interior rooms parked far outside the village -----------------------------
export const pockets = {
  cellar: { x: 500, z: 500, halfX: 4.4, halfZ: 3.4, floorY: 0, ceilY: 2.7 },
  crypt: { x: 500, z: -500, halfX: 3.6, halfZ: 4.6, floorY: 0, ceilY: 3.2 },
}

// ---- graveyard & church -----------------------------------------------------------------------
export const graveyard = {
  gate: { x: LM.graveyard.x - 16, z: LM.graveyard.z },
  gateHalf: 1.8,
  cryptDoor: { x: LM.graveyard.x + 12.4 - 2.6, z: LM.graveyard.z },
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
