import { CONFIG } from '../config/config'
import type { Gender } from './survivor'
import { STORY } from '../config/story'
import { UI_TEXT } from '../config/ui-text'
import type { InputMethod } from './controls'
import type { CoinState } from './puzzles'
import { QUALITIES, type Quality, type SettingsState } from './settings'

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const KEY_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11.2 12H22M18 12v4M21 12v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`

/** Which of the HUD pieces are visible. */
export type HudParts = { objective?: boolean; bars?: boolean; inventory?: boolean }

/**
 * All DOM for Hollowmere: loading, title, prologue, HUD, subtitles, pause. The game drives it
 * through small setters; nothing here knows about the world.
 */
const qualityLabel = (q: Quality): string => (q === 'low' ? UI_TEXT.qualityLow : q === 'medium' ? UI_TEXT.qualityMedium : UI_TEXT.qualityHigh)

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
  private readonly keySlots: HTMLElement[]
  private readonly message: HTMLElement
  private readonly clueBanner: HTMLElement
  private readonly gauge: HTMLElement
  private readonly fadeEl: HTMLElement
  private readonly letterEl: HTMLElement
  private readonly bellArrow: HTMLElement
  private readonly ringEl: HTMLElement
  private readonly hideView: HTMLElement
  private readonly hiddenBadge: HTMLElement
  private readonly threatBanner: HTMLElement
  private readonly threatTick: HTMLElement
  private readonly endingEl: HTMLElement
  private readonly dialEl: HTMLElement
  private readonly wardHud: HTMLElement
  private readonly callHud: HTMLElement
  private readonly headlightEl: HTMLElement
  private dialPick: ((choice: string) => void) | null = null
  private headlightToken = 0
  private threatToken = 0
  private tickToken = 0
  private onEndingRetry: (() => void) | null = null
  private messageToken = 0
  private clueToken = 0
  private letterTimers: number[] = []
  private letterOpenFlag = false
  private letterOnClose: (() => void) | null = null
  private coinTap: ((slot: number) => void) | null = null
  private subtitleToken = 0
  private locationToken = 0
  private toastToken = 0
  private staminaShownUntil = 0
  private promptText = ''
  private lastBattery = -1
  private lastStamina = -1
  private prologueAbort: (() => void) | null = null
  private glitchToken = 0
  private bannerGlitchToken = 0
  /** Phase 5: how many warning glitch bursts have played (debug / walk checks). */
  glitchBursts = 0
  private settingsHandlers: { volume(v: number): void; sensitivity(v: number): void; quality(q: Quality): void } | null = null

  constructor(root: HTMLElement) {
    this.root = root
    const [a, b, c, d, e] = STORY.keyChain
    const keyNames = [a, b, c, d, e].map(k => k!.name)
    root.insertAdjacentHTML(
      'beforeend',
      `
      <div id="vignette"></div><div id="hide-view" class="hidden"></div><div id="grain"></div><div id="eyelid"></div>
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
        <div id="message"></div>
        <div id="clue-banner"></div>
        <div id="gauge" class="hidden"><div class="gauge-title">${UI_TEXT.gaugeTitle}</div><div class="gauge-track"><div class="gauge-zone"></div><div class="gauge-mark"></div></div><div class="gauge-pips"></div><div class="gauge-hint"></div></div>
        <div id="bell-arrow" class="hidden"><div class="bell-arrow-shape"></div><div class="bell-arrow-label">${UI_TEXT.hudBellArrow}</div></div>
        <div id="act-card"></div>
        <div id="location"></div>
        <div id="hidden-badge" class="hidden">${UI_TEXT.hiddenLabel}</div>
        <div id="threat-banner"></div>
        <div id="ward-hud" class="hidden"><span class="ward-label">${UI_TEXT.wardLabel}</span><span class="ward-text"></span></div>
        <div id="call-hud" class="hidden"><span class="call-label">${UI_TEXT.rescueLabel}</span><span class="call-text"></span></div>
        <div id="threat-tick"><span class="tick-dot"></span><span class="tick-text">${UI_TEXT.threatNear}</span></div>
      </div>
      <div id="bell-ring"></div>
      <div id="headlights" class="hidden"><div class="beam b1"></div><div class="beam b2"></div></div>
      <div id="dial" class="hidden" role="dialog" aria-label="${UI_TEXT.dialTitle}">
        <div class="dial-card"><div class="dial-title">${UI_TEXT.dialTitle}</div><div class="dial-prompt"></div><div class="dial-options"></div><div class="dial-gold"></div><div class="dial-hint"></div></div>
      </div>
      <div id="fade"></div>
      <div id="ending" class="overlay hidden"><h1 class="end-title"></h1><p class="end-line"></p><button type="button" id="retry"></button><button type="button" id="change-survivor" class="change-survivor">${esc(UI_TEXT.changeSurvivor)}</button><p class="end-hint">${UI_TEXT.endingHint}</p></div>
      <div id="letter" class="overlay hidden"><div class="parchment"><div class="letter-lines"></div><div class="letter-close"></div></div></div>
      <div id="title" class="overlay hidden"></div>
      <div id="prologue" class="overlay hidden"></div>
      <div id="survivor" class="overlay hidden" role="dialog" aria-label="${esc(STORY.survivors.title)}">
        <h2 class="sv-title">${esc(STORY.survivors.title)}</h2>
        <div class="sv-cards" role="radiogroup">${(['male', 'female'] as const)
          .map(g => {
            const d = STORY.survivors[g]
            return `<button type="button" class="sv-card" data-gender="${g}" role="radio"><span class="sv-label">${esc(d.label)}</span><span class="sv-name">${esc(d.name)}</span><span class="sv-blurb">${esc(d.blurb)}</span></button>`
          })
          .join('')}</div>
        <p class="sv-hint">${esc(STORY.survivors.hint)}</p>
      </div>
      <div id="cutscene" class="hidden" aria-hidden="true">
        <div class="cs-bar top"></div><div class="cs-bar bottom"></div>
        <div class="cs-phone"><span class="cs-clock">${esc(STORY.busStop.clock)}</span><span class="cs-bars"><i></i><i></i><i></i><i></i></span><span class="cs-noservice">${esc(STORY.busStop.noService)}</span></div>
        <div class="cs-caption"></div>
        <div class="cs-flare"></div>
        <div class="cs-black"></div>
        <div class="cs-hint"></div>
      </div>
      <div id="voice-sub" aria-live="polite"></div>
      <div id="pause" class="overlay hidden">
        <h2>${UI_TEXT.paused}</h2><button type="button" id="resume">${UI_TEXT.resume}</button>
        <div id="settings" class="settings" aria-label="${UI_TEXT.settingsTitle}">
          <h3>${UI_TEXT.settingsTitle}</h3>
          <label class="set-row"><span>${UI_TEXT.volumeLabel}</span><input type="range" id="set-volume" min="0" max="100" step="1"><output id="set-volume-out"></output></label>
          <label class="set-row"><span>${UI_TEXT.sensitivityLabel}</span><input type="range" id="set-sensitivity" min="${Math.round(CONFIG.settings.sensitivityMin * 100)}" max="${Math.round(CONFIG.settings.sensitivityMax * 100)}" step="5"><output id="set-sensitivity-out"></output></label>
          <div class="set-row"><span>${UI_TEXT.qualityLabel}</span><div class="set-quality" id="set-quality" role="radiogroup">${QUALITIES.map(q => `<button type="button" data-quality="${q}" role="radio">${esc(qualityLabel(q))}</button>`).join('')}</div></div>
        </div>
        <div class="controls-list">${this.controlsHtml()}</div>
      </div>
      <div id="glitch-warning" class="hidden" aria-live="assertive"><div class="gw-text"></div></div>
      <div id="glitch-fx" class="hidden"></div>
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
    this.keySlots = Array.from(root.querySelectorAll<HTMLElement>('.key-slot'))
    this.message = q('#message')
    this.clueBanner = q('#clue-banner')
    this.gauge = q('#gauge')
    this.fadeEl = q('#fade')
    this.letterEl = q('#letter')
    this.bellArrow = q('#bell-arrow')
    this.ringEl = q('#bell-ring')
    this.hideView = q('#hide-view')
    this.hiddenBadge = q('#hidden-badge')
    this.threatBanner = q('#threat-banner')
    this.threatTick = q('#threat-tick')
    this.endingEl = q('#ending')
    this.dialEl = q('#dial')
    this.wardHud = q('#ward-hud')
    this.callHud = q('#call-hud')
    this.headlightEl = q('#headlights')
    this.dialEl.addEventListener('pointerdown', e => e.stopPropagation())
    this.slots.forEach(el => {
      el.addEventListener('pointerdown', e => {
        e.stopPropagation()
        this.coinTap?.(Number(el.dataset.slot))
      })
      el.insertAdjacentHTML('beforeend', `<span class="coin-name"></span><span class="coin-secs"></span>`)
    })
    this.letterEl.addEventListener('pointerdown', e => {
      e.stopPropagation()
      if (e.pointerType === 'touch' || document.body.dataset.input === 'touch' || (e.target as HTMLElement).closest('.letter-close')) this.closeLetter()
    })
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

  /** Keys: `owned` keys show in their colour; keys already `used` on a lock are shown spent. */
  setKeys(owned: readonly boolean[], used: readonly boolean[]): void {
    this.keySlots.forEach((el, i) => {
      el.classList.toggle('owned', !!owned[i])
      el.classList.toggle('used', !!used[i])
    })
  }

  /** Tapping a HUD coin slot (touch) calls this. */
  onCoinTap(fn: (slot: number) => void): void {
    this.coinTap = fn
  }

  /** One of the five coin slots: unowned, ready, active (with the seconds left) or cooling down. */
  setCoinSlot(n: number, state: CoinState, fraction: number, seconds: number, colour: string): void {
    const el = this.slots[n - 1]
    if (!el) return
    if (el.dataset.state !== state) {
      el.dataset.state = state
      const name = el.querySelector<HTMLElement>('.coin-name')!
      name.textContent = state === 'unowned' ? '' : (UI_TEXT.coinLabels[n - 1] ?? '')
    }
    el.style.setProperty('--c', colour)
    el.style.setProperty('--f', fraction.toFixed(3))
    const secs = el.querySelector<HTMLElement>('.coin-secs')!
    const txt = state === 'active' || state === 'cooldown' ? String(Math.ceil(seconds)) : state === 'ready' ? UI_TEXT.coinReady : ''
    if (secs.textContent !== txt) secs.textContent = txt
  }

  /** Special Elite line in the middle of the view (locked gates, notes). */
  showMessage(text: string, ms = 2600): void {
    const token = ++this.messageToken
    this.message.textContent = text
    this.message.classList.add('show')
    setTimeout(() => {
      if (token === this.messageToken) this.message.classList.remove('show')
    }, ms)
  }

  /** The "Clue restored" banner. */
  showClue(text: string, ms = 4200): void {
    const token = ++this.clueToken
    this.clueBanner.textContent = text
    this.clueBanner.classList.remove('show')
    void this.clueBanner.offsetWidth
    this.clueBanner.classList.add('show')
    setTimeout(() => {
      if (token === this.clueToken) this.clueBanner.classList.remove('show')
    }, ms)
  }

  // ---- chain gauge ---------------------------------------------------------------------------
  showGauge(on: boolean, hint = ''): void {
    this.gauge.classList.toggle('hidden', !on)
    if (on) this.gauge.querySelector<HTMLElement>('.gauge-hint')!.textContent = hint
  }

  setGauge(marker: number, centre: number, halfWidth: number, pulls: number, needed: number): void {
    const track = this.gauge
    track.style.setProperty('--m', `${(marker * 100).toFixed(2)}%`)
    track.style.setProperty('--zl', `${((centre - halfWidth) * 100).toFixed(2)}%`)
    track.style.setProperty('--zw', `${(halfWidth * 200).toFixed(2)}%`)
    const pips = track.querySelector<HTMLElement>('.gauge-pips')!
    if (pips.childElementCount !== needed) pips.innerHTML = '<i></i>'.repeat(needed)
    Array.from(pips.children).forEach((c, i) => c.classList.toggle('on', i < pulls))
  }

  // ---- fade ----------------------------------------------------------------------------------
  /** Fades the whole screen to black (or back) over `seconds`; resolves when done. */
  fade(toBlack: boolean, seconds = 0.5): Promise<void> {
    this.fadeEl.style.transition = `opacity ${seconds}s ease`
    this.fadeEl.style.opacity = toBlack ? '1' : '0'
    return new Promise(res => setTimeout(res, seconds * 1000))
  }

  // ---- the letter ----------------------------------------------------------------------------
  get letterOpen(): boolean {
    return this.letterOpenFlag
  }

  /** The parchment overlay: lines fade in one by one. `onClose` runs once when it is dismissed. */
  openLetter(lines: readonly string[], lineSeconds: number, blankSeconds: number, method: InputMethod, onClose: () => void): void {
    this.closeLetterNow()
    this.letterOpenFlag = true
    this.letterOnClose = onClose
    this.letterEl.classList.remove('hidden')
    const box = this.letterEl.querySelector<HTMLElement>('.letter-lines')!
    box.innerHTML = ''
    const closeEl = this.letterEl.querySelector<HTMLElement>('.letter-close')!
    closeEl.textContent = method === 'touch' ? UI_TEXT.letterCloseTouch : UI_TEXT.letterClose
    closeEl.classList.remove('show')
    let t = 250
    for (const text of lines) {
      const p = document.createElement('p')
      p.textContent = text
      if (!text) p.className = 'gap'
      box.appendChild(p)
      this.letterTimers.push(window.setTimeout(() => p.classList.add('show'), t))
      t += (text ? lineSeconds : blankSeconds) * 1000
    }
    this.letterTimers.push(window.setTimeout(() => closeEl.classList.add('show'), Math.min(t, 2500)))
  }

  private closeLetterNow(): void {
    for (const id of this.letterTimers) clearTimeout(id)
    this.letterTimers = []
    this.letterOpenFlag = false
    this.letterEl.classList.add('hidden')
  }

  /** Dismisses the letter and fires its callback once. */
  closeLetter(): void {
    if (!this.letterOpenFlag) return
    const cb = this.letterOnClose
    this.letterOnClose = null
    this.closeLetterNow()
    cb?.()
  }

  // ---- Hollow Iron ---------------------------------------------------------------------------
  /** A silent ring that spreads from the screen centre. */
  bellRing(): void {
    this.ringEl.classList.remove('go')
    void this.ringEl.offsetWidth
    this.ringEl.classList.add('go')
  }

  /** Arrow at the screen edge pointing to the church; `angle` is radians clockwise from straight ahead. */
  setBellArrow(angle: number | null, metres = 0): void {
    if (angle === null) {
      this.bellArrow.classList.add('hidden')
      return
    }
    this.bellArrow.classList.remove('hidden')
    this.bellArrow.style.setProperty('--a', `${angle}rad`)
    this.bellArrow.querySelector<HTMLElement>('.bell-arrow-label')!.textContent = `${UI_TEXT.hudBellArrow} ${Math.round(metres)}m`
  }

  /** A faint tint at the edge of the view while a coin power is running ('' = none). */
  setPower(id: string): void {
    document.body.dataset.power = id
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

  // ---- Phase 3: hiding, threats and the CAUGHT ending --------------------------------------
  /** The cover you are peering out of (reeds, boat, statue, wardrobe, bed, tomb, crypt, hollow, cellar), or null. */
  setHideView(kind: string | null): void {
    this.hideView.className = kind ? `hv-${kind}` : 'hidden'
    this.hiddenBadge.classList.toggle('hidden', !kind)
    document.body.classList.toggle('is-hidden', !!kind)
  }
  /** "Something heard the coin awaken": a red banner with the beat's note beneath. */
  showThreat(title: string, note: string, seconds = CONFIG.threats.warningSeconds): void {
    const token = ++this.threatToken
    this.threatBanner.innerHTML = `<b data-text="${esc(title)}">${esc(title)}</b><span>${esc(note)}</span>`
    this.threatBanner.classList.add('show')
    this.glitchBurst(this.threatBanner)
    setTimeout(() => {
      if (token === this.threatToken) this.threatBanner.classList.remove('show')
    }, seconds * 1000)
  }
  clearThreat(): void {
    this.threatToken++
    this.threatBanner.classList.remove('show')
    this.threatTick.classList.remove('pulse')
  }
  /** Hollow Iron: a tick on the HUD toward the side the danger is on (-1 left .. 1 right). */
  pulseThreatTick(pan: number): void {
    const token = ++this.tickToken
    this.threatTick.style.setProperty('--x', `${(50 + pan * 32).toFixed(1)}%`)
    this.threatTick.classList.remove('pulse')
    void this.threatTick.offsetWidth
    this.threatTick.classList.add('pulse')
    setTimeout(() => {
      if (token === this.tickToken) this.threatTick.classList.remove('pulse')
    }, 1600)
  }
  /** The full-screen ending card in Special Elite with a Retry button; Enter also retries. */
  showEnding(e: { title: string; finalLine: string; retryLabel: string }, onRetry: () => void): void {
    this.endingEl.querySelector('.end-title')!.textContent = e.title
    this.endingEl.querySelector('.end-line')!.textContent = e.finalLine
    this.endingEl.dataset.ending = (e as { id?: string }).id ?? ''
    const btn = this.endingEl.querySelector<HTMLButtonElement>('#retry')!
    btn.textContent = e.retryLabel
    this.onEndingRetry = onRetry
    btn.onclick = () => this.onEndingRetry?.()
    const change = this.endingEl.querySelector<HTMLButtonElement>('#change-survivor')
    if (change) {
      change.classList.toggle('hidden', !this.onChangeSurvivor)
      change.onclick = e => {
        e.stopPropagation()
        if (this.endingVisible) this.onChangeSurvivor?.()
      }
    }
    this.endingEl.classList.remove('hidden')
    this.endingEl.classList.add('in')
    btn.focus({ preventScroll: true })
  }
  hideEnding(): void {
    this.endingEl.classList.add('hidden')
    this.endingEl.classList.remove('in')
    this.onEndingRetry = null
  }
  get endingVisible(): boolean {
    return !this.endingEl.classList.contains('hidden')
  }
  retryEnding(): void {
    this.onEndingRetry?.()
  }
  /** Snap everything Phase 3 shows back to normal (retry). */
  resetStealthUi(): void {
    this.setHideView(null)
    this.clearThreat()
    this.hideEnding()
  }
  // ---- Phase 4: the booth, the dial, the ward and the rescue ---------------------------------
  /** The dial menu inside the booth: one clickable button per option; keys 1/2 pick too. */
  showDial(prompt: string, options: ReadonlyArray<{ id: string; label: string }>, goldText: string, hint: string, onPick: (id: string) => void): void {
    this.dialPick = onPick
    this.dialEl.querySelector('.dial-prompt')!.textContent = prompt
    const box = this.dialEl.querySelector<HTMLElement>('.dial-options')!
    box.innerHTML = options.map((o, i) => `<button type="button" class="dial-opt" data-id="${esc(o.id)}"><kbd>${i + 1}</kbd><span>${esc(o.label)}</span></button>`).join('')
    box.querySelectorAll<HTMLButtonElement>('.dial-opt').forEach(b => {
      b.onclick = e => {
        e.stopPropagation()
        this.dialPick?.(b.dataset.id!)
      }
    })
    this.setDialGold(goldText)
    this.dialEl.querySelector('.dial-hint')!.textContent = hint
    this.dialEl.classList.remove('hidden')
    document.body.classList.add('dial-open')
  }
  setDialGold(text: string): void {
    this.dialEl.querySelector('.dial-gold')!.textContent = text
  }
  /** Grey out the options while a call is ringing out. */
  setDialBusy(busy: boolean): void {
    this.dialEl.classList.toggle('busy', busy)
  }
  /** Pick the n-th (1-based) option, as if clicked. */
  pickDial(n: number): boolean {
    if (!this.dialOpen) return false
    const b = this.dialEl.querySelectorAll<HTMLButtonElement>('.dial-opt')[n - 1]
    if (!b) return false
    this.dialPick?.(b.dataset.id!)
    return true
  }
  hideDial(): void {
    this.dialEl.classList.add('hidden')
    this.dialEl.classList.remove('busy')
    document.body.classList.remove('dial-open')
    this.dialPick = null
  }
  get dialOpen(): boolean {
    return !this.dialEl.classList.contains('hidden')
  }
  /** The Elemental Sanctuary Ward status line (null hides it). */
  setWard(text: string | null, flash = false): void {
    this.wardHud.classList.toggle('hidden', !text)
    if (text) this.wardHud.querySelector('.ward-text')!.textContent = text
    if (flash) {
      this.wardHud.classList.remove('flash')
      void this.wardHud.offsetWidth
      this.wardHud.classList.add('flash')
    }
  }
  /** The rescue countdown (null hides it). */
  setCallHud(text: string | null): void {
    this.callHud.classList.toggle('hidden', !text)
    if (text) this.callHud.querySelector('.call-text')!.textContent = text
  }
  /** Headlights sweep across the screen (through the church windows). */
  headlightSweep(seconds: number): void {
    const token = ++this.headlightToken
    this.headlightEl.style.setProperty('--sweep', `${seconds}s`)
    this.headlightEl.classList.remove('hidden', 'run')
    void this.headlightEl.offsetWidth
    this.headlightEl.classList.add('run')
    setTimeout(() => {
      if (token === this.headlightToken) this.headlightEl.classList.add('hidden')
    }, seconds * 1000 + 800)
  }
  /** Snap everything Phase 4 shows back to normal (retry). */
  resetChurchUi(): void {
    this.hideDial()
    this.setWard(null)
    this.setCallHud(null)
    this.headlightToken++
    this.headlightEl.classList.add('hidden')
    this.headlightEl.classList.remove('run')
  }

  // ---- Phase 5: glitch warnings and settings ---------------------------------------------------
  /** A brief Creepster glitch/shake burst on a warning element (threat banner, toasts, the grave). */
  glitchBurst(el: HTMLElement = this.threatBanner, seconds: number = CONFIG.scares.warningGlitchSeconds): void {
    const token = ++this.bannerGlitchToken
    this.glitchBursts++
    el.classList.remove('glitch')
    void el.offsetWidth
    el.style.setProperty('--glitch-s', `${seconds}s`)
    el.classList.add('glitch')
    setTimeout(() => {
      if (token === this.bannerGlitchToken) el.classList.remove('glitch')
    }, seconds * 1000)
  }
  /**
   * The third grave: the screen tears, and the warning slams up in Creepster, shaking. It stays
   * over the fade to black until the ending card replaces it.
   */
  showGlitchWarning(text: string, seconds: number): void {
    const token = ++this.glitchToken
    const w = this.root.querySelector<HTMLElement>('#glitch-warning')!
    const fx = this.root.querySelector<HTMLElement>('#glitch-fx')!
    const t = w.querySelector<HTMLElement>('.gw-text')!
    t.textContent = text
    t.dataset.text = text
    w.classList.remove('hidden', 'in')
    fx.classList.remove('hidden')
    void w.offsetWidth
    w.classList.add('in')
    fx.classList.add('run')
    document.body.classList.add('glitching')
    this.glitchBursts++
    setTimeout(() => {
      if (token !== this.glitchToken) return
      fx.classList.add('hidden')
      fx.classList.remove('run')
      document.body.classList.remove('glitching')
    }, Math.min(seconds, 1.4) * 1000)
  }
  hideGlitchWarning(): void {
    this.glitchToken++
    const w = this.root.querySelector<HTMLElement>('#glitch-warning')!
    const fx = this.root.querySelector<HTMLElement>('#glitch-fx')!
    w.classList.add('hidden')
    w.classList.remove('in')
    fx.classList.add('hidden')
    fx.classList.remove('run')
    document.body.classList.remove('glitching')
  }
  get glitchWarningVisible(): boolean {
    return !this.root.querySelector('#glitch-warning')!.classList.contains('hidden')
  }
  get glitchWarningText(): string {
    return this.root.querySelector('#glitch-warning .gw-text')!.textContent ?? ''
  }

  /** Wire the settings panel inside the pause overlay. Called once by the game. */
  bindSettings(state: SettingsState, h: { volume(v: number): void; sensitivity(v: number): void; quality(q: Quality): void }): void {
    this.settingsHandlers = h
    const vol = this.pause.querySelector<HTMLInputElement>('#set-volume')!
    const sens = this.pause.querySelector<HTMLInputElement>('#set-sensitivity')!
    vol.addEventListener('input', () => this.settingsHandlers?.volume(Number(vol.value) / 100))
    sens.addEventListener('input', () => this.settingsHandlers?.sensitivity(Number(sens.value) / 100))
    for (const b of Array.from(this.pause.querySelectorAll<HTMLButtonElement>('#set-quality button'))) {
      b.addEventListener('click', () => this.settingsHandlers?.quality(b.dataset.quality as Quality))
    }
    // keys typed into the sliders must not reach the game
    this.pause.querySelector('#settings')!.addEventListener('keydown', e => {
      const k = (e as KeyboardEvent).key
      if (k !== 'Escape' && k !== 'Enter') e.stopPropagation()
    })
    this.showSettings(state)
  }
  /** Reflect the current settings in the panel. */
  showSettings(s: SettingsState): void {
    const vol = this.pause.querySelector<HTMLInputElement>('#set-volume')!
    const sens = this.pause.querySelector<HTMLInputElement>('#set-sensitivity')!
    vol.value = String(Math.round(s.masterVolume * 100))
    sens.value = String(Math.round(s.sensitivity * 100))
    this.pause.querySelector('#set-volume-out')!.textContent = `${Math.round(s.masterVolume * 100)}%`
    this.pause.querySelector('#set-sensitivity-out')!.textContent = `${s.sensitivity.toFixed(2)}x`
    for (const b of Array.from(this.pause.querySelectorAll<HTMLButtonElement>('#set-quality button'))) {
      const on = b.dataset.quality === s.quality
      b.classList.toggle('on', on)
      b.setAttribute('aria-checked', String(on))
    }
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
  // ---- Phase 6: survivor selection, the bus-stop cutscene, the survivor's voice --------------
  /** Set by the game: the ending card's "Change survivor" button. */
  onChangeSurvivor: (() => void) | null = null
  private svKeys: ((e: KeyboardEvent) => void) | null = null
  private svHandlers: { highlight(g: Gender): void; choose(g: Gender): void } | null = null
  private voiceToken = 0
  /** How many voice subtitles were shown (debug / walkthroughs). */
  voiceLines = 0
  private get svEl(): HTMLElement {
    return this.root.querySelector<HTMLElement>('#survivor')!
  }
  private get csEl(): HTMLElement {
    return this.root.querySelector<HTMLElement>('#cutscene')!
  }
  /** MALE on the left, FEMALE on the right; arrows / A-D move, Enter / Space / E / click confirm. */
  showSurvivorSelect(highlight: Gender, h: { highlight(g: Gender): void; choose(g: Gender): void }): void {
    this.hideSurvivorSelect()
    const el = this.svEl
    this.svHandlers = h
    el.classList.remove('hidden', 'leaving')
    this.setSurvivorHighlight(highlight)
    const armedAt = performance.now() + 350
    for (const b of Array.from(el.querySelectorAll<HTMLButtonElement>('.sv-card'))) {
      const g = b.dataset.gender as Gender
      b.disabled = false
      b.onclick = e => {
        e.stopPropagation()
        if (performance.now() < armedAt) return
        this.svHandlers?.choose(g)
      }
      b.onpointerenter = () => this.svHandlers?.highlight(g)
      b.onfocus = () => this.svHandlers?.highlight(g)
    }
    this.svKeys = (e: KeyboardEvent) => {
      if (e.repeat || !this.svHandlers) return
      const cur = (el.querySelector<HTMLElement>('.sv-card.active')?.dataset.gender as Gender) ?? highlight
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.svHandlers.highlight('male')
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') this.svHandlers.highlight('female')
      else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE') {
        if (performance.now() < armedAt) return
        e.preventDefault()
        this.svHandlers.choose(cur)
      } else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', this.svKeys, true)
    el.querySelector<HTMLButtonElement>(`.sv-card[data-gender="${highlight}"]`)?.focus({ preventScroll: true })
  }
  setSurvivorHighlight(g: Gender): void {
    for (const b of Array.from(this.svEl.querySelectorAll<HTMLButtonElement>('.sv-card'))) {
      const on = b.dataset.gender === g
      b.classList.toggle('active', on)
      b.setAttribute('aria-checked', String(on))
    }
  }
  /** Fade the selection away (the chosen card stays lit for a moment). */
  hideSurvivorSelect(): void {
    if (this.svKeys) window.removeEventListener('keydown', this.svKeys, true)
    this.svKeys = null
    this.svHandlers = null
    const el = this.svEl
    if (el.classList.contains('hidden')) return
    for (const b of Array.from(el.querySelectorAll<HTMLButtonElement>('.sv-card'))) b.disabled = true
    el.classList.add('leaving')
    setTimeout(() => {
      if (!this.svHandlers) el.classList.add('hidden')
    }, 500)
  }
  get survivorVisible(): boolean {
    return !this.svEl.classList.contains('hidden') && !this.svEl.classList.contains('leaving')
  }
  get survivorHighlight(): Gender | null {
    return (this.svEl.querySelector<HTMLElement>('.sv-card.active')?.dataset.gender as Gender) ?? null
  }
  showCutscene(): void {
    const el = this.csEl
    el.classList.remove('hidden')
    el.classList.add('in')
    el.dataset.beat = ''
    this.setCutsceneCaption('')
    this.setCutsceneSignal(4, false)
    this.setCutscenePhone(false)
    this.setCutsceneGlare(0)
    this.setCutsceneBlack(false)
    this.setCutsceneHint(STORY.busStop.skipHint, false)
  }
  setCutsceneBeat(beat: string): void {
    this.csEl.dataset.beat = beat
  }
  setCutsceneCaption(text: string): void {
    const c = this.csEl.querySelector<HTMLElement>('.cs-caption')!
    if (c.textContent === text) return
    c.classList.remove('show')
    c.textContent = text
    if (text) {
      void c.offsetWidth
      c.classList.add('show')
    }
  }
  setCutsceneSignal(bars: number, noService: boolean): void {
    const bs = this.csEl.querySelectorAll<HTMLElement>('.cs-bars i')
    bs.forEach((b, i) => b.classList.toggle('on', i < bars))
    this.csEl.querySelector('.cs-phone')!.classList.toggle('dead', noService)
  }
  setCutscenePhone(on: boolean): void {
    this.csEl.querySelector('.cs-phone')!.classList.toggle('show', on)
  }
  setCutsceneGlare(k: number): void {
    this.csEl.style.setProperty('--glare', k.toFixed(3))
  }
  setCutsceneBlack(on: boolean): void {
    this.csEl.classList.toggle('black', on)
  }
  setCutsceneHint(text: string, ff: boolean): void {
    const h = this.csEl.querySelector<HTMLElement>('.cs-hint')!
    h.textContent = text
    h.classList.toggle('ff', ff)
  }
  hideCutscene(): void {
    const el = this.csEl
    el.classList.add('hidden')
    el.classList.remove('in', 'black')
    el.dataset.beat = ''
    this.setCutsceneGlare(0)
  }
  get cutsceneVisible(): boolean {
    return !this.csEl.classList.contains('hidden')
  }
  get cutsceneCaption(): string {
    return this.csEl.querySelector('.cs-caption')!.textContent ?? ''
  }
  /**
   * The survivor's own words in Special Elite, above the story subtitles: a red, shaken flash for a
   * pain cue; a slow, trembling line for a panic line.
   */
  voiceLine(text: string, kind: 'pain' | 'panic', seconds: number): void {
    const el = this.root.querySelector<HTMLElement>('#voice-sub')!
    const token = ++this.voiceToken
    el.textContent = text
    el.className = ''
    void el.offsetWidth
    el.classList.add('show', kind)
    this.voiceLines++
    setTimeout(() => {
      if (token === this.voiceToken) el.classList.remove('show')
    }, seconds * 1000)
  }
  get voiceLineText(): string {
    const el = this.root.querySelector<HTMLElement>('#voice-sub')!
    return el.classList.contains('show') ? (el.textContent ?? '') : ''
  }
  get voiceLineKind(): string {
    const el = this.root.querySelector<HTMLElement>('#voice-sub')!
    return el.classList.contains('pain') ? 'pain' : el.classList.contains('panic') ? 'panic' : ''
  }
  clearVoiceLine(): void {
    this.voiceToken++
    const el = this.root.querySelector<HTMLElement>('#voice-sub')!
    el.className = ''
    el.textContent = ''
  }
  /** A brief red edge on a pain cue. */
  painFlash(): void {
    const v = this.root.querySelector<HTMLElement>('#vignette')!
    v.classList.remove('pain')
    void v.offsetWidth
    v.classList.add('pain')
    setTimeout(() => v.classList.remove('pain'), 600)
  }

}
