// 快速冒烟：打开页面→等首页→截图→看控制台错误
// 用法：node .tools/smoke.mjs [query] [outPrefix] [w] [h]
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const query = process.argv[2] || ''
const out = process.argv[3] || 'qa/smoke/home'
const w = Number(process.argv[4] || 1280), h = Number(process.argv[5] || 720)
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
const errs = []
page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()) })
page.on('requestfailed', (r) => errs.push('REQFAIL ' + r.url()))
await page.goto('http://127.0.0.1:8799/index.html' + query)
await page.waitForFunction(() => window.__NK && window.__NK.S.scene !== 'loading', null, { timeout: 30000 }).catch((e) => errs.push('BOOT TIMEOUT'))
await page.waitForTimeout(900)
const info = await page.evaluate(() => window.__NK ? window.__NK.debugInfo() : null)
mkdirSync(out.split('/').slice(0, -1).join('/') || '.', { recursive: true })
await page.screenshot({ path: out + '.png' })
console.log(JSON.stringify({ info, errs }, null, 1))
await browser.close()
