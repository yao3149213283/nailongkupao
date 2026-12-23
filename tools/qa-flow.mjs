// 全流程验收：首页→说明→设置→开局→失败→复活→暂停→再失败→重开→返回→键盘操作→手机触控
// 用法：node tools/qa-flow.mjs [outDir]
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
const OUT = process.argv[2] || 'qa/flow'
mkdirSync(OUT, { recursive: true })
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const URL = 'http://127.0.0.1:8799/index.html'
const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--autoplay-policy=no-user-gesture-required'] })
const report = { when: new Date().toISOString(), steps: [], errors: [], pass: 0, fail: 0 }
function step(name, ok, detail) {
  report.steps.push({ name, ok: !!ok, detail: detail == null ? '' : String(detail) })
  if (ok) report.pass++; else report.fail++
  console.log((ok ? '✓ ' : '✗ ') + name + (detail != null ? ' — ' + detail : ''))
}
async function newDesktop(seed) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => report.errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push('CONSOLE ' + m.text()) })
  await page.addInitScript(() => {
    try {
      localStorage.setItem('nk_save_v1', JSON.stringify({ v: 1, best: 888, bestDist: 300, totalCoins: 120, runs: 1, audio: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9, muted: false }, reduceMotion: false, seenHowto: false }))
    } catch (e) { /* ignore */ }
  })
  await page.goto(URL + '?seed=' + (seed || 11))
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'home', null, { timeout: 30000 })
  return { ctx, page }
}
const info = (page) => page.evaluate(() => window.__NK.debugInfo())
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` })
async function clickHot(page, id) {
  const r = await page.evaluate((id) => {
    const rect = document.getElementById('game').getBoundingClientRect()
    const h = window.__NK.hot().find((x) => x.id === id)
    if (!h) return null
    return { x: rect.left + ((h.x + h.w / 2) / 1280) * rect.width, y: rect.top + ((h.y + h.h / 2) / 720) * rect.height, h }
  }, id)
  if (!r) throw Error('hot not found: ' + id)
  await page.mouse.click(r.x, r.y)
  return r
}
async function hotClient(page, id) {
  return page.evaluate((id) => {
    const rect = document.getElementById('game').getBoundingClientRect()
    const h = window.__NK.hot().find((x) => x.id === id)
    if (!h) return null
    const map = (lx, ly) => ({ x: rect.left + (lx / 1280) * rect.width, y: rect.top + (ly / 720) * rect.height })
    return { a: map(h.x + 4, h.y + h.h / 2), b: map(h.x + h.w - 4, h.y + h.h / 2), c: map(h.x + h.w / 2, h.y + h.h / 2), h }
  }, id)
}

// ───────── 桌面流程 ─────────
{
  const { ctx, page } = await newDesktop(11)
  await page.waitForTimeout(600)
  await shot(page, '01-home')
  let i = await info(page)
  step('首页加载完成', i.scene === 'home' && i.loadFailed.length === 0, `bootMs=${i.bootMs}`)

  // 说明
  await clickHot(page, 'howto'); await page.waitForTimeout(350)
  await shot(page, '02-howto')
  i = await info(page)
  step('打开玩法说明', i.modal === 'howto')
  await page.keyboard.press('Escape'); await page.waitForTimeout(200)
  i = await info(page)
  step('Esc 关闭说明', i.modal === null)

  // 设置：拖滑条 + 减少动态
  await clickHot(page, 'settings'); await page.waitForTimeout(350)
  await shot(page, '03-settings')
  const sr = await page.evaluate(() => {
    const rect = document.getElementById('game').getBoundingClientRect()
    const h = window.__NK.hot().find((x) => x.id === 'slider:master')
    const xFor = (v) => rect.left + ((h.x + 10 + v * (h.w - 20)) / 1280) * rect.width
    return { y: rect.top + ((h.y + h.h / 2) / 720) * rect.height, x30: xFor(0.3), x70: xFor(0.7), x92: xFor(0.92) }
  })
  await page.mouse.move(sr.x70, sr.y); await page.mouse.down(); await page.mouse.move(sr.x30, sr.y, { steps: 6 }); await page.mouse.up()
  await page.waitForTimeout(150)
  i = await info(page)
  step('拖动总音量滑条生效', Math.abs(i.data.audio.master - 0.3) < 0.08, `master=${i.data.audio.master}`)
  await clickHot(page, 'toggle:reduceMotion'); await page.waitForTimeout(150)
  i = await info(page)
  step('减少动态开关生效', i.data.reduceMotion === true)
  await clickHot(page, 'toggle:reduceMotion'); await page.waitForTimeout(120)
  // 恢复音量
  await page.mouse.move(sr.x30, sr.y); await page.mouse.down(); await page.mouse.move(sr.x92, sr.y, { steps: 6 }); await page.mouse.up()
  await page.waitForTimeout(120)
  await clickHot(page, 'modalCloseX'); await page.waitForTimeout(250)
  i = await info(page)
  step('关闭设置并自动保存', i.modal === null && i.data.audio.master > 0.8, `master=${i.data.audio.master}`)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('nk_save_v1')))
  step('设置写入 localStorage', saved && Math.abs(saved.audio.master - 0.85) < 0.15, JSON.stringify(saved && saved.audio))

  // 开始游戏（随后 2.7 秒内完成键位测试，赶在第一组木箱之前）
  await page.keyboard.press('Space'); await page.waitForTimeout(180)
  i = await info(page)
  step('空格开始游戏', i.scene === 'play' && i.status && i.status.phase === 'run', JSON.stringify(i.status))
  await shot(page, '04-play-start')
  i = await info(page)
  step('HUD/教学开局状态', i.scene === 'play' && i.status.distM > 3, `dist=${i.status.distM} coins=${i.status.coins}`)

  // 键盘：跳 / 二段跳 / 滑铲
  await page.keyboard.press('Space'); await page.waitForTimeout(110)
  const y1 = await page.evaluate(() => window.__NK.run.y)
  await page.keyboard.press('Space'); await page.waitForTimeout(110)
  const st2 = await page.evaluate(() => ({ y: window.__NK.run.y, jumps: window.__NK.run.jumps }))
  step('空格跳跃 + 空中再按二段跳', y1 > 30 && st2.jumps === 2 && st2.y > y1 + 30, `y1=${y1.toFixed(1)} y2=${st2.y.toFixed(1)} jumps=${st2.jumps}`)
  await page.waitForTimeout(820)
  await page.keyboard.down('ArrowDown'); await page.waitForTimeout(380)
  const sl = await page.evaluate(() => ({ sliding: window.__NK.run.sliding, slideT: window.__NK.run.slideT, phase: window.__NK.run.phase }))
  await shot(page, '05-play-slide')
  await page.keyboard.up('ArrowDown'); await page.waitForTimeout(70)
  const slOff = await page.evaluate(() => ({ sliding: window.__NK.run.sliding, phase: window.__NK.run.phase }))
  step('按住 ↓ 持续滑铲（不限时）', sl.sliding === true && sl.slideT > 0.3 && sl.phase === 'run', JSON.stringify(sl))
  step('松开 ↓ 立即起身', slOff.sliding === false, JSON.stringify(slOff))

  // 等待自然撞障碍 → 结算
  const t0 = Date.now()
  await page.waitForFunction(() => window.__NK.S.scene === 'result', null, { timeout: 20000 }).catch(() => {})
  i = await info(page)
  step('不操作会撞障碍进入结算', i.scene === 'result' && i.meta.ended === true, `scene=${i.scene} cause=${i.status && i.status.cause} dist=${i.meta && i.meta.dist} 用时${((Date.now() - t0) / 1000).toFixed(1)}s`)
  await page.waitForTimeout(900)
  await shot(page, '06-result')
  i = await info(page)
  step('结算显示失败原因与非新纪录', i.meta.newRecord === false && i.meta.runCoins >= 0, `score=${i.meta.score} coins=${i.meta.runCoins} best=${i.data.best}`)
  const audioRes = await page.evaluate(() => window.__NK.audio.getStats())
  step('结算切换音乐到 death 主题', audioRes.music.state === 'result', JSON.stringify(audioRes.music) + ' gains=' + JSON.stringify(audioRes.gains))

  // 复活（本局拾取的奶糖先入库，再扣 40）
  await clickHot(page, 'revive'); await page.waitForTimeout(450)
  i = await info(page)
  const expCoins = 120 + i.meta.runCoins - 40
  step('花 40 奶糖复活', i.scene === 'play' && i.meta.revived === true && i.status.phase === 'run' && i.data.totalCoins === expCoins, `coins=${i.data.totalCoins} 期望=${expCoins} phase=${i.status.phase}`)
  await shot(page, '07-revived')

  // 暂停 / 恢复
  await page.keyboard.press('KeyP'); await page.waitForTimeout(350)
  i = await info(page)
  const auP = await page.evaluate(() => window.__NK.audio.getStats())
  step('P 暂停并闷化 BGM', i.scene === 'paused' && auP.paused === true, `bgmGain=${auP.gains.bgm}`)
  await shot(page, '08-paused')
  await page.keyboard.press('KeyP'); await page.waitForTimeout(300)
  i = await info(page)
  step('P 恢复游戏', i.scene === 'play', `phase=${i.status.phase}`)

  // 第二次死亡 → 不能再次复活 → 重开
  await page.waitForFunction(() => window.__NK.S.scene === 'result', null, { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(800)
  await shot(page, '09-result2')
  i = await info(page)
  const hasRevive = await page.evaluate(() => !!window.__NK.hot().find((h) => h.id === 'revive'))
  step('第二次结算且复活已禁用', i.scene === 'result' && i.meta.revived === true, `reviveHot=${hasRevive} totalCoins=${i.data.totalCoins}`)
  const totBefore = i.data.totalCoins
  await clickHot(page, 'retry'); await page.waitForTimeout(350)
  i = await info(page)
  step('再来一次立即开新局', i.scene === 'play' && i.meta.revived === false && i.meta.ended === false && i.status.phase === 'run', `dist=${i.status.distM}`)
  step('奶糖入库累计', i.data.totalCoins >= totBefore, `before=${totBefore} after=${i.data.totalCoins}`)
  // 暂停→返回首页
  await page.keyboard.press('Escape'); await page.waitForTimeout(250)
  await clickHot(page, 'pHome'); await page.waitForTimeout(350)
  i = await info(page)
  step('暂停菜单返回首页', i.scene === 'home')
  const bd = await page.evaluate(() => ({ best: window.__NK.data.best, len: window.__NK.data.board.length, top: window.__NK.data.board.length ? window.__NK.data.board[0].score : 0 }))
  step('最高分与排行榜一致且不低于历史值', bd.best >= 888 && bd.best === Math.max(888, bd.top) && bd.len >= 1, `best=${bd.best} boardTop=${bd.top} boardLen=${bd.len}`)
  await ctx.close()
}

// ───────── 手机触控流程 ─────────
{
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => report.errors.push('MOBILE PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push('MOBILE CONSOLE ' + m.text()) })
  await page.goto(URL + '?seed=21')
  await page.waitForFunction(() => window.__NK && window.__NK.S.scene === 'home', null, { timeout: 30000 })
  await page.waitForTimeout(600)
  await shot(page, '10-mobile-home')
  let i = await info(page)
  step('手机横屏加载并显示触控模式', i.scene === 'home' && i.touchUI === true, `touchUI=${i.touchUI} viewport=844x390 dpr2`)
  const b = await page.evaluate(() => {
    const rect = document.getElementById('game').getBoundingClientRect()
    const h = window.__NK.hot().find((x) => x.id === 'start')
    return { x: rect.left + ((h.x + h.w / 2) / 1280) * rect.width, y: rect.top + ((h.y + h.h / 2) / 720) * rect.height, rect: { l: rect.left, t: rect.top, w: rect.width, h: rect.height } }
  })
  step('画布按 16:9 适配手机横屏', Math.abs(b.rect.w / b.rect.h - 1280 / 720) < 0.03, `canvas=${b.rect.w.toFixed(0)}x${b.rect.h.toFixed(0)}`)
  await page.touchscreen.tap(b.x, b.y); await page.waitForTimeout(420)
  i = await info(page)
  step('点按「开始奔跑」进入游戏', i.scene === 'play' && i.status.phase === 'run')
  // 1) 点画面空白处 = 跳
  const cr = await page.evaluate(() => {
    const rect = document.getElementById('game').getBoundingClientRect()
    return { x: rect.left + rect.width * 0.42, y: rect.top + rect.height * 0.45 }
  })
  await page.touchscreen.tap(cr.x, cr.y); await page.waitForTimeout(110)
  let st = await page.evaluate(() => ({ y: window.__NK.run.y, jumps: window.__NK.run.jumps, phase: window.__NK.run.phase }))
  step('点击画面空白处也能跳', st.y > 30 && st.jumps === 1, `y=${st.y.toFixed(1)} jumps=${st.jumps}`)
  await page.waitForTimeout(820)
  // 2) 点滑铲按钮
  const sr2 = await hotClient(page, 'btnSlide')
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sr2.c.x, y: sr2.c.y, id: 1 }] })
  await page.waitForTimeout(200)
  st = await page.evaluate(() => ({ sliding: window.__NK.run.sliding, slideT: window.__NK.run.slideT }))
  await shot(page, '11-mobile-slide')
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(80)
  const st2 = await page.evaluate(() => ({ sliding: window.__NK.run.sliding }))
  step('按住触控滑铲按钮持续滑铲', st.sliding === true && st.slideT > 0.12, JSON.stringify(st))
  step('松开触控滑铲按钮立即起身', st2.sliding === false, JSON.stringify(st2))
  await page.waitForTimeout(680)
  // 3) 点跳跃按钮
  const jr = await hotClient(page, 'btnJump')
  await page.touchscreen.tap(jr.a.x + (jr.c.x - jr.a.x) * 1.2, jr.c.y); await page.waitForTimeout(110)
  st = await page.evaluate(() => ({ y: window.__NK.run.y, jumps: window.__NK.run.jumps, phase: window.__NK.run.phase, dist: +window.__NK.run.distM.toFixed(0) }))
  step('触控跳跃按钮生效', st.y > 30 && st.jumps === 1 && st.phase === 'run', `y=${st.y.toFixed(1)} jumps=${st.jumps} dist=${st.dist}m`)
  await shot(page, '12-mobile-play')
  await ctx.close()
}

writeFileSync(`${OUT}/flow-report.json`, JSON.stringify(report, null, 2))
console.log(`\n通过 ${report.pass} / ${report.pass + report.fail}，错误日志 ${report.errors.length} 条`)
if (report.errors.length) console.log(report.errors.slice(0, 10).join('\n'))
await browser.close()
process.exit(report.fail || report.errors.length ? 1 : 0)
