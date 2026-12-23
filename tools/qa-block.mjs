// 碰撞规则实测（浏览器端）：
//  1) 落闸：被顶住不秒死 → 顶出画面才死；按住 ↓ 滑铲脱身 → 自动跑回原位（顶退很远也能脱身）
//  2) 小怪 / 木箱：正面碰到直接出局（不再顶退）；从上方越过可以存活
// 用页面内注入单个障碍的方式保证可复现（正常流程由 Node 规则测试覆盖）。
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
const OUT = 'qa/block'
mkdirSync(OUT, { recursive: true })
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const URL = 'http://127.0.0.1:8799/index.html'
const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--autoplay-policy=no-user-gesture-required'] })
const report = { when: new Date().toISOString(), checks: [], errors: [], pass: 0, fail: 0, samples: {} }
function chk(name, ok, detail) { report.checks.push({ name, ok: !!ok, detail }); if (ok) report.pass++; else report.fail++; console.log((ok ? '✓ ' : '✗ ') + name + ' — ' + detail) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function freshCtx() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => report.errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push('CONSOLE ' + m.text().slice(0, 200)) })
  await page.addInitScript(() => localStorage.setItem('nk_save_v1', JSON.stringify({ v: 2, best: 0, bestDist: 0, totalCoins: 0, runs: 5, totalScore: 0, totalDist: 0, totalLaughs: 0, chestTotal: 0, maxComboBest: 0, board: [], missions: { date: '', items: [] }, audio: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9, muted: false }, reduceMotion: false, seenHowto: true })))
  await page.goto(URL + '?scene=play&seed=51')
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'play', null, { timeout: 30000 })
  // 清掉开局自带的障碍，注入一个指定障碍放在主角前方 dx 处
  await page.evaluate(() => { const r = window.__NK.run; r.obstacles = []; r.pickups = []; r.nextX = 1e12 })
  return { ctx, page }
}
const inject = (page, type, dx) => page.evaluate(([type, dx]) => {
  const r = window.__NK.run
  r.obstacles = [{ id: 9999, type, x: r.x + dx, S: 1, dead: false, seed: 7 }]
  r.pickups = []
}, [type, dx])
const st = (p) => p.evaluate(() => { const r = window.__NK.run; return { phase: r.phase, push: Math.round(r.push), blocked: r.blocked, camM: +(r.camX / 12).toFixed(1), xM: +(r.x / 12).toFixed(1), heroSX: Math.round(470 - r.push), y: Math.round(r.y), sliding: r.sliding, slideT: +r.slideT.toFixed(2), cause: r.cause && r.cause.name, pushed: r.cause ? !!r.cause.pushed : null, recoverT: +r.recoverT.toFixed(2), meaning: window.__NK.S.scene } })

// ── 1. 落闸：不操作 → 被顶住 → 顶出画面死亡 → 结算 ──
{
  const { ctx, page } = await freshCtx()
  await inject(page, 'gate', 430)
  await page.waitForFunction(() => window.__NK.run && window.__NK.run.blocked && window.__NK.run.push > 60, null, { timeout: 8000 })
  await sleep(60)
  await page.screenshot({ path: `${OUT}/01-blocked.png` })
  let a = await st(page)
  chk('撞上落闸没有立即死亡，而是被顶住并后退', a.phase === 'run' && a.blocked && a.push > 60 && a.heroSX < 470, JSON.stringify(a))
  await sleep(360)
  await page.screenshot({ path: `${OUT}/02-pushed.png` })
  const b = await st(page)
  chk('被顶住期间相机继续前进、主角屏幕位置持续左移', b.push > a.push + 60 && b.camM > a.camM + 6 && Math.abs(b.xM - a.xM) < 0.6, `push ${a.push}→${b.push} cam ${a.camM}→${b.camM} x ${a.xM}→${b.xM} phase ${a.phase}→${b.phase}`)
  await page.waitForFunction(() => window.__NK.run && window.__NK.run.phase === 'dead', null, { timeout: 6000 })
  const d = await st(page)
  chk('一直不操作会被顶出画面才死亡', d.phase === 'dead' && d.pushed === true && d.heroSX < -40, JSON.stringify(d))
  await page.waitForFunction(() => window.__NK.S.scene === 'result', null, { timeout: 4000 })
  await sleep(900)
  await page.screenshot({ path: `${OUT}/03-result-pushed.png` })
  chk('结算记录为"被顶出画面"（落闸）', d.cause === '落闸' && d.pushed === true, `cause=${d.cause} pushed=${d.pushed}`)
  report.samples.pushDeath = d
  await ctx.close()
}

// ── 2. 落闸：被顶住后按住 ↓ 滑铲脱身 → 自动跑回原位 ──
{
  const { ctx, page } = await freshCtx()
  await inject(page, 'gate', 430)
  await page.waitForFunction(() => window.__NK.run && window.__NK.run.blocked && window.__NK.run.push > 40, null, { timeout: 8000 })
  await page.keyboard.down('ArrowDown')
  await page.waitForFunction(() => window.__NK.run && window.__NK.run.sliding, null, { timeout: 2000 }).catch(() => {})
  await sleep(120)
  const mid = await st(page)
  // 按住直到钻过落闸（主角越过闸门后缘）再松手
  await page.waitForFunction(() => { const r = window.__NK.run; return r && r.push === 0 && !r.blocked && r.phase === 'run' && r.obstacles[0] && r.x > r.obstacles[0].x + 150 }, null, { timeout: 5000 }).catch(() => {})
  await page.keyboard.up('ArrowDown')
  await sleep(80)
  const c = await st(page)
  chk('被落闸挡住后按住 ↓ 滑铲可钻过并自动跑回初始站位', mid.sliding === true && c.phase === 'run' && c.push === 0 && c.blocked === false, `mid=${JSON.stringify(mid)} end=${JSON.stringify(c)}`)
  await page.screenshot({ path: `${OUT}/04-recovered.png` })
  report.samples.escape = { mid, c }
  await ctx.close()
}

// ── 3. 落闸：被顶退很远后仍能按住 ↓ 脱身 ──
{
  const { ctx, page } = await freshCtx()
  await inject(page, 'gate', 430)
  await page.waitForFunction(() => window.__NK.run && window.__NK.run.blocked && window.__NK.run.push > 360, null, { timeout: 8000 })
  const far = await st(page)
  await page.screenshot({ path: `${OUT}/05-far-blocked.png` })
  await page.keyboard.down('ArrowDown')
  await page.waitForFunction(() => window.__NK.run && window.__NK.run.push === 0 && !window.__NK.run.blocked && window.__NK.run.phase === 'run', null, { timeout: 5000 }).catch(() => {})
  const c = await st(page)
  await page.keyboard.up('ArrowDown')
  chk('被顶退很远后按住 ↓ 仍能脱身并跑回原位', far.push >= 300 && c.phase === 'run' && c.push === 0 && c.blocked === false, `farPush=${far.push} end=${JSON.stringify(c)}`)
  report.samples.farEscape = { far, c }
  await ctx.close()
}

// ── 4. 小怪 / 木箱：正面碰到直接出局（不再顶退） ──
for (const tp of ['crate', 'penguin', 'dog']) {
  const { ctx, page } = await freshCtx()
  await inject(page, tp, 420)
  await page.waitForFunction(() => window.__NK.run && window.__NK.run.phase === 'dead', null, { timeout: 6000 }).catch(() => {})
  const d = await st(page)
  chk(`正面撞上「${tp}」直接出局（pushed=false，不被顶退）`, d.phase === 'dead' && d.pushed === false && d.push === 0, JSON.stringify(d))
  if (tp === 'crate') {
    await page.waitForFunction(() => window.__NK.S.scene === 'result', null, { timeout: 4000 }).catch(() => {})
    await sleep(900)
    await page.screenshot({ path: `${OUT}/06-result-frontal.png` })
    report.samples.frontal = d
  }
  await ctx.close()
}

// ── 5. 木箱：起跳可以越过（存活） ──
{
  const { ctx, page } = await freshCtx()
  await inject(page, 'crate', 460)
  await page.waitForFunction(() => { const r = window.__NK.run; const o = r.obstacles[0]; return o && o.x - r.x < 0.3 * r.speed && r.grounded && r.phase === 'run' }, null, { timeout: 5000 }).catch(() => {})
  await page.keyboard.press('Space')
  await sleep(900)
  const c = await st(page)
  chk('木箱可起跳越过（正面不碰、存活继续跑）', c.phase === 'run' && c.push === 0, JSON.stringify(c))
  await page.screenshot({ path: `${OUT}/07-jump-crate.png` })
  await ctx.close()
}

mkdirSync('qa', { recursive: true })
writeFileSync('qa/block-report.json', JSON.stringify(report, null, 2))
console.log(`\n通过 ${report.pass}/${report.pass + report.fail}，错误日志 ${report.errors.length} 条`)
if (report.errors.length) console.log(report.errors.slice(0, 5).join('\n'))
await browser.close()
process.exit(report.fail || report.errors.length ? 1 : 0)
