/* 奶龙酷跑 · 绘图工具箱：图片加载、背景取景、镜像地砖滚动带、程序化硬币/道具/闸门/图标 */
;(function (root) {
  'use strict'
  const W = 1280
  const H = 720
  const GROUND_TOP = 548 // 滚动地面带顶边（与背景 548px 以下交融）

  const IMG_LIST = {
    'bg-village': 'assets/img/bg-village.webp',
    'bg-forest': 'assets/img/bg-forest.webp',
    'bg-mountain': 'assets/img/bg-mountain.webp',
    'bg-bridge': 'assets/img/bg-bridge.webp',
    'bg-courtyard': 'assets/img/bg-courtyard.webp',
    'bg-hall': 'assets/img/bg-hall.webp',
    'bg-throne': 'assets/img/bg-throne.webp',
    'hero-run': 'assets/img/hero-run.webp',
    'hero-idle': 'assets/img/hero-idle.webp',
    'hero-laugh': 'assets/img/hero-laugh.webp',
    'hero-poster': 'assets/img/hero-poster.webp',
    'hero-stand': 'assets/img/hero-stand.webp',
    'ob-crate': 'assets/img/ob-crate.webp',
    'ob-bomber': 'assets/img/ob-bomber.webp',
    'ob-bell': 'assets/img/ob-bell.webp',
    'ob-shooter': 'assets/img/ob-shooter.webp',
    'ob-dog': 'assets/img/ob-dog.webp',
    'ob-hammer': 'assets/img/ob-hammer.webp',
    'ob-shield': 'assets/img/ob-shield.webp',
    'ob-penguin': 'assets/img/ob-penguin.webp',
    'ob-penguin-rage': 'assets/img/ob-penguin-rage.webp',
    'ob-chaser': 'assets/img/ob-chaser.webp',
    'naidan-idle': 'assets/img/naidan-idle.webp',
    'naidan-laugh': 'assets/img/naidan-laugh.webp',
    'naidan-call': 'assets/img/naidan-call.webp',
    'boss-laugh': 'assets/img/boss-laugh.webp'
  }

  // 每章地面带从背景底部截取的水平区间（像素，基于 1280 宽归一化背景）与前景小装饰风格
  const GROUND_CFG = [
    { crop: [200, 620], tint: 'rgba(255,236,190,0.06)', decor: 'grass' },
    { crop: [300, 592], tint: 'rgba(170,235,160,0.08)', decor: 'grass' },
    { crop: [120, 522], tint: 'rgba(150,165,210,0.10)', decor: 'pebble' },
    { crop: [150, 592], tint: 'rgba(150,160,215,0.12)', decor: 'grass' },
    { crop: [150, 602], tint: 'rgba(190,200,210,0.08)', decor: 'grass' },
    { crop: [180, 622], tint: 'rgba(255,200,150,0.08)', decor: 'rune' },
    { crop: [150, 622], tint: 'rgba(200,160,255,0.10)', decor: 'rune' }
  ]

  const IMG = {}
  const SPR = {}
  const BG = [] // 归一化 1280x720 背景画布
  const TILES = [] // 每个章节 {cw, tile: canvas, decor: [{x,y,kind,seed}]}

  function loadAll(onProgress) {
    const keys = Object.keys(IMG_LIST)
    let done = 0
    const failed = []
    return new Promise((resolve) => {
      keys.forEach((k) => {
        const im = new Image()
        im.onload = () => { IMG[k] = im; done++; onProgress && onProgress(done / keys.length); if (done === keys.length) resolve({ failed }) }
        im.onerror = () => { failed.push(k); done++; onProgress && onProgress(done / keys.length); if (done === keys.length) resolve({ failed }) }
        im.src = IMG_LIST[k]
      })
    })
  }

  function normCanvas(w, h) {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c
  }

  // 背景按 cover 归一化到 1280x720
  function buildBackdrops(chapters) {
    chapters.forEach((ch) => {
      const im = IMG[ch.bg]
      const c = normCanvas(W, H)
      const g = c.getContext('2d')
      if (im) {
        const s = Math.max(W / im.naturalWidth, H / im.naturalHeight)
        const dw = im.naturalWidth * s
        const dh = im.naturalHeight * s
        g.drawImage(im, (W - dw) / 2, (H - dh) / 2, dw, dh)
      }
      BG.push(c)
    })
  }

  // 滚动地面带：从每章背景底部 548..720 取一块水平切片，左右镜像拼成 2*cw 无缝地砖，顶部 34px 渐隐融入背景
  function buildGroundTiles() {
    GROUND_CFG.forEach((cfg, i) => {
      const cw = cfg.crop[1] - cfg.crop[0]
      const h = H - GROUND_TOP
      const c = normCanvas(cw * 2, h)
      const g = c.getContext('2d')
      const bg = BG[i]
      // 左：原向切片；右：镜像切片
      g.drawImage(bg, cfg.crop[0], GROUND_TOP, cw, h, 0, 0, cw, h)
      g.save()
      g.translate(cw * 2, 0)
      g.scale(-1, 1)
      g.drawImage(bg, cfg.crop[0], GROUND_TOP, cw, h, 0, 0, cw, h)
      g.restore()
      // 顶部渐隐：用 destination-in 合成渐变（不读像素，file:// 下也不会污染画布）
      const FADE = 36
      const grd = g.createLinearGradient(0, 0, 0, FADE)
      grd.addColorStop(0, 'rgba(0,0,0,0)')
      grd.addColorStop(0.45, 'rgba(0,0,0,0.42)')
      grd.addColorStop(1, 'rgba(0,0,0,1)')
      g.globalCompositeOperation = 'destination-in'
      g.fillStyle = grd
      g.fillRect(0, 0, cw * 2, FADE)
      // FADE 以下保持完全不透明
      g.fillStyle = '#000'
      g.fillRect(0, FADE, cw * 2, h - FADE)
      g.globalCompositeOperation = 'source-over'
      // 前景小装饰（沿底边滚动的草簇/碎石，由确定性种子生成）
      let seed = 1000 + i * 977
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
      const decor = []
      for (let x = 30; x < cw * 2 - 30; x += 84 + rnd() * 130) {
        decor.push({ x, y: 136 + rnd() * 28, w: 20 + rnd() * 18, seed: rnd(), kind: cfg.decor })
      }
      TILES.push({ cw: cw * 2, tile: c, h, cfg, decor })
    })
  }

  // —— 程序化贴图 ——
  function makeCoin() {
    const s = 72
    const c = normCanvas(s, s)
    const g = c.getContext('2d')
    const cx = s / 2, cy = s / 2
    // 光晕
    const halo = g.createRadialGradient(cx, cy, 4, cx, cy, 35)
    halo.addColorStop(0, 'rgba(255,226,120,0.55)')
    halo.addColorStop(0.55, 'rgba(255,190,60,0.18)')
    halo.addColorStop(1, 'rgba(255,190,60,0)')
    g.fillStyle = halo
    g.beginPath(); g.arc(cx, cy, 35, 0, 7); g.fill()
    // 外圈
    g.fillStyle = '#b45a12'
    g.beginPath(); g.arc(cx, cy, 24, 0, 7); g.fill()
    const rim = g.createLinearGradient(0, 10, 0, 62)
    rim.addColorStop(0, '#ffe488'); rim.addColorStop(0.5, '#ffb62e'); rim.addColorStop(1, '#f08a1a')
    g.fillStyle = rim
    g.beginPath(); g.arc(cx, cy, 21.5, 0, 7); g.fill()
    // 内圈凹面
    g.fillStyle = '#ffd35a'
    g.beginPath(); g.arc(cx, cy, 16.5, 0, 7); g.fill()
    // 奶滴徽记
    g.fillStyle = '#fffaf0'
    g.beginPath()
    g.moveTo(cx, cy - 11)
    g.bezierCurveTo(cx + 3, cy - 5, cx + 10, cy + 1, cx + 9, cy + 6)
    g.bezierCurveTo(cx + 8, cy + 12, cx - 8, cy + 12, cx - 9, cy + 6)
    g.bezierCurveTo(cx - 10, cy + 1, cx - 3, cy - 5, cx, cy - 11)
    g.fill()
    g.fillStyle = 'rgba(255,196,80,0.85)'
    g.beginPath(); g.ellipse(cx - 3.4, cy + 5.6, 3.6, 2.4, 0.5, 0, 7); g.fill()
    // 高光
    g.strokeStyle = 'rgba(255,255,255,0.85)'
    g.lineWidth = 2.4
    g.lineCap = 'round'
    g.beginPath(); g.arc(cx, cy, 18.6, Math.PI * 1.08, Math.PI * 1.42); g.stroke()
    SPR.coin = c
  }

  function glowCircle(g, cx, cy, r, c0, c1) {
    const gr = g.createRadialGradient(cx, cy, r * 0.18, cx, cy, r)
    gr.addColorStop(0, c0)
    gr.addColorStop(1, c1)
    g.fillStyle = gr
    g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill()
  }

  function makePowerups() {
    // 每个道具画在 110x110 画布中心；底下一层暖色光晕 + 金色圆环，保证在任意背景上都醒目
    const S = 110
    {
      // 磁铁
      const c = normCanvas(S, S), g = c.getContext('2d')
      const cx = 55, cy = 55
      glowCircle(g, cx, cy, 52, 'rgba(255,120,110,0.46)', 'rgba(255,120,110,0)')
      g.fillStyle = 'rgba(28,18,12,0.72)'; g.beginPath(); g.arc(cx, cy, 35, 0, 7); g.fill()
      g.strokeStyle = '#ffd76a'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 35, 0, 7); g.stroke()
      g.save(); g.translate(cx, cy); g.rotate(-0.78)
      g.lineCap = 'round'
      g.lineWidth = 13
      g.strokeStyle = '#3a2a24'
      g.beginPath(); g.arc(0, -2, 17, 0, Math.PI); g.stroke()
      g.beginPath(); g.moveTo(-17, -2); g.lineTo(-17, -15); g.moveTo(17, -2); g.lineTo(17, -15); g.stroke()
      g.lineWidth = 8.5
      g.strokeStyle = '#ff5d52'
      g.beginPath(); g.arc(0, -2, 17, 0, Math.PI); g.stroke()
      g.beginPath(); g.moveTo(-17, -2); g.lineTo(-17, -15); g.moveTo(17, -2); g.lineTo(17, -15); g.stroke()
      g.strokeStyle = '#f4f6fa'; g.lineWidth = 8.5
      g.beginPath(); g.moveTo(-17, -15); g.lineTo(-17, -21); g.moveTo(17, -15); g.lineTo(17, -21); g.stroke()
      g.restore()
      SPR.magnet = c
    }
    {
      // 护盾
      const c = normCanvas(S, S), g = c.getContext('2d')
      const cx = 55, cy = 55
      glowCircle(g, cx, cy, 52, 'rgba(120,215,255,0.46)', 'rgba(120,215,255,0)')
      g.fillStyle = 'rgba(20,34,52,0.74)'; g.beginPath(); g.arc(cx, cy, 35, 0, 7); g.fill()
      g.strokeStyle = '#7fe3ff'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 35, 0, 7); g.stroke()
      // 盾形
      g.beginPath()
      g.moveTo(cx, cy - 21)
      g.lineTo(cx + 18, cy - 13)
      g.quadraticCurveTo(cx + 19, cy + 12, cx, cy + 23)
      g.quadraticCurveTo(cx - 19, cy + 12, cx - 18, cy - 13)
      g.closePath()
      const gr = g.createLinearGradient(0, cy - 22, 0, cy + 23)
      gr.addColorStop(0, '#e8fbff'); gr.addColorStop(0.5, '#6fd8ff'); gr.addColorStop(1, '#2f8fe6')
      g.fillStyle = gr; g.fill()
      g.lineWidth = 2.6; g.strokeStyle = '#15558f'; g.stroke()
      // 星
      g.fillStyle = '#fffbe6'
      g.beginPath()
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 4.6 : 10
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + 1 + Math.sin(a) * r)
      }
      g.closePath(); g.fill()
      SPR.shield = c
    }
    {
      // 黄桃罐头
      const c = normCanvas(S, S), g = c.getContext('2d')
      const cx = 55, cy = 55
      glowCircle(g, cx, cy, 52, 'rgba(255,214,110,0.5)', 'rgba(255,214,110,0)')
      g.fillStyle = 'rgba(40,24,10,0.72)'; g.beginPath(); g.arc(cx, cy, 35, 0, 7); g.fill()
      g.strokeStyle = '#ffd76a'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 35, 0, 7); g.stroke()
      // 罐身
      g.fillStyle = '#3a2118'
      rr(g, cx - 15, cy - 19, 30, 38, 6); g.fill()
      const body = g.createLinearGradient(0, cy - 16, 0, cy + 17)
      body.addColorStop(0, '#ffcf5e'); body.addColorStop(0.55, '#ff9f2e'); body.addColorStop(1, '#e2761b')
      g.fillStyle = body
      rr(g, cx - 12.6, cy - 16, 25.2, 33, 4); g.fill()
      // 高光条
      g.fillStyle = 'rgba(255,255,255,0.42)'
      rr(g, cx - 10, cy - 13, 4.4, 26, 2.2); g.fill()
      // 盖子
      g.fillStyle = '#e9eef2'; rr(g, cx - 14, cy - 23, 28, 7, 2.6); g.fill()
      g.fillStyle = '#aab6c2'; g.fillRect(cx - 14, cy - 18.4, 28, 2)
      // 桃肉
      g.fillStyle = '#fff1c9'
      g.beginPath(); g.ellipse(cx + 2, cy + 1, 7.6, 6.4, -0.3, 0, 7); g.fill()
      g.fillStyle = '#ffd35a'
      g.beginPath(); g.ellipse(cx + 2.6, cy + 2, 4.6, 3.6, -0.3, 0, 7); g.fill()
      g.fillStyle = '#6fbc5a'
      g.beginPath(); g.ellipse(cx + 6.4, cy - 3.2, 3, 1.6, -0.7, 0, 7); g.fill()
      SPR.can = c
    }
  }

  // 大笑表情（HUD 能量条用）
  function makeLaughFace() {
    const s = 64
    const c = normCanvas(s, s), g = c.getContext('2d')
    const cx = 32, cy = 32
    g.fillStyle = '#3a2316'; g.beginPath(); g.arc(cx, cy, 27, 0, 7); g.fill()
    const gr = g.createRadialGradient(cx - 8, cy - 10, 4, cx, cy, 26)
    gr.addColorStop(0, '#fff1a8'); gr.addColorStop(1, '#ffb22e')
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 23.5, 0, 7); g.fill()
    // 眯眼
    g.strokeStyle = '#4a2a12'; g.lineWidth = 3.4; g.lineCap = 'round'
    g.beginPath(); g.arc(cx - 9, cy - 5, 5.2, Math.PI * 1.12, Math.PI * 1.88); g.stroke()
    g.beginPath(); g.arc(cx + 9, cy - 5, 5.2, Math.PI * 1.12, Math.PI * 1.88); g.stroke()
    // 大笑嘴
    g.fillStyle = '#5a2a14'
    g.beginPath(); g.moveTo(cx - 11, cy + 4); g.quadraticCurveTo(cx, cy + 22, cx + 11, cy + 4); g.closePath(); g.fill()
    g.fillStyle = '#fff7ea'
    g.beginPath(); g.moveTo(cx - 8, cy + 5.5); g.quadraticCurveTo(cx, cy + 9.5, cx + 8, cy + 5.5); g.closePath(); g.fill()
    SPR.laughFace = c
  }

  // 里程宝箱：金边红礼盒 + 丝带 + 光晕
  function makeChest() {
    const S = 110
    const c = normCanvas(S, S), g = c.getContext('2d')
    const cx = 55, cy = 55
    glowCircle(g, cx, cy, 54, 'rgba(255,214,110,0.6)', 'rgba(255,214,110,0)')
    // 盒身
    g.fillStyle = '#3a1810'
    rr(g, cx - 24, cy - 8, 48, 32, 7); g.fill()
    const body = g.createLinearGradient(0, cy - 6, 0, cy + 22)
    body.addColorStop(0, '#ff7a52'); body.addColorStop(1, '#d23a2c')
    g.fillStyle = body
    rr(g, cx - 21, cy - 5, 42, 26, 5); g.fill()
    // 盒盖
    g.fillStyle = '#3a1810'
    rr(g, cx - 26, cy - 19, 52, 16, 6); g.fill()
    const lid = g.createLinearGradient(0, cy - 17, 0, cy - 4)
    lid.addColorStop(0, '#ff9a6a'); lid.addColorStop(1, '#e64a34')
    g.fillStyle = lid
    rr(g, cx - 23, cy - 16.6, 46, 11.4, 4.5); g.fill()
    // 竖向丝带
    g.fillStyle = '#ffd35a'
    g.fillRect(cx - 5, cy - 17, 10, 38)
    g.fillStyle = '#ffe9a0'
    g.fillRect(cx - 5, cy - 17, 3, 38)
    // 蝴蝶结
    g.fillStyle = '#ffd35a'
    g.beginPath(); g.ellipse(cx - 9, cy - 24, 8, 5, -0.5, 0, 7); g.fill()
    g.beginPath(); g.ellipse(cx + 9, cy - 24, 8, 5, 0.5, 0, 7); g.fill()
    g.fillStyle = '#ffb732'
    g.beginPath(); g.arc(cx, cy - 22, 4.6, 0, 7); g.fill()
    // 高光
    g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2.2; g.lineCap = 'round'
    g.beginPath(); g.arc(cx - 13, cy + 7, 6, Math.PI * 0.9, Math.PI * 1.5); g.stroke()
    SPR.chest = c
  }

  function rr(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2)
    g.beginPath()
    g.moveTo(x + r, y)
    g.arcTo(x + w, y, x + w, y + h, r)
    g.arcTo(x + w, y + h, x, y + h, r)
    g.arcTo(x, y + h, x, y, r)
    g.arcTo(x, y, x + w, y, r)
    g.closePath()
  }

  function build(chapters) {
    buildBackdrops(chapters)
    buildGroundTiles()
    makeCoin()
    makePowerups()
    makeChest()
    makeLaughFace()
    buildLayers()
    buildNearAnchors()
  }

  // —— 文本 ——
  const FONT = '"YouYuan","幼圆","PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif'
  function txt(ctx, str, x, y, o) {
    o = o || {}
    const size = o.size || 20
    ctx.save()
    ctx.font = `${o.weight || 700} ${size}px ${o.font || FONT}`
    ctx.textAlign = o.align || 'left'
    ctx.textBaseline = o.base || 'alphabetic'
    if (o.alpha != null) ctx.globalAlpha *= o.alpha
    if (o.shadow) {
      ctx.fillStyle = o.shadow === true ? 'rgba(30,14,6,0.55)' : o.shadow
      ctx.fillText(str, x + (o.sx == null ? 0 : o.sx), y + (o.sy == null ? Math.max(2, size * 0.09) : o.sy))
    }
    if (o.stroke) {
      ctx.lineJoin = 'round'
      ctx.strokeStyle = o.stroke
      ctx.lineWidth = o.strokeW || Math.max(3, size * 0.16)
      ctx.strokeText(str, x, y)
    }
    ctx.fillStyle = o.color || '#fff6e0'
    ctx.fillText(str, x, y)
    ctx.restore()
  }
  function textW(ctx, str, size, weight) {
    ctx.save()
    ctx.font = `${weight || 700} ${size}px ${FONT}`
    const w = ctx.measureText(str).width
    ctx.restore()
    return w
  }

  // —— 背景：轻微推近 + 随章节进度横移，章节切换交叉淡化 ——
  function drawBgLayer(ctx, idx, pan) {
    const bg = BG[idx]
    if (!bg) return
    const SC = 1.085
    const dw = W * SC, dh = H * SC
    ctx.drawImage(bg, (W - dw) / 2 - pan, H - dh, dw, dh)
  }
  function drawBackdrop(ctx, chIdx, pan, prevIdx, fade) {
    drawBgLayer(ctx, chIdx, pan)
    if (prevIdx != null && prevIdx !== chIdx && fade < 1) {
      ctx.save()
      ctx.globalAlpha = 1 - fade
      drawBgLayer(ctx, prevIdx, pan)
      ctx.restore()
    }
  }
  function drawGrade(ctx, ch, strength) {
    // 章节色调 + 四周暗角，让主体与 HUD 更清晰
    if (ch.skyTint) {
      ctx.save()
      ctx.globalAlpha = (strength == null ? 1 : strength)
      ctx.fillStyle = ch.skyTint
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
    }
    ctx.save()
    ctx.globalAlpha = 1
    const g = ctx.createRadialGradient(W / 2, H * 0.46, H * 0.34, W / 2, H * 0.5, H * 0.86)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, ch.vignette || 'rgba(10,5,20,0.25)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }

  // —— 滚动地面带 ——
  function drawGround(ctx, chIdx, offset) {
    const T = TILES[chIdx]
    if (!T) return
    const y = H - T.h
    let x = -(((offset % T.cw) + T.cw) % T.cw)
    while (x < W) {
      ctx.drawImage(T.tile, x, y)
      x += T.cw
    }
    // 地面色调
    if (T.cfg.tint) {
      ctx.save()
      ctx.fillStyle = T.cfg.tint
      ctx.fillRect(0, GROUND_TOP, W, T.h)
      ctx.restore()
    }
    // 前景小装饰（滚动速度 1.06，制造近层视差）
    const off2 = offset * 1.06
    for (let pass = 0; pass < 2; pass++) {
      const base = pass === 0 ? 0 : T.cw
      for (const d of T.decor) {
        let sx = ((d.x - off2) % T.cw + T.cw) % T.cw
        sx = pass === 0 ? sx : sx - T.cw
        if (sx > -70 && sx < W + 70) drawDecor(ctx, sx, H - T.h + d.y, d.w, d.kind, d.seed, chIdx)
      }
    }
  }
  function drawDecor(ctx, x, y, w, kind, seed, chIdx) {
    ctx.save()
    ctx.translate(x, y)
    if (kind === 'pebble') {
      ctx.fillStyle = 'rgba(30,28,40,0.34)'
      ctx.beginPath(); ctx.ellipse(2, 4, w * 0.5, w * 0.2, 0, 0, 7); ctx.fill()
      const g = ctx.createLinearGradient(0, -w * 0.3, 0, w * 0.25)
      g.addColorStop(0, 'rgba(200,206,226,0.92)'); g.addColorStop(1, 'rgba(110,118,150,0.92)')
      ctx.fillStyle = g
      ctx.beginPath(); ctx.ellipse(0, 0, w * 0.46, w * 0.26, 0, 0, 7); ctx.fill()
    } else if (kind === 'rune') {
      ctx.globalAlpha = 0.5
      const col = chIdx >= 6 ? 'rgba(196,150,255,1)' : 'rgba(255,196,120,1)'
      ctx.strokeStyle = col
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(0, 0, w * 0.22, 0, 7); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(-w * 0.3, 0); ctx.lineTo(w * 0.3, 0); ctx.moveTo(0, -w * 0.3); ctx.lineTo(0, w * 0.3); ctx.stroke()
    } else {
      // 草簇：压低饱和与不透明度，只做近景点缀
      const pal = [
        ['#3c6a36', '#6da555'], // 村
        ['#2f5d40', '#5f9a62'], // 森林
        ['#4a5364', '#7d889e'], // 山道
        ['#2c5244', '#5a8a6e'], // 断桥
        ['#3f5648', '#6f8a6a'], // 堡垒
        ['#3f3566', '#6f61a8'], // 大殿
        ['#33295a', '#6552a0'] // 王座
      ][chIdx] || ['#3c6a36', '#6da555']
      ctx.globalAlpha = 0.68
      ctx.strokeStyle = 'rgba(16,14,22,0.5)'
      ctx.lineWidth = w * 0.16
      ctx.lineCap = 'round'
      for (let i = -2; i <= 2; i++) {
        const a = i * 0.34 + (seed - 0.5) * 0.3
        const len = w * (0.58 + 0.3 * (1 - Math.abs(i) / 2.5))
        ctx.beginPath(); ctx.moveTo(i * w * 0.12, 2); ctx.quadraticCurveTo(i * w * 0.14 + Math.sin(a) * len * 0.4, -len * 0.5, i * w * 0.12 + Math.sin(a) * len * 0.75, -len * 0.92); ctx.stroke()
      }
      ctx.strokeStyle = pal[1]
      ctx.lineWidth = w * 0.1
      for (let i = -2; i <= 2; i++) {
        const a = i * 0.34 + (seed - 0.5) * 0.3
        const len = w * (0.56 + 0.3 * (1 - Math.abs(i) / 2.5))
        ctx.beginPath(); ctx.moveTo(i * w * 0.12, 0); ctx.quadraticCurveTo(i * w * 0.14 + Math.sin(a) * len * 0.4, -len * 0.5, i * w * 0.12 + Math.sin(a) * len * 0.75, -len * 0.9); ctx.stroke()
      }
    }
    ctx.restore()
  }

  // —— 主角 ——
  const RUN_FRAMES = 8
  const IDLE_FRAMES = 6
  const LAUGH_FRAMES = 8
  const FRAME_W = 192
  const FRAME_H = 208
  // 主角在 192x208 帧内的脚底锚点（像素）
  const FOOT_X = 96
  const FOOT_Y = 201
  const HERO_SCALE = 0.86

  function shadow(ctx, x, y, rx, ry, a) {
    if (rx <= 0) return
    const g = ctx.createRadialGradient(x, y, 1, x, y, rx)
    g.addColorStop(0, `rgba(12,8,16,${a})`)
    g.addColorStop(0.7, `rgba(12,8,16,${a * 0.55})`)
    g.addColorStop(1, 'rgba(12,8,16,0)')
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(1, ry / rx)
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(0, 0, rx, 0, 7); ctx.fill()
    ctx.restore()
  }

  /* pose: {x, feetY, anim:'run'|'idle'|'laugh'|'jump'|'fall'|'dash'|'dead'|'slide'|'pose', t, speed, rot, scale, alpha, spin, squash, shadowA} */
  function drawHero(ctx, pose) {
    const im = IMG['hero-run'], imI = IMG['hero-idle'], imL = IMG['hero-laugh'], imRun = IMG['hero-run']
    let strip = imRun, n = RUN_FRAMES, idx = 0
    const t = pose.t || 0
    const anim = pose.anim || 'run'
    if (anim === 'slide') {
      strip = imRun; n = RUN_FRAMES; idx = 2
    } else if (anim === 'laugh') {
      strip = imL; n = LAUGH_FRAMES; idx = Math.floor(t * 14) % n
    } else if (anim === 'idle') {
      strip = imI; n = IDLE_FRAMES; idx = Math.floor(t * 8) % n
    } else if (anim === 'jump' || anim === 'fall' || anim === 'dash') {
      strip = imRun; n = RUN_FRAMES; idx = pose.frame != null ? pose.frame : 5
    } else if (anim === 'run') {
      strip = imRun; n = RUN_FRAMES; idx = Math.floor(t * (10 + (pose.speed || 470) / 62)) % n
    }
    if (!strip) return
    const s = HERO_SCALE * (pose.scale || 1)
    const feetY = pose.feetY
    const x = pose.x
    // 影子
    if (pose.shadowA !== 0) shadow(ctx, x, pose.shadowY != null ? pose.shadowY : feetY + 2, 52 * (pose.shadowK || 1), 12, pose.shadowA != null ? pose.shadowA : 0.42)
    ctx.save()
    if (pose.alpha != null) ctx.globalAlpha = pose.alpha
    if (anim === 'slide') {
      // 滑铲：跑步帧整体后倾压低，身体贴地，前脚朝前
      const baseY = pose.feetY + 12
      ctx.translate(x - 8, baseY)
      ctx.rotate(-1.0)
      const sc = s * 0.92
      const sy = 0.9 * (pose.squash || 1)
      ctx.scale(sc, sc * sy)
      ctx.drawImage(strip, idx * FRAME_W, 0, FRAME_W, FRAME_H, -FOOT_X + 14, -FOOT_Y + 2, FRAME_W, FRAME_H)
    } else {
      ctx.translate(x, feetY)
      let rot = pose.rot || 0
      let ox = 0, oy = 0
      if (pose.spin) {
        // 二段跳前空翻：围绕身体中心旋转
        rot += pose.spin
        ox = 0; oy = -FRAME_H * 0.46 * s
      }
      ctx.rotate(rot)
      const sqx = pose.squashX != null ? pose.squashX : 1
      const sqy = pose.squashY != null ? pose.squashY : 1
      const sc = s * (pose.zoom || 1)
      ctx.scale(sc * sqx, sc * sqy)
      ctx.drawImage(strip, idx * FRAME_W, 0, FRAME_W, FRAME_H, -FOOT_X + ox / sc, -FOOT_Y + oy / sc, FRAME_W, FRAME_H)
    }
    ctx.restore()
  }

  // —— 障碍 ——
  function drawObstacleShadow(ctx, sx, w, k) {
    shadow(ctx, sx, 648 + 2, w * 0.52 * (k || 1), 11, 0.36)
  }

  /* 落闸（程序绘制）：从画面上方垂下的铁栅闸门，底梁停在 y=552，下方留 94px 空隙必须滑铲 */
  function drawGate(ctx, sx, S, t, open) {
    const hw = 80 * S
    const bottom = 552
    const beamH = 46
    const beamTop = bottom - beamH
    ctx.save()
    // 阴影落在闸下地面
    shadow(ctx, sx, 650, hw * 1.02, 16, 0.42)
    // 竖栅
    const n = Math.max(5, Math.round((hw * 2) / 30))
    for (let i = 0; i <= n; i++) {
      const bx = sx - hw + 8 + ((hw * 2 - 16) * i) / n
      const w0 = i === 0 || i === n ? 15 : 10
      // 铁栅立体：暗面 + 亮面 + 描边
      const gr = ctx.createLinearGradient(bx - w0 / 2, 0, bx + w0 / 2, 0)
      gr.addColorStop(0, '#2c3242'); gr.addColorStop(0.45, '#59657e'); gr.addColorStop(0.62, '#8b97b3'); gr.addColorStop(1, '#343b4d')
      ctx.fillStyle = gr
      rr(ctx, bx - w0 / 2, -10, w0, beamTop + 12, w0 * 0.36)
      ctx.fill()
      ctx.strokeStyle = 'rgba(14,16,26,0.85)'
      ctx.lineWidth = 2.2
      ctx.stroke()
    }
    // 横档
    for (const hy of [120, 268, 404]) {
      const gr = ctx.createLinearGradient(0, hy - 8, 0, hy + 8)
      gr.addColorStop(0, '#7e8aa6'); gr.addColorStop(0.4, '#4c566d'); gr.addColorStop(1, '#262c3a')
      ctx.fillStyle = gr
      rr(ctx, sx - hw - 4, hy - 8, hw * 2 + 8, 16, 6)
      ctx.fill()
      ctx.strokeStyle = 'rgba(14,16,26,0.85)'
      ctx.lineWidth = 2.2
      ctx.stroke()
      // 铆钉
      for (let i = 0; i <= 3; i++) {
        const rx = sx - hw + 18 + ((hw * 2 - 36) * i) / 3
        ctx.fillStyle = '#c8d2e6'; ctx.beginPath(); ctx.arc(rx, hy, 2.6, 0, 7); ctx.fill()
      }
    }
    // 底梁（警示条纹）
    ctx.save()
    rr(ctx, sx - hw - 6, beamTop, hw * 2 + 12, beamH, 10)
    ctx.fillStyle = '#2a1f1a'
    ctx.fill()
    ctx.clip()
    ctx.fillStyle = '#ffc63a'
    ctx.fillRect(sx - hw - 6, beamTop, hw * 2 + 12, beamH)
    ctx.fillStyle = '#2d2320'
    const stripeW = 26
    for (let x = sx - hw - 70; x < sx + hw + 60; x += stripeW * 2) {
      ctx.beginPath()
      ctx.moveTo(x, bottom + 2)
      ctx.lineTo(x + stripeW, bottom + 2)
      ctx.lineTo(x + stripeW + beamH * 0.62, beamTop - 2)
      ctx.lineTo(x + beamH * 0.62, beamTop - 2)
      ctx.closePath(); ctx.fill()
    }
    // 上缘高光与下缘阴影
    ctx.fillStyle = 'rgba(255,255,255,0.28)'
    ctx.fillRect(sx - hw - 6, beamTop, hw * 2 + 12, 5)
    ctx.fillStyle = 'rgba(0,0,0,0.28)'
    ctx.fillRect(sx - hw - 6, bottom - 7, hw * 2 + 12, 7)
    ctx.restore()
    // 底梁描边
    rr(ctx, sx - hw - 6, beamTop, hw * 2 + 12, beamH, 10)
    ctx.strokeStyle = '#1c1410'
    ctx.lineWidth = 3.2
    ctx.stroke()
    // 中央锁牌：向下的箭头提示"从下面过"
    const cy = beamTop + beamH / 2 + Math.sin(t * 4) * 2
    ctx.fillStyle = 'rgba(24,16,12,0.9)'
    ctx.beginPath(); ctx.arc(sx, cy, 17, 0, 7); ctx.fill()
    ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 2.4
    ctx.beginPath(); ctx.arc(sx, cy, 17, 0, 7); ctx.stroke()
    ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 3.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    ctx.beginPath(); ctx.moveTo(sx - 7, cy - 3); ctx.lineTo(sx, cy + 5); ctx.lineTo(sx + 7, cy - 3); ctx.stroke()
    ctx.restore()
  }

  function drawObstacle(ctx, ob, sx, t, def) {
    if (ob.type === 'gate') {
      drawGate(ctx, sx, ob.S, t)
      return
    }
    const img = IMG[def.img]
    if (!img) return
    const S = ob.S || 1
    // 地面障碍只微缩放（宽度随速度略增以保持时间窗口）；飞行障碍不随 S 变胖太多
    const k = def.kind === 'ground' ? 0.86 + 0.14 * Math.min(1.6, S) : 1
    const dw = def.dw * k
    const dh = def.dh * k
    let bob = 0
    if (ob.type === 'bomber') bob = Math.sin(t * 7 + ob.x * 0.05) * 3
    if (def.float) bob = Math.sin(t * 3.2 + ob.x * 0.02) * 7
    const bottomY = def.kind === 'ground' ? 650 : def.bottom + bob
    if (def.kind === 'ground') drawObstacleShadow(ctx, sx, dw, 1)
    else shadow(ctx, sx, 650, dw * 0.42, 10, 0.24)
    ctx.save()
    // 受击/大笑撞碎前的轻微摇摆
    let tilt = 0
    if (ob.type === 'bell') tilt = Math.sin(t * 9 + ob.x) * 0.06
    if (ob.type === 'hammer') tilt = Math.sin(t * 5 + ob.x) * 0.045
    if (tilt) { ctx.translate(sx, bottomY); ctx.rotate(tilt); ctx.translate(-sx, -bottomY) }
    ctx.drawImage(img, sx - dw / 2, bottomY - dh + bob * (def.kind === 'ground' ? 1 : 0), dw, dh)
    ctx.restore()
    // 黑化企鹅：红色危险光晕与尾迹，让"要滑铲"的信号一眼可读
    if (def.float) {
      ctx.save()
      const cy = bottomY - dh * 0.5
      const rg = ctx.createRadialGradient(sx, cy, dh * 0.2, sx, cy, dw * 1.15)
      rg.addColorStop(0, 'rgba(255,80,90,0.34)')
      rg.addColorStop(0.6, 'rgba(255,60,80,0.16)')
      rg.addColorStop(1, 'rgba(255,60,80,0)')
      ctx.fillStyle = rg
      ctx.beginPath(); ctx.arc(sx, cy, dw * 1.15, 0, 7); ctx.fill()
      const g = ctx.createLinearGradient(sx - dw * 1.1, 0, sx + 10, 0)
      g.addColorStop(0, 'rgba(255,70,90,0)')
      g.addColorStop(1, 'rgba(255,70,90,0.5)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.moveTo(sx - dw * 1.1, cy - dh * 0.12)
      ctx.lineTo(sx + 6, cy - dh * 0.36)
      ctx.lineTo(sx + 6, cy + dh * 0.3)
      ctx.closePath(); ctx.fill()
      // 冲刺速度线
      ctx.strokeStyle = 'rgba(255,220,210,0.55)'
      ctx.lineWidth = 3
      ctx.lineCap = 'round'
      for (let i = 0; i < 3; i++) {
        const ly = cy - dh * 0.24 + i * dh * 0.24
        const off = ((t * 180 + i * 37) % 42)
        ctx.beginPath(); ctx.moveTo(sx - dw * 0.62 - off, ly); ctx.lineTo(sx - dw * 0.62 - off - 26, ly); ctx.stroke()
      }
      ctx.restore()
    }
  }

  // —— 拾取物 ——
  /* 加速带（程序绘制，醒目优先）：发光光柱 + 青蓝金边弹射坡道 + 滚动大箭头 + 头顶"加速带"徽标与上飘箭头 */
  function drawBoostPad(ctx, sx, t) {
    const baseY = 652
    const w = 98, h = 26
    const pulse = 0.5 + 0.5 * Math.sin(t * 6.5)
    const bob = Math.sin(t * 3.4) * 4
    ctx.save()
    // 1) 地面大范围青金色光晕（远远就能注意到）
    const rg = ctx.createRadialGradient(sx, baseY - 10, 10, sx, baseY - 10, w * 1.9)
    rg.addColorStop(0, `rgba(110,232,255,${0.42 + 0.16 * pulse})`)
    rg.addColorStop(0.45, 'rgba(90,200,255,0.2)')
    rg.addColorStop(1, 'rgba(90,200,255,0)')
    ctx.fillStyle = rg
    ctx.beginPath(); ctx.ellipse(sx, baseY - 8, w * 1.9, 46, 0, 0, 7); ctx.fill()
    // 2) 向上冲的光柱（越往上越淡）
    const g0 = ctx.createLinearGradient(0, baseY - 170, 0, baseY)
    g0.addColorStop(0, 'rgba(130,235,255,0)')
    g0.addColorStop(0.55, `rgba(130,235,255,${0.16 + 0.08 * pulse})`)
    g0.addColorStop(1, `rgba(170,245,255,${0.4 + 0.14 * pulse})`)
    ctx.fillStyle = g0
    ctx.beginPath()
    ctx.moveTo(sx - w * 0.86, baseY); ctx.lineTo(sx - w * 0.4, baseY - 170); ctx.lineTo(sx + w * 0.4, baseY - 170); ctx.lineTo(sx + w * 0.86, baseY)
    ctx.closePath(); ctx.fill()
    // 光柱里的流光竖线
    ctx.save()
    ctx.strokeStyle = 'rgba(255,250,210,0.5)'
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    for (let i = -2; i <= 2; i++) {
      const k = (t * 1.8 + (i + 2) * 0.23) % 1
      const lx = sx + i * w * 0.24
      const y0 = baseY - 12 - k * 128
      ctx.globalAlpha = (1 - k) * 0.7
      ctx.beginPath(); ctx.moveTo(lx, y0); ctx.lineTo(lx, y0 - 26); ctx.stroke()
    }
    ctx.restore()
    // 3) 底板：斜切平行四边形（左低右翘，像往右弹射的坡道）
    const plate = () => {
      ctx.beginPath()
      ctx.moveTo(sx - w - 12, baseY + 2); ctx.lineTo(sx - w + 10, baseY - h); ctx.lineTo(sx + w + 18, baseY - h); ctx.lineTo(sx + w - 4, baseY + 2)
      ctx.closePath()
    }
    // 底板外发光
    ctx.save()
    ctx.shadowColor = 'rgba(120,230,255,0.9)'
    ctx.shadowBlur = 16 + 8 * pulse
    plate(); ctx.fillStyle = '#ffe45c'; ctx.fill()
    ctx.restore()
    ctx.save()
    plate(); ctx.fillStyle = '#10202e'; ctx.fill(); ctx.clip()
    const g = ctx.createLinearGradient(0, baseY - h, 0, baseY + 2)
    g.addColorStop(0, '#aef6ff'); g.addColorStop(0.45, '#2eb0ff'); g.addColorStop(1, '#1158c8')
    ctx.fillStyle = g
    ctx.fillRect(sx - w - 24, baseY - h, w * 2 + 70, h + 6)
    // 滚动的黄色大箭头纹 >>>
    const off = (t * 150) % 38
    ctx.strokeStyle = '#fff06a'
    ctx.lineWidth = 6.5
    ctx.lineJoin = 'miter'
    ctx.lineCap = 'butt'
    for (let x = sx - w - 46 + off; x < sx + w + 26; x += 38) {
      ctx.beginPath(); ctx.moveTo(x, baseY - h + 5); ctx.lineTo(x + 13, baseY - h * 0.5 + 1); ctx.lineTo(x, baseY - 1); ctx.stroke()
    }
    // 顶部高光
    ctx.fillStyle = 'rgba(255,255,255,0.4)'
    ctx.fillRect(sx - w - 24, baseY - h, w * 2 + 70, 4)
    ctx.restore()
    // 金色描边 + 铆钉
    plate()
    ctx.lineWidth = 3.6
    ctx.strokeStyle = '#ffe45c'
    ctx.stroke()
    ctx.fillStyle = '#fff6c8'
    for (const kx of [-0.62, 0, 0.62]) {
      const px = sx + kx * w
      ctx.beginPath(); ctx.arc(px, baseY - h * 0.5, 3, 0, 7); ctx.fill()
    }
    // 4) 贴着坡道向右上冲的大箭头（连续三枚，循环上飘）
    for (let i = 0; i < 4; i++) {
      const k = (t * 1.45 + i * 0.25) % 1
      const ax = sx + 34 + k * 54
      const ay = baseY - 34 - k * 92
      ctx.globalAlpha = Math.sin(Math.min(1, k) * Math.PI) * 0.95
      ctx.strokeStyle = '#fff6c8'
      ctx.lineWidth = 6
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath(); ctx.moveTo(ax - 11, ay - 12); ctx.lineTo(ax + 2, ay); ctx.lineTo(ax - 11, ay + 12); ctx.stroke()
    }
    ctx.globalAlpha = 1
    // 5) 头顶徽标：深蓝底 + 金边 + 白字"加速带" + 两侧快进箭头，上下浮动
    const label = '加速带'
    const fs = 22
    const tw = textW(ctx, label, fs, 900)
    const bw = tw + 62, bh = 34
    const by = baseY - h - 74 + bob
    ctx.save()
    const bg = ctx.createLinearGradient(0, by - bh / 2, 0, by + bh / 2)
    bg.addColorStop(0, '#1d7fe0'); bg.addColorStop(1, '#0c3f8a')
    ctx.shadowColor = 'rgba(255,214,80,0.8)'
    ctx.shadowBlur = 12 + 6 * pulse
    rr(ctx, sx - bw / 2, by - bh / 2, bw, bh, 17)
    ctx.fillStyle = bg
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.lineWidth = 3
    ctx.strokeStyle = '#ffe45c'
    ctx.stroke()
    // 徽标里的小箭头
    ctx.strokeStyle = '#ffe45c'
    ctx.lineWidth = 3.6
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const sgn of [-1, 1]) {
      const ax = sx + sgn * (bw / 2 - 19)
      ctx.beginPath(); ctx.moveTo(ax - 4 * sgn, by - 6); ctx.lineTo(ax + 3 * sgn, by); ctx.lineTo(ax - 4 * sgn, by + 6); ctx.stroke()
    }
    txt(ctx, label, sx, by + 1, { size: fs, color: '#fffbe8', align: 'center', base: 'middle', weight: 900, stroke: 'rgba(8,28,64,0.92)', strokeW: 5 })
    ctx.restore()
    ctx.restore()
  }

  function drawPickup(ctx, p, sx, sy, t) {
    if (p.kind === 'boost') {
      drawBoostPad(ctx, sx, t)
      return
    }
    if (p.kind === 'coin') {
      const spin = Math.max(0.28, Math.abs(Math.cos(t * 4.2 + p.x * 0.021)) )
      const k = 0.92 + 0.08 * Math.sin(t * 3 + p.x * 0.03)
      ctx.save()
      ctx.translate(sx, sy + Math.sin(t * 2.6 + p.x * 0.02) * 3)
      ctx.scale(spin * k, k)
      ctx.drawImage(SPR.coin, -27, -27, 54, 54)
      ctx.restore()
      return
    }
    const spr = SPR[p.kind]
    if (!spr) return
    const bob = Math.sin(t * 3 + p.x * 0.02) * 6
    const isChest = p.kind === 'chest'
    ctx.save()
    ctx.translate(sx, sy + bob)
    ctx.rotate(Math.sin(t * 1.8 + p.x * 0.01) * 0.09)
    // 旋转光晕环
    ctx.save()
    ctx.globalAlpha = isChest ? 0.95 : 0.8
    ctx.rotate(t * (isChest ? 2.2 : 1.6))
    ctx.strokeStyle = p.kind === 'shield' ? 'rgba(140,230,255,0.85)' : 'rgba(255,220,130,0.85)'
    ctx.lineWidth = isChest ? 3.6 : 3
    ctx.setLineDash([10, 9])
    ctx.beginPath(); ctx.arc(0, 0, isChest ? 52 : 46, 0, 7); ctx.stroke()
    ctx.restore()
    if (isChest) {
      // 宝箱背后放射光
      ctx.save()
      ctx.rotate(t * 0.9)
      ctx.fillStyle = 'rgba(255,224,140,0.22)'
      for (let i = 0; i < 8; i++) {
        ctx.rotate(Math.PI / 4)
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-9, -70); ctx.lineTo(9, -70); ctx.closePath(); ctx.fill()
      }
      ctx.restore()
    }
    const k = isChest ? 1 + 0.06 * Math.sin(t * 6) : 1
    const sz = isChest ? 92 * k : 88
    ctx.drawImage(spr, -sz / 2, -sz / 2, sz, sz)
    ctx.restore()
    // 地面投影
    shadow(ctx, sx, 650, 30, 7, 0.2)
  }

  // —— 矢量图标（居中绘制） ——
  function icon(ctx, name, cx, cy, s, color) {
    const c = color || '#fff6e0'
    ctx.save()
    ctx.translate(cx, cy)
    ctx.strokeStyle = c
    ctx.fillStyle = c
    ctx.lineWidth = Math.max(2.4, s * 0.12)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const u = s / 24
    if (name === 'pause') {
      rr(ctx, -7 * u, -8 * u, 5 * u, 16 * u, 2 * u); ctx.fill()
      rr(ctx, 2 * u, -8 * u, 5 * u, 16 * u, 2 * u); ctx.fill()
    } else if (name === 'play') {
      ctx.beginPath(); ctx.moveTo(-5 * u, -9 * u); ctx.lineTo(9 * u, 0); ctx.lineTo(-5 * u, 9 * u); ctx.closePath(); ctx.fill()
    } else if (name === 'sound') {
      ctx.beginPath(); ctx.moveTo(-10 * u, -3.5 * u); ctx.lineTo(-5 * u, -3.5 * u); ctx.lineTo(0, -8 * u); ctx.lineTo(0, 8 * u); ctx.lineTo(-5 * u, 3.5 * u); ctx.lineTo(-10 * u, 3.5 * u); ctx.closePath(); ctx.fill()
      ctx.beginPath(); ctx.arc(1 * u, 0, 6 * u, -0.9, 0.9); ctx.stroke()
      ctx.beginPath(); ctx.arc(1 * u, 0, 10.5 * u, -0.8, 0.8); ctx.stroke()
    } else if (name === 'mute') {
      ctx.beginPath(); ctx.moveTo(-10 * u, -3.5 * u); ctx.lineTo(-5 * u, -3.5 * u); ctx.lineTo(0, -8 * u); ctx.lineTo(0, 8 * u); ctx.lineTo(-5 * u, 3.5 * u); ctx.lineTo(-10 * u, 3.5 * u); ctx.closePath(); ctx.fill()
      ctx.beginPath(); ctx.moveTo(4 * u, -4 * u); ctx.lineTo(11 * u, 4 * u); ctx.moveTo(11 * u, -4 * u); ctx.lineTo(4 * u, 4 * u); ctx.stroke()
    } else if (name === 'gear') {
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 7 * u, Math.sin(a) * 7 * u); ctx.lineTo(Math.cos(a) * 10.5 * u, Math.sin(a) * 10.5 * u); ctx.stroke()
      }
      ctx.beginPath(); ctx.arc(0, 0, 6.2 * u, 0, 7); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, 0, 2 * u, 0, 7); ctx.fill()
    } else if (name === 'close') {
      ctx.beginPath(); ctx.moveTo(-7 * u, -7 * u); ctx.lineTo(7 * u, 7 * u); ctx.moveTo(7 * u, -7 * u); ctx.lineTo(-7 * u, 7 * u); ctx.stroke()
    } else if (name === 'back') {
      ctx.beginPath(); ctx.moveTo(4 * u, -8 * u); ctx.lineTo(-5 * u, 0); ctx.lineTo(4 * u, 8 * u); ctx.stroke()
    } else if (name === 'home') {
      ctx.beginPath(); ctx.moveTo(-9 * u, -1 * u); ctx.lineTo(0, -9 * u); ctx.lineTo(9 * u, -1 * u); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(-6 * u, -2 * u); ctx.lineTo(-6 * u, 8 * u); ctx.lineTo(6 * u, 8 * u); ctx.lineTo(6 * u, -2 * u); ctx.stroke()
    } else if (name === 'restart') {
      ctx.beginPath(); ctx.arc(0, 0, 8 * u, -Math.PI * 0.35, Math.PI * 1.25); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(4 * u, -10.5 * u); ctx.lineTo(8 * u, -5.5 * u); ctx.lineTo(2 * u, -4 * u); ctx.closePath(); ctx.fill()
    } else if (name === 'jump') {
      ctx.beginPath(); ctx.moveTo(0, 8 * u); ctx.lineTo(0, -8 * u); ctx.moveTo(-6 * u, -2 * u); ctx.lineTo(0, -8.5 * u); ctx.lineTo(6 * u, -2 * u); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, 10 * u, 5 * u, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke()
    } else if (name === 'slide') {
      ctx.beginPath(); ctx.moveTo(-9 * u, -6 * u); ctx.lineTo(9 * u, -6 * u); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(2 * u, 1 * u); ctx.lineTo(9 * u, 1 * u); ctx.moveTo(-6 * u, 1 * u); ctx.lineTo(-9 * u, 1 * u); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(5 * u, 4 * u); ctx.lineTo(9 * u, 1 * u); ctx.lineTo(5 * u, -2 * u); ctx.stroke()
    } else if (name === 'combo') {
      ctx.beginPath(); ctx.moveTo(-8 * u, -5 * u); ctx.lineTo(-2 * u, 0); ctx.lineTo(-8 * u, 5 * u); ctx.moveTo(0, -5 * u); ctx.lineTo(6 * u, 0); ctx.lineTo(0, 5 * u); ctx.stroke()
    } else if (name === 'trophy') {
      ctx.beginPath(); ctx.moveTo(-6 * u, -8 * u); ctx.lineTo(6 * u, -8 * u); ctx.lineTo(5 * u, 0); ctx.quadraticCurveTo(0, 5 * u, -5 * u, 0); ctx.closePath(); ctx.fill()
      ctx.beginPath(); ctx.moveTo(-6 * u, -6 * u); ctx.quadraticCurveTo(-11 * u, -5 * u, -6 * u, -1 * u); ctx.moveTo(6 * u, -6 * u); ctx.quadraticCurveTo(11 * u, -5 * u, 6 * u, -1 * u); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, 2 * u); ctx.lineTo(0, 7 * u); ctx.moveTo(-5 * u, 8 * u); ctx.lineTo(5 * u, 8 * u); ctx.stroke()
    } else if (name === 'stomp') {
      ctx.beginPath(); ctx.moveTo(0, -10 * u); ctx.lineTo(0, 0.5 * u); ctx.moveTo(-5 * u, -4 * u); ctx.lineTo(0, 1 * u); ctx.lineTo(5 * u, -4 * u); ctx.stroke()
      ctx.beginPath(); ctx.arc(0, 7.5 * u, 7 * u, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(-9.5 * u, 7.5 * u); ctx.lineTo(9.5 * u, 7.5 * u); ctx.stroke()
    } else if (name === 'gift') {
      rr(ctx, -9 * u, -3 * u, 18 * u, 11 * u, 2 * u); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(-10.5 * u, -3 * u); ctx.lineTo(10.5 * u, -3 * u); ctx.moveTo(0, -3 * u); ctx.lineTo(0, 8 * u); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, -3 * u); ctx.quadraticCurveTo(-10 * u, -12 * u, -4 * u, -10 * u); ctx.quadraticCurveTo(-0.5 * u, -9 * u, 0, -3 * u); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, -3 * u); ctx.quadraticCurveTo(10 * u, -12 * u, 4 * u, -10 * u); ctx.quadraticCurveTo(0.5 * u, -9 * u, 0, -3 * u); ctx.stroke()
    } else if (name === 'boost') {
      // 加速带：三道向右的飞镖箭头
      for (let i = 0; i < 3; i++) {
        const ox = -8 * u + i * 6.5 * u
        ctx.beginPath(); ctx.moveTo(ox, -6 * u); ctx.lineTo(ox + 5 * u, 0); ctx.lineTo(ox, 6 * u); ctx.stroke()
      }
    } else if (name === 'list') {
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath(); ctx.arc(-7 * u, i * 6 * u, 1.8 * u, 0, 7); ctx.fill()
        ctx.beginPath(); ctx.moveTo(-2.5 * u, i * 6 * u); ctx.lineTo(9 * u, i * 6 * u); ctx.stroke()
      }
    } else if (name === 'laugh') {
      ctx.beginPath(); ctx.arc(0, 0, 9 * u, 0, 7); ctx.stroke()
      ctx.beginPath(); ctx.arc(-3.5 * u, -2 * u, 1.8 * u, 0, 7); ctx.fill()
      ctx.beginPath(); ctx.arc(3.5 * u, -2 * u, 1.8 * u, 0, 7); ctx.fill()
      ctx.beginPath(); ctx.arc(0, 1 * u, 5 * u, 0.15, Math.PI - 0.15); ctx.stroke()
    }
    ctx.restore()
  }

  // ═══════════════════════════════════════════════════════════════
  // 背景参与层（借鉴超级马里奥：图块拼装 + 多层视差 + 可被主角动作"震"起来）
  //   far  远景：云 / 暗云 / 光团，速度 ~0.1
  //   mid  中景：树、灌木、旗帜、灯柱、蘑菇、柱子…，速度 ~0.35，站在地面带后沿
  //   near 前景：草叶 / 花 / 石，速度 1.35，只露底边不挡判定
  // ═══════════════════════════════════════════════════════════════
  const PROP_PAL = [
    { line: '#4a2f1c', leaf: '#5da648', leafHi: '#8fd46c', wood: '#a86a3a', woodHi: '#d0955c', stone: '#b9b2a6', stoneHi: '#ded8cc', accent: '#ffd35a', accent2: '#e8523a', glow: 'rgba(255,214,120,0.55)', haze: 'rgba(255,236,190,0.20)' },
    { line: '#143022', leaf: '#2f7a55', leafHi: '#63b47e', wood: '#6a4a32', woodHi: '#96704c', stone: '#8a9a92', stoneHi: '#b8c9be', accent: '#b6ff8a', accent2: '#ff8a5c', glow: 'rgba(180,255,150,0.45)', haze: 'rgba(190,245,200,0.16)' },
    { line: '#1c2230', leaf: '#44665c', leafHi: '#7ba18e', wood: '#6e5340', woodHi: '#9a7a5e', stone: '#8f98ad', stoneHi: '#c2cbe0', accent: '#e8b25a', accent2: '#d85a40', glow: 'rgba(255,210,150,0.4)', haze: 'rgba(170,185,225,0.18)' },
    { line: '#11162c', leaf: '#2f4a5e', leafHi: '#59839a', wood: '#4a4250', woodHi: '#6e6678', stone: '#7d88a8', stoneHi: '#aeb9d8', accent: '#9fc6ff', accent2: '#ff7a6a', glow: 'rgba(150,190,255,0.45)', haze: 'rgba(120,140,205,0.22)' },
    { line: '#1b2220', leaf: '#4a6a52', leafHi: '#7fa382', wood: '#6a5544', woodHi: '#94795f', stone: '#9aa39c', stoneHi: '#ccd6cc', accent: '#e85a3c', accent2: '#ffd35a', glow: 'rgba(255,170,110,0.42)', haze: 'rgba(190,205,200,0.16)' },
    { line: '#221226', leaf: '#5a3a7a', leafHi: '#9668c2', wood: '#5a3a2e', woodHi: '#8a5e4a', stone: '#7c6c8e', stoneHi: '#b09cc6', accent: '#ffb86b', accent2: '#ffd35a', glow: 'rgba(255,190,120,0.5)', haze: 'rgba(180,130,200,0.16)' },
    { line: '#130a22', leaf: '#3a2a66', leafHi: '#6e52b4', wood: '#3c2c46', woodHi: '#5e4870', stone: '#4c4170', stoneHi: '#7f72ac', accent: '#c88aff', accent2: '#ff9a6a', glow: 'rgba(190,140,255,0.5)', haze: 'rgba(120,90,190,0.20)' }
  ]
  // 每章：远景、中景权重、前景权重、摇曳强度
  const LAYER_CFG = [
    { far: 'cloud', mid: [['treeRound', 3], ['bush', 3], ['fence', 2], ['lantern', 2], ['flowers', 1.6], ['hay', 1.2]], near: [['grassTuftFg', 3], ['flowerFg', 2], ['pebbleFg', 1.5]], sway: 1 },
    { far: 'cloud', mid: [['archTree', 2.2], ['mushroom', 3], ['bush', 2.4], ['flowers', 2], ['rock', 1.2]], near: [['grassTuftFg', 3], ['flowerFg', 2.4]], sway: 1.1, farAlpha: 0.5 },
    { far: 'cloudDark', mid: [['treePine', 3], ['rock', 3], ['banner', 1.4], ['pillar', 1], ['bush', 1.2]], near: [['pebbleFg', 2.4], ['grassTuftFg', 2]], sway: 1.2 },
    { far: 'cloudDark', mid: [['pillar', 3], ['rock', 2], ['lantern', 1.4], ['banner', 1.6], ['bush', 0.8]], near: [['pebbleFg', 2.6], ['grassTuftFg', 1.6]], sway: 1.5 },
    { far: 'cloud', mid: [['banner', 3], ['torch', 2], ['pillar', 2], ['bush', 1.4], ['rock', 1]], near: [['grassTuftFg', 2], ['pebbleFg', 2]], sway: 1.3 },
    { far: 'glowWarm', mid: [['drapePillar', 3], ['candle', 3], ['banner', 1.2], ['crystal', 1.2]], near: [['pebbleFg', 2.4]], sway: 0.8 },
    { far: 'glowPurple', mid: [['crystal', 3], ['torch', 2.2], ['pillar', 2], ['drapePillar', 1.4]], near: [['pebbleFg', 2.2], ['grassTuftFg', 1]], sway: 0.9 }
  ]
  const LAYERS = [] // 每章 { far:{period,speed,items}, mid:{...}, near:{...} }

  function propCanvas(w, h) {
    const c = normCanvas(w, h)
    const g = c.getContext('2d')
    g.lineJoin = 'round'
    g.lineCap = 'round'
    return { c, g, w, h }
  }
  function outlined(g, pal, lw, fill) {
    g.fillStyle = fill || pal.leaf
    g.fill()
    g.strokeStyle = pal.line
    g.lineWidth = lw
    g.stroke()
  }
  function leafBall(g, pal, x, y, r, hi) {
    g.beginPath(); g.arc(x, y, r, 0, 7)
    outlined(g, pal, 4, hi ? pal.leafHi : pal.leaf)
  }

  // 返回 {c, w, h, ax, ay}：ax/ay 为画布内锚点（底部中心）
  function makeProp(kind, ch) {
    const pal = PROP_PAL[ch]
    let P
    if (kind === 'cloud' || kind === 'cloudDark') {
      P = propCanvas(260, 120)
      const g = P.g, dark = kind === 'cloudDark'
      const c1 = dark ? '#444c70' : '#ffffff', c2 = dark ? '#2b3150' : '#dbe8f8'
      g.fillStyle = c2
      g.beginPath(); g.ellipse(130, 84, 106, 22, 0, 0, 7); g.fill()
      const puffs = [[70, 70, 36], [112, 52, 46], [160, 58, 42], [204, 72, 30], [132, 76, 44]]
      for (const [x, y, r] of puffs) {
        g.fillStyle = c2; g.beginPath(); g.arc(x, y + 6, r, 0, 7); g.fill()
      }
      for (const [x, y, r] of puffs) {
        g.fillStyle = c1; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill()
      }
      g.fillStyle = c1
      g.beginPath(); g.ellipse(136, 82, 100, 28, 0, 0, 7); g.fill()
    } else if (kind === 'glowWarm' || kind === 'glowPurple') {
      P = propCanvas(180, 180)
      const g = P.g
      const warm = kind === 'glowWarm'
      const gr = g.createRadialGradient(90, 90, 6, 90, 90, 88)
      gr.addColorStop(0, warm ? 'rgba(255,214,140,0.85)' : 'rgba(200,150,255,0.8)')
      gr.addColorStop(0.5, warm ? 'rgba(255,170,90,0.28)' : 'rgba(150,100,240,0.25)')
      gr.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = gr; g.beginPath(); g.arc(90, 90, 88, 0, 7); g.fill()
    } else if (kind === 'treeRound') {
      P = propCanvas(230, 270)
      const g = P.g
      g.strokeStyle = pal.line; g.lineWidth = 5
      g.fillStyle = pal.wood
      rr(g, 102, 168, 26, 96, 10); g.fill(); g.stroke()
      g.fillStyle = pal.woodHi
      rr(g, 107, 172, 8, 88, 4); g.fill()
      leafBall(g, pal, 84, 138, 54, false)
      leafBall(g, pal, 150, 132, 56, false)
      leafBall(g, pal, 116, 92, 62, false)
      leafBall(g, pal, 104, 78, 34, true)
      g.fillStyle = 'rgba(0,0,0,0.10)'
      g.beginPath(); g.arc(132, 144, 40, 0, 7); g.fill()
    } else if (kind === 'archTree') {
      P = propCanvas(230, 290)
      const g = P.g
      g.strokeStyle = pal.line; g.lineWidth = 5
      g.fillStyle = pal.wood
      g.beginPath()
      g.moveTo(96, 280); g.quadraticCurveTo(112, 200, 92, 150)
      g.lineTo(118, 150); g.quadraticCurveTo(140, 205, 128, 282); g.closePath(); g.fill(); g.stroke()
      leafBall(g, pal, 106, 110, 62, false)
      leafBall(g, pal, 52, 132, 38, false)
      leafBall(g, pal, 168, 128, 40, false)
      leafBall(g, pal, 92, 78, 32, true)
      // 垂藤
      g.strokeStyle = pal.leafHi; g.lineWidth = 5
      g.beginPath(); g.moveTo(150, 158); g.quadraticCurveTo(160, 190, 150, 214); g.stroke()
      g.beginPath(); g.moveTo(70, 166); g.quadraticCurveTo(62, 190, 70, 206); g.stroke()
    } else if (kind === 'treePine') {
      P = propCanvas(190, 280)
      const g = P.g
      g.strokeStyle = pal.line; g.lineWidth = 5
      g.fillStyle = pal.wood; rr(g, 86, 226, 20, 48, 6); g.fill(); g.stroke()
      for (let i = 0; i < 3; i++) {
        const y = 60 + i * 62, w = 46 + i * 26, h = 92
        g.beginPath(); g.moveTo(96, y); g.lineTo(96 + w, y + h); g.lineTo(96 - w, y + h); g.closePath()
        outlined(g, pal, 5, i === 0 ? pal.leafHi : pal.leaf)
      }
    } else if (kind === 'bush') {
      P = propCanvas(190, 110)
      const g = P.g
      leafBall(g, pal, 56, 78, 34, false)
      leafBall(g, pal, 134, 80, 32, false)
      leafBall(g, pal, 96, 60, 42, false)
      leafBall(g, pal, 86, 50, 22, true)
      g.fillStyle = pal.accent
      for (const [x, y] of [[66, 62], [118, 72], [102, 42]]) { g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill() }
    } else if (kind === 'flowers') {
      P = propCanvas(150, 120)
      const g = P.g
      const cols = [pal.accent, pal.accent2, '#fff1c8']
      const arr = [[44, 112, 62, cols[0]], [78, 114, 74, cols[1]], [112, 112, 56, cols[2]]]
      arr.forEach(([x, by, hh, col], i) => {
        g.strokeStyle = pal.line; g.lineWidth = 4
        g.beginPath(); g.moveTo(x, by); g.quadraticCurveTo(x + (i - 1) * 8, by - hh * 0.5, x + (i - 1) * 4, by - hh); g.stroke()
        const fx = x + (i - 1) * 4, fy = by - hh
        g.fillStyle = col
        for (let k = 0; k < 5; k++) { const a = (k * Math.PI * 2) / 5; g.beginPath(); g.arc(fx + Math.cos(a) * 10, fy + Math.sin(a) * 10, 8, 0, 7); g.fill() }
        g.fillStyle = pal.accent2 === col ? '#ffd35a' : '#fff1c8'
        g.beginPath(); g.arc(fx, fy, 6.5, 0, 7); g.fill()
        g.strokeStyle = pal.line; g.lineWidth = 2.6
        g.beginPath(); g.arc(fx, fy, 11, 0, 7); g.stroke()
      })
    } else if (kind === 'fence') {
      P = propCanvas(210, 120)
      const g = P.g
      g.strokeStyle = pal.line; g.lineWidth = 5
      g.fillStyle = pal.wood
      for (const x of [26, 76, 126, 176]) { rr(g, x - 9, 28, 18, 84, 4); g.fill(); g.stroke() }
      rr(g, 10, 50, 190, 13, 4); g.fill(); g.stroke()
      rr(g, 10, 80, 190, 13, 4); g.fill(); g.stroke()
      g.fillStyle = pal.woodHi
      for (const x of [26, 76, 126, 176]) g.fillRect(x - 5, 32, 4, 74)
    } else if (kind === 'lantern') {
      P = propCanvas(120, 220)
      const g = P.g
      g.strokeStyle = pal.line; g.lineWidth = 5
      // 光晕
      const gr = g.createRadialGradient(76, 104, 4, 76, 104, 58)
      gr.addColorStop(0, 'rgba(255,214,120,0.6)'); gr.addColorStop(1, 'rgba(255,214,120,0)')
      g.fillStyle = gr; g.beginPath(); g.arc(76, 104, 58, 0, 7); g.fill()
      g.fillStyle = pal.wood; rr(g, 26, 60, 13, 158, 5); g.fill(); g.stroke()
      rr(g, 28, 56, 56, 11, 5); g.fill(); g.stroke()
      // 灯笼
      g.fillStyle = pal.accent2
      rr(g, 60, 78, 34, 44, 13); g.fill(); g.stroke()
      g.fillStyle = '#ffd35a'
      rr(g, 64, 74, 26, 8, 3); g.fill(); rr(g, 64, 118, 26, 8, 3); g.fill()
      g.strokeStyle = '#ffd35a'; g.lineWidth = 3
      g.beginPath(); g.moveTo(77, 126); g.lineTo(77, 146); g.stroke()
      g.fillStyle = 'rgba(255,240,180,0.75)'
      g.beginPath(); g.ellipse(70, 96, 4, 10, 0.2, 0, 7); g.fill()
    } else if (kind === 'hay') {
      P = propCanvas(190, 130)
      const g = P.g
      g.strokeStyle = pal.line; g.lineWidth = 5
      g.fillStyle = '#e8c05a'
      g.beginPath(); g.moveTo(18, 116); g.quadraticCurveTo(96, 6, 174, 116); g.closePath(); g.fill(); g.stroke()
      g.strokeStyle = 'rgba(120,80,20,0.45)'; g.lineWidth = 3
      for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(44 + i * 26, 114); g.quadraticCurveTo(80 + i * 14, 70 + i * 6, 132 - i * 6, 70 + i * 10); g.stroke() }
      g.fillStyle = 'rgba(255,240,180,0.5)'
      g.beginPath(); g.ellipse(74, 62, 26, 10, -0.5, 0, 7); g.fill()
    } else if (kind === 'mushroom') {
      P = propCanvas(170, 160)
      const g = P.g
      const gr = g.createRadialGradient(85, 70, 8, 85, 70, 80)
      gr.addColorStop(0, 'rgba(180,255,160,0.45)'); gr.addColorStop(1, 'rgba(180,255,160,0)')
      g.fillStyle = gr; g.beginPath(); g.arc(85, 70, 80, 0, 7); g.fill()
      g.strokeStyle = pal.line; g.lineWidth = 5
      g.fillStyle = '#f2ead2'
      g.beginPath(); g.moveTo(64, 150); g.quadraticCurveTo(58, 96, 72, 80); g.lineTo(100, 80); g.quadraticCurveTo(112, 98, 106, 150); g.closePath(); g.fill(); g.stroke()
      g.fillStyle = pal.accent2
      g.beginPath(); g.moveTo(18, 86); g.quadraticCurveTo(30, 16, 85, 14); g.quadraticCurveTo(140, 16, 152, 86); g.quadraticCurveTo(85, 104, 18, 86); g.closePath(); g.fill(); g.stroke()
      g.fillStyle = '#fff1d0'
      for (const [x, y, r] of [[56, 48, 9], [92, 36, 11], [120, 60, 8], [76, 70, 6]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill() }
      g.fillStyle = 'rgba(255,255,255,0.35)'
      g.beginPath(); g.ellipse(58, 34, 20, 8, -0.5, 0, 7); g.fill()
    } else if (kind === 'rock') {
      P = propCanvas(190, 120)
      const g = P.g
      g.beginPath()
      g.moveTo(16, 112); g.lineTo(34, 56); g.lineTo(78, 24); g.lineTo(128, 34); g.lineTo(170, 82); g.lineTo(176, 112); g.closePath()
      outlined(g, pal, 5, pal.stone)
      g.fillStyle = pal.stoneHi
      g.beginPath(); g.moveTo(34, 56); g.lineTo(78, 24); g.lineTo(128, 34); g.lineTo(104, 54); g.lineTo(58, 62); g.closePath(); g.fill()
      g.strokeStyle = 'rgba(0,0,0,0.16)'; g.lineWidth = 3
      g.beginPath(); g.moveTo(104, 54); g.lineTo(112, 110); g.stroke()
    } else if (kind === 'banner') {
      P = propCanvas(140, 250)
      const g = P.g
      g.strokeStyle = pal.line; g.lineWidth = 5
      g.fillStyle = pal.wood; rr(g, 26, 30, 12, 218, 5); g.fill(); g.stroke()
      g.fillStyle = pal.accent2
      g.beginPath(); g.moveTo(38, 40); g.lineTo(120, 48); g.lineTo(108, 96); g.lineTo(120, 144); g.lineTo(38, 140); g.closePath()
      outlined(g, pal, 5, pal.accent2)
      g.fillStyle = pal.accent
      g.beginPath(); g.arc(74, 92, 17, 0, 7); g.fill()
      g.fillStyle = pal.line
      g.beginPath(); g.arc(69, 88, 3, 0, 7); g.fill(); g.beginPath(); g.arc(80, 88, 3, 0, 7); g.fill()
      g.beginPath(); g.arc(74, 94, 8, 0.2, Math.PI - 0.2); g.fill()
    } else if (kind === 'pillar' || kind === 'drapePillar') {
      P = propCanvas(160, 270)
      const g = P.g
      g.strokeStyle = pal.line; g.lineWidth = 5
      g.fillStyle = pal.stone
      rr(g, 30, 248, 100, 20, 6); g.fill(); g.stroke()
      rr(g, 44, 42, 72, 208, 6); g.fill(); g.stroke()
      rr(g, 24, 22, 112, 24, 6); g.fill(); g.stroke()
      g.fillStyle = pal.stoneHi
      for (const x of [56, 72, 88, 104]) rr(g, x, 48, 6, 196, 3), g.fill()
      g.fillStyle = 'rgba(0,0,0,0.12)'
      rr(g, 100, 48, 16, 196, 4); g.fill()
      if (kind === 'drapePillar') {
        g.fillStyle = ch === 6 ? '#4a2a7a' : '#6a2f8a'
        g.beginPath(); g.moveTo(28, 44); g.lineTo(132, 44); g.lineTo(120, 168); g.lineTo(104, 140); g.lineTo(88, 176); g.lineTo(72, 142); g.lineTo(56, 174); g.lineTo(40, 142); g.closePath()
        outlined(g, pal, 5, ch === 6 ? '#4a2a7a' : '#6a2f8a')
        g.fillStyle = pal.accent
        g.fillRect(26, 58, 108, 9)
      }
    } else if (kind === 'torch' || kind === 'candle') {
      P = propCanvas(120, 220)
      const g = P.g
      g.strokeStyle = pal.line; g.lineWidth = 5
      // 光晕
      const gr = g.createRadialGradient(60, 56, 4, 60, 56, 66)
      gr.addColorStop(0, 'rgba(255,200,110,0.62)'); gr.addColorStop(1, 'rgba(255,200,110,0)')
      g.fillStyle = gr; g.beginPath(); g.arc(60, 56, 66, 0, 7); g.fill()
      if (kind === 'torch') {
        g.fillStyle = '#3c3540'
        g.beginPath(); g.moveTo(44, 210); g.lineTo(54, 86); g.lineTo(66, 86); g.lineTo(76, 210); g.closePath(); g.fill(); g.stroke()
        rr(g, 38, 74, 44, 18, 6); outlined(g, pal, 5, '#5a5262')
      } else {
        g.fillStyle = pal.accent
        rr(g, 30, 196, 60, 14, 5); g.fill(); g.stroke()
        rr(g, 52, 96, 16, 104, 5); g.fill(); g.stroke()
        g.fillStyle = '#fff3d6'; rr(g, 48, 66, 24, 38, 5); g.fill(); g.stroke()
      }
      // 火焰
      g.fillStyle = '#ff9a3c'
      g.beginPath(); g.moveTo(60, 30); g.quadraticCurveTo(82, 58, 60, 76); g.quadraticCurveTo(38, 58, 60, 30); g.fill()
      g.fillStyle = '#ffe27a'
      g.beginPath(); g.moveTo(60, 48); g.quadraticCurveTo(71, 64, 60, 74); g.quadraticCurveTo(49, 64, 60, 48); g.fill()
    } else if (kind === 'crystal') {
      P = propCanvas(170, 200)
      const g = P.g
      const gr = g.createRadialGradient(85, 120, 10, 85, 120, 92)
      gr.addColorStop(0, 'rgba(190,140,255,0.4)'); gr.addColorStop(1, 'rgba(190,140,255,0)')
      g.fillStyle = gr; g.beginPath(); g.arc(85, 120, 92, 0, 7); g.fill()
      const shard = (pts, c1, c2) => {
        g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath()
        const lg = g.createLinearGradient(0, 30, 0, 190); lg.addColorStop(0, c1); lg.addColorStop(1, c2)
        outlined(g, pal, 5, lg)
      }
      shard([[86, 20], [118, 82], [104, 190], [64, 190], [50, 96]], '#a678e8', '#5a3aa0')
      shard([[44, 96], [64, 76], [76, 190], [36, 190]], '#c69aff', '#6e48b8')
      shard([[118, 90], [140, 110], [138, 190], [102, 190]], '#b488f0', '#6040a8')
      g.fillStyle = 'rgba(240,225,255,0.55)'
      g.beginPath(); g.moveTo(86, 30); g.lineTo(100, 84); g.lineTo(86, 150); g.lineTo(78, 86); g.closePath(); g.fill()
    } else if (kind === 'grassTuftFg' || kind === 'flowerFg' || kind === 'pebbleFg') {
      P = propCanvas(220, 150)
      const g = P.g
      const dark = ch === 3 || ch === 4 ? '#1c3a3a' : ch >= 5 ? '#241a42' : ch === 2 ? '#232a3e' : '#1e4224'
      const lite = ch === 3 || ch === 4 ? '#2f5a54' : ch >= 5 ? '#3a2c68' : ch === 2 ? '#36425e' : '#33643a'
      if (kind === 'pebbleFg') {
        g.fillStyle = dark
        g.beginPath(); g.ellipse(110, 132, 86, 34, 0, 0, 7); g.fill()
        g.fillStyle = lite
        g.beginPath(); g.ellipse(92, 116, 56, 20, -0.1, 0, 7); g.fill()
      } else if (kind === 'flowerFg') {
        g.strokeStyle = dark; g.lineWidth = 12; g.lineCap = 'round'
        g.beginPath(); g.moveTo(110, 150); g.quadraticCurveTo(104, 90, 108, 46); g.stroke()
        g.fillStyle = dark
        for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3 + 0.3; g.beginPath(); g.ellipse(108 + Math.cos(a) * 30, 44 + Math.sin(a) * 30, 26, 16, a, 0, 7); g.fill() }
        g.fillStyle = lite; g.beginPath(); g.arc(108, 44, 17, 0, 7); g.fill()
        g.fillStyle = dark
        g.beginPath(); g.ellipse(70, 134, 40, 14, -0.5, 0, 7); g.fill()
        g.beginPath(); g.ellipse(150, 136, 38, 13, 0.5, 0, 7); g.fill()
      } else {
        g.lineCap = 'round'
        for (let i = -3; i <= 3; i++) {
          g.strokeStyle = dark; g.lineWidth = 17
          const len = 96 - Math.abs(i) * 14
          g.beginPath(); g.moveTo(110 + i * 13, 150); g.quadraticCurveTo(110 + i * 20 + i * 8, 150 - len * 0.6, 110 + i * 26, 150 - len); g.stroke()
        }
        for (let i = -3; i <= 3; i++) {
          g.strokeStyle = lite; g.lineWidth = 6
          const len = 88 - Math.abs(i) * 14
          g.beginPath(); g.moveTo(110 + i * 13, 150); g.quadraticCurveTo(110 + i * 20 + i * 8, 150 - len * 0.6, 110 + i * 26, 150 - len); g.stroke()
        }
      }
    } else {
      P = propCanvas(80, 80)
    }
    return { c: P.c, w: P.w, h: P.h, ax: P.w / 2, ay: kind === 'grassTuftFg' || kind === 'flowerFg' || kind === 'pebbleFg' ? P.h - 4 : P.h - 4 }
  }

  function pickWeighted(rnd, list) {
    let tot = 0
    for (const it of list) tot += it[1]
    let r = rnd() * tot
    for (const it of list) { r -= it[1]; if (r <= 0) return it[0] }
    return list[list.length - 1][0]
  }

  function buildLayers() {
    LAYER_CFG.forEach((cfg, ch) => {
      let seed = 777 + ch * 131
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
      // 远景
      const farItems = []
      if (cfg.far === 'cloud' || cfg.far === 'cloudDark') {
        let x = 160
        while (x < 3000) { farItems.push({ x, y: 22 + rnd() * 96, sc: 0.42 + rnd() * 0.42, fl: rnd() }); x += 440 + rnd() * 420 }
      } else {
        let x = 120
        while (x < 2600) { farItems.push({ x, y: 40 + rnd() * 160, sc: 0.42 + rnd() * 0.5, fl: rnd() }); x += 320 + rnd() * 320 }
      }
      // 中景：像马里奥的丘陵/灌木那样小而密、压到背景层，间距拉开避免挡判定
      const midItems = []
      let mx = 100
      while (mx < 3000) {
        const kind = pickWeighted(rnd, cfg.mid)
        const sc = 0.52 + rnd() * 0.28
        const wide = { treeRound: 230, archTree: 230, treePine: 190, bush: 190, flowers: 150, fence: 210, lantern: 120, hay: 190, mushroom: 170, rock: 190, banner: 140, pillar: 160, drapePillar: 160, torch: 120, candle: 120, crystal: 170 }[kind] || 160
        midItems.push({ x: mx, kind, sc, fl: rnd() })
        mx += wide * sc * (1.4 + rnd() * 1.5)
      }
      // 前景：更稀，只在底边露头
      const nearItems = []
      let nx = 180
      while (nx < 1500) {
        const kind = pickWeighted(rnd, cfg.near)
        nearItems.push({ x: nx, kind, sc: 0.58 + rnd() * 0.34, fl: rnd() })
        nx += 380 + rnd() * 460
      }
      const periodFar = cfg.far === 'cloud' || cfg.far === 'cloudDark' ? 3000 : 2600
      const periodMid = 3000, periodNear = 1500
      LAYERS[ch] = {
        cfg,
        far: { period: periodFar, speed: 0.11, items: farItems, alpha: cfg.farAlpha != null ? cfg.farAlpha : 0.88 },
        mid: { period: periodMid, speed: 0.35, items: midItems },
        near: { period: periodNear, speed: 1.35, items: nearItems }
      }
      // 预渲染每章中景/前景用到的贴图
      for (const it of midItems) { const key = it.kind + ':' + ch; if (!SPR['prop:' + key]) SPR['prop:' + key] = makeProp(it.kind, ch) }
      for (const it of nearItems) { const key = it.kind + ':fg:' + ch; if (!SPR['prop:' + key]) SPR['prop:' + key] = makeProp(it.kind, ch) }
      if (cfg.far) { const key = cfg.far + ':far'; if (!SPR['prop:' + key]) SPR['prop:' + key] = makeProp(cfg.far, ch) }
    })
  }

  /* 画一层视差装饰。worldX 与地面滚动量一致；waves 为 [{x, age, power}]，用于"参与感"弹跳 */
  function drawLayers(ctx, ch, layer, worldX, t, waves) {
    const L = LAYERS[ch]
    if (!L) return
    const def = L[layer]
    const period = def.period
    const speed = def.speed
    const off = (((worldX * speed) % period) + period) % period
    const isFar = layer === 'far', isMid = layer === 'mid'
    for (let i = 0; i < def.items.length; i++) {
      const it = def.items[i]
      const meta = SPR['prop:' + (isFar ? L.cfg.far + ':far' : isMid ? it.kind + ':' + ch : it.kind + ':fg:' + ch)]
      if (!meta) continue
      for (let k = -1; k <= 1; k++) {
        const sx = it.x - off + k * period
        if (sx < -220 || sx > W + 220) continue
        let y = it.y, sc = it.sc, rot = 0, sy2 = 1, sx2 = 1
        if (isFar) {
          y += Math.sin(t * 0.5 + it.fl * 6.28) * 5
          if (L.cfg.far === 'glowWarm' || L.cfg.far === 'glowPurple') sc *= 1 + 0.08 * Math.sin(t * 1.7 + it.fl * 5)
        } else if (isMid) {
          // 自然摇曳 + 主角动作波（跳跃/落地/踩怪/大笑时附近装饰被震得弹起、压扁）
          let bump = 0
          if (waves && waves.length) {
            for (let w = 0; w < waves.length; w++) {
              const wv = waves[w]
              const dx = (sx + 20) - wv.x
              const gs = Math.exp(-(dx * dx) / 45000)
              if (gs > 0.04) bump += gs * Math.exp(-wv.age * 4.4) * Math.sin(wv.age * 21) * wv.power
            }
          }
          const sway = Math.sin(t * 1.5 + it.fl * 6.28) * 0.016 * (L.cfg.sway || 1)
          rot = sway + bump * 0.05
          sy2 = 1 - bump * 0.09
          sx2 = 1 + bump * 0.06
          y += bump * 9
        } else {
          // 前景：更快掠过，轻微摇曳
          rot = Math.sin(t * 2.1 + it.fl * 6.28) * 0.03
          y = it.y
        }
        ctx.save()
        ctx.translate(sx, y)
        ctx.rotate(rot)
        ctx.scale(sc * sx2, sc * sy2)
        ctx.globalAlpha *= isFar ? def.alpha : isMid ? 0.86 : 0.9
        ctx.drawImage(meta.c, -meta.ax, -meta.ay)
        ctx.restore()
      }
    }
  }
  // 中景与地面之间的薄雾，让装饰退到主角后面
  function drawMidHaze(ctx, ch) {
    const pal = PROP_PAL[ch]
    const g = ctx.createLinearGradient(0, 380, 0, 606)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(0.45, pal.haze)
    g.addColorStop(0.72, pal.haze)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 380, W, 230)
  }
  function buildNearAnchors() {
    // 前景锚点低于画面底边，只露草尖/花瓣/石顶
    for (const L of LAYERS) for (const it of L.near.items) it.y = 764
    for (const L of LAYERS) for (const it of L.mid.items) it.y = 576
    for (const L of LAYERS) for (const it of L.far.items) it.y = it.y
  }

  root.NKGfx = {
    W, H, GROUND_TOP, IMG, SPR, BG, TILES, GROUND_CFG, FONT,
    loadAll, build, txt, textW, rr, shadow,
    drawBackdrop, drawGrade, drawGround, drawDecor, drawLayers, drawMidHaze, LAYERS,
    drawHero, drawObstacle, drawGate, drawPickup, drawPowerups: makePowerups, icon, makeCoin, shadow
  }
})(typeof window !== 'undefined' ? window : this)
