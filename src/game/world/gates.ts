import type * as THREE from 'three'
import { CONFIG } from '../../config/config'
import type { ColliderHandle } from './collision'

/** One swinging leaf: rotate `pivot` about Y between two angles. */
export type GateLeaf = { pivot: THREE.Object3D; closed: number; open: number }

/**
 * A gate or door: leaves that swing, and collider blockers that stop the player while it is shut.
 * Opening switches the blockers off once the leaves have swung far enough that nobody could slip
 * through a half-open gap by accident, and closing switches them back on at once.
 */
export class Gate {
  open = false
  /** 0 closed .. 1 open. */
  t = 0
  private target = 0
  constructor(
    readonly id: string,
    readonly leaves: GateLeaf[],
    readonly blockers: ColliderHandle[],
    /** World position used for prompts and interaction. */
    readonly x: number,
    readonly z: number,
  ) {
    this.apply()
  }

  setOpen(open: boolean, instant = false): void {
    this.open = open
    this.target = open ? 1 : 0
    if (instant) this.t = this.target
    this.apply()
  }

  get swinging(): boolean {
    return this.t !== this.target
  }

  update(dt: number): void {
    if (!this.swinging) return
    const step = dt / Math.max(0.05, CONFIG.quest.gateSwingSeconds)
    this.t = this.t < this.target ? Math.min(this.target, this.t + step) : Math.max(this.target, this.t - step)
    this.apply()
  }

  private apply(): void {
    const e = this.t * this.t * (3 - 2 * this.t)
    for (const l of this.leaves) l.pivot.rotation.y = l.closed + (l.open - l.closed) * e
    const blocking = this.target === 0 || this.t < 0.55
    for (const b of this.blockers) b.active = blocking
  }
}
