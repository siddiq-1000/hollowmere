import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import { fbm, lerp, mulberry32, smoothstep } from '../../core/util'
import { heightAt, pathMask, plazaMask } from './terrain'
import { makeGlowTexture, makeGroundDetailTexture } from './textures'

const T = CONFIG.terrain
const LC = CONFIG.lighting

const GRASS_A = new THREE.Color(0x1d2a22)
const GRASS_B = new THREE.Color(0x2a3626)
const DEAD = new THREE.Color(0x3a3a2a)
const MUD = new THREE.Color(0x2b261d)
const GRAVEL = new THREE.Color(0x4b463d)
const STONE = new THREE.Color(0x3d3f44)

/** The ground: one vertex-coloured mesh covering the world plus the forest margin. */
export function buildTerrainMesh(): THREE.Mesh {
  const hx = CONFIG.world.width / 2 + T.margin
  const hz = CONFIG.world.depth / 2 + T.margin
  const nx = Math.round((hx * 2) / T.cell)
  const nz = Math.round((hz * 2) / T.cell)
  const count = (nx + 1) * (nz + 1)
  const pos = new Float32Array(count * 3)
  const col = new Float32Array(count * 3)
  const uv = new Float32Array(count * 2)
  const c = new THREE.Color()
  let k = 0
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = -hx + (i / nx) * hx * 2
      const z = -hz + (j / nz) * hz * 2
      const h = heightAt(x, z)
      pos[k * 3] = x
      pos[k * 3 + 1] = h
      pos[k * 3 + 2] = z
      uv[k * 2] = x / 5
      uv[k * 2 + 1] = z / 5
      const n = fbm(x * 0.09, z * 0.09, 17, 3)
      const dead = smoothstep(0.5, 0.7, fbm(x * 0.05 + 40, z * 0.05, 23, 2))
      c.copy(GRASS_A).lerp(GRASS_B, n).lerp(DEAD, dead * 0.5)
      const mud = 1 - smoothstep(-0.05, 0.28, h)
      c.lerp(MUD, mud)
      c.lerp(GRAVEL, pathMask(x, z) * 0.95)
      c.lerp(STONE, plazaMask(x, z))
      const f = 0.86 + 0.28 * fbm(x * 0.4, z * 0.4, 3, 2)
      col[k * 3] = c.r * f
      col[k * 3 + 1] = c.g * f
      col[k * 3 + 2] = c.b * f
      k++
    }
  }
  const idx = new Uint32Array(nx * nz * 6)
  let q = 0
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i
      const b = a + 1
      const d = a + nx + 1
      const e = d + 1
      idx[q++] = a
      idx[q++] = d
      idx[q++] = b
      idx[q++] = b
      idx[q++] = d
      idx[q++] = e
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  const detail = makeGroundDetailTexture()
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 1, metalness: 0 }))
  mesh.receiveShadow = true
  mesh.name = 'terrain'
  return mesh
}

/** Dark water at y = 0 with gently shifting normals so the moon and flashlight glint on it. */
export function buildWater(clock: { value: number }): THREE.Mesh {
  const hx = CONFIG.world.width / 2 + T.margin
  const hz = CONFIG.world.depth / 2 + T.margin
  const mat = new THREE.MeshStandardMaterial({ color: 0x08141c, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.93 })
  mat.onBeforeCompile = shader => {
    shader.uniforms.uTime = clock
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vWorld;')
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        vec2 wp = vWorld.xz;
        float w1 = sin(wp.x * 1.7 + uTime * 0.9) + sin(wp.y * 2.1 - uTime * 0.7);
        float w2 = sin((wp.x + wp.y) * 3.3 + uTime * 1.6) * 0.5;
        float w3 = cos(wp.x * 0.7 - wp.y * 1.1 + uTime * 0.4);
        vec3 wob = vec3(w1 * 0.035 + w2 * 0.03, 0.0, (w3 + w2) * 0.035);
        normal = normalize(normal + (mat3(viewMatrix) * wob));`,
      )
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2), mat)
  mesh.position.y = T.waterLevel
  mesh.receiveShadow = true
  mesh.renderOrder = 1
  mesh.name = 'water'
  return mesh
}

/** Black night sky: gradient dome, stars and a pale moon, all centred on the camera. */
export function buildSky() {
  const group = new THREE.Group()
  group.name = 'sky'
  const fogCol = new THREE.Color(LC.fogColor)

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(110, 24, 14),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }),
  )
  const dpos = dome.geometry.getAttribute('position')
  const dcol = new Float32Array(dpos.count * 3)
  const top = new THREE.Color(0x010206)
  const mid = new THREE.Color(0x0a1220)
  const c = new THREE.Color()
  for (let i = 0; i < dpos.count; i++) {
    const h = dpos.getY(i) / 110
    if (h < 0) c.copy(fogCol)
    else c.copy(fogCol).lerp(mid, smoothstep(0, 0.2, h)).lerp(top, smoothstep(0.15, 0.85, h))
    dcol[i * 3] = c.r
    dcol[i * 3 + 1] = c.g
    dcol[i * 3 + 2] = c.b
  }
  dome.geometry.setAttribute('color', new THREE.BufferAttribute(dcol, 3))
  dome.renderOrder = -10
  group.add(dome)

  // stars on the upper hemisphere
  const rnd = mulberry32(99)
  const sp = new Float32Array(LC.starCount * 3)
  const sc = new Float32Array(LC.starCount * 3)
  for (let i = 0; i < LC.starCount; i++) {
    const u = rnd()
    const v = Math.acos(lerp(0.06, 1, u)) // keep above the horizon
    const a = rnd() * Math.PI * 2
    const r = 104
    sp[i * 3] = Math.sin(v) * Math.cos(a) * r
    sp[i * 3 + 1] = Math.cos(v) * r
    sp[i * 3 + 2] = Math.sin(v) * Math.sin(a) * r
    const b = 0.35 + rnd() * 0.65
    sc[i * 3] = b * 0.85
    sc[i * 3 + 1] = b * 0.9
    sc[i * 3 + 2] = b
  }
  const sg = new THREE.BufferGeometry()
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3))
  sg.setAttribute('color', new THREE.BufferAttribute(sc, 3))
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false, transparent: true }))
  stars.renderOrder = -9
  group.add(stars)

  // moon: disc plus a soft halo
  const moonDir = new THREE.Vector3(-0.55, 0.52, -0.66).normalize()
  const moon = new THREE.Mesh(new THREE.CircleGeometry(4.2, 28), new THREE.MeshBasicMaterial({ color: 0xcfd8ee, fog: false, depthWrite: false }))
  moon.position.copy(moonDir).multiplyScalar(98)
  moon.lookAt(0, 0, 0)
  moon.renderOrder = -8
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTexture(), color: 0x7e93c8, fog: false, depthWrite: false, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending }))
  halo.scale.setScalar(42)
  halo.position.copy(moon.position).multiplyScalar(0.99)
  halo.renderOrder = -8
  group.add(moon, halo)

  return {
    group,
    moonDir,
    follow(p: THREE.Vector3) {
      group.position.copy(p)
    },
  }
}
