// Phase 2 walkthrough: plays the whole key chain through the real interaction system in headless
// Chromium (teleporting between landmarks), checks gates, pickups, powers, letter and map, and
// writes screenshots. Usage: URL=http://127.0.0.1:3000/ node scripts/phase2-walk.mjs
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
const url = process.env.URL ?? 'http://127.0.0.1:3000/'
const out = process.env.SHOTS_DIR ?? '/tmp/p2shots'
mkdirSync(out, { recursive: true })
const IGNORED = /fonts\.(googleapis|gstatic)\.com|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|favicon|vite|manus|WebSocket/i
const args = ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']
const browser = await chromium.launch({ args })
const errors = []
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, locale: 'en-US' })
const page = await ctx.newPage()
page.on('console', m => m.type() === 'error' && !IGNORED.test(m.text()) && errors.push(m.text()))
page.on('pageerror', e => errors.push(String(e)))
let step = 0
const log = (...a) => console.log(`[${String(++step).padStart(2, '0')}]`, ...a)
const fail = async msg => {
  console.error('PHASE2 WALK FAIL:', msg)
  await page.screenshot({ path: `${out}/fail.png` }).catch(() => {})
  await browser.close()
  process.exit(1)
}
const ev = (fn, arg) => page.evaluate(fn, arg)
const wait = sec => ev(async sec => {
  const g = window.__hollowmere
  const t = g.time
  while (g.time < t + sec) await new Promise(r => setTimeout(r, 30))
}, sec)
const idle = () => ev(async () => {
  const g = window.__hollowmere
  const t0 = performance.now()
  while (g.quest.busy && performance.now() - t0 < 15000) await new Promise(r => setTimeout(r, 40))
  await new Promise(r => setTimeout(r, 120))
})
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
/** Stand next to an interactable, face it, and press E. Returns the id the game actually selected. */
async function useAt(id, opts = {}) {
  const res = await ev(async ({ id, dx = 0, dz = 1.1, toward = null }) => {
    const g = window.__hollowmere
    const it = g.interactions.list.get(id)
    if (!it) return { err: `no interactable ${id}` }
    const p = g.player
    let x = it.x + dx
    let z = it.z + dz
    if (toward) {
      const l = Math.hypot(toward.x - it.x, toward.z - it.z) || 1
      x = it.x + ((toward.x - it.x) / l) * 0.5
      z = it.z + ((toward.z - it.z) / l) * 0.5
    }
    const yaw = Math.atan2(-(it.x - x), -(it.z - z))
    p.place(x, z, yaw, p.zone)
    g.snapPrev?.()
    let cur = null
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 50))
      p.yaw = Math.atan2(-(it.x - p.x), -(it.z - p.z)) // colliders may have nudged us: look at it again
      cur = g.interactions.current?.id ?? null
      if (cur === id) break
    }
    if (cur !== id) return { err: `wanted ${id} but the prompt is ${cur}`, cur }
    const prompt = g.interactions.prompt()
    if (!g.quest.handleInteract()) g.interactions.use()
    return { ok: true, prompt }
  }, { id, ...opts })
  if (res.err) await fail(res.err)
  return res
}
try {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__hollowmere && !document.getElementById('loader'), null, { timeout: 120000 })
  await page.click('#begin')
  await ev(() => window.__hollowmere.skipToPlaying())
  await page.waitForTimeout(1200)
  await wait(1.5)
  const q = () => ev(() => {
    const g = window.__hollowmere
    return {
      keys: [...g.quest.progress.keys], used: [...g.quest.progress.used], coins: [...g.quest.progress.coins], gold: g.quest.progress.gold,
      clues: [...g.quest.progress.clues], zone: g.player.zone?.id ?? 'world', letter: g.quest.progress.flags.letterRead,
      busy: g.quest.busy, x: g.player.x, z: g.player.z,
    }
  })
  log('interactables:', await ev(() => [...window.__hollowmere.interactions.list.keys()].length))

  // ---- 1. a locked gate refuses, in Special Elite ----------------------------------------------
  const r1 = await useAt('gate_bridge_gate')
  log('locked prompt:', r1.prompt)
  const msg = await ev(() => document.getElementById('message').textContent)
  if (!/Locked\. You need the rusted chain key\./.test(msg)) await fail(`locked message was "${msg}"`)
  await shot('01-locked')

  // ---- 2. lake: haul the chain ---------------------------------------------------------------
  await useAt('boat-post')
  if (!(await ev(() => window.__hollowmere.quest.chain.running))) await fail('chain did not start')
  await shot('02-gauge')
  for (let i = 0; i < 3; i++) {
    await ev(() => {
      const g = window.__hollowmere
      g.quest.chain.setClock(g.quest.chain.cfg?.sweepSeconds ? g.quest.chain.cfg.sweepSeconds / 4 : 0.3125)
      g.quest.handleInteract()
    })
    await wait(0.3)
  }
  if (!(await ev(() => window.__hollowmere.quest.chain.done))) await fail('chain not done')
  await wait(2.2)
  await shot('03-boat-hauled')
  await useAt('pickup_rusted_chain_key')
  await useAt('pickup_coin_water')
  let s = await q()
  log('after lake', JSON.stringify(s))
  if (!s.keys.includes('rusted_chain_key') || !s.coins.includes('coin_water')) await fail('lake loot missing')

  // ---- 3. bridge gate, the rope, the hollow ---------------------------------------------------
  await useAt('gate_bridge_gate')
  await wait(1.5)
  if (!(await ev(() => window.__hollowmere.world.rig.gates.bridge_gate.open))) await fail('bridge gate shut')
  await useAt('bridge-rope')
  await idle()
  s = await q()
  if (s.zone !== 'hollow') await fail(`expected hollow, in ${s.zone}`)
  await wait(0.6)
  await shot('04-hollow')
  const hc = await ev(() => window.__hollowmere.world.anchors.bridge.hollow)
  await useAt('pickup_brass_key', { toward: hc })
  await useAt('pickup_coin_earth', { toward: hc })
  await useAt('hollow-exit', { dz: 0.3 })
  await idle()
  s = await q()
  log('after bridge', JSON.stringify({ zone: s.zone, keys: s.keys, coins: s.coins }))
  if (s.zone !== 'world' || !s.keys.includes('brass_key') || !s.coins.includes('coin_earth')) await fail('bridge loot missing')

  // ---- 4. fountain ----------------------------------------------------------------------------
  await useAt('gate_fountain_gate')
  await wait(1.5)
  await useAt('pickup_coin_ember')
  await useAt('pickup_iron_key')
  await shot('05-fountain-gold')
  for (let i = 0; i < 3; i++) await useAt(`pickup_gold_${i}`)
  await wait(0.8)
  s = await q()
  log('after fountain', JSON.stringify({ gold: s.gold, keys: s.keys, coins: s.coins }))
  if (s.gold !== 3) await fail('expected 3 gold')

  // ---- 5. house, cellar, chest, bottle --------------------------------------------------------
  await useAt('gate_house_door')
  await wait(1.5)
  await ev(() => {
    const g = window.__hollowmere
    g.player.place(g.world.anchors.house.door.x, g.world.anchors.house.door.z - 2.5, 0)
  })
  await wait(1.2)
  await shot('06-inside-house')
  await useAt('pickup_coin_air')
  await useAt('torn-page')
  await shot('07-page-dusty')
  await useAt('cellar-hatch')
  await wait(1.2)
  await idle()
  s = await q()
  if (s.zone !== 'cellar') await fail(`expected cellar, in ${s.zone}`)
  await wait(0.8)
  await shot('08-cellar')
  await useAt('cellar-chest')
  await wait(2.4)
  await shot('09-chest-open')
  await useAt('pickup_cemetery_key')
  await useAt('pickup_gold_chest_0')
  await useAt('pickup_gold_chest_1')
  await useAt('pickup_bottle')
  await wait(3.5)
  await shot('10-letter')
  if (!(await ev(() => window.__hollowmere.ui.letterOpen))) await fail('letter did not open')
  await page.keyboard.press('KeyE')
  await wait(0.5)
  s = await q()
  log('after letter', JSON.stringify({ gold: s.gold, letter: s.letter, keys: s.keys }))
  if (s.gold !== 5 || !s.letter) await fail('gold 5/5 or letter flag missing')
  await wait(1)
  await shot('11-after-letter')
  await ev(() => window.__hollowmere.map.open())
  await wait(0.8)
  await shot('12-map-marks')
  await ev(() => window.__hollowmere.map.close())
  await useAt('cellar-stairs')
  await idle()

  // ---- 6. graveyard, crypt ---------------------------------------------------------------------
  await useAt('gate_graveyard_gate')
  await wait(1.5)
  await useAt('crypt-door')
  await wait(1.6)
  await idle()
  await wait(1.5)
  s = await q()
  if (s.zone !== 'crypt') await fail(`expected crypt, in ${s.zone}`)
  await shot('13-crypt')
  // wrong first, then right
  await useAt('crypt-bell-0')
  await useAt('crypt-bell-0')
  await wait(1)
  for (const i of [1, 2, 0, 1]) {
    await useAt(`crypt-bell-${i}`)
    await wait(0.4)
  }
  await wait(3)
  await shot('14-crypt-solved')
  await useAt('pickup_bell_key')
  await useAt('pickup_coin_bell')
  await useAt('crypt-exit')
  await idle()
  s = await q()
  log('after crypt', JSON.stringify({ zone: s.zone, keys: s.keys, coins: s.coins }))
  if (s.zone !== 'world' || !s.keys.includes('bell_key') || s.coins.length !== 5) await fail('crypt loot / exit')

  // ---- 7. church doors -------------------------------------------------------------------------
  await useAt('gate_church_doors')
  await wait(1.5)
  await shot('15-church-open')
  s = await q()
  if (s.used.length !== 5) await fail(`only ${s.used.length} locks used`)

  // ---- 8. coin powers --------------------------------------------------------------------------
  const power = async (slot, at) => {
    await ev(({ at }) => {
      const g = window.__hollowmere
      g.player.place(at.x, at.z, at.yaw ?? 0, null)
    }, { at })
    await wait(0.6)
    await ev(slot => window.__hollowmere.quest.pressSlot(slot), slot)
    await wait(0.8)
  }
  const spots = await ev(() => {
    const g = window.__hollowmere
    return { shore: g.world.rig.clues.shore_markings, runes: g.world.rig.clues.bridge_runes, slab: g.world.rig.clues.fountain_slab, arrow: g.world.rig.clues.fountain_arrow, page: g.world.rig.clues.house_page, church: g.world.rig.clues.church_resonance }
  })
  await power(1, { x: spots.shore.x + 2, z: spots.shore.z, yaw: 1 })
  await shot('16-water')
  await power(2, { x: spots.runes.x, z: spots.runes.z + 1.5 })
  await power(4, { x: spots.page.x, z: spots.page.z + 1.5 })
  await shot('17-air-page')
  await power(3, { x: spots.arrow.x, z: spots.arrow.z + 2 })
  await shot('18-ember')
  await ev(() => window.__hollowmere.quest.pressSlot(1))
  await power(5, { x: spots.church.x, z: spots.church.z - 1 })
  await shot('19-bell')
  await wait(2)
  s = await q()
  log('clues', s.clues.join(','))
  await ev(() => window.__hollowmere.map.open())
  await wait(0.8)
  await shot('20-map-route')
  await ev(() => window.__hollowmere.map.close())
  // slot cooldown message
  await ev(() => window.__hollowmere.quest.pressSlot(5))
  await wait(0.3)
  const toast = await ev(() => document.getElementById('toast').textContent)
  log('cooldown toast:', toast)
  if (!/recharging/.test(toast) && !/Taken/.test(toast)) await fail('no cooldown toast')
  log('draw calls', await ev(() => window.__hollowmere.renderer.info.render.calls))
  if (errors.length) await fail(`console errors:\n${errors.join('\n')}`)
  console.log('PHASE2 WALK OK')
} catch (e) {
  await fail(String(e?.stack ?? e))
}
await browser.close()
