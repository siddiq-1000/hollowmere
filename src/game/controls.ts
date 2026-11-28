import { CONFIG } from '../config/config'
import { UI_TEXT } from '../config/ui-text'
import { clamp } from '../core/util'
import type { MoveIntent } from './player'

export type InputMethod = 'keyboard' | 'gamepad' | 'touch'

/** Everything the game needs from the player's hands in one frame. */
export type FrameInput = {
  move: MoveIntent
  /** Radians to add to yaw / pitch this frame (positive pitch looks up). */
  lookYaw: number
  lookPitch: number
  flashlight: boolean
  interact: boolean
  map: boolean
  pause: boolean
  /** 1..5 if an elemental slot key / tap was pressed this frame, else 0. */
  coinSlot: number
  /** Any key, click or tap this frame (skips the prologue, closes overlays). */
  anyPress: boolean
  /** Space / Enter / click / tap specifically (used to skip the prologue). */
  skip: boolean
  method: InputMethod
}

const P = CONFIG.player

/**
 * Keyboard + mouse (pointer lock), gamepad and touch, all live at once. Edge-triggered actions are
 * latched between frames and handed out by `poll`, so a quick tap is never missed.
 */
export class Controls {
  private readonly keys = new Set<string>()
  private latched = { flashlight: false, interact: false, map: false, pause: false, coinSlot: 0, anyPress: false, skip: false }
  private lookX = 0
  private lookY = 0
  private dragging = false
  private lastMethod: InputMethod = 'keyboard'
  sensitivityScale = 1
  /** Disabled while a cutscene or overlay owns the screen: movement and look are zeroed. */
  enabled = true

  // gamepad edge detection
  private padPrev: boolean[] = []

  // touch
  private touchRoot: HTMLElement | null = null
  private stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 }
  private lookTouch = { id: -1, x: 0, y: 0 }
  private touchRun = false
  private knob: HTMLElement | null = null
  private base: HTMLElement | null = null
  touchActive = false

  constructor(private readonly canvas: HTMLCanvasElement, private readonly uiRoot: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.releaseAll)
    document.addEventListener('mousemove', this.onMouseMove)
    canvas.addEventListener('mousedown', this.onMouseDown)
    window.addEventListener('mouseup', this.onMouseUp)
    window.addEventListener('touchstart', this.detectTouch, { passive: true, once: true })
    if (window.matchMedia?.('(pointer: coarse)').matches) this.enableTouch()
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas
  }

  lockPointer(): void {
    if (this.touchActive || this.pointerLocked) return
    try {
      const r = this.canvas.requestPointerLock?.() as Promise<void> | undefined
      r?.catch?.(() => {})
    } catch {
      /* pointer lock can be refused inside sandboxed frames; drag-to-look still works */
    }
  }

  unlockPointer(): void {
    if (this.pointerLocked) document.exitPointerLock?.()
  }

  // ---- keyboard / mouse ---------------------------------------------------------------------

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const code = e.code
    if (code.startsWith('Arrow') || code === 'Space' || code === 'Tab') e.preventDefault()
    this.lastMethod = 'keyboard'
    if (!e.repeat) {
      this.latched.anyPress = true
      if (code === 'Space' || code === 'Enter') this.latched.skip = true
      if (code === 'KeyF') this.latched.flashlight = true
      else if (code === 'KeyE') this.latched.interact = true
      else if (code === 'KeyM') this.latched.map = true
      else if (code === 'Escape' || code === 'KeyP') this.latched.pause = true
      else if (code >= 'Digit1' && code <= 'Digit5') this.latched.coinSlot = Number(code.slice(5))
      else if (code >= 'Numpad1' && code <= 'Numpad5') this.latched.coinSlot = Number(code.slice(6))
    }
    this.keys.add(code)
  }

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code)
  }

  private readonly releaseAll = (): void => {
    this.keys.clear()
    this.dragging = false
    this.touchRun = false
  }

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.pointerLocked || this.dragging) {
      this.lookX += e.movementX
      this.lookY += e.movementY
      this.lastMethod = 'keyboard'
    }
  }

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return
    this.latched.anyPress = true
    this.latched.skip = true
    this.dragging = true
  }

  private readonly onMouseUp = (): void => {
    this.dragging = false
  }

  // ---- touch --------------------------------------------------------------------------------

  private readonly detectTouch = (): void => this.enableTouch()

  private enableTouch(): void {
    if (this.touchActive) return
    this.touchActive = true
    document.body.classList.add('touch')
    const root = document.createElement('div')
    root.id = 'touch'
    root.innerHTML = `
      <div class="stick-base" hidden><div class="stick-knob"></div></div>
      <div class="touch-buttons">
        <button data-act="run" type="button">${UI_TEXT.touchButtons.run}</button>
        <button data-act="flash" type="button">${UI_TEXT.touchButtons.flash}</button>
        <button data-act="interact" type="button">${UI_TEXT.touchButtons.interact}</button>
        <button data-act="map" type="button">${UI_TEXT.touchButtons.map}</button>
      </div>`
    this.uiRoot.appendChild(root)
    this.touchRoot = root
    this.base = root.querySelector('.stick-base')
    this.knob = root.querySelector('.stick-knob')

    const layer = this.canvas
    const handle = (e: TouchEvent, phase: 'start' | 'move' | 'end') => {
      this.lastMethod = 'touch'
      for (const t of Array.from(e.changedTouches)) {
        const left = t.clientX < window.innerWidth * 0.5
        if (phase === 'start') {
          this.latched.anyPress = true
          this.latched.skip = true
          if (left && this.stick.id < 0) {
            this.stick = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: 0, y: 0 }
            if (this.base) {
              this.base.hidden = false
              this.base.style.left = `${t.clientX}px`
              this.base.style.top = `${t.clientY}px`
            }
          } else if (!left && this.lookTouch.id < 0) {
            this.lookTouch = { id: t.identifier, x: t.clientX, y: t.clientY }
          }
        } else if (phase === 'move') {
          if (t.identifier === this.stick.id) {
            const dx = t.clientX - this.stick.ox
            const dy = t.clientY - this.stick.oy
            const radius = 56
            const d = Math.hypot(dx, dy)
            const k = d > radius ? radius / d : 1
            this.stick.x = (dx * k) / radius
            this.stick.y = (dy * k) / radius
            if (this.knob) this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`
          } else if (t.identifier === this.lookTouch.id) {
            this.lookX += (t.clientX - this.lookTouch.x) * (P.touchLookSensitivity / P.mouseSensitivity)
            this.lookY += (t.clientY - this.lookTouch.y) * (P.touchLookSensitivity / P.mouseSensitivity)
            this.lookTouch.x = t.clientX
            this.lookTouch.y = t.clientY
          }
        } else {
          if (t.identifier === this.stick.id) {
            this.stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 }
            if (this.base) this.base.hidden = true
            if (this.knob) this.knob.style.transform = ''
          } else if (t.identifier === this.lookTouch.id) {
            this.lookTouch.id = -1
          }
        }
      }
    }
    layer.addEventListener('touchstart', e => (e.preventDefault(), handle(e, 'start')), { passive: false })
    layer.addEventListener('touchmove', e => (e.preventDefault(), handle(e, 'move')), { passive: false })
    layer.addEventListener('touchend', e => handle(e, 'end'))
    layer.addEventListener('touchcancel', e => handle(e, 'end'))

    root.querySelectorAll<HTMLButtonElement>('button').forEach(btn => {
      const act = btn.dataset.act!
      const down = (e: Event) => {
        e.preventDefault()
        e.stopPropagation()
        this.lastMethod = 'touch'
        this.latched.anyPress = true
        if (act === 'run') this.touchRun = true
        else if (act === 'flash') this.latched.flashlight = true
        else if (act === 'interact') this.latched.interact = true
        else if (act === 'map') this.latched.map = true
        btn.classList.add('down')
      }
      const up = (e: Event) => {
        e.preventDefault()
        if (act === 'run') this.touchRun = false
        btn.classList.remove('down')
      }
      btn.addEventListener('pointerdown', down)
      btn.addEventListener('pointerup', up)
      btn.addEventListener('pointercancel', up)
      btn.addEventListener('pointerleave', up)
    })
  }

  setTouchVisible(visible: boolean): void {
    if (this.touchRoot) this.touchRoot.style.display = visible ? '' : 'none'
  }

  // ---- gamepad ------------------------------------------------------------------------------

  private readGamepad(): { mx: number; my: number; lx: number; ly: number; run: boolean; pressed: boolean[] } | null {
    const pads = navigator.getGamepads?.() ?? []
    const pad = Array.from(pads).find(p => p && p.connected)
    if (!pad) {
      this.padPrev = []
      return null
    }
    const dz = P.gamepadDeadzone
    const dead = (v: number) => (Math.abs(v) < dz ? 0 : (Math.sign(v) * (Math.abs(v) - dz)) / (1 - dz))
    const btn = (i: number) => !!pad.buttons[i]?.pressed
    const dpadX = (btn(15) ? 1 : 0) - (btn(14) ? 1 : 0)
    const dpadY = (btn(12) ? 1 : 0) - (btn(13) ? 1 : 0)
    const pressed = pad.buttons.map(b => b.pressed)
    const rt = (pad.buttons[7]?.value ?? 0) > 0.3 || (pad.buttons[6]?.value ?? 0) > 0.3 || btn(10)
    return {
      mx: clamp(dead(pad.axes[0] ?? 0) + dpadX, -1, 1),
      my: clamp(-dead(pad.axes[1] ?? 0) + dpadY, -1, 1),
      lx: dead(pad.axes[2] ?? 0),
      ly: dead(pad.axes[3] ?? 0),
      run: rt,
      pressed,
    }
  }

  // ---- per frame ----------------------------------------------------------------------------

  poll(dt: number): FrameInput {
    const k = this.keys
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0)
    let my = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0)
    let run = k.has('ShiftLeft') || k.has('ShiftRight')
    let lookYaw = -this.lookX * P.mouseSensitivity * this.sensitivityScale
    let lookPitch = -this.lookY * P.mouseSensitivity * this.sensitivityScale
    this.lookX = this.lookY = 0

    const l = this.latched
    let flashlight = l.flashlight
    let interact = l.interact
    let map = l.map
    let pause = l.pause
    let coinSlot = l.coinSlot
    const anyPress = l.anyPress
    const skip = l.skip
    this.latched = { flashlight: false, interact: false, map: false, pause: false, coinSlot: 0, anyPress: false, skip: false }

    const pad = this.readGamepad()
    if (pad) {
      const prev = this.padPrev
      const edge = (i: number) => !!pad.pressed[i] && !prev[i]
      if (Math.abs(pad.mx) + Math.abs(pad.my) > 0.05 || Math.abs(pad.lx) + Math.abs(pad.ly) > 0.05 || pad.pressed.some(Boolean)) this.lastMethod = 'gamepad'
      mx += pad.mx
      my += pad.my
      run = run || pad.run
      lookYaw -= pad.lx * P.gamepadLookSpeed * dt * this.sensitivityScale
      lookPitch -= pad.ly * P.gamepadLookSpeed * dt * this.sensitivityScale
      if (edge(2)) flashlight = true // X
      if (edge(0)) interact = true // A
      if (edge(3) || edge(8)) map = true // Y / Select
      if (edge(9)) pause = true // Start
      const anyPad = pad.pressed.some((p, i) => p && !prev[i])
      const skipPad = edge(0) || edge(9)
      this.padPrev = pad.pressed
      if (anyPad) this.latched.anyPress = true
      if (skipPad) this.latched.skip = true
    }

    if (this.stick.id >= 0) {
      mx += this.stick.x
      my -= this.stick.y
      run = run || Math.hypot(this.stick.x, this.stick.y) > 0.98
    }
    run = run || this.touchRun

    if (!this.enabled) {
      return { move: { moveX: 0, moveY: 0, run: false }, lookYaw: 0, lookPitch: 0, flashlight: false, interact: false, map, pause, coinSlot: 0, anyPress, skip, method: this.lastMethod }
    }
    return {
      move: { moveX: clamp(mx, -1, 1), moveY: clamp(my, -1, 1), run },
      lookYaw,
      lookPitch,
      flashlight,
      interact,
      map,
      pause,
      coinSlot,
      anyPress,
      skip,
      method: this.lastMethod,
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.releaseAll)
    document.removeEventListener('mousemove', this.onMouseMove)
    this.canvas.removeEventListener('mousedown', this.onMouseDown)
    window.removeEventListener('mouseup', this.onMouseUp)
    this.touchRoot?.remove()
  }
}
