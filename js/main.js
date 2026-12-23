/* 奶龙酷跑 · 主程序：输入、主循环、场景状态机、HUD 与菜单（1280×720 逻辑画布） */
;(function () {
  'use strict'
  const C = window.NKContent, R = window.NKRules, G = window.NKGfx
  const W = C.VIEW.W, H = C.VIEW.H, GROUND_Y = C.WORLD.GROUND_Y, HERO_X = C.WORLD.HERO_X
  const CH = C.CHAPTERS, RULES = C.RULES, PHYS = C.PHYS, OB = C.OBSTACLES, PK = C.PICKUPS
  const FONT = G.FONT
  const params = new URLSearchParams(location.search)
  const DEBUG = params.has('debug')
  const SHOW_BOX = params.has('boxes')
  const BOT = params.has('bot')
  const GREEDY = params.has('greedy')
  const TOUCH_UI = params.has('touch') || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window)
  const SAVE_KEY = 'nk_save_v1'

  // ───────────────────────── 存档 ─────────────────────────
  function defaultSave() {
    return {
      v: 2, best: 0, bestDist: 0, totalCoins: 0, runs: 0,
      totalScore: 0, totalDist: 0, totalLaughs: 0, chestTotal: 0, maxComboBest: 0,
      board: [], missions: { date: '', items: [] },
      audio: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9, muted: false }, reduceMotion: false, seenHowto: false
    }
  }
  let saveWarn = null
  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY)
      if (!raw) return defaultSave()
      const d = JSON.parse(raw)
      const base = defaultSave()
      const out = Object.assign(base, d || {})
      out.v = 2
      out.audio = Object.assign(base.audio, (d && d.audio) || {})
      out.best = Number(out.best) || 0
      out.bestDist = Number(out.bestDist) || 0
      out.totalCoins = Number(out.totalCoins) || 0
      out.totalScore = Number(out.totalScore) || 0
      out.totalDist = Number(out.totalDist) || 0
      out.totalLaughs = Number(out.totalLaughs) || 0
      out.chestTotal = Number(out.chestTotal) || 0
      out.maxComboBest = Number(out.maxComboBest) || 0
      out.runs = Number(out.runs) || 0
      if (!Array.isArray(out.board)) out.board = []
      out.board = out.board.filter((e) => e && typeof e.score === 'number').slice(0, 10)
      if (!out.missions || typeof out.missions !== 'object' || !Array.isArray(out.missions.items)) out.missions = { date: '', items: [] }
      return out
    } catch (e) {
      saveWarn = '存档读取失败，已使用默认设置'
      return defaultSave()
    }
  }
  let data = loadSave()
  let saveTimer = 0
  function saveData(now) {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0 }
    const doWrite = () => {
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)) } catch (e) { /* 隐私模式等情况下忽略 */ }
    }
    if (now) doWrite()
    else saveTimer = setTimeout(doWrite, 120)
  }

  // ───────────────────────── 每日任务 ─────────────────────────
  function todayStr() {
    const d = new Date()
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  }
  function ensureMissions() {
    const t = todayStr()
    if (!data.missions || data.missions.date !== t || !Array.isArray(data.missions.items) || data.missions.items.length !== 3) {
      data.missions = { date: t, items: C.pickDailyMissions(t) }
      saveData()
    }
    return data.missions.items
  }
  function updateMissions(m) {
    const items = ensureMissions()
    const vals = { dist: m.dist, coins: m.runCoins, laughs: m.laughs, maxCombo: m.maxCombo, chests: m.chests, score: m.score }
    for (const it of items) {
      if (it.claimed) continue
      if (it.metric === 'runs') it.prog = Math.min(it.target, it.prog + 1)
      else it.prog = Math.max(it.prog, Math.min(it.target, vals[it.metric] || 0))
    }
    saveData()
  }
  function claimableMissions() {
    const items = ensureMissions()
    return items.filter((it) => !it.claimed && it.prog >= it.target).length
  }
  function claimMission(id) {
    const items = ensureMissions()
    const it = items.find((x) => x.id === id)
    if (!it || it.claimed || it.prog < it.target) return
    it.claimed = true
    data.totalCoins += it.reward
    audio.sfx('can')
    audio.sfx('uiBig')
    S.flash = { text: `任务奖励到账：+${it.reward} 奶糖`, t: 2.2 }
    saveData(true)
  }

  // ───────────────────────── 画布 ─────────────────────────
  const canvas = document.getElementById('game')
  const ctx = canvas.getContext('2d')
  let dpr = 1
  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight
    const fit = Math.min(vw / W, vh / H)
    const cw = Math.max(200, Math.floor(W * fit)), ch = Math.max(120, Math.floor(H * fit))
    dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.style.width = cw + 'px'
    canvas.style.height = ch + 'px'
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
  }
  window.addEventListener('resize', resize)
  resize()

  function toLogical(e) {
    const r = canvas.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
  }

  // ───────────────────────── 音频 ─────────────────────────
  const audio = window.NKAudio.create()
  audio.settings(Object.assign({}, data.audio, { muted: data.audio.muted }))
  audio.setReduced(!!data.reduceMotion)

  // ───────────────────────── 即时 UI 热区 ─────────────────────────
  let hot = []
  let hotNext = []
  const UI = { hover: null, press: null, drag: null }
  function reg(id, x, y, w, h) { hotNext.push({ id, x, y, w, h }) }
  function hitHot(px, py) {
    for (let i = hot.length - 1; i >= 0; i--) {
      const r = hot[i]
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return r
    }
    return null
  }

  // ───────────────────────── 全局状态 ─────────────────────────
  const S = {
    scene: 'loading', // loading | home | play | paused | result
    modal: null, // 'howto' | 'settings' | null
    modalFrom: 'home',
    t: 0, // 界面时钟（秒）
    load: 0,
    run: null,
    meta: null,
    view: null,
    loadFailed: [],
    flashMsg: null
  }
  const inp = { jumpEdge: false, slideEdge: false, pressEdge: false, keySlide: false, btnSlide: false, ptrSlide: false, down: {} }
  let acc = 0
  const STEP = 1 / 120
  const perf = { frames: 0, dts: [], fps: 60, last: 0, total: 0 }

  // ───────────────────────── 视图特效状态 ─────────────────────────
  function createView() {
    return {
      time: 0, particles: [], floats: [],
      landT: 0, squash: 0, shake: 0, flashT: 0, flashCol: '255,255,255', laughFlash: 0,
      scoreShow: 0, coinShow: 0, energyShow: RULES.startEnergy,
      bgPrev: null, bgFade: 1, chapterShown: 0,
      banner: null, hint: null, tutT: 0, comboPop: 0, comboN: 0,
      dustT: 0, ambT: 0, trailT: 0, rainT: 0, rewardPop: 0, scrapeT: 0,
      bossShake: 0, bossFlash: 0, heroAtkT: 0,
      waves: [],
      finishAnim: 0, hitStop: 0, magnetHintDone: false
    }
  }
  // 主角动作波：让附近的中景装饰一起起跳/压扁，增加背景参与感（借鉴马里奥式互动背景）
  function pushWave(x, power) {
    const v = S.view
    if (!v || data.reduceMotion) return
    v.waves.push({ x, age: 0, power })
    if (v.waves.length > 5) v.waves.shift()
  }
  function ageWaves(dt) {
    const v = S.view
    if (!v || !v.waves) return
    for (const w of v.waves) w.age += dt
    v.waves = v.waves.filter((w) => w.age < 1.25)
  }

  function addParticle(p) {
    const v = S.view
    if (!v) return
    if (v.particles.length >= 150) v.particles.shift()
    p.max = p.life
    v.particles.push(p)
  }
  function spawnBurst(x, y, n, colors, o) {
    o = o || {}
    if (data.reduceMotion) n = Math.ceil(n / 3)
    for (let i = 0; i < n; i++) {
      const a = (o.dir != null ? o.dir : -Math.PI / 2) + (Math.random() - 0.5) * (o.spread != null ? o.spread : Math.PI * 1.6)
      const sp = (o.speed || 240) * (0.45 + Math.random() * 0.75)
      addParticle({
        x, y, vx: Math.cos(a) * sp + (o.vx || 0), vy: Math.sin(a) * sp + (o.vy || 0),
        g: o.g != null ? o.g : 520, life: (o.life || 0.55) * (0.7 + Math.random() * 0.6),
        size: (o.size || 6) * (0.7 + Math.random() * 0.7), col: colors[(Math.random() * colors.length) | 0],
        kind: o.kind || 'dot', rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 12, drag: o.drag || 0.98
      })
    }
  }
  function addFloat(text, x, y, color, size, life) {
    const v = S.view
    if (!v) return
    v.floats.push({ text, x, y, color: color || '#fff6e0', size: size || 22, life: life || 0.9, max: life || 0.9, vy: -58 })
  }
  function screenX(wx) { return HERO_X + (wx - S.run.camX) }
  function screenY(wy) { return GROUND_Y - wy }
  // 主角当前屏幕 x：初始站位 HERO_X 减去被顶退的 push
  function heroSX(r) { return HERO_X - (r ? r.push || 0 : 0) }

  // ───────────────────────── 运行生命周期 ─────────────────────────
  const botPrev = { jump: false, slide: false, press: false }
  function startRun(seedOverride) {
    let sd = seedOverride
    if (!sd && params.get('seed')) sd = Number(params.get('seed'))
    if (!sd) sd = ((Date.now() ^ ((Math.random() * 1e9) | 0)) >>> 0) % 999983 + 1
    S.run = R.createRun(sd)
    S.meta = {
      seed: S.run.seed, runCoins: 0, revived: false, ended: false, resultT: 0,
      newRecord: false, score: 0, dist: 0, cause: null, chapter: 0, loop: 0, maxCombo: 0,
      laughs: 0, chests: 0, rank: 0, entryId: 0, boardTotal: 0,
      resultSoundPlayed: false, voiceRage: false, firstRun: data.runs === 0
    }
    S.view = createView()
    S.view.tutT = data.runs <= 1 ? 7.5 : 0
    S.view.energyShow = RULES.startEnergy
    S.scene = 'play'
    S.modal = null
    acc = 0
    inp.jumpEdge = inp.slideEdge = inp.pressEdge = false
    inp.keySlide = inp.btnSlide = inp.ptrSlide = false
    botPrev.jump = botPrev.slide = botPrev.press = false
    audio.setState('run')
    audio.setPaused(false)
    audio.setLaugh(false)
    audio.setChapter(0)
    data.runs++
    saveData()
  }

  function bankCoins() {
    const r = S.run, m = S.meta
    if (!r || !m || r.coins <= 0) return
    m.runCoins += r.coins
    data.totalCoins += r.coins
    r.coins = 0
    saveData()
  }

  function togglePause(force) {
    if (S.modal) return
    if (S.scene === 'play' && (S.run.phase === 'run' || S.run.phase === 'boss')) {
      if (force === false) return
      S.scene = 'paused'
      audio.setPaused(true)
      audio.sfx('ui')
      inp.keySlide = inp.btnSlide = inp.ptrSlide = false
      inp.pressEdge = false
    } else if (S.scene === 'paused' && force !== true) {
      S.scene = 'play'
      audio.setPaused(false)
      audio.sfx('ui')
      acc = 0
    }
  }

  function enterResult() {
    const r = S.run, m = S.meta
    if (m.ended) return
    m.ended = true
    m.score = Math.floor(r.scoreF)
    m.dist = Math.floor(r.distM)
    m.chapter = r.chapter
    m.loop = r.loop
    m.maxCombo = r.maxCombo
    m.laughs = r.stats.laughs
    m.chests = r.stats.chests
    m.cause = r.cause
    m.newRecord = m.score > data.best
    if (m.newRecord) data.best = m.score
    if (m.dist > data.bestDist) data.bestDist = m.dist
    // 排行榜（本地前 10）：记录本局并计算名次
    const entry = {
      score: m.score, dist: m.dist, coins: m.runCoins, chapter: m.chapter, loop: m.loop,
      maxCombo: m.maxCombo, laughs: m.laughs, chests: m.chests, cause: m.cause ? m.cause.name : '',
      date: Date.now(), id: 'r' + Date.now() + '_' + Math.floor(Math.random() * 1e4)
    }
    m.entryId = entry.id
    const all = data.board.concat([entry]).sort((a, b) => b.score - a.score || a.date - b.date)
    m.rank = all.indexOf(entry) + 1
    m.boardTotal = Math.max(all.length, data.runs)
    data.board = all.slice(0, 10)
    // 累计数据
    data.totalScore = (data.totalScore || 0) + m.score
    data.totalDist = (data.totalDist || 0) + m.dist
    data.totalLaughs = (data.totalLaughs || 0) + m.laughs
    data.chestTotal = (data.chestTotal || 0) + m.chests
    data.maxComboBest = Math.max(data.maxComboBest || 0, m.maxCombo)
    updateMissions(m)
    data.seenHowto = true
    saveData(true)
    S.scene = 'result'
    m.resultT = 0
    m.resultSoundPlayed = false
    audio.setLaugh(false)
    audio.stopStream('VO_SuperLaugh')
    audio.setState('result')
  }

  function doRevive() {
    const m = S.meta
    if (!m || m.revived || data.totalCoins < RULES.reviveCost) return
    if (!R.revive(S.run)) return
    data.totalCoins -= RULES.reviveCost
    m.revived = true
    m.ended = false
    S.scene = 'play'
    S.modal = null
    const v = S.view
    v.particles.length = 0; v.floats.length = 0; v.shake = 0; v.flashT = 0; v.landT = 0; v.bgPrev = null; v.bgFade = 1
    v.banner = null; v.hint = null
    acc = 0
    inp.jumpEdge = inp.slideEdge = inp.pressEdge = false
    audio.setState('run')
    audio.sfx('revive')
    audio.playStream('VO_PenguinRage', { vol: 0.7 })
    addFloat('奶糖复活！', HERO_X, 430, '#ffe08a', 30, 1.3)
    spawnBurst(HERO_X, 560, 26, ['#ffe08a', '#ffffff', '#ffb86b', '#ff8a5c'], { speed: 320, life: 0.8, kind: 'star', size: 9 })
    saveData()
  }

  function goHome() {
    if (S.run && S.run.phase === 'run') bankCoins()
    S.scene = 'home'
    S.modal = null
    audio.setPaused(false)
    audio.setLaugh(false)
    audio.stopStream('VO_SuperLaugh')
    audio.stopStream('VO_PenguinRage')
    audio.setState('menu')
    saveData()
  }

  // ───────────────────────── 事件消费（画面 / 声音 / 特效） ─────────────────────────
  function consumeEvents() {
    const r = S.run, v = S.view, ev = r.events
    const hx = heroSX(r)
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i]
      switch (e.type) {
        case 'block': {
          // 被障碍顶住：闷响 + 小震 + 对话泡式震动提示（具体文字由主角头顶常驻警示负责）
          audio.sfx('bump')
          v.shake = Math.max(v.shake, 6)
          pushWave(hx, 0.7)
          spawnBurst(hx + 44, 560, 8, ['#fff1d0', '#ffd9a8', '#ffffff'], { speed: 190, dir: 0.1, spread: 1.2, life: 0.4, kind: 'star', size: 7 })
          break
        }
        case 'jump': {
          audio.sfx(e.dj ? 'djump' : 'jump')
          pushWave(hx, e.dj ? 0.75 : 0.42)
          const sx = hx, sy = 650
          spawnBurst(sx, sy, e.dj ? 8 : 5, ['#fff3d6', '#ffe2b0', '#e8d2b8'], { speed: e.dj ? 170 : 110, dir: Math.PI * 0.86, spread: 0.9, size: 5, life: 0.35, g: 160 })
          if (e.dj) addFloat('二段跳!', sx + 42, 500, '#ffe9a8', 20, 0.6)
          break
        }
        case 'land': {
          v.landT = 0.14
          pushWave(hx, 0.62)
          audio.sfx('land')
          spawnBurst(hx - 8, 646, 7, ['#f1e3c8', '#e6d2b4', '#d8c3a4'], { speed: 120, dir: Math.PI * 0.92, spread: 1.0, size: 6, life: 0.36, g: 120, kind: 'puff' })
          break
        }
        case 'stomp': {
          // 踩扁小怪：烟尘爆开 + 弹起反馈
          const sx = screenX(e.wx)
          const sy = screenY(e.wy)
          audio.sfx('stomp')
          pushWave(hx, 1.05)
          v.shake = Math.max(v.shake, 5)
          v.landT = 0.1
          addFloat(`踩扁！+${RULES.stompScore}`, sx + 10, sy - 54, '#ffe27a', 24, 0.75)
          spawnBurst(sx, sy - 8, 12, ['#ffe27a', '#ffd0a0', '#ffffff', '#ff9a6a'], { speed: 240, life: 0.42, kind: 'puff', size: 10, g: 240 })
          spawnBurst(sx, sy - 26, 6, ['#ffe27a', '#fff6c8'], { speed: 200, life: 0.45, kind: 'star', size: 8, g: 380 })
          // 脚下弹起的气浪圈
          addParticle({ x: hx, y: 636, vx: 0, vy: 0, g: 0, life: 0.3, size: 26, col: 'rgba(255,236,170,0.9)', kind: 'ring', rot: 0, vr: 0, drag: 1 })
          break
        }
        case 'slide': {
          audio.sfx('slide')
          pushWave(hx - 20, 0.34)
          spawnBurst(hx - 30, 638, 8, ['#f6ead2', '#e8d6b8'], { speed: 150, dir: Math.PI * 1.02, spread: 0.7, size: 7, life: 0.45, g: 60, kind: 'puff' })
          break
        }
        case 'coin': {
          audio.sfx('coin', { combo: e.combo })
          const sx = screenX(e.wx), sy = screenY(e.wy)
          spawnBurst(sx, sy, 5, ['#ffe27a', '#fff6c8', '#ffb830'], { speed: 130, life: 0.38, g: 90, size: 5, kind: 'star' })
          v.coinShow++
          if (e.combo > 0 && e.combo % 10 === 0) {
            v.comboPop = 1
            v.comboN = e.combo
            if (e.combo % 25 === 0) addFloat(`连收 ×${e.combo}!`, hx + 76, 430, '#ffe27a', 28, 0.95)
          }
          break
        }
        case 'comboBonus': {
          audio.sfx('combo')
          addFloat(`连收 ×${e.combo} · 能量 +${RULES.comboEnergy}`, hx + 100, 448, '#ffe9a8', 21, 0.9)
          spawnBurst(hx + 40, 560, 8, ['#ffe27a', '#fff6c8'], { speed: 170, life: 0.4, kind: 'star', size: 6 })
          break
        }
        case 'chest': {
          v.rewardPop = 1
          v.shake = Math.max(v.shake, 8)
          pushWave(hx, 1.0)
          v.flashCol = '255,224,140'; v.flashT = 0.3
          audio.sfx('reward')
          const sx = screenX(e.wx), sy = screenY(e.wy)
          addFloat(`里程宝箱！ +${RULES.chestCoins} 奶糖 +${RULES.chestScore} 分`, hx + 150, 408, '#ffe27a', 30, 1.5)
          addFloat(`奖励时间：连收奶糖雨 · 得分 ×${RULES.rewardScoreMul}`, hx + 150, 446, '#fff3c8', 23, 1.5)
          v.hint = { t: 0, dur: 3.2, text: `奖励时间！前方奶糖雨，得分 ×${RULES.rewardScoreMul}`, icon: 'gift' }
          spawnBurst(sx, sy, 24, ['#ffe27a', '#ff8a5c', '#fff6c8', '#ffb830'], { speed: 330, life: 0.75, kind: 'star', size: 10 })
          break
        }
        case 'boost': {
          const sx = screenX(e.wx), sy = screenY(e.wy)
          v.flashCol = '120,220,255'; v.flashT = 0.2
          v.shake = Math.max(v.shake, 6)
          pushWave(hx, 1.0)
          audio.sfx('boost')
          addFloat(`加速带！冲刺 ${RULES.boostTime} 秒`, hx + 150, 420, '#9fe8ff', 30, 1.3)
          addFloat(`速度 ×${RULES.boostMul} · 撞碎沿途障碍`, hx + 150, 456, '#e6f9ff', 23, 1.3)
          v.hint = { t: 0, dur: 2.4, text: `冲刺中：提速 ×${RULES.boostMul}，撞碎障碍 +${RULES.boostSmashScore}`, icon: 'boost' }
          spawnBurst(sx, 620, 24, ['#8ff2ff', '#ffe45c', '#ffffff', '#3fb6ff'], { speed: 340, life: 0.65, kind: 'star', size: 9 })
          break
        }
        case 'boostEnd': {
          audio.sfx('boostEnd')
          addFloat('冲刺结束', hx + 20, 452, '#bfeaff', 20, 0.7)
          break
        }
        case 'rewardEnd': break
        case 'power': {
          const sx = screenX(e.wx), sy = screenY(e.wy)
          if (e.kind === 'magnet') {
            audio.sfx('magnet')
            addFloat('磁铁！自动吸糖 8 秒', hx + 40, 470, '#ff9a8a', 24, 1.1)
            spawnBurst(sx, sy, 14, ['#ff6a5c', '#ffd0c8', '#ffffff'], { speed: 230, life: 0.5, kind: 'star', size: 8 })
          } else if (e.kind === 'shield') {
            audio.sfx('power')
            addFloat('护盾！可挡一次撞击', hx + 40, 470, '#9fe8ff', 24, 1.1)
            spawnBurst(sx, sy, 14, ['#8fe4ff', '#ffffff', '#ffe27a'], { speed: 230, life: 0.5, kind: 'star', size: 8 })
          } else if (e.kind === 'can') {
            audio.sfx('can')
            audio.playStream('VO_NaidanCheer', { vol: 0.92 })
            addFloat('黄桃罐头！+30 能量 +100 分', hx + 40, 470, '#ffd76a', 24, 1.2)
            spawnBurst(sx, sy, 18, ['#ffd76a', '#ff9f2e', '#fff6c8'], { speed: 260, life: 0.6, kind: 'star', size: 9 })
          }
          break
        }
        case 'laughStart': {
          v.laughFlash = 1
          v.shake = Math.max(v.shake, 9)
          pushWave(hx, 1.45)
          setTimeout(() => { if (S.view && S.run && S.run.laughT > 0.2) pushWave(500, 0.8) }, 180)
          setTimeout(() => { if (S.view && S.run && S.run.laughT > 0.2) pushWave(760, 0.7) }, 380)
          audio.sfx('power')
          audio.sfx('uiBig')
          audio.playClip('SFX_ShortLaugh', { vol: 0.95, rate: 1.05 })
          setTimeout(() => { if (S.run && S.run.laughT > 0.2) audio.playStream('VO_SuperLaugh', { vol: 0.95 }) }, 260)
          audio.setLaugh(true)
          addFloat('超级大笑！！', hx + 150, 424, '#ffd24a', 38, 1.35)
          addFloat('无敌冲撞 · 得分×2', hx + 150, 462, '#fff1c0', 24, 1.35)
          spawnBurst(hx, 560, 30, ['#ffe27a', '#ffb830', '#ff7a45', '#fff6c8', '#ff9ad1'], { speed: 380, life: 0.9, kind: 'star', size: 10 })
          break
        }
        case 'laughEnd': {
          audio.setLaugh(false)
          audio.stopStream('VO_SuperLaugh')
          addFloat('大笑结束 · 继续加油', hx + 20, 450, '#ffe9b8', 22, 0.9)
          break
        }
        case 'magnetEnd': addFloat('磁铁结束', hx + 20, 480, '#ffb3a8', 20, 0.7); break
        case 'shieldEnd': addFloat('护盾消散', hx + 20, 480, '#9fe8ff', 20, 0.7); break
        case 'smash': {
          const sx = screenX(e.wx)
          audio.sfx('smash')
          const def = OB[e.wtype] || { kind: 'ground', top: 60 }
          const h = def.kind === 'ground' ? def.top : (def.bottom || 0) - def.top
          const cy = def.kind === 'ground' ? GROUND_Y - h * 0.5 : (def.top + (def.bottom || 0)) / 2
          const cols = e.boost ? ['#8ff2ff', '#ffffff', '#ffe45c', '#3fb6ff'] : ['#ffe27a', '#ffffff', '#ff9a5c', '#ffd0a0']
          const pts = e.boost ? RULES.boostSmashScore : RULES.laughSmashScore
          spawnBurst(sx, Math.min(cy, 560), 12, cols, { speed: 320, life: 0.55, kind: 'star', size: 9 })
          addFloat('+' + pts, sx, cy - 20, e.boost ? '#9fe8ff' : '#ffe27a', 22, 0.7)
          v.shake = Math.max(v.shake, 5)
          break
        }
        case 'dash': audio.sfx('dash'); break
        case 'shieldBreak': {
          audio.sfx('shieldBreak')
          v.shake = Math.max(v.shake, 10)
          v.flashCol = '140,220,255'; v.flashT = 0.22
          addFloat('护盾破碎！', hx + 30, 440, '#a8ecff', 28, 1.0)
          spawnBurst(hx, 560, 20, ['#bff0ff', '#ffffff', '#6fd0ff'], { speed: 330, life: 0.6, kind: 'shard', size: 8 })
          break
        }
        case 'hit': {
          v.shake = 18
          v.flashCol = '255,90,70'; v.flashT = 0.26
          v.hitStop = 0.07
          v.laughFlash = 0
          bankCoins()
          audio.setLaugh(false)
          audio.stopStream('VO_SuperLaugh')
          audio.sfx('hit')
          audio.playClip(e.ob === 'dog' ? 'SFX_DogCall' : 'SFX_PenguinDeath', { vol: 0.95, rate: e.ob === 'dog' ? 1 : 0.92 })
          const sx = screenX(e.wx)
          spawnBurst(hx + 20, 560, 16, ['#ffd76a', '#ff8a5c', '#ffffff'], { speed: 320, life: 0.6, kind: 'star', size: 9 })
          break
        }
        case 'bossStart': {
          // 守关 BOSS 登场：世界定格、红光闪屏、地动山摇
          v.shake = 16
          v.flashCol = '255,96,70'; v.flashT = 0.3
          v.bossShake = 0; v.bossFlash = 0; v.heroAtkT = 0
          pushWave(hx, 1.4)
          audio.sfx('bossStart')
          const def = C.BOSSES[e.chapter] || C.BOSSES[0]
          addFloat(`${e.name} 登场！`, 930, 300, '#ffd0c0', 36, 1.6)
          addFloat(def.taunt, 930, 340, '#ffe6d6', 22, 1.8)
          setTimeout(() => { if (S.run && S.run.phase === 'boss') pushWave(760, 1.0) }, 220)
          setTimeout(() => { if (S.run && S.run.phase === 'boss') pushWave(1020, 0.9) }, 430)
          spawnBurst(930, 560, 30, ['#ff6a5c', '#ffd0a0', '#7a2a3a', '#ffffff'], { speed: 380, life: 0.8, kind: 'puff', size: 14, g: 160 })
          break
        }
        case 'bossHit': {
          // 一次蓄力命中：BOSS 受击抖动 + 白闪 + 星火，主角向前顶一下
          v.bossShake = Math.max(v.bossShake, 16)
          v.bossFlash = 1
          v.heroAtkT = 0.15
          audio.sfx('bossHit')
          pushWave(hx + 80, 0.9)
          const bx = 930 + (Math.random() - 0.5) * 70
          const by = 360 + (Math.random() - 0.5) * 140
          spawnBurst(bx, by, 10, ['#fff6c8', '#ffe27a', '#ffb35c', '#ffffff'], { speed: 300, life: 0.45, kind: 'star', size: 11 })
          addParticle({ x: bx, y: by, vx: 0, vy: 0, g: 0, life: 0.28, size: 34, col: 'rgba(255,236,170,0.95)', kind: 'ring', rot: 0, vr: 0, drag: 1 })
          // 力度飘字：越接近打满越有劲
          if (e.charge % 3 === 0 || e.left <= 2) addFloat(e.left <= 2 ? '就差一点！' : `蓄力 ${e.charge}/${e.need}`, 930, 300, e.left <= 2 ? '#ffd0a0' : '#fff3d6', e.left <= 2 ? 26 : 20, 0.55)
          break
        }
        case 'bossDefeat': {
          // 蓄力打满：BOSS 被击飞、金光爆闪、通关进入下一关
          v.shake = 22
          v.bossShake = 30
          v.bossFlash = 1
          v.flashCol = '255,236,170'; v.flashT = 0.34
          v.laughFlash = 1
          pushWave(hx, 1.5)
          audio.sfx('bossDown')
          audio.playClip('SFX_ShortLaugh', { vol: 0.9, rate: 1.12 })
          audio.playStream('VO_NaidanCheer', { vol: 0.9 })
          addFloat(`击败「${e.name}」！ +${e.score} 分`, 800, 372, '#ffe27a', 38, 1.8)
          addFloat(`通关！下一个 BOSS 在 ${Math.round(e.nextM / 1000) * 1000} 米后`, 800, 414, '#fff1c0', 24, 1.8)
          addFloat('继续冲刺，前往下一关！', 800, 448, '#ffe9c8', 21, 1.8)
          spawnBurst(930, 470, 46, ['#ffe27a', '#fff6c8', '#ff8a5c', '#ff9ad1', '#8ff2ff'], { speed: 520, life: 1.0, kind: 'star', size: 12, g: 260 })
          for (let k = 0; k < 3; k++) addParticle({ x: 930, y: 470, vx: 0, vy: 0, g: 0, life: 0.5 + k * 0.12, size: 80 + k * 46, col: 'rgba(255,232,150,0.9)', kind: 'ring', rot: 0, vr: 0, drag: 1 })
          break
        }
        case 'chapter': {
          const ch = CH[e.chapter]
          v.chapterShown = e.chapter
          v.bgFade = 0
          v.bgPrev = null
          audio.sfx('chapter')
          audio.setChapter(e.chapter)
          v.banner = { t: 0, dur: 2.3, title: `第 ${e.chapter + 1} 章 · ${ch.name}`, sub: ch.sub + (e.loopUp ? ` · 第 ${e.loop + 1} 轮加速` : '') }
          const hint = C.TEACH_HINT[e.chapter]
          if (hint && !e.loopUp) v.hint = { t: -2.0, dur: 5.6, text: hint.text, icon: hint.icon }
          if (e.chapter === 3 && !S.meta.voiceRage) { S.meta.voiceRage = true; audio.playStream('VO_PenguinRage', { vol: 0.85 }) }
          break
        }
        case 'revive': break
        default: break
      }
    }
    ev.length = 0
  }

  // ───────────────────────── 每帧更新（玩法） ─────────────────────────
  function updatePlay(dt) {
    const r = S.run, v = S.view, ch = CH[r.chapter]
    const hx = heroSX(r)
    // 背景章节交叉淡化
    if (v.bgFade < 1) {
      if (v.bgPrev == null) v.bgPrev = r.chapter
      v.bgFade = Math.min(1, v.bgFade + dt / 0.75)
      if (v.bgFade >= 1) v.bgPrev = null
    }
    const prevChap = v.drawChapter == null ? r.chapter : v.drawChapter
    if (prevChap !== r.chapter) {
      v.bgPrev = prevChap
      v.bgFade = 0
    }
    v.drawChapter = r.chapter

    if (v.hitStop > 0) { v.hitStop -= dt; dt *= 0.25 }
    v.time += dt
    // 主循环步进
    acc += dt
    let guard = 0
    while (acc >= STEP && guard++ < 8) {
      acc -= STEP
      let input
      if (BOT) {
        const b = R.botThink(r, { greedy: GREEDY })
        input = { jump: b.jump && !botPrev.jump, slide: b.slide && !botPrev.slide, slideHeld: !!b.slideHeld, press: !!b.press && !botPrev.press }
        botPrev.jump = b.jump
        botPrev.slide = b.slide
        botPrev.press = !!b.press
      } else {
        input = { jump: inp.jumpEdge, slide: inp.slideEdge, slideHeld: inp.keySlide || inp.btnSlide || inp.ptrSlide, press: inp.pressEdge }
        inp.jumpEdge = false
        inp.slideEdge = false
        inp.pressEdge = false
      }
      R.step(r, STEP, input)
      consumeEvents()
      if (r.phase === 'dead') break
    }
    if (acc > STEP * 8) acc = 0

    // 视图计时
    v.landT = Math.max(0, v.landT - dt)
    v.shake = Math.max(0, v.shake - dt * 42)
    v.flashT = Math.max(0, v.flashT - dt)
    v.laughFlash = Math.max(0, v.laughFlash - dt * 2.2)
    v.comboPop = Math.max(0, v.comboPop - dt * 2.2)
    v.rewardPop = Math.max(0, v.rewardPop - dt * 1.1)
    v.bossShake = Math.max(0, v.bossShake - dt * 52)
    v.bossFlash = Math.max(0, v.bossFlash - dt * 4.5)
    v.heroAtkT = Math.max(0, v.heroAtkT - dt)
    if (v.banner) { v.banner.t += dt; if (v.banner.t > v.banner.dur) v.banner = null }
    if (v.hint) { v.hint.t += dt; if (v.hint.t > v.hint.dur) v.hint = null }
    if (v.tutT > 0) v.tutT = Math.max(0, v.tutT - dt)
    ageWaves(dt)
    // HUD 平滑数字
    const score = Math.floor(r.scoreF)
    v.scoreShow += (score - v.scoreShow) * Math.min(1, dt * 14)
    if (Math.abs(score - v.scoreShow) < 0.6) v.scoreShow = score
    v.coinShow += (v.coinShowTotal == null ? 0 : 0)
    v.energyShow += (Math.min(RULES.energyMax, r.energy) - v.energyShow) * Math.min(1, dt * 10)

    // 环境粒子与跑动尘土
    spawnAmbient(ch, dt)
    if (r.phase === 'run') {
      if (r.blocked && r.grounded) {
        // 被障碍顶住：贴着障碍摩擦出火花与尘土
        v.scrapeT -= dt
        if (v.scrapeT <= 0) {
          v.scrapeT = 0.19
          audio.sfx('scrape')
          addParticle({ x: hx + 48, y: 560 + Math.random() * 70, vx: 80 + Math.random() * 90, vy: -50 - Math.random() * 80, g: 300, life: 0.3, size: 4 + Math.random() * 4, col: '#ffe9a8', kind: 'dot', rot: 0, vr: 0, drag: 0.97 })
          addParticle({ x: hx - 6, y: 646, vx: -130 - Math.random() * 90, vy: -24 - Math.random() * 40, g: 40, life: 0.32, size: 8 + Math.random() * 5, col: '#f0e2c8', kind: 'puff', rot: 0, vr: 1, drag: 0.97 })
        }
      }
      if (r.sliding) {
        v.dustT -= dt
        if (v.dustT <= 0) {
          v.dustT = 0.03
          addParticle({ x: hx - 52, y: 644 - Math.random() * 8, vx: -180 - Math.random() * 120, vy: -40 - Math.random() * 70, g: 90, life: 0.34, size: 9 + Math.random() * 8, col: '#f4e6cc', kind: 'puff', rot: 0, vr: 2, drag: 0.97 })
        }
      } else if (r.grounded && !r.blocked) {
        v.dustT -= dt
        if (v.dustT <= 0) {
          v.dustT = r.push > 0 && r.recoverT <= 0 ? 0.04 : 0.085
          addParticle({ x: hx - 30, y: 645, vx: -120 - Math.random() * 80, vy: -20 - Math.random() * 40, g: 30, life: 0.3, size: 6 + Math.random() * 4, col: '#f0e2c8', kind: 'puff', rot: 0, vr: 1, drag: 0.97 })
        }
      }
      if (r.laughT > 0) {
        v.trailT -= dt
        if (v.trailT <= 0) {
          v.trailT = data.reduceMotion ? 0.14 : 0.045
          addParticle({ x: hx - 20 - Math.random() * 40, y: 560 - Math.random() * 120, vx: -90 - Math.random() * 80, vy: -30 - Math.random() * 50, g: -20, life: 0.6, size: 11 + Math.random() * 8, col: ['#ffe27a', '#ffb830', '#ff8a5c', '#fff6c8', '#ff9ad1'][(Math.random() * 5) | 0], kind: Math.random() < 0.4 ? 'note' : 'star', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 6, drag: 0.99 })
        }
        if (!data.reduceMotion && Math.random() < dt * 14) {
          addParticle({ x: hx + 10 + (Math.random() - 0.5) * 160, y: 590 - Math.random() * 190, vx: -60, vy: -70 - Math.random() * 60, g: -40, life: 0.55, size: 16 + Math.random() * 10, col: 'rgba(255,220,120,0.9)', kind: 'ring', rot: 0, vr: 0, drag: 0.99 })
        }
      }
    }
    updateParticles(dt)
    if (r.phase === 'dead' && r.deadT >= 0.95) enterResult()
  }

  function updateParticles(dt) {
    const v = S.view
    const ps = v.particles
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i]
      p.life -= dt
      if (p.life <= 0) { ps.splice(i, 1); continue }
      p.vy += (p.g || 0) * dt
      if (p.drag) { p.vx *= Math.pow(p.drag, dt * 60); p.vy *= Math.pow(p.drag, dt * 60) }
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.rot += (p.vr || 0) * dt
      if (p.kind !== 'rain' && p.kind !== 'amb') {
        if (p.x < -80 || p.x > W + 80 || p.y > H + 80 || p.y < -100) ps.splice(i, 1)
      } else if (p.y > H + 30 || p.x < -40) ps.splice(i, 1)
    }
    const fl = v.floats
    for (let i = fl.length - 1; i >= 0; i--) {
      const f = fl[i]
      f.life -= dt
      f.y += f.vy * dt
      f.vy *= Math.pow(0.94, dt * 60)
      if (f.life <= 0) fl.splice(i, 1)
    }
  }

  function spawnAmbient(ch, dt) {
    if (data.reduceMotion) return
    const v = S.view
    v.ambT -= dt
    if (v.ambT > 0) return
    const kind = ch.particles
    const rnd = Math.random
    if (kind === 'rain') {
      v.ambT = 0.022
      addParticle({ x: W + 60 + rnd() * 200, y: -40 + rnd() * 260, vx: -560 - rnd() * 160, vy: 1250 + rnd() * 250, g: 0, life: 0.9, size: 16 + rnd() * 10, col: 'rgba(190,208,255,0.5)', kind: 'rain', rot: 0, vr: 0, drag: 0 })
    } else if (kind === 'petal') {
      v.ambT = 0.22
      addParticle({ x: W + 30, y: 40 + rnd() * 320, vx: -150 - rnd() * 100, vy: 34 + rnd() * 40, g: 0, life: 7, size: 6 + rnd() * 5, col: rnd() < 0.5 ? 'rgba(255,196,214,0.9)' : 'rgba(255,236,170,0.9)', kind: 'petal', rot: rnd() * 6, vr: 1.4 + rnd() * 1.6, drag: 0 })
    } else if (kind === 'spore') {
      v.ambT = 0.2
      addParticle({ x: rnd() * W, y: 140 + rnd() * 380, vx: -16 - rnd() * 24, vy: -10 - rnd() * 18, g: -4, life: 4.5, size: 3 + rnd() * 4, col: rnd() < 0.4 ? 'rgba(196,255,150,0.9)' : 'rgba(255,244,170,0.9)', kind: 'glow', rot: 0, vr: 0, drag: 0, amb: true })
    } else if (kind === 'dust') {
      v.ambT = 0.16
      addParticle({ x: rnd() * W + 40, y: 120 + rnd() * 420, vx: -90 - rnd() * 100, vy: 8 + rnd() * 18, g: 0, life: 3.6, size: 2 + rnd() * 3.5, col: 'rgba(240,228,206,0.55)', kind: 'dot', rot: 0, vr: 0, drag: 0, amb: true })
    } else if (kind === 'ember') {
      v.ambT = 0.14
      addParticle({ x: 100 + rnd() * (W - 100), y: 220 + rnd() * 340, vx: -20 - rnd() * 30, vy: -26 - rnd() * 40, g: -10, life: 3.8, size: 3 + rnd() * 3.5, col: rnd() < 0.5 ? 'rgba(255,170,90,0.95)' : 'rgba(255,220,140,0.9)', kind: 'glow', rot: 0, vr: 0, drag: 0, amb: true })
    } else if (kind === 'mote') {
      v.ambT = 0.17
      addParticle({ x: rnd() * W, y: 140 + rnd() * 400, vx: -14 - rnd() * 20, vy: -12 - rnd() * 18, g: -6, life: 4.2, size: 3 + rnd() * 4, col: rnd() < 0.5 ? 'rgba(196,150,255,0.9)' : 'rgba(255,170,220,0.85)', kind: 'glow', rot: 0, vr: 0, drag: 0, amb: true })
    } else v.ambT = 0.3
  }

  // ───────────────────────── 输入：键盘 / 指针 ─────────────────────────
  function onJumpPress() {
    if (S.scene !== 'play' || S.modal) return
    if (S.run.phase === 'run') inp.jumpEdge = true
    else if (S.run.phase === 'boss') inp.pressEdge = true // 守关 BOSS：连点蓄力
  }
  function onSlidePress() {
    if (S.scene !== 'play' || S.modal) return
    if (S.run.phase === 'run') inp.slideEdge = true
  }
  window.addEventListener('keydown', (e) => {
    const code = e.code
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault()
    audio.unlock()
    if (e.repeat) return
    S.t = S.t // noop
    if (S.modal) {
      if (code === 'Escape') { closeModal(); return }
      if (S.modal === 'howto' && (code === 'Space' || code === 'Enter')) { closeModal(); return }
      if (S.modal === 'settings' && code === 'KeyM') { toggleMute(); return }
      return
    }
    if (code === 'KeyM') { toggleMute(); return }
    if (S.scene === 'loading') return
    if (S.scene === 'home') {
      if (code === 'Space' || code === 'Enter' || code === 'NumpadEnter') { audio.unlock(); audio.sfx('uiBig'); startRun() }
      else if (code === 'KeyH' || code === 'Slash') openModal('howto')
      else if (code === 'KeyO' || code === 'Comma') openModal('settings')
      else if (code === 'KeyB') openModal('board')
      else if (code === 'KeyT') openModal('missions')
      return
    }
    if (S.scene === 'play') {
      if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') { onJumpPress(); return }
      if (code === 'ArrowDown' || code === 'KeyS') { inp.keySlide = true; onSlidePress(); return }
      if (code === 'KeyP' || code === 'Escape') { togglePause(); return }
      return
    }
    if (S.scene === 'paused') {
      if (code === 'KeyP' || code === 'Escape' || code === 'Space' || code === 'Enter') { togglePause(false); return }
      if (code === 'KeyR') { startRun(); return }
      return
    }
    if (S.scene === 'result') {
      if (code === 'Space' || code === 'Enter' || code === 'KeyR' || code === 'NumpadEnter') { if (S.meta.ended) startRun(); return }
      if (code === 'Escape') { goHome(); return }
      return
    }
  })
  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowDown' || e.code === 'KeyS') inp.keySlide = false
  })
  window.addEventListener('blur', () => {
    inp.keySlide = inp.btnSlide = inp.ptrSlide = false
    if (S.scene === 'play' && !BOT && S.run && (S.run.phase === 'run' || S.run.phase === 'boss')) togglePause(true)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && S.scene === 'play' && S.run && (S.run.phase === 'run' || S.run.phase === 'boss')) togglePause(true)
  })

  // 指针
  let ptr = null
  const TAP = { jumpR: 96, slideR: 88 }
  function btnRects() {
    // 触控按钮（仅触屏/强制模式下命中与显示）
    return {
      jump: { x: W - 44 - 148, y: H - 44 - 148, w: 148, h: 148, cx: W - 44 - 74, cy: H - 44 - 74, r: 74 },
      slide: { x: 44, y: H - 30 - 128, w: 128, h: 128, cx: 44 + 64, cy: H - 30 - 64, r: 64 }
    }
  }
  // 任何一次手势都再尝试解锁音频（play() 首次可能被浏览器拦截，不能只赌第一次）
  for (const evName of ['pointerup', 'touchend', 'click']) {
    window.addEventListener(evName, () => audio.unlock(), { passive: true })
  }
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    audio.unlock()
    try { canvas.setPointerCapture(e.pointerId) } catch (err) { /* ignore */ }
    const p = toLogical(e)
    // 鼠标右键 = 滑铲（PC 鼠标玩家的快捷操作）
    if (e.button === 2 && S.scene === 'play' && !S.modal) { onSlidePress(); return }
    // 1) 模态框
    if (S.modal) {
      const h = hitHot(p.x, p.y)
      if (h) {
        if (h.id.startsWith('slider:')) { UI.drag = { id: h.id, key: h.id.slice(7) }; updateSliderDrag(p.x); return }
        if (h.id.startsWith('toggle:')) { toggleSetting(h.id.slice(7)); return }
        if (h.id.startsWith('claim:')) { claimMission(h.id.slice(6)); return }
        if (h.id === 'modalClose' || h.id === 'modalCloseX') { audio.sfx('ui'); closeModal(); return }
      } else {
        // 点击面板外关闭（说明 / 设置）
        const inside = S.view && false
        // 面板区域检查由 modalRect() 提供
        const mr = modalRect()
        if (!(p.x >= mr.x && p.x <= mr.x + mr.w && p.y >= mr.y && p.y <= mr.y + mr.h)) { closeModal(); return }
      }
      return
    }
    // 2) 按场景命中热区
    const h = hitHot(p.x, p.y)
    if (h) {
      const id = h.id
      if (id === 'mute') { toggleMute(); return }
      if (S.scene === 'home') {
        if (id === 'start') { audio.sfx('uiBig'); startRun(); return }
        if (id === 'howto') { audio.sfx('ui'); openModal('howto'); return }
        if (id === 'settings') { audio.sfx('ui'); openModal('settings'); return }
        if (id === 'board') { audio.sfx('ui'); openModal('board'); return }
        if (id === 'missions') { audio.sfx('ui'); openModal('missions'); return }
        return
      }
      if (S.scene === 'play') {
        if (id === 'pause') { togglePause(true); return }
        if (id === 'btnJump') { inp.btnJumpDown = true; onJumpPress(); return }
        if (id === 'btnSlide') { inp.btnSlide = true; inp.btnSlideSrc = e.pointerId; onSlidePress(); return }
        return
      }
      if (S.scene === 'paused') {
        if (id === 'resume') { togglePause(false); return }
        if (id === 'restart') { audio.sfx('uiBig'); startRun(); return }
        if (id === 'pHowto') { audio.sfx('ui'); openModal('howto', 'paused'); return }
        if (id === 'pSettings') { audio.sfx('ui'); openModal('settings', 'paused'); return }
        if (id === 'pHome') { audio.sfx('ui'); goHome(); return }
        return
      }
      if (S.scene === 'result') {
        if (id === 'retry') { audio.sfx('uiBig'); if (S.meta.ended) startRun(); return }
        if (id === 'revive') { audio.sfx('uiBig'); doRevive(); return }
        if (id === 'rHome') { audio.sfx('ui'); goHome(); return }
        return
      }
    }
    // 3) 游戏内指针操作：点按=跳，下滑=滑铲
    if (S.scene === 'play' && (S.run.phase === 'run' || S.run.phase === 'boss')) {
      ptr = { id: e.pointerId, x0: p.x, y0: p.y, t0: performance.now(), swiped: false }
    }
  })
  canvas.addEventListener('pointermove', (e) => {
    const p = toLogical(e)
    if (UI.drag) { updateSliderDrag(p.x); return }
    if (!S.modal) UI.hover = hitHot(p.x, p.y)?.id || null
    if (ptr && ptr.id === e.pointerId && S.scene === 'play' && !S.modal) {
      const dy = p.y - ptr.y0
      const dx = Math.abs(p.x - ptr.x0)
      if (!ptr.swiped && dy > 26 && dy > dx) {
        ptr.swiped = true
        inp.ptrSlide = true
        onSlidePress()
      }
    }
  })
  function pointerEnd(e) {
    const p = toLogical(e)
    if (UI.drag) { UI.drag = null; saveData() }
    if (ptr && ptr.id === e.pointerId) {
      const mt = performance.now() - ptr.t0
      if (!ptr.swiped && mt < 320 && S.scene === 'play' && !S.modal && !BOT) onJumpPress()
      ptr = null
    }
    if (inp.btnSlideSrc === e.pointerId) { inp.btnSlide = false; inp.btnSlideSrc = null }
    if (inp.btnJumpDown) inp.btnJumpDown = false
    inp.ptrSlide = false
  }
  canvas.addEventListener('pointerup', pointerEnd)
  canvas.addEventListener('pointercancel', pointerEnd)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())

  // ───────────────────────── 设置 / 模态框 ─────────────────────────
  function modalRect() {
    if (S.modal === 'settings') return { x: W / 2 - 390, y: 92, w: 780, h: 536 }
    if (S.modal === 'board') return { x: W / 2 - 450, y: 58, w: 900, h: 604 }
    if (S.modal === 'missions') return { x: W / 2 - 410, y: 86, w: 820, h: 566 }
    return { x: W / 2 - 470, y: 40, w: 940, h: 640 }
  }
  function openModal(name, from) {
    S.modal = name
    S.modalFrom = from || S.scene
    UI.drag = null
  }
  function closeModal() {
    S.modal = null
    UI.drag = null
    saveData()
  }
  function toggleMute() {
    data.audio.muted = !data.audio.muted
    audio.setMuted(data.audio.muted)
    saveData()
  }
  function toggleSetting(key) {
    if (key === 'reduceMotion') {
      data.reduceMotion = !data.reduceMotion
      audio.setReduced(data.reduceMotion)
      if (data.reduceMotion && S.view) S.view.particles = S.view.particles.filter((p) => !p.amb)
    }
    audio.sfx('ui')
    saveData()
  }
  function sliderValueRect(key) {
    // 由绘制函数使用的统一布局
    const mr = modalRect()
    const x0 = mr.x + 260
    const w = 360
    const keys = ['master', 'bgm', 'sfx', 'vo']
    const idx = keys.indexOf(key)
    const y = mr.y + 128 + idx * 64
    return { x: x0, y, w, h: 28 }
  }
  function updateSliderDrag(px) {
    const key = UI.drag.key
    if (!['master', 'bgm', 'sfx', 'vo'].includes(key)) return
    const sr = sliderValueRect(key)
    const v = Math.max(0, Math.min(1, (px - sr.x) / sr.w))
    data.audio[key] = Math.round(v * 100) / 100
    audio.settings({ [key]: data.audio[key] })
  }

  // ───────────────────────── 更新：首页 / 结算 / 暂停 ─────────────────────────
  function updateMenuScene(dt) {
    S.t += dt
    const v = S.view
    if (!v) return
    // 首页 / 结算也跑轻量粒子（标题彩带等）
    updateParticles(dt)
    ageWaves(dt)
    if (S.scene === 'result') {
      S.meta.resultT += dt
      if (!S.meta.resultSoundPlayed && S.meta.newRecord) { S.meta.resultSoundPlayed = true }
      if (!data.reduceMotion && Math.random() < dt * 5 && S.meta.newRecord) {
        addParticle({ x: Math.random() * W, y: -20, vx: (Math.random() - 0.5) * 80, vy: 120 + Math.random() * 120, g: 60, life: 3.6, size: 8 + Math.random() * 6, col: ['#ffe27a', '#ff8a5c', '#ff9ad1', '#8fe4ff', '#b6ff9a'][(Math.random() * 5) | 0], kind: 'confetti', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 8, drag: 1 })
      }
    }
  }

  function homeViewInit() {
    S.view = createView()
    S.view.time = 0
    S.view.menu = true
  }

  // ───────────────────────── 绘制工具 ─────────────────────────
  function pill(ctx, x, y, w, h, r, fill, stroke, lw) {
    G.rr(ctx, x, y, w, h, r == null ? h / 2 : r)
    if (fill) { ctx.fillStyle = fill; ctx.fill() }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke() }
  }
  function panelBg(ctx, x, y, w, h, r, o) {
    o = o || {}
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = 36
    ctx.shadowOffsetY = 14
    G.rr(ctx, x, y, w, h, r)
    const gr = ctx.createLinearGradient(0, y, 0, y + h)
    gr.addColorStop(0, o.top || 'rgba(52,28,24,0.97)')
    gr.addColorStop(1, o.bot || 'rgba(26,14,20,0.97)')
    ctx.fillStyle = gr
    ctx.fill()
    ctx.restore()
    G.rr(ctx, x + 1.5, y + 1.5, w - 3, h - 3, r - 1)
    ctx.strokeStyle = o.border || 'rgba(255,214,130,0.6)'
    ctx.lineWidth = 3
    ctx.stroke()
    // 内侧高光
    G.rr(ctx, x + 7, y + 7, w - 14, h - 14, Math.max(4, r - 6))
    ctx.strokeStyle = 'rgba(255,240,210,0.10)'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }

  /* 主按钮样式：primary 橙金渐变 / secondary 深棕 / ghost 透明 / danger 红 */
  function drawButton(ctx, id, x, y, w, h, label, style, opts) {
    opts = opts || {}
    reg(id, x, y, w, h)
    const hovered = UI.hover === id
    const disabled = !!opts.disabled
    const press = hovered && UI.press === id
    const size = opts.size || Math.round(h * 0.36)
    ctx.save()
    if (disabled) ctx.globalAlpha *= 0.45
    const dy = press ? 2 : hovered && !disabled ? -1.5 : 0
    // 底部厚度
    const depth = style === 'primary' ? 7 : 5
    G.rr(ctx, x, y + depth, w, h, opts.r == null ? h / 2 : opts.r)
    ctx.fillStyle = style === 'primary' ? '#a84c14' : style === 'danger' ? '#8c2a2a' : 'rgba(0,0,0,0.45)'
    ctx.fill()
    ctx.translate(0, dy)
    G.rr(ctx, x, y, w, h, opts.r == null ? h / 2 : opts.r)
    if (style === 'primary') {
      const g = ctx.createLinearGradient(0, y, 0, y + h)
      g.addColorStop(0, hovered ? '#ffe98f' : '#ffdd75')
      g.addColorStop(0.5, '#ffb735')
      g.addColorStop(1, '#f28a1c')
      ctx.fillStyle = g
    } else if (style === 'secondary') {
      const g = ctx.createLinearGradient(0, y, 0, y + h)
      g.addColorStop(0, hovered ? '#6a3d33' : '#57312b')
      g.addColorStop(1, hovered ? '#4a2a26' : '#3c211f')
      ctx.fillStyle = g
    } else if (style === 'danger') {
      const g = ctx.createLinearGradient(0, y, 0, y + h)
      g.addColorStop(0, '#ef6a5a'); g.addColorStop(1, '#c53a34')
      ctx.fillStyle = g
    } else {
      ctx.fillStyle = hovered ? 'rgba(255,230,180,0.14)' : 'rgba(255,230,180,0.06)'
    }
    ctx.fill()
    ctx.strokeStyle = style === 'primary' ? 'rgba(255,250,220,0.85)' : style === 'danger' ? 'rgba(255,220,210,0.7)' : 'rgba(255,220,150,0.42)'
    ctx.lineWidth = style === 'primary' ? 3 : 2
    ctx.stroke()
    if (style === 'primary') {
      // 上缘高光
      G.rr(ctx, x + 8, y + 5, w - 16, h * 0.36, h * 0.2)
      ctx.fillStyle = 'rgba(255,255,255,0.30)'
      ctx.fill()
    }
    const tcol = style === 'primary' ? '#4a2208' : '#fff1d6'
    let tx = x + w / 2
    const hasSub = !!opts.sub
    const ty = hasSub ? y + h / 2 - size * 0.18 : y + h / 2 + size * 0.03
    if (opts.icon) {
      const narrow = w < 220
      const iw = size * (narrow ? 1.02 : 1.35)
      G.icon(ctx, opts.icon, x + (narrow ? 11 : 30) + iw * 0.5, ty, iw, tcol)
      tx += narrow ? 13 : 14
    }
    G.txt(ctx, label, tx, ty, { size, color: tcol, align: 'center', base: 'middle', weight: 800, stroke: style === 'primary' ? 'rgba(255,248,220,0.0)' : 'rgba(0,0,0,0.25)', strokeW: 3 })
    if (hasSub) G.txt(ctx, opts.sub, tx, y + h / 2 + size * 0.56, { size: Math.max(12, Math.round(size * (opts.subSmall ? 0.46 : 0.55))), color: style === 'primary' ? 'rgba(90,40,10,0.88)' : 'rgba(255,236,200,0.78)', align: 'center', base: 'middle', weight: 700 })
    ctx.restore()
  }

  function iconButton(ctx, id, x, y, size, iconName, label) {
    reg(id, x, y, size, size)
    const hover = UI.hover === id
    ctx.save()
    G.rr(ctx, x, y, size, size, 15)
    ctx.fillStyle = hover ? 'rgba(46,24,18,0.86)' : 'rgba(28,16,14,0.62)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,224,160,0.55)'
    ctx.lineWidth = 2
    ctx.stroke()
    G.icon(ctx, iconName, x + size / 2, y + size / 2, size * 0.52, '#fff1d0')
    ctx.restore()
    return hover
  }

  function drawSlider(ctx, key, label, x, y, w, muted) {
    const val = data.audio[key]
    reg('slider:' + key, x - 10, y - 16, w + 20, 44)
    G.txt(ctx, label, x - 14, y + 6, { size: 24, color: '#ffe9c4', align: 'right', base: 'middle', weight: 700 })
    // 轨道
    pill(ctx, x, y, w, 12, 6, 'rgba(0,0,0,0.45)', 'rgba(255,220,160,0.35)', 1.5)
    const fw = Math.max(12, w * val)
    const g = ctx.createLinearGradient(x, 0, x + w, 0)
    g.addColorStop(0, '#ff9d3c'); g.addColorStop(1, '#ffe27a')
    pill(ctx, x, y, fw, 12, 6, g, null)
    // 滑块
    const kx = x + w * val
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2
    ctx.fillStyle = '#fff6e0'
    ctx.beginPath(); ctx.arc(kx, y + 6, 14, 0, 7); ctx.fill()
    ctx.restore()
    ctx.strokeStyle = '#a8521c'; ctx.lineWidth = 3
    ctx.beginPath(); ctx.arc(kx, y + 6, 14, 0, 7); ctx.stroke()
    ctx.fillStyle = '#ffb735'
    ctx.beginPath(); ctx.arc(kx, y + 6, 5.5, 0, 7); ctx.fill()
    // 百分比
    G.txt(ctx, Math.round(val * 100) + '%', x + w + 22, y + 6, { size: 22, color: '#ffe9c4', base: 'middle', weight: 700 })
  }
  function drawToggle(ctx, key, label, x, y, on, hint) {
    reg('toggle:' + key, x, y - 26, 360, 56)
    G.txt(ctx, label, x, y + 2, { size: 24, color: '#ffe9c4', base: 'middle', weight: 700 })
    const tx = x + 268
    pill(ctx, tx, y - 17, 66, 34, 17, on ? '#ffb735' : 'rgba(0,0,0,0.5)', on ? '#fff3c9' : 'rgba(255,220,160,0.45)', 2)
    ctx.fillStyle = '#fff6e0'
    ctx.beginPath(); ctx.arc(tx + (on ? 48 : 18), y, 12, 0, 7); ctx.fill()
    G.txt(ctx, on ? '开' : '关', tx + 98, y + 2, { size: 22, color: on ? '#ffe27a' : 'rgba(255,233,196,0.6)', base: 'middle' })
    if (hint) G.txt(ctx, hint, x, y + 30, { size: 16, color: 'rgba(255,233,196,0.62)', base: 'middle' })
  }

  // ───────────────────────── 标题 ─────────────────────────
  function drawTitle(ctx, cx, cy, size, text, o) {
    o = o || {}
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(o.tilt != null ? o.tilt : -0.045)
    ctx.font = `900 ${size}px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    // 投影
    ctx.save()
    ctx.translate(0, size * 0.085)
    ctx.fillStyle = 'rgba(40,12,8,0.42)'
    ctx.fillText(text, 0, 0)
    ctx.restore()
    // 外描边
    ctx.lineWidth = size * 0.13
    ctx.strokeStyle = '#4a1c0e'
    ctx.strokeText(text, 0, 0)
    ctx.lineWidth = size * 0.065
    ctx.strokeStyle = '#8a3a12'
    ctx.strokeText(text, 0, 0)
    // 渐变字面
    const g = ctx.createLinearGradient(0, -size * 0.52, 0, size * 0.52)
    g.addColorStop(0, '#fffbe0')
    g.addColorStop(0.38, '#ffe27a')
    g.addColorStop(0.72, '#ffb232')
    g.addColorStop(1, '#ff8a26')
    ctx.fillStyle = g
    ctx.fillText(text, 0, 0)
    // 顶部高光
    ctx.save()
    ctx.globalCompositeOperation = 'source-atop'
    ctx.fillStyle = 'rgba(255,255,255,0.0)'
    ctx.restore()
    ctx.restore()
  }

  // ───────────────────────── 绘制：载入 ─────────────────────────
  function drawLoading() {
    const g = ctx.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, '#3a1b2a'); g.addColorStop(1, '#160d18')
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
    drawTitle(ctx, W / 2, 280, 120, '奶龙酷跑')
    G.txt(ctx, '正在召唤奶龙和它的朋友们…', W / 2, 400, { size: 24, color: '#ffe9c4', align: 'center', opacity: 0.9 })
    pill(ctx, W / 2 - 230, 440, 460, 22, 11, 'rgba(0,0,0,0.45)', 'rgba(255,220,150,0.4)', 2)
    const p = Math.max(0.04, S.load)
    pill(ctx, W / 2 - 230, 440, 460 * p, 22, 11, '#ffb735', null)
    G.txt(ctx, Math.round(S.load * 100) + '%', W / 2, 498, { size: 20, color: '#ffe9c4', align: 'center', alpha: 0.8 })
  }

  // ───────────────────────── 绘制：首页 ─────────────────────────
  function drawHome() {
    const t = S.t
    const pan = Math.sin(t * 0.22) * 20
    const ch = CH[0]
    G.drawBackdrop(ctx, 0, pan, null, 1)
    G.drawLayers(ctx, 0, 'far', t * 150, t, null)
    G.drawGrade(ctx, ch, 1)
    G.drawGround(ctx, 0, t * 150)

    // 跑动的主角 + 一串奶糖 + 捧场的奶蛋和企鹅
    const feet = 650
    G.drawHero(ctx, { x: 384, feetY: feet, anim: 'run', t, speed: 470, shadowY: feet + 4 })
    // 奶糖弧线（在主角前方循环飘过）
    for (let i = 0; i < 8; i++) {
      const k = (t * 0.2 + i / 8) % 1
      const x = 500 + k * 400
      const y = 556 - Math.sin(k * Math.PI) * 140
      ctx.save()
      ctx.globalAlpha = Math.sin(k * Math.PI) * 0.95
      G.drawPickup(ctx, { kind: 'coin', x: x * 3 + i, seed: i }, x, y, t)
      ctx.restore()
    }
    // 奶蛋（左）为标题捧场
    const im = G.IMG['naidan-laugh']
    const imI = G.IMG['naidan-idle']
    if (im) {
      const bob = Math.sin(t * 2.4) * 8
      G.shadow(ctx, 112, 668, 50, 11, 0.34)
      ctx.save()
      ctx.translate(112, 608 + bob)
      ctx.rotate(Math.sin(t * 2.4) * 0.07)
      const bounce = 1 + 0.04 * Math.sin(t * 4.8)
      ctx.scale(bounce, 1 / bounce)
      ctx.drawImage(imI, -66, -68, 132, 132)
      ctx.restore()
    }
    // 企鹅在主角身后蹦跶
    const pg = G.IMG['ob-penguin']
    if (pg) {
      const hop = Math.abs(Math.sin(t * 3.1)) * 12
      G.shadow(ctx, 232, 668, 32, 8, 0.3)
      ctx.drawImage(pg, 232 - 38, 654 - 130 - hop, 76, 130)
    }

    // 标题与副标
    const pulse = 1 + Math.sin(t * 2) * 0.012
    drawTitle(ctx, 392, 174, 128 * pulse, '奶龙酷跑')
    // 副标飘带
    ctx.save()
    ctx.translate(392, 262)
    const ribW = 356, ribH = 46
    pill(ctx, -ribW / 2, -ribH / 2 + 4, ribW, ribH, 23, 'rgba(60,20,10,0.5)', null)
    pill(ctx, -ribW / 2, -ribH / 2, ribW, ribH, 23, '#e8523a', 'rgba(255,226,170,0.9)', 3)
    G.txt(ctx, '勇者奶蛙 · 欢乐开跑', 0, 2, { size: 25, color: '#fff6df', align: 'center', base: 'middle', weight: 800 })
    ctx.restore()

    // 菜单：无限模式主按钮 + 排行榜/每日任务 + 说明/设置
    const bx = 916, bw = 300
    G.txt(ctx, TOUCH_UI ? '点「开始奔跑」出发' : '按 空格 / 回车 开始奔跑', bx + bw / 2, 282, { size: 18, color: 'rgba(255,246,224,0.92)', align: 'center', shadow: true })
    drawButton(ctx, 'start', bx, 294, bw, 88, '开始奔跑', 'primary', { size: 34, icon: 'play', sub: '无限模式 · 随机地图 · 越跑越快', subSmall: true })
    drawButton(ctx, 'board', bx, 398, 144, 56, '排行榜', 'secondary', { size: 22, icon: 'trophy' })
    drawButton(ctx, 'missions', bx + 156, 398, 144, 56, '每日任务', 'secondary', { size: 22, icon: 'gift' })
    const claimN = claimableMissions()
    if (claimN > 0) {
      ctx.save()
      ctx.fillStyle = '#ff5a3c'
      ctx.beginPath(); ctx.arc(bx + 156 + 138, 402, 15, 0, 7); ctx.fill()
      ctx.strokeStyle = '#fff6df'; ctx.lineWidth = 2.5; ctx.stroke()
      G.txt(ctx, String(claimN), bx + 156 + 138, 403, { size: 17, color: '#fff', align: 'center', base: 'middle', weight: 800 })
      ctx.restore()
    }
    drawButton(ctx, 'howto', bx, 462, 144, 56, '玩法说明', 'secondary', { size: 22, icon: 'combo' })
    drawButton(ctx, 'settings', bx + 156, 462, 144, 56, '设置', 'secondary', { size: 22, icon: 'gear' })

    // 右下角成绩卡：最佳纪录 + 累计积分
    ctx.save()
    pill(ctx, 938, 590, 306, 98, 22, 'rgba(26,15,14,0.68)', 'rgba(255,220,160,0.42)', 2)
    G.icon(ctx, 'trophy', 976, 639, 36, '#ffd76a')
    G.txt(ctx, '最高分', 1004, 620, { size: 15, color: 'rgba(255,233,196,0.75)' })
    G.txt(ctx, String(data.best), 1004, 656, { size: 31, color: '#ffe27a', weight: 800 })
    G.txt(ctx, '最远 ' + data.bestDist + ' m', 1112, 618, { size: 15, color: 'rgba(255,233,196,0.75)' })
    G.txt(ctx, '积分 ' + data.totalScore, 1112, 643, { size: 19, color: '#ffe9c4', weight: 700 })
    G.txt(ctx, '奶糖 ' + data.totalCoins, 1112, 669, { size: 19, color: '#fff1d0', weight: 700 })
    ctx.restore()

    iconButton(ctx, 'mute', W - 74, 20, 52, data.audio.muted ? 'mute' : 'sound')

    G.txt(ctx, 'v1.1 · 无限模式 / 排行榜 / 每日任务 · 素材：勇者奶蛙传（离线版）', W - 20, H - 12, { size: 14, color: 'rgba(255,236,205,0.55)', align: 'right' })
    if (saveWarn) G.txt(ctx, saveWarn, W / 2, 40, { size: 18, color: '#ffd0a8', align: 'center', shadow: true })
  }

  // ───────────────────────── 绘制：玩法场景 ─────────────────────────
  function spawnAmbientForMenu() {}

  function drawSceneWorld(withFx) {
    const r = S.run, v = S.view
    const ch = CH[r.chapter]
    const loc = C.locate(r.distM)
    const pan = r.phase === 'run' ? (loc.inChapter - 0.5) * 44 : (v.lastPan != null ? v.lastPan : 0)
    if (r.phase === 'run') v.lastPan = pan
    G.drawBackdrop(ctx, r.chapter, pan, v.bgPrev, v.bgFade)
    G.drawLayers(ctx, r.chapter, 'far', r.x, v.time, null)
    G.drawLayers(ctx, r.chapter, 'mid', r.x, v.time, v.waves)
    G.drawGrade(ctx, ch, 1)
    G.drawMidHaze(ctx, r.chapter)
    G.drawGround(ctx, r.chapter, r.x)

    // 拾取物
    for (let i = 0; i < r.pickups.length; i++) {
      const p = r.pickups[i]
      if (p.taken) continue
      const sx = screenX(p.x)
      if (sx < -70 || sx > W + 70) continue
      G.drawPickup(ctx, p, sx, screenY(p.y), v.time)
    }
    // 障碍（被顶住的那个留到主角之后再画，读起来是"主角被挡在障碍前"）
    let blocker = null
    for (let i = 0; i < r.obstacles.length; i++) {
      const ob = r.obstacles[i]
      if (ob.dead) continue
      const sx = screenX(ob.x)
      const def = OB[ob.type]
      if (sx < -160 || sx > W + 160) continue
      if (r.blocked && r.blockSrc && ob.x === r.blockSrc.x) { blocker = ob; continue }
      G.drawObstacle(ctx, ob, sx, v.time, def)
    }
    // 守关 BOSS（右侧登场；被击败后淡出飞走）
    if (r.boss && (r.phase === 'boss' || (r.boss.defeated && r.bossDoneT > 0))) drawBoss(ctx, r, v)
    // 主角
    drawHeroActor(ctx, r, v)
    if (blocker) {
      const sx = screenX(blocker.x)
      if (sx > -180 && sx < W + 180) G.drawObstacle(ctx, blocker, sx, v.time, OB[blocker.type])
    }
    if (SHOW_BOX) drawBoxes(r, v)
  }

  // 守关 BOSS 立绘：右侧放大登场 + 妖气光环 + 受击白闪抖动 + 被击败后旋转淡出
  function drawBoss(ctx, r, v) {
    const b = r.boss
    const def = C.BOSSES[b.chapter] || C.BOSSES[0]
    const img = G.IMG[def.img]
    const t = v.time
    const kd = b.defeated ? Math.max(0, Math.min(1, r.bossDoneT / 1.6)) : 1
    const out = 1 - kd
    const shx = (Math.random() - 0.5) * v.bossShake
    const shy = (Math.random() - 0.5) * v.bossShake * 0.6
    const bx = 946 + shx + out * 150
    const by = 650 + shy + out * 90
    const hov = Math.sin(t * 2.6) * 10
    const cy = by - 150 + hov
    ctx.save()
    ctx.globalAlpha = kd
    // 妖气光环
    const rg = ctx.createRadialGradient(bx, cy, 30, bx, cy, 300)
    rg.addColorStop(0, `rgba(255,70,90,${0.32 + 0.12 * Math.sin(t * 5)})`)
    rg.addColorStop(0.55, 'rgba(160,40,90,0.18)')
    rg.addColorStop(1, 'rgba(60,20,60,0)')
    ctx.fillStyle = rg
    ctx.beginPath(); ctx.arc(bx, cy, 300, 0, 7); ctx.fill()
    // 身后旋转的暗红光刺
    ctx.save()
    ctx.translate(bx, cy); ctx.rotate(t * 0.5)
    ctx.fillStyle = 'rgba(255,120,90,0.10)'
    for (let i = 0; i < 10; i++) {
      ctx.rotate(Math.PI / 5)
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-16, -250); ctx.lineTo(16, -250); ctx.closePath(); ctx.fill()
    }
    ctx.restore()
    G.shadow(ctx, bx, 652, 140, 26, 0.42)
    if (img) {
      const nw = img.naturalWidth || img.width || 256
      const nh = img.naturalHeight || img.height || 256
      const k = Math.min(330 / nw, 320 / nh)
      const w = nw * k, h = nh * k
      ctx.save()
      ctx.translate(bx, by - 122 + hov)
      const beat = 1 + 0.03 * Math.sin(t * 5.2)
      ctx.scale(beat, beat)
      if (b.defeated) ctx.rotate(out * 0.9)
      if (v.bossFlash > 0.02) { try { ctx.filter = `brightness(${1 + v.bossFlash * 1.8}) saturate(${Math.max(0.2, 1 - v.bossFlash * 0.55)})` } catch (err) { /* ignore */ } }
      ctx.drawImage(img, -w / 2, -h / 2, w, h)
      ctx.restore()
    }
    ctx.restore()
  }

  function heroPoseOf(r, v) {
    const hx = heroSX(r)
    const pose = { x: hx, feetY: 650 - Math.max(0, r.y), t: v.time, speed: r.speed, anim: 'run' }
    if (r.phase === 'boss') {
      // BOSS 战：角色站定蓄力 —— 平时原地小跑/待机，每次连点命中时向前冲拳一步
      pose.anim = v.heroAtkT > 0 ? 'run' : 'idle'
      if (v.heroAtkT > 0) {
        pose.speed = 1200
        pose.x = hx + 34
        pose.rot = -0.1
        pose.zoom = 1.05
        pose.squashX = 1.05
        pose.squashY = 0.97
      } else {
        pose.zoom = 1.02
      }
      pose.shadowA = 0.4
      pose.shadowK = 1
      return pose
    }
    if (r.phase === 'dead') {
      const dt = r.deadT
      // 被顶出画面 / 撞飞：向左后方弹起、翻滚，再落回地面（不穿到地面以下）
      pose.anim = 'fall'
      pose.frame = 3
      pose.rot = -Math.min(1.08, dt * 3.9)
      pose.x = hx - Math.min(56, dt * 80)
      pose.feetY = 650 - Math.sin(Math.min(1, dt / 0.62) * Math.PI) * 66
      pose.shadowA = Math.max(0.06, 0.3 * (1 - dt * 0.7))
      pose.shadowY = 652
      pose.shadowK = 0.9
      return pose
    }
    const recovering = r.push > 4 && !r.blocked && (r.recoverT <= 0 || !r.grounded || r.sliding)
    if (r.laughT > 0 && r.grounded && !r.sliding) {
      pose.anim = 'laugh'
      pose.zoom = 1.05 + 0.035 * Math.sin(v.time * 16)
    } else if (r.sliding) {
      pose.anim = 'slide'
      if (recovering) pose.rot = 0.12
    } else if (!r.grounded) {
      // 第一段跳与二段跳使用同一套动作（不再空翻转圈）：上升用抬腿帧、下落用伸展帧，带轻微前倾
      pose.anim = r.vy < -30 ? 'jump' : 'fall'
      pose.frame = r.vy < -30 ? 5 : 3
      pose.rot = Math.max(-0.16, Math.min(0.2, r.vy / 4200))
      if (recovering) pose.rot += 0.1
    } else if (r.blocked) {
      // 被障碍顶住：前倾用力顶、脚下打滑
      pose.anim = 'run'
      pose.x = hx - 4
      pose.rot = 0.16
      pose.speed = 200
      pose.squashX = 1.04
      pose.squashY = 0.97
    } else if (recovering) {
      // 追回原位：前倾加速冲刺
      pose.anim = 'run'
      pose.rot = 0.2
      pose.speed = 900
      pose.zoom = 1.03
    }
    if (v.landT > 0) {
      const k = v.landT / 0.14
      pose.squashY = 1 - 0.13 * Math.sin(Math.PI * k)
      pose.squashX = 1 + 0.09 * Math.sin(Math.PI * k)
    } else if (!r.grounded && r.jumps === 1) {
      const st = Math.min(1, Math.abs(r.vy) / 1000)
      pose.squashY = 1 + 0.07 * st
      pose.squashX = 1 - 0.045 * st
    }
    pose.shadowA = 0.42 * Math.max(0.18, 1 - r.y / 440)
    pose.shadowK = Math.max(0.55, 1 - r.y / 900)
    if (r.invT > 0 && r.laughT <= 0) pose.alpha = 0.55 + 0.45 * Math.abs(Math.sin(v.time * 24))
    return pose
  }

  function drawHeroActor(ctx, r, v) {
    const pose = heroPoseOf(r, v)
    const hx = heroSX(r)
    const recovering = r.phase === 'run' && r.push > 4 && !r.blocked && (r.recoverT <= 0 || !r.grounded || r.sliding)
    // 护盾泡泡（画在主角后面）
    if (r.shieldOn && r.phase === 'run') {
      const cy = 588 - Math.max(0, r.y) - (r.sliding ? 10 : 0)
      ctx.save()
      const rg = ctx.createRadialGradient(hx, cy, 20, hx, cy, 86)
      rg.addColorStop(0, 'rgba(140,225,255,0.05)')
      rg.addColorStop(0.78, 'rgba(120,215,255,0.16)')
      rg.addColorStop(0.93, 'rgba(170,235,255,0.6)')
      rg.addColorStop(1, 'rgba(170,235,255,0)')
      ctx.fillStyle = rg
      ctx.beginPath(); ctx.arc(hx, cy, 86 + Math.sin(v.time * 6) * 2, 0, 7); ctx.fill()
      ctx.strokeStyle = 'rgba(200,244,255,0.75)'
      ctx.lineWidth = 2.5
      ctx.setLineDash([16, 12])
      ctx.lineDashOffset = -v.time * 60
      ctx.beginPath(); ctx.arc(hx, cy, 82, 0, 7); ctx.stroke()
      ctx.restore()
    }
    // 大笑光环
    if (r.laughT > 0 && r.phase === 'run') {
      const cy = 590 - Math.max(0, r.y)
      ctx.save()
      const pulse = 0.85 + 0.15 * Math.sin(v.time * 14)
      const rg = ctx.createRadialGradient(hx, cy, 20, hx, cy, 190 * pulse)
      rg.addColorStop(0, 'rgba(255,230,140,0.55)')
      rg.addColorStop(0.5, 'rgba(255,160,70,0.26)')
      rg.addColorStop(1, 'rgba(255,120,60,0)')
      ctx.fillStyle = rg
      ctx.beginPath(); ctx.arc(hx, cy, 190 * pulse, 0, 7); ctx.fill()
      // 旋转光芒
      ctx.translate(hx, cy)
      ctx.rotate(v.time * 1.2)
      ctx.fillStyle = 'rgba(255,238,160,0.16)'
      for (let i = 0; i < 10; i++) {
        ctx.rotate(Math.PI / 5)
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-14, -172); ctx.lineTo(14, -172); ctx.closePath(); ctx.fill()
      }
      ctx.restore()
    }
    // 磁铁特效：绕身小磁铁 + 红线
    if (r.magnetT > 0 && r.phase === 'run') {
      ctx.save()
      const a = v.time * 3.2
      const mx = hx + Math.cos(a) * 76
      const my = 560 - Math.max(0, r.y) + Math.sin(a) * 26
      ctx.drawImage(G.SPR.magnet, mx - 22, my - 22, 44, 44)
      ctx.globalAlpha = 0.35 + 0.25 * Math.sin(v.time * 10)
      ctx.strokeStyle = '#ff8a7a'
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(hx, 590 - Math.max(0, r.y), 110 + Math.sin(v.time * 5) * 14, 0, 7); ctx.stroke()
      ctx.restore()
    }
    // 被顶住时：脚下打滑的摩擦线 + 冒汗
    if (r.phase === 'run' && r.blocked && r.grounded) {
      ctx.save()
      ctx.strokeStyle = 'rgba(255,236,190,0.7)'
      ctx.lineWidth = 3
      ctx.lineCap = 'round'
      for (let i = 0; i < 3; i++) {
        const k = (v.time * 6 + i * 0.37) % 1
        ctx.globalAlpha = 0.7 * (1 - k)
        ctx.beginPath(); ctx.moveTo(hx - 40 - k * 34, 648 - i * 7); ctx.lineTo(hx - 20 - k * 30, 648 - i * 7); ctx.stroke()
      }
      // 汗滴
      for (let i = 0; i < 2; i++) {
        const k = (v.time * 2.2 + i * 0.5) % 1
        ctx.globalAlpha = 0.9 * (1 - k)
        ctx.fillStyle = '#cfeeff'
        ctx.beginPath(); ctx.arc(hx + 24 + i * 12, 530 - k * 26, 4.5 * (1 - k * 0.4), 0, 7); ctx.fill()
      }
      ctx.restore()
    }
    // 追回原位时的速度线
    if (recovering) {
      ctx.save()
      ctx.lineCap = 'round'
      for (let i = 0; i < 5; i++) {
        const ly = 540 + i * 24
        const ofs = (v.time * 900 + i * 53) % 80
        ctx.globalAlpha = 0.45 * (1 - i / 6)
        ctx.strokeStyle = '#fff3d0'
        ctx.lineWidth = 3.5
        ctx.beginPath(); ctx.moveTo(hx - 56 - ofs, ly); ctx.lineTo(hx - 96 - ofs, ly); ctx.stroke()
      }
      ctx.restore()
    }
    // 主角本体
    G.drawHero(ctx, pose)
    // 被挡住 / 快被顶出画面 的红色警示（只在被顶住时出现，位置跟着主角）
    if (r.phase === 'run' && (r.blocked || hx < 150)) {
      const crit = r.push > RULES.catchUpBase * 1.2 || hx < 130
      const blink = 0.65 + 0.35 * Math.sin(v.time * 16)
      ctx.save()
      ctx.globalAlpha = blink
      const label = crit ? '要被顶出画面了！快按住滑铲！' : '被落闸挡住了！按住滑铲钻过去'
      G.txt(ctx, label, Math.max(hx + 20, 270), 396, { size: crit ? 25 : 22, color: crit ? '#ffb0a0' : '#ffe9c8', align: 'center', weight: 900, stroke: 'rgba(50,16,10,0.92)', strokeW: 7, shadow: 'rgba(20,8,6,0.5)' })
      ctx.restore()
    }
    // 被撞后的眩晕小星星
    if (r.phase === 'dead' && r.deadT < 1.0) {
      const k = r.deadT
      ctx.save()
      ctx.globalAlpha = Math.max(0, 1 - k)
      for (let i = 0; i < 3; i++) {
        const a = k * 7 + (i * Math.PI * 2) / 3
        const sx = hx - 36 + Math.cos(a) * 34
        const sy = 540 + Math.sin(a) * 10
        ctx.fillStyle = i === 1 ? '#fff6c8' : '#ffe27a'
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(a)
        ctx.beginPath()
        for (let j = 0; j < 8; j++) { const rr = j % 2 ? 4 : 9; const aa = (j * Math.PI) / 4; ctx[j ? 'lineTo' : 'moveTo'](Math.cos(aa) * rr, Math.sin(aa) * rr) }
        ctx.closePath(); ctx.fill()
        ctx.restore()
      }
      ctx.restore()
    }
    // 疲惫/惊讶小汗滴：死亡瞬间
    if (r.phase === 'dead' && r.deadT < 0.5) {
      const k = r.deadT / 0.5
      ctx.save()
      ctx.globalAlpha = 1 - k
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i - 2) * 0.55
        const d = 40 + k * 60
        ctx.fillStyle = '#fff3d6'
        ctx.beginPath(); ctx.arc(hx + Math.cos(a) * d, 560 + Math.sin(a) * d, 6 * (1 - k * 0.5), 0, 7); ctx.fill()
      }
      ctx.restore()
    }
  }

  function drawBoxes(r, v) {
    ctx.save()
    ctx.lineWidth = 2
    const hr = R.heroRect(r)
    const sx0 = HERO_X + (hr.x0 - r.camX), sx1 = HERO_X + (hr.x1 - r.camX)
    ctx.strokeStyle = r.blocked ? '#ffb03a' : r.laughT > 0 ? '#ffe27a' : r.invT > 0 ? '#8fe4ff' : '#7dff8a'
    ctx.strokeRect(sx0, hr.y0, sx1 - sx0, hr.y1 - hr.y0)
    for (const ob of r.obstacles) {
      if (ob.dead) continue
      const sx = screenX(ob.x)
      if (sx < -200 || sx > W + 200) continue
      const def = OB[ob.type]
      const hw = def.hw * ob.S
      const y0 = def.kind === 'ground' ? GROUND_Y - def.top : def.top
      const y1 = def.kind === 'ground' ? GROUND_Y : def.bottom
      ctx.strokeStyle = '#ff6a6a'
      ctx.strokeRect(sx - hw, y0, hw * 2, y1 - y0)
    }
    ctx.restore()
  }

  function drawFX() {
    const v = S.view
    // 前景视差层（只露底边草尖/花/石，不遮挡判定与主角）
    if (S.run && S.scene !== 'home') G.drawLayers(ctx, S.run.chapter, 'near', S.run.x, v.time, null)
    const ps = v.particles
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i]
      const a = Math.min(1, p.life / (p.max * 0.55))
      ctx.save()
      ctx.globalAlpha = a
      if (p.kind === 'dot' || p.kind === 'amb') {
        ctx.fillStyle = p.col
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill()
      } else if (p.kind === 'puff') {
        ctx.fillStyle = p.col
        ctx.globalAlpha = a * 0.55
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.4 - p.life / p.max * 0.5), 0, 7); ctx.fill()
      } else if (p.kind === 'glow') {
        ctx.fillStyle = p.col
        ctx.shadowColor = p.col; ctx.shadowBlur = 12
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.7 + 0.3 * Math.sin(v.time * 5 + p.x)), 0, 7); ctx.fill()
      } else if (p.kind === 'star') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot)
        ctx.fillStyle = p.col
        star(ctx, 0, 0, p.size, p.size * 0.45, 5)
        ctx.fill()
      } else if (p.kind === 'shard') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot)
        ctx.fillStyle = p.col
        ctx.beginPath(); ctx.moveTo(0, -p.size); ctx.lineTo(p.size * 0.7, p.size * 0.6); ctx.lineTo(-p.size * 0.7, p.size * 0.5); ctx.closePath(); ctx.fill()
      } else if (p.kind === 'note') {
        ctx.translate(p.x, p.y); ctx.rotate(Math.sin(p.rot) * 0.4)
        ctx.fillStyle = p.col
        ctx.beginPath(); ctx.ellipse(0, 0, p.size * 0.62, p.size * 0.46, -0.4, 0, 7); ctx.fill()
        ctx.fillRect(p.size * 0.42, -p.size * 1.3, p.size * 0.2, p.size * 1.3)
        ctx.beginPath(); ctx.moveTo(p.size * 0.62, -p.size * 1.3); ctx.quadraticCurveTo(p.size * 1.35, -p.size * 0.95, p.size * 0.7, -p.size * 0.45); ctx.quadraticCurveTo(p.size * 0.9, -p.size * 0.85, p.size * 0.62, -p.size * 0.9); ctx.fill()
      } else if (p.kind === 'ring') {
        ctx.strokeStyle = p.col
        ctx.lineWidth = 3
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - p.life / p.max), 0, 7); ctx.stroke()
      } else if (p.kind === 'rain') {
        ctx.strokeStyle = p.col
        ctx.lineWidth = 2.2
        ctx.lineCap = 'round'
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.vx * 0.02, p.y + p.vy * 0.02); ctx.stroke()
      } else if (p.kind === 'petal') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot)
        ctx.fillStyle = p.col
        ctx.beginPath(); ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, 7); ctx.fill()
      } else if (p.kind === 'confetti') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot)
        ctx.fillStyle = p.col
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
      }
      ctx.restore()
    }
    // 飘字
    const fl = v.floats
    for (let i = 0; i < fl.length; i++) {
      const f = fl[i]
      const k = f.life / f.max
      ctx.save()
      ctx.globalAlpha = Math.min(1, k * 2.2)
      const sc = f.max - f.life < 0.12 ? 0.75 + 0.25 * ((f.max - f.life) / 0.12) : 1
      ctx.translate(f.x, f.y)
      ctx.scale(sc, sc)
      G.txt(ctx, f.text, 0, 0, { size: f.size, color: f.color, align: 'center', base: 'middle', weight: 900, stroke: 'rgba(50,22,10,0.9)', strokeW: Math.max(4, f.size * 0.22), shadow: 'rgba(24,10,6,0.5)' })
      ctx.restore()
    }
  }
  function star(ctx, cx, cy, r1, r2, n) {
    ctx.beginPath()
    for (let i = 0; i < n * 2; i++) {
      const rr = i % 2 ? r2 : r1
      const a = -Math.PI / 2 + (i * Math.PI) / n
      ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr)
    }
    ctx.closePath()
  }

  // ───────────────────────── 绘制：HUD ─────────────────────────
  function drawHUD() {
    if (params.has('clean')) return // 美术验收：?clean 只留场景与角色
    const r = S.run, v = S.view, m = S.meta
    const t = S.t
    // 左上：得分 / 距离
    ctx.save()
    pill(ctx, 24, 18, 300, 96, 26, 'rgba(24,14,14,0.58)', 'rgba(255,224,160,0.38)', 2)
    G.txt(ctx, '得分', 46, 44, { size: 17, color: '#ffd76a', weight: 700 })
    G.txt(ctx, String(Math.floor(v.scoreShow)).padStart(0, ''), 46, 82, { size: 40, color: '#fff6e0', weight: 900, shadow: 'rgba(20,8,6,0.5)' })
    G.txt(ctx, '距离 ' + Math.floor(r.distM) + ' m · 距BOSS ' + Math.max(0, Math.ceil(r.bossAtM - r.distM)) + ' m', 46, 103, { size: 15, color: 'rgba(255,236,205,0.82)' })
    // 复活/护盾等状态小标
    ctx.restore()

    // 顶部中间：章节进度
    const loc = C.locate(r.distM)
    const ch = CH[r.chapter]
    ctx.save()
    pill(ctx, W / 2 - 178, 16, 356, 60, 26, 'rgba(24,14,14,0.55)', 'rgba(255,224,160,0.32)', 2)
    G.txt(ctx, `第${r.chapter + 1}章 · ${ch.name}`, W / 2 - 22, 42, { size: 21, color: '#ffecb8', align: 'center', weight: 800 })
    if (r.loop > 0) {
      pill(ctx, W / 2 + 96, 25, 68, 24, 12, '#e8523a', null)
      G.txt(ctx, `第${r.loop + 1}轮`, W / 2 + 130, 38, { size: 14, color: '#fff6df', align: 'center', base: 'middle', weight: 800 })
    }
    // 进度条
    pill(ctx, W / 2 - 140, 56, 280, 9, 4.5, 'rgba(0,0,0,0.5)', null)
    const pg = Math.max(0.02, loc.inChapter)
    const gg = ctx.createLinearGradient(W / 2 - 140, 0, W / 2 + 140, 0)
    gg.addColorStop(0, '#ff9d3c'); gg.addColorStop(1, '#ffe27a')
    pill(ctx, W / 2 - 140, 56, 280 * pg, 9, 4.5, gg, null)
    // 小旗
    const fx = W / 2 - 140 + 280 * 0.985
    ctx.fillStyle = '#fff6e0'
    ctx.fillRect(fx, 48, 2.5, 18)
    ctx.fillStyle = '#ff6a4a'
    ctx.beginPath(); ctx.moveTo(fx + 2.5, 48); ctx.lineTo(fx + 14, 52); ctx.lineTo(fx + 2.5, 57); ctx.closePath(); ctx.fill()
    ctx.restore()

    // 右上：奶糖 / 静音 / 暂停
    const cw = 138
    pill(ctx, 1002, 20, cw, 50, 25, 'rgba(24,14,14,0.6)', 'rgba(255,224,160,0.38)', 2)
    ctx.drawImage(G.SPR.coin, 1004, 27, 36, 36)
    G.txt(ctx, String(m.runCoins + r.coins), 1128, 46, { size: 24, color: '#ffe27a', align: 'right', weight: 800 })
    iconButton(ctx, 'mute', W - 130, 19, 50, data.audio.muted ? 'mute' : 'sound')
    iconButton(ctx, 'pause', W - 72, 19, 50, 'pause')

    // 道具计时条（得分面板下方）
    let chipY = 124
    if (r.magnetT > 0) {
      pill(ctx, 24, chipY, 168, 40, 20, 'rgba(60,20,20,0.66)', 'rgba(255,150,140,0.6)', 2)
      ctx.drawImage(G.SPR.magnet, 28, chipY - 2, 44, 44)
      G.txt(ctx, '磁铁 ' + r.magnetT.toFixed(1) + 's', 78, chipY + 21, { size: 18, color: '#ffc8bf', base: 'middle', weight: 700 })
      pill(ctx, 78, chipY + 29, 100, 5, 2.5, 'rgba(0,0,0,0.5)', null)
      pill(ctx, 78, chipY + 29, 100 * (r.magnetT / RULES.magnetTime), 5, 2.5, '#ff7a6a', null)
      chipY += 48
    }
    if (r.shieldOn) {
      pill(ctx, 24, chipY, 168, 40, 20, 'rgba(16,40,60,0.66)', 'rgba(140,225,255,0.6)', 2)
      ctx.drawImage(G.SPR.shield, 28, chipY - 2, 44, 44)
      G.txt(ctx, '护盾 ' + r.shieldT.toFixed(1) + 's', 78, chipY + 21, { size: 18, color: '#bfeeff', base: 'middle', weight: 700 })
      pill(ctx, 78, chipY + 29, 100, 5, 2.5, 'rgba(0,0,0,0.5)', null)
      pill(ctx, 78, chipY + 29, 100 * (r.shieldT / RULES.shieldTime), 5, 2.5, '#7fd8ff', null)
      chipY += 48
    }
    if (r.rewardT > 0) {
      pill(ctx, 24, chipY, 196, 40, 20, 'rgba(70,44,10,0.72)', 'rgba(255,224,140,0.72)', 2)
      G.icon(ctx, 'gift', 48, chipY + 20, 26, '#ffe27a')
      G.txt(ctx, `奖励时间 ${r.rewardT.toFixed(1)}s ×${RULES.rewardScoreMul}`, 70, chipY + 21, { size: 18, color: '#ffe9a8', base: 'middle', weight: 700 })
      pill(ctx, 70, chipY + 29, 136, 5, 2.5, 'rgba(0,0,0,0.5)', null)
      pill(ctx, 70, chipY + 29, 136 * (r.rewardT / RULES.rewardTime), 5, 2.5, '#ffe27a', null)
      chipY += 48
    }
    if (r.boostT > 0) {
      pill(ctx, 24, chipY, 200, 40, 20, 'rgba(10,42,62,0.74)', 'rgba(140,230,255,0.78)', 2)
      G.icon(ctx, 'boost', 48, chipY + 20, 24, '#8ff2ff')
      G.txt(ctx, `冲刺 ${r.boostT.toFixed(1)}s ×${RULES.boostMul}`, 70, chipY + 21, { size: 18, color: '#bff0ff', base: 'middle', weight: 700 })
      pill(ctx, 70, chipY + 29, 140, 5, 2.5, 'rgba(0,0,0,0.5)', null)
      pill(ctx, 70, chipY + 29, 140 * (r.boostT / RULES.boostTime), 5, 2.5, '#7fe0ff', null)
      chipY += 48
    }

    // 能量条：触屏放底部中间，非触屏放左下
    const ex = TOUCH_UI ? W / 2 - 150 : 30
    const ey = TOUCH_UI ? H - 44 : H - 56
    const ew = 260
    const full = r.laughT > 0 || r.energy >= RULES.energyMax - 0.01
    ctx.save()
    if (r.laughT > 0) {
      ctx.shadowColor = 'rgba(255,200,90,0.85)'; ctx.shadowBlur = 22 + Math.sin(t * 14) * 8
    }
    pill(ctx, ex + 34, ey, ew, 24, 12, 'rgba(24,14,14,0.66)', full ? '#ffe27a' : 'rgba(255,224,160,0.45)', full ? 3 : 2)
    ctx.restore()
    const frac = r.laughT > 0 ? r.laughT / RULES.laughTime : Math.min(1, v.energyShow / RULES.energyMax)
    if (frac > 0.01) {
      const grd = ctx.createLinearGradient(ex + 34, 0, ex + 34 + ew, 0)
      if (r.laughT > 0) { grd.addColorStop(0, '#fff3a8'); grd.addColorStop(0.5, '#ffb232'); grd.addColorStop(1, '#ff6a3c') }
      else { grd.addColorStop(0, '#ff9d3c'); grd.addColorStop(1, '#ffe27a') }
      pill(ctx, ex + 37, ey + 3, (ew - 6) * frac, 18, 9, grd, null)
    }
    // 表情图标
    const pulse = full ? 1 + 0.08 * Math.sin(t * 12) : 1
    ctx.save()
    ctx.translate(ex + 18, ey + 12)
    ctx.scale(pulse, pulse)
    ctx.drawImage(G.SPR.laughFace, -24, -24, 48, 48)
    ctx.restore()
    const label = r.laughT > 0 ? `超级大笑中 ${r.laughT.toFixed(1)}s` : full ? '超级大笑 就绪！' : '大笑能量 ' + Math.round(v.energyShow) + '%'
    G.txt(ctx, label, ex + 34 + ew / 2, ey - 14, { size: 16, color: full ? '#ffe27a' : 'rgba(255,236,205,0.9)', align: 'center', weight: 700, shadow: 'rgba(20,8,6,0.7)' })

    // 连收弹出
    if (v.comboPop > 0) {
      const k = v.comboPop
      ctx.save()
      ctx.translate(heroSX(r) + 96, 452 - (1 - k) * 26)
      ctx.scale(0.8 + 0.3 * k, 0.8 + 0.3 * k)
      G.txt(ctx, `连收 ×${v.comboN}`, 0, 0, { size: 30, color: '#ffe27a', align: 'center', weight: 900, stroke: 'rgba(70,26,8,0.95)', strokeW: 7 })
      ctx.restore()
    }
    // 章节横幅
    if (v.banner) drawChapterBanner(ctx, v.banner)
    // 教学提示条（BOSS 战期间让位给 BOSS 界面）
    if (v.hint && v.hint.t > 0 && S.run.phase !== 'boss') drawHintToast(ctx, v.hint, t)
    // 开局操作提示（不遮挡主角与按钮）
    if (v.tutT > 0 && S.run.phase !== 'boss') {
      const a = Math.min(1, v.tutT / 0.8)
      ctx.save()
      ctx.globalAlpha = a
      const txt = TOUCH_UI ? '点画面/右钮 跳跃（可二段） · 按住左钮/下滑 滑铲，松开起身 · 小怪可踩、正面碰到出局' : '空格 / ↑ 跳跃（可二段） · 按住 ↓ / S 滑铲，松开即起身 · 小怪可踩、正面碰到出局'
      const tw = G.textW(ctx, txt, 19, 700) + 52
      const ty0 = TOUCH_UI ? 86 : 584
      pill(ctx, W / 2 - tw / 2, ty0, tw, 42, 21, 'rgba(24,14,14,0.74)', 'rgba(255,224,160,0.42)', 2)
      G.txt(ctx, txt, W / 2, ty0 + 22, { size: 19, color: '#fff3d6', align: 'center', base: 'middle', weight: 700 })
      ctx.restore()
    }
    // 触控按钮
    if (TOUCH_UI) drawTouchButtons(ctx, r)
    // 低血量？无。 调试
    if (DEBUG) drawDebug(ctx)
  }

  // 守关 BOSS 界面：顶部名牌与血条 + 底部蓄力条与连点提示
  function drawBossUI() {
    const r = S.run, v = S.view, b = r && r.boss
    if (!b || params.has('clean')) return
    if (r.phase !== 'boss' && !(b.defeated && r.bossDoneT > 0)) return
    const t = S.t
    const def = C.BOSSES[b.chapter] || C.BOSSES[0]
    const gone = b.defeated
    const frac = Math.min(1, b.charge / b.need)
    ctx.save()
    // 上下暗角，聚焦战场
    const vg = ctx.createLinearGradient(0, 0, 0, 170)
    vg.addColorStop(0, 'rgba(16,4,10,0.62)'); vg.addColorStop(1, 'rgba(16,4,10,0)')
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, 170)
    const vg2 = ctx.createLinearGradient(0, H - 200, 0, H)
    vg2.addColorStop(0, 'rgba(16,4,10,0)'); vg2.addColorStop(1, 'rgba(16,4,10,0.62)')
    ctx.fillStyle = vg2; ctx.fillRect(0, H - 200, W, 200)

    // ── 顶部：BOSS 名牌 + 血条 ──
    const px = W / 2 - 292, py = 92, pw = 584, ph = 74
    pill(ctx, px, py, pw, ph, 24, 'rgba(32,10,18,0.82)', gone ? 'rgba(255,224,140,0.85)' : 'rgba(255,120,100,0.78)', 2.5)
    pill(ctx, px + 14, py + 12, 80, 30, 15, gone ? '#2f8a4a' : '#c8283a', null)
    G.txt(ctx, gone ? '击破' : 'BOSS', px + 54, py + 28, { size: 18, color: '#fff6e0', align: 'center', base: 'middle', weight: 900 })
    G.txt(ctx, b.name, px + 106, py + 28, { size: 25, color: '#ffe4d2', weight: 900, base: 'middle', shadow: 'rgba(20,6,8,0.7)' })
    G.txt(ctx, `第 ${b.stage + 1} 关 · ${def.title || ''}`, px + pw - 18, py + 28, { size: 16, color: 'rgba(255,214,196,0.62)', align: 'right', base: 'middle', weight: 700 })
    const bx = px + 22, bw = pw - 44, by = py + 46, bh = 16
    pill(ctx, bx, by, bw, bh, 8, 'rgba(0,0,0,0.55)', 'rgba(255,160,140,0.4)', 1.5)
    const hp = gone ? 0 : 1 - frac
    if (hp > 0.01) {
      const hg = ctx.createLinearGradient(bx, 0, bx + bw, 0)
      hg.addColorStop(0, '#ff8a3c'); hg.addColorStop(0.5, '#ff4a4a'); hg.addColorStop(1, '#c81e3a')
      pill(ctx, bx + 2, by + 2, Math.max(10, (bw - 4) * hp), bh - 4, 6, hg, null)
    }
    G.txt(ctx, gone ? '通关！' : ('剩余 ' + (b.need - b.charge) + ' 击'), bx + bw - 6, by + bh / 2 + 1, { size: 14, color: gone ? '#b8ffc8' : '#ffe6d8', align: 'right', base: 'middle', weight: 800 })

    // ── 底部：蓄力条 + 连点提示 ──
    const fade = gone ? Math.max(0, Math.min(1, r.bossDoneT / 1.6)) : 1
    if (fade > 0.02) {
      ctx.globalAlpha = Math.min(1, fade * 1.4)
      const cy0 = TOUCH_UI ? H - 152 : H - 110
      const cw = 440, cx = W / 2 - cw / 2
      pill(ctx, cx - 10, cy0 - 8, cw + 20, 44, 20, 'rgba(24,14,14,0.8)', 'rgba(255,224,160,0.62)', 2)
      const grd = ctx.createLinearGradient(cx, 0, cx + cw, 0)
      grd.addColorStop(0, '#8fe4ff'); grd.addColorStop(0.55, '#ffe27a'); grd.addColorStop(1, '#ff8a4a')
      pill(ctx, cx, cy0, Math.max(16, cw * frac), 28, 14, grd, null)
      ctx.strokeStyle = 'rgba(40,20,10,0.35)'
      ctx.lineWidth = 2
      for (let k = 1; k < b.need; k++) {
        const lx = cx + (cw * k) / b.need
        ctx.beginPath(); ctx.moveTo(lx, cy0 + 4); ctx.lineTo(lx, cy0 + 24); ctx.stroke()
      }
      G.txt(ctx, '蓄力 ' + b.charge + '/' + b.need, cx + cw / 2, cy0 + 15, { size: 18, color: '#3a1a08', align: 'center', base: 'middle', weight: 900 })
      if (!gone) {
        const sc = 1 + 0.05 * Math.sin(t * 12)
        ctx.save()
        ctx.translate(W / 2, cy0 - 38)
        ctx.scale(sc, sc)
        const prompt = TOUCH_UI ? '连点 画面 / 跳跃键 蓄力！' : '连点 空格 / ↑ / 点击画面 蓄力！'
        G.txt(ctx, prompt, 0, 0, { size: 30, color: '#fff3d6', align: 'center', base: 'middle', weight: 900, stroke: 'rgba(70,24,8,0.95)', strokeW: 9, shadow: 'rgba(20,8,6,0.6)' })
        ctx.restore()
      }
    }
    ctx.restore()
  }

  function drawChapterBanner(ctx, b) {
    const k = b.t / b.dur
    let a = 1, xoff = 0
    if (k < 0.16) { a = k / 0.16; xoff = (1 - a) * -60 }
    else if (k > 0.8) { a = (1 - k) / 0.2; xoff = (1 - a) * 60 }
    ctx.save()
    ctx.globalAlpha = Math.max(0, Math.min(1, a))
    ctx.translate(xoff, 0)
    const y = 166
    // 飘带底
    const g = ctx.createLinearGradient(W / 2 - 280, 0, W / 2 + 280, 0)
    g.addColorStop(0, 'rgba(30,14,14,0)'); g.addColorStop(0.2, 'rgba(30,14,14,0.78)'); g.addColorStop(0.8, 'rgba(30,14,14,0.78)'); g.addColorStop(1, 'rgba(30,14,14,0)')
    ctx.fillStyle = g
    ctx.fillRect(W / 2 - 300, y - 44, 600, 92)
    ctx.fillStyle = 'rgba(255,214,130,0.55)'
    ctx.fillRect(W / 2 - 220, y - 44, 440, 2)
    ctx.fillRect(W / 2 - 220, y + 46, 440, 2)
    G.txt(ctx, b.title, W / 2, y - 4, { size: 40, color: '#ffe27a', align: 'center', weight: 900, stroke: 'rgba(60,22,8,0.95)', strokeW: 8, shadow: 'rgba(20,8,6,0.5)' })
    G.txt(ctx, b.sub, W / 2, y + 30, { size: 20, color: '#fff3d6', align: 'center', weight: 700, shadow: 'rgba(20,8,6,0.6)' })
    ctx.restore()
  }
  function drawHintToast(ctx, h, t) {
    const k = h.t / h.dur
    let a = 1
    if (k < 0.1) a = k / 0.1
    else if (k > 0.85) a = (1 - k) / 0.15
    ctx.save()
    ctx.globalAlpha = Math.max(0, Math.min(1, a))
    const tw = G.textW(ctx, h.text, 22, 800) + 104
    const x = W / 2 - tw / 2, y = 86 + Math.sin(t * 3) * 3
    pill(ctx, x, y, tw, 52, 26, 'rgba(255,236,190,0.95)', '#e8523a', 3)
    // 图标小圆底
    ctx.fillStyle = '#e8523a'
    ctx.beginPath(); ctx.arc(x + 34, y + 26, 19, 0, 7); ctx.fill()
    G.icon(ctx, h.icon === 'combo' ? 'combo' : h.icon, x + 34, y + 26, 24, '#fff6df')
    G.txt(ctx, h.text, x + 64, y + 27, { size: 22, color: '#4a1f10', base: 'middle', weight: 800 })
    ctx.restore()
  }
  function drawTouchButtons(ctx, r) {
    const b = btnRects()
    const active = r.sliding
    // 跳跃
    reg('btnJump', b.jump.x, b.jump.y, b.jump.w, b.jump.h)
    ctx.save()
    ctx.globalAlpha = 0.9
    const gj = ctx.createRadialGradient(b.jump.cx, b.jump.cy - 14, 8, b.jump.cx, b.jump.cy, b.jump.r)
    gj.addColorStop(0, 'rgba(255,226,150,0.42)'); gj.addColorStop(1, 'rgba(255,170,70,0.26)')
    ctx.fillStyle = gj
    ctx.beginPath(); ctx.arc(b.jump.cx, b.jump.cy, b.jump.r, 0, 7); ctx.fill()
    ctx.strokeStyle = 'rgba(255,238,200,0.8)'; ctx.lineWidth = 3
    ctx.beginPath(); ctx.arc(b.jump.cx, b.jump.cy, b.jump.r - 2, 0, 7); ctx.stroke()
    G.icon(ctx, 'jump', b.jump.cx, b.jump.cy - 12, 44, '#fff6df')
    G.txt(ctx, '跳跃', b.jump.cx, b.jump.cy + 34, { size: 22, color: '#fff6df', align: 'center', base: 'middle', weight: 800, shadow: 'rgba(40,18,8,0.7)' })
    // 滑铲
    reg('btnSlide', b.slide.x, b.slide.y, b.slide.w, b.slide.h)
    const gs = ctx.createRadialGradient(b.slide.cx, b.slide.cy - 12, 8, b.slide.cx, b.slide.cy, b.slide.r)
    gs.addColorStop(0, active ? 'rgba(255,230,160,0.55)' : 'rgba(160,225,255,0.38)'); gs.addColorStop(1, 'rgba(80,160,230,0.24)')
    ctx.fillStyle = gs
    ctx.beginPath(); ctx.arc(b.slide.cx, b.slide.cy, b.slide.r, 0, 7); ctx.fill()
    ctx.strokeStyle = active ? 'rgba(255,240,190,0.95)' : 'rgba(210,240,255,0.78)'; ctx.lineWidth = 3
    ctx.beginPath(); ctx.arc(b.slide.cx, b.slide.cy, b.slide.r - 2, 0, 7); ctx.stroke()
    G.icon(ctx, 'slide', b.slide.cx, b.slide.cy - 10, 38, '#f4fbff')
    G.txt(ctx, '滑铲', b.slide.cx, b.slide.cy + 30, { size: 20, color: '#f4fbff', align: 'center', base: 'middle', weight: 800, shadow: 'rgba(10,24,40,0.7)' })
    ctx.restore()
  }
  function drawDebug(ctx) {
    const r = S.run, v = S.view
    ctx.save()
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillRect(W - 290, H - 150, 280, 140)
    const lines = [
      `fps ${perf.fps.toFixed(0)}  dt p95 ${(perf.p95 || 16.7).toFixed(1)}ms`,
      `seed ${r.seed}  phase ${r.phase}  t ${v.time.toFixed(1)}`,
      `x ${r.x.toFixed(0)}  y ${r.y.toFixed(1)}  vy ${r.vy.toFixed(0)}  sp ${r.speed.toFixed(0)}`,
      `grid ${r.obstacles.length} obs ${r.pickups.length} pk  fx ${v.particles.length}`,
      `energy ${r.energy.toFixed(0)} magnet ${r.magnetT.toFixed(1)} shield ${r.shieldOn ? r.shieldT.toFixed(1) : '-'}`,
      `audio ${audio.ctxState} voices ${audio.activeVoices || 0}`
    ]
    lines.forEach((l, i) => G.txt(ctx, l, W - 282, H - 128 + i * 20, { size: 15, color: '#d8ffe0', weight: 600 }))
    ctx.restore()
  }

  // ───────────────────────── 绘制：暂停 / 结算 / 模态 ─────────────────────────
  function drawPause() {
    // 背景定格：画冻结的玩法画面
    drawPlayFrameStatic()
    ctx.fillStyle = 'rgba(16,8,18,0.62)'
    ctx.fillRect(0, 0, W, H)
    const px = W / 2 - 270, py = 120, pw = 540, ph = 500
    panelBg(ctx, px, py, pw, ph, 34)
    G.txt(ctx, '暂停一下', W / 2, py + 68, { size: 42, color: '#ffe27a', align: 'center', weight: 900, stroke: 'rgba(60,22,8,0.9)', strokeW: 7 })
    const r = S.run
    G.txt(ctx, `当前得分 ${Math.floor(r.scoreF)} · 距离 ${Math.floor(r.distM)} m · 第${r.chapter + 1}章`, W / 2, py + 108, { size: 19, color: 'rgba(255,236,205,0.85)', align: 'center' })
    drawButton(ctx, 'resume', W / 2 - 170, py + 138, 340, 70, '继续奔跑', 'primary', { size: 30, icon: 'play' })
    drawButton(ctx, 'restart', W / 2 - 170, py + 226, 164, 58, '重新开始', 'secondary', { size: 22, icon: 'restart' })
    drawButton(ctx, 'pHome', W / 2 + 6, py + 226, 164, 58, '返回首页', 'secondary', { size: 22, icon: 'home' })
    drawButton(ctx, 'pHowto', W / 2 - 170, py + 298, 164, 54, '玩法说明', 'ghost', { size: 21, icon: 'jump' })
    drawButton(ctx, 'pSettings', W / 2 + 6, py + 298, 164, 54, '声音设置', 'ghost', { size: 21, icon: 'gear' })
    G.txt(ctx, '按 P / Esc 继续', W / 2, py + ph - 26, { size: 17, color: 'rgba(255,236,205,0.65)', align: 'center' })
  }

  function drawResult() {
    const m = S.meta, v = S.view
    // 定格场景
    drawPlayFrameStatic()
    ctx.fillStyle = 'rgba(16,8,18,0.66)'
    ctx.fillRect(0, 0, W, H)
    const t = m.resultT
    const px = W / 2 - 470, py = 62, pw = 940, ph = 596
    const slide = Math.max(0, 1 - t / 0.28)
    ctx.save()
    ctx.translate(0, slide * 40)
    ctx.globalAlpha = Math.min(1, 0.35 + t / 0.2)
    panelBg(ctx, px, py, pw, ph, 36)
    ctx.restore()
    const sc = Math.min(1, t / 0.25)
    ctx.save()
    ctx.globalAlpha = Math.min(1, t / 0.2)
    ctx.translate(0, slide * 40)
    // 顶部标题
    const ribbon = m.newRecord ? '新纪录！' : m.score >= data.best ? '追平最高分！' : '本局结算'
    pill(ctx, W / 2 - 128, py - 22, 256, 48, 24, '#e8523a', 'rgba(255,226,170,0.9)', 3)
    G.txt(ctx, ribbon, W / 2, py + 4, { size: 26, color: '#fff6df', align: 'center', base: 'middle', weight: 900 })

    // 左列：角色反应
    const lx = px + 150, ly = py + 250
    if (m.newRecord) {
      const imL = G.IMG['hero-laugh']
      if (imL) {
        const fr = Math.floor(t * 14) % 8
        ctx.save()
        ctx.translate(lx, ly - 20 + Math.sin(t * 5) * 6)
        ctx.rotate(Math.sin(t * 5) * 0.05)
        ctx.scale(1.05, 1.05)
        ctx.drawImage(imL, fr * 192, 0, 192, 208, -96, -104, 192, 208)
        ctx.restore()
      }
      G.txt(ctx, '奶龙笑开了花！', lx, ly + 118, { size: 24, color: '#ffe27a', align: 'center', weight: 800 })
    } else {
      const imB = G.IMG['boss-laugh']
      if (imB) {
        ctx.save()
        ctx.translate(lx, ly - 10 + Math.sin(t * 4) * 5)
        ctx.scale(1, 1)
        ctx.drawImage(imB, -112, -112, 224, 224)
        ctx.restore()
      }
      G.txt(ctx, '魔王正在偷笑…', lx, ly + 118, { size: 24, color: '#ffb9a8', align: 'center', weight: 800 })
      G.txt(ctx, `距离最佳还差 ${Math.max(0, data.best - m.score)} 分`, lx, ly + 150, { size: 18, color: 'rgba(255,236,205,0.8)', align: 'center', weight: 600 })
    }

    // 右列：大分数
    const rx = px + 560
    G.txt(ctx, '得分', rx, py + 92, { size: 20, color: 'rgba(255,233,196,0.72)', align: 'center' })
    const shown = Math.floor(m.score * Math.min(1, Math.max(0, (t - 0.12) / 0.55)))
    G.txt(ctx, String(shown), rx, py + 170, { size: 86, color: '#ffe27a', align: 'center', weight: 900, stroke: 'rgba(60,22,8,0.95)', strokeW: 12, shadow: 'rgba(20,8,6,0.5)' })
    G.txt(ctx, `历史最高 ${Math.max(data.best, m.score)} · 累计积分 ${data.totalScore}`, rx, py + 204, { size: 18, color: 'rgba(255,236,205,0.8)', align: 'center' })

    // 数据五格：本局排名 / 距离 / 奶糖 / 最高连收 / 到达
    const stats = [
      { k: '本局排名', v: m.rank ? '第' + m.rank + '名' : '—' },
      { k: '距离', v: m.dist + ' m' },
      { k: '奶糖', v: '+' + m.runCoins },
      { k: '最高连收', v: '×' + m.maxCombo },
      { k: '到达', v: `第${m.chapter + 1}章` + (m.loop > 0 ? `·${m.loop + 1}轮` : '') }
    ]
    const sw = 94, gap = 9
    const sx0 = rx - (sw * 5 + gap * 4) / 2
    stats.forEach((s, i) => {
      const x = sx0 + i * (sw + gap)
      const isRank = i === 0
      pill(ctx, x, py + 232, sw, 82, 18, isRank ? 'rgba(255,180,60,0.16)' : 'rgba(0,0,0,0.28)', isRank ? 'rgba(255,214,130,0.6)' : 'rgba(255,224,160,0.26)', 1.5)
      const fs = s.v.length >= 7 ? 16 : s.v.length >= 6 ? 18 : isRank ? 25 : 23
      G.txt(ctx, s.v, x + sw / 2, py + 270, { size: fs, color: isRank ? '#ffe27a' : '#fff6e0', align: 'center', weight: 800 })
      G.txt(ctx, s.k, x + sw / 2, py + 298, { size: 14, color: 'rgba(255,233,196,0.68)', align: 'center' })
    })

    // 失败原因与提示
    if (m.cause) {
      const def = OB[m.cause.type] || {}
      pill(ctx, rx - 252, py + 334, 504, 62, 20, 'rgba(120,30,24,0.5)', 'rgba(255,150,120,0.55)', 2)
      G.txt(ctx, m.cause.pushed ? `被「${m.cause.name}」顶出了画面` : `撞上了「${m.cause.name}」`, rx - 230, py + 360, { size: 22, color: '#ffd0c2', weight: 800 })
      G.txt(ctx, '技巧：' + (m.cause.tip || def.tip || ''), rx - 230, py + 385, { size: 18, color: 'rgba(255,240,220,0.92)', weight: 600 })
    }

    // 按钮
    const by = py + 424
    drawButton(ctx, 'retry', rx - 252, by, 250, 74, '再来一次', 'primary', { size: 30, icon: 'restart' })
    const canRevive = !m.revived && data.totalCoins >= RULES.reviveCost
    if (canRevive) {
      drawButton(ctx, 'revive', rx + 12, by, 240, 74, '奶糖复活', 'secondary', { size: 26, icon: 'laugh', sub: `花 ${RULES.reviveCost} 奶糖 · 库存 ${data.totalCoins}` })
    } else {
      ctx.save()
      ctx.globalAlpha = 0.65
      drawButton(ctx, 'revive', rx + 12, by, 240, 74, '奶糖复活', 'secondary', { size: 26, icon: 'laugh', disabled: true, sub: m.revived ? '本局已用过复活' : `奶糖不足（还差 ${RULES.reviveCost - data.totalCoins}）` })
      ctx.restore()
    }
    drawButton(ctx, 'rHome', rx - 252, by + 88, 504, 50, '返回首页', 'ghost', { size: 22, icon: 'home' })
    ctx.restore()
    // 键盘提示（放左下角空位，避免压住按钮）
    if (t > 0.4) G.txt(ctx, '按 空格 / 回车 立刻再来一局', px + 152, py + ph - 34, { size: 17, color: 'rgba(255,236,205,0.74)', align: 'center' })
  }

  // 静态重绘一帧玩法世界（暂停 / 结算的底图，不推进规则）
  function drawPlayFrameStatic() {
    if (!S.run) return
    const v = S.view
    ctx.save()
    drawSceneWorld(false)
    drawFX()
    ctx.restore()
    // 简单的暗角
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, H * 0.9)
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(10,4,14,0.5)')
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  }

  // ───────────────────────── 绘制：说明 / 设置 模态 ─────────────────────────
  function drawModalBackdrop() {
    ctx.fillStyle = 'rgba(12,6,16,0.7)'
    ctx.fillRect(0, 0, W, H)
  }
  function drawHowto() {
    drawModalBackdrop()
    const mr = modalRect()
    panelBg(ctx, mr.x, mr.y, mr.w, mr.h, 34)
    G.txt(ctx, '怎么玩', W / 2, mr.y + 52, { size: 36, color: '#ffe27a', align: 'center', weight: 900, stroke: 'rgba(60,22,8,0.9)', strokeW: 7 })
    iconButton(ctx, 'modalCloseX', mr.x + mr.w - 66, mr.y + 16, 46, 'close')
    const rows = [
      { icon: 'jump', col: '#ffd76a', title: '跳跃 / 二段跳', desc: ['空格、↑、鼠标左键或点画面；空中再按一次二段跳（两段动作一致，不转圈）。'] },
      { icon: 'slide', col: '#8fe4ff', title: '滑铲：按住一直滑，松开立即起身', desc: ['按住 ↓ / S / 鼠标右键 / 向下滑动（不限时）：按住 ↓ 从落闸下面钻过去；松开立刻起身。', '空中按住会稍微加速下降，落地直接接滑铲；空中一松开就取消下砸。'] },
      { icon: 'stomp', col: '#ffb35c', title: '小怪可踩 · 正面碰到直接出局', desc: ['从上方落下踩中小怪：踩扁并弹起（+15 分、回能量），还能再二段跳一次；正面撞上小怪或木箱直接结束。', '落闸不秒死：被挡住会一直后退，按住滑铲即可脱身；被顶出画面才结束，脱身后自动跑回原位。'] },
      { icon: 'boost', col: '#8ff2ff', title: '加速带 · 里程宝箱 · 道具', desc: [`踩上发光加速带冲刺 ${RULES.boostTime} 秒：速度 ×${RULES.boostMul}，撞碎沿途障碍 +${RULES.boostSmashScore} 分。`, `里程宝箱 +${RULES.chestCoins} 奶糖并开启奖励时间（得分 ×${RULES.rewardScoreMul} + 奶糖雨）；磁铁 8 秒吸糖、护盾挡一次撞击。`] },
      { icon: 'laugh', col: '#ff8a8a', title: '超级大笑', desc: ['奶糖攒满能量自动触发：5 秒无敌、撞碎障碍 +20、得分翻倍、速度提升；连收每满 20 份额外回 6 能量。'] },
      { icon: 'laugh', col: '#ffb35c', title: '守关 BOSS · 无限模式与排行', desc: [`每跑满 ${RULES.bossEveryM} 米，右侧出现守关 BOSS：角色停下，连点空格 / 点击画面蓄力，打满即击败并进入下一关。`, '每局障碍随机生成、越跑越快（基础速度封顶 1050）；结算计入本地排行榜前 10。'] }
    ]
    rows.forEach((r, i) => {
      const y = mr.y + 72 + i * 76
      pill(ctx, mr.x + 44, y, 54, 54, 16, 'rgba(0,0,0,0.3)', 'rgba(255,224,160,0.3)', 1.5)
      G.icon(ctx, r.icon, mr.x + 71, y + 27, 30, r.col)
      G.txt(ctx, r.title, mr.x + 114, y + 19, { size: 22, color: '#fff1d0', weight: 800 })
      r.desc.forEach((ln, k) => G.txt(ctx, ln, mr.x + 114, y + 43 + k * 20, { size: 16.5, color: 'rgba(255,238,214,0.86)', weight: 500 }))
    })
    const canRevive = data.totalCoins >= RULES.reviveCost
    G.txt(ctx, `无限模式：随机地图、越跑越快；每局可花 ${RULES.reviveCost} 奶糖复活一次${canRevive ? '' : '（奶糖不足）'}，结算计入排行榜。`, W / 2, mr.y + mr.h - 74, { size: 15, color: 'rgba(255,228,208,0.8)', align: 'center', weight: 600 })
    drawButton(ctx, 'modalClose', W / 2 - 130, mr.y + mr.h - 62, 260, 50, '知道了', 'primary', { size: 25 })
  }
  function drawSettings() {
    drawModalBackdrop()
    const mr = modalRect()
    panelBg(ctx, mr.x, mr.y, mr.w, mr.h, 34)
    G.txt(ctx, '设置', W / 2, mr.y + 60, { size: 38, color: '#ffe27a', align: 'center', weight: 900, stroke: 'rgba(60,22,8,0.9)', strokeW: 7 })
    iconButton(ctx, 'modalCloseX', mr.x + mr.w - 66, mr.y + 20, 46, 'close')
    G.txt(ctx, '音量（滑条直接调节对应总线）', mr.x + 60, mr.y + 100, { size: 18, color: 'rgba(255,233,196,0.7)' })
    const labels = { master: '总音量', bgm: '音乐 BGM', sfx: '音效 SFX', vo: '语音 VO' }
    ;['master', 'bgm', 'sfx', 'vo'].forEach((key, i) => {
      const sr = sliderValueRect(key)
      drawSlider(ctx, key, labels[key], sr.x, sr.y, sr.w)
    })
    // 开关
    drawToggle(ctx, 'reduceMotion', '减少动态', mr.x + 70, mr.y + 404, data.reduceMotion, '关闭装饰粒子、镜头晃动和彩带，保留判定反馈')
    G.txt(ctx, '静音：游戏中按 M 或点右上角喇叭', mr.x + mr.w - 70, mr.y + 410, { size: 18, color: 'rgba(255,233,196,0.72)', align: 'right' })
    G.txt(ctx, '设置会自动保存；首次点击画面后才会出声（浏览器自动播放策略）', W / 2, mr.y + mr.h - 62, { size: 16, color: 'rgba(255,233,196,0.55)', align: 'center' })
  }

  function fmtDate(ts) {
    const d = new Date(ts)
    const p = (n) => String(n).padStart(2, '0')
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
  }
  function drawBoard() {
    drawModalBackdrop()
    const mr = modalRect()
    panelBg(ctx, mr.x, mr.y, mr.w, mr.h, 34)
    G.txt(ctx, '排行榜 · 最佳纪录', W / 2, mr.y + 58, { size: 38, color: '#ffe27a', align: 'center', weight: 900, stroke: 'rgba(60,22,8,0.9)', strokeW: 7 })
    iconButton(ctx, 'modalCloseX', mr.x + mr.w - 66, mr.y + 20, 46, 'close')
    G.txt(ctx, `本地前 10 名 · 共奔跑 ${data.runs} 局`, W / 2, mr.y + 88, { size: 18, color: 'rgba(255,233,196,0.72)', align: 'center' })
    // 表头
    const cols = { rank: mr.x + 62, score: mr.x + 310, dist: mr.x + 440, chap: mr.x + 560, coins: mr.x + 676, date: mr.x + 790 }
    const hy = mr.y + 128
    ctx.save()
    pill(ctx, mr.x + 34, hy - 22, mr.w - 68, 32, 12, 'rgba(0,0,0,0.26)', null)
    ctx.restore()
    G.txt(ctx, '排名', cols.rank, hy - 1, { size: 17, color: '#ffd76a', align: 'center', weight: 800, base: 'middle' })
    G.txt(ctx, '得分', cols.score, hy - 1, { size: 17, color: '#ffd76a', align: 'right', weight: 800, base: 'middle' })
    G.txt(ctx, '距离', cols.dist, hy - 1, { size: 17, color: '#ffd76a', align: 'right', weight: 800, base: 'middle' })
    G.txt(ctx, '到达章节', cols.chap, hy - 1, { size: 17, color: '#ffd76a', align: 'center', weight: 800, base: 'middle' })
    G.txt(ctx, '奶糖', cols.coins, hy - 1, { size: 17, color: '#ffd76a', align: 'right', weight: 800, base: 'middle' })
    G.txt(ctx, '日期', cols.date, hy - 1, { size: 17, color: '#ffd76a', align: 'center', weight: 800, base: 'middle' })
    // 行
    const rows = data.board || []
    if (!rows.length) {
      G.txt(ctx, '还没有记录，先去跑一局吧！', W / 2, mr.y + 280, { size: 24, color: 'rgba(255,236,205,0.8)', align: 'center', weight: 600 })
    }
    const bestEntryId = S.meta && S.meta.entryId
    rows.forEach((e, i) => {
      const y = hy + 40 + i * 36
      const isMe = bestEntryId && e.id === bestEntryId
      const medal = i === 0 ? '#ffd76a' : i === 1 ? '#dfe7f5' : i === 2 ? '#ffb07a' : 'rgba(255,236,205,0.82)'
      ctx.save()
      if (isMe) { pill(ctx, mr.x + 34, y - 15, mr.w - 68, 32, 10, 'rgba(255,180,60,0.20)', 'rgba(255,214,130,0.6)', 1.5) }
      else if (i % 2 === 0) pill(ctx, mr.x + 34, y - 15, mr.w - 68, 32, 10, 'rgba(255,255,255,0.035)', null)
      ctx.restore()
      // 排名徽章
      if (i < 3) {
        ctx.fillStyle = medal
        ctx.beginPath(); ctx.arc(cols.rank, y, 13, 0, 7); ctx.fill()
        G.txt(ctx, String(i + 1), cols.rank, y + 1, { size: 17, color: '#4a2208', align: 'center', base: 'middle', weight: 900 })
      } else {
        G.txt(ctx, String(i + 1), cols.rank, y + 1, { size: 19, color: medal, align: 'center', base: 'middle', weight: 800 })
      }
      G.txt(ctx, String(e.score), cols.score, y + 1, { size: 21, color: isMe ? '#ffe27a' : '#fff6e0', align: 'right', base: 'middle', weight: 800 })
      G.txt(ctx, e.dist + ' m', cols.dist, y + 1, { size: 18, color: 'rgba(255,236,205,0.9)', align: 'right', base: 'middle', weight: 600 })
      G.txt(ctx, `第${(e.chapter || 0) + 1}章` + (e.loop > 0 ? `·${e.loop + 1}轮` : ''), cols.chap, y + 1, { size: 17, color: 'rgba(255,236,205,0.9)', align: 'center', base: 'middle', weight: 600 })
      G.txt(ctx, '+' + (e.coins || 0), cols.coins, y + 1, { size: 18, color: '#ffd76a', align: 'right', base: 'middle', weight: 700 })
      G.txt(ctx, fmtDate(e.date), cols.date, y + 1, { size: 16, color: 'rgba(255,236,205,0.68)', align: 'center', base: 'middle', weight: 600 })
    })
    // 汇总：最佳纪录 + 累计
    const sy = mr.y + mr.h - 128
    ctx.save()
    pill(ctx, mr.x + 40, sy, mr.w - 80, 56, 18, 'rgba(0,0,0,0.28)', 'rgba(255,224,160,0.28)', 1.5)
    pill(ctx, mr.x + 40, sy + 62, mr.w - 80, 44, 16, 'rgba(0,0,0,0.2)', 'rgba(255,224,160,0.2)', 1.5)
    ctx.restore()
    G.txt(ctx, `最佳纪录：最高分 ${data.best} · 最远 ${data.bestDist} m · 最高连收 ${data.maxComboBest}`, W / 2, sy + 29, { size: 19, color: '#ffe9c4', align: 'center', base: 'middle', weight: 700 })
    G.txt(ctx, `累计：积分 ${data.totalScore} · 奔跑 ${data.runs} 局 · 总里程 ${Math.round(data.totalDist)} m · 大笑 ${data.totalLaughs} 次 · 宝箱 ${data.chestTotal} 个`, W / 2, sy + 84, { size: 17, color: 'rgba(255,236,205,0.82)', align: 'center', base: 'middle', weight: 600 })
  }
  function drawMissions() {
    drawModalBackdrop()
    const mr = modalRect()
    panelBg(ctx, mr.x, mr.y, mr.w, mr.h, 34)
    const items = ensureMissions()
    const doneN = items.filter((it) => it.prog >= it.target).length
    G.txt(ctx, '每日任务', W / 2, mr.y + 58, { size: 38, color: '#ffe27a', align: 'center', weight: 900, stroke: 'rgba(60,22,8,0.9)', strokeW: 7 })
    iconButton(ctx, 'modalCloseX', mr.x + mr.w - 66, mr.y + 20, 46, 'close')
    G.txt(ctx, `${data.missions.date} · 已完成 ${doneN}/${items.length} · 奖励为奶糖（自动入账，可用于复活）`, W / 2, mr.y + 90, { size: 17, color: 'rgba(255,233,196,0.75)', align: 'center' })
    items.forEach((it, i) => {
      const y = mr.y + 118 + i * 118
      const x = mr.x + 44, w = mr.w - 88, h = 102
      const done = it.prog >= it.target
      ctx.save()
      pill(ctx, x, y, w, h, 24, done ? 'rgba(70,44,14,0.55)' : 'rgba(0,0,0,0.26)', done ? 'rgba(255,224,140,0.7)' : 'rgba(255,224,160,0.26)', 2)
      ctx.restore()
      // 礼盒图标
      pill(ctx, x + 18, y + 19, 64, 64, 20, done ? 'rgba(255,180,60,0.28)' : 'rgba(0,0,0,0.3)', 'rgba(255,224,160,0.35)', 1.5)
      G.icon(ctx, 'gift', x + 50, y + 51, 34, done ? '#ffe27a' : '#ffd0a8')
      G.txt(ctx, it.name, x + 100, y + 36, { size: 26, color: '#fff1d0', weight: 800 })
      // 进度条
      const bx = x + 100, bw = 330, by = y + 62
      pill(ctx, bx, by, bw, 14, 7, 'rgba(0,0,0,0.48)', 'rgba(255,224,160,0.28)', 1.5)
      const frac = Math.max(0.02, Math.min(1, it.prog / it.target))
      const g = ctx.createLinearGradient(bx, 0, bx + bw, 0)
      g.addColorStop(0, done ? '#ffd35a' : '#ff9d3c'); g.addColorStop(1, done ? '#fff1a8' : '#ffe27a')
      pill(ctx, bx, by, bw * frac, 14, 7, g, null)
      G.txt(ctx, `${it.prog} / ${it.target}`, bx + bw + 14, y + 70, { size: 18, color: done ? '#ffe27a' : 'rgba(255,236,205,0.85)', base: 'middle', weight: 700 })
      // 奖励
      G.txt(ctx, `奖励 +${it.reward} 奶糖`, x + 100, y + 95 - 2, { size: 15, color: 'rgba(255,233,196,0.66)', weight: 600 })
      // 状态按钮
      const btnX = x + w - 178, btnY = y + 27, btnW = 154, btnH = 50
      if (it.claimed) {
        pill(ctx, btnX, btnY, btnW, btnH, 25, 'rgba(0,0,0,0.3)', 'rgba(255,224,160,0.3)', 2)
        G.txt(ctx, '已领取', btnX + btnW / 2, btnY + btnH / 2 + 1, { size: 21, color: 'rgba(255,236,205,0.55)', align: 'center', base: 'middle', weight: 700 })
      } else if (done) {
        drawButton(ctx, 'claim:' + it.id, btnX, btnY, btnW, btnH, `领取 +${it.reward}`, 'primary', { size: 22 })
      } else {
        pill(ctx, btnX, btnY, btnW, btnH, 25, 'rgba(0,0,0,0.3)', 'rgba(255,224,160,0.28)', 2)
        G.txt(ctx, '未完成', btnX + btnW / 2, btnY + btnH / 2 + 1, { size: 21, color: 'rgba(255,236,205,0.62)', align: 'center', base: 'middle', weight: 700 })
      }
    })
    drawButton(ctx, 'modalClose', W / 2 - 110, mr.y + mr.h - 66, 220, 48, '关闭', 'secondary', { size: 22 })
  }

  // ───────────────────────── 绘制：主入口 ─────────────────────────
  function draw() {
    hotNext = []
    ctx.clearRect(0, 0, W, H)
    if (S.scene === 'loading') { drawLoading(); hot = hotNext; return }
    if (S.scene === 'home') {
      drawHome()
    } else if (S.scene === 'play') {
      const v = S.view
      // 镜头震动
      let shx = 0, shy = 0
      if (v.shake > 0 && !data.reduceMotion) { shx = (Math.random() - 0.5) * v.shake; shy = (Math.random() - 0.5) * v.shake * 0.7 }
      ctx.save()
      ctx.translate(shx, shy)
      drawSceneWorld(true)
      drawFX()
      ctx.restore()
      // 大笑 / 受击 / 闪屏染色
      if (S.run.laughT > 0) {
        const k = Math.min(1, S.run.laughT / 0.6) * 0.5 + (v.laughFlash || 0) * 0.5
        const g = ctx.createRadialGradient(heroSX(S.run), 560, 120, W / 2, H / 2, W * 0.72)
        g.addColorStop(0, 'rgba(255,210,110,0)')
        g.addColorStop(0.55, `rgba(255,170,70,${0.10 * k})`)
        g.addColorStop(1, `rgba(255,120,50,${0.30 * k})`)
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
      }
      if (S.run.rewardT > 0) {
        const k = Math.min(1, S.run.rewardT / 0.5) * 0.85
        const g = ctx.createRadialGradient(heroSX(S.run), 560, 160, W / 2, H / 2, W * 0.72)
        g.addColorStop(0, 'rgba(255,220,130,0)')
        g.addColorStop(0.6, `rgba(255,200,90,${0.06 * k})`)
        g.addColorStop(1, `rgba(255,170,60,${0.20 * k})`)
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
      }
      // 快被顶出画面：左侧红色危险渐晕
      if (S.run.phase === 'run' && S.run.push > 120) {
        const k = Math.min(1, (S.run.push - 120) / Math.max(120, HERO_X - 60)) * (0.65 + 0.35 * Math.sin(S.t * 14))
        const g = ctx.createLinearGradient(0, 0, 260, 0)
        g.addColorStop(0, `rgba(220,40,30,${0.5 * k})`)
        g.addColorStop(1, 'rgba(220,40,30,0)')
        ctx.fillStyle = g; ctx.fillRect(0, 0, 260, H)
      }
      if (v.flashT > 0) {
        ctx.fillStyle = `rgba(${v.flashCol},${(v.flashT / 0.26) * 0.34})`
        ctx.fillRect(0, 0, W, H)
      }
      drawHUD()
      drawBossUI()
    } else if (S.scene === 'paused') {
      // 暂停时若正在暂停界面，直接静态画玩法帧 + 面板
      ctx.save()
      drawSceneWorld(false)
      drawFX()
      ctx.restore()
      drawBossUI()
      drawPause()
    } else if (S.scene === 'result') {
      drawResult()
    }
    // 模态框（在任意场景上叠）
    if (S.modal === 'howto') drawHowto()
    else if (S.modal === 'settings') drawSettings()
    else if (S.modal === 'board') drawBoard()
    else if (S.modal === 'missions') drawMissions()
    // 全局轻提示（任务奖励到账等）
    if (S.flash && S.flash.t > 0) {
      const a = Math.min(1, S.flash.t / 0.35)
      ctx.save()
      ctx.globalAlpha = a
      const tw = G.textW(ctx, S.flash.text, 22, 800) + 80
      const fy = 60 - Math.sin(Math.min(1, (2.2 - S.flash.t) / 0.25) * Math.PI * 0.5) * 0
      pill(ctx, W / 2 - tw / 2, fy, tw, 48, 24, 'rgba(255,238,196,0.96)', '#e8523a', 3)
      G.txt(ctx, S.flash.text, W / 2, fy + 25, { size: 22, color: '#4a1f10', align: 'center', base: 'middle', weight: 800 })
      ctx.restore()
    }
    hot = hotNext
  }

  // ───────────────────────── 主循环 ─────────────────────────
  let lastTs = 0
  let fpsAcc = 0, fpsFrames = 0, fpsT = 0
  function frame(ts) {
    requestAnimationFrame(frame)
    const now = ts / 1000
    let dt = lastTs ? now - lastTs : 1 / 60
    lastTs = now
    if (dt > 0.1) dt = 0.1
    if (dt < 0.002) dt = 0.002
    // 性能采样（仅统计真实帧间隔）
    perf.frames++
    perf.total += dt
    perf.dts.push(dt * 1000)
    if (perf.dts.length > 360) perf.dts.shift()
    fpsAcc += dt; fpsFrames++
    if (fpsAcc >= 0.5) {
      perf.fps = fpsFrames / fpsAcc
      const s = perf.dts.slice().sort((a, b) => a - b)
      perf.p50 = s[(s.length * 0.5) | 0] || 16.7
      perf.p95 = s[(s.length * 0.95) | 0] || 16.7
      perf.worst = s[s.length - 1] || 16.7
      fpsAcc = 0; fpsFrames = 0
    }
    try {
      if (S.flash) { S.flash.t -= dt; if (S.flash.t <= 0) S.flash = null }
      if (S.scene === 'play') {
        if (!S.modal) updatePlay(dt)
        else { S.t += dt; updateParticles(dt * 0.2) }
      } else if (S.scene === 'home' || S.scene === 'result') {
        updateMenuScene(dt)
        if (S.scene === 'home' && S.view) { /* home 用 S.t 驱动动画 */ }
      } else if (S.scene === 'paused') {
        S.t += dt
      }
      draw()
    } catch (err) {
      console.error('[奶龙酷跑] frame error', err)
    }
  }

  // ───────────────────────── 启动 ─────────────────────────
  S.scene = 'loading'
  S.load = 0
  requestAnimationFrame(frame)

  const bootStart = performance.now()
  G.loadAll((p) => { S.load = 0.05 + p * 0.6 })
    .then((res) => {
      if (res && res.failed && res.failed.length) S.loadFailed = res.failed
      G.build(CH)
      S.load = 0.7
      return audio.load()
    })
    .then(() => {
      S.load = 1
      // 章节氛围与音乐初始状态
      audio.setMuted(data.audio.muted)
      audio.setState('menu')
      homeViewInit()
      S.view.time = 0
      S.scene = 'home'
      S.bootMs = Math.round(performance.now() - bootStart)
      if (params.has('scene') && params.get('scene') === 'play') startRun()
      if (params.has('howto')) openModal('howto')
      if (params.has('settings')) openModal('settings')
    })
    .catch((e) => {
      console.error('[奶龙酷跑] boot error', e)
      S.loadFailed.push(String(e && e.message ? e.message : e))
      S.scene = 'home'
      homeViewInit()
    })

  // 调试 / 自动化接口
  window.__NK = {
    S, get run() { return S.run }, get meta() { return S.meta }, get view() { return S.view },
    data, audio, startRun, togglePause, enterResult, doRevive, goHome, openModal, closeModal, saveData,
    perf, hot: () => hot, UI,
    debugInfo: () => ({
      scene: S.scene, modal: S.modal, t: +S.t.toFixed(2), bootMs: S.bootMs || 0, loadFailed: S.loadFailed,
      seed: S.run ? S.run.seed : null,
      status: S.run ? R.status(S.run) : null,
      meta: S.meta ? { runCoins: S.meta.runCoins, revived: S.meta.revived, ended: S.meta.ended, newRecord: S.meta.newRecord, score: S.meta.score, dist: S.meta.dist, rank: S.meta.rank, laughs: S.meta.laughs, chests: S.meta.chests, maxCombo: S.meta.maxCombo } : null,
      data: { best: data.best, bestDist: data.bestDist, bestMaxCombo: data.maxComboBest, totalCoins: data.totalCoins, totalScore: data.totalScore, totalDist: data.totalDist, totalLaughs: data.totalLaughs, chestTotal: data.chestTotal, runs: data.runs, boardLen: data.board.length, reduceMotion: data.reduceMotion, audio: data.audio, missions: data.missions },
      audio: audio.getStats(),
      perf: { fps: +perf.fps.toFixed(1), p50: +(perf.p50 || 16.7).toFixed(2), p95: +(perf.p95 || 16.7).toFixed(2), worst: +(perf.worst || 0).toFixed(2), frames: perf.frames },
      bot: BOT, touchUI: TOUCH_UI
    })
  }
})()
