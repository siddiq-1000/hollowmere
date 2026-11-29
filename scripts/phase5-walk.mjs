// Phase 5 walkthrough: the sewage tunnel (locked without the Bell Key, opened with it, walked end to
// end and climbed out of both ladders), the third-grave trap -> "I TOLD YOU." -> Ending 5 (SECRET)
// with a clean Retry, the pause/settings overlay (volume, sensitivity, quality), the window glimpse,
// and GPU memory staying flat across retries.
// Usage: URL=http://127.0.0.1:3000/ node scripts/phase5-walk.mjs
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
const url = process.env.URL ?? 'http://127.0.0.1:3000/'
const out = process.env.SHOTS_DIR ?? '/tmp/p5shots'
mkdirSync(out, { recursive: true })
const IGNORED = /fonts\.(googleapis|gstatic)\.com|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|favicon|vite|manus|WebSocket|Failed to load resource/i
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
  console.error('PHASE5 WALK FAIL:', msg)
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
    const t0 = performance.now()
    while (g.quest.busy && performance.now() - t0 < 15000) await new Promise(r => setTimeout(r, 40))
    await new Promise(r => setTimeout(r, 120))
  })
const until = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 60 })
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
      let cur = null
      for (let i = 0; i < 100; i++) {
        await new Promise(r => setTimeout(r, 50))
        p.yaw = Math.atan2(-(it.x - p.x), -(it.z - p.z))
        cur = g.interactions.current?.id ?? null
        if (cur === id) break
      }
      if (cur !== id) return { err: `wanted ${id} but the prompt is ${cur} ${JSON.stringify({ px: p.x, pz: p.z, ix: it.x, iz: it.z, zone: p.zone?.id, busy: g.quest.busy, state: g.state })}` }
      const prompt = g.interactions.prompt()
      if (!g.quest.handleInteract()) g.interactions.use()
      return { ok: true, prompt }
    },
    { id, ...opts },
  )
  if (res.err) await fail(res.err)
  return res
}
const p5 = () =>
  ev(() => {
    const g = window.__hollowmere
    const P = g.phase5
    const parts = g.world.rig.parts.phase5
    return {
      state: g.state,
      zone: g.player.zone?.id ?? null,
      x: +g.player.x.toFixed(2),
      z: +g.player.z.toFixed(2),
      grateUnlocked: P.sewer.grateUnlocked,
      manholeUnlocked: P.sewer.manholeUnlocked,
      grateOpen: parts.grate.open,
      manholeOpen: parts.manhole.open,
      trap: P.trap.state,
      warning: g.ui.glitchWarningVisible,
      message: document.getElementById('message')?.textContent ?? '',
      map: P.mapPosition(),
      stats: P.stats,
    }
  })
async function endingCard() {
  const t0 = Date.now()
  await until(() => !document.getElementById('ending').classList.contains('hidden'), null, 90000)
  log(`ending card after ${((Date.now() - t0) / 1000).toFixed(1)}s wall (game time ${(await ev(() => window.__hollowmere.time)).toFixed(1)})`)
  return ev(() => {
    const e = document.getElementById('ending')
    return {
      title: e.querySelector('.end-title').textContent,
      line: e.querySelector('.end-line').textContent,
      font: getComputedStyle(e.querySelector('.end-title')).fontFamily,
      lineFont: getComputedStyle(e.querySelector('.end-line')).fontFamily,
      retry: document.getElementById('retry').textContent,
      state: window.__hollowmere.state,
    }
  })
}
async function afterRetry(tag) {
  await until(() => document.getElementById('ending').classList.contains('hidden') && ['intro', 'playing'].includes(window.__hollowmere.state), null, 15000)
  await page.waitForTimeout(600)
  const s = await p5()
  const extra = await ev(() => {
    const g = window.__hollowmere
    return {
      keys: g.quest.progress.keys.size,
      shake: g.shake.trauma ?? 0,
      glitching: document.body.classList.contains('glitching'),
      village: Object.values(g.stealth.monsters).some(m => m.state !== 'dormant'),
    }
  })
  log(`after retry (${tag}):`, JSON.stringify({ ...s, ...extra }))
  await check(
    s.zone === null && !s.grateUnlocked && !s.manholeUnlocked && !s.grateOpen && !s.manholeOpen && s.trap === 'idle' && !s.warning && !extra.glitching,
    `retry left phase 5 state: ${JSON.stringify(s)}`,
  )
  await check(extra.keys === 0 && !extra.village, `retry left progress: ${JSON.stringify(extra)}`)
  await ev(() => window.__hollowmere.skipToPlaying())
  await page.waitForTimeout(300)
}
const mem = () => ev(() => window.__hollowmere.gpuMemory)

try {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__hollowmere && !document.getElementById('loader'), null, { timeout: 120000 })
  await page.click('#begin')
  await ev(() => window.__hollowmere.skipToPlaying())
  await page.waitForTimeout(1200)
  await wait(1.0)
  await ev(() => {
    const g = window.__hollowmere
    window.__keyIds = ['bridge_gate', 'fountain_gate', 'house_door', 'graveyard_gate', 'church_doors'].map(c => g.quest.progress.lock(c).keyId)
  })
  const ids = await ev(() => Object.fromEntries([...window.__hollowmere.interactions.list.keys()].filter(k => /sewer|third-grave/.test(k)).map(k => [k, true])))
  log('phase 5 interactables:', Object.keys(ids).join(', '))
  await check(['sewer-manhole', 'sewer-grate', 'sewer-ladder-fountain', 'sewer-ladder-church', 'third-grave'].every(k => ids[k]), 'missing a phase 5 interactable')
  const bellKey = await ev(() => window.__keyIds[4])
  log('bell key id:', bellKey)
  await check(bellKey === 'bell_key', `church doors key is ${bellKey}`)
  const mem0 = await mem()
  log('gpu memory at start:', JSON.stringify(mem0))

  // ---- 1. the grate is locked from the church side without the Bell Key --------------------------
  // (every other key in hand: the tunnel cannot bypass the chain)
  await ev(() => {
    const g = window.__hollowmere
    for (const id of window.__keyIds.slice(0, 4)) g.quest.progress.giveKey(id)
  })
  let r = await useAt('sewer-grate', { dz: 1.4 })
  log('grate prompt:', r.prompt)
  await page.waitForTimeout(500)
  let s = await p5()
  log('grate without bell key:', JSON.stringify({ unlocked: s.grateUnlocked, open: s.grateOpen, zone: s.zone, msg: s.message }))
  await check(!s.grateUnlocked && !s.grateOpen && s.zone === null && /locked/i.test(s.message), 'grate opened without the bell key')
  await shot('01-grate-locked')
  await useAt('sewer-manhole', { dz: 1.4 })
  await page.waitForTimeout(400)
  s = await p5()
  log('manhole without bell key:', JSON.stringify({ unlocked: s.manholeUnlocked, zone: s.zone, msg: s.message }))
  await check(!s.manholeUnlocked && s.zone === null, 'manhole opened without the bell key')
  await wait(1.5)

  // ---- 2. with the Bell Key the padlock gives; down into the tunnel ------------------------------
  await ev(() => window.__hollowmere.quest.progress.giveKey(window.__keyIds[4]))
  await useAt('sewer-grate', { dz: 1.4 })
  await page.waitForTimeout(600)
  s = await p5()
  await check(s.grateUnlocked && s.grateOpen, `grate did not unlock with the bell key: ${JSON.stringify(s)}`)
  await shot('02-grate-open')
  await until(() => window.__hollowmere.player.zone?.id === 'sewer', null, 15000)
  await idle()
  s = await p5()
  log('in the tunnel:', JSON.stringify({ zone: s.zone, x: s.x, z: s.z, map: s.map }))
  await check(s.zone === 'sewer' && s.map && Math.hypot(s.map.x - 48, s.map.z - 25) < 6, `bad arrival: ${JSON.stringify(s)}`)
  await wait(1.2)
  await shot('03-tunnel-church-end')
  const sheltered = await ev(() => {
    const g = window.__hollowmere
    return { hidden: g.stealth.hidden, caught: g.stealth.caught }
  })
  log('stealth in the tunnel:', JSON.stringify(sheltered))

  // walk west along the ledge, past the halfway figure
  await ev(async () => {
    const g = window.__hollowmere
    const p = g.player
    const z = p.z
    const yaw = Math.PI / 2 // face west (forward = (-sin, -cos))
    for (let x = p.x; x > -19; x -= 0.6) {
      p.place(x, z, yaw, p.zone)
      await new Promise(r => setTimeout(r, 70))
    }
  })
  await wait(0.6)
  s = await p5()
  log('walked the tunnel:', JSON.stringify({ x: s.x, map: s.map, stats: s.stats }))
  await check(s.map && s.map.x < 0, `map dot did not follow the route: ${JSON.stringify(s.map)}`)
  await check(s.stats.figures === 1, `the halfway figure did not appear: ${JSON.stringify(s.stats)}`)
  await shot('04-tunnel-west')

  // ---- 3. climb out at the fountain, then back down through the manhole ------------------------
  await useAt('sewer-ladder-fountain', { dx: 1.2, dz: 0 })
  await until(() => window.__hollowmere.player.zone === null || window.__hollowmere.player.zone === undefined, null, 15000)
  await idle()
  s = await p5()
  log('out at the fountain:', JSON.stringify({ x: s.x, z: s.z, manhole: s.manholeOpen }))
  await check(s.zone === null && Math.hypot(s.x - -13.8, s.z - 6.6) < 4 && s.manholeOpen, `bad fountain exit: ${JSON.stringify(s)}`)
  await shot('05-fountain-manhole')
  await useAt('sewer-manhole', { dz: 1.4 })
  await until(() => window.__hollowmere.player.zone?.id === 'sewer', null, 15000)
  await idle()
  s = await p5()
  log('back down at the fountain end:', JSON.stringify({ x: s.x, map: s.map }))
  await check(s.zone === 'sewer' && s.x < -10, 'manhole did not take us down at the west end')
  await useAt('sewer-ladder-fountain', { dx: 1.2, dz: 0 })
  await until(() => !window.__hollowmere.player.zone, null, 15000)
  await idle()

  // ---- 4. settings overlay: Esc pauses, volume / sensitivity / quality --------------------------
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  let paused = await ev(() => window.__hollowmere.paused)
  if (!paused) {
    await ev(() => window.__hollowmere.pause())
    await page.waitForTimeout(300)
    paused = await ev(() => window.__hollowmere.paused)
  }
  const panel = await ev(() => {
    const p = document.getElementById('pause')
    return { visible: !p.classList.contains('hidden'), settings: !!p.querySelector('#settings'), vol: p.querySelector('#set-volume')?.value, sens: p.querySelector('#set-sensitivity')?.value, q: p.querySelector('#set-quality [aria-checked="true"], #set-quality .active')?.dataset.quality }
  })
  log('pause overlay:', JSON.stringify({ paused, ...panel }))
  await check(paused && panel.visible && panel.settings, 'settings overlay not shown')
  await shot('06-settings')
  const setRange = (sel, v) =>
    ev(
      ({ sel, v }) => {
        const el = document.querySelector(sel)
        el.value = String(v)
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.dispatchEvent(new Event('change', { bubbles: true }))
      },
      { sel, v },
    )
  await setRange('#set-volume', 40)
  await setRange('#set-sensitivity', 180)
  const results = {}
  for (const q of ['low', 'medium', 'high']) {
    await page.click(`#set-quality button[data-quality="${q}"]`)
    await page.waitForTimeout(200)
    results[q] = await ev(() => {
      const g = window.__hollowmere
      return {
        pr: g.renderer.getPixelRatio(),
        shadows: g.flashlight.light.castShadow,
        mist: +g.world.mistDensity.toFixed(2),
        q: g.settings.state.quality,
      }
    })
  }
  const st = await ev(() => {
    const g = window.__hollowmere
    return { ...g.settings.state, sens: g.controls.sensitivityScale, stored: localStorage.getItem('hollowmere.settings.v1') }
  })
  log('quality profiles:', JSON.stringify(results))
  log('settings state:', JSON.stringify(st))
  await check(Math.abs(st.masterVolume - 0.4) < 1e-6 && Math.abs(st.sensitivity - 1.8) < 1e-6 && Math.abs(st.sens - 1.8) < 1e-6, 'volume/sensitivity not applied')
  await check(!results.low.shadows && results.medium.shadows && results.high.shadows, 'shadow toggling is wrong')
  await check(results.low.mist < results.medium.mist && results.medium.mist <= results.high.mist, 'mist density does not scale')
  await check(Object.values(results).every(v => v.pr <= 2) && results.low.pr <= results.high.pr, 'pixel ratio above CONFIG.world.maxPixelRatio')
  await check(!!st.stored && JSON.parse(st.stored).quality === 'high', 'settings not persisted')
  await page.click(`#set-quality button[data-quality="low"]`)
  await shot('07-settings-low')
  await page.click(`#set-quality button[data-quality="high"]`)
  await setRange('#set-volume', 90)
  await setRange('#set-sensitivity', 100)
  await ev(() => window.__hollowmere.resume())
  await page.waitForTimeout(400)
  await check(!(await ev(() => window.__hollowmere.paused)), 'did not resume')

  // ---- 5. the haunted house window glimpse (forced through the debug hook) ----------------------
  await ev(() => {
    const g = window.__hollowmere
    const w = g.world.anchors.house?.candleWindow ?? g.world.anchors.house?.window
    const h = w ?? { x: g.world.anchors.house?.x ?? 0, z: g.world.anchors.house?.z ?? 0 }
    g.player.place(h.x, h.z + 18, 0, null)
  })
  const dips0 = await ev(() => window.__hollowmere.audio.dips)
  await ev(() => window.__hollowmere.phase5.playGlimpse())
  await until(() => window.__hollowmere.world.rig.parts.phase5.windowShadow.playing, null, 5000)
  await shot('08-window-glimpse')
  const gl = await ev(() => ({ dips: window.__hollowmere.audio.dips, glimpses: window.__hollowmere.phase5.stats.glimpses }))
  log('window glimpse:', JSON.stringify({ dipsBefore: dips0, ...gl }))
  await check(gl.dips > dips0 && gl.glimpses === 1, 'glimpse did not dip and play')
  await wait(1.6)

  // ---- 6. the third grave: I TOLD YOU. -> SECRET ------------------------------------------------
  await ev(() => window.__hollowmere.stealth.leave?.())
  r = await useAt('third-grave', { dz: 1.2 })
  log('grave prompt:', r.prompt)
  await until(() => window.__hollowmere.ui.glitchWarningVisible, null, 5000)
  await page.waitForTimeout(250)
  const warn = await ev(() => {
    const el = document.querySelector('#glitch-warning .gw-text')
    return {
      text: el.textContent,
      font: getComputedStyle(el).fontFamily,
      glitching: document.body.classList.contains('glitching'),
      trap: window.__hollowmere.phase5.trap.state,
      bursts: window.__hollowmere.ui.glitchBursts,
    }
  })
  log('grave warning:', JSON.stringify(warn))
  await check(warn.text === 'I TOLD YOU.' && /Creepster/i.test(warn.font) && warn.trap === 'sprung', `bad warning: ${JSON.stringify(warn)}`)
  await shot('09-i-told-you')
  let e = await endingCard()
  log('ending:', JSON.stringify(e))
  await check(e.title === 'SECRET' && e.line === 'Every visitor becomes a keeper.' && /Special Elite/i.test(e.font) && e.retry === 'Retry', `bad secret card: ${JSON.stringify(e)}`)
  await shot('10-secret')
  await page.waitForTimeout(1400)
  await page.keyboard.press('Enter')
  await afterRetry('secret via Enter')
  const mem1 = await mem()

  // ---- 7. again (twice), through the tunnel this time, retried with the button ----------------
  async function tunnelToGrave(tag) {
    await ev(() => {
      const g = window.__hollowmere
      for (const id of window.__keyIds) g.quest.progress.giveKey(id)
    })
    await useAt('sewer-manhole', { dz: 1.4 })
    await until(() => window.__hollowmere.player.zone?.id === 'sewer', null, 15000)
    await idle()
    await useAt('sewer-ladder-church', { dx: -1.2, dz: 0 })
    await until(() => !window.__hollowmere.player.zone, null, 15000)
    await idle()
    s = await p5()
    log(`through the tunnel to the church (${tag}):`, JSON.stringify({ x: s.x, z: s.z, grateOpen: s.grateOpen }))
    await check(Math.hypot(s.x - 48, s.z - 25) < 4, 'church ladder did not come up at the grate')
    await wait(1.0)
    await useAt('third-grave', { dz: 1.2 })
    await check(await ev(() => window.__hollowmere.phase5.trap.state === 'sprung'), 'trap did not spring again')
    e = await endingCard()
    await check(e.title === 'SECRET', 'secret ending missing')
    await page.waitForTimeout(1400)
    await page.click('#retry')
    await afterRetry(`secret via #retry (${tag})`)
    return mem()
  }
  const mem2 = await tunnelToGrave('run 2')
  const mem3 = await tunnelToGrave('run 3')
  log('gpu memory start / after retry 1 / 2 / 3:', JSON.stringify(mem0), JSON.stringify(mem1), JSON.stringify(mem2), JSON.stringify(mem3))
  // first-time uploads happen lazily; an identical second loop must not add anything
  await check(mem3.geometries <= mem2.geometries && mem3.textures <= mem2.textures && mem3.programs <= mem2.programs, 'gpu memory grew across identical retries')

  // ---- 8. frame pacing sample ------------------------------------------------------------------
  const fps = await ev(async () => {
    const t = []
    let last = performance.now()
    for (let i = 0; i < 60; i++) {
      await new Promise(r => requestAnimationFrame(r))
      const n = performance.now()
      t.push(n - last)
      last = n
    }
    t.sort((a, b) => a - b)
    return { medianMs: +t[30].toFixed(1), pr: window.__hollowmere.renderer.getPixelRatio() }
  })
  log('frame time sample (swiftshader, software GL):', JSON.stringify(fps))

  await check(errors.length === 0, `console errors: ${errors.join(' | ')}`)
  log('PHASE5 WALK OK')
} catch (err) {
  await fail(String(err?.stack ?? err))
}
await browser.close()
