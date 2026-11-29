import * as THREE from 'three'
import { CONFIG } from '../../config/config'
import { mulberry32 } from '../../core/util'
import { makeSoftSprite } from './textures'

const A = CONFIG.atmosphere

/**
 * Drifting mist puffs and falling leaves that live in a box around the camera and wrap as the
 * player walks, so a few hundred particles cover the whole village.
 */
export function buildAtmosphere(heightAt: (x: number, z: number) => number) {
  const rnd = mulberry32(31337)
  const group = new THREE.Group()
  group.name = 'atmosphere'

  // ---- mist: large soft sprites near the ground
  const mistPos = new Float32Array(A.mistCount * 3)
  const mistSeed = new Float32Array(A.mistCount)
  for (let i = 0; i < A.mistCount; i++) {
    mistPos[i * 3] = (rnd() - 0.5) * 2 * A.mistRadius
    mistPos[i * 3 + 1] = 0.4 + rnd() * 2.6
    mistPos[i * 3 + 2] = (rnd() - 0.5) * 2 * A.mistRadius
    mistSeed[i] = rnd() * 100
  }
  const mistGeo = new THREE.BufferGeometry()
  mistGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.mistCount * 3), 3))
  const mistMat = new THREE.PointsMaterial({
    map: makeSoftSprite(),
    color: 0x8fa3b8,
    size: 15,
    sizeAttenuation: true,
    transparent: true,
    opacity: A.mistOpacity,
    depthWrite: false,
  })
  const mist = new THREE.Points(mistGeo, mistMat)
  mist.frustumCulled = false
  group.add(mist)

  // ---- leaves: tiny two-sided quads tumbling down
  const leafGeo = new THREE.PlaneGeometry(0.16, 0.1)
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x4a3720, roughness: 1, side: THREE.DoubleSide })
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, A.leafCount)
  leaves.frustumCulled = false
  const leafData = Array.from({ length: A.leafCount }, () => ({
    x: (rnd() - 0.5) * 2 * A.leafRadius,
    y: rnd() * 9,
    z: (rnd() - 0.5) * 2 * A.leafRadius,
    spin: (rnd() - 0.5) * 6,
    drift: 0.5 + rnd() * 1.2,
    ph: rnd() * 6.28,
  }))
  const col = new THREE.Color()
  leafData.forEach((_, i) => leaves.setColorAt(i, col.setHSL(0.07 + rnd() * 0.05, 0.4, 0.14 + rnd() * 0.16)))
  group.add(leaves)

  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const wrap = (v: number, c: number, r: number) => {
    const d = v - c
    return d > r ? v - 2 * r : d < -r ? v + 2 * r : v
  }
  let gust = 0
  let inited = false
  // Phase 5: graphics quality thins the mist and leaves (0..1 of the configured counts)
  let mistN = A.mistCount
  let leafN = A.leafCount
  const tmpPos = new THREE.Vector3()
  const ONE = new THREE.Vector3(1, 1, 1)

  return {
    group,
    update(t: number, dt: number, cam: THREE.Vector3) {
      gust = 0.55 + 0.45 * Math.sin(t * 0.17) * Math.sin(t * 0.071 + 1.3)
      if (!inited) {
        inited = true
        for (let i = 0; i < A.mistCount; i++) {
          mistPos[i * 3] = mistPos[i * 3]! + cam.x
          mistPos[i * 3 + 2] = mistPos[i * 3 + 2]! + cam.z
        }
        for (const l of leafData) {
          l.x += cam.x
          l.z += cam.z
        }
      }
      // mist drifts east-south-east with the wind and wraps around the camera
      const pos = mistGeo.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < mistN; i++) {
        mistPos[i * 3] = wrap(mistPos[i * 3]! + dt * (0.55 + 0.4 * gust), cam.x, A.mistRadius)
        mistPos[i * 3 + 2] = wrap(mistPos[i * 3 + 2]! + dt * 0.18, cam.z, A.mistRadius)
        const wx = mistPos[i * 3]!
        const wz = mistPos[i * 3 + 2]!
        pos.setXYZ(i, wx, Math.max(0.3, heightAt(wx, wz)) + mistPos[i * 3 + 1]! + Math.sin(t * 0.3 + mistSeed[i]!) * 0.25, wz)
      }
      pos.needsUpdate = true

      for (let i = 0; i < leafN; i++) {
        const l = leafData[i]!
        l.y -= dt * A.leafFallSpeed * (0.7 + 0.5 * Math.sin(t * 1.1 + l.ph))
        l.x += dt * l.drift * (0.8 + gust * 1.4)
        l.z += dt * Math.sin(t * 0.7 + l.ph) * 0.5
        if (l.y < 0) l.y += 9
        l.x = wrap(l.x, cam.x, A.leafRadius)
        l.z = wrap(l.z, cam.z, A.leafRadius)
        const wx = l.x
        const wz = l.z
        const gy = heightAt(wx, wz)
        e.set(t * l.spin * 0.5 + l.ph, t * l.spin, l.ph)
        q.setFromEuler(e)
        m.compose(tmpPos.set(wx, Math.max(gy, 0.1) + l.y, wz), q, ONE)
        leaves.setMatrixAt(i, m)
      }
      leaves.instanceMatrix.needsUpdate = true
    },
    /** Phase 5: 0..1 fraction of mist puffs and leaves drawn (graphics quality). */
    setDensity(f: number) {
      const k = Math.max(0, Math.min(1, f))
      mistN = Math.round(A.mistCount * k)
      leafN = Math.round(A.leafCount * k)
      mistGeo.setDrawRange(0, mistN)
      leaves.count = leafN
    },
    get density() {
      return A.mistCount ? mistN / A.mistCount : 1
    },
    /** Wind strength 0..1 for the audio and anything else that wants it. */
    get gust() {
      return gust
    },
  }
}
