/* 奶龙酷跑 · 纯规则模拟（固定步长 1/120s，可复现，无 DOM 依赖）
 * createRun(seed) -> state; step(state, dt, input); botThink(state, opts); revive(state)
 * input: { jump:boolean(按下沿), slide:boolean(按下沿), slideHeld:boolean(按住) }
 *
 * 坐标：相机位置 camX（世界横向进度），主角世界坐标 x = camX - push。
 *   push = 主角相对相机的"落后量"：0 表示站在初始站位 HERO_X；
 *   被障碍顶住时主角原地顶住、相机继续前进 → push 增大、屏幕位置左移；靠近画面左缘才死亡；
 *   脱离阻挡后短暂缓一拍，再自动加速跑回原位（push 归零）。
 */
;(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./content.js'))
  else root.NKRules = factory(root.NKContent)
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict'
  const { VIEW, WORLD, PHYS, RULES, OBSTACLES, PICKUPS, PATTERN, CHAPTERS, BOSSES, LOOP_LEN, REF_SPEED, locate, speedAt } = C

  function mulberry32(a) {
    return function () {
      a |= 0
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  function clampS(s) {
    return Math.max(0.82, Math.min(1.85, s))
  }

  function createRun(seed) {
    const sd = (Number(seed) >>> 0) || 1
    const s = {
      seed: sd,
      rng: mulberry32(sd),
      tick: 0,
      time: 0,
      // 相机与主角
      camX: 0,
      x: 0,
      push: 0,
      blocked: false,
      blockSrc: null,
      blockT: 0,
      recoverT: 0,
      distM: 0,
      speed: RULES.startSpeed,
      // 运动
      y: 0,
      vy: 0,
      grounded: true,
      jumps: 0,
      sliding: false,
      slideT: 0,
      slideCd: 0,
      fastFall: false,
      spin: 0,
      buffJump: 0,
      buffSlide: 0,
      // 状态
      energy: RULES.startEnergy,
      laughT: 0,
      magnetT: 0,
      shieldOn: false,
      shieldT: 0,
      invT: 0,
      rewardT: 0,
      chests: 0,
      nextChestX: 0,
      boostT: 0,
      nextPadX: 0,
      lastEndX: 0,
      holdJumped: false,
      // 计分
      scoreF: 0,
      coins: 0,
      combo: 0,
      comboT: 0,
      maxCombo: 0,
      // 进度
      loop: 0,
      chapter: 0,
      chapterT: 0,
      // 阶段
      alive: true,
      phase: 'run',
      deadT: 0,
      cause: null,
      revived: false,
      // 守关 BOSS（每 4500 米一个）
      boss: null,
      bossT: 0,
      bossDoneT: 0,
      bossAtM: RULES.bossEveryM,
      bossStage: 0,
      // 实体
      obstacles: [],
      pickups: [],
      nextX: 900,
      patternCount: 0,
      lastPatternId: '',
      pendingTeach: null,
      idc: 0,
      events: [],
      stats: { jumps: 0, djumps: 0, slides: 0, smashes: 0, coins: 0, laughs: 0, hits: 0, hitAt: 0, maxY: 0, chests: 0, rewardCoins: 0, stomps: 0, blocks: 0, boosts: 0, bosses: 0 }
    }
    // 第一只里程宝箱 / 第一条加速带的位置带 ±随机（每局不同）
    s.nextChestX = RULES.chestFirstM * (0.92 + s.rng() * 0.16) * WORLD.PX_PER_M
    s.nextPadX = RULES.padFirstM * (0.9 + s.rng() * 0.2) * WORLD.PX_PER_M
    return s
  }

  function pickPatternId(s) {
    const ch = CHAPTERS[s.chapter]
    const pool = s.loop >= 1 && ch.hardPool ? ch.hardPool : ch.pool
    const ids = []
    let tot = 0
    for (const k in pool) {
      if (pool[k] > 0) { ids.push([k, pool[k]]); tot += pool[k] }
    }
    const draw = () => {
      let r = s.rng() * tot
      for (let i = 0; i < ids.length; i++) { r -= ids[i][1]; if (r <= 0) return ids[i][0] }
      return ids[ids.length - 1][0]
    }
    let id = draw()
    // 同一图案不连续出现太多次
    if (id === s.lastPatternId && s.rng() < 0.65) id = draw()
    return id
  }

  function spawnPattern(s) {
    let pid
    if (s.patternCount === 0) pid = 'coin_run' // 开局先给一串奶糖热身，之后全部随机
    else if (s.pendingTeach) { pid = s.pendingTeach; s.pendingTeach = null }
    else pid = pickPatternId(s)
    const pat = PATTERN[pid]
    if (!pat) pid = 'coin_run'
    const P = PATTERN[pid]
    const base = speedAt(s.camX / WORLD.PX_PER_M)
    const S = clampS(base / REF_SPEED)
    const out = P.build(S)
    const ox = s.nextX
    for (const o of out.obs) {
      const def = OBSTACLES[o.type]
      s.obstacles.push({ id: ++s.idc, type: o.type, x: ox + o.dx, S, dead: false, seed: (s.rng() * 9973) | 0, oy: o.oy || 0 })
    }
    for (const p of out.picks) s.pickups.push({ id: ++s.idc, kind: p.kind, x: ox + p.dx, y: p.y, taken: false, seed: (s.rng() * 9973) | 0 })
    // 每 5 组图案前放一个道具（磁铁 → 护盾 → 黄桃罐头循环）
    if (s.patternCount > 0 && s.patternCount % 5 === 0) {
      const cycle = ['magnet', 'shield', 'can']
      const kind = cycle[((s.patternCount / 5 - 1) | 0) % 3]
      s.pickups.push({ id: ++s.idc, kind, x: ox - 196 * S, y: 78, taken: false, seed: 0 })
    }
    // 里程宝箱：按距离节奏投放（位置带随机浮动，避开障碍与道具）
    let chestGuard = 0
    while (s.nextChestX <= s.camX + WORLD.SPAWN_AHEAD && chestGuard++ < 3) {
      let cx = s.nextChestX
      for (let t = 0; t < 6; t++) {
        const clash = s.obstacles.some((o) => !o.dead && Math.abs(o.x - cx) < 150 * o.S) || s.pickups.some((p) => p.kind !== 'coin' && Math.abs(p.x - cx) < 110)
        if (!clash) break
        cx += (t % 2 ? -1 : 1) * (140 + s.rng() * 80)
      }
      s.pickups.push({ id: ++s.idc, kind: 'chest', x: cx, y: 78, taken: false, seed: (s.rng() * 9973) | 0 })
      s.nextChestX = cx + RULES.chestEveryM * (0.92 + s.rng() * 0.16) * WORLD.PX_PER_M
    }
    // 加速带：按距离节奏铺在每段图案之后的安全空地上（紧跟本段图案、离下一段图案留足 230px+，绝不压障碍）
    // 间距抖动：每个图案之间留白随机 ±15%，偶尔多歇一拍
    const gapJit = 0.9 + s.rng() * 0.3 + (s.rng() < 0.08 ? 0.35 : 0)
    const gapLen = out.gap * gapJit * base
    const newNextX = ox + out.span + gapLen
    if (s.nextPadX <= s.camX + WORLD.SPAWN_AHEAD) {
      const PAD_OFF = 95 // 离本段图案真正的最右缘 95px
      const PAD_ROOM = 236 // 离下一段图案起点至少 236px（落闸立柱最宽也就 148px）
      // 图案声明的 span 有时比落闸立柱还短：按实际贴图/判定外沿算出右边界
      let rightMost = out.span
      for (const o of out.obs) {
        const d = OBSTACLES[o.type]
        const half = o.type === 'gate' ? d.hw * S : (d.kind === 'ground' ? Math.max(d.hw * S, d.dw * 0.5 * 0.86) : 0)
        if (o.dx + half > rightMost) rightMost = o.dx + half
      }
      const px = Math.round(ox + rightMost + PAD_OFF)
      const padFree = px > s.camX + 130 && gapLen >= PAD_ROOM + PAD_OFF + (rightMost - out.span) &&
        !s.pickups.some((p) => p.kind !== 'coin' && Math.abs(p.x - px) < 128)
      if (padFree) {
        s.pickups.push({ id: ++s.idc, kind: 'boost', x: px, y: 8, taken: false, seed: (s.rng() * 9973) | 0 })
        s.nextPadX = px + RULES.padEveryM * (0.9 + s.rng() * 0.2) * WORLD.PX_PER_M
      } else {
        s.nextPadX = ox + 260 // 这段空地不够宽，顺延到后面的间隔
      }
    }
    s.lastEndX = ox + out.span
    s.nextX = newNextX
    s.patternCount++
    s.lastPatternId = pid
  }

  // 主角世界坐标碰撞盒（世界 x，屏幕 y）
  function heroRect(state) {
    const hw = state.sliding ? PHYS.slideW / 2 : PHYS.standW / 2
    const h = state.sliding ? PHYS.slideH : PHYS.standH
    const bottom = WORLD.GROUND_Y - state.y
    return { x0: state.x - hw, x1: state.x + hw, y0: bottom - h, y1: bottom }
  }

  function addEnergy(state, amt) {
    if (state.laughT > 0) return
    state.energy = Math.min(RULES.energyMax, state.energy + amt)
    if (state.energy >= RULES.energyMax) startLaugh(state)
  }

  function startLaugh(state) {
    state.laughT = RULES.laughTime
    state.invT = Math.max(state.invT, RULES.laughTime)
    state.energy = RULES.energyMax
    state.stats.laughs++
    state.events.push({ type: 'laughStart' })
  }

  // 里程宝箱奖励：得分 ×1.5 持续数秒 + 前方铺一串弧形奶糖雨
  function startReward(state) {
    state.rewardT = Math.max(state.rewardT, RULES.rewardTime)
    const n = RULES.rewardCoins
    const S = clampS(speedAt(state.distM) / REF_SPEED)
    for (let i = 0; i < n; i++) {
      const x = state.camX + 430 + i * 46 * S
      let blockedCol = false
      for (const o of state.obstacles) {
        if (o.dead) continue
        const def = OBSTACLES[o.type]
        if (def.kind === 'air' && Math.abs(o.x - x) < def.hw * o.S + 36) { blockedCol = true; break }
      }
      if (blockedCol) continue
      const t = n > 1 ? i / (n - 1) : 0.5
      state.pickups.push({ id: ++state.idc, kind: 'coin', x, y: 70 + 250 * Math.sin(Math.PI * t), taken: false, seed: (state.rng() * 9973) | 0, bonus: true })
    }
  }

  function collectPickup(state, p) {
    p.taken = true
    const ev = state.events
    if (p.kind === 'coin') {
      state.coins++
      state.stats.coins++
      if (p.bonus) state.stats.rewardCoins++
      state.combo++
      state.comboT = RULES.comboWindow
      if (state.combo > state.maxCombo) state.maxCombo = state.combo
      state.scoreF += RULES.coinScore + (state.combo >= 10 ? 2 : 0)
      ev.push({ type: 'coin', combo: state.combo, wx: p.x, wy: p.y })
      addEnergy(state, RULES.coinEnergy)
      // 连收每满 20 份额外回能量（滚雪球更快进大笑）
      if (state.combo > 0 && state.combo % RULES.comboEnergyEvery === 0 && state.laughT <= 0) {
        addEnergy(state, RULES.comboEnergy)
        ev.push({ type: 'comboBonus', combo: state.combo })
      }
    } else if (p.kind === 'magnet') {
      state.magnetT = RULES.magnetTime
      state.scoreF += RULES.magnetScore
      ev.push({ type: 'power', kind: 'magnet', wx: p.x, wy: p.y })
    } else if (p.kind === 'shield') {
      state.shieldOn = true
      state.shieldT = RULES.shieldTime
      state.scoreF += RULES.shieldScore
      ev.push({ type: 'power', kind: 'shield', wx: p.x, wy: p.y })
    } else if (p.kind === 'can') {
      state.scoreF += RULES.canScore
      ev.push({ type: 'power', kind: 'can', wx: p.x, wy: p.y })
      addEnergy(state, RULES.canEnergy)
    } else if (p.kind === 'chest') {
      state.chests++
      state.stats.chests++
      state.coins += RULES.chestCoins
      state.scoreF += RULES.chestScore
      ev.push({ type: 'chest', wx: p.x, wy: p.y })
      addEnergy(state, RULES.chestEnergy)
      startReward(state)
    } else if (p.kind === 'boost') {
      state.boostT = RULES.boostTime
      state.stats.boosts++
      state.scoreF += 10
      ev.push({ type: 'boost', wx: p.x, wy: p.y })
    }
  }

  // 无敌类状态（大笑 / 复活与护盾破碎后的短暂无敌 / 护盾）直接清掉障碍，返回 true 表示已处理
  function handleHit(state, ob, def) {
    const ev = state.events
    if (state.laughT > 0) {
      ob.dead = true
      state.scoreF += RULES.laughSmashScore
      state.stats.smashes++
      ev.push({ type: 'smash', wx: ob.x, wtype: ob.type })
      return true
    }
    if (state.invT > 0) {
      ob.dead = true
      ev.push({ type: 'dash', wx: ob.x })
      return true
    }
    if (state.boostT > 0) {
      // 加速带冲刺：提速的同时撞碎沿途障碍（悬崖仍然要跳）
      ob.dead = true
      state.scoreF += RULES.boostSmashScore
      state.stats.smashes++
      ev.push({ type: 'smash', wx: ob.x, wtype: ob.type, boost: true })
      return true
    }
    if (state.shieldOn) {
      state.shieldOn = false
      state.shieldT = 0
      state.invT = 1.5
      ob.dead = true
      ev.push({ type: 'shieldBreak', wx: ob.x })
      return true
    }
    return false
  }

  // 被障碍顶住：把主角推回到刚好贴住障碍的位置，并进入 blocked 状态（相机继续前进 → 主角相对后退）
  function startBlock(state, ob, def, hw, hr) {
    const overlap = hr.x1 - (ob.x - hw)
    if (overlap > 0) state.x -= overlap
    const first = state.blockT <= 0 // 连续被顶住期间只触发一次事件
    state.blocked = true
    state.blockSrc = { x: ob.x, type: ob.type, S: ob.S }
    state.push = Math.min(RULES.pushMax, state.camX - state.x)
    state.recoverT = RULES.recoverDelay
    if (state.sliding) { state.sliding = false; state.slideT = 0; state.slideCd = 0.1 }
    if (first) {
      state.stats.blocks++
      state.events.push({ type: 'block', ob: ob.type, name: def.name, wx: ob.x })
    }
  }

  // 结算用：被顶出画面（只有落闸这类 blockOnly 障碍会走到这里）
  function dieByPush(state, def, wx) {
    state.alive = false
    state.phase = 'dead'
    state.deadT = 0
    state.vy = -400
    state.grounded = false
    state.sliding = false
    state.fastFall = false
    state.blocked = false
    state.cause = { type: def.type || '', name: def.name, tip: def.tip, wx, pushed: true }
    state.stats.hitAt = state.distM
    state.stats.hits++
    state.events.push({ type: 'hit', ob: state.cause.type, name: def.name, wx, pushed: true })
  }

  // 正面撞上小怪：直接出局（踩头不算正面，走踩怪分支）
  function dieDirect(state, def, wx) {
    state.alive = false
    state.phase = 'dead'
    state.deadT = 0
    state.vy = -420
    state.grounded = false
    state.sliding = false
    state.fastFall = false
    state.blocked = false
    state.cause = { type: def.type || '', name: def.name, tip: def.tip, wx, pushed: false }
    state.stats.hitAt = state.distM
    state.stats.hits++
    state.events.push({ type: 'hit', ob: state.cause.type, name: def.name, wx, pushed: false })
  }

  // —— 守关 BOSS：每跑完一段路程（章节 / 轮次边界）登场，世界暂停，连点蓄力打满即过关 ——
  function startBoss(state) {
    const idx = state.bossStage % BOSSES.length
    const def = BOSSES[idx]
    const need = RULES.bossBase + state.bossStage * RULES.bossNeedPerStage
    state.phase = 'boss'
    state.bossT = 0
    state.boss = { chapter: idx, stage: state.bossStage, name: def.name, img: def.img, need, charge: 0, hits: 0, defeated: false }
    state.bossAtM += RULES.bossEveryM // 下一个 BOSS 排在下个 4500 米
    // 角色停下：清掉滑铲 / 跳跃 / 顶退等状态，站定在跑道中间
    state.sliding = false
    state.slideT = 0
    state.fastFall = false
    state.holdJumped = false
    state.vy = 0
    state.y = 0
    state.grounded = true
    state.jumps = 0
    state.buffJump = 0
    state.buffSlide = 0
    state.blocked = false
    state.blockSrc = null
    state.push = 0
    state.recoverT = 0
    state.blockT = 0
    state.x = state.camX
    // 清出战场：前方留出安全跑道，下一段图案整体后移，打完重新起步不至于贴脸
    const clear = RULES.bossClearAhead
    state.obstacles = state.obstacles.filter((o) => !o.dead && o.x > state.camX + clear)
    state.pickups = state.pickups.filter((p) => !p.taken && p.x > state.camX + clear - 140)
    if (state.nextX < state.camX + clear + 240) state.nextX = state.camX + clear + 240
    state.events.push({ type: 'bossStart', chapter: idx, stage: state.bossStage, name: def.name, need })
  }

  function step(state, dt, input) {
    input = input || {}
    const ev = state.events
    if (state.phase === 'dead') {
      state.deadT += dt
      state.vy = Math.min(PHYS.maxFall, state.vy + PHYS.G * dt)
      state.y -= state.vy * dt
      return
    }
    if (state.phase === 'boss') {
      // 世界暂停：只处理蓄力连点；打满即击败 BOSS、回到跑道进入下一关
      state.tick++
      state.time += dt
      state.bossT += dt
      const b = state.boss
      if (b && input.press) {
        b.charge++
        b.hits++
        if (b.charge >= b.need) {
          b.charge = b.need
          b.defeated = true
          state.bossDoneT = 1.6
          state.phase = 'run'
          const gain = RULES.bossScore + b.stage * RULES.bossScorePerChapter
          state.scoreF += gain
          state.stats.bosses++
          state.bossStage++
          if (state.laughT <= 0) addEnergy(state, RULES.bossEnergy)
          state.invT = Math.max(state.invT, RULES.bossInv)
          ev.push({ type: 'bossDefeat', chapter: b.chapter, stage: b.stage, name: b.name, score: gain, nextM: state.bossAtM - state.distM })
        } else {
          ev.push({ type: 'bossHit', chapter: b.chapter, charge: b.charge, need: b.need, hits: b.hits, left: b.need - b.charge })
        }
      }
      return
    }
    state.tick++
    state.time += dt

    // —— 章节 / 速度 ——
    const loc = locate(state.distM)
    if (loc.chapter !== state.chapter || loc.loop !== state.loop) {
      const loopUp = loc.loop !== state.loop
      state.chapter = loc.chapter
      state.loop = loc.loop
      state.chapterT = 0
      state.pendingTeach = CHAPTERS[loc.chapter].teach
      ev.push({ type: 'chapter', chapter: loc.chapter, loop: loc.loop, loopUp })
    }
    state.chapterT += dt
    if (state.bossDoneT > 0) {
      state.bossDoneT -= dt
      if (state.bossDoneT <= 0) { state.bossDoneT = 0; state.boss = null }
    }
    let sp = speedAt(state.distM)
    if (state.laughT > 0) sp *= RULES.laughSpeedMul
    if (state.boostT > 0) sp *= RULES.boostMul // 加速带：短时间内整体提速
    if (state.blocked) sp *= RULES.blockSlow // 被顶住时相机略慢，给玩家挣脱时间
    state.speed = sp

    // —— 计时类状态 ——
    if (state.laughT > 0) {
      state.laughT -= dt
      if (state.laughT <= 0) {
        state.laughT = 0
        state.energy = 0
        state.invT = Math.max(state.invT, 0.4)
        ev.push({ type: 'laughEnd' })
      }
    }
    if (state.magnetT > 0) {
      state.magnetT -= dt
      if (state.magnetT <= 0) { state.magnetT = 0; ev.push({ type: 'magnetEnd' }) }
    }
    if (state.rewardT > 0) {
      state.rewardT -= dt
      if (state.rewardT <= 0) { state.rewardT = 0; ev.push({ type: 'rewardEnd' }) }
    }
    if (state.boostT > 0) {
      state.boostT -= dt
      if (state.boostT <= 0) { state.boostT = 0; ev.push({ type: 'boostEnd' }) }
    }
    if (state.invT > 0) state.invT = Math.max(0, state.invT - dt)
    if (state.shieldOn) {
      state.shieldT -= dt
      if (state.shieldT <= 0) { state.shieldOn = false; state.shieldT = 0; ev.push({ type: 'shieldEnd' }) }
    }
    if (state.comboT > 0) {
      state.comboT -= dt
      if (state.comboT <= 0) { state.comboT = 0; state.combo = 0 }
    }

    // —— 输入缓冲 ——
    if (input.jump) state.buffJump = PHYS.bufferJump
    if (input.slide) state.buffSlide = PHYS.bufferSlide
    if (state.buffJump > 0) state.buffJump = Math.max(0, state.buffJump - dt)
    if (state.buffSlide > 0) state.buffSlide = Math.max(0, state.buffSlide - dt)
    const held = !!input.slideHeld

    // —— 滑铲：按住一直滑、松开立即起身（不限时）；空中按住 = 稍微加速下降，落地继续滑 ——
    if (!held) {
      // 一松手：立刻取消下砸与“落地接滑铲”的意图
      state.fastFall = false
      state.holdJumped = false
      state.buffSlide = 0
    }
    if (state.slideCd > 0) state.slideCd = Math.max(0, state.slideCd - dt)
    if (state.sliding) {
      state.slideT += dt
      if (!held || !state.grounded) {
        state.sliding = false
        state.slideT = 0
        state.slideCd = PHYS.slideCd
        if (state.grounded) ev.push({ type: 'slideEnd' })
      }
    } else if (state.grounded && state.slideCd <= 0 && (held || state.buffSlide > 0)) {
      state.sliding = true
      state.slideT = 0
      state.buffSlide = 0
      state.stats.slides++
      ev.push({ type: 'slide' })
    }

    // —— 跳跃（含二段跳、输入缓冲） ——
    if (state.buffJump > 0 && state.jumps < 2) {
      if (state.grounded) {
        state.vy = -PHYS.jumpV
        state.jumps = 1
        state.grounded = false
        state.fastFall = false
        state.holdJumped = held // 按住滑铲键起跳时不被立刻下砸
        if (state.sliding) { state.sliding = false; state.slideT = 0; state.slideCd = 0.12 }
        state.buffJump = 0
        state.stats.jumps++
        ev.push({ type: 'jump', dj: false })
      } else if (state.jumps === 1) {
        state.vy = -PHYS.djV
        state.jumps = 2
        state.fastFall = false
        state.buffJump = 0
        state.stats.djumps++
        ev.push({ type: 'jump', dj: true })
      }
    }

    // —— 空中按住滑铲：加一点下坠（松开的那一帧就已经取消） ——
    if (!state.grounded && held && !state.holdJumped) state.fastFall = true

    // —— 竖直运动 ——
    if (!state.grounded) {
      const g = PHYS.G + (state.fastFall ? PHYS.fastFall : 0)
      state.vy = Math.min(PHYS.maxFall, state.vy + g * dt)
      state.y -= state.vy * dt
      if (state.y > state.stats.maxY) state.stats.maxY = state.y
      if (state.vy > 0 && state.y <= 0) {
        state.y = 0
        state.vy = 0
        state.grounded = true
        state.jumps = 0
        state.fastFall = false
        state.holdJumped = false
        state.spin = 0
        ev.push({ type: 'land' })
        if ((held || state.buffSlide > 0) && state.slideCd <= 0) {
          state.sliding = true
          state.slideT = 0
          state.buffSlide = 0
          state.stats.slides++
          ev.push({ type: 'slide' })
        }
      }
    }

    // —— 相机推进 + 主角位移 ——
    const wasBlocked = state.blocked
    state.camX += state.speed * dt
    state.distM = state.camX / WORLD.PX_PER_M
    const scoreMul = state.laughT > 0 ? RULES.laughScoreMul : state.rewardT > 0 ? RULES.rewardScoreMul : 1
    state.scoreF += ((state.speed * dt) / WORLD.PX_PER_M) * scoreMul
    if (wasBlocked) {
      // 被顶住：主角原地顶住障碍，相机继续前进 → 相对画面向左退
      state.push = Math.min(RULES.pushMax, state.camX - state.x)
      state.blockT += dt
    } else {
      if (state.push > 0) {
        // 靠后：先缓一拍（recoverDelay），之后自动加速跑回原位；空中/滑铲中直接追回
        if (state.recoverT > 0 && state.grounded && !state.sliding) state.recoverT = Math.max(0, state.recoverT - dt)
        else state.push = Math.max(0, state.push - (state.speed * RULES.catchUpRate + RULES.catchUpBase) * dt)
      }
      state.x = state.camX - state.push
      if (state.push <= 0.001) { state.push = 0; state.blockT = 0; state.recoverT = 0 }
    }
    state.blocked = false

    // —— 守关 BOSS：每跑满 4500 米停下打 BOSS，打赢才进入下一关（章节主题照常按里程切换）——
    if (state.distM >= state.bossAtM) {
      startBoss(state)
      return
    }

    // —— 生成 ——
    let guard = 0
    while (state.camX + WORLD.SPAWN_AHEAD >= state.nextX && guard++ < 4) spawnPattern(state)

    // —— 拾取物（世界坐标） ——
    let hr = heroRect(state)
    const hcx = (hr.x0 + hr.x1) / 2
    const hcy = (hr.y0 + hr.y1) / 2
    const hhw = (hr.x1 - hr.x0) / 2
    const hhh = (hr.y1 - hr.y0) / 2
    for (let i = 0; i < state.pickups.length; i++) {
      const p = state.pickups[i]
      if (p.taken) continue
      const pr = PICKUPS[p.kind].r
      // 磁铁吸引（仅奶糖）
      if (state.magnetT > 0 && p.kind === 'coin') {
        const dx = hcx - p.x
        const dy = hcy - (WORLD.GROUND_Y - p.y)
        const d = Math.hypot(dx, dy)
        if (d < RULES.magnetRadius) {
          const spd = 420 + 760 * (1 - d / RULES.magnetRadius)
          const len = Math.min(d, spd * dt)
          if (d > 0.001) {
            p.x += (dx / d) * len
            p.y -= (dy / d) * len
          }
        }
      }
      const py = WORLD.GROUND_Y - p.y
      if (Math.abs(p.x - hcx) < hhw + pr * 0.92 && Math.abs(py - hcy) < hhh + pr * 0.92) collectPickup(state, p)
    }

    // —— 障碍碰撞（世界坐标） ——
    for (let i = 0; i < state.obstacles.length; i++) {
      const ob = state.obstacles[i]
      if (ob.dead) continue
      const def = OBSTACLES[ob.type]
      const hw = def.hw * ob.S
      // 剔除/参与碰撞都以主角与相机中更靠左的为准：被顶退时挡在身前的障碍不能被提前剔掉
      const refX = Math.min(state.camX, state.x)
      if (ob.x + hw < refX - 240 || ob.x - hw > state.camX + VIEW.W + 260) continue
      const y0 = def.kind === 'ground' ? WORLD.GROUND_Y - def.top : def.top
      const y1 = def.kind === 'ground' ? WORLD.GROUND_Y : def.bottom
      // 贴住也算接触（含 0.6px 容差），保证"被顶住"状态连续、不抖动
      if (!(hr.x1 > ob.x - hw - 0.6 && hr.x0 < ob.x + hw + 0.6 && hr.y1 > y0 && hr.y0 < y1)) continue
      // 踩怪：下落中脚底落在可踩目标的头顶附近 → 踩扁并弹起（地刺不能踩；落闸是全高障碍）
      if (def.stompable && !state.grounded && state.vy > 0 && hr.y1 <= y0 + PHYS.stompMargin) {
        ob.dead = true
        state.vy = -PHYS.stompV
        state.fastFall = false
        state.holdJumped = held
        state.jumps = 1 // 踩完还给一段空中跳
        state.grounded = false
        state.scoreF += RULES.stompScore
        state.stats.stomps++
        if (state.laughT <= 0) addEnergy(state, RULES.stompEnergy)
        ev.push({ type: 'stomp', wx: ob.x, wtype: ob.type, wy: WORLD.GROUND_Y - y0, chain: state.stats.stomps })
        hr = heroRect(state)
        continue
      }
      if (handleHit(state, ob, def)) { hr = heroRect(state); continue }
      if (def.blockOnly) {
        // 落闸：不秒死，被顶住后退直到顶出画面（按住滑铲可脱身）
        startBlock(state, ob, def, hw, hr)
        hr = heroRect(state)
        continue
      }
      // 其余：小怪正面碰到 / 地刺碰到 → 直接出局
      dieDirect(state, Object.assign({ type: ob.type }, def), ob.x)
      break
    }

    // —— 被顶住 / 脱离 / 被推出画面 ——
    if (state.phase === 'run') {
      if (!state.blocked && wasBlocked) {
        state.recoverT = RULES.recoverDelay
        state.blockT = 0
      }
      if (state.blocked) {
        const heroScreenX = WORLD.HERO_X - state.push
        if (heroScreenX < RULES.pushDeathX) {
          const bs = state.blockSrc
          const def = bs ? OBSTACLES[bs.type] : { name: '障碍', tip: '按住滑铲钻过去', type: '' }
          dieByPush(state, bs ? Object.assign({ type: bs.type }, def) : def, bs ? bs.x : state.x)
        }
      }
    }

    // —— 定期清理 ——
    if (state.tick % 12 === 0) {
      const back = Math.min(state.camX, state.x) - WORLD.CULL_BACK - 300
      state.obstacles = state.obstacles.filter((o) => !o.dead && o.x > back)
      state.pickups = state.pickups.filter((p) => !p.taken && p.x > back)
    }
  }

  function revive(state) {
    if (state.phase !== 'dead' || state.revived) return false
    state.revived = true
    state.alive = true
    state.phase = 'run'
    state.deadT = 0
    state.cause = null
    state.y = 0
    state.vy = 0
    state.grounded = true
    state.jumps = 0
    state.sliding = false
    state.slideT = 0
    state.slideCd = 0
    state.fastFall = false
    state.holdJumped = false
    state.spin = 0
    state.blocked = false
    state.blockSrc = null
    state.push = 0
    state.x = state.camX
    state.recoverT = 0
    state.blockT = 0
    state.invT = RULES.reviveInv
    state.boss = null
    state.bossDoneT = 0
    state.bossT = 0
    state.combo = 0
    state.comboT = 0
    state.obstacles = state.obstacles.filter((o) => o.dead || o.x < state.camX - 220 || o.x > state.camX + 700)
    state.pickups = state.pickups.filter((p) => !p.taken && p.x > state.camX + 300)
    if (state.nextX < state.camX + 800) state.nextX = state.camX + 800
    state.events.push({ type: 'revive' })
    return true
  }

  // —— 自动试玩 / 测试用策略：只读状态，返回与玩家相同的输入 ——
  // 输入约定与玩家一致：jump/slide 为按下沿，slideHeld 为按住（滑铲按住持续、松开立即起身）
  function botThink(state, opts) {
    const out = { jump: false, slide: false, slideHeld: false, press: false }
    if (state.phase === 'boss') {
      // 守关 BOSS：机器人以约 5 次/秒的节奏连点蓄力（确定性：按 tick 取模）
      out.press = state.tick % 24 === 0
      return out
    }
    if (state.phase !== 'run') return out
    const greedy = !!(opts && opts.greedy)
    const sp = state.speed
    const invincible = state.laughT > 0.12 || state.boostT > 0.12 // 大笑 / 加速带冲刺：障碍直接撞碎顺路吃糖，但悬崖不吃这一套、仍然要跳

    // 最近的前方障碍（后缘完全让出身位后才算离开视野）；同时记录第二近的障碍用于判断贪心二段跳是否安全
    let near = null
    let second = null
    let bestDx = Infinity
    let secondDx = Infinity
    const look = sp * 0.95
    if (!invincible) {
      for (let i = 0; i < state.obstacles.length; i++) {
        const ob = state.obstacles[i]
        if (ob.dead) continue
        const def = OBSTACLES[ob.type]
        const dxC = ob.x - state.x
        if (dxC < -def.hw * ob.S - 56) continue
        if (dxC < bestDx) {
          second = near
          secondDx = bestDx
          bestDx = dxC
          near = { ob, def, dxC }
        } else if (dxC < secondDx) {
          secondDx = dxC
          second = { ob, def, dxC }
        }
      }
    }
    if (bestDx > look) { near = null; second = null }

    // 前方最近的一处障碍
    if (near) {
      const { ob, def, dxC } = near
      const hw = def.hw * ob.S
      const tFront = (dxC - hw) / sp
      const tCenter = dxC / sp
      if (def.kind === 'air') {
        // 落闸 / 黑化企鹅：按住滑铲从下面钻过去；后缘完全过身之后再松手
        const passed = dxC < -hw - 42
        if (state.grounded) {
          if (state.sliding) {
            out.slideHeld = !passed
          } else if (tFront <= 0.245 && tFront > -0.34) {
            out.slide = true
            out.slideHeld = true
          }
        } else {
          // 空中按住下砸 + 落地接滑铲：按下时机 = 落地耗时 + 落地后滑铲的黄金提前量（0.245s）
          const gDive = PHYS.G + PHYS.fastFall
          const fallT = (Math.sqrt(state.vy * state.vy + 2 * gDive * state.y) - state.vy) / gDive
          if (tFront <= 0.245 + fallT + 0.02 && tFront > -0.3) { out.slide = true; out.slideHeld = true }
          else if (state.sliding) out.slideHeld = !passed
        }
        return out
      }
      // 地面障碍（小怪 / 木箱等）：跳过；下落时还能踩头
      // 起跳时机按障碍高度现算：需要在"主角前缘碰到障碍前"已经升到 top 以上
      const aimOf = (o) => {
        const oHW = o.def.hw * o.ob.S
        const oDisc = PHYS.jumpV * PHYS.jumpV - 2 * PHYS.G * (o.def.top + 10)
        const oTC = oDisc > 0 ? (PHYS.jumpV - Math.sqrt(oDisc)) / PHYS.G : 0.3
        return { hw: oHW, jumpAt: oHW + 25 + (oTC + 0.03) * sp }
      }
      // 从当前高度起跳（向上速度 u）的落点，以及"下降到障碍高度以下这段时间还会横移多远"——落地必须越过这段距离才算真的越过
      const arcFor = (o, u) => {
        const G = PHYS.G
        const y = Math.max(0, state.y)
        const sq0 = Math.sqrt(u * u + 2 * G * y)
        const tL = Math.max(0, (u + sq0) / G)
        let pd = 0
        if (y > o.def.top + 6) {
          const sqT = Math.sqrt(Math.max(0, u * u + 2 * G * (y - o.def.top - 6)))
          pd = Math.max(0, (sq0 - sqT) / G) * sp
        }
        return { xl: state.x + sp * tL, pd, tL }
      }
      const clearWith = (o, u) => {
        const a = aimOf(o)
        const arc = arcFor(o, u)
        return arc.xl < o.ob.x - a.jumpAt - 2 || arc.xl > o.ob.x + a.hw + 25 + arc.pd + 14
      }
      const a0 = aimOf(near)
      if (state.grounded) {
        if (dxC <= a0.jumpAt && dxC > -sp * 0.02) out.jump = true
      } else if (state.jumps < 2) {
        // 当前抛物线会不会落在障碍身上 / 贴脸落地（落地再来不及起跳）？会的话用二段跳把弧线拉长直接飞过去
        const cur = arcFor(near, -state.vy)
        const landsTooClose = !clearWith(near, -state.vy)
        // 补跳（向上速度 djV）之后的落点是否安全：避开 near / second 两处障碍
        const safeAfterDJ = clearWith(near, PHYS.djV) && (!second || clearWith(second, PHYS.djV))
        if (state.jumps === 1 && landsTooClose) {
          // 二段跳也不安全时：如果本来就会踩在小怪头顶（接触瞬间还在头顶上方 30px 的踩踏余量内），那就别跳，直接踩
          let willStomp = false
          if (def.stompable && cur.xl > ob.x - a0.hw && cur.xl < ob.x + a0.hw + 10) {
            const tOv = (ob.x - a0.hw - 25 - state.x) / sp
            if (tOv > 0 && tOv <= cur.tL) {
              const yAtOv = state.y - state.vy * tOv - 0.5 * PHYS.G * tOv * tOv
              willStomp = yAtOv >= def.top - PHYS.stompMargin + 3
            }
          }
          if (state.vy > -80 && (safeAfterDJ || !willStomp)) out.jump = true // 先到顶点附近再补跳，滞空最长、也跳得最高
        } else if (state.jumps === 1) {
          const greedySafe = greedy && secondDx > sp * 1.18
          // 贪心路线借二段跳够高处奶糖（只有下一处障碍足够远、且补跳落点安全时才贪）；高障碍起跳偏早则补一段
          if (greedySafe && safeAfterDJ && state.vy > -260 && state.vy < 40) {
            let high = false
            for (let i = 0; i < state.pickups.length; i++) {
              const p = state.pickups[i]
              if (p.taken || p.kind !== 'coin' || p.y < 235) continue
              const dx = p.x - state.x
              if (dx > 10 && dx < sp * 0.36) { high = true; break }
            }
            if (high) out.jump = true
          }
          if (!out.jump && safeAfterDJ && def.top > 110 && tCenter > 0 && tCenter < 0.18 && state.vy > -60) out.jump = true
        }
      }
      return out
    }

    if (invincible) return out
    // 没有近处障碍：贪心模式在高处奶糖前补二段跳（要求下一处障碍足够远：secondDx 已在上方窗口内）
    const greedySafe = greedy && secondDx > sp * 1.18
    if (greedySafe && !state.grounded && state.jumps === 1 && state.vy > -260 && state.vy < 40) {
      for (let i = 0; i < state.pickups.length; i++) {
        const p = state.pickups[i]
        if (p.taken || p.kind !== 'coin' || p.y < 235) continue
        const dx = p.x - state.x
        if (dx > 10 && dx < sp * 0.36) { out.jump = true; break }
      }
    }
    return out
  }

  function status(state) {
    return {
      phase: state.phase,
      distM: Math.floor(state.distM),
      coins: state.coins,
      score: Math.floor(state.scoreF),
      chapter: state.chapter,
      loop: state.loop,
      energy: Math.round(state.energy),
      shield: state.shieldOn,
      magnet: +state.magnetT.toFixed(2),
      laugh: +state.laughT.toFixed(2),
      reward: +state.rewardT.toFixed(2),
      boost: +state.boostT.toFixed(2),
      chests: state.chests,
      push: Math.round(state.push),
      blocked: state.blocked,
      blockT: +state.blockT.toFixed(2),
      sliding: state.sliding,
      cause: state.cause ? state.cause.name : null,
      pushed: state.cause ? !!state.cause.pushed : false,
      boss: state.boss ? { ch: state.boss.chapter, stage: state.boss.stage, name: state.boss.name, charge: state.boss.charge, need: state.boss.need, defeated: state.boss.defeated } : null,
      bossAtM: Math.ceil(state.bossAtM),
      nextBossM: Math.max(0, Math.ceil(state.bossAtM - state.distM)),
      bosses: state.stats.bosses
    }
  }

  return { createRun, step, revive, botThink, heroRect, status, _mulberry32: mulberry32 }
})
