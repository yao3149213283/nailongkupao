// 按时间点连拍：node tools/play-shots.mjs "query" outPrefix "1000,3000,5000" [w] [h]
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const query = process.argv[2] || '?scene=play&bot'
const prefix = process.argv[3] || 'qa/shots/play'
const times = (process.argv[4] || '2000').split(',').map(Number)
const w = Number(process.argv[5] || 1280), h = Number(process.argv[6] || 720)
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
const errs = []
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()) })
await page.goto('http://127.0.0.1:8799/index.html' + query)
await page.waitForFunction(() => window.__NK && window.__NK.S.scene !== 'loading', null, { timeout: 30000 })
mkdirSync(prefix.split('/').slice(0, -1).join('/') || '.', { recursive: true })
let last = 0
for (const t of times) {
  await page.waitForTimeout(Math.max(0, t - last)); last = t
  await page.screenshot({ path: `${prefix}-${t}.png` })
  const info = await page.evaluate(() => window.__NK ? window.__NK.debugInfo() : null)
  console.log(t + 'ms', JSON.stringify({ scene: info.scene, status: info.status, fps: info.perf.fps, p95: info.perf.p95, audio: { state: info.audio.ctxState, voices: info.audio.activeVoices } }))
}
console.log('ERR', JSON.stringify(errs))
await browser.close()
