// 守关 BOSS 浏览器实测（每 4500 米一个）：
//  A) 真实键盘：跑到 4500 米 → BOSS 登场、世界暂停 → 连点空格蓄力 → 打满击败 → 进入下一关（下一个 BOSS 排到 9000 米）
//  B) 手机触控：点击画面同样可以蓄力
//  C) 自动 bot：连续两关（4.5km / 9km）都能连点通过，蓄力次数 8 → 10
// 说明：为免测试空跑，用 __NK.run 直接把主角挪到 4500 米前一点（规则判定与真实游玩完全一致）。
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
const OUT = 'qa/boss'
mkdirSync(OUT, { recursive: true })
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const URL = 'http://127.0.0.1:8799/index.html'
const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--autoplay-policy=no-user-gesture-required'] })
const report = { when: new Date().toISOString(), checks: [], errors: [], pass: 0, fail: 0, samples: {} }
function chk(name, ok, detail) { report.checks.push({ name, ok: !!ok, detail }); if (ok) report.pass++; else report.fail++; console.log((ok ? '✓ ' : '✗ ') + name + ' — ' + detail) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const M2PX = 12
const st = (p) => p.evaluate(() => {
  const r = window.__NK.run
  return { phase: r.phase, chapter: r.chapter, distM: +r.distM.toFixed(1), camX: +r.camX.toFixed(2), boss: r.boss ? { name: r.boss.name, stage: r.boss.stage, charge: r.boss.charge, need: r.boss.need, defeated: r.boss.defeated } : null, bosses: r.stats.bosses, bossAtM: r.bossAtM, bossStage: r.bossStage, scene: window.__NK.S.scene, lives: r.alive }
})
async function jumpNearBoss(page, meters) {
  await page.evaluate(([B, px]) => {
    const r = window.__NK.run
    r.camX = B - 46; r.x = r.camX; r.distM = r.camX / px; r.push = 0; r.recoverT = 0; r.blocked = false
    const loc = window.NKContent.locate(r.distM)
    r.chapter = loc.chapter; r.loop = loc.loop; r.chapterT = 0; r.pendingTeach = null
    r.obstacles = []; r.pickups = []; r.nextX = 1e12
  }, [meters * M2PX, M2PX])
}

// ── A) 桌面：真实空格连点 ──
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => report.errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push('CONSOLE ' + m.text().slice(0, 180)) })
  await page.addInitScript(() => localStorage.setItem('nk_save_v1', JSON.stringify({ v: 2, best: 0, bestDist: 0, totalCoins: 0, runs: 5, totalScore: 0, totalDist: 0, totalLaughs: 0, chestTotal: 0, maxComboBest: 0, board: [], missions: { date: '', items: [] }, audio: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9, muted: false }, reduceMotion: false, seenHowto: true })))
  await page.goto(URL + '?scene=play&seed=61')
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'play', null, { timeout: 30000 })
  await sleep(250)
  await jumpNearBoss(page, 4500)
  await page.waitForFunction(() => { const r = window.__NK.run; return r && r.phase === 'boss' }, null, { timeout: 6000 })
  const b0 = await st(page)
  chk('跑满 4500 米，守关 BOSS 在右侧登场并接管流程', b0.phase === 'boss' && b0.boss && b0.boss.name === '发条爆破王' && b0.boss.need === 8 && b0.boss.charge === 0 && b0.distM >= 4500 && b0.distM < 4501, JSON.stringify(b0))
  const cam0 = b0.camX, dist0 = b0.distM
  await sleep(320)
  const b1 = await st(page)
  chk('BOSS 战期间角色与世界暂停（里程、相机不再推进）', b1.phase === 'boss' && b1.camX === cam0 && b1.distM === dist0, `cam ${cam0}→${b1.camX} dist ${dist0}→${b1.distM}`)
  await page.screenshot({ path: `${OUT}/01-boss-intro.png` })
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Space'); await sleep(70) }
  const b2 = await st(page)
  chk('连点空格：每次 +1 蓄力（3 次 → 3/8），尚未击败', b2.phase === 'boss' && b2.boss.charge === 3 && b2.boss.defeated === false, JSON.stringify(b2.boss))
  await page.screenshot({ path: `${OUT}/02-boss-charge3.png` })
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Space'); await sleep(70) }
  const b3 = await st(page)
  chk('继续连点：7/8 仍差最后一击', b3.phase === 'boss' && b3.boss && b3.boss.charge === 7, JSON.stringify(b3.boss))
  const scoreBefore = await page.evaluate(() => Math.floor(window.__NK.run.scoreF))
  await page.keyboard.press('Space')
  await sleep(90)
  const b4 = await st(page)
  const scoreAfter = await page.evaluate(() => Math.floor(window.__NK.run.scoreF))
  chk('蓄力打满（第 8 次）击败 BOSS：回到跑道并获得奖励分', b4.phase === 'run' && b4.bosses === 1 && scoreAfter >= scoreBefore + 199, `charge=${b4.boss && b4.boss.charge} defeated=${b4.boss && b4.boss.defeated} score ${scoreBefore}→${scoreAfter}`)
  await sleep(260)
  await page.screenshot({ path: `${OUT}/03-boss-defeat.png` })
  await sleep(1000)
  const b5 = await st(page)
  chk('击败后进入下一关：下一个 BOSS 排在 9000 米，角色继续奔跑', b5.phase === 'run' && b5.distM > 4501 && b5.bossAtM === 9000 && b5.bossStage === 1, JSON.stringify({ phase: b5.phase, dist: b5.distM, bossAtM: b5.bossAtM, stage: b5.bossStage }))
  await page.screenshot({ path: `${OUT}/04-next-stage.png` })
  report.samples.keyboard = { b0, b2, b3, b4, b5 }
  await ctx.close()
}

// ── B) 手机触控：点击画面蓄力 ──
{
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => report.errors.push('MOBILE PAGEERROR ' + e.message))
  await page.goto(URL + '?scene=play&seed=62')
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'play', null, { timeout: 30000 })
  await sleep(250)
  await jumpNearBoss(page, 4500)
  await page.waitForFunction(() => { const r = window.__NK.run; return r && r.phase === 'boss' }, null, { timeout: 6000 })
  const cdp = await ctx.newCDPSession(page)
  const rect = await page.evaluate(() => { const r = document.getElementById('game').getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.42 } })
  for (let i = 0; i < 5; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x, y: rect.y, id: 1 }] })
    await sleep(40)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(80)
  }
  const m1 = await st(page)
  chk('手机横屏：点击画面同样累积蓄力（5 次 → 5/8）', m1.phase === 'boss' && m1.boss && m1.boss.charge === 5, JSON.stringify(m1.boss))
  await page.screenshot({ path: `${OUT}/05-mobile-charge.png` })
  for (let i = 0; i < 3; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x, y: rect.y, id: 1 }] })
    await sleep(40)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(90)
  }
  const m2 = await st(page)
  chk('手机横屏：连点打满击败 BOSS 并过关', m2.bosses === 1 && m2.phase === 'run' && m2.bossAtM === 9000, JSON.stringify({ phase: m2.phase, bosses: m2.bosses, bossAtM: m2.bossAtM }))
  report.samples.touch = { m1, m2 }
  await ctx.close()
}

// ── C) 自动 bot：第 1 关（4.5km）与第 2 关（9km）都能连点通过 ──
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => report.errors.push('BOT PAGEERROR ' + e.message))
  await page.goto(URL + '?scene=play&bot&seed=5')
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'play', null, { timeout: 30000 })
  await sleep(200)
  await jumpNearBoss(page, 4500)
  await page.waitForFunction(() => { const r = window.__NK.run; return r.phase === 'boss' && r.boss && r.boss.stage === 0 }, null, { timeout: 6000 })
  const c1 = await st(page)
  await page.screenshot({ path: `${OUT}/06-bot-boss1.png` })
  await page.waitForFunction(() => window.__NK.run.stats.bosses >= 1 && window.__NK.run.phase === 'run', null, { timeout: 12000 })
  const c2 = await st(page)
  await sleep(150)
  await jumpNearBoss(page, 9000)
  await page.waitForFunction(() => { const r = window.__NK.run; return r.phase === 'boss' && r.boss && r.boss.stage === 1 }, null, { timeout: 6000 })
  const c3 = await st(page)
  await page.screenshot({ path: `${OUT}/07-bot-boss2.png` })
  await page.waitForFunction(() => window.__NK.run.stats.bosses >= 2 && window.__NK.run.phase === 'run', null, { timeout: 20000 })
  const c4 = await st(page)
  chk('自动试玩：第 1 关 BOSS（4.5km，需 8 次）被连点击败', c1.phase === 'boss' && c1.boss.need === 8 && c1.boss.name === '发条爆破王' && c2.bosses === 1, JSON.stringify({ need: c1.boss.need, name: c1.boss.name, afterBosses: c2.bosses }))
  chk('自动试玩：第 2 关 BOSS（9km，需 10 次）同样被击败，下一个排在 13500 米', c3.phase === 'boss' && c3.boss.need === 10 && c3.boss.stage === 1 && c4.bosses === 2 && c4.bossAtM === 13500, JSON.stringify({ need: c3.boss.need, name: c3.boss.name, afterBosses: c4.bosses, bossAtM: c4.bossAtM }))
  report.samples.bot = { c1, c2, c3, c4 }
  await ctx.close()
}

writeFileSync('qa/boss-report.json', JSON.stringify(report, null, 2))
console.log(`\n通过 ${report.pass}/${report.pass + report.fail}，错误日志 ${report.errors.length} 条`)
if (report.errors.length) console.log(report.errors.slice(0, 6).join('\n'))
await browser.close()
process.exit(report.fail || report.errors.length ? 1 : 0)
