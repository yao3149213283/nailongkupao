import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
const [,, url, out, w = '1400', h = '1000', full = '1'] = process.argv
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' })
const page = await browser.newPage({ viewport: { width: +w, height: +h } })
await page.goto(url, { waitUntil: 'networkidle' }).catch(e => console.error(e.message))
await page.waitForTimeout(800)
await page.screenshot({ path: out, fullPage: full === '1' })
await browser.close()
console.log('shot', out)
