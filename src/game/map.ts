import { CONFIG } from '../config/config'
import { STORY } from '../config/story'
import { UI_TEXT } from '../config/ui-text'
import { lerp, worldToPct } from '../core/util'

const MAP_URL = './assets/hollowmere-map.webp'

/**
 * The M screen: the uploaded map image (or, if it cannot load, a parchment drawn from CONFIG) with a
 * pulsing red "you are here" dot driven by the live player position. The world keeps running
 * underneath; the overlay never pauses anything.
 */
export class MapScreen {
  readonly el: HTMLDivElement
  private readonly marker: HTMLDivElement
  private readonly cone: HTMLDivElement
  private readonly frame: HTMLDivElement
  private shownX = 0
  private shownY = 0
  private shownYaw = 0
  private first = true
  private openFlag = false
  usingFallback = false

  constructor(root: HTMLElement) {
    this.el = document.createElement('div')
    this.el.id = 'map-screen'
    this.el.className = 'overlay hidden'
    this.el.innerHTML = `
      <div class="map-title">${UI_TEXT.mapTitle}</div>
      <div class="map-frame">
        <img class="map-img" alt="Map of Hollowmere" draggable="false" />
        <div class="map-marker"><div class="map-cone"></div><div class="map-pulse"></div><div class="map-dot"></div><div class="map-label">${UI_TEXT.mapMarkerLabel}</div></div>
      </div>
      <div class="map-hint">${UI_TEXT.mapClose} — M</div>`
    root.appendChild(this.el)
    this.frame = this.el.querySelector('.map-frame')!
    this.marker = this.el.querySelector('.map-marker')!
    this.cone = this.el.querySelector('.map-cone')!
    const img = this.el.querySelector<HTMLImageElement>('.map-img')!
    img.addEventListener('error', () => this.useFallback(img))
    img.src = MAP_URL
    this.el.addEventListener('click', () => this.close())
  }

  get isOpen(): boolean {
    return this.openFlag
  }

  open(): void {
    this.openFlag = true
    this.first = true
    this.el.classList.remove('hidden')
  }

  close(): void {
    this.openFlag = false
    this.el.classList.add('hidden')
  }

  toggle(): void {
    if (this.openFlag) this.close()
    else this.open()
  }

  /** Called every frame (even while closed it is cheap: it returns early). */
  update(dt: number, x: number, z: number, yaw: number): void {
    if (!this.openFlag) return
    const p = worldToPct(x, z)
    if (this.first) {
      this.shownX = p.xPct
      this.shownY = p.yPct
      this.shownYaw = yaw
      this.first = false
    }
    const k = 1 - Math.exp(-12 * dt)
    this.shownX = lerp(this.shownX, p.xPct, k)
    this.shownY = lerp(this.shownY, p.yPct, k)
    let dy = yaw - this.shownYaw
    dy = Math.atan2(Math.sin(dy), Math.cos(dy))
    this.shownYaw += dy * k
    this.marker.style.left = `${this.shownX}%`
    this.marker.style.top = `${this.shownY}%`
    // yaw 0 faces north (up the map); positive yaw turns left (counter-clockwise)
    this.cone.style.transform = `translate(-50%, -100%) rotate(${(-this.shownYaw * 180) / Math.PI}deg)`
  }

  /** Current marker position on the map in percent, for tests and the tuning panel. */
  get markerPct(): { xPct: number; yPct: number } {
    return { xPct: this.shownX, yPct: this.shownY }
  }

  private useFallback(img: HTMLImageElement): void {
    this.usingFallback = true
    const c = drawParchment(1456, 819)
    img.src = c.toDataURL('image/png')
    this.frame.classList.add('fallback')
  }
}

/** A hand-drawn parchment map built from CONFIG, used only if the uploaded image fails to load. */
export function drawParchment(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.7)
  grad.addColorStop(0, '#cdb88a')
  grad.addColorStop(1, '#8a7348')
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(70,50,20,${Math.random() * 0.05})`
    g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 18, 1 + Math.random() * 3)
  }
  const px = (xp: number) => (xp / 100) * w
  const py = (yp: number) => (yp / 100) * h
  const line = (pts: readonly (readonly number[])[], style: string, width: number, dash: number[] = []) => {
    g.beginPath()
    g.setLineDash(dash)
    pts.forEach((p, i) => (i ? g.lineTo(px(p[0]!), py(p[1]!)) : g.moveTo(px(p[0]!), py(p[1]!))))
    g.strokeStyle = style
    g.lineWidth = width
    g.lineJoin = 'round'
    g.stroke()
    g.setLineDash([])
  }
  const T = CONFIG.terrain
  line(T.riverPct, 'rgba(60,85,100,0.85)', 16)
  line(T.channelPct, 'rgba(60,85,100,0.85)', 12)
  const L = T.lake
  g.fillStyle = 'rgba(60,85,100,0.85)'
  g.beginPath()
  const lp = worldToPct(L.cx, L.cz)
  g.ellipse(px(lp.xPct), py(lp.yPct), (L.rx / CONFIG.world.width) * w, (L.rz / CONFIG.world.depth) * h, 0, 0, Math.PI * 2)
  g.fill()
  for (const pts of Object.values(T.pathsPct)) line(pts, 'rgba(90,60,30,0.7)', 4, [10, 7])
  g.font = '26px "Special Elite", serif'
  g.textAlign = 'center'
  const places: Array<[keyof typeof CONFIG.landmarks, number]> = [['lake', 1], ['bridge', 2], ['fountain', 3], ['hauntedHouse', 4], ['graveyard', 5], ['church', 6]]
  for (const [key, id] of places) {
    const lm = CONFIG.landmarks[key]
    const mark = STORY.mapMarks.find(m => m.id === id)
    g.fillStyle = '#3a2410'
    g.beginPath()
    g.arc(px(lm.xPct), py(lm.yPct), 7, 0, Math.PI * 2)
    g.fill()
    g.fillText(mark?.place ?? key, px(lm.xPct), py(lm.yPct) - 16)
  }
  g.fillStyle = 'rgba(40,25,10,0.7)'
  g.font = '18px "Special Elite", serif'
  g.textAlign = 'right'
  g.fillText(UI_TEXT.mapFallbackHint, w - 30, h - 24)
  g.strokeStyle = 'rgba(60,40,15,0.6)'
  g.lineWidth = 6
  g.strokeRect(14, 14, w - 28, h - 28)
  return c
}
