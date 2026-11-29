import { CONFIG } from '../config/config'

/**
 * Camera shake: a constant tremble that grows with fear (heartbeat, exhaustion) plus short ground
 * tremors. The Coin of Ash & Stone damps the whole thing while it is active.
 */
export class CameraShake {
  /** Multiplier on everything: 1 normally, CONFIG.powers.shakeDamp while Ash & Stone is active. */
  damp = 1
  private tremor = 0
  private tremorTotal = 1
  private tremorStrength = 0
  private fear = 0
  private clock = 0
  /** Current offsets in radians. */
  pitch = 0
  yaw = 0
  roll = 0

  /** A ground tremor of `strength` (0..1, 1 = CONFIG.powers.tremorAmount) lasting `seconds`. */
  addTremor(strength = 1, seconds: number = CONFIG.powers.tremorSeconds): void {
    this.tremor = Math.max(this.tremor, seconds)
    this.tremorTotal = Math.max(0.01, seconds)
    this.tremorStrength = Math.max(this.tremorStrength, strength)
  }

  /** Phase 5: Retry stops any tremor in flight (the third grave's shake, a Stone tremor). */
  reset(): void {
    this.tremor = 0
    this.tremorStrength = 0
    this.pitch = this.yaw = this.roll = 0
  }

  get tremoring(): boolean {
    return this.tremor > 0
  }

  /** Amplitude in radians before the damp is applied. */
  rawAmplitude(): number {
    const env = this.tremor > 0 ? Math.sin(Math.PI * (1 - this.tremor / this.tremorTotal)) : 0
    return this.fear * CONFIG.powers.fearShakeAmount + env * this.tremorStrength * CONFIG.powers.tremorAmount
  }

  /** Amplitude actually applied to the camera. */
  amplitude(): number {
    return this.rawAmplitude() * this.damp
  }

  update(dt: number, fear: number): void {
    this.clock += dt
    this.fear = Math.min(1, Math.max(0, fear))
    if (this.tremor > 0) {
      this.tremor -= dt
      if (this.tremor <= 0) {
        this.tremor = 0
        this.tremorStrength = 0
      }
    }
    const a = this.amplitude()
    const t = this.clock
    this.pitch = a * (Math.sin(t * 31.7) * 0.6 + Math.sin(t * 17.3 + 1.1) * 0.4)
    this.yaw = a * (Math.sin(t * 27.1 + 2.3) * 0.6 + Math.sin(t * 13.9) * 0.4)
    this.roll = a * 1.4 * Math.sin(t * 23.3 + 0.7)
  }
}
