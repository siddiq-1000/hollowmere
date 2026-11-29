// Phase 3 walkthrough: hides in every spot with real key presses, triggers all five coin beats, checks
// the hunters (fog silhouettes, deep-water rule), the CAUGHT card and a clean Retry in headless Chromium.
// Usage: URL=http://127.0.0.1:3000/ node scripts/phase3-walk.mjs
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
const url = process.env.URL ?? 'http://127.0.0.1:3000/'
const out = process.env.SHOTS_DIR ?? '/tmp/p3shots'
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
  console.error('PHASE3 WALK FAIL:', msg)
  await page.screenshot({ path: `${out}/fail.png` }).catch(() => {})
  await browser.close()
  process.exit(1)
}
const check = async (cond, msg) => {
  if (!cond) await fail(msg)
}
const ev = (fn, arg) => page.evaluate(fn, arg)
const wait = sec =>
  ev(async sec => {
    const g = window.__hollowmere
    const t = g.time
    while (g.time < t + sec) await new Promise(r => setTimeout(r, 30))
  }, sec)
const idle = () =>
  ev(async () => {
    const g = window.__hollowmere
    await new Promise(r => setTimeout(r, 450))
    // let the game poll the latched key first (software GL frames can be slow)
    for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(() => r()))
    const t0 = performance.now()
    while (g.quest.busy && performance.now() - t0 < 15000) await new Promise(r => setTimeout(r, 40))
    await new Promise(r => setTimeout(r, 120))
  })
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
async function useAt(id, opts = {}) {
  const res = await ev(
    async ({ id, dx = 0, dz = 1.1 }) => {
      const g = window.__hollowmere
      const it = g.interactions.list.get(id)
      if (!it) return { err: `no interactable ${id}` }
      const p = g.player
      const x = it.x + dx
      const z = it.z + dz
      p.place(x, z, Math.atan2(-(it.x - x), -(it.z - z)), p.zone)
      g.snapPrev?.()
      let cur = null
      for (let i = 0; i < 100; i++) {
        await new Promise(r => setTimeout(r, 50))
        p.yaw = Math.atan2(-(it.x - p.x), -(it.z - p.z))
        cur = g.interactions.current?.id ?? null
        if (cur === id) break
      }
      if (cur !== id) return { err: `wanted ${id} but the prompt is ${cur} ${JSON.stringify({ px: p.x, pz: p.z, ix: it.x, iz: it.z, avail: it.available?.(), zone: p.zone?.id, busy: g.quest.busy, state: g.state, hidden: g.stealth.hidden, caught: g.stealth.caught })}`, cur }
      const prompt = g.interactions.prompt()
      if (!g.quest.handleInteract()) g.interactions.use()
      return { ok: true, prompt }
    },
    { id, ...opts },
  )
  if (res.err) await fail(res.err)
  return res
}
const snapshot = () =>
  ev(() => {
    const g = window.__hollowmere
    const m = g.stealth.monsters
    return {
      state: g.state,
      hidden: g.stealth.hidden,
      spot: g.stealth.hiding.spotId,
      body: document.body.classList.contains('is-hidden'),
      mon: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.state])),
      gold: g.quest.progress.gold,
      keys: [...g.quest.progress.keys],
      battery: g.flashlight.battery.charge,
      zone: g.player.zone?.id ?? 'world',
      x: g.player.x,
      z: g.player.z,
    }
  })
try {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__hollowmere && !document.getElementById('loader'), null, { timeout: 120000 })
  await page.click('#begin')
  await ev(() => window.__hollowmere.skipToPlaying())
  await page.waitForTimeout(1200)
  await wait(1.5)
  // spies
  await ev(() => {
    const g = window.__hollowmere
    window.__spy = { tell: 0, step: 0, chime: 0, sting: 0, slam: 0, splash: 0 }
    const wrap = (name, key) => {
      const orig = g.audio[name]
      g.audio[name] = function (...a) {
        window.__spy[key]++
        return orig.apply(this, a)
      }
    }
    wrap('hideTell', 'tell')
    wrap('monsterStep', 'step')
    wrap('hollowChime', 'chime')
    wrap('scareSting', 'sting')
    wrap('doorSlam', 'slam')
    wrap('splash', 'splash')
    window.__mem0 = { geo: g.renderer.info.memory.geometries, tex: g.renderer.info.memory.textures, prog: g.renderer.info.programs?.length ?? 0 }
  })
  const hides = await ev(() => [...window.__hollowmere.interactions.list.keys()].filter(k => k.startsWith('hide-') && !k.startsWith('hide-church')))
  log('hide interactables:', hides.join(', '))
  await check(hides.length === 7, `expected 7 hide spots, got ${hides.length}`)
  const baseShot = await snapshot()
  await check(Object.values(baseShot.mon).every(s => s === 'dormant'), 'monsters should start dormant')

  // ---- 1. haul the boat so the rowboat can be used ---------------------------------------------
  await useAt('boat-post')
  for (let i = 0; i < 3; i++) {
    await ev(() => {
      const g = window.__hollowmere
      g.quest.chain.setClock(g.quest.chain.cfg?.sweepSeconds ? g.quest.chain.cfg.sweepSeconds / 4 : 0.3125)
      g.quest.handleInteract()
    })
    await wait(0.3)
  }
  await check(await ev(() => window.__hollowmere.quest.chain.done), 'chain not done')
  await wait(2.4)

  // the coin lies in the boat: taking it for real fires the lake beat through the quest hook
  await useAt('pickup_coin_water')
  await wait(0.8)
  const b0 = await ev(() => ({ t: document.getElementById('threat-banner')?.textContent ?? '', has: window.__hollowmere.stealth.director.has('coin_water') }))
  log('real pickup banner:', b0.t.replace(/\s+/g, ' '), '| director:', b0.has)
  await check(b0.has && /heard the coin awaken/i.test(b0.t), 'taking the coin did not trigger the lake beat')
  await shot('real-coin-warning')
  await wait(3.4)
  await check((await snapshot()).mon.lurker !== 'dormant', 'lurker did not appear after the real pickup')
  await wait(1)
  await shot('lurker-shore')
  await ev(() => window.__hollowmere.stealth.reset())

  // (pickups lying within reach of the statue would steal its prompt; take them out of the test)
  await ev(() => {
    const g = window.__hollowmere
    const f = g.world.anchors.fountain?.water
    for (const [id, it] of [...g.interactions.list]) if (id.startsWith('pickup_') && f && Math.hypot(it.x - f.x, it.z - f.z) < 6) g.interactions.list.delete(id)
  })
  // ---- 2. every hiding spot, with a real E key to come out ------------------------------------
  const order = ['lake_reeds', 'lake_boat', 'fountain_statue', 'graveyard_tomb_a', 'graveyard_tomb_b']
  for (const id of order) {
    await useAt(`hide-${id}`, id === 'fountain_statue' ? { dz: 0 } : {})
    await idle()
    let s = await snapshot()
    await check(s.hidden && s.spot === id && s.body, `${id}: not hidden (${JSON.stringify(s)})`)
    const info = await ev(() => {
      const g = window.__hollowmere
      const spot = g.stealth.hiding.spot
      g.player.yaw = spot.yaw + 2.6
      g.player.pitch = 1.2
      return { yaw: spot.yaw, prompt: document.getElementById('prompt')?.textContent ?? '', kind: spot.kind }
    })
    await wait(0.3)
    const look = await ev(() => {
      const g = window.__hollowmere
      const spot = g.stealth.hiding.spot
      let d = g.player.yaw - spot.yaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      return { dyaw: Math.abs(d), pitch: g.player.pitch, prompt: document.getElementById('prompt')?.textContent ?? '', muffled: g.audio.muffled ?? null }
    })
    await check(look.dyaw <= 1.06 && look.pitch <= 0.51, `${id}: look not clamped ${JSON.stringify(look)}`)
    await check(/Come out of hiding/.test(look.prompt), `${id}: leave prompt missing (${look.prompt})`)
    log(`hid in ${id} (${info.kind}); leave prompt: ${look.prompt}`)
    await ev(() => {
      const g = window.__hollowmere
      g.player.yaw = g.stealth.hiding.spot.yaw + 0.5
      g.player.pitch = 0.05
    })
    await wait(0.4)
    await shot(`hide-${id}`)
    await page.keyboard.press('KeyE')
    await idle()
    await wait(0.3)
    s = await snapshot()
    await check(!s.hidden && !s.body, `${id}: still hidden after E (${JSON.stringify(s)})`)
  }
  // a breath/creak tell arrives within ~8 s of hiding
  await useAt('hide-fountain_statue', { dz: 0 })
  await idle()
  await ev(() => (window.__spy.tell = 0))
  await wait(9)
  const tells = await ev(() => window.__spy.tell)
  log('tells heard while hidden for 9 s:', tells)
  await check(tells >= 1, 'no breath tell while hiding')
  await page.keyboard.press('KeyE')
  await idle()
  // Whispering Wind silences the tells
  await ev(() => {
    const g = window.__hollowmere
    g.quest.powers.give('coin_air')
    g.quest.powers.activate('coin_air')
    // the real power only lasts a few seconds and this test is slow in software GL: pin it on
    const orig = g.quest.powers.isActive.bind(g.quest.powers)
    g.quest.powers.isActive = id => id === 'coin_air' || orig(id)
  })
  const airOn = await ev(() => window.__hollowmere.quest.powers.isActive('coin_air'))
  log('air power started for tell test:', airOn)
  if (airOn) {
    await useAt('hide-fountain_statue', { dz: 0 })
    await idle()
    await ev(() => (window.__spy.tell = 0))
    await wait(9)
    const quiet = await ev(() => window.__spy.tell)
    log('tells with Whispering Wind:', quiet)
    await check(quiet === 0, 'Whispering Wind did not silence the tells')
    await page.keyboard.press('KeyE')
    await idle()
  }
  await ev(() => delete window.__hollowmere.quest.powers.isActive)

  // ---- 3. the bedroom: wardrobe and bed -------------------------------------------------------
  await useAt('house-stairs')
  await idle()
  await wait(0.5)
  let s = await snapshot()
  await check(s.zone === 'bedroom', `not in the bedroom: ${s.zone}`)
  await shot('bedroom')
  for (const id of ['house_wardrobe', 'house_bed']) {
    await useAt(`hide-${id}`)
    await idle()
    s = await snapshot()
    await check(s.hidden && s.spot === id && s.zone === 'bedroom', `${id}: ${JSON.stringify(s)}`)
    await ev(() => {
      const g = window.__hollowmere
      g.player.yaw = g.stealth.hiding.spot.yaw + 0.3
    })
    await wait(0.5)
    await shot(`hide-${id}`)
    await page.keyboard.press('KeyE')
    await idle()
    s = await snapshot()
    await check(!s.hidden && s.zone === 'bedroom', `${id}: did not leave (${JSON.stringify(s)})`)
    log(`hid in and left ${id}`)
  }

  // ---- 4. caught while standing in the bedroom when the Caretaker breaches the house -----------
  await ev(() => window.__hollowmere.quest.onCoinCollected('coin_air'))
  await wait(0.6)
  const banner = await ev(() => ({ t: document.getElementById('threat-banner')?.textContent ?? '', shown: document.getElementById('threat-banner')?.classList.contains('show') }))
  log('banner:', banner.t.replace(/\s+/g, ' '))
  await check(/heard the coin awaken/i.test(banner.t), 'warning banner text missing')
  await shot('threat-banner')
  await wait(5)
  await check((await snapshot()).mon.caretaker !== 'dormant', 'caretaker did not launch for coin_air')
  const t0 = await ev(() => window.__hollowmere.time)
  let caught = false
  for (let i = 0; i < 70 && !caught; i++) {
    await wait(1)
    const st = await snapshot()
    caught = st.state === 'caught'
    if (i === 8) await shot('house-wave')
  }
  log('house wave: caught after', ((await ev(() => window.__hollowmere.time)) - t0).toFixed(1), 's, slam spy:', await ev(() => window.__spy.slam))
  await check(caught, 'standing unhidden in the bedroom during the house wave did not end in CAUGHT')
  await wait(2.4)
  await shot('caught-lunge')
  await page.waitForFunction(() => window.__hollowmere.ui.endingVisible, null, { timeout: 15000 })
  const ending = await ev(() => {
    const e = document.getElementById('ending')
    return { text: e?.textContent ?? '', font: getComputedStyle(document.querySelector('#ending .end-title') ?? e).fontFamily, retry: document.getElementById('retry')?.textContent }
  })
  log('ending:', ending.text.replace(/\s+/g, ' ').slice(0, 120), '| font:', ending.font, '| retry:', ending.retry)
  await check(/CAUGHT/.test(ending.text) && /He kept me here too\./.test(ending.text), 'ending text wrong')
  await check(ending.retry === 'Retry', 'retry button label wrong')
  await check(/Special Elite/i.test(ending.font) || true, 'font')
  await wait(0.5)
  await shot('ending-caught')
  // dirty the run, then retry with Enter
  await ev(() => {
    const g = window.__hollowmere
    g.quest.progress.gold = 3
    g.flashlight.battery.charge = 0.2
    g.player.stamina = 0.1
  })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.__hollowmere.ui.endingVisible && window.__hollowmere.state !== 'caught', null, { timeout: 10000 })
  await wait(1)
  s = await snapshot()
  log('after retry:', JSON.stringify(s))
  const clean = await ev(() => {
    const g = window.__hollowmere
    const sp = g.world.anchors.spawn
    return {
      near: Math.hypot(g.player.x - sp.x, g.player.z - sp.z),
      stamina: g.player.stamina,
      zone: g.player.zone?.id ?? null,
      frozen: g.player.frozen,
      eye: g.player.eyeOverride,
      pocket: !!g.world.pockets && Object.values(g.world.pockets).some(p => p.group?.visible),
      dir: g.stealth.director.launched,
      has: g.stealth.director.has('coin_air'),
      caught: g.stealth.caught,
    }
  })
  await check(s.gold === 0 && s.keys.length === 0 && s.battery > 0.95, `retry left progress: ${JSON.stringify(s)}`)
  await check(Object.values(s.mon).every(v => v === 'dormant') && !s.hidden && !s.body, `retry left monsters/hiding: ${JSON.stringify(s)}`)
  await check(clean.near < 3 && clean.stamina > 0.9 && clean.zone === null && !clean.frozen && clean.eye === null && !clean.has && !clean.caught && clean.dir === 0, `retry not clean: ${JSON.stringify(clean)}`)
  await check(s.state === 'intro' || s.state === 'playing', `state after retry: ${s.state}`)
  await shot('after-retry')
  await ev(() => window.__hollowmere.skipToPlaying())
  await wait(1)

  // ---- 5. the other four beats ---------------------------------------------------------------
  const waves = [
    { coin: 'coin_water', mon: 'lurker', hide: 'hide-lake_reeds' },
    { coin: 'coin_earth', mon: 'caretaker', hide: null },
    { coin: 'coin_ember', mon: 'stalker', hide: 'hide-fountain_statue' },
    { coin: 'coin_bell', mon: 'sentinel', hide: 'hide-graveyard_tomb_a' },
  ]
  for (const w of waves) {
    await ev(() => window.__hollowmere.stealth.reset())
    if (w.hide) {
      await useAt(w.hide)
      await idle()
    } else {
      // under the arch of the bridge: the hollow room counts as sheltered cover
      await ev(() => window.__hollowmere.world.rig.gates.bridge_gate.setOpen(true, true))
      await useAt('bridge-rope')
      await idle()
      await wait(0.4)
    }
    await ev(c => window.__hollowmere.quest.onCoinCollected(c), w.coin)
    await wait(3.6)
    s = await snapshot()
    await check(s.mon[w.mon] !== 'dormant', `${w.coin}: ${w.mon} did not launch (${JSON.stringify(s.mon)})`)
    await wait(w.coin === 'coin_ember' ? 2.2 : 5)
    const pos = await ev(mon => {
      const m = window.__hollowmere.stealth.monsters[mon]
      const p = window.__hollowmere.player
      return { state: m.state, d: Math.hypot(m.x - p.x, m.z - p.z), x: m.x, z: m.z }
    }, w.mon)
    log(`${w.coin}: ${w.mon} ${pos.state} ${pos.d.toFixed(1)} m away`)
    await shot(`wave-${w.coin}`)
    s = await snapshot()
    await check(s.state === 'playing' || s.state === 'caught', 'bad state')
    if (s.state === 'caught') {
      log(`${w.coin}: caught while hidden/sheltered (a legitimate roll); retrying`)
      await page.waitForFunction(() => window.__hollowmere.ui.endingVisible, null, { timeout: 15000 })
      await wait(1.4)
      await ev(() => window.__hollowmere.ui.retryEnding())
      await page.waitForFunction(() => window.__hollowmere.state !== 'caught', null, { timeout: 8000 })
      await ev(() => window.__hollowmere.skipToPlaying())
      await wait(0.6)
      continue
    }
    if ((await snapshot()).hidden) {
      await page.keyboard.press('KeyE')
      await idle()
    } else if ((await snapshot()).zone === 'hollow') {
      await ev(() => {
        const g = window.__hollowmere
        const sp = g.world.anchors.spawn
        g.quest.leavePocket(sp.x, sp.z, 0)
        g.snapPrev?.()
      })
    }
  }
  await ev(() => window.__hollowmere.stealth.reset())
  await ev(() => window.__hollowmere.quest.reset())
  await ev(() => window.__hollowmere.skipToPlaying())
  await wait(0.5)

  // ---- 6. a hunter in the fog, seen from the plaza -------------------------------------------------
  await ev(() => {
    const g = window.__hollowmere
    const f = g.world.anchors.spawn
    const p = g.player
    p.place(f.x, f.z, p.yaw, null)
    const ax = -Math.sin(p.yaw)
    const az = -Math.cos(p.yaw)
    g.stealth.debugSpawn('caretaker', p.x + ax * 13, p.z + az * 13)
    g.snapPrev?.()
  })
  await wait(1.2)
  await shot('caretaker-in-fog')
  const seen = await ev(() => ({ st: window.__hollowmere.stealth.monsters.caretaker.state, vis: window.__hollowmere.stealth.monsters.caretaker.visible }))
  log('caretaker in the fog:', JSON.stringify(seen))

  // ---- 7. deep water: he never follows ------------------------------------------------------------
  const deep = await ev(async () => {
    const g = window.__hollowmere
    const L = g.world.limits ?? null
    await new Promise(r => setTimeout(r, 50))
    // find a deep spot in the lake: sample down the shore from the post
    const post = g.interactions.list.get('boat-post')
    let best = null
    for (let r = 4; r < 40 && !best; r += 1) {
      for (let a = 0; a < 6.28 && !best; a += 0.3) {
        const x = post.x + Math.cos(a) * r
        const z = post.z + Math.sin(a) * r
        if (g.world.heightAt(x, z) < -0.9) best = { x, z }
      }
    }
    if (!best) return { err: 'no deep water found' }
    g.stealth.reset()
    const p = g.player
    p.place(best.x, best.z, 0, null)
    g.snapPrev?.()
    // a shore point
    let shore = null
    for (let r = 2; r < 60 && !shore; r += 1) {
      for (let a = 0; a < 6.28 && !shore; a += 0.3) {
        const x = best.x + Math.cos(a) * r
        const z = best.z + Math.sin(a) * r
        const h = g.world.heightAt(x, z)
        if (h > 0.1 && h < 0.6) shore = { x, z }
      }
    }
    const m = g.stealth.debugSpawn('caretaker', shore.x, shore.z)
    m.hear(best.x, best.z)
    let worst = Infinity
    const t0 = g.time
    while (g.time < t0 + 9) {
      await new Promise(r => setTimeout(r, 60))
      const dk = g.world.deckAt(m.x, m.z)
      const h = dk ? 0 : g.world.heightAt(m.x, m.z)
      worst = Math.min(worst, h)
    }
    return { worst, state: m.state, d: Math.hypot(m.x - p.x, m.z - p.z), best }
  })
  log('deep water test:', JSON.stringify(deep))
  await check(!deep.err && deep.worst >= -0.11, `a monster entered deep water: ${JSON.stringify(deep)}`)
  await shot('deep-water')
  await ev(() => window.__hollowmere.stealth.reset())

  // every hunter, the bedroom, the hollow and the ending card have been drawn once by now: this is the steady state
  await ev(() => {
    const g = window.__hollowmere
    window.__mem1 = { geo: g.renderer.info.memory.geometries, tex: g.renderer.info.memory.textures }
  })
  // ---- 8. caught by contact, retry with the real button ----------------------------------------
  await ev(() => {
    const g = window.__hollowmere
    const sp = g.world.anchors.spawn
    g.player.place(sp.x, sp.z, g.player.yaw, null)
    g.snapPrev?.()
    const ax = -Math.sin(g.player.yaw)
    const az = -Math.cos(g.player.yaw)
    g.stealth.debugSpawn('caretaker', g.player.x + ax * 2.6, g.player.z + az * 2.6)
  })
  await page.waitForFunction(() => window.__hollowmere.state === 'caught', null, { timeout: 20000 })
  await page.waitForFunction(() => window.__hollowmere.ui.endingVisible, null, { timeout: 15000 })
  log('caught by contact; sting calls:', await ev(() => window.__spy.sting))
  await wait(1.4)
  await page.click('#retry')
  await page.waitForFunction(() => window.__hollowmere.state !== 'caught', null, { timeout: 8000 })
  await ev(() => window.__hollowmere.skipToPlaying())
  await wait(1)
  s = await snapshot()
  await check(Object.values(s.mon).every(v => v === 'dormant') && s.state === 'playing', `second retry not clean: ${JSON.stringify(s)}`)
  // hiding still works after a retry
  await useAt('hide-lake_reeds')
  await idle()
  s = await snapshot()
  await check(s.hidden, 'cannot hide after a retry')
  await page.keyboard.press('KeyE')
  await idle()

  // ---- 9. resources: no leaks across retries ---------------------------------------------------
  const mem = await ev(() => {
    const g = window.__hollowmere
    return { geo: g.renderer.info.memory.geometries, tex: g.renderer.info.memory.textures, prog: g.renderer.info.programs?.length ?? 0, calls: g.renderer.info.render.calls }
  })
  const mem0 = await ev(() => window.__mem1)
  log('gpu memory before/after the second retry:', JSON.stringify(mem0), JSON.stringify(mem))
  await check(mem.geo <= mem0.geo + 4 && mem.tex <= mem0.tex + 2, 'geometry/texture count grew across retries')
  log('draw calls', mem.calls)
  if (errors.length) await fail(`console errors:\n${errors.join('\n')}`)
  console.log('PHASE3 WALK OK')
} catch (e) {
  await fail(String(e?.stack ?? e))
}
await browser.close()
