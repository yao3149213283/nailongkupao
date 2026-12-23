// 美术验收截图：各章纯场景（?clean 无 HUD）、灰度图、小屏
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const OUT = 'qa/art'
mkdirSync(OUT, { recursive: true })
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const URL = 'http://127.0.0.1:8799/index.html'
const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--autoplay-policy=no-user-gesture-required'] })
const errs = []
// 1) 各章 clean 场景（bot 自动跑，关掉 HUD 与文字提示）
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errs.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 140)) })
  await page.goto(URL + '?scene=play&bot&greedy&seed=2&clean')
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'play', null, { timeout: 30000 })
  const plan = [[12000, 0], [25500, 1], [37500, 2], [50500, 3], [65000, 4], [79000, 5], [95000, 6]]
  let last = 0
  for (const [t, ch] of plan) {
    await page.waitForTimeout(Math.max(0, t - last)); last = t
    const c = await page.evaluate(() => window.__NK.run.chapter)
    if (c !== ch) { await page.waitForFunction((ch) => window.__NK.run.chapter === ch && window.__NK.run.phase === 'run', ch, { timeout: 16000 }).catch(() => {}); await page.waitForTimeout(600) }
    await page.screenshot({ path: `${OUT}/scene-ch${ch + 1}.png` })
    console.log('scene ch', ch + 1, 'dist', await page.evaluate(() => Math.floor(window.__NK.run.distM)))
  }
  // 灰度对照（当前章）
  await page.evaluate(() => { document.getElementById('game').style.filter = 'grayscale(1)' })
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${OUT}/scene-last-gray.png` })
  await page.evaluate(() => { document.getElementById('game').style.filter = '' })
  await ctx.close()
}
// 2) 小屏（手机横屏 844x390）
{
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, mobile: true, hasTouch: true })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errs.push(e.message))
  await page.goto(URL + '?seed=21')
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'home', null, { timeout: 30000 })
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${OUT}/small-home-844x390.png` })
  await page.goto(URL + '?scene=play&bot&seed=8')
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'play', null, { timeout: 30000 })
  await page.waitForTimeout(6200)
  await page.screenshot({ path: `${OUT}/small-play-844x390.png` })
  await ctx.close()
}
// 3) 减少动态模式
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await page.addInitScript(() => localStorage.setItem('nk_save_v1', JSON.stringify({ v: 2, best: 0, bestDist: 0, totalCoins: 0, runs: 3, totalScore: 0, totalDist: 0, totalLaughs: 0, chestTotal: 0, maxComboBest: 0, board: [], missions: { date: '', items: [] }, audio: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9, muted: false }, reduceMotion: true, seenHowto: true })))
  await page.goto(URL + '?scene=play&bot&seed=8')
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'play', null, { timeout: 30000 })
  await page.waitForTimeout(5200)
  const n = await page.evaluate(() => window.__NK.view.particles.length)
  await page.screenshot({ path: `${OUT}/reduced-motion-play.png` })
  console.log('reduced-motion particles', n)
  await ctx.close()
}
console.log('ERR', JSON.stringify(errs.slice(0, 5)))
await browser.close()
