import * as THREE from 'three'
import { CONFIG } from '../config/config'
import { valueNoise } from '../core/util'

const F = CONFIG.flashlight

/**
 * Pure battery model: drains while lit, trickles back while off. A dead light needs a little
 * charge before it will switch on again, so it cannot be spammed at zero.
 */
export class Battery {
  charge = 1
  on = false
  /** Seconds left in a stutter (flicker or low-battery fade). */
  stutter = 0
  private blocked = false

  toggle(): boolean {
    if (this.on) {
      this.on = false
    } else if (!this.blocked && this.charge > 0) {
      this.on = true
    }
    return this.on
  }

  update(dt: number): void {
    if (this.on) {
      this.charge = Math.max(0, this.charge - dt / F.batteryDrainSeconds)
      if (this.charge <= 0) {
        this.on = false
        this.blocked = true
      }
    } else {
      this.charge = Math.min(1, this.charge + dt / F.batteryRechargeSeconds)
      if (this.blocked && this.charge >= F.batteryReenableFraction) this.blocked = false
    }
    if (this.stutter > 0) this.stutter = Math.max(0, this.stutter - dt)
  }

  get low(): boolean {
    return this.charge < F.lowBatteryFraction
  }
  /** Retry: a full battery, light off. */
  reset(): void {
    this.charge = 1
    this.on = false
    this.blocked = false
    this.stutter = 0
  }

  get dead(): boolean {
    return this.blocked
  }
}

/**
 * The flashlight: a shadow-casting SpotLight that trails the view a little (hand lag), flickers
 * now and then and stutters as the battery fades.
 */
export class Flashlight {
  readonly light: THREE.SpotLight
  readonly battery = new Battery()
  /** 0..1 smoothed brightness actually shown. */
  level = 0
  intensityScale = 1
  private readonly dir = new THREE.Vector3(0, 0, -1)
  private readonly wantDir = new THREE.Vector3()
  private readonly tmp = new THREE.Vector3()
  private flickerLeft = 0
  private time = 0

  constructor(scene: THREE.Scene) {
    const l = new THREE.SpotLight(F.color, 0, F.distance, F.angle, F.penumbra, F.decay)
    l.castShadow = true
    l.shadow.mapSize.set(F.shadowMapSize, F.shadowMapSize)
    l.shadow.camera.near = 0.6
    l.shadow.camera.far = F.distance
    l.shadow.bias = -0.0006
    l.shadow.normalBias = 0.04
    l.shadow.radius = 2
    this.light = l
    scene.add(l, l.target)
  }

  toggle(): boolean {
    return this.battery.toggle()
  }
  /** Retry: battery full, light off and dark. */
  reset(): void {
    this.battery.reset()
    this.level = 0
    this.flickerLeft = 0
    this.light.intensity = 0
    this.light.visible = false
  }

  setShadowSize(px: number): void {
    if (this.light.shadow.mapSize.x === px) return
    this.light.shadow.mapSize.set(px, px)
    this.light.shadow.map?.dispose()
    this.light.shadow.map = null
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt
    const b = this.battery
    b.update(dt)

    // random flicker, more frequent when the battery is low
    if (b.on) {
      if (this.flickerLeft <= 0 && Math.random() < dt * (F.flickerChancePerSecond + (b.low ? 0.9 : 0))) this.flickerLeft = F.flickerSeconds * (0.5 + Math.random())
    }
    this.flickerLeft = Math.max(0, this.flickerLeft - dt)
    let target = b.on ? 1 : 0
    if (b.on) {
      // gentle mains-hum shimmer, a fade at the end of the charge, and the odd cut-out
      target *= 0.96 + 0.04 * valueNoise(this.time * 9, 1, 3)
      if (b.low) target *= 0.35 + 0.65 * (b.charge / F.lowBatteryFraction)
      if (this.flickerLeft > 0) target *= 0.15 + 0.6 * valueNoise(this.time * 40, 5, 9)
    }
    this.level += (target - this.level) * Math.min(1, (target > this.level ? 30 : 16) * dt)
    this.light.intensity = F.intensity * this.intensityScale * this.level
    this.light.visible = this.level > 0.01

    // the hand holds the light at hip height, lagging behind the view
    camera.getWorldDirection(this.wantDir)
    this.dir.lerp(this.wantDir, 1 - Math.exp(-F.lag * dt)).normalize()
    this.tmp.set(0.28, -0.22, 0.1).applyQuaternion(camera.quaternion)
    this.light.position.copy(camera.position).add(this.tmp)
    this.light.target.position.copy(this.light.position).addScaledVector(this.dir, 12)
    this.light.target.updateMatrixWorld()
  }
}
