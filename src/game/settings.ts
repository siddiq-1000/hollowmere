import { CONFIG } from '../config/config'

/**
 * Phase 5: player settings (pause overlay). Master volume, look sensitivity and a graphics quality
 * profile. Pure state with clamping and optional persistence (localStorage in the browser).
 */
export type Quality = 'low' | 'medium' | 'high'
export const QUALITIES: readonly Quality[] = ['low', 'medium', 'high']

export type SettingsState = {
  /** 0..1, multiplied into CONFIG.soundscape.masterVolume by the audio engine. */
  masterVolume: number
  /** Multiplier on CONFIG.player.mouseSensitivity (and the pad / touch look speed). */
  sensitivity: number
  quality: Quality
}

export type QualityProfile = {
  /** Upper bound for the renderer pixel ratio (never above CONFIG.world.maxPixelRatio). */
  pixelRatio: number
  shadows: boolean
  shadowMapSize: number
  /** 0..1 of the mist puffs and falling leaves. */
  mistDensity: number
}

const ST = CONFIG.settings
type Storage = { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function qualityProfile(q: Quality, devicePixelRatio = Infinity): QualityProfile {
  const p = ST.qualities[q] ?? ST.qualities.high
  return {
    pixelRatio: Math.max(0.5, Math.min(p.pixelRatio, CONFIG.world.maxPixelRatio, devicePixelRatio)),
    shadows: p.shadows,
    shadowMapSize: p.shadowMapSize,
    mistDensity: Math.max(0, Math.min(1, p.mistDensity)),
  }
}

export const isQuality = (v: unknown): v is Quality => typeof v === 'string' && (QUALITIES as readonly string[]).includes(v)

export function defaultSettings(): SettingsState {
  return {
    masterVolume: CONFIG.soundscape.masterVolume,
    sensitivity: 1,
    quality: isQuality(ST.defaultQuality) ? ST.defaultQuality : 'high',
  }
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const finite = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)

export class Settings {
  state: SettingsState = defaultSettings()
  private listeners: Array<(s: SettingsState, changed: keyof SettingsState) => void> = []

  constructor(private readonly storage: Storage | null = null) {
    this.load()
  }

  onChange(fn: (s: SettingsState, changed: keyof SettingsState) => void): void {
    this.listeners.push(fn)
  }

  get profile(): QualityProfile {
    return qualityProfile(this.state.quality)
  }

  setVolume(v: number): void {
    this.set('masterVolume', clamp(finite(v, this.state.masterVolume), 0, 1))
  }
  setSensitivity(v: number): void {
    this.set('sensitivity', clamp(finite(v, this.state.sensitivity), ST.sensitivityMin, ST.sensitivityMax))
  }
  setQuality(q: string): void {
    if (isQuality(q)) this.set('quality', q)
  }
  /** Step quality up / down (gamepad and keyboard friendly). */
  stepQuality(dir: 1 | -1): void {
    const i = QUALITIES.indexOf(this.state.quality)
    this.setQuality(QUALITIES[clamp(i + dir, 0, QUALITIES.length - 1)]!)
  }

  private set<K extends keyof SettingsState>(k: K, v: SettingsState[K]): void {
    if (this.state[k] === v) return
    this.state = { ...this.state, [k]: v }
    this.save()
    for (const fn of this.listeners) fn(this.state, k)
  }

  /** Read saved settings (bad or missing values fall back to the defaults). */
  load(): void {
    const d = defaultSettings()
    let raw: Partial<SettingsState> = {}
    try {
      const s = this.storage?.getItem(ST.storageKey)
      if (s) raw = JSON.parse(s) as Partial<SettingsState>
    } catch {
      raw = {}
    }
    this.state = {
      masterVolume: clamp(finite(raw.masterVolume, d.masterVolume), 0, 1),
      sensitivity: clamp(finite(raw.sensitivity, d.sensitivity), ST.sensitivityMin, ST.sensitivityMax),
      quality: isQuality(raw.quality) ? raw.quality : d.quality,
    }
  }

  save(): void {
    try {
      this.storage?.setItem(ST.storageKey, JSON.stringify(this.state))
    } catch {
      /* private mode: settings just do not persist */
    }
  }
}
