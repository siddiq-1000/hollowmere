// Phase 6 walkthrough: the survivor selection (keyboard + click), the bus-stop kidnap cutscene
// (every beat, fast-forward and skip), the prologue -> the wake-up by the lake, the survivor's
// voice (pain cues and the repeating panic lines), Retry keeping the survivor, "Change survivor"
// re-offering the choice, voices disposed on reset and GPU memory flat across runs.
// Usage: URL=http://127.0.0.1:3000/ node scripts/phase6-walk.mjs
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
const url = process.env.URL ?? 'http://127.0.0.1:3000/'
const out = process.env.SHOTS_DIR ?? '/tmp/p6shots'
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
  console.error('PHASE6 WALK FAIL:', msg)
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
const until = (fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 60 })
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
const stats = () => ev(() => window.__hollowmere.phase6.stats)
const state = () => ev(() => window.__hollowmere.state)
/**
 * Run the cutscene at its own pace until cutscene time `at`, hold the timeline still for the
 * screenshot (screenshots are slow under swiftshader), then let it run on.
 */
const atTime = async (at, name) => {
  await until(
    at => {
      const g = window.__hollowmere
      const cs = g.phase6.cutscene
      if (g.state !== 'cutscene') return true
      if (cs.t >= at) {
        cs.rate = 0
        return true
      }
      return false
    },
    at,
    60000,
  )
  await shot(name)
  await ev(() => {
    const cs = window.__hollowmere.phase6.cutscene
    if (cs.rate === 0) cs.rate = 1
  })
}

await page.goto(url)
await page.waitForSelector('#begin', { timeout: 60_000 })
await page.evaluate(() => localStorage.removeItem('hollowmere.survivor.v1'))
await page.waitForTimeout(800)
await page.click('#begin')

// 1. the survivor selection
await until(() => window.__hollowmere.state === 'select')
await page.waitForSelector('#survivor:not(.hidden) .sv-card.active')
await wait(1.2)
let s = await stats()
await check(s.chosen === null && s.gender === 'male', `fresh selection should highlight male and choose nothing: ${JSON.stringify(s)}`)
await check((await ev(() => window.__hollowmere.survivor)) === null, 'survivor set before choosing')
await shot('01-select-male')
log('select screen up, male highlighted, nothing chosen yet')
await page.keyboard.press('ArrowRight')
await wait(1.4)
await check((await ev(() => window.__hollowmere.ui.survivorHighlight)) === 'female', 'ArrowRight did not highlight female')
await check((await ev(() => window.__hollowmere.phase6.stage.highlighted)) === 'female', 'stage did not follow the highlight')
await shot('02-select-female')
log('ArrowRight -> female highlighted (card + preview)')
await page.keyboard.press('ArrowLeft')
await wait(0.3)
await check((await ev(() => window.__hollowmere.ui.survivorHighlight)) === 'male', 'ArrowLeft did not go back to male')
await page.keyboard.press('KeyD')
await wait(0.3)
await page.keyboard.press('Enter')
await until(() => window.__hollowmere.state === 'cutscene')
await check((await ev(() => window.__hollowmere.survivor)) === 'female', 'Enter did not choose female')
await check((await ev(() => localStorage.getItem('hollowmere.survivor.v1'))) === 'female', 'choice not persisted')
log('Enter -> female chosen, persisted, cutscene running')

// 2. the bus-stop cutscene at its own pace
const cap0 = await ev(() => window.__hollowmere.ui.cutsceneCaption)
await check(/bus/i.test(cap0), `bus-stop caption missing: ${cap0}`)
await atTime(1.8, '03-busstop')
await atTime(6.0, '04-signal')
const phone = await ev(() => ({ bars: document.querySelectorAll('#cutscene .cs-bars i.on').length, dead: document.querySelector('#cutscene .cs-phone').classList.contains('dead') }))
await check(phone.bars === 0 && phone.dead, `signal should have dropped to NO SERVICE: ${JSON.stringify(phone)}`)
await atTime(8.6, '05-stalk')
const scene = await ev(() => window.__hollowmere.audio.activeSceneSounds)
await check(scene >= 1, 'lamp buzz is not playing')
await atTime(9.95, '06-lunge')
await check((await ev(() => window.__hollowmere.phase6.log.length === 0 && document.querySelector('#voice-sub').textContent)) === 'Ooh\u2014!', 'no gendered gasp at the lunge')
await atTime(11.2, '07-headlights')
await atTime(11.75, '08-black')
await check((await ev(() => window.__hollowmere.audio.activeSceneSounds)) === 0, 'cutscene sounds not stopped at the cut to black')
const hist = await ev(() => window.__hollowmere.phase6.cutscene.history.join(','))
log('cutscene beats', hist)
await until(() => window.__hollowmere.state === 'prologue')
await page.waitForSelector('.prologue-title.show', { timeout: 10_000 })
await check(hist.startsWith('busstop,signal,stalk,lunge,headlights,black'), `beats out of order: ${hist}`)
await check((await ev(() => window.__hollowmere.phase6.stageActive)) === false, 'stage still active after the cutscene')
log('cutscene -> prologue text')
await wait(1.5)
await page.keyboard.press('Space')
await until(() => window.__hollowmere.state === 'intro', null, 10000)
const wake = await ev(() => {
  const g = window.__hollowmere
  const sp = g.world.anchors.spawn
  return { d: Math.hypot(g.player.x - sp.x, g.player.z - sp.z), yaw: g.player.yaw }
})
await check(wake.d < 0.01, `did not wake at the lake spawn: ${JSON.stringify(wake)}`)
await wait(2.2)
await shot('09-wake')
log('prologue -> wake-up by the lake facing the bridge')
await ev(() => window.__hollowmere.skipToPlaying())
await check((await state()) === 'playing', 'not playing')
await check((await ev(() => window.__hollowmere.survivor)) === 'female', 'survivor lost by the time play began')

// 3. pain cues
let sub = await ev(() => {
  const g = window.__hollowmere
  g.phase6.pain('hit', true)
  return { t: g.ui.voiceLineText, k: g.ui.voiceLineKind }
})
await check(sub.t === 'Ouch!' && sub.k === 'pain', `pain subtitle wrong: ${JSON.stringify(sub)}`)
await shot('10-pain')
s = await stats()
await check(s.audio.pain >= 2 && s.voice.pains >= 1, `pain voice not synthesised: ${JSON.stringify(s)}`)
const suppressed = await ev(() => {
  const p6 = window.__hollowmere.phase6
  p6.pain('hit', true)
  return p6.pain('jolt')
})
await check(suppressed === false, 'a second cry inside the cooldown should be held back')
await wait(1.6)
await check((await ev(() => (window.__hollowmere.phase6.pain('jolt'), window.__hollowmere.ui.voiceLineText))) === 'Ooh\u2014!', 'jolt subtitle wrong')
// stumble: running out of breath (after the cry cooldown)
await wait(1.6)
await ev(() => {
  const p = window.__hollowmere.player
  p.stamina = 0
  p.exhausted = true
})
await wait(0.3)
await check((await ev(() => window.__hollowmere.phase6.log.some(e => e.text === 'Ngh!'))) === true, 'no stumble cry on exhaustion')
log('pain cues: Ouch! / Ooh\u2014! / Ngh! with cooldown')

// 4. repeating panic lines while distressed (exhausted + shaken)
const panicsBefore = await ev(() => {
  const g = window.__hollowmere
  const d = g.phase6.voice
  d.lineIndex = 0
  d.untilPanic = 0.2
  g.phase6.log.length = 0
  return d.stats.panics
})
await until(n => window.__hollowmere.phase6.voice.stats.panics > n, panicsBefore, 15000)
sub = await ev(() => ({ t: window.__hollowmere.ui.voiceLineText, k: window.__hollowmere.ui.voiceLineKind, font: getComputedStyle(document.querySelector('#voice-sub')).fontFamily }))
await check(sub.t === 'Why am I here?' && sub.k === 'panic' && /Special Elite/.test(sub.font), `first panic line wrong: ${JSON.stringify(sub)}`)
await shot('11-panic')
for (const want of ['I have to go home...', 'Is there any way to get out of this place?', 'Why am I here?']) {
  await ev(() => {
    window.__hollowmere.phase6.voice.untilPanic = 0.1
  })
  await until(w => window.__hollowmere.ui.voiceLineText === w, want, 15000)
}
s = await stats()
await check(s.voice.panics >= 4 && s.audio.murmur >= 4 && s.audio.breath >= 4, `panic lines missing murmur/breath: ${JSON.stringify(s)}`)
log('panic lines cycle and repeat, each with a murmur and a breath', JSON.stringify(s.audio))

// 5. caught -> Retry keeps the survivor; voices stop
await ev(() => {
  const p = window.__hollowmere.player
  p.stamina = 1
  p.exhausted = false
})
await check(
  (await ev(() => {
    const g = window.__hollowmere
    g.stealth.onCaught({ x: g.player.x + 1, z: g.player.z })
    return g.ui.voiceLineText
  })) === 'Ouch!',
  'no cry when caught',
)
await page.waitForSelector('#ending:not(.hidden) #retry', { timeout: 20000 })
await check(await page.isVisible('#change-survivor'), 'Change survivor button missing on the ending card')
await wait(1.4)
await shot('12-caught')
await page.click('#retry')
await until(() => ['intro', 'playing'].includes(window.__hollowmere.state), null, 10000)
s = await stats()
await check(s.gender === 'female' && s.chosen === 'female', `Retry lost the survivor: ${JSON.stringify(s)}`)
await check(s.audio.active === 0 && s.audio.scene === 0 && s.voice.pains === 0 && s.lineIndex === 0, `voices not reset on Retry: ${JSON.stringify(s)}`)
log('Retry -> wake-up again, still female, voices disposed')
// baseline: the stage (select + bus stop) and the village have both been drawn by now
const mem0 = await ev(() => window.__hollowmere.gpuMemory)

// 6. Change survivor -> select again -> male -> cutscene skipped (two presses) -> wake-up
await ev(() => window.__hollowmere.skipToPlaying())
await ev(() => window.__hollowmere.stealth.onCaught({ x: window.__hollowmere.player.x + 1, z: window.__hollowmere.player.z }))
await page.waitForSelector('#ending:not(.hidden) #change-survivor', { timeout: 20000 })
await wait(1.4)
await page.click('#change-survivor')
await until(() => window.__hollowmere.state === 'select')
await wait(0.8)
await check((await ev(() => window.__hollowmere.phase6.choice.chosen)) === null, 'Change survivor should re-offer the choice')
await check((await ev(() => window.__hollowmere.ui.survivorHighlight)) === 'female', 'the last survivor should be highlighted')
await shot('13-reselect')
await page.click('.sv-card[data-gender="male"]')
await until(() => window.__hollowmere.state === 'cutscene')
await check((await ev(() => window.__hollowmere.survivor)) === 'male', 'click did not choose male')
await wait(1.2)
await page.keyboard.press('Space')
await wait(0.1)
await check((await ev(() => window.__hollowmere.phase6.cutscene.fastForwarding)) === true, 'first press should fast-forward')
await shot('14-fastforward')
await wait(0.4)
await page.keyboard.press('Space')
await until(() => window.__hollowmere.state === 'intro', null, 10000)
const h2 = await ev(() => window.__hollowmere.phase6.cutscene.history.join(','))
await check(h2.endsWith('black,done') && (await ev(() => window.__hollowmere.audio.activeSceneSounds)) === 0, `skip did not cut cleanly: ${h2}`)
log('Change survivor -> male by click -> fast-forward -> skip -> wake-up (no prologue repeat)', h2)
await wait(2.5)
await ev(() => window.__hollowmere.skipToPlaying())
await ev(() => window.__hollowmere.phase6.pain('hit', true))
await wait(0.2)
s = await stats()
await check(s.gender === 'male' && s.voice.pains === 1, `male voice not used: ${JSON.stringify(s)}`)

// 7. GPU memory flat and the stage built only once
await ev(() => window.__hollowmere.stealth.onCaught({ x: window.__hollowmere.player.x + 1, z: window.__hollowmere.player.z }))
await page.waitForSelector('#ending:not(.hidden) #change-survivor', { timeout: 20000 })
await wait(1.4)
await page.click('#change-survivor')
await until(() => window.__hollowmere.state === 'select')
await page.waitForTimeout(700)
await page.keyboard.press('Enter')
await until(() => window.__hollowmere.state === 'cutscene')
await page.waitForTimeout(500)
await page.keyboard.press('Escape')
await until(() => window.__hollowmere.phase6.cutscene.skipped)
await until(() => window.__hollowmere.state === 'intro', null, 10000)
await wait(1)
const mem1 = await ev(() => window.__hollowmere.gpuMemory)
s = await stats()
log('gpu memory', JSON.stringify(mem0), '->', JSON.stringify(mem1), 'stage builds', s.stageBuilds)
await check(s.stageBuilds === 1, 'stage rebuilt')
await check(mem1.geometries <= mem0.geometries + 2 && mem1.textures <= mem0.textures + 1, 'GPU memory grew across survivor changes')

// 8. skipToPlaying straight from the title still works (other walks rely on it)
await page.reload()
await page.waitForSelector('#begin', { timeout: 60_000 })
await page.click('#begin')
await ev(() => window.__hollowmere.skipToPlaying())
const sk = await ev(() => ({ st: window.__hollowmere.state, sv: window.__hollowmere.survivor, sel: window.__hollowmere.ui.survivorVisible, cs: window.__hollowmere.ui.cutsceneVisible }))
await check(sk.st === 'playing' && sk.sv === 'male' && !sk.sel && !sk.cs, `skipToPlaying from select broke: ${JSON.stringify(sk)}`)
log('skipToPlaying from the selection -> playing as the remembered survivor', JSON.stringify(sk))

await check(errors.length === 0, `page errors: ${errors.join(' | ')}`)
console.log('PHASE6 WALK OK')
await browser.close()
