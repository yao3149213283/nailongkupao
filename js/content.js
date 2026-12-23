/* 奶龙酷跑 · 内容与数值配置（纯数据 + 图案生成器，无 DOM 依赖，Node 可直接 require）
 * 坐标约定：世界横向像素 x 向右；地面基线 GROUND_Y；物体 x 为世界中心；高度 y 为「离地高度」。
 * 速度换算：PX_PER_M 像素 = 1 米。
 */
;(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else root.NKContent = factory()
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  const VIEW = { W: 1280, H: 720 }
  const WORLD = {
    GROUND_Y: 646,
    HERO_X: 470, // 主角初始站位：画面中间偏左（1280 的约 37%），给前方留出预判距离
    PX_PER_M: 12,
    SPAWN_AHEAD: 1360, // 提前多少像素生成下一组图案
    CULL_BACK: 280
  }

  const PHYS = {
    G: 2900,
    jumpV: 1030,
    djV: 930,
    fastFall: 1900, // 空中按住滑铲：轻轻加点下坠速度
    maxFall: 1750,
    standW: 50,
    standH: 114,
    slideW: 84,
    slideH: 50,
    slideTime: 0.62, // 仅供旧逻辑/动画参考；现为"按住持续、松开即起"
    slideCd: 0.1,
    bufferJump: 0.14,
    bufferSlide: 0.16,
    airSlideIntent: 0.6, // 空中按住滑铲时保持的"落地即滑铲"意图
    stompV: 930, // 踩中小怪后的弹起速度
    stompMargin: 30 // 脚底在障碍顶端上方多少像素内算踩中
  }

  const RULES = {
    coinScore: 5,
    coinEnergy: 1.6,
    startEnergy: 35,
    energyMax: 100,
    magnetTime: 8,
    magnetRadius: 340,
    shieldTime: 8,
    laughTime: 5.0,
    laughSpeedMul: 1.2,
    laughScoreMul: 2,
    laughSmashScore: 20,
    reviveCost: 40,
    reviveInv: 2.2,
    comboWindow: 0.9,
    canEnergy: 30,
    canScore: 100,
    magnetScore: 15,
    shieldScore: 15,
    speedCap: 1050,
    speedPerM: 0.085, // 每前进 1 米，速度增加 0.085 px/s（连续、跨章不回落）
    speedPerLoop: 44,
    chapterRamp: 0.08,
    startSpeed: 470,
    // —— 奖励机制 ——
    chestFirstM: 190, // 第一只里程宝箱出现的位置（米）
    chestEveryM: 230, // 之后每 ~230 米一只（±8% 随机浮动）
    chestCoins: 30, // 宝箱直接奖励的奶糖
    chestScore: 100,
    chestEnergy: 20,
    rewardTime: 4.2, // 奖励时间（得分 ×1.5）
    rewardScoreMul: 1.5,
    rewardCoins: 14, // 奖励时间奶糖雨数量
    comboEnergyEvery: 20, // 每 20 连收额外 +6 能量
    comboEnergy: 6,
    // —— 踩怪 ——
    stompScore: 15,
    stompEnergy: 3,
    // —— 被障碍顶住（不再一击必死）——
    pushDeathX: -46, // 主角被顶到画面左缘之外（脚底屏幕 x 小于此值）才判死亡
    blockSlow: 0.85, // 被顶住时相机推进略放慢，留出挣脱时间
    recoverDelay: 0.42, // 脱离阻挡后原地缓一拍，再自动加速跑回原位
    catchUpRate: 1.12, // 追回时的额外速度倍率（乘以当前速度）
    catchUpBase: 150, // 追回基础速度（px/s）
    pushMax: 1600,
    // —— 地形与加速 ——
    boostTime: 2.4, // 加速带持续
    boostMul: 1.34, // 加速带速度倍率（冲刺期间同时撞碎沿途障碍）
    boostSmashScore: 12,
    padFirstM: 120, // 第一条加速带位置（米，带随机浮动）
    padEveryM: 235, // 之后每 ~235 米一条
    // —— 守关 BOSS（至少每 1 万米出现一次）——
    bossEveryM: 10000, // 每隔多少米出现一个守关 BOSS（第一个在 10000 米，之后 20000、30000…）
    bossBase: 8, // 蓄力所需点击次数 = bossBase + 已击败 BOSS 数 × bossNeedPerStage
    bossNeedPerStage: 2,
    bossScore: 200, // 击败奖励基础分（+ 第几关 × bossScorePerChapter）
    bossScorePerChapter: 60,
    bossEnergy: 20, // 击败回复的大笑能量
    bossInv: 1.2, // 击败后短暂无敌，重新起步更安心
    bossClearAhead: 760 // 开打前清出多长的安全跑道（像素）
  }

  // 障碍物：ground 贴地；air 悬空。hit 为宽容后的判定盒（比贴图略小）。
  // 规则属性：stompable=可踩头顶；lethal=正面/碰到直接出局（默认）；blockOnly=不秒死，被顶住后退直到顶出画面（仅落闸）
  const OBSTACLES = {
    crate: { name: '木箱', img: 'ob-crate', dw: 88, dh: 76, kind: 'ground', hw: 34, top: 66, tip: '跳过木箱，或从上方踩扁它', stompable: true },
    bomber: { name: '发条炸弹', img: 'ob-bomber', dw: 78, dh: 86, kind: 'ground', hw: 29, top: 66, tip: '跳过发条炸弹，或从上方踩扁它', stompable: true },
    penguin: { name: '凑企鹅', img: 'ob-penguin', dw: 56, dh: 100, kind: 'ground', hw: 21, top: 86, tip: '跳过凑企鹅，或从上方踩扁它', stompable: true },
    bell: { name: '摇铃怪', img: 'ob-bell', dw: 68, dh: 110, kind: 'ground', hw: 25, top: 92, tip: '跳过摇铃怪，或从上方踩扁它', stompable: true },
    shooter: { name: '紫帽法师', img: 'ob-shooter', dw: 72, dh: 126, kind: 'ground', hw: 25, top: 110, tip: '跳过紫帽法师，或从上方踩扁它', stompable: true },
    dog: { name: '刀盾狗', img: 'ob-dog', dw: 136, dh: 94, kind: 'ground', hw: 56, top: 76, tip: '跳过刀盾狗，或从上方踩扁它', stompable: true },
    hammer: { name: '重锤怪', img: 'ob-hammer', dw: 100, dh: 132, kind: 'ground', hw: 40, top: 112, tip: '跳过重锤怪，或从上方踩扁它', stompable: true },
    shield: { name: '盾卫', img: 'ob-shield', dw: 92, dh: 124, kind: 'ground', hw: 34, top: 104, tip: '跳过盾卫，或从上方踩扁它', stompable: true },
    chaser: { name: '追风胖墩', img: 'ob-chaser', dw: 102, dh: 154, kind: 'ground', hw: 38, top: 134, tip: '用力跳过追风胖墩，或从上方踩扁它', stompable: true },
    gate: { name: '落闸', kind: 'air', dw: 184, dh: 552, hw: 80, bottom: 552, top: 0, tip: '按住 ↓ / 滑铲键持续滑过落闸；被挡住就按住滑铲脱身', draw: 'gate', blockOnly: true },
    fly: { name: '黑化企鹅', img: 'ob-penguin-rage', kind: 'air', dw: 128, dh: 116, hw: 38, bottom: 566, top: 470, tip: '按住 ↓ 滑铲躲开黑化企鹅，或从上方踩扁它', float: 1, stompable: true }
  }

  const PICKUPS = {
    coin: { name: '奶糖', r: 24, dw: 40, dh: 40 },
    magnet: { name: '磁铁', r: 40, dw: 74, dh: 74 },
    shield: { name: '护盾', r: 42, dw: 76, dh: 76 },
    can: { name: '黄桃罐头', r: 42, dw: 70, dh: 70 },
    chest: { name: '里程宝箱', r: 46, dw: 84, dh: 84 },
    boost: { name: '加速带', r: 52, dw: 150, dh: 34 }
  }

  // 图案生成辅助：S 为速度缩放（当前速度 / 540），保证不同速度下时间窗口一致。
  const REF_SPEED = 540
  function arc(cx, half, peak, n, y0) {
    const out = []
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1)
      out.push({ kind: 'coin', dx: cx - half + 2 * half * t, y: y0 + (peak - y0) * Math.sin(Math.PI * t) })
    }
    return out
  }
  function line(x0, x1, n, y) {
    const out = []
    for (let i = 0; i < n; i++) out.push({ kind: 'coin', dx: n === 1 ? x0 : x0 + ((x1 - x0) * i) / (n - 1), y })
    return out
  }
  function pick(kind, dx, y) {
    return { kind, dx, y }
  }

  // 每个图案：build(S) -> { obs:[{type, dx}], picks:[{kind,dx,y}], span, gap }
  const PATTERNS = [
    {
      id: 'coin_run', tier: 0, build(S) {
        return { obs: [], picks: line(0, 300 * S, 8, 58), span: 300 * S, gap: 0.42 }
      }
    },
    {
      id: 'crate_arc', tier: 0, build(S) {
        return { obs: [{ type: 'crate', dx: 0 }], picks: arc(0, 108 * S, 198, 5, 58), span: 40, gap: 0.82 }
      }
    },
    {
      id: 'penguin_arc', tier: 0, build(S) {
        return { obs: [{ type: 'penguin', dx: 0 }], picks: arc(0, 94 * S, 180, 4, 58), span: 30, gap: 0.8 }
      }
    },
    {
      id: 'bomber_bounce', tier: 0, build(S) {
        return { obs: [{ type: 'bomber', dx: 0 }], picks: arc(0, 108 * S, 198, 5, 58), span: 40, gap: 0.85 }
      }
    },
    {
      id: 'bell_arc', tier: 0, build(S) {
        return { obs: [{ type: 'bell', dx: 0 }], picks: arc(0, 104 * S, 196, 5, 58), span: 35, gap: 0.85 }
      }
    },
    {
      id: 'beam_low', tier: 1, build(S) {
        return {
          obs: [{ type: 'gate', dx: 0 }],
          picks: [...line(-158 * S, -118 * S, 2, 58), ...line(-72 * S, 72 * S, 5, 40)],
          span: 84 * S, gap: 0.86
        }
      }
    },
    {
      id: 'greedy_arc', tier: 1, build(S) {
        const ys = [62, 152, 250, 322, 322, 250, 152, 62]
        const picks = ys.map((y, i) => ({ kind: 'coin', dx: (-168 + i * 48) * S, y }))
        return { obs: [{ type: 'crate', dx: 0 }], picks, span: 40, gap: 0.95 }
      }
    },
    {
      id: 'rhythm_two', tier: 1, build(S) {
        return {
          obs: [{ type: 'penguin', dx: 0 }, { type: 'penguin', dx: 392 * S }],
          picks: [...arc(0, 84 * S, 178, 3, 60), ...arc(392 * S, 84 * S, 178, 3, 60)],
          span: 430 * S, gap: 0.86
        }
      }
    },
    {
      id: 'dog_wide', tier: 2, build(S) {
        return { obs: [{ type: 'dog', dx: 0 }], picks: arc(0, 134 * S, 204, 6, 60), span: 60, gap: 0.9 }
      }
    },
    {
      id: 'hammer_tall', tier: 2, build(S) {
        return { obs: [{ type: 'hammer', dx: 0 }], picks: arc(0, 112 * S, 216, 5, 58), span: 45, gap: 0.9 }
      }
    },
    {
      id: 'shooter_arc', tier: 2, build(S) {
        return { obs: [{ type: 'shooter', dx: 0 }], picks: arc(0, 108 * S, 212, 5, 58), span: 40, gap: 0.88 }
      }
    },
    {
      id: 'beam_then_crate', tier: 2, build(S) {
        return {
          obs: [{ type: 'gate', dx: 0 }, { type: 'crate', dx: 396 * S }],
          picks: [...line(-62 * S, 62 * S, 4, 40), ...arc(396 * S, 92 * S, 192, 4, 58)],
          span: 440 * S, gap: 1.0
        }
      }
    },
    {
      id: 'crate_then_beam', tier: 2, build(S) {
        return {
          obs: [{ type: 'crate', dx: 0 }, { type: 'gate', dx: 420 * S }],
          picks: [...arc(0, 92 * S, 190, 4, 58), ...line((-40 + 40 * 0 + 0) * S, 40 * S, 3, 40)].map((p, i) => {
            if (i >= 4) p.dx += 420 * S
            return p
          }),
          span: 460 * S, gap: 1.0
        }
      }
    },
    {
      id: 'two_beams', tier: 3, build(S) {
        const p1 = line(-52 * S, 52 * S, 3, 40)
        const p2 = line(500 * S - 52 * S, 500 * S + 52 * S, 3, 40)
        return { obs: [{ type: 'gate', dx: 0 }, { type: 'gate', dx: 500 * S }], picks: [...p1, ...p2], span: 560 * S, gap: 0.95 }
      }
    },
    {
      id: 'fly_low', tier: 3, build(S) {
        return {
          obs: [{ type: 'fly', dx: 0 }],
          picks: [...line(-142 * S, -102 * S, 2, 58), ...line(-64 * S, 64 * S, 4, 42)],
          span: 60, gap: 0.88
        }
      }
    },
    {
      id: 'fly_then_crate', tier: 3, build(S) {
        return {
          obs: [{ type: 'fly', dx: 0 }, { type: 'crate', dx: 430 * S }],
          picks: [...line(-58 * S, 58 * S, 4, 42), ...arc(430 * S, 92 * S, 192, 4, 58)],
          span: 470 * S, gap: 1.0
        }
      }
    },
    {
      id: 'crate_beam_crate', tier: 3, build(S) {
        return {
          obs: [{ type: 'crate', dx: 0 }, { type: 'gate', dx: 420 * S }, { type: 'crate', dx: 850 * S }],
          picks: [...arc(0, 84 * S, 186, 3, 58), ...line(420 * S - 52 * S, 420 * S + 52 * S, 3, 40), ...arc(850 * S, 84 * S, 186, 3, 58)],
          span: 890 * S, gap: 1.05
        }
      }
    },
    {
      id: 'dog_then_beam', tier: 3, build(S) {
        return {
          obs: [{ type: 'dog', dx: 0 }, { type: 'gate', dx: 470 * S }],
          picks: [...arc(0, 110 * S, 196, 4, 58), ...line(470 * S - 52 * S, 470 * S + 52 * S, 3, 40)],
          span: 510 * S, gap: 1.0
        }
      }
    },
    {
      id: 'chaser_high', tier: 4, build(S) {
        return { obs: [{ type: 'chaser', dx: 0 }], picks: arc(0, 128 * S, 238, 6, 60), span: 50, gap: 0.95 }
      }
    },
    {
      id: 'hammer_dog', tier: 4, build(S) {
        return {
          obs: [{ type: 'hammer', dx: 0 }, { type: 'dog', dx: 440 * S }],
          picks: [...arc(0, 96 * S, 206, 4, 58), ...arc(440 * S, 100 * S, 198, 4, 60)],
          span: 500 * S, gap: 1.0
        }
      }
    },
    {
      id: 'greed_trap', tier: 4, build(S) {
        const ys = [62, 150, 246, 318, 318, 246, 150, 62]
        const picks = [...ys.map((y, i) => ({ kind: 'coin', dx: (-168 + i * 48) * S, y })), ...arc(540 * S, 84 * S, 180, 3, 60)]
        return { obs: [{ type: 'crate', dx: 0 }, { type: 'penguin', dx: 540 * S }], picks, span: 580 * S, gap: 1.0 }
      }
    },
    {
      id: 'triple_mix', tier: 4, build(S) {
        return {
          obs: [{ type: 'penguin', dx: 0 }, { type: 'gate', dx: 390 * S }, { type: 'crate', dx: 770 * S }],
          picks: [...arc(0, 78 * S, 172, 3, 60), ...line(390 * S - 48 * S, 390 * S + 48 * S, 3, 40), ...arc(770 * S, 84 * S, 186, 3, 58)],
          span: 810 * S, gap: 1.05
        }
      }
    },
    {
      id: 'zigzag_3', tier: 3, build(S) {
        // 企鹅 → 企鹅 → 落闸：两次点跳接滑铲
        return {
          obs: [{ type: 'penguin', dx: 0 }, { type: 'penguin', dx: 380 * S }, { type: 'gate', dx: 780 * S }],
          picks: [...arc(0, 82 * S, 172, 3, 60), ...arc(380 * S, 82 * S, 172, 3, 60), ...line(780 * S - 52 * S, 780 * S + 52 * S, 3, 40)],
          span: 820 * S, gap: 1.05
        }
      }
    },
    {
      id: 'gate_then_fly', tier: 4, build(S) {
        // 落闸 → 黑化企鹅：连续两次滑铲
        return {
          obs: [{ type: 'gate', dx: 0 }, { type: 'fly', dx: 470 * S }],
          picks: [...line(-52 * S, 52 * S, 3, 40), ...line(470 * S - 56 * S, 470 * S + 56 * S, 4, 42)],
          span: 510 * S, gap: 1.02
        }
      }
    },
    {
      id: 'tall_pair', tier: 4, build(S) {
        // 重锤怪 → 追风胖墩：两次高跳
        return {
          obs: [{ type: 'hammer', dx: 0 }, { type: 'chaser', dx: 450 * S }],
          picks: [...arc(0, 92 * S, 206, 4, 58), ...arc(450 * S, 122 * S, 236, 5, 60)],
          span: 500 * S, gap: 1.02
        }
      }
    },
    {
      id: 'greed_trap_big', tier: 5, build(S) {
        // 大号贪心陷阱：高空十连奶糖诱惑，落地后连着两只障碍
        const ys = [62, 150, 244, 316, 340, 340, 316, 244, 150, 62]
        const picks = [...ys.map((y, i) => ({ kind: 'coin', dx: (-196 + i * 43) * S, y })), ...arc(600 * S, 84 * S, 180, 3, 60), ...arc(960 * S, 84 * S, 186, 3, 58)]
        return { obs: [{ type: 'crate', dx: 0 }, { type: 'penguin', dx: 600 * S }, { type: 'crate', dx: 960 * S }], picks, span: 1000 * S, gap: 1.05 }
      }
    },
    {
      id: 'slalom', tier: 5, build(S) {
        // 跳 → 滑 → 滑 → 跳：完整连招串
        return {
          obs: [{ type: 'crate', dx: 0 }, { type: 'gate', dx: 420 * S }, { type: 'fly', dx: 840 * S }, { type: 'penguin', dx: 1260 * S }],
          picks: [...arc(0, 84 * S, 186, 3, 58), ...line(420 * S - 48 * S, 420 * S + 48 * S, 3, 40), ...line(840 * S - 52 * S, 840 * S + 52 * S, 3, 42), ...arc(1260 * S, 80 * S, 172, 3, 60)],
          span: 1300 * S, gap: 1.08
        }
      }
    }
  ]
  const PATTERN = {}
  PATTERNS.forEach((p) => (PATTERN[p.id] = p))

  // 章节：背景、地面取色带、速度、长度（米）、图案池（id→权重）、首个教学图案、氛围
  const CHAPTERS = [
    {
      name: '奶笑村', sub: '阳光广场 · 轻松开跑', bg: 'bg-village', speed: 470, len: 560,
      pool: { coin_run: 2, crate_arc: 3, penguin_arc: 2, bomber_bounce: 2, bell_arc: 2 }, teach: null,
      hardPool: { crate_arc: 1, penguin_arc: 1, bomber_bounce: 1, bell_arc: 1, beam_low: 2, greedy_arc: 1, rhythm_two: 2, dog_wide: 1, hammer_tall: 1, beam_then_crate: 2, crate_then_beam: 2, zigzag_3: 1 },
      mood: 'sunny', particles: 'petal', ground: { srcY: 500, srcH: 152, fade: 30, tint: 'rgba(255,236,190,0.10)' },
      vignette: 'rgba(70,40,10,0.10)', skyTint: 'rgba(255,240,200,0.05)'
    },
    {
      name: '咕嘎小径', sub: '林间光影 · 学会滑铲', bg: 'bg-forest', speed: 512, len: 580,
      pool: { coin_run: 1, crate_arc: 2, penguin_arc: 1, bomber_bounce: 1, bell_arc: 1, beam_low: 3, greedy_arc: 2, rhythm_two: 2 }, teach: 'beam_low',
      hardPool: { beam_low: 2, greedy_arc: 1, rhythm_two: 2, dog_wide: 2, hammer_tall: 1, beam_then_crate: 2, crate_then_beam: 2, two_beams: 1, zigzag_3: 1, fly_low: 1 },
      mood: 'forest', particles: 'spore', ground: { srcY: 520, srcH: 152, fade: 30, tint: 'rgba(160,230,150,0.10)' },
      vignette: 'rgba(10,40,20,0.16)', skyTint: 'rgba(150,255,190,0.04)'
    },
    {
      name: '刀盾山道', sub: '乱石长阶 · 连续起跳', bg: 'bg-mountain', speed: 556, len: 620,
      pool: { crate_arc: 1, beam_low: 2, greedy_arc: 1, rhythm_two: 2, dog_wide: 2, hammer_tall: 2, shooter_arc: 2, beam_then_crate: 2, crate_then_beam: 2, zigzag_3: 1 }, teach: 'beam_then_crate',
      hardPool: { beam_low: 1, greedy_arc: 1, rhythm_two: 2, dog_wide: 2, hammer_tall: 2, beam_then_crate: 2, crate_then_beam: 2, fly_then_crate: 2, zigzag_3: 2, two_beams: 1 },
      mood: 'dusk', particles: 'dust', ground: { srcY: 512, srcH: 152, fade: 30, tint: 'rgba(150,165,205,0.12)' },
      vignette: 'rgba(10,20,50,0.22)', skyTint: 'rgba(120,150,220,0.05)'
    },
    {
      name: '风暴断桥', sub: '雷雨交加 · 滑跳连招', bg: 'bg-bridge', speed: 600, len: 660,
      pool: { beam_low: 1, greedy_arc: 1, dog_wide: 1, hammer_tall: 1, beam_then_crate: 2, crate_then_beam: 2, two_beams: 2, fly_then_crate: 2, fly_low: 1, dog_then_beam: 2, zigzag_3: 1, gate_then_fly: 1 }, teach: 'fly_low',
      hardPool: { greedy_arc: 1, dog_wide: 1, hammer_tall: 1, beam_then_crate: 2, crate_then_beam: 2, two_beams: 2, fly_then_crate: 2, dog_then_beam: 2, zigzag_3: 2, gate_then_fly: 2, crate_beam_crate: 2 },
      mood: 'storm', particles: 'rain', ground: { srcY: 492, srcH: 152, fade: 30, tint: 'rgba(140,150,200,0.16)' },
      vignette: 'rgba(8,10,40,0.28)', skyTint: 'rgba(110,120,220,0.06)'
    },
    {
      name: '禁声堡垒', sub: '旗帜猎猎 · 节奏加快', bg: 'bg-courtyard', speed: 644, len: 700,
      pool: { greedy_arc: 1, beam_then_crate: 2, crate_then_beam: 2, fly_then_crate: 2, crate_beam_crate: 2, dog_then_beam: 1, hammer_dog: 2, two_beams: 1, zigzag_3: 1, gate_then_fly: 2, tall_pair: 2 }, teach: 'crate_beam_crate',
      hardPool: { crate_then_beam: 1, fly_then_crate: 2, crate_beam_crate: 2, dog_then_beam: 2, hammer_dog: 2, gate_then_fly: 2, tall_pair: 2, chaser_high: 2, greed_trap: 1, zigzag_3: 1 },
      mood: 'overcast', particles: 'dust', ground: { srcY: 498, srcH: 152, fade: 30, tint: 'rgba(180,190,200,0.10)' },
      vignette: 'rgba(30,30,45,0.18)', skyTint: 'rgba(200,215,235,0.04)'
    },
    {
      name: '肃静大殿', sub: '烛火长廊 · 高阶连招', bg: 'bg-hall', speed: 678, len: 760,
      pool: { crate_then_beam: 1, fly_then_crate: 2, crate_beam_crate: 2, dog_then_beam: 2, hammer_dog: 2, chaser_high: 2, greed_trap: 1, two_beams: 1, gate_then_fly: 1, tall_pair: 2, greed_trap_big: 1 }, teach: 'greed_trap',
      hardPool: { fly_then_crate: 1, crate_beam_crate: 2, dog_then_beam: 2, hammer_dog: 2, chaser_high: 2, greed_trap: 2, gate_then_fly: 2, tall_pair: 2, greed_trap_big: 2, slalom: 1 },
      mood: 'warm', particles: 'ember', ground: { srcY: 520, srcH: 148, fade: 32, tint: 'rgba(255,190,140,0.12)' },
      vignette: 'rgba(40,10,40,0.20)', skyTint: 'rgba(255,190,130,0.05)'
    },
    {
      name: '无声王座', sub: '魔王殿前 · 极速冲刺', bg: 'bg-throne', speed: 712, len: 880,
      pool: { fly_then_crate: 2, crate_beam_crate: 2, dog_then_beam: 2, hammer_dog: 2, chaser_high: 2, greed_trap: 2, triple_mix: 1, two_beams: 1, gate_then_fly: 2, tall_pair: 2, greed_trap_big: 2, slalom: 1 }, teach: 'chaser_high',
      hardPool: { fly_then_crate: 1, crate_beam_crate: 2, dog_then_beam: 2, hammer_dog: 2, chaser_high: 2, greed_trap: 2, gate_then_fly: 2, tall_pair: 2, greed_trap_big: 2, slalom: 2, triple_mix: 1 },
      mood: 'royal', particles: 'mote', ground: { srcY: 522, srcH: 148, fade: 32, tint: 'rgba(190,150,255,0.12)' },
      vignette: 'rgba(15,5,40,0.30)', skyTint: 'rgba(170,130,255,0.05)'
    }
  ]
  // 清理占位键
  delete CHAPTERS[4].pool.dog_then_beam2

  let ACC = 0
  CHAPTERS.forEach((c) => { c.startM = ACC; ACC += c.len; c.endM = ACC })
  const LOOP_LEN = ACC

  // 章节进度 -> {loop, chapter, inChapter(0..1), chapterM}
  function locate(distM) {
    const loop = Math.floor(distM / LOOP_LEN)
    const inLoop = distM - loop * LOOP_LEN
    let ci = CHAPTERS.length - 1
    for (let i = 0; i < CHAPTERS.length; i++) if (inLoop < CHAPTERS[i].endM) { ci = i; break }
    const c = CHAPTERS[ci]
    return { loop, chapter: ci, inChapter: Math.min(1, Math.max(0, (inLoop - c.startM) / c.len)) }
  }

  // 当前基础速度（px/s）：随距离连续递增并在上限封顶，跨章与跨轮都不回落
  function speedAt(distM) {
    return Math.min(RULES.speedCap, RULES.startSpeed + RULES.speedPerM * Math.max(0, distM))
  }

  // —— 守关 BOSS（每段路程尽头登场；击败后进入下一关）——
  // img 取自离线素材里的小怪/魔王立绘，放大 + 妖气光环当作 BOSS 立绘
  const BOSSES = [
    { name: '发条爆破王', img: 'ob-bomber', title: '奶笑村守关', taunt: '轰隆隆——想过我这关？先连点空格！' },
    { name: '黑化企鹅首领', img: 'ob-penguin-rage', title: '咕嘎小径守关', taunt: '咕嘎嘎！滑铲也躲不过我的蓄力冲击！' },
    { name: '刀盾狗将军', img: 'ob-dog', title: '刀盾山道守关', taunt: '汪汪！山道尽头就是我的营地！' },
    { name: '紫帽大法师', img: 'ob-shooter', title: '风暴断桥守关', taunt: '风暴为我助威，你过不了这座桥！' },
    { name: '重锤督军', img: 'ob-hammer', title: '禁声堡垒守关', taunt: '禁声！在我的堡垒里只准听锤声！' },
    { name: '盾卫统领', img: 'ob-shield', title: '肃静大殿守关', taunt: '大殿之前，盾墙不倒！' },
    { name: '偷笑魔王', img: 'boss-laugh', title: '无声王座守关', taunt: '哈哈哈……奶龙，你终于走到我面前了！' }
  ]

  // 提示文案（每章首遇新机制时给一条短提示）
  const TEACH_HINT = {
    1: { text: '看到落闸 → 按住 ↓ / 滑铲键持续滑过去，松开即起身', icon: 'slide' },
    2: { text: '小怪正面碰到直接出局；从上方踩下去能把它踩扁并弹起', icon: 'stomp' },
    3: { text: '黑化企鹅贴地飞来 → 按住滑铲躲开（也能从上方踩扁）', icon: 'slide' },
    4: { text: '跳、滑、跳！ 小怪正面碰不得，落闸要按住滑铲钻过去', icon: 'combo' },
    5: { text: '踩上加速带会冲刺提速，还能撞碎沿途障碍；头顶的奶糖要二段跳才够得着', icon: 'jump' },
    6: { text: '最后一章：稳住节奏，别贪高处的奶糖', icon: 'combo' }
  }

  // —— 每日任务（按日期字符串做种子，从池中抽 3 个；进度只增不减）——
  const MISSION_POOL = [
    { id: 'dist', name: '单局跑过 {n} 米', target: 500, reward: 30, metric: 'dist' },
    { id: 'coins', name: '单局收集 {n} 个奶糖', target: 70, reward: 30, metric: 'coins' },
    { id: 'laugh', name: '单局触发 {n} 次超级大笑', target: 2, reward: 40, metric: 'laughs' },
    { id: 'combo', name: '单局达成 {n} 连收', target: 30, reward: 35, metric: 'maxCombo' },
    { id: 'chest', name: '单局吃到 {n} 个里程宝箱', target: 2, reward: 30, metric: 'chests' },
    { id: 'score', name: '单局得分达到 {n}', target: 3000, reward: 40, metric: 'score' },
    { id: 'runs', name: '今天跑满 {n} 局', target: 3, reward: 25, metric: 'runs' }
  ]
  function pickDailyMissions(dateStr) {
    let seed = 2166136261
    for (let i = 0; i < dateStr.length; i++) { seed ^= dateStr.charCodeAt(i); seed = Math.imul(seed, 16777619) >>> 0 }
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
    const pool = MISSION_POOL.slice()
    const out = []
    for (let k = 0; k < 3 && pool.length; k++) {
      const i = Math.floor(rnd() * pool.length)
      const m = pool.splice(i, 1)[0]
      out.push({ id: m.id, metric: m.metric, target: m.target, reward: m.reward, prog: 0, claimed: false, name: m.name.replace('{n}', String(m.target)) })
    }
    return out
  }

  return { VIEW, WORLD, PHYS, RULES, OBSTACLES, PICKUPS, PATTERNS, PATTERN, CHAPTERS, BOSSES, LOOP_LEN, REF_SPEED, locate, speedAt, TEACH_HINT, MISSION_POOL, pickDailyMissions }
})
