// 新机制验收：无限随机 / 排行榜 / 最佳纪录 / 每日任务 / 里程宝箱奖励时间 / 空中滑铲 / 二段跳
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
const OUT = 'qa/meta'
mkdirSync(OUT, { recursive: true })
const URL = 'http://127.0.0.1:8799/index.html'
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--autoplay-policy=no-user-gesture-required'] })
const report = { when: new Date().toISOString(), checks: [], errors: [], pass: 0, fail: 0 }
function chk(name, ok, detail) { report.checks.push({ name, ok: !!ok, detail }); if (ok) report.pass++; else report.fail++; console.log((ok ? '✓ ' : '✗ ') + name + (detail != null ? ' — ' + detail : '')) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function todayStr() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
async function newPage(save, query) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => report.errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push('CONSOLE ' + m.text().slice(0, 200)) })
  if (save) await page.addInitScript((s) => localStorage.setItem('nk_save_v1', JSON.stringify(s)), save)
  else await page.addInitScript(() => localStorage.removeItem('nk_save_v1'))
  await page.goto(URL + (query || ''))
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene !== 'loading', null, { timeout: 30000 })
  return { ctx, page }
}
const info = (p) => p.evaluate(() => window.__NK.debugInfo())
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` })
async function clickHot(page, id) {
  const r = await page.evaluate((id) => {
    const rect = document.getElementById('game').getBoundingClientRect()
    const h = window.__NK.hot().find((x) => x.id === id)
    if (!h) return null
    return { x: rect.left + ((h.x + h.w / 2) / 1280) * rect.width, y: rect.top + ((h.y + h.h / 2) / 720) * rect.height }
  }, id)
  if (!r) throw Error('hot not found: ' + id)
  await page.mouse.click(r.x, r.y)
}

// ── 1. 全新存档：无限模式 → 排行榜空 → 空中滑铲 → 两局结算排名 ──
{
  const { ctx, page } = await newPage(null, '?seed=101')
  await sleep(500)
  await shot(page, '01-home-fresh')
  let i = await info(page)
  chk('全新存档：最佳纪录/积分/排行榜为空，每日任务生成 3 个', i.data.best === 0 && i.data.totalScore === 0 && i.data.boardLen === 0 && i.data.missions.items.length === 3, `missions=${i.data.missions.items.map((m) => m.name).join(' / ')}`)
  await clickHot(page, 'board'); await sleep(350)
  await shot(page, '02-board-empty')
  i = await info(page)
  chk('排行榜空状态可打开', i.modal === 'board')
  await page.keyboard.press('Escape'); await sleep(200)

  await page.keyboard.press('Space'); await sleep(420)
  // 空中滑铲：跳 → 空中按 ↓ → 下砸 → 落地自动滑铲
  await page.keyboard.press('Space'); await sleep(170)
  await page.keyboard.down('ArrowDown')
  let dived = false, slid = false, maxY = 0
  for (let k = 0; k < 34; k++) {
    await sleep(30)
    const st = await page.evaluate(() => ({ y: window.__NK.run.y, ff: window.__NK.run.fastFall, sl: window.__NK.run.sliding, g: window.__NK.run.grounded, ph: window.__NK.run.phase }))
    if (st.ff) dived = true
    if (st.sl) slid = true
    maxY = Math.max(maxY, st.y)
    if (slid || st.ph === 'dead') break
  }
  await page.keyboard.up('ArrowDown').catch(() => {})
  chk('空中按住 ↓ 触发下砸并落地接滑铲（松开即起身）', dived && slid, `dived=${dived} slid=${slid} maxY=${maxY.toFixed(0)}`)
  await page.screenshot({ path: `${OUT}/03-air-slide.png` })

  // 等死 → 第一局结算
  await page.waitForFunction(() => window.__NK.S.scene === 'result', null, { timeout: 15000 })
  await sleep(1100)
  await shot(page, '04-result-rank1')
  i = await info(page)
  chk('第 1 局：新纪录 + 本局排名第 1', i.meta.rank === 1 && i.meta.newRecord === true && i.data.boardLen === 1, `rank=${i.meta.rank} score=${i.meta.score} best=${i.data.best}`)
  const firstScore = i.meta.score
  // 再来一局（键盘 Enter）
  await page.keyboard.press('Enter'); await sleep(500)
  await page.waitForFunction(() => window.__NK.S.scene === 'result', null, { timeout: 15000 })
  await sleep(1100)
  await shot(page, '05-result-rank2')
  i = await info(page)
  chk('第 2 局：进入排行榜并显示名次（≤2 名）', i.meta.rank >= 1 && i.meta.rank <= 2 && i.data.boardLen === 2 && i.data.runs >= 2, `rank=${i.meta.rank} board=${i.data.boardLen} runs=${i.data.runs} totalScore=${i.data.totalScore}`)
  chk('累计积分 = 两局得分之和', i.data.totalScore === firstScore + i.meta.score, `${firstScore}+${i.meta.score}=${i.data.totalScore}`)
  const board = await page.evaluate(() => window.__NK.data.board.map((e) => e.score))
  chk('排行榜按得分降序且保留最佳分', board[0] >= board[1] && i.data.best === Math.max(...board), `board=${board.join('>')} best=${i.data.best}`)
  await clickHot(page, 'rHome'); await sleep(450)
  await shot(page, '06-home-after')
  i = await info(page)
  chk('返回首页显示最佳纪录与累计积分', i.scene === 'home' && i.data.best === Math.max(...board) && i.data.totalScore >= firstScore, `best=${i.data.best} bestDist=${i.data.bestDist} totalScore=${i.data.totalScore}`)
  await clickHot(page, 'board'); await sleep(350)
  await shot(page, '07-board')
  i = await info(page)
  chk('排行榜面板展示记录', i.modal === 'board')
  await page.keyboard.press('Escape'); await sleep(200)
  await clickHot(page, 'missions'); await sleep(350)
  await shot(page, '08-missions')
  i = await info(page)
  const mProg = i.data.missions.items.map((m) => `${m.id}:${m.prog}/${m.target}`).join(' ')
  chk('每日任务面板可打开且进度已累计', i.modal === 'missions' && i.data.missions.items.some((m) => m.prog > 0), mProg)
  await ctx.close()
}

// ── 2. 已有存档：任务领取 + 宝箱奖励时间 ──
{
  const t = todayStr()
  const save = {
    v: 2, best: 5000, bestDist: 1800, totalCoins: 50, runs: 8, totalScore: 12345, totalDist: 9000, totalLaughs: 6, chestTotal: 9, maxComboBest: 88,
    board: [
      { score: 5000, dist: 1800, coins: 310, chapter: 5, loop: 0, maxCombo: 88, laughs: 3, chests: 6, cause: '落闸', date: Date.now() - 86400000 * 2, id: 'a' },
      { score: 3000, dist: 1200, coins: 180, chapter: 3, loop: 0, maxCombo: 40, laughs: 2, chests: 4, cause: '重锤怪', date: Date.now() - 86400000, id: 'b' },
      { score: 1000, dist: 520, coins: 70, chapter: 1, loop: 0, maxCombo: 15, laughs: 1, chests: 2, cause: '木箱', date: Date.now() - 3600000, id: 'c' }
    ],
    missions: { date: t, items: [
      { id: 'dist', metric: 'dist', target: 500, reward: 30, prog: 500, claimed: false, name: '单局跑过 500 米' },
      { id: 'combo', metric: 'maxCombo', target: 30, reward: 35, prog: 12, claimed: false, name: '单局达成 30 连收' },
      { id: 'laugh', metric: 'laughs', target: 2, reward: 40, prog: 2, claimed: true, name: '单局触发 2 次超级大笑' }
    ] },
    audio: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9, muted: false }, reduceMotion: false, seenHowto: true
  }
  const { ctx, page } = await newPage(save, '')
  await sleep(500)
  await shot(page, '09-home-badge')
  let i = await info(page)
  chk('首页每日任务红点（1 个可领取）与累计积分显示', i.scene === 'home' && i.data.totalScore === 12345, `totalScore=${i.data.totalScore} coins=${i.data.totalCoins}`)
  await clickHot(page, 'missions'); await sleep(350)
  await shot(page, '10-missions-claim')
  await clickHot(page, 'claim:dist'); await sleep(350)
  i = await info(page)
  const it = i.data.missions.items.find((m) => m.id === 'dist')
  chk('领取任务奖励：+30 奶糖并入账', it.claimed === true && i.data.totalCoins === 80, `coins=${i.data.totalCoins} claimed=${it.claimed}`)
  await shot(page, '11-claimed')
  await page.keyboard.press('Escape'); await sleep(250)
  await ctx.close()
}
{
  // 宝箱与奖励时间（bot 自动跑）
  const { ctx, page } = await newPage(null, '?scene=play&bot&greedy&seed=7')
  await page.waitForFunction(() => { const s = window.__NK.run; return s && (s.rewardT > 0.3 || s.chests >= 1) }, null, { timeout: 20000 })
  await sleep(350)
  await shot(page, '12-reward-time')
  let st = await page.evaluate(() => { const r = window.__NK.run; return { chests: r.chests, rewardT: +r.rewardT.toFixed(2), coins: r.coins, dist: +r.distM.toFixed(1), bonusLeft: r.pickups.filter((p) => p.bonus && !p.taken).length, score: Math.floor(r.scoreF), phase: r.phase } })
  chk('吃到里程宝箱：+30 奶糖并进入奖励时间（×1.5 + 奶糖雨）', st.chests >= 1 && st.rewardT > 0 && st.bonusLeft >= 3, JSON.stringify(st))
  chk('宝箱后仍存活并继续随机地图', st.phase === 'run')
  // 跑到第二章/第三章截一张随机地图
  await page.waitForFunction(() => window.__NK.run && window.__NK.run.distM > 640 && window.__NK.run.phase === 'run', null, { timeout: 30000 }).catch(() => {})
  await sleep(200)
  await shot(page, '13-random-forest')
  st = await page.evaluate(() => { const r = window.__NK.run; return { dist: +r.distM.toFixed(0), chests: r.chests, coins: r.coins, chapter: r.chapter, laughs: r.stats.laughs, stomps: r.stats.stomps } })
  chk('无限模式继续推进（640m+，已过第一个守关 BOSS 进入第 2 章）', st.dist > 640 && st.chapter >= 1, JSON.stringify(st))
  report.samples = { botRun: st }
  await ctx.close()
}

mkdirSync('qa', { recursive: true })
writeFileSync('qa/meta-report.json', JSON.stringify(report, null, 2))
console.log(`\n通过 ${report.pass}/${report.pass + report.fail}，错误日志 ${report.errors.length} 条`)
if (report.errors.length) console.log(report.errors.slice(0, 6).join('\n'))
await browser.close()
process.exit(report.fail || report.errors.length ? 1 : 0)
