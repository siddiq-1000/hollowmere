import { CONFIG } from '../../config/config'

/**
 * Pure model of the haunted house's walkable ground floor. The house sits on flattened ground, so
 * the interior floor is a fixed height above `flatHeight`. A short ramp (stone sill and a plank
 * step) joins the porch to the hall, so walking in never pops the camera.
 */
const H = CONFIG.landmarks.hauntedHouse
const Q = CONFIG.quest
const BASE = CONFIG.terrain.flatHeight

export const HOUSE = {
  x: H.x,
  z: H.z,
  halfW: 10, // outer half width (x)
  halfD: 5.5, // outer half depth (z)
  wall: 0.5,
  floorY: BASE + Q.houseFloorY, // world height of the interior floor
  porchY: BASE + 0.4, // world height of the porch deck
}

/** Hall floor, world height. Returns null outside the footprint (and its doorway ramp). */
export function houseFloorAt(x: number, z: number): number | null {
  const lx = x - HOUSE.x
  const lz = z - HOUSE.z
  const innerX = HOUSE.halfW - HOUSE.wall
  const innerZ = HOUSE.halfD - HOUSE.wall
  if (Math.abs(lx) < innerX + 0.05 && lz > -innerZ - 0.05 && lz < innerZ + 0.05) return HOUSE.floorY
  const rampEnd = HOUSE.halfD + 1.1
  // the sill, through the doorway
  if (Math.abs(lx) < 1.4 && lz >= innerZ && lz < rampEnd) {
    const t = (lz - innerZ) / (rampEnd - innerZ)
    return HOUSE.floorY + (HOUSE.porchY - HOUSE.floorY) * Math.min(1, Math.max(0, t))
  }
  // the porch deck in front of the door
  if (Math.abs(lx) < 4.4 && lz >= HOUSE.halfD && lz < 7.4) return HOUSE.porchY
  return null
}

/** True when (x, z) is under the house roof (for indoor audio and light). */
export function insideHouse(x: number, z: number): boolean {
  const lx = x - HOUSE.x
  const lz = z - HOUSE.z
  return Math.abs(lx) < HOUSE.halfW - HOUSE.wall + 0.1 && Math.abs(lz) < HOUSE.halfD - HOUSE.wall + 0.1
}
