import * as THREE from 'three'
import { makeGlint } from './rig'

/** Procedural pickup models. Small, emissive enough to read in the dark, with a pulsing glint. */
const KEY_COLOURS: Record<string, number> = {
  rusted_chain_key: 0x8a4e2a,
  brass_key: 0xd2a63a,
  iron_key: 0x59606c,
  cemetery_key: 0x8c9a74,
  bell_key: 0xb89a5c,
}
export const COIN_COLOURS: Record<string, number> = {
  coin_water: 0x5fb4d8,
  coin_earth: 0xa8977a,
  coin_ember: 0xff7a2a,
  coin_air: 0xd6efe8,
  coin_bell: 0x78808c,
}

const mat = (hex: number, emissive = 0.35, metal = 0.7, rough = 0.4) =>
  new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: emissive, metalness: metal, roughness: rough })

function finish(g: THREE.Group, glintColour: number, size = 0.8): THREE.Group {
  const glint = makeGlint(glintColour, size)
  g.add(glint)
  g.userData.glint = glint
  g.traverse(o => {
    if (o instanceof THREE.Mesh) o.castShadow = false
  })
  return g
}

export function makeKeyMesh(keyId: string, scale = 1): THREE.Group {
  const hex = KEY_COLOURS[keyId] ?? 0xc9a23a
  const m = mat(hex, 0.3)
  const g = new THREE.Group()
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.028, 8, 16), m)
  ring.position.x = -0.22
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.44, 8), m)
  shaft.rotation.z = Math.PI / 2
  const bit1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.03), m)
  bit1.position.set(0.17, -0.07, 0)
  const bit2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.03), m)
  bit2.position.set(0.1, -0.05, 0)
  const inner = new THREE.Group()
  inner.add(ring, shaft, bit1, bit2)
  inner.rotation.x = Math.PI / 2 // lie flat, spin about Y
  inner.rotation.z = 0.2
  g.add(inner)
  g.scale.setScalar(scale)
  return finish(g, 0xffe0a0, 0.9)
}

export function makeCoinMesh(coinId: string, scale = 1): THREE.Group {
  const hex = COIN_COLOURS[coinId] ?? 0xffffff
  const g = new THREE.Group()
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.035, 20), mat(hex, 0.55, 0.8, 0.3))
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 6, 24), mat(0xffffff, 0.2, 0.9, 0.3))
  rim.rotation.x = Math.PI / 2
  rim.position.y = 0.02
  const mark = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), mat(0x101010, 0.0, 0.2, 0.9))
  mark.position.y = 0.03
  mark.scale.y = 0.4
  const inner = new THREE.Group()
  inner.add(disc, rim, mark)
  inner.rotation.x = Math.PI / 2.4
  g.add(inner)
  g.scale.setScalar(scale)
  return finish(g, hex, 0.95)
}

export function makeGoldMesh(scale = 1): THREE.Group {
  const g = new THREE.Group()
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.025, 16), mat(0xe2b640, 0.5, 0.9, 0.3))
  const inner = new THREE.Group()
  inner.add(disc)
  inner.rotation.x = Math.PI / 2.6
  g.add(inner)
  g.scale.setScalar(scale)
  return finish(g, 0xffd870, 0.55)
}

export function makeBottleMesh(scale = 1): THREE.Group {
  const g = new THREE.Group()
  const glass = new THREE.MeshStandardMaterial({ color: 0x6f9a8a, emissive: 0x2a4a40, emissiveIntensity: 0.5, transparent: true, opacity: 0.6, roughness: 0.1, metalness: 0.3 })
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 10), glass)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.045, 0.14, 8), glass)
  neck.position.y = 0.2
  const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.04, 8), mat(0x6b4a2a, 0.1, 0, 0.9))
  cork.position.y = 0.29
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8), mat(0xd9c9a0, 0.45, 0, 0.9))
  const inner = new THREE.Group()
  inner.add(body, neck, cork, roll)
  inner.rotation.z = Math.PI / 2
  inner.position.y = 0.08
  g.add(inner)
  g.scale.setScalar(scale)
  return finish(g, 0xcfe8dc, 0.8)
}
