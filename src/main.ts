import './styles/main.css'
import { UI_TEXT } from './config/ui-text'
import { Game } from './game/game'
import { Ui } from './game/ui'

declare global {
  interface Window {
    /** Small hook for the smoke test and debugging. */
    __hollowmere?: Game
  }
}

function hasWebgl(): boolean {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!
  const root = document.querySelector<HTMLElement>('#ui')!
  const ui = new Ui(root)
  if (!hasWebgl()) {
    ui.showFatal(UI_TEXT.noWebgl)
    return
  }
  try {
    // The fonts are decoration: never let a blocked CDN hold up the game.
    const fonts = document.fonts
    if (fonts) {
      await Promise.race([
        Promise.all([fonts.load('64px Creepster'), fonts.load('20px "Special Elite"')]),
        new Promise(r => setTimeout(r, 2500)),
      ]).catch(() => {})
    }
    ui.setLoading(UI_TEXT.loading)
    const game = new Game(canvas, ui, root)
    await game.warmUp()
    window.__hollowmere = game
    game.start()
    ui.hideLoader()
    ui.showTitle(() => game.begin())
    if (import.meta.env.DEV) {
      const { tuning } = await import('./game/tuning')
      tuning.attach(game)
      const { registerGameTuning } = await import('../scripts/manus-tuning/adapter.js')
      await registerGameTuning(tuning)
    }
  } catch (err) {
    console.error(err)
    ui.showFatal(err instanceof Error ? err.message : String(err), () => location.reload())
  }
}

void boot()
