import * as THREE from 'three'
import { mulberry32 } from '../../core/util'

/** All textures are painted on a canvas at start-up: no image files. */

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  return [c, c.getContext('2d')!]
}

function finish(c: HTMLCanvasElement, repeat = true, colour = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c)
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  if (colour) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  return t
}

/** Irregular cobblestones with dark mortar. Tiles seamlessly. */
export function makeCobbleTexture(size = 512): THREE.CanvasTexture {
  const [c, g] = canvas(size)
  const r = mulberry32(77)
  g.fillStyle = '#17181b'
  g.fillRect(0, 0, size, size)
  const cells = 9
  const step = size / cells
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const cx = i * step + step / 2 + (r() - 0.5) * step * 0.35
      const cy = j * step + step / 2 + (r() - 0.5) * step * 0.35
      const w = step * (0.72 + r() * 0.18)
      const h = step * (0.66 + r() * 0.2)
      const v = 70 + r() * 55
      const rot = r() * Math.PI
      const edge = 0.05 + r() * 0.07
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          g.fillStyle = `rgb(${v * 0.98},${v},${v * 1.06})`
          g.beginPath()
          g.ellipse(cx + ox, cy + oy, w / 2, h / 2, rot, 0, Math.PI * 2)
          g.fill()
          g.strokeStyle = `rgba(190,195,205,${edge})`
          g.lineWidth = 1.5
          g.stroke()
        }
      }
    }
  }
  // grime
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? '10,14,10' : '60,64,58'},${r() * 0.12})`
    g.fillRect(r() * size, r() * size, 2 + r() * 6, 2 + r() * 6)
  }
  return finish(c)
}

/** Mottled neutral detail that multiplies over the vertex-coloured terrain. */
export function makeGroundDetailTexture(size = 256): THREE.CanvasTexture {
  const [c, g] = canvas(size)
  const r = mulberry32(5)
  g.fillStyle = '#c8c8c8'
  g.fillRect(0, 0, size, size)
  for (let i = 0; i < 5200; i++) {
    const v = 150 + r() * 105
    g.fillStyle = `rgba(${v},${v},${v},${0.22 + r() * 0.3})`
    const s = 1 + r() * 3.4
    g.fillRect(r() * size, r() * size, s, s * (0.5 + r() * 2.2))
  }
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(70,70,70,${0.05 + r() * 0.07})`
    g.beginPath()
    g.arc(r() * size, r() * size, 4 + r() * 16, 0, Math.PI * 2)
    g.fill()
  }
  return finish(c)
}

/** Soft round puff for mist particles. */
export function makeSoftSprite(size = 128): THREE.CanvasTexture {
  const [c, g] = canvas(size)
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(255,255,255,0.9)')
  grad.addColorStop(0.45, 'rgba(255,255,255,0.32)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return finish(c, false, false)
}

/** Thin ring for water ripples. */
export function makeRippleTexture(size = 128): THREE.CanvasTexture {
  const [c, g] = canvas(size)
  const grad = g.createRadialGradient(size / 2, size / 2, size * 0.25, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(255,255,255,0)')
  grad.addColorStop(0.7, 'rgba(255,255,255,0.7)')
  grad.addColorStop(0.82, 'rgba(255,255,255,0.15)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return finish(c, false, false)
}

/** Radial glow used for the moon halo and lantern flares. */
export function makeGlowTexture(size = 256): THREE.CanvasTexture {
  const [c, g] = canvas(size)
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.12, 'rgba(255,255,255,0.55)')
  grad.addColorStop(0.4, 'rgba(255,255,255,0.12)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return finish(c, false, false)
}
