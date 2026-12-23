// 性能采样：真实 rAF 帧间隔、长帧、JS 堆、粒子/声部峰值（无头 Edge，自动 bot 游玩）
import { chromium } from 'playwright-core'
import { writeFileSync, mkdirSync } from 'node:fs'
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const URL = 'http://127.0.0.1:8799/index.html'
const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--autoplay-policy=no-user-gesture-required'] })
const report = { when: new Date().toISOString(), env: { browser: 'Edge (headless) ' + browser.version(), note: '无头环境 rAF 不受 60Hz 垂直同步限制，fps 仅供参考；重点看帧间隔分位与长帧' }, runs: [] }
async function sample(name, ctxOpts, query, seconds) {
  const ctx = await browser.newContext(ctxOpts)
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)) })
  const t0 = Date.now()
  await page.goto(URL + query)
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene !== 'loading', null, { timeout: 30000 })
  const bootMs = Date.now() - t0
  await page.waitForFunction(() => window.__NK.S.scene === 'play', null, { timeout: 10000 })
  await page.evaluate(() => {
    window.__pf = { dts: [], t0: performance.now(), last: 0, mem0: performance.memory ? performance.memory.usedJSHeapSize : 0 }
    const loop = (ts) => {
      if (window.__pf.last) window.__pf.dts.push(ts - window.__pf.last)
      window.__pf.last = ts
      window.__pf.raf = requestAnimationFrame(loop)
    }
    window.__pf.raf = requestAnimationFrame(loop)
  })
  let peakParticles = 0, peakVoices = 0, peakEls = 0
  const steps = Math.ceil((seconds * 1000) / 400)
  for (let i = 0; i < steps; i++) {
    await page.waitForTimeout(400)
    const s = await page.evaluate(() => ({
      parts: window.__NK.view ? window.__NK.view.particles.length : 0,
      voices: window.__NK.audio.getStats().activeVoices,
      scene: window.__NK.S.scene
    }))
    peakParticles = Math.max(peakParticles, s.parts)
    peakVoices = Math.max(peakVoices, s.voices)
  }
  const res = await page.evaluate(() => {
    cancelAnimationFrame(window.__pf.raf)
    const d = window.__pf.dts.slice(5).sort((a, b) => a - b)
    const sum = d.reduce((a, b) => a + b, 0)
    const q = (p) => d[Math.min(d.length - 1, Math.floor(d.length * p))] || 0
    const mem1 = performance.memory ? performance.memory.usedJSHeapSize : 0
    const info = window.__NK.debugInfo()
    return {
      frames: d.length, spanMs: sum, avgMs: sum / d.length, fps: 1000 / (sum / d.length),
      p50: q(0.5), p95: q(0.95), p99: q(0.99), max: d[d.length - 1],
      over33: d.filter((x) => x > 33.4).length, over50: d.filter((x) => x > 50).length,
      heap0MB: +(window.__pf.mem0 / 1048576).toFixed(1), heap1MB: +(mem1 / 1048576).toFixed(1),
      status: info.status, errs: info.loadFailed, node: navigator.userAgent.includes('Headless')
    }
  })
  const row = { name, viewport: ctxOpts.viewport, dpr: ctxOpts.deviceScaleFactor, mobile: !!ctxOpts.isMobile, bootMs, seconds, peakParticles, peakVoices, ...res, errors: errs }
  report.runs.push(row)
  console.log(name, JSON.stringify({ bootMs, fps: +row.fps.toFixed(1), p50: +row.p50.toFixed(2), p95: +row.p95.toFixed(2), p99: +row.p99.toFixed(2), max: +row.max.toFixed(1), over33: row.over33, over50: row.over50, peakParticles, peakVoices, heap: `${row.heap0MB}→${row.heap1MB}MB`, dist: row.status && row.status.distM, errs: errs.length }))
  await ctx.close()
}
await sample('desktop-1280x720', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }, '?scene=play&bot&greedy&seed=2', 30)
await sample('mobile-844x390-dpr2', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, '?scene=play&bot&greedy&seed=2', 30)
await sample('desktop-1920x1080', { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }, '?scene=play&bot&greedy&seed=3', 20)
mkdirSync('qa', { recursive: true })
writeFileSync('qa/perf-report.json', JSON.stringify(report, null, 2))
console.log('written qa/perf-report.json')
await browser.close()
