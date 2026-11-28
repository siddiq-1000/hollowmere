/**
 * 2D collision for a first-person walker: circles (trunks, tombstones, statues) and oriented
 * boxes (walls, fences, parapets) stored in a spatial hash. The player is a circle that is
 * pushed out of whatever it overlaps.
 */
export type Circle = { kind: 'circle'; x: number; z: number; r: number; active: boolean }
export type OBox = { kind: 'box'; x: number; z: number; hx: number; hz: number; cos: number; sin: number; active: boolean }
export type Collider = Circle | OBox

/** Returned by every add: flip `active` to open or close a gate without rebuilding the grid. */
export type ColliderHandle = Collider

const CELL = 8

export class Colliders {
  private readonly grid = new Map<number, Collider[]>()
  count = 0

  private key(cx: number, cz: number): number {
    return (cx + 512) * 1024 + (cz + 512)
  }

  private insert(c: Collider, minX: number, minZ: number, maxX: number, maxZ: number): Collider {
    const x0 = Math.floor(minX / CELL)
    const x1 = Math.floor(maxX / CELL)
    const z0 = Math.floor(minZ / CELL)
    const z1 = Math.floor(maxZ / CELL)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this.key(cx, cz)
        const list = this.grid.get(k)
        if (list) list.push(c)
        else this.grid.set(k, [c])
      }
    }
    this.count++
    return c
  }

  addCircle(x: number, z: number, r: number): ColliderHandle {
    return this.insert({ kind: 'circle', x, z, r, active: true }, x - r, z - r, x + r, z + r)
  }

  /** Box centred at (x, z) with half extents hx (local X) and hz (local Z), rotated by `angle` about Y. */
  addBox(x: number, z: number, hx: number, hz: number, angle = 0): ColliderHandle {
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const ex = Math.abs(cos) * hx + Math.abs(sin) * hz
    const ez = Math.abs(sin) * hx + Math.abs(cos) * hz
    return this.insert({ kind: 'box', x, z, hx, hz, cos, sin, active: true }, x - ex, z - ez, x + ex, z + ez)
  }

  /** A thin wall between two points (fences, rails). */
  addSegment(x0: number, z0: number, x1: number, z1: number, thickness = 0.3): ColliderHandle | null {
    const dx = x1 - x0
    const dz = z1 - z0
    const len = Math.hypot(dx, dz)
    if (len < 1e-4) return null
    return this.addBox((x0 + x1) / 2, (z0 + z1) / 2, len / 2, thickness / 2, Math.atan2(-dz, dx))
  }

  /** Push a circle of radius `r` at (x, z) out of every collider it overlaps. */
  resolve(x: number, z: number, r: number): { x: number; z: number; hit: boolean } {
    let hit = false
    // A couple of passes settle corners where two colliders meet.
    for (let pass = 0; pass < 3; pass++) {
      let moved = false
      const cx0 = Math.floor((x - r) / CELL)
      const cx1 = Math.floor((x + r) / CELL)
      const cz0 = Math.floor((z - r) / CELL)
      const cz1 = Math.floor((z + r) / CELL)
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const list = this.grid.get(this.key(cx, cz))
          if (!list) continue
          for (const c of list) {
            if (!c.active) continue
            if (c.kind === 'circle') {
              const dx = x - c.x
              const dz = z - c.z
              const min = r + c.r
              const d2 = dx * dx + dz * dz
              if (d2 >= min * min) continue
              const d = Math.sqrt(d2) || 1e-4
              const push = min - d
              x += (dx / d) * push
              z += (dz / d) * push
              moved = true
            } else {
              // Work in the box's local frame.
              const rx = x - c.x
              const rz = z - c.z
              const lx = rx * c.cos - rz * c.sin
              const lz = rx * c.sin + rz * c.cos
              const qx = Math.max(-c.hx, Math.min(c.hx, lx))
              const qz = Math.max(-c.hz, Math.min(c.hz, lz))
              let dx = lx - qx
              let dz = lz - qz
              const d2 = dx * dx + dz * dz
              if (d2 >= r * r) continue
              let nx: number
              let nz: number
              let push: number
              if (d2 > 1e-8) {
                const d = Math.sqrt(d2)
                nx = dx / d
                nz = dz / d
                push = r - d
              } else {
                // Centre is inside the box: leave through the nearest face.
                dx = c.hx - Math.abs(lx)
                dz = c.hz - Math.abs(lz)
                if (dx < dz) {
                  nx = Math.sign(lx) || 1
                  nz = 0
                  push = dx + r
                } else {
                  nx = 0
                  nz = Math.sign(lz) || 1
                  push = dz + r
                }
              }
              // Rotate the local push back to world space.
              x += (nx * c.cos + nz * c.sin) * push
              z += (-nx * c.sin + nz * c.cos) * push
              moved = true
            }
          }
        }
      }
      if (!moved) break
      hit = true
    }
    return { x, z, hit }
  }
}
