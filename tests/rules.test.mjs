// 奶龙酷跑 · 规则测试（Node 直接运行：node tests/rules.test.mjs）
import { createRequire } from 'node:module'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const here = dirname(fileURLToPath(import.meta.url))
const C = require('../js/content.js')
const R = require('../js/rules.js')

const DT = 1 / 120
const results = []
let failed = 0
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail })
  if (!cond) { failed++; console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')) }
  else console.log('  ✓ ' + name + (detail ? ' — ' + detail : ''))
}

// 固定输入直接推进
function advance(s, seconds, inputFn) {
  const n = Math.round(seconds / DT)
  for (let i = 0; i < n; i++) {
    const inp = inputFn ? inputFn(s, i) : {}
    R.step(s, DT, inp)
    if (s.events.length > 400) s.events.length = 0
  }
}

function runPolicy(seed, policy, maxSec, opts) {
  const s = R.createRun(seed)
  const events = []
  let t = 0
  const maxTicks = Math.round(maxSec / DT)
  for (let i = 0; i < maxTicks && s.phase === 'run'; i++) {
    let inp = policy(s, opts)
    // 沿信号：按键只在按下的那一帧为 true
    const key = inp.__held ? false : false
    R.step(s, DT, inp)
    t += DT
    for (const e of s.events) events.push(e)
    s.events.length = 0
  }
  return { s, events, t }
}

// 带按键沿跟踪的 runner（bot 用）
function runBot(seed, maxSec, opts = {}) {
  const s = R.createRun(seed)
  const events = []
  const counts = { jump: 0, djump: 0, slide: 0, coin: 0, smash: 0, power: 0, hit: 0, laughStart: 0, laughEnd: 0, shieldBreak: 0, revive: 0, chapter: 0, bossStart: 0, bossDefeat: 0 }
  let prevJump = false
  let prevSlide = false
  let prevPress = false
  let t = 0
  const maxTicks = Math.round(maxSec / DT)
  for (let i = 0; i < maxTicks && (s.phase === 'run' || s.phase === 'boss'); i++) {
    const b = R.botThink(s, opts)
    const inp = {
      jump: b.jump && !prevJump,
      slide: b.slide && !prevSlide,
      slideHeld: b.slideHeld,
      press: b.press && !prevPress
    }
    prevJump = b.jump
    prevSlide = b.slide
    prevPress = !!b.press
    R.step(s, DT, inp)
    t += DT
    for (const e of s.events) {
      events.push(e)
      if (e.type === 'jump') counts[e.dj ? 'djump' : 'jump']++
      else if (e.type === 'slide') counts.slide++
      else if (e.type === 'coin') counts.coin++
      else if (e.type === 'smash') counts.smash++
      else if (e.type === 'power') counts.power++
      else if (e.type === 'hit') counts.hit++
      else if (e.type === 'laughStart') counts.laughStart++
      else if (e.type === 'laughEnd') counts.laughEnd++
      else if (e.type === 'shieldBreak') counts.shieldBreak++
      else if (e.type === 'revive') counts.revive++
      else if (e.type === 'chapter') counts.chapter++
      else if (e.type === 'bossStart') counts.bossStart++
      else if (e.type === 'bossDefeat') counts.bossDefeat++
    }
    s.events.length = 0
  }
  return { s, events, counts, t }
}

console.log('== 1. 确定性与基础推进 ==')
{
  const a = R.createRun(7)
  const b = R.createRun(7)
  advance(a, 12, (s) => ({ jump: false, slide: false, slideHeld: false }))
  advance(b, 12, () => ({}))
  check('同种子无输入 12s 状态一致', a.x === b.x && a.scoreF === b.scoreF && a.coins === b.coins && a.phase === b.phase, `x=${a.x.toFixed(2)} phase=${a.phase}`)
  check('无输入最终会撞到地面障碍', a.phase === 'dead' && a.cause && ['crate', 'bomber', 'penguin', 'bell'].includes(a.cause.type), `cause=${a.cause && a.cause.name} at ${a.stats.hitAt.toFixed(1)}m`)
  check('首次死亡发生在 6 秒内', a.stats.hitAt / 40 < 6, `hitAt=${a.stats.hitAt.toFixed(1)}m`)
  // 开局障碍随机：不同种子第一组障碍种类/顺序不全相同
  const seqs = []
  for (let sd = 1; sd <= 8; sd++) {
    const s = R.createRun(sd)
    for (let i = 0; i < 2000 && s.patternCount < 5; i++) { R.step(s, DT, {}); s.events.length = 0; if (s.phase === 'dead') break }
    seqs.push(s.obstacles.map((o) => o.type).slice(0, 4).join('>'))
  }
  check('每局障碍生成随机（8 个种子至少 4 种不同障碍序列）', new Set(seqs).size >= 4, seqs.join(' | '))
  check('死亡后 deadT 继续推进', (() => { const d0 = a.deadT; advance(a, 0.5); return a.deadT > d0 + 0.4 })())
  check('分数与距离一致增长', Math.abs(Math.floor(b.scoreF) - Math.floor(Math.max(0, b.distM))) <= 120, `scoreF=${b.scoreF.toFixed(1)} distM=${b.distM.toFixed(1)}`)
}

console.log('== 2. 跳跃 / 二段跳 / 缓冲 ==')
{
  const s = R.createRun(3)
  s.nextX = 1e12; s.obstacles = []; s.pickups = []
  R.step(s, DT, { jump: true })
  let singleMax = 0
  for (let i = 0; i < 120; i++) { R.step(s, DT, {}); singleMax = Math.max(singleMax, s.y) }
  check('单跳最高点 170~200px', singleMax > 170 && singleMax < 200, `maxY=${singleMax.toFixed(1)}`)
  // 二段跳
  const s2 = R.createRun(3)
  s2.nextX = 1e12; s2.obstacles = []; s2.pickups = []
  R.step(s2, DT, { jump: true })
  let apex = 0
  let jumped2 = false
  for (let i = 0; i < 200; i++) {
    const atApex = s2.vy > -60 && !jumped2
    if (atApex) { R.step(s2, DT, { jump: true }); jumped2 = true }
    else R.step(s2, DT, {})
    apex = Math.max(apex, s2.y)
  }
  check('二段跳最高点 > 300px', apex > 300, `maxY=${apex.toFixed(1)} jumps=${s2.jumps}`)
  // 落地恢复
  advance(s2, 1.5)
  check('落地后回到地面且跳跃次数清零', s2.grounded && s2.jumps === 0 && s2.y === 0)
  // 输入缓冲：用掉二段跳后，在落地前 80ms 按跳 → 落地瞬间自动起跳
  const s3 = R.createRun(3)
  s3.nextX = 1e12; s3.obstacles = []; s3.pickups = []
  R.step(s3, DT, { jump: true })
  let usedDouble = false, pressed = false, bufferedJump = false, landedOnce = false
  for (let i = 0; i < 400; i++) {
    if (!usedDouble && s3.jumps === 1 && s3.vy > -40) { usedDouble = true; R.step(s3, DT, { jump: true }) }
    else if (usedDouble && !pressed && s3.vy > 0 && s3.y < 36) { pressed = true; R.step(s3, DT, { jump: true }) }
    else R.step(s3, DT, {})
    for (const e of s3.events) { if (e.type === 'land') landedOnce = true; if (landedOnce && e.type === 'jump' && !e.dj) bufferedJump = true }
    s3.events.length = 0
    if (bufferedJump) break
  }
  check('落地前按跳可缓冲并立刻起跳', bufferedJump && s3.jumps === 1, `jumps=${s3.jumps} vy=${s3.vy.toFixed(0)}`)
}

console.log('== 3. 滑铲钻过落闸 ==')
{
  // 站立撞闸
  const a = R.createRun(11)
  a.nextX = 1e12; a.obstacles = []; a.pickups = []
  a.obstacles.push({ id: 1, type: 'gate', x: 760, S: 1, dead: false, seed: 1 })
  advance(a, 3)
  check('站立不滑铲会撞上落闸', a.phase === 'dead' && a.cause.type === 'gate', `phase=${a.phase} cause=${a.cause && a.cause.name}`)
  // 按住滑铲（松开立即起身）穿过
  const b = R.createRun(11)
  b.nextX = 1e12; b.obstacles = []; b.pickups = []
  b.obstacles.push({ id: 1, type: 'gate', x: 760, S: 1, dead: false, seed: 1 })
  let slid = false
  for (let i = 0; i < 400 && b.phase === 'run'; i++) {
    const dx = 760 - b.x
    const inp = {}
    if (!slid && dx < 0.245 * b.speed) { inp.slide = true; slid = true }
    if (slid) inp.slideHeld = dx > -80 - 46 // 按住直到落闸后缘过身
    R.step(b, DT, inp)
    b.events.length = 0
  }
  check('按住滑铲可钻过落闸', b.phase === 'run' && b.x > 800, `x=${b.x.toFixed(0)} phase=${b.phase} slides=${b.stats.slides}`)
  // 只点一下不按住：滑铲只持续一帧就立刻起身，仍然撞闸（被顶出画面）
  const tap = R.createRun(11)
  tap.nextX = 1e12; tap.obstacles = []; tap.pickups = []
  tap.obstacles.push({ id: 1, type: 'gate', x: 760, S: 1, dead: false, seed: 1 })
  let tapped = false, slideTicks = 0
  for (let i = 0; i < 400 && tap.phase === 'run'; i++) {
    const dx = 760 - tap.x
    const inp = {}
    if (!tapped && dx < 0.245 * tap.speed) { inp.slide = true; inp.slideHeld = true; tapped = true }
    R.step(tap, DT, inp)
    if (tap.sliding) slideTicks++
    tap.events.length = 0
  }
  check('滑铲不按住（只点一下）会立刻起身并撞上落闸', tapped && slideTicks <= 1 && tap.phase === 'dead' && tap.cause.type === 'gate', `滑铲帧数=${slideTicks} phase=${tap.phase} cause=${tap.cause && tap.cause.name}`)
  // 二段跳也不能跳过落闸
  const c = R.createRun(11)
  c.nextX = 1e12; c.obstacles = []; c.pickups = []
  c.obstacles.push({ id: 1, type: 'gate', x: 800, S: 1, dead: false, seed: 1 })
  let j1 = false, j2 = false
  for (let i = 0; i < 400 && c.phase === 'run'; i++) {
    const dx = 800 - c.x
    const inp = {}
    if (!j1 && dx < 170) { inp.jump = true; j1 = true }
    else if (j1 && !j2 && c.jumps === 1 && c.vy > -80) { inp.jump = true; j2 = true }
    R.step(c, DT, inp)
    c.events.length = 0
  }
  check('二段跳无法越过落闸（必须滑铲）', c.phase === 'dead' && c.cause.type === 'gate')
}

console.log('== 4. 只会跳的玩家在第二章落闸失败；bot 能过 ==')
{
  // jumpOnly：用 bot 的起跳判断但永远不滑铲
  const s = R.createRun(1)
  let prevJump = false
  let prevPress = false
  let death = null
  for (let i = 0; i < Math.round(60 / DT) && (s.phase === 'run' || s.phase === 'boss'); i++) {
    const b = R.botThink(s, {})
    const inp = { jump: b.jump && !prevJump, slide: false, slideHeld: false, press: b.press && !prevPress }
    prevJump = b.jump
    prevPress = !!b.press
    s.energy = 0 // 关闭大笑，观察纯操作能力的边界
    R.step(s, DT, inp)
    s.energy = 0
    for (const e of s.events) if (e.type === 'hit') death = { e, chapter: s.chapter, distM: s.distM }
    s.events.length = 0
  }
  check('只会跳的玩家撞在落闸上', s.phase === 'dead' && s.cause && s.cause.type === 'gate' && s.chapter >= 1, `死在 ${s.distM.toFixed(0)}m 第${s.chapter + 1}章 ${s.cause && s.cause.name}`)
}

console.log('== 4b. 空中滑铲 / 踩怪弹起（二段跳不转圈为表现层） ==')
{
  const s = R.createRun(41); s.nextX = 1e12; s.obstacles = []; s.pickups = []
  R.step(s, DT, { jump: true })
  let pressed = false, dived = false, slidOnLand = false
  for (let i = 0; i < 300; i++) {
    if (!pressed && s.jumps === 1 && s.vy > -80) { pressed = true; R.step(s, DT, { slide: true, slideHeld: true }) }
    else R.step(s, DT, { slideHeld: pressed })
    if (pressed && s.fastFall) dived = true
    for (const e of s.events) if (e.type === 'slide' && s.y === 0) slidOnLand = true
    s.events.length = 0
    if (slidOnLand) break
  }
  check('空中按滑铲立刻下砸（fastFall）', dived && pressed)
  check('下砸落地自动接滑铲', slidOnLand && s.sliding === true, `sliding=${s.sliding} slideT=${s.slideT.toFixed(2)}`)
  const t1 = (() => { const a = R.createRun(42); a.nextX = 1e12; a.obstacles = []; a.pickups = []; R.step(a, DT, { jump: true }); let n = 0; while (!a.grounded && n < 500) { R.step(a, DT, {}); n++ } return n })()
  const t2 = (() => { const a = R.createRun(42); a.nextX = 1e12; a.obstacles = []; a.pickups = []; R.step(a, DT, { jump: true }); for (let k = 0; k < 40; k++) R.step(a, DT, {}); R.step(a, DT, { slide: true }); let n = 40; while (!a.grounded && n < 500) { R.step(a, DT, { slideHeld: true }); n++ } return n })()
  check('空中下砸比自然下落更快落地', t2 < t1 - 8, `自然落地 ${t1} 步，下砸落地 ${t2} 步`)
}
{
  const s = R.createRun(43); s.nextX = 1e12; s.pickups = []; s.obstacles = [{ id: 1, type: 'crate', x: 820, S: 1, dead: false, seed: 1 }]
  let jumped = false, stomped = null, vyAfter = 0, obDead = false
  for (let i = 0; i < 600 && s.phase === 'run'; i++) {
    const dx = 820 - s.x
    const inp = {}
    if (!jumped && dx > 0 && dx <= 0.62 * s.speed) { inp.jump = true; jumped = true }
    R.step(s, DT, inp)
    for (const e of s.events) if (e.type === 'stomp') { stomped = e; vyAfter = s.vy }
    s.events.length = 0
    if (stomped) { obDead = s.obstacles.every((o) => o.dead); break }
  }
  check('下落踩中木箱：踩扁并弹起', !!stomped && obDead && vyAfter < -600 && s.phase === 'run', `vyAfter=${vyAfter.toFixed(0)} stomps=${s.stats.stomps}`)
  check('踩怪后跳数重置为 1（还能再二段跳一次）', s.jumps === 1 && !s.grounded)
  advance(s, 1.6)
  check('踩怪弹起后能安全落地', s.phase === 'run' && s.grounded)
  const b = R.createRun(44); b.nextX = 1e12; b.pickups = []; b.obstacles = [{ id: 1, type: 'crate', x: 700, S: 1, dead: false, seed: 1 }]
  advance(b, 3)
  check('地面撞木箱仍会死亡（不是随便碰就踩死）', b.phase === 'dead' && b.cause.type === 'crate')
  const g = R.createRun(45); g.nextX = 1e12; g.pickups = []; g.obstacles = [{ id: 1, type: 'gate', x: 820, S: 1, dead: false, seed: 1 }]
  let j2 = false
  for (let i = 0; i < 400 && g.phase === 'run'; i++) { const dx = 820 - g.x; const inp = {}; if (!j2 && dx > 0 && dx <= 0.3 * g.speed) { inp.jump = true; j2 = true } R.step(g, DT, inp); g.events.length = 0 }
  check('落闸不能踩（跳上去照样撞）', g.phase === 'dead' && g.cause.type === 'gate')
}

console.log('== 4c. 被落闸顶住（唯一不秒死的障碍）：顶出画面才死 / 按住滑铲脱身 / 自动跑回原位 ==')
{
  check('主角初始站位在画面中间偏左（约 37%）', C.WORLD.HERO_X >= 420 && C.WORLD.HERO_X <= 540, `HERO_X=${C.WORLD.HERO_X}（${(C.WORLD.HERO_X / 1280 * 100).toFixed(0)}%）`)
  // 撞到落闸：不立刻死，被顶住并相对画面后退
  const s = R.createRun(51); s.nextX = 1e12; s.pickups = []; s.obstacles = [{ id: 1, type: 'gate', x: 900, S: 1, dead: false, seed: 1 }]
  let blockedAt = null, blockEvents = 0
  for (let i = 0; i < Math.round(4 / DT) && s.phase === 'run'; i++) {
    R.step(s, DT, {})
    for (const e of s.events) if (e.type === 'block') { blockEvents++; blockedAt = +(s.camX / 12).toFixed(1) }
    s.events.length = 0
    if (blockedAt != null && s.push > 220) break
  }
  const sxNow = C.WORLD.HERO_X - s.push
  const gateHalf = C.OBSTACLES.gate.hw
  check('撞到落闸不会立刻死：被顶住、留在场上', blockedAt != null && s.phase === 'run' && s.alive && blockEvents === 1, `被顶住于 ${blockedAt}m，push=${s.push.toFixed(0)}，事件=${blockEvents}`)
  check('被顶住时主角世界坐标不动、相机继续前进、屏幕位置左移', Math.abs(s.x - (900 - gateHalf - 25)) < 2 && s.camX - s.x > 200 && sxNow < C.WORLD.HERO_X - 200, `世界x=${(s.x / 12).toFixed(1)}m 相机=${(s.camX / 12).toFixed(1)}m 屏幕x=${sxNow.toFixed(0)}`)
  // 不操作 → 被推出画面才死
  let diedAt = null
  for (let i = 0; i < Math.round(5 / DT) && s.phase === 'run'; i++) { R.step(s, DT, {}); s.events.length = 0; if (s.phase === 'dead') diedAt = C.WORLD.HERO_X - s.push }
  check('不操作会被顶出画面才死亡（被顶出而非正面撞死）', s.phase === 'dead' && s.cause && s.cause.type === 'gate' && s.cause.pushed === true, `死亡时屏幕x=${diedAt == null ? '-' : diedAt.toFixed(0)}（阈值 ${C.RULES.pushDeathX}） cause=${s.cause && s.cause.name} pushed=${s.cause && s.cause.pushed}`)
}
{
  // 被落闸顶住后按住滑铲：钻过去，脱身后自动跑回原位
  const s = R.createRun(52); s.nextX = 1e12; s.pickups = []; s.obstacles = [{ id: 1, type: 'gate', x: 900, S: 1, dead: false, seed: 1 }]
  let slid = false, cleared = false, homeAt = -1, t = 0
  for (let i = 0; i < Math.round(6 / DT) && s.phase === 'run'; i++) {
    const inp = {}
    if (!slid && s.push > 70) { inp.slide = true; slid = true }
    if (slid) inp.slideHeld = s.x < 900 + 80 + 42 // 钻过落闸后再松手
    R.step(s, DT, inp); s.events.length = 0; t += DT
    if (slid && s.x > 900 + 80 + 42) cleared = true
    if (cleared && s.push === 0 && homeAt < 0) homeAt = +t.toFixed(2)
  }
  check('被落闸挡住后按住滑铲可钻过并继续跑', cleared && s.phase === 'run', `cleared=${cleared} x=${(s.x / 12).toFixed(1)}m push=${s.push.toFixed(0)}`)
  check('脱身后缓一拍再自动跑回初始站位', homeAt > 0 && s.push === 0, `回到原位用时 ${homeAt}s`)
}
{
  // 被落闸顶退很远之后，按住滑铲依然能脱身并跑回原位
  const s = R.createRun(54); s.nextX = 1e12; s.pickups = []; s.obstacles = [{ id: 1, type: 'gate', x: 900, S: 1, dead: false, seed: 1 }]
  let slid = false, cleared = false, home = false
  for (let i = 0; i < Math.round(7 / DT) && s.phase === 'run'; i++) {
    const inp = {}
    if (!slid && s.push > 360) { inp.slide = true; slid = true }
    if (slid) inp.slideHeld = s.x < 900 + 80 + 42
    R.step(s, DT, inp); s.events.length = 0
    if (slid && s.x > 900 + 80 + 42) cleared = true
    if (cleared && s.push === 0) home = true
  }
  check('被顶退很远后仍能按住滑铲脱身并跑回原位', cleared && home && s.phase === 'run', `cleared=${cleared} home=${home} phase=${s.phase} push=${s.push.toFixed(0)}`)
}

console.log('== 5. bot 试玩 ==')
const botRuns = []
for (const seed of [1, 2, 3, 4, 5, 6]) {
  const r = runBot(seed, 90, {})
  botRuns.push({ seed, ...r.s.stats, distM: +r.s.distM.toFixed(1), score: Math.floor(r.s.scoreF), coins: r.s.coins, maxCombo: r.s.maxCombo, chapter: r.s.chapter, loop: r.s.loop, chapterReached: r.s.chapter, phase: r.s.phase, t: +r.t.toFixed(1), cause: r.s.cause ? r.s.cause.name : null, counts: r.counts })
  check(`种子 ${seed}：bot 存活 90s 且跑出 1500m 以上（跨多章 / 多轮）`, (r.s.phase === 'run' || r.s.phase === 'boss') && r.s.distM >= 1500, `t=${r.t.toFixed(1)}s dist=${r.s.distM.toFixed(0)}m ch=${r.s.chapter + 1} score=${Math.floor(r.s.scoreF)} coins=${r.s.coins} jumps=${r.counts.jump} dj=${r.counts.djump} slides=${r.counts.slide} laughs=${r.counts.laughStart} smash=${r.counts.smash} combo=${r.s.maxCombo}${r.s.cause ? ' 死于' + r.s.cause.name + '@' + r.s.distM.toFixed(0) + 'm' : ''}`)
}
{
  const r = runBot(1, 30, {})
  check('30 秒内出现首次大笑（爽点）', r.counts.laughStart >= 1 && r.t <= 30, `laughs=${r.counts.laughStart} at ${r.t.toFixed(1)}s`)
  check('bot 收集中途有连收 combo ≥ 8', r.s.maxCombo >= 8, `maxCombo=${r.s.maxCombo}`)
}

console.log('== 6. 道具：磁铁 / 护盾 / 大笑 / 复活 ==')
{
  // 磁铁：高处奶糖没有磁铁吃不到，有磁铁能吸到
  function magnetCase(on) {
    const s = R.createRun(21)
    s.nextX = 1e12; s.obstacles = []
    s.pickups = []
    for (let i = 0; i < 6; i++) s.pickups.push({ id: 100 + i, kind: 'coin', x: 760 + i * 46, y: 300, taken: false, seed: i })
    if (on) s.magnetT = 6
    advance(s, 2.2)
    return s.coins
  }
  const noMag = magnetCase(false)
  const mag = magnetCase(true)
  check('磁铁把高处奶糖吸过来', mag > noMag && mag >= 4, `无磁铁=${noMag} 有磁铁=${mag}`)
}
{
  // 护盾挡一次
  const s = R.createRun(22)
  s.nextX = 1e12; s.pickups = []
  s.obstacles = [{ id: 1, type: 'crate', x: 700, S: 1, dead: false, seed: 1 }, { id: 2, type: 'crate', x: 1900, S: 1, dead: false, seed: 2 }]
  s.shieldOn = true; s.shieldT = 8
  let broke = false
  let steps = 0
  for (let i = 0; i < 800 && s.phase === 'run' && s.x < 1500; i++) { R.step(s, DT, {}); steps++; for (const e of s.events) if (e.type === 'shieldBreak') broke = true; s.events.length = 0 }
  check('护盾抵挡一次撞击并存活', broke && s.phase === 'run' && s.x >= 1500, `x=${s.x.toFixed(0)} steps=${steps} broke=${broke} shield=${s.shieldOn} inv=${s.invT.toFixed(2)}`)
  advance(s, 3)
  check('护盾破碎后第二次撞击死亡', s.phase === 'dead' && s.cause.type === 'crate')
}
{
  // 超级大笑：能量满自动触发；期间撞障碍不死并得分；结束后能量归零
  const s = R.createRun(23)
  s.nextX = 1e12; s.pickups = []; s.obstacles = []
  s.energy = 99
  s.pickups.push({ id: 1, kind: 'coin', x: 420, y: 70, taken: false, seed: 1 })
  s.obstacles.push({ id: 2, type: 'crate', x: 900, S: 1, dead: false, seed: 2 }, { id: 3, type: 'hammer', x: 980, S: 1, dead: false, seed: 3 })
  let started = 0, smashed = 0, ended = 0
  for (let i = 0; i < Math.round(10 / DT); i++) {
    R.step(s, DT, {})
    for (const e of s.events) { if (e.type === 'laughStart') started++; if (e.type === 'smash') smashed++ ; if (e.type === 'laughEnd') ended++ }
    s.events.length = 0
    if (i === 220) { /* 约 1.8s 时检查 */ }
  }
  check('能量满自动进入超级大笑', started === 1, `started=${started}`)
  check('大笑期间撞碎障碍并加分', smashed >= 2 && (s.phase === 'run' || s.phase === 'boss'), `smashed=${smashed} scoreF=${s.scoreF.toFixed(0)} phase=${s.phase}`)
  check('大笑 5 秒后结束且能量归零', ended >= 1 && s.laughT === 0 && s.energy <= 40, `ended=${ended} energy=${s.energy.toFixed(1)}`)
}
{
  // 复活
  const s = R.createRun(24)
  advance(s, 8, () => ({}))
  check('复活前已死亡', s.phase === 'dead')
  const ok = R.revive(s)
  check('本局首次复活成功', ok && s.phase === 'run' && s.alive && s.revived && s.invT > 2)
  const near = s.obstacles.filter((o) => o.x > s.x - 100 && o.x < s.x + 600)
  check('复活后近处障碍被清空', near.length === 0, `near=${near.length}`)
  advance(s, 1.8, () => ({}))
  check('复活后 2.2 秒无敌内不再死亡', s.phase === 'run' && s.invT > 0.2, `invT=${s.invT.toFixed(2)}`)
  // 关掉无敌与大笑，逼出第二次死亡（途中遇到 BOSS 就帮忙点过去）
  for (let i = 0; i < Math.round(14 / DT) && s.phase !== 'dead'; i++) {
    s.energy = 0; s.laughT = 0; if (s.invT > 0) s.invT = 0
    R.step(s, DT, s.phase === 'boss' ? { press: s.tick % 11 === 0 } : {})
    s.events.length = 0
  }
  const dead2 = s.phase === 'dead' && !!s.cause
  const ok2 = R.revive(s)
  check('二次死亡后本局第二次复活被拒绝', dead2 && ok2 === false, `phase=${s.phase} cause=${s.cause && s.cause.name} pushed=${s.cause && s.cause.pushed}`)
}

console.log('== 7. 无限模式：随机生成 / 宝箱奖励时间 / 难度递增 ==')
{
  // 里程宝箱：跑到 190m 左右出现，吃到后 +30 奶糖、得分倍率、糖雨
  const s = R.createRun(31)
  let chestSeen = null, rewardEv = null, rainCoins = 0
  let pJ = false, pS = false, pP = false
  for (let i = 0; i < Math.round(14 / DT) && s.phase === 'run' && !chestSeen; i++) {
    const b = R.botThink(s, {})
    R.step(s, DT, { jump: b.jump && !pJ, slide: b.slide && !pS, slideHeld: !!b.slideHeld, press: b.press && !pP })
    pJ = b.jump; pS = b.slide; pP = !!b.press
    for (const e of s.events) {
      if (e.type === 'chest') chestSeen = { at: +s.distM.toFixed(1), coinsAfter: s.coins, rewardT: +s.rewardT.toFixed(2) }
    }
    s.events.length = 0
    if (chestSeen) { rewardEv = chestSeen; rainCoins = s.pickups.filter((p) => p.bonus && !p.taken).length; break }
  }
  check('约 190m 出现并吃到里程宝箱', !!rewardEv && rewardEv.at > 170 && rewardEv.at < 215, JSON.stringify(rewardEv))
  check('宝箱立刻 +30 奶糖并开启奖励时间', !!rewardEv && rewardEv.coinsAfter >= 30 && rewardEv.rewardT > 3.5, JSON.stringify(rewardEv))
  check('奖励时间在前方铺出成串奶糖雨', rainCoins >= 8, `rainCoins=${rainCoins}`)
  // 奖励时间倍率：同样跑 1 秒，rewardT>0 的距离分应是 1.5 倍
  function distScore(reward) {
    const a = R.createRun(77)
    a.nextX = 1e12; a.obstacles = []; a.pickups = []
    if (reward) a.rewardT = 50
    const s0 = a.scoreF
    advance(a, 1.0)
    return a.scoreF - s0
  }
  const n0 = distScore(false), n1 = distScore(true)
  check('奖励时间得分 ×1.5', Math.abs(n1 / n0 - 1.5) < 0.02, `普通=${n0.toFixed(1)} 奖励=${n1.toFixed(1)} 比值=${(n1 / n0).toFixed(3)}`)
  // 奖励时间会自然结束并发事件
  const t = R.createRun(78)
  t.nextX = 1e12; t.obstacles = []; t.pickups = []; t.rewardT = 1.2
  let ended = false
  for (let i = 0; i < 300; i++) { R.step(t, DT, {}); for (const e of t.events) if (e.type === 'rewardEnd') ended = true; t.events.length = 0 }
  check('奖励时间结束后自动恢复 1 倍得分', ended && t.rewardT === 0)
  // 难度递增：距离越远速度越快，封顶 1050
  check('速度随距离持续上升并在 1050 封顶', C.speedAt(0) === 470 && C.speedAt(3000) > C.speedAt(1000) && C.speedAt(20000) === 1050, `0m=${C.speedAt(0)} 1000m=${C.speedAt(1000).toFixed(0)} 3000m=${C.speedAt(3000).toFixed(0)} 20000m=${C.speedAt(20000)}`)
  // 第二圈起使用更难图案池
  check('第二圈起启用 hardPool（更难图案）', C.CHAPTERS.every((c) => !c.hardPool || Object.keys(c.hardPool).every((id) => !!C.PATTERN[id])) && Object.keys(C.CHAPTERS[0].hardPool).length > 0)
  // 覆盖所有新增图案：每个章节池里的图案都能至少构造一次不报错
  let built = 0
  for (const p of C.PATTERNS) { const o = p.build(1.3); if (o.obs && o.picks && o.span > 0 && o.gap > 0) built++ }
  check('全部图案可构造且参数合法', built === C.PATTERNS.length, `patterns=${built}/${C.PATTERNS.length}`)
  // 三只宝箱节奏：bot 跑 30 秒至少吃到 2 只
  const r = runBot(9, 30, {})
  check('30 秒内可吃到至少 2 只里程宝箱', r.s.stats.chests >= 2, `chests=${r.s.stats.chests} dist=${r.s.distM.toFixed(0)}m`)
  // 每日任务：按日期稳定、抽 3 个不重复
  const m1 = C.pickDailyMissions('2026-12-23'), m2 = C.pickDailyMissions('2026-12-23'), m3 = C.pickDailyMissions('2026-12-24')
  check('每日任务按日期固定抽 3 个且互不重复', m1.length === 3 && new Set(m1.map((m) => m.id)).size === 3 && m1.map((m) => m.id).join() === m2.map((m) => m.id).join(), `12-23: ${m1.map((m) => m.name + '→' + m.reward).join(' / ')}；12-24: ${m3.map((m) => m.id).join(',')}`)
}

console.log('== 8. 长局：章节推进 / 循环 / 速度上限 ==')
{
  const r = runBot(1, 240, { greedy: true })
  const s = r.s
  check('贪心 bot 240s 内跑完一圈进入第 2 轮', s.loop >= 1 && s.distM > C.LOOP_LEN, `dist=${s.distM.toFixed(0)}m loop=${s.loop + 1} ch=${s.chapter + 1} score=${Math.floor(s.scoreF)} coins=${s.coins} laughs=${r.counts.laughStart} smash=${r.counts.smash} chests=${s.stats.chests} maxCombo=${s.maxCombo} phase=${s.phase}${s.cause ? ' 死于' + s.cause.name + '@' + s.distM.toFixed(0) + 'm' : ''}`)
  check('基础速度封顶（含加速带/大笑倍率后不超过上限×倍率）', s.speed <= C.RULES.speedCap * C.RULES.boostMul * C.RULES.laughSpeedMul + 1e-6, `speed=${s.speed.toFixed(1)} base=${C.speedAt(s.distM).toFixed(0)} cap=${C.RULES.speedCap} 上限(含倍率)=${(C.RULES.speedCap * C.RULES.boostMul * C.RULES.laughSpeedMul).toFixed(0)}`)
  const bossMarks = Math.floor(s.distM / C.RULES.bossEveryM)
  check('240 秒长局跑过多个 BOSS 里程并连点击败每个守关 BOSS', s.distM >= C.RULES.bossEveryM && r.counts.bossStart >= 1 && r.counts.bossStart === r.counts.bossDefeat && s.stats.bosses === r.counts.bossDefeat && s.stats.bosses >= bossMarks - 1, `dist=${s.distM.toFixed(0)}m bossStart=${r.counts.bossStart} bossDefeat=${r.counts.bossDefeat} bosses=${s.stats.bosses} 里程应过=${bossMarks}`)
  check('第 2 轮速度高于第 1 轮', C.speedAt(100 + C.LOOP_LEN) > C.speedAt(100) + 30, `loop0=${C.speedAt(100).toFixed(0)} loop1=${C.speedAt(100 + C.LOOP_LEN).toFixed(0)}`)
  check('全部 7 章都有背景与图案池', C.CHAPTERS.length === 7 && C.CHAPTERS.every((c) => c.bg && Object.keys(c.pool).length > 0 && c.len > 0))
  check('每个章节池里的图案都存在', C.CHAPTERS.every((c) => Object.keys(c.pool).every((id) => !!C.PATTERN[id])))
  check('每个教学图案存在', C.CHAPTERS.every((c) => !c.teach || !!C.PATTERN[c.teach]))
  check('章节总长 = LOOP_LEN', Math.abs(C.LOOP_LEN - C.CHAPTERS.reduce((a, c) => a + c.len, 0)) < 1e-6, `LOOP_LEN=${C.LOOP_LEN}`)
}
{
  // 贪心 vs 稳健：两条路线的存活/得分差异（可复现）
  const rows = []
  for (const seed of [1, 2, 3]) {
    const safe = runBot(seed, 60, {})
    const greedy = runBot(seed, 60, { greedy: true })
    rows.push({ seed, safe: { dist: +safe.s.distM.toFixed(0), score: Math.floor(safe.s.scoreF), coins: safe.s.coins, phase: safe.s.phase }, greedy: { dist: +greedy.s.distM.toFixed(0), score: Math.floor(greedy.s.scoreF), coins: greedy.s.coins, phase: greedy.s.phase } })
  }
  check('稳健与贪心两条策略都能跑满 60s', rows.every((r) => r.safe.phase === 'run' && r.greedy.phase === 'run'), JSON.stringify(rows))
  check('贪心路线奶糖数不少于稳健路线（允许 ±10 的随机波动）', rows.every((r) => r.greedy.coins >= r.safe.coins - 10), rows.map((r) => `${r.seed}:${r.safe.coins}→${r.greedy.coins}`).join(' '))
}

console.log('== 9. 新机制：按住滑铲 / 正面碰撞 / 加速带冲刺 ==')
{
  // 9.1 地面按住滑铲不限时，松开当帧立即起身，再按可续滑
  const s = R.createRun(101); s.nextX = 1e12; s.obstacles = []; s.pickups = []
  let slideEvents = 0, heldTicks = 0, falseTicks = 0
  for (let i = 0; i < 480; i++) {
    const inp = i === 0 ? { slide: true, slideHeld: true } : { slideHeld: true }
    R.step(s, DT, inp)
    for (const e of s.events) if (e.type === 'slide') slideEvents++
    s.events.length = 0
    if (i >= 1 && i <= 420) { heldTicks++; if (!s.sliding) falseTicks++ }
  }
  const slideT = s.slideT
  R.step(s, DT, {})
  const endedNow = s.sliding === false && s.events.some((e) => e.type === 'slideEnd')
  s.events.length = 0
  for (let i = 0; i < 14; i++) R.step(s, DT, {})
  R.step(s, DT, { slide: true, slideHeld: true })
  const again = s.sliding === true && s.stats.slides === 2
  check('地面按住滑铲不限时：按住 3.5 秒仍在滑铲，只起步一次', heldTicks === 420 && falseTicks === 0 && slideEvents === 1 && slideT > 3.4, `按住${heldTicks}帧 中断${falseTicks}次 slideT=${slideT.toFixed(2)}s 起步=${slideEvents}`)
  check('松开滑铲键当帧立即起身（slideEnd）', endedNow)
  check('松开后再按可重新滑铲', again, `slides=${s.stats.slides}`)
}
{
  // 9.2 空中按住滑铲：稍微加速下降；松开立刻取消；一直按住则落地接滑铲
  const a = R.createRun(102); a.nextX = 1e12; a.obstacles = []; a.pickups = []
  R.step(a, DT, { jump: true })
  for (let i = 0; i < 18; i++) R.step(a, DT, {})
  R.step(a, DT, { slide: true, slideHeld: true })
  const diveOn = a.fastFall === true && !a.grounded
  for (let i = 0; i < 4; i++) R.step(a, DT, { slideHeld: true })
  const diveHeld = a.fastFall === true && !a.grounded && a.sliding === false
  R.step(a, DT, {})
  const offNow = a.fastFall === false && a.sliding === false && !a.grounded
  check('空中按住滑铲会加速下降（不直接滑铲）', diveOn && diveHeld)
  check('空中松开滑铲立刻取消下砸', offNow)
  const b = R.createRun(103); b.nextX = 1e12; b.obstacles = []; b.pickups = []
  R.step(b, DT, { jump: true })
  let landedAt = -1
  for (let i = 0; i < 300; i++) { R.step(b, DT, { slideHeld: true }); if (b.grounded) { landedAt = i; break } }
  const landedSliding = b.sliding === true
  for (let i = 0; i < 60; i++) R.step(b, DT, { slideHeld: true })
  check('空中按住下砸落地后自动接滑铲并持续按住保持', landedAt > 0 && landedSliding && b.sliding === true && b.slideT > 0.4, `落地帧=${landedAt} sliding=${b.sliding} slideT=${b.slideT.toFixed(2)}`)
}
{
  // 9.3 小怪：正面碰到直接死（不再顶退）；从上方落下可以踩死弹起
  const bad = []
  for (const tp of ['penguin', 'bomber', 'dog', 'fly']) {
    const s = R.createRun(110); s.nextX = 1e12; s.pickups = []; s.obstacles = [{ id: 1, type: tp, x: 640, S: 1, dead: false, seed: 1 }]
    advance(s, 3)
    if (!(s.phase === 'dead' && s.cause && s.cause.type === tp && s.cause.pushed === false && !s.cause.fall && s.obstacles[0].dead === false)) bad.push(`${tp}:${s.phase}/${s.cause && s.cause.name}/pushed=${s.cause && s.cause.pushed}`)
  }
  check('正面碰到小怪（企鹅/炸弹/狗/黑化企鹅）直接出局，不会顶退', bad.length === 0, bad.join(' | ') || '4 种小怪均正面撞死')
  const st = R.createRun(43); st.nextX = 1e12; st.pickups = []; st.obstacles = [{ id: 1, type: 'penguin', x: 820, S: 1, dead: false, seed: 1 }]
  let stomped = false, vyAfter = 0, jumpedP = false
  for (let i = 0; i < 600 && st.phase === 'run'; i++) {
    const dx = 820 - st.x
    const inp = {}
    if (!jumpedP && st.grounded && dx > 0 && dx <= 0.64 * st.speed) { inp.jump = true; jumpedP = true }
    R.step(st, DT, inp)
    for (const e of st.events) if (e.type === 'stomp') { stomped = true; vyAfter = st.vy }
    st.events.length = 0
    if (stomped) break
  }
  check('从上方踩中凑企鹅：踩扁并弹起', stomped && st.phase === 'run' && vyAfter < -600 && st.obstacles[0].dead === true, `stomped=${stomped} phase=${st.phase} vyAfter=${vyAfter.toFixed(0)} cause=${st.cause && st.cause.name}`)
}
{
  // 9.6 加速带：踩上进入冲刺（提速 + 撞碎沿途障碍）；到时结束恢复
  const s = R.createRun(140); s.nextX = 1e12; s.obstacles = []; s.pickups = [{ id: 1, kind: 'boost', x: 540, y: 8, taken: false, seed: 1 }]
  let boostEv = false, collected = false
  for (let i = 0; i < 200 && !collected; i++) {
    R.step(s, DT, {})
    for (const e of s.events) if (e.type === 'boost') boostEv = true
    s.events.length = 0
    if (s.boostT > 0) collected = true
  }
  const boostT0 = s.boostT
  R.step(s, DT, {})
  const baseSp = C.speedAt(s.distM), spNow = s.speed
  check('踩上加速带进入冲刺：计时启动、有 boost 事件', collected && boostEv && Math.abs(boostT0 - C.RULES.boostTime) < 0.05 && s.stats.boosts === 1, `boostT=${boostT0.toFixed(2)} boosts=${s.stats.boosts}`)
  check('冲刺期间速度 = 基础速度 × 加速倍率', baseSp > 0 && Math.abs(spNow / baseSp - C.RULES.boostMul) < 0.01, `基础=${baseSp.toFixed(1)} 冲刺=${spNow.toFixed(1)} 比值=${(spNow / baseSp).toFixed(3)}`)
  s.obstacles.push({ id: 2, type: 'crate', x: s.x + 420, S: 1, dead: false, seed: 2 })
  let smashed = false
  for (let i = 0; i < 200 && s.phase === 'run' && !smashed; i++) {
    R.step(s, DT, {})
    for (const e of s.events) if (e.type === 'smash' && e.boost) smashed = true
    s.events.length = 0
  }
  check('冲刺期间正面撞上障碍会撞碎而不是出局', smashed && s.phase === 'run' && s.stats.smashes >= 1, `smashed=${smashed} phase=${s.phase} smash=${s.stats.smashes}`)
  let ended = false
  for (let i = 0; i < 500 && !ended; i++) {
    R.step(s, DT, {})
    for (const e of s.events) if (e.type === 'boostEnd') ended = true
    s.events.length = 0
  }
  R.step(s, DT, {}) // 结束后再跑一帧，速度按新状态重算
  const expBase = C.speedAt(s.distM) * (s.laughT > 0 ? C.RULES.laughSpeedMul : 1)
  check('冲刺到时结束并恢复基础速度', ended && s.boostT === 0 && Math.abs(s.speed / expBase - 1) < 0.001, `boostT=${s.boostT} speed=${s.speed.toFixed(2)} 期望=${expBase.toFixed(2)}`)
}
{
  // 9.7 无限模式一局里确实会出现加速带，且加速带不压在障碍贴图上
  const s = R.createRun(5)
  let pj = false, ps = false, pp = false
  const pads = new Map()
  let badPad = 0, maxPads = 0
  for (let i = 0; i < Math.round(40 / DT) && (s.phase === 'run' || s.phase === 'boss'); i++) {
    const b = R.botThink(s, {})
    R.step(s, DT, { jump: b.jump && !pj, slide: b.slide && !ps, slideHeld: !!b.slideHeld, press: b.press && !pp })
    pj = b.jump; ps = b.slide; pp = !!b.press
    s.events.length = 0
    for (const p of s.pickups) {
      if (p.kind !== 'boost' || p.taken || p.x < s.x - 40) continue
      if (!pads.has(p.id)) pads.set(p.id, { ok: true })
      let clash = false
      for (const o of s.obstacles) {
        if (o.dead) continue
        const d = C.OBSTACLES[o.type]
        const half = o.type === 'gate' ? d.hw * o.S : (d.kind === 'ground' ? Math.max(d.hw * o.S, d.dw * 0.5 * (0.86 + 0.14 * Math.min(1.6, o.S))) : 0)
        if (half > 0 && Math.abs(o.x - p.x) - half < 72) { clash = true; break }
      }
      if (clash && pads.get(p.id).ok) { pads.get(p.id).ok = false; badPad++ }
    }
    maxPads = Math.max(maxPads, pads.size)
  }
  check('40 秒无限模式中会多次出现加速带', pads.size >= 3, `出现加速带=${pads.size}`)
  check('加速带都铺在空地：不压障碍贴图', pads.size >= 3 && badPad === 0, `压到障碍的加速带=${badPad}/${pads.size}`)
  check('bot 在这 40 秒里踩过加速带并存活', (s.phase === 'run' || s.phase === 'boss') && s.stats.boosts >= 2, `boosts=${s.stats.boosts} phase=${s.phase} dist=${s.distM.toFixed(0)}m`)
}

console.log('== 10. 守关 BOSS：每 4500 米登场 · 世界暂停 · 连点蓄力 · 击败进入下一关 ==')
{
  const s = R.createRun(201)
  // 直接推到第 1 个 4500 米前一点，省去长时间空跑
  s.camX = C.RULES.bossEveryM * C.WORLD.PX_PER_M - 70
  s.x = s.camX; s.distM = s.camX / C.WORLD.PX_PER_M
  s.obstacles = []; s.pickups = []; s.nextX = 1e12
  let pj = false, pp = false
  let b0 = null, defeat = null, hitCount = 0, hitSeq = [], freezeOk = true, freezeDist = null, clearOk = null, screenOk = null
  let ranBefore = null
  for (let i = 0; i < 3000; i++) {
    if (s.phase === 'run' && !b0) ranBefore = s.distM
    const b = R.botThink(s, {})
    R.step(s, DT, { jump: false, slide: false, slideHeld: false, press: b.press && !pp })
    pj = b.jump; pp = !!b.press
    if (s.phase === 'boss') {
      if (freezeDist == null) freezeDist = s.distM
      else if (s.distM !== freezeDist) freezeOk = false
    }
    for (const e of s.events) {
      if (e.type === 'bossStart' && !b0) {
        b0 = { idx: e.chapter, stage: e.stage, name: e.name, need: e.need, distM: +s.distM.toFixed(1), phase: s.phase, boss: s.boss && s.boss.name }
        clearOk = s.obstacles.filter((o) => !o.dead && o.x < s.camX + C.RULES.bossClearAhead - 1).length === 0
        screenOk = s.grounded === true && s.sliding === false && s.y === 0 && s.bossAtM === C.RULES.bossEveryM * 2
      }
      if (e.type === 'bossHit') { hitCount++; hitSeq.push(e.charge) }
      if (e.type === 'bossDefeat' && !defeat) defeat = { gain: e.score, stage: e.stage, name: e.name, phase: s.phase, bosses: s.stats.bosses, bossGone: s.boss ? s.boss.defeated : null, nextM: Math.round(e.nextM), bossAtM: s.bossAtM, bossStage: s.bossStage }
    }
    s.events.length = 0
    if (defeat) break
  }
  check('4500 米之前不会冒出 BOSS；跑满 4500 米时守关 BOSS 登场接管画面', ranBefore != null && ranBefore < C.RULES.bossEveryM && !!b0 && b0.phase === 'boss' && b0.distM >= C.RULES.bossEveryM && b0.distM < C.RULES.bossEveryM + 5 && b0.name === '发条爆破王' && b0.stage === 0, JSON.stringify(b0) + ' 登场前=' + (ranBefore && ranBefore.toFixed(1)))
  check('BOSS 登场时角色站定、前方清出安全跑道，下一个 BOSS 排到 9000 米', screenOk === true && clearOk === true, '站定=' + screenOk + ' 前方无障碍=' + clearOk)
  check('BOSS 战期间世界暂停（里程不再推进）', freezeOk === true && !!defeat, 'freezeOk=' + freezeOk)
  check('连点蓄力：每次点击 +1，累计 need 次（第 8 次打满）', b0 && hitCount === b0.need - 1 && hitSeq[0] === 1 && hitSeq[hitSeq.length - 1] === b0.need - 1, 'need=' + (b0 && b0.need) + ' bossHit=' + hitCount + ' 序列=' + hitSeq.join(','))
  check('蓄力打满即击败 BOSS：回到跑道、+分数、记录击败数', !!defeat && defeat.phase === 'run' && defeat.bossGone === true && defeat.gain === C.RULES.bossScore && defeat.bosses === 1 && defeat.bossStage === 1, JSON.stringify(defeat))
  check('击败后进入下一关：距下一个 BOSS 约 4500 米', defeat && defeat.bossAtM === C.RULES.bossEveryM * 2 && defeat.nextM > C.RULES.bossEveryM - 100 && defeat.nextM <= C.RULES.bossEveryM, 'nextM=' + (defeat && defeat.nextM) + ' bossAtM=' + (defeat && defeat.bossAtM))
}
{
  // 连续 8 关：每 4500 米一个 BOSS，蓄力次数逐关 +2，立绘 7 个循环
  const s = R.createRun(202)
  const list = []
  for (let stage = 0; stage < 8; stage++) {
    const target = C.RULES.bossEveryM * (stage + 1) * C.WORLD.PX_PER_M - 70
    s.camX = target; s.x = target; s.distM = target / C.WORLD.PX_PER_M; s.push = 0
    s.obstacles = []; s.pickups = []; s.nextX = 1e12
    const loc = C.locate(s.distM); s.chapter = loc.chapter; s.loop = loc.loop
    let b0 = null
    for (let i = 0; i < 600 && !b0; i++) {
      R.step(s, DT, {})
      for (const e of s.events) if (e.type === 'bossStart') b0 = { stage: e.stage, name: e.name, need: e.need, distM: Math.floor(s.distM), idx: e.chapter }
      s.events.length = 0
    }
    list.push(b0)
    for (let i = 0; i < 4000 && s.phase === 'boss'; i++) { R.step(s, DT, { press: i % 6 === 0 }); s.events.length = 0 }
  }
  check('每 4500 米一个 BOSS：4.5km、9km … 36km 依次登场', list.length === 8 && list.every((x, i) => x && x.distM >= C.RULES.bossEveryM * (i + 1) && x.distM < C.RULES.bossEveryM * (i + 1) + 2), list.map((x) => x && x.distM).join(','))
  check('蓄力次数逐关 +2（8/10/12/…/22），BOSS 立绘按 7 个循环（第 8 关回到第 1 个）', list.every((x, i) => x && x.need === 8 + i * 2 && x.stage === i) && list[7].name === list[0].name && list[7].idx === 0, list.map((x) => x && (x.need + ':' + x.name)).join(' / '))
  check('连续 8 关击败后 bossStage=8、击败数=8，下一个 BOSS 排在 40.5km', s.bossStage === 8 && s.stats.bosses === 8 && s.phase === 'run' && s.bossAtM === C.RULES.bossEveryM * 9, 'stage=' + s.bossStage + ' bosses=' + s.stats.bosses + ' bossAtM=' + s.bossAtM)
}

const summary = { when: new Date().toISOString(), passed: results.filter((r) => r.pass).length, failed, total: results.length, botRuns, results }
mkdirSync(resolve(here, '../qa'), { recursive: true })
writeFileSync(resolve(here, '../qa/rules-report.json'), JSON.stringify(summary, null, 2))
console.log(`\n结果：${summary.passed}/${summary.total} 通过，${failed} 失败`)
process.exit(failed ? 1 : 0)
