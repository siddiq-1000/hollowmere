import { CONFIG } from '../config/config'
import type { Game } from './game'

/**
 * Dev-only live tuning. Every control reads and writes a real CONFIG value that something in the
 * game consumes each frame (or an `apply` hook pushes into the scene). IDs are `section.key`.
 */
type Control = {
  id: string
  type: 'number'
  category: string
  label: string
  description: string
  unit: string
  default: number
  min: number
  max: number
  step: number
  applyMode: 'LIVE'
  integrity: 'COSMETIC' | 'GAMEPLAY'
}
type Binding = { control: Control; read(): number; write(v: number): void }

const bindings: Binding[] = []
let game: Game | null = null

function number<S extends 'world' | 'player' | 'flashlight' | 'lighting' | 'camera' | 'soundscape'>(
  section: S,
  key: keyof (typeof CONFIG)[S] & string,
  category: string,
  label: string,
  min: number,
  max: number,
  step: number,
  unit: string,
  integrity: 'COSMETIC' | 'GAMEPLAY',
  apply?: (g: Game, v: number) => void,
): void {
  const values = CONFIG[section] as unknown as Record<string, number>
  const initial = values[key]!
  bindings.push({
    control: Object.freeze({
      id: `${section}.${key}`,
      type: 'number' as const,
      category,
      label,
      description: 'Updates this preview immediately.',
      unit,
      default: initial,
      min,
      max,
      step,
      applyMode: 'LIVE' as const,
      integrity,
    }),
    read: () => values[key]!,
    write: v => {
      values[key] = v
      if (game && apply) apply(game, v)
    },
  })
}

number('world', 'walkSpeed', 'Movement', 'Walking speed', 1.5, 8, 0.5, 'm/s', 'GAMEPLAY')
number('world', 'runSpeed', 'Movement', 'Running speed', 3, 12, 0.5, 'm/s', 'GAMEPLAY')
number('world', 'runStaminaSeconds', 'Movement', 'Sprint stamina', 1, 20, 1, 's', 'GAMEPLAY')
number('player', 'mouseSensitivity', 'Camera', 'Mouse sensitivity', 0.0008, 0.006, 0.0002, '', 'COSMETIC')
number('camera', 'fov', 'Camera', 'Field of view', 50, 100, 1, '°', 'COSMETIC', (g, v) => {
  g.camera.fov = v
  g.camera.updateProjectionMatrix()
})
number('world', 'fogDensity', 'Atmosphere', 'Fog density', 0.005, 0.07, 0.001, '', 'COSMETIC', (g, v) => g.world.setFogDensity(v))
number('lighting', 'hemiIntensity', 'Atmosphere', 'Ambient light', 0, 2, 0.05, '', 'COSMETIC', (g, v) => (g.world.hemi.intensity = v))
number('lighting', 'moonIntensity', 'Atmosphere', 'Moonlight', 0, 2, 0.05, '', 'COSMETIC', (g, v) => (g.world.moonLight.intensity = v))
number('lighting', 'exposure', 'Atmosphere', 'Exposure', 0.4, 2.5, 0.05, '', 'COSMETIC', (g, v) => (g.renderer.toneMappingExposure = v))
number('flashlight', 'intensity', 'Flashlight', 'Flashlight brightness', 20, 400, 5, '', 'COSMETIC')
number('flashlight', 'batteryDrainSeconds', 'Flashlight', 'Battery life', 30, 1800, 10, 's', 'GAMEPLAY')
number('soundscape', 'masterVolume', 'Audio', 'Master volume', 0, 1, 0.05, '', 'COSMETIC', (g, v) => g.audio.setMasterVolume(v))

const byId = new Map(bindings.map(b => [b.control.id, b]))
let requested: Record<string, number> = Object.fromEntries(bindings.map(b => [b.control.id, b.control.default]))

export const tuning = {
  controls: Object.freeze(bindings.map(b => b.control)) as readonly unknown[],
  read() {
    return { requested: { ...requested }, active: Object.fromEntries(bindings.map(b => [b.control.id, b.read()])) }
  },
  apply(patch: unknown): void {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid patch')
    const entries = Object.entries(patch as Record<string, unknown>)
    for (const [id, value] of entries) {
      const c = byId.get(id)?.control
      if (!c || typeof value !== 'number' || !Number.isFinite(value) || value < c.min || value > c.max) throw new Error('Invalid value')
    }
    const next = { ...requested, ...(patch as Record<string, number>) }
    if (next['world.walkSpeed']! > next['world.runSpeed']!) throw new Error('Walking speed must not exceed running speed')
    requested = next
    for (const [id, value] of entries) byId.get(id)!.write(value as number)
  },
  /** Connect the running game so controls that need to touch the scene can apply. */
  attach(g: Game): void {
    game = g
  },
}
