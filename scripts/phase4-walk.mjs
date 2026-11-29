// Phase 4 walkthrough: Bell Key -> church interior, church hiding, the false panel and the booth, five
// coins -> Holy Ray & ward, the dial (real 1 key), one-by-one church waves striking the ward, and
// Endings 1 (RESCUED), 4 (BAD CALL) and 2 (RESCUED, BUT NOT ALONE), each followed by a clean Retry.
// Usage: URL=http://127.0.0.1:3000/ node scripts/phase4-walk.mjs
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
const url = process.env.URL ?? 'http://127.0.0.1:3000/'
const out = process.env.SHOTS_DIR ?? '/tmp/p4shots'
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
  console.error('PHASE4 WALK FAIL:', msg)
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
/** Stand next to an interactable (offset dx/dz), face it, wait for its prompt and use it. */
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
      if (cur !== id) return { err: `wanted ${id} but the prompt is ${cur} ${JSON.stringify({ px: p.x, pz: p.z, ix: it.x, iz: it.z, avail: it.available?.(), zone: p.zone?.id, busy: g.quest.busy, state: g.state })}` }
      const prompt = g.interactions.prompt()
      if (!g.quest.handleInteract()) g.interactions.use()
      return { ok: true, prompt }
    },
    { id, ...opts },
  )
  if (res.err) await fail(res.err)
  return res
}
const church = () =>
  ev(() => {
    const g = window.__hollowmere
    const r = g.sanctuary.rules
    const a = g.stealth.churchAttacker
    return {
      state: g.state,
      zone: g.player.zone?.id ?? 'world',
      entered: r.entered,
      panel: r.panelRevealed,
      sockets: r.socketed.size,
      ray: r.ray,
      ward: r.shieldActive,
      safe: r.safe,
      inBooth: r.inBooth,
      call: r.callPhase,
      left: Math.round(r.arrivalLeft),
      wave: r.assault.wave,
      attacker: a ? { kind: a.kind, state: a.state, vis: a.visible } : null,
      ending: r.endingId,
      gold: g.quest.progress.gold,
      dial: g.ui.dialOpen,
      caught: g.stealth.caught,
      hidden: g.stealth.hidden,
    }
  })
/** Bell Key in hand: unlock the doors for real and let the auto-entry carry you in. */
async function intoChurch() {
  await ev(() => {
    const g = window.__hollowmere
    const ids = window.__keyIds
    for (const id of ids) g.quest.progress.giveKey(id)
  })
  await useAt('gate_church_doors', { dz: 2.2 })
  await until(() => window.__hollowmere.player.zone?.id === 'church' && !window.__hollowmere.quest.busy, null, 15000)
  await idle()
}
/** Panel open, coins socketed from inside the booth, the ray all the way down. */
async function awaken(gold) {
  await useAt('church-panel', { dz: 1.0 })
  await ev(gold => {
    const g = window.__hollowmere
    for (const id of window.__coinIds) {
      g.quest.progress.giveCoin(id)
      g.quest.powers.give(id)
    }
    g.quest.progress.addGold(gold)
  }, gold)
  await wait(1.4)
  await useAt('booth-socket', { dx: 1.3, dz: 0 })
  await until(() => window.__hollowmere.sanctuary.rules.ray === 'active', null, 20000)
}
async function dialWithKey(digit) {
  await useAt('booth-phone', { dx: 0, dz: 0.9 })
  await until(() => window.__hollowmere.ui.dialOpen, null, 5000)
  await page.keyboard.press(`Digit${digit}`)
  await until(() => window.__hollowmere.sanctuary.rules.callPhase !== 'idle' || window.__hollowmere.sanctuary.rules.endingId, null, 5000)
}
async function endingCard() {
  await until(() => !document.getElementById('ending').classList.contains('hidden'), null, 30000)
  return ev(() => {
    const e = document.getElementById('ending')
    return {
      title: e.querySelector('.end-title').textContent,
      line: e.querySelector('.end-line').textContent,
      font: getComputedStyle(e.querySelector('.end-title')).fontFamily,
      retry: document.getElementById('retry').textContent,
      state: window.__hollowmere.state,
    }
  })
}
async function afterRetry(tag) {
  await until(() => document.getElementById('ending').classList.contains('hidden') && ['intro', 'playing'].includes(window.__hollowmere.state), null, 15000)
  await page.waitForTimeout(600)
  const s = await ev(() => {
    const g = window.__hollowmere
    const r = g.sanctuary.rules
    const parts = g.world.rig.parts.church
    return {
      zone: g.player.zone?.id ?? null,
      entered: r.entered,
      panel: r.panelRevealed || parts.panel.opened,
      sockets: r.socketed.size,
      ray: r.ray,
      call: r.callPhase,
      ending: r.endingId,
      waves: r.assault.wave,
      church: Object.values(g.stealth.churchMonsters).some(m => m.active),
      village: Object.values(g.stealth.monsters).some(m => m.state !== 'dormant'),
      gold: g.quest.progress.gold,
      coins: g.quest.progress.coins.size,
      keys: g.quest.progress.keys.size,
      doors: g.world.rig.gates.church_doors.open,
      silenced: g.audio.phoneSilenced,
      ward: !document.getElementById('ward-hud').classList.contains('hidden'),
      callHud: !document.getElementById('call-hud').classList.contains('hidden'),
      dial: g.ui.dialOpen,
    }
  })
  log(`after retry (${tag}):`, JSON.stringify(s))
  await check(
    s.zone === null && !s.entered && !s.panel && s.sockets === 0 && s.ray === 'dormant' && s.call === 'idle' && !s.ending && s.waves === 0 && !s.church && !s.village,
    `retry left church state: ${JSON.stringify(s)}`,
  )
  await check(s.gold === 0 && s.coins === 0 && s.keys === 0 && !s.doors && !s.silenced && !s.ward && !s.callHud && !s.dial, `retry left progress/HUD: ${JSON.stringify(s)}`)
  await ev(() => window.__hollowmere.skipToPlaying())
  await page.waitForTimeout(300)
}

try {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__hollowmere && !document.getElementById('loader'), null, { timeout: 120000 })
  await page.click('#begin')
  await ev(() => window.__hollowmere.skipToPlaying())
  await page.waitForTimeout(1200)
  await wait(1.0)
  await ev(() => {
    const g = window.__hollowmere
    window.__spy = { strike: 0, ray: 0, head: 0, dial: 0, step: 0 }
    const wrap = (name, key) => {
      const orig = g.audio[name]
      g.audio[name] = function (...a) {
        window.__spy[key]++
        return orig.apply(this, a)
      }
    }
    wrap('wardStrike', 'strike')
    wrap('holyRayStrike', 'ray')
    wrap('headlights', 'head')
    wrap('dialRing', 'dial')
    wrap('monsterStep', 'step')
    window.__coinIds = ['coin_water', 'coin_earth', 'coin_ember', 'coin_air', 'coin_bell']
  })
  const ids = await ev(() => [...window.__hollowmere.interactions.list.keys()])
  const hides = ids.filter(k => k.startsWith('hide-'))
  log('hide interactables:', hides.length, hides.filter(h => h.includes('church')).join(', '))
  await check(hides.length === 10, `expected 7 village + 3 church hide spots, got ${hides.length}`)
  // the real key ids, straight from the lock table
  await ev(() => {
    const g = window.__hollowmere
    window.__keyIds = ['bridge_gate', 'fountain_gate', 'house_door', 'graveyard_gate', 'church_doors'].map(c => g.quest.progress.lock(c).keyId)
  })
  // ---- 1. Bell Key -> church interior ----------------------------------------------------------
  const before = await ev(() => window.__hollowmere.interactions.list.get('gate_church_doors') && window.__hollowmere.world.rig.gates.church_doors.open)
  await check(before === false, 'church doors should start locked')
  await intoChurch()
  let c = await church()
  log('inside:', JSON.stringify(c))
  await check(c.zone === 'church' && c.entered, 'did not enter the church')
  const ring = await ev(() => {
    const g = window.__hollowmere
    const a = g.audio
    const CI = g.world.pockets.church
    void CI
    const it = g.interactions.list
    const door = it.get('church-exit')
    const panel = it.get('church-panel')
    return { door: a.phoneLoudnessAt(door.x, door.z), confessional: a.phoneLoudnessAt(panel.x, panel.z), pos: a.phonePos }
  })
  log('phone loudness: door', ring.door.toFixed(3), '-> confessional', ring.confessional.toFixed(3))
  await check(ring.confessional > ring.door * 3, 'the ring should be distinctly louder at the confessional')
  await shot('01-nave')
  // ---- 2. hide in the pews and on the tower stairs with E, stay in the church -------------------
  for (const id of ['church_pew', 'church_tower', 'church_confessional']) {
    await useAt(`hide-${id}`, { dz: 0.4 })
    await until(id => window.__hollowmere.stealth.hiding.spotId === id, id, 5000)
    const hv = await ev(() => document.getElementById('hide-view').className)
    await wait(0.6)
    await shot(`02-hide-${id}`)
    await page.keyboard.press('KeyE')
    await until(() => !window.__hollowmere.stealth.hidden, null, 5000)
    const z = await ev(() => window.__hollowmere.player.zone?.id)
    log(`hid in ${id} (${hv}) and came out in zone`, z)
    await check(z === 'church', `left ${id} into the wrong zone: ${z}`)
  }
  // ---- 3. the false panel and the booth ---------------------------------------------------------
  await wait(0.5)
  const panelPrompt = await useAt('church-panel', { dz: 1.0 })
  log('panel prompt:', panelPrompt.prompt)
  await wait(1.6)
  c = await church()
  await check(c.panel, 'panel not revealed')
  const clue = await ev(() => document.getElementById('clue-banner').textContent)
  log('clue:', clue)
  await shot('03-panel-open')
  // ---- 4. five coins -> Holy Ray and the ward ---------------------------------------------------
  await ev(() => {
    const g = window.__hollowmere
    for (const id of window.__coinIds) {
      g.quest.progress.giveCoin(id)
      g.quest.powers.give(id)
    }
    g.quest.progress.addGold(2)
  })
  const sock = await useAt('booth-socket', { dx: 1.3, dz: 0 })
  log('socket prompt:', sock.prompt)
  await wait(1.5)
  await shot('04-ray-charging')
  await until(() => window.__hollowmere.sanctuary.rules.ray === 'active', null, 20000)
  await wait(0.5)
  c = await church()
  const banner = await ev(() => document.getElementById('threat-banner').textContent)
  const wardText = await ev(() => document.getElementById('ward-hud').textContent)
  log('ray active:', JSON.stringify({ ward: c.ward, safe: c.safe, inBooth: c.inBooth }), '| banner:', banner, '| ward HUD:', wardText)
  await check(c.ward && c.safe && c.inBooth, 'ward should protect the player inside the booth')
  await check(/HOLY RAY/i.test(banner), 'Holy Ray warning missing')
  await shot('05-holy-ray')
  // the sky pillar is visible from outside too (look at the booth from the nave)
  // ---- 5. dial FAMILY with the real 1 key --------------------------------------------------------
  await dialWithKey(1)
  c = await church()
  log('dialing:', JSON.stringify({ call: c.call, gold: c.gold }))
  await check(c.call === 'dialing' && c.gold === 1, 'family call did not cost exactly one gold coin')
  await shot('06-dial')
  await until(() => window.__hollowmere.sanctuary.rules.callPhase === 'connected', null, 10000)
  c = await church()
  const callHud = await ev(() => document.getElementById('call-hud').textContent)
  log('connected:', callHud, '| left', c.left)
  await check(c.left >= 45 && c.left <= 50, `family should arrive after ~50s, got ${c.left}`)
  // ---- 6. the first hunter comes through the doors and strikes the ward --------------------------
  await until(() => !!window.__hollowmere.stealth.churchAttacker, null, 20000)
  c = await church()
  log('wave', c.wave, JSON.stringify(c.attacker))
  await check(c.wave === 1, 'first wave missing')
  await wait(2)
  await shot('07-wave-1')
  await until(() => window.__spy.strike > 0, null, 40000)
  c = await church()
  log('ward struck', await ev(() => window.__spy.strike), 'times; caught:', c.caught, 'safe:', c.safe)
  await check(!c.caught && c.safe, 'the ward did not hold')
  const count = await ev(() => Object.values(window.__hollowmere.stealth.churchMonsters).filter(m => m.active).length)
  await check(count === 1, `expected exactly one church hunter at a time, got ${count}`)
  await shot('08-strike')
  // let the first hunter go and the second come (one by one)
  await until(() => window.__hollowmere.sanctuary.rules.assault.wave >= 2, null, 60000)
  c = await church()
  log('wave', c.wave, JSON.stringify(c.attacker))
  // ---- 7. Ending 1: RESCUED --------------------------------------------------------------------
  await ev(() => (window.__hollowmere.sanctuary.rules.arrivalLeft = 1.5))
  await until(() => window.__hollowmere.sanctuary.rules.callPhase === 'arrived', null, 10000)
  await wait(0.9)
  await shot('09-headlights')
  let e = await endingCard()
  log('ending:', JSON.stringify(e))
  await check(e.title === 'RESCUED' && e.line === 'Somebody came.' && /Special Elite/.test(e.font) && e.retry === 'Retry' && e.state === 'ended', 'RESCUED card wrong')
  await check((await ev(() => window.__spy.head)) > 0, 'headlights cue missing')
  await shot('10-rescued')
  await page.waitForTimeout(1400)
  await page.keyboard.press('Enter')
  await afterRetry('rescued')
  // ---- 8. Ending 4: BAD CALL (the friend does not pick up, no gold left) --------------------------
  await intoChurch()
  await awaken(1)
  await ev(() => {
    window.__rand = Math.random
    Math.random = () => 0.99
  })
  await dialWithKey(2)
  e = await endingCard()
  await ev(() => (Math.random = window.__rand))
  log('ending:', JSON.stringify(e))
  await check(e.title === 'BAD CALL' && e.line === 'No one picked up.', 'BAD CALL card wrong')
  await shot('11-bad-call')
  await page.waitForTimeout(600)
  await page.click('#retry')
  await afterRetry('bad call')
  // ---- 9. Ending 2: RESCUED, BUT NOT ALONE (the wrong voice) ---------------------------------------
  await intoChurch()
  await awaken(1)
  await ev(() => {
    window.__rand = Math.random
    Math.random = () => 0.1
  })
  await dialWithKey(2)
  await ev(() => (Math.random = window.__rand))
  await until(() => window.__hollowmere.sanctuary.rules.callPhase === 'connected', null, 10000)
  c = await church()
  log('friend connected:', JSON.stringify({ left: c.left, tainted: await ev(() => window.__hollowmere.sanctuary.rules.tainted) }))
  await check(c.left >= 30 && c.left <= 35, `friend should arrive after ~35s, got ${c.left}`)
  await ev(() => (window.__hollowmere.sanctuary.rules.arrivalLeft = 1))
  e = await endingCard()
  log('ending:', JSON.stringify(e))
  await check(e.title === 'RESCUED, BUT NOT ALONE' && e.line === 'Who did I really call?', 'RESCUED, BUT NOT ALONE card wrong')
  await shot('12-not-alone')
  await page.waitForTimeout(1400)
  await page.keyboard.press('Enter')
  await afterRetry('not alone')
  await check(errors.length === 0, `console errors: ${errors.join(' | ')}`)
  log('PHASE 4 WALK OK — screenshots in', out)
  await browser.close()
} catch (err) {
  await fail(String(err?.stack ?? err))
}
