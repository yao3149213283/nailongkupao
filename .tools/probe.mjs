import { chromium } from 'playwright-core'
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' })
const page = await browser.newPage({ viewport: { width: 1000, height: 900 } })
await page.goto(process.argv[2])
await page.waitForFunction(() => !document.getElementById('out').textContent.startsWith('probing'), null, { timeout: 60000 })
console.log(await page.evaluate(() => document.getElementById('out').textContent))
await browser.close()
