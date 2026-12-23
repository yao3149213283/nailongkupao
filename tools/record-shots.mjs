// 新纪录结算 & 死亡瞬间截图：best 预设 10，业余操作拿 200+ 分
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const OUT = 'qa/flow'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', args: ['--autoplay-policy=no-user-gesture-required'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(e.message))
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
await page.addInitScript(() => {
  localStorage.setItem('nk_save_v1', JSON.stringify({ v: 1, best: 10, bestDist: 20, totalCoins: 5, runs: 3, audio: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9, muted: false }, reduceMotion: false, seenHowto: true }))
})
await page.goto('http://127.0.0.1:8799/index.html?scene=play&seed=5')
await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'play')
await page.waitForTimeout(1250)
await page.keyboard.press('Space')
await page.waitForTimeout(330)
await page.keyboard.press('Space') // 二段跳吃高处奶糖
await page.waitForTimeout(1250)
await page.screenshot({ path: OUT + '/13-play-arc.png' })
// 等死亡瞬间
await page.waitForFunction(() => window.__NK.run.phase === 'dead', null, { timeout: 8000 }).catch(() => {})
await page.waitForTimeout(120)
await page.screenshot({ path: OUT + '/14-dying.png' })
const dying = await page.evaluate(() => window.__NK.debugInfo())
await page.waitForFunction(() => window.__NK.S.scene === 'result', null, { timeout: 8000 }).catch(() => {})
await page.waitForTimeout(1300)
await page.screenshot({ path: OUT + '/15-result-newrecord.png' })
const res = await page.evaluate(() => window.__NK.debugInfo())
console.log(JSON.stringify({ dying: { scene: dying.scene, status: dying.status }, result: { scene: res.scene, meta: res.meta, best: res.data.best, score: res.status && res.status.score }, errs }))
await browser.close()
