// End-to-end smoke test. `pnpm build` must have produced dist/.
// Serves dist/, boots Hollowmere in headless Chromium, clicks "Click to begin", skips the prologue,
// walks, toggles the flashlight and map, pauses, visits every landmark, fails on any console error
// and writes screenshots to ./shots/ (override with SHOTS_DIR).
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const port = 4300 + Math.floor(Math.random() * 500)
const url = `http://127.0.0.1:${port}/`
const out = process.env.SHOTS_DIR ?? 'shots'
mkdirSync(out, { recursive: true })
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
let browser
const guard = setTimeout(() => fail('timed out'), 600_000)
function cleanup() {
  clearTimeout(guard)
  try { server.kill('SIGTERM') } catch {}
}
async function fail(msg) {
  console.error(`smoke: FAIL — ${msg}`)
  await browser?.close().catch(() => {})
  cleanup()
  process.exit(1)
}
async function waitForServer() {
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(url)).ok) return } catch {}
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error('preview server did not start')
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }
const snap = page => page.evaluate(() => {
  const g = window.__hollowmere
  return {
    state: g.state, paused: g.paused, x: g.player.x, z: g.player.z, yaw: g.player.yaw,
    stamina: g.player.stamina, battery: g.flashlight.battery.charge, lightOn: g.flashlight.battery.on,
    mapOpen: g.map.isOpen, pr: g.pixelRatio, tris: g.renderer.info.render.triangles, calls: g.renderer.info.render.calls,
    colliders: g.world.colliders.count, trees: g.world.treeCount,
  }
})
// Software GL is slow, so waits are measured in game seconds, not wall time.
const gameWait = (page, sec) => page.evaluate(async sec => {
  const g = window.__hollowmere
  const t = g.time
  while (g.time < t + sec) await new Promise(r => setTimeout(r, 40))
}, sec)
const IGNORED = /fonts\.(googleapis|gstatic)\.com|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION/i

try {
  await waitForServer()
  const args = ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']
  browser = await chromium.launch({ args }).catch(() => chromium.launch({ args, channel: 'chrome' }))
  const errors = []
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, locale: 'en-US' })
  const page = await ctx.newPage()
  page.on('console', m => m.type() === 'error' && !IGNORED.test(m.text()) && errors.push(m.text()))
  page.on('pageerror', e => errors.push(String(e)))
  page.on('requestfailed', r => !IGNORED.test(r.url() + (r.failure()?.errorText ?? '')) && errors.push(`request failed ${r.url()}`))
  page.on('response', r => r.status() >= 400 && !IGNORED.test(r.url()) && errors.push(`HTTP ${r.status()} ${r.url()}`))

  await page.goto(url)
  await page.waitForSelector('#begin', { timeout: 60_000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/01-title.png` })
  const title = await page.evaluate(() => ({ h1: document.querySelector('.flicker-title')?.textContent, begin: document.querySelector('#begin')?.textContent }))
  assert(title.h1 === 'Hollowmere' && title.begin === 'Click to begin', `title text wrong: ${JSON.stringify(title)}`)

  await page.click('#begin')
  // Phase 6: the survivor selection, then the bus-stop cutscene (fast-forwarded, then skipped)
  await page.waitForSelector('#survivor:not(.hidden) .sv-card.active', { timeout: 10_000 })
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${out}/01b-survivor.png` })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__hollowmere.state === 'cutscene', null, { timeout: 8000 })
  await gameWait(page, 1.0)
  await page.keyboard.press('Space')
  await gameWait(page, 0.6)
  await page.keyboard.press('Space')
  await page.waitForSelector('.prologue-title.show', { timeout: 10_000 })
  await page.waitForTimeout(5200)
  await page.screenshot({ path: `${out}/02-prologue.png` })
  const lines = await page.evaluate(() => document.querySelectorAll('.prologue-lines p.show').length)
  assert(lines >= 1, 'prologue lines did not fade in')
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.__hollowmere.state === 'intro', null, { timeout: 8000 })
  await gameWait(page, 1.6)
  await page.screenshot({ path: `${out}/03-intro-wake.png` })
  await gameWait(page, 3.5)
  await page.screenshot({ path: `${out}/04-act-card.png` })
  await page.waitForFunction(() => window.__hollowmere.state === 'playing', null, { timeout: 60_000 })
  await gameWait(page, 6)
  const subtitle = await page.evaluate(() => document.querySelector('#subtitle')?.textContent)
  assert(subtitle === 'No road. No signal. Only a ringing phone, somewhere far away.', `opening subtitle wrong: ${subtitle}`)
  await page.screenshot({ path: `${out}/05-playing-spawn.png` })

  // walk forward and run
  const a = await snap(page)
  await page.keyboard.down('KeyW')
  await gameWait(page, 1.5)
  await page.keyboard.down('ShiftLeft')
  await gameWait(page, 1.5)
  await page.keyboard.up('ShiftLeft')
  await page.keyboard.up('KeyW')
  const b = await snap(page)
  const moved = Math.hypot(b.x - a.x, b.z - a.z)
  assert(moved > 5, `player barely moved (${moved.toFixed(2)} m)`)
  assert(b.stamina < 1, 'running did not drain stamina')

  // flashlight + battery
  await page.keyboard.press('KeyF')
  await gameWait(page, 1.5)
  const c = await snap(page)
  assert(c.lightOn, 'flashlight did not switch on')
  assert(c.battery < 1, 'battery did not drain')
  await page.screenshot({ path: `${out}/06-flashlight.png` })

  // map: M opens, marker is at the real position, world keeps running
  await page.keyboard.press('KeyM')
  await gameWait(page, 0.6)
  const m = await page.evaluate(() => {
    const g = window.__hollowmere
    const mk = document.querySelector('.map-marker')
    return { open: g.map.isOpen, left: mk.style.left, top: mk.style.top, x: g.player.x, z: g.player.z, t: g.time, fallback: g.map.usingFallback }
  })
  assert(m.open, 'M did not open the map')
  assert(!m.fallback, 'map image failed to load')
  const expX = (m.x / 320) * 100 + 50
  const expY = (m.z / 180) * 100 + 50
  assert(Math.abs(parseFloat(m.left) - expX) < 1.5 && Math.abs(parseFloat(m.top) - expY) < 1.5, `marker ${m.left},${m.top} not at ${expX.toFixed(1)},${expY.toFixed(1)}`)
  await page.screenshot({ path: `${out}/07-map.png` })
  await gameWait(page, 0.5)
  const t2 = await page.evaluate(() => window.__hollowmere.time)
  assert(t2 > m.t + 0.3, 'world paused while the map was open')
  await page.keyboard.press('KeyM')

  // slot keys are inert
  await page.keyboard.press('Digit3')

  // landmarks: teleport to each and take a picture
  const spots = [
    ['lake', -112, 59, 0], ['bridge', -64, 44, 2.2], ['fountain', -16, 9, 0], ['house', -83, -33, 0],
    ['graveyard', 61, 8, 0], ['church', 112, -30, 0], ['grate', 48, 31, 0],
  ]
  for (const [name, x, z, yaw] of spots) {
    await page.evaluate(([x, z, yaw]) => {
      const g = window.__hollowmere
      g.player.place(x, z, yaw)
      g.skipToPlaying()
    }, [x, z, yaw])
    await gameWait(page, 1)
    await page.screenshot({ path: `${out}/lm-${name}.png` })
  }

  // pause
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  const p = await snap(page)
  assert(p.paused, 'Escape did not pause')
  await page.screenshot({ path: `${out}/08-pause.png` })
  await page.click('#resume')
  await page.waitForTimeout(300)
  assert(!(await snap(page)).paused, 'Resume did not unpause')
  const end = await snap(page)
  console.log(`smoke: moved ${moved.toFixed(1)} m, battery ${c.battery.toFixed(3)}, pixelRatio ${end.pr}, ${end.calls} draw calls, ${end.tris} tris, ${end.colliders} colliders, ${end.trees} trees`)

  await ctx.close()
  // phone layout
  const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  const pp = await phone.newPage()
  pp.on('pageerror', e => errors.push(String(e)))
  await pp.goto(url)
  await pp.waitForSelector('#begin', { timeout: 60_000 })
  await pp.tap('#begin')
  await pp.waitForTimeout(2200)
  await pp.evaluate(() => window.__hollowmere.skipToPlaying())
  await pp.waitForTimeout(1200)
  await pp.screenshot({ path: `${out}/09-phone.png` })
  assert(await pp.evaluate(() => !!document.querySelector('#touch .touch-buttons')), 'touch controls missing')
  await phone.close()

  if (errors.length) throw new Error(`console errors:\n  ${errors.join('\n  ')}`)
  await browser.close()
  cleanup()
  console.log(`smoke: OK — screenshots in ${out}/`)
} catch (err) {
  await fail(err?.message ?? String(err))
}
