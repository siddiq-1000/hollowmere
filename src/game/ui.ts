import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import { UI_TEXT } from '../config/ui-text'
import type { InputMethod } from './controls'

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const KEY_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11.2 12H22M18 12v4M21 12v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`

/** Which of the HUD pieces are visible. */
export type HudParts = { objective?: boolean; bars?: boolean; inventory?: boolean }

/**
 * All DOM for Hollowmere: loading, title, prologue, HUD, subtitles, pause. The game drives it
 * through small setters; nothing here knows about the world.
 */
export class Ui {
  readonly root: HTMLElement
  private readonly loader: HTMLElement
  private readonly title: HTMLElement
  private readonly prologue: HTMLElement
  private readonly hud: HTMLElement
  private readonly objective: HTMLElement
  private readonly prompt: HTMLElement
  private readonly subtitle: HTMLElement
  private readonly actCard: HTMLElement
  private readonly location: HTMLElement
  private readonly toast: HTMLElement
  private readonly batteryFill: HTMLElement
  private readonly batteryBox: HTMLElement
  private readonly staminaFill: HTMLElement
  private readonly staminaBox: HTMLElement
  private readonly goldText: HTMLElement
  private readonly slots: HTMLElement[]
  private readonly vignette: HTMLElement
  private readonly eyelid: HTMLElement
  private readonly pause: HTMLElement
  private readonly fatal: HTMLElement
  private subtitleToken = 0
  private locationToken = 0
  private toastToken = 0
  private staminaShownUntil = 0
  private promptText = ''
  private lastBattery = -1
  private lastStamina = -1
  private prologueAbort: (() => void) | null = null

  constructor(root: HTMLElement) {
    this.root = root
    const [a, b, c, d, e] = STORY.keyChain
    const keyNames = [a, b, c, d, e].map(k => k!.name)
    root.insertAdjacentHTML(
      'beforeend',
      `
      <div id="vignette"></div><div id="grain"></div><div id="eyelid"></div>
      <div id="hud" class="hidden">
        <div id="objective"></div>
        <div id="bars">
          <div class="bar" id="battery-box"><span class="bar-label">${UI_TEXT.batteryLabel}</span><div class="bar-track"><div class="bar-fill" id="battery-fill"></div></div></div>
          <div class="bar" id="stamina-box"><span class="bar-label">${UI_TEXT.staminaLabel}</span><div class="bar-track"><div class="bar-fill" id="stamina-fill"></div></div></div>
        </div>
        <div id="inventory">
          <div class="inv-row" id="gold"><span class="inv-label">${UI_TEXT.goldLabel}</span><span class="coin-icon"></span><span id="gold-text">0/${CONFIG.coins.totalGoldCoins}</span></div>
          <div class="inv-row" id="keys"><span class="inv-label">${UI_TEXT.keysLabel}</span>${keyNames.map(n => `<span class="key-slot" title="${esc(n)}">${KEY_ICON}</span>`).join('')}</div>
        </div>
        <div id="coin-slots" aria-label="${UI_TEXT.coinsLabel}">${[1, 2, 3, 4, 5].map(n => `<div class="coin-slot" data-slot="${n}"><span class="coin-num">${n}</span></div>`).join('')}</div>
        <div id="prompt"></div>
        <div id="subtitle"></div>
        <div id="toast"></div>
        <div id="act-card"></div>
        <div id="location"></div>
      </div>
      <div id="title" class="overlay hidden"></div>
      <div id="prologue" class="overlay hidden"></div>
      <div id="pause" class="overlay hidden">
        <h2>${UI_TEXT.paused}</h2><button type="button" id="resume">${UI_TEXT.resume}</button>
        <div class="controls-list">${this.controlsHtml()}</div>
      </div>
      <div id="fatal" class="overlay hidden"></div>`,
    )
    const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!
    this.loader = document.getElementById('loader')!
    this.title = q('#title')
    this.prologue = q('#prologue')
    this.hud = q('#hud')
    this.objective = q('#objective')
    this.prompt = q('#prompt')
    this.subtitle = q('#subtitle')
    this.actCard = q('#act-card')
    this.location = q('#location')
    this.toast = q('#toast')
    this.batteryFill = q('#battery-fill')
    this.batteryBox = q('#battery-box')
    this.staminaFill = q('#stamina-fill')
    this.staminaBox = q('#stamina-box')
    this.goldText = q('#gold-text')
    this.slots = Array.from(root.querySelectorAll<HTMLElement>('.coin-slot'))
    this.vignette = q('#vignette')
    this.eyelid = q('#eyelid')
    this.pause = q('#pause')
    this.fatal = q('#fatal')
    this.subtitle.style.transition = `opacity ${CONFIG.ui.subtitleFadeMs}ms ease`
    this.setGold(0)
  }

  private controlsHtml(): string {
    const rows = UI_TEXT.controls.map(([k, v]) => `<div><kbd>${esc(k!)}</kbd><span>${esc(v!)}</span></div>`).join('')
    return `<h3>${UI_TEXT.controlsTitle}</h3>${rows}<p class="pad-hint">${esc(UI_TEXT.padControls)}</p><p class="touch-only">${esc(UI_TEXT.touchHint)}</p>`
  }

  // ---- loading -------------------------------------------------------------------------------
  setLoading(text: string): void {
    const t = this.loader.querySelector('.loader-text')
    if (t) t.textContent = text
  }

  hideLoader(): void {
    this.loader.classList.add('gone')
    setTimeout(() => this.loader.remove(), 900)
  }

  showFatal(message: string, onRetry?: () => void): void {
    this.fatal.classList.remove('hidden')
    this.fatal.innerHTML = `<h2>${esc(UI_TEXT.loadingFailed)}</h2><p>${esc(message)}</p>${onRetry ? `<button type="button">${UI_TEXT.retry}</button>` : ''}`
    this.fatal.querySelector('button')?.addEventListener('click', () => onRetry?.())
    this.loader.classList.add('gone')
  }

  // ---- title ---------------------------------------------------------------------------------
  /** Shows the flickering title. `onBegin` runs synchronously inside the user's click (audio unlock). */
  showTitle(onBegin: () => void): void {
    this.title.innerHTML = `
      <h1 class="flicker-title">${esc(STORY.title)}</h1>
      <button type="button" id="begin" class="begin">${esc(STORY.startPrompt)}</button>
      <p class="hint">${esc(UI_TEXT.headphones)}</p>
      <div class="controls-list compact">${this.controlsHtml()}</div>`
    this.title.classList.remove('hidden')
    const begin = this.title.querySelector<HTMLButtonElement>('#begin')!
    const go = () => {
      begin.disabled = true
      this.title.classList.add('leaving')
      setTimeout(() => this.title.classList.add('hidden'), 700)
      onBegin()
    }
    begin.addEventListener('click', go, { once: true })
    this.title.addEventListener('click', go, { once: true })
    window.addEventListener(
      'keydown',
      e => {
        if (e.code === 'Enter' || e.code === 'Space') go()
      },
      { once: true },
    )
    begin.focus({ preventScroll: true })
  }

  // ---- prologue ------------------------------------------------------------------------------
  /** Black screen, "THE LOOPING ROAD", then each line fades in. Resolves when finished or skipped. */
  async playPrologue(): Promise<void> {
    const P = CONFIG.prologue
    const el = this.prologue
    el.classList.remove('hidden', 'leaving')
    el.style.setProperty('--fade', `${P.fadeInMs}ms`)
    el.innerHTML = `<h2 class="prologue-title"></h2><div class="prologue-lines"></div><div class="skip-hint">${UI_TEXT.skipPrologue}</div>`
    const titleEl = el.querySelector<HTMLElement>('.prologue-title')!
    titleEl.textContent = STORY.prologue.title
    const lines = el.querySelector<HTMLElement>('.prologue-lines')!
    const hint = el.querySelector<HTMLElement>('.skip-hint')!
    let skipped = false
    const t0 = performance.now()
    const wake = { fn: () => {} }
    this.prologueAbort = () => {
      skipped = true
      wake.fn()
    }
    const tryskip = () => {
      if ((performance.now() - t0) / 1000 < P.skipAfterSeconds) return
      skipped = true
      wake.fn()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') tryskip()
    }
    el.addEventListener('pointerdown', tryskip)
    window.addEventListener('keydown', onKey)
    const wait = (ms: number) =>
      new Promise<void>(resolve => {
        const id = setTimeout(resolve, ms)
        wake.fn = () => {
          clearTimeout(id)
          resolve()
        }
      })
    setTimeout(() => hint.classList.add('show'), P.skipAfterSeconds * 1000)
    await sleep(500)
    titleEl.classList.add('show')
    await wait(P.titleSeconds * 1000)
    for (const text of STORY.prologue.lines) {
      if (skipped) break
      for (const old of Array.from(lines.children)) old.classList.add('old')
      const p = document.createElement('p')
      p.textContent = text
      lines.appendChild(p)
      void p.offsetWidth
      p.classList.add('show')
      const reading = Math.max(P.minHoldSeconds, text.length * P.secondsPerCharacter) * 1000
      await wait(P.fadeInMs + CONFIG.ui.typewriterLineDelayMs + reading)
    }
    if (!skipped) await wait(P.endHoldSeconds * 1000)
    el.removeEventListener('pointerdown', tryskip)
    window.removeEventListener('keydown', onKey)
    this.prologueAbort = null
    el.classList.add('leaving')
    await sleep(900)
    el.classList.add('hidden')
    el.innerHTML = ''
  }

  /** Ends the prologue immediately (tests, dev hook). */
  abortPrologue(): void {
    this.prologueAbort?.()
  }

  // ---- HUD -----------------------------------------------------------------------------------
  setHudVisible(v: boolean): void {
    this.hud.classList.toggle('hidden', !v)
  }

  setObjective(text: string): void {
    if (this.objective.textContent === text) return
    this.objective.textContent = text
    this.objective.classList.remove('show')
    void this.objective.offsetWidth
    this.objective.classList.toggle('show', !!text)
  }

  setPrompt(text: string | null): void {
    const t = text ?? ''
    if (t === this.promptText) return
    this.promptText = t
    this.prompt.textContent = t
    this.prompt.classList.toggle('show', !!t)
  }

  /** The interact prompt in the player's current input language. */
  promptFor(method: InputMethod, text: string = STORY.hud.interactPrompt): string {
    if (method === 'gamepad') return text.replace(/Press E/i, UI_TEXT.interactPromptPad)
    if (method === 'touch') return text.replace(/Press E/i, UI_TEXT.interactPromptTouch)
    return text
  }

  setBattery(fraction: number, on: boolean, low: boolean): void {
    const f = Math.round(fraction * 200) / 200
    if (f !== this.lastBattery) {
      this.lastBattery = f
      this.batteryFill.style.transform = `scaleX(${f})`
    }
    this.batteryBox.classList.toggle('on', on)
    this.batteryBox.classList.toggle('low', low)
  }

  /** The stamina bar fades out when full. */
  setStamina(fraction: number, exhausted: boolean, nowSeconds: number): void {
    const f = Math.round(fraction * 100) / 100
    if (f !== this.lastStamina) {
      this.lastStamina = f
      this.staminaFill.style.transform = `scaleX(${f})`
    }
    if (f < 0.995) this.staminaShownUntil = nowSeconds + CONFIG.hud.staminaHideDelaySeconds
    this.staminaBox.classList.toggle('show', nowSeconds < this.staminaShownUntil)
    this.staminaBox.classList.toggle('exhausted', exhausted)
  }

  setGold(n: number): void {
    this.goldText.textContent = `${n}/${CONFIG.coins.totalGoldCoins}`
  }

  /** Phase 1: the slots are inert. A press shakes the slot and says so. */
  pressSlot(n: number): void {
    const s = this.slots[n - 1]
    if (!s) return
    s.classList.remove('shake')
    void s.offsetWidth
    s.classList.add('shake')
    this.showToast(UI_TEXT.slotLocked)
  }

  showToast(text: string, ms = 1800): void {
    const token = ++this.toastToken
    this.toast.textContent = text
    this.toast.classList.add('show')
    setTimeout(() => {
      if (token === this.toastToken) this.toast.classList.remove('show')
    }, ms)
  }

  showSubtitle(text: string, holdSeconds: number): void {
    const token = ++this.subtitleToken
    this.subtitle.textContent = text
    this.subtitle.classList.add('show')
    setTimeout(() => {
      if (token === this.subtitleToken) this.subtitle.classList.remove('show')
    }, holdSeconds * 1000 + CONFIG.ui.subtitleFadeMs)
  }

  showActCard(actNumber: number, title: string, seconds: number): void {
    this.actCard.innerHTML = `<div class="act-num">${UI_TEXT.actLabel} ${actNumber}</div><div class="act-title">${esc(title)}</div>`
    this.actCard.classList.remove('show')
    void this.actCard.offsetWidth
    this.actCard.classList.add('show')
    setTimeout(() => this.actCard.classList.remove('show'), seconds * 1000)
  }

  showLocation(name: string): void {
    const token = ++this.locationToken
    this.location.textContent = name
    this.location.classList.remove('show')
    void this.location.offsetWidth
    this.location.classList.add('show')
    setTimeout(() => {
      if (token === this.locationToken) this.location.classList.remove('show')
    }, CONFIG.hud.locationTitleSeconds * 1000)
  }

  /** 0..1 darkness at the screen edges; the pulse is driven by heartbeat and fear. */
  setVignette(strength: number, pulse: number): void {
    this.vignette.style.setProperty('--v', strength.toFixed(3))
    this.vignette.style.setProperty('--p', pulse.toFixed(3))
  }

  /** 0 = shut, 1 = fully open. */
  setEyelid(open: number): void {
    const o = Math.min(1, Math.max(0, open))
    this.eyelid.style.opacity = o >= 1 ? '0' : '1'
    this.eyelid.style.setProperty('--open', `${(o * 52).toFixed(2)}%`)
  }

  // ---- pause ---------------------------------------------------------------------------------
  showPause(onResume: () => void): void {
    this.pause.classList.remove('hidden')
    const btn = this.pause.querySelector<HTMLButtonElement>('#resume')!
    btn.onclick = () => onResume()
    btn.focus({ preventScroll: true })
  }

  hidePause(): void {
    this.pause.classList.add('hidden')
  }

  get pauseVisible(): boolean {
    return !this.pause.classList.contains('hidden')
  }

  setInputMethod(m: InputMethod): void {
    document.body.dataset.input = m
  }
}
