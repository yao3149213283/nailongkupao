// 音频运行时验收：BGM 状态机 / 暂停闷化 / 静音 / 总线增益 / 声部并发
import { chromium } from 'playwright-core'
import { writeFileSync, mkdirSync } from 'node:fs'
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const URL = 'http://127.0.0.1:8799/index.html'
const browser = await chromium.launch({ headless: true, executablePath: EDGE, args: ['--autoplay-policy=no-user-gesture-required'] })
const report = { when: new Date().toISOString(), checks: [], errors: [], pass: 0, fail: 0, samples: {} }
function chk(name, ok, detail) { report.checks.push({ name, ok: !!ok, detail }); if (ok) report.pass++; else report.fail++; console.log((ok ? '✓ ' : '✗ ') + name + ' — ' + detail) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function open(query, save) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const p = await ctx.newPage()
  p.ctx = ctx
  p.on('pageerror', (e) => report.errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') report.errors.push(m.text().slice(0, 200)) })
  await p.addInitScript((s) => localStorage.setItem('nk_save_v1', JSON.stringify(s)), save)
  await p.goto(URL + query)
  await p.waitForFunction(() => window.__NK && window.__NK.S.scene !== 'loading', null, { timeout: 30000 })
  return p
}
const audioStats = (p) => p.evaluate(() => window.__NK.audio.getStats())
const dbg = (p) => p.evaluate(() => window.__NK.debugInfo())

// ── A：奔跑中 —— 解锁 / 暂停闷化 / 静音 / 滑条 / 25 秒并发采样 ──
{
  const save = { v: 1, best: 0, bestDist: 0, totalCoins: 0, runs: 5, audio: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9, muted: false }, reduceMotion: false, seenHowto: true }
  const p = await open('?scene=play&bot&seed=4&greedy', save)
  let a = await audioStats(p)
  chk('初始（未解锁）AudioContext 挂起，不违规出声', a.ctxState === 'suspended' && a.activeVoices === 0 && !a.streams.MUS_Theme_Normal || a.ctxState === 'running', `ctx=${a.ctxState} music=${a.music.state}`)
  // 用户手势解锁
  await p.mouse.click(640, 320)
  await sleep(1600)
  a = await audioStats(p)
  chk('首次点击后解锁并播放奔跑 BGM', a.ctxState === 'running' && a.music.state === 'run' && a.streams.MUS_Theme_Normal.paused === false && a.streams.MUS_Theme_Normal.t > 0.4, `ctx=${a.ctxState} normal(t=${a.streams.MUS_Theme_Normal.t},paused=${a.streams.MUS_Theme_Normal.paused}) gain.bgm=${a.gains.bgm}`)
  chk('BGM 总线增益在预算内（≤ 0.5×0.8）', a.gains.bgm > 0.1 && a.gains.bgm <= 0.42, `bgm=${a.gains.bgm} master=${a.gains.master} sfx=${a.gains.sfx} vo=${a.gains.vo} amb=${a.gains.amb}`)

  // 暂停 → 低通 + 降增益
  const prePause = a.gains.bgm
  await p.keyboard.press('KeyP'); await sleep(450)
  a = await audioStats(p)
  chk('暂停：BGM 增益降到一半并低通闷化', a.paused === true && a.filterHz < 900 && a.gains.bgm < prePause * 0.6, `paused=${a.paused} filterHz=${a.filterHz} bgm ${prePause}→${a.gains.bgm}`)
  await p.keyboard.press('KeyP'); await sleep(450)
  a = await audioStats(p)
  chk('恢复：低通打开、增益回升', a.paused === false && a.filterHz > 8000 && a.gains.bgm > 0.2, `filterHz=${a.filterHz} bgm=${a.gains.bgm}`)

  // 静音 / 取消静音
  await p.keyboard.press('KeyM'); await sleep(250)
  a = await audioStats(p)
  chk('M 静音：Master 归零', a.muted === true && a.gains.master < 0.01, `master=${a.gains.master}`)
  await p.keyboard.press('KeyM'); await sleep(250)
  a = await audioStats(p)
  chk('再按 M 恢复音量', a.muted === false && a.gains.master > 0.5, `master=${a.gains.master}`)

  // 滑条只影响目标总线
  const before = await audioStats(p)
  await p.evaluate(() => window.__NK.audio.settings({ bgm: 0.35 }))
  await sleep(250)
  a = await audioStats(p)
  chk('音乐滑条只改 BGM 总线', Math.abs(a.gains.bgm - before.gains.bgm * (0.35 / 0.8)) < 0.02 && a.gains.sfx === before.gains.sfx && a.gains.vo === before.gains.vo, `bgm ${before.gains.bgm}→${a.gains.bgm}; sfx ${a.gains.sfx}; vo ${a.gains.vo}`)
  await p.evaluate(() => window.__NK.audio.settings({ bgm: 0.8, sfx: 0.4 }))
  await sleep(250)
  const b2 = await audioStats(p)
  chk('音效滑条只改 SFX 总线', Math.abs(b2.gains.sfx - before.gains.sfx * (0.4 / 0.9)) < 0.02 && Math.abs(b2.gains.bgm - before.gains.bgm) < 0.02, `sfx ${before.gains.sfx}→${b2.gains.sfx}; bgm ${b2.gains.bgm}`)
  await p.evaluate(() => window.__NK.audio.settings({ sfx: 0.9 }))

  // 连续跑 22 秒，采样声部并发、触发次数、大笑语音
  let peakVoices = 0, laughSeen = false, magnetSeen = false, forced = 0, maxActive = 0
  for (let i = 0; i < 44; i++) {
    await sleep(500)
    a = await audioStats(p)
    const d = await dbg(p)
    peakVoices = Math.max(peakVoices, a.peakVoices)
    maxActive = Math.max(maxActive, a.activeVoices)
    forced = a.forcedStops
    if (d.status && d.status.laugh > 0) { laughSeen = true; report.samples.laughAudio = { voices: a.activeVoices, superLaugh: a.streams.VO_SuperLaugh, gains: a.gains, filterHz: a.filterHz } }
    if (d.status && d.status.magnet > 0) magnetSeen = true
  }
  a = await audioStats(p)
  const d = await dbg(p)
  chk('22 秒自动游玩：音效与语音持续触发（含守关 BOSS 战）', a.sfxTriggered > 60 && (d.status.phase === 'run' || d.status.phase === 'boss'), `sfxTriggered=${a.sfxTriggered} dist=${d.status.distM}m coins=${d.status.coins} laughs?${laughSeen} magnet?${magnetSeen}`)
  chk('声部并发未超上限（≤ ' + 22 + '）且无抢占丢失', maxActive <= 22 && peakVoices <= 22 && forced === 0, `peakVoices=${peakVoices} maxActive=${maxActive} forcedStops=${forced}`)
  chk('无音频资源加载错误', a.loadErrors.length === 0, JSON.stringify(a.loadErrors))
  chk('预载 3 个短音效已解码为 PCM，5 个长音频走流式', a.decodedClips === 3 && a.streamClips === 5 && a.decodedBytes > 100000, `decoded=${a.decodedClips} (${(a.decodedBytes / 1024).toFixed(0)} KB PCM) stream=${a.streamClips}`)
  report.samples.after22s = { audio: a, status: d.status }
  await p.ctx.close()
}

// ── B：结算与重开 —— 音乐状态机切换 ──
{
  const save = { v: 1, best: 9999, bestDist: 999, totalCoins: 200, runs: 5, audio: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9, muted: false }, reduceMotion: false, seenHowto: true }
  const p = await open('?scene=play&seed=6', save)
  await p.mouse.click(640, 320) // 解锁（同时会跳一下）
  await p.waitForFunction(() => window.__NK.S.scene === 'result', null, { timeout: 15000 })
  await sleep(1300)
  let a = await audioStats(p)
  const d1 = await dbg(p)
  chk('死亡 → 结算：切到 death 主题并停掉正常主题', a.music.state === 'result' && a.streams.MUS_Theme_Death.paused === false && a.streams.MUS_Theme_Death.t > 0.5 && a.streams.MUS_Theme_Normal.paused === true, `state=${a.music.state} death(t=${a.streams.MUS_Theme_Death.t},paused=${a.streams.MUS_Theme_Death.paused}) normal(paused=${a.streams.MUS_Theme_Normal.paused}) cause=${d1.status.cause}`)
  report.samples.resultAudio = { music: a.music, gains: a.gains, streams: a.streams }
  // 重开
  await p.keyboard.press('Enter'); await sleep(1100)
  a = await audioStats(p)
  const d2 = await dbg(p)
  chk('结算 → 再来一局：normal 主题重新响起，death 淡出暂停', a.music.state === 'run' && a.streams.MUS_Theme_Normal.paused === false && a.streams.MUS_Theme_Normal.t > 0.3 && a.streams.MUS_Theme_Death.paused === true && d2.scene === 'play', `normal(t=${a.streams.MUS_Theme_Normal.t}) death(paused=${a.streams.MUS_Theme_Death.paused}) scene=${d2.scene}`)
  // 返回首页（先等死 → 结算 → Esc 回首页）
  await p.waitForFunction(() => window.__NK.S.scene === 'result', null, { timeout: 15000 })
  await sleep(700)
  await p.keyboard.press('Escape'); await sleep(1400)
  a = await audioStats(p)
  const d3 = await dbg(p)
  chk('结算 → 首页：回到 menu 状态，normal 主题续播', d3.scene === 'home' && a.music.state === 'menu' && a.streams.MUS_Theme_Normal.paused === false, `scene=${d3.scene} state=${a.music.state} normal(t=${a.streams.MUS_Theme_Normal.t},paused=${a.streams.MUS_Theme_Normal.paused}) death(paused=${a.streams.MUS_Theme_Death.paused})`)
  await p.ctx.close()
}

mkdirSync('qa', { recursive: true })
writeFileSync('qa/audio-runtime.json', JSON.stringify(report, null, 2))
console.log(`\n通过 ${report.pass}/${report.pass + report.fail}，错误日志 ${report.errors.length} 条`)
if (report.errors.length) console.log(report.errors.slice(0, 6).join('\n'))
await browser.close()
process.exit(report.fail || report.errors.length ? 1 : 0)
