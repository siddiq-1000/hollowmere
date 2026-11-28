import * as THREE from 'three'

/**
 * Silent beacons: pale pillars of light the Coin of Hollow Iron raises over unrestored clues and
 * landmarks while it is active. A fixed pool; `show` positions as many as it is given.
 */
export class Beacons {
  readonly group = new THREE.Group()
  private readonly pillars: THREE.Mesh[] = []
  private level = 0
  private target = 0
  constructor(count = 14) {
    const c = document.createElement('canvas')
    c.width = 4
    c.height = 64
    const g = c.getContext('2d')!
    const grad = g.createLinearGradient(0, 64, 0, 0)
    grad.addColorStop(0, 'rgba(255,255,255,0.9)')
    grad.addColorStop(0.6, 'rgba(255,255,255,0.25)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 4, 64)
    const tex = new THREE.CanvasTexture(c)
    const geo = new THREE.CylinderGeometry(0.22, 0.3, 16, 10, 1, true)
    geo.translate(0, 8, 0)
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ map: tex, color: 0xaadcff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      )
      m.visible = false
      m.frustumCulled = false
      this.pillars.push(m)
      this.group.add(m)
    }
  }
  /** Place beacons at these points (extra points are ignored). `on` fades them in or out. */
  show(points: ReadonlyArray<{ x: number; y: number; z: number }>, on: boolean): void {
    this.target = on ? 1 : 0
    if (!on) return
    this.pillars.forEach((m, i) => {
      const p = points[i]
      if (!p) {
        m.userData.used = false
        return
      }
      m.position.set(p.x, p.y, p.z)
      m.userData.used = true
    })
  }
  update(dt: number, t: number): void {
    const step = dt / 0.5
    this.level = this.level < this.target ? Math.min(this.target, this.level + step) : Math.max(this.target, this.level - step)
    this.pillars.forEach((m, i) => {
      const vis = this.level > 0.002 && !!m.userData.used
      m.visible = vis
      if (vis) (m.material as THREE.MeshBasicMaterial).opacity = this.level * (0.5 + 0.25 * Math.sin(t * 2.4 + i))
    })
  }
}
