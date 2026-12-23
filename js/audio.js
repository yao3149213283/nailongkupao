/* 奶龙酷跑 · 音频导演（Web Audio，按「游戏音频引擎集成技能包」落地）
 *
 * 总线：  BUS_Master(限幅) ← BUS_BGM(低通+增益) / BUS_SFX / BUS_VO / BUS_Ambience
 * 音乐：  状态机 menu / run / result + 修饰 paused / laugh，过渡矩阵见 docs/audio.md
 * 加载：  短音效（<3s）fetch+decodeAudioData 全量预载；长音乐/语音（>3s）HTMLAudio 流式
 * 降级：  file:// 或 fetch 失败时退化为 HTMLAudio 直接播放 + 合成音效，不阻断游戏
 */
;(function (root) {
  'use strict'

  // 资产清单：总线的唯一事实来源（分类字段写在这里，不在运行时猜）
  const CLIPS = {
    MUS_Theme_Normal: { file: 'assets/audio/MUS_Theme_Normal.mp3', bus: 'bus_bgm', mode: 'stream', loop: true, dur: 54.27, bytes: 870438, role: '菜单 / 奔跑 BGM' },
    MUS_Theme_Death: { file: 'assets/audio/MUS_Theme_Death.mp3', bus: 'bus_bgm', mode: 'stream', loop: true, dur: 280.98, bytes: 3372852, role: '结算 BGM' },
    VO_SuperLaugh: { file: 'assets/audio/VO_SuperLaugh.mp3', bus: 'bus_vo', mode: 'stream', loop: false, dur: 7.62, bytes: 123115, role: '超级大笑语音' },
    VO_NaidanCheer: { file: 'assets/audio/VO_NaidanCheer.mp3', bus: 'bus_vo', mode: 'stream', loop: false, dur: 5.2, bytes: 84661, role: '吃到黄桃罐头时的奶蛋助威' },
    VO_PenguinRage: { file: 'assets/audio/VO_PenguinRage.mp3', bus: 'bus_vo', mode: 'stream', loop: false, dur: 6.39, bytes: 57568, role: '进入无声王座 / 复活时的企鹅怒吼' },
    SFX_ShortLaugh: { file: 'assets/audio/SFX_ShortLaugh.mp3', bus: 'bus_vo', mode: 'preload', loop: false, dur: 0.9, bytes: 13766, role: '大笑能量充满瞬间的短笑' },
    SFX_DogCall: { file: 'assets/audio/SFX_DogCall.mp3', bus: 'bus_vo', mode: 'preload', loop: false, dur: 1.11, bytes: 19042, role: '撞到刀盾狗' },
    SFX_PenguinDeath: { file: 'assets/audio/SFX_PenguinDeath.mp3', bus: 'bus_vo', mode: 'preload', loop: false, dur: 0.53, bytes: 6098, role: '撞到其他障碍' }
  }

  // 总线增益预算（线性，全部 ≤ 1，即 ≤ 0 dB；Master 末端挂限幅器）
  const BUS_BASE = { master: 0.84, bgm: 0.5, sfx: 0.8, vo: 0.94, amb: 0.32 }
  const BUS_NAME = { master: 'BUS_Master', bgm: 'BUS_BGM', sfx: 'BUS_SFX', vo: 'BUS_VO', amb: 'BUS_Ambience' }
  const LIMIT = { sfx: 14, vo: 3, total: 22 }

  // 章节氛围参数（程序噪声 → BUS_Ambience）
  const AMB = {
    0: { hz: 900, gain: 0.5, q: 0.6 }, // 奶笑村：微风
    1: { hz: 1500, gain: 0.62, q: 1.1 }, // 咕嘎小径：林间沙沙
    2: { hz: 620, gain: 0.55, q: 0.6 }, // 刀盾山道：山风
    3: { hz: 2100, gain: 1.0, q: 0.5 }, // 风暴断桥：雨幕
    4: { hz: 820, gain: 0.62, q: 0.6 }, // 禁声堡垒：旗风
    5: { hz: 420, gain: 0.45, q: 0.5 }, // 肃静大殿：殿内低鸣
    6: { hz: 300, gain: 0.55, q: 0.5 } // 无声王座：低沉压迫
  }

  // 自适应音乐过渡矩阵：from → to → { fade(秒), curve }
  const TRANSITIONS = {
    'silence→menu': { fade: 0.8, how: 'fadeIn normal' },
    'silence→run': { fade: 0.6, how: 'fadeIn normal' },
    'menu→run': { fade: 0.35, how: 'keep normal, lift gain' },
    'run→menu': { fade: 0.35, how: 'keep normal, lower gain' },
    'menu→result': { fade: 0.6, how: 'crossfade normal→death' },
    'run→result': { fade: 0.6, how: 'crossfade normal→death' },
    'result→menu': { fade: 0.6, how: 'crossfade death→normal' },
    'result→run': { fade: 0.45, how: 'crossfade death→normal(from 0)' },
    'menu→menu': { fade: 0, how: 'noop' },
    'run→run': { fade: 0, how: 'noop' },
    'result→result': { fade: 0, how: 'noop' }
  }
  const MUSIC_GAIN = { menu: 0.95, run: 1.0, result: 0.9 }

  const IS_FILE = typeof location !== 'undefined' && location.protocol === 'file:'

  function create() {
    const A = {
      ctx: null,
      graph: false, // 是否建立完整 WebAudio 图（http 下为 true）
      unlocked: false,
      loaded: 0,
      loadTotal: Object.keys(CLIPS).length,
      ready: false,
      nodes: {},
      buffers: {}, // 预载解码后的短音效
      els: {}, // 流式 / 降级用的 <audio>
      voices: [],
      stats: { decodedBytes: 0, decodedClips: 0, streamClips: 0, sfxTriggered: 0, forcedStops: 0, peakVoices: 0, loadErrors: [] },
      music: { state: 'silence', fade: 0.5, rate: 1 },
      paused: false,
      laugh: false,
      chapter: 0,
      vol: { master: 0.85, bgm: 0.8, sfx: 0.9, vo: 0.9 },
      muted: false,
      reduced: false,
      amb: null,
      _ambTimer: null,
      _lastCoinPitch: 0,
      _tension: false
    }

    A.settings = function (s) {
      if (!s) return
      if (s.master != null) A.vol.master = clamp01(s.master)
      if (s.bgm != null) A.vol.bgm = clamp01(s.bgm)
      if (s.sfx != null) A.vol.sfx = clamp01(s.sfx)
      if (s.vo != null) A.vol.vo = clamp01(s.vo)
      if (s.muted != null) A.setMuted(!!s.muted)
      A.applyVolumes()
    }
    A.applyVolumes = function () {
      if (!A.ctx) return
      const t = A.ctx.currentTime
      const m = A.muted ? 0 : A.vol.master
      ramp(A.nodes.master.gain, BUS_BASE.master * m, t, 0.06)
      ramp(A.nodes.sfx.gain, BUS_BASE.sfx * A.vol.sfx, t, 0.06)
      ramp(A.nodes.vo.gain, BUS_BASE.vo * A.vol.vo, t, 0.06)
      A._applyBgm(t, 0.08)
    }
    A.setMuted = function (v) {
      A.muted = !!v
      A.applyVolumes()
      A._syncFallbackVolumes()
    }

    // —— 解锁：浏览器要求首次用户手势后才能出声 ——
    // 每次手势都重试待播元素：play() 可能因自动播放策略被拒，不能只尝试一次就放弃
    A.unlock = function () {
      if (!A.ctx) initGraph()
      if (A.ctx && A.ctx.state === 'suspended') { try { A.ctx.resume() } catch (e) { /* ignore */ } }
      A.unlocked = true
      for (const k in A.els) {
        const e = A.els[k]
        if (e._wantPlay && e.paused) safePlay(e)
      }
    }

    function clamp01(v) { return Math.max(0, Math.min(1, Number(v) || 0)) }
    function dbToLin(db) { return Math.pow(10, db / 20) }
    function ramp(param, value, t, dur) {
      try {
        param.cancelScheduledValues(t)
        param.setValueAtTime(param.value, t)
        param.linearRampToValueAtTime(value, t + Math.max(0.001, dur))
      } catch (e) { param.value = value }
    }
    function safePlay(el) {
      try {
        const p = el.play()
        if (p && p.then) {
          p.then(() => { el._blocked = false }).catch(() => { el._blocked = true })
        }
      } catch (e) { /* ignore */ }
    }

    function initGraph() {
      const AC = root.AudioContext || root.webkitAudioContext
      if (!AC) return
      let ctx
      try { ctx = new AC({ latencyHint: 'interactive' }) } catch (e) { try { ctx = new AC() } catch (e2) { return } }
      A.ctx = ctx
      A.graph = true
      const n = {}
      // Master：限幅器（唯一一层动态处理）→ 输出
      n.limiter = ctx.createDynamicsCompressor()
      n.limiter.threshold.value = -6
      n.limiter.knee.value = 6
      n.limiter.ratio.value = 14
      n.limiter.attack.value = 0.003
      n.limiter.release.value = 0.18
      n.master = ctx.createGain()
      n.master.gain.value = 0
      n.limiter.connect(n.master)
      n.master.connect(ctx.destination)
      // BGM：低通 → 增益
      n.bgmFilter = ctx.createBiquadFilter()
      n.bgmFilter.type = 'lowpass'
      n.bgmFilter.frequency.value = 18000
      n.bgmFilter.Q.value = 0.4
      n.bgm = ctx.createGain()
      n.bgm.gain.value = 0
      n.musicA = ctx.createGain() // 正常主题
      n.musicB = ctx.createGain() // 结算主题
      n.musicA.gain.value = 0
      n.musicB.gain.value = 0
      n.musicA.connect(n.bgmFilter)
      n.musicB.connect(n.bgmFilter)
      n.bgmFilter.connect(n.bgm)
      n.bgm.connect(n.limiter)
      // SFX / VO
      n.sfx = ctx.createGain()
      n.sfx.gain.value = 0
      n.sfx.connect(n.limiter)
      n.vo = ctx.createGain()
      n.vo.gain.value = 0
      n.vo.connect(n.limiter)
      // Ambience：噪声 → 带通 → 增益
      n.ambFilter = ctx.createBiquadFilter()
      n.ambFilter.type = 'bandpass'
      n.ambFilter.frequency.value = 900
      n.ambFilter.Q.value = 0.6
      n.amb = ctx.createGain()
      n.amb.gain.value = 0
      n.ambFilter.connect(n.amb)
      n.amb.connect(n.limiter)
      A.nodes = n

      // 章节环境噪声（程序生成 4s 褐噪声循环 + 慢速阵风 LFO）
      const len = ctx.sampleRate * 4
      const buf = ctx.createBuffer(1, len, ctx.sampleRate)
      const d = buf.getChannelData(0)
      let last = 0
      let seed = 1234567
      for (let i = 0; i < len; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0
        const white = (seed / 4294967296) * 2 - 1
        last = (last + 0.018 * white) / 1.018
        // 首尾交叉淡化，避免循环接缝
        d[i] = last * 3.2
      }
      const fadeN = Math.floor(ctx.sampleRate * 0.08)
      for (let i = 0; i < fadeN; i++) {
        const k = i / fadeN
        d[i] = d[i] * k + d[len - fadeN + i] * (1 - k) * 0
      }
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      src.connect(n.ambFilter)
      src.start()
      n.ambSrc = src
      const lfo = ctx.createOscillator()
      lfo.frequency.value = 0.13
      const lfoGain = ctx.createGain()
      lfoGain.gain.value = 0.35
      lfo.connect(lfoGain)
      lfoGain.connect(n.amb.gain)
      lfo.start()
      A.amb = { lfo }
      // 初始化音量与音乐
      A.applyVolumes()
      A._applyAmbience(0.01)
      if (A.music.state !== 'silence') A._applyBgm(ctx.currentTime, 0.01)
    }

    // —— 加载：短音效预载解码，长音频只建流式元素 ——
    A.load = function () {
      const keys = Object.keys(CLIPS)
      A.loadTotal = keys.length
      if (!A.ctx) initGraph() // 可在手势前创建（挂起态），解锁时 resume
      const jobs = keys.map((name) => loadClip(name))
      return Promise.all(jobs).then(() => {
        A.ready = true
        return A
      })
    }

    function loadClip(name) {
      const c = CLIPS[name]
      if (c.mode === 'preload' && A.ctx && !IS_FILE) {
        return fetch(c.file)
          .then((r) => { if (!r.ok) throw Error('HTTP ' + r.status); return r.arrayBuffer() })
          .then((ab) => new Promise((res, rej) => A.ctx.decodeAudioData(ab, res, rej)))
          .then((buf) => {
            A.buffers[name] = buf
            A.stats.decodedClips++
            A.stats.decodedBytes += buf.length * buf.numberOfChannels * 2
            A.loaded++
            A._syncFallbackVolumes()
          })
          .catch((e) => {
            A.stats.loadErrors.push(name + ': ' + e.message)
            A.loaded++
            A._ensureEl(name) // 退化为 HTMLAudio
            A._syncFallbackVolumes()
          })
      }
      // 流式长音频 / 降级：<audio> 元素
      const el = A._ensureEl(name)
      if (el) {
        el.addEventListener('canplaythrough', () => { A.loaded++ }, { once: true })
        el.addEventListener('error', () => { A.stats.loadErrors.push(name + ': audio error'); A.loaded++ }, { once: true })
        // 超时兜底计数，避免进度条卡住
        setTimeout(() => { if (!el._counted) { el._counted = true; A.loaded++ } }, 2500)
      } else {
        A.loaded++
        A.stats.loadErrors.push(name + ': no media element')
      }
      return Promise.resolve()
    }

    A._ensureEl = function (name) {
      if (A.els[name]) return A.els[name]
      const c = CLIPS[name]
      if (!c) return null
      if (typeof Audio === 'undefined') return null
      const el = new Audio()
      el.preload = 'auto'
      el.src = c.file
      el.loop = !!c.loop
      el._clip = name
      A.els[name] = el
      // file:// 下媒体元素无法接入 WebAudio（跨源污染），改走元素音量降级，避免静音或报错
      if (c.bus === 'bus_bgm' && A.ctx && A.graph && !IS_FILE) {
        try {
          const src = A.ctx.createMediaElementSource(el)
          src.connect(name === 'MUS_Theme_Death' ? A.nodes.musicB : A.nodes.musicA)
          el._node = src
          el._routed = true
        } catch (e) { /* 降级为直接播放 */ }
      }
      if (c.mode === 'stream') A.stats.streamClips++
      return el
    }

    A._syncFallbackVolumes = function () {
      if (!A.ctx) return
      for (const name in A.els) {
        const el = A.els[name]
        if (el._routed) continue
        const c = CLIPS[name]
        const busVol = c.bus === 'bus_bgm' ? A.vol.bgm * BUS_BASE.bgm : c.bus === 'bus_vo' ? A.vol.vo * BUS_BASE.vo : A.vol.sfx * BUS_BASE.sfx
        let g = A.muted ? 0 : A.vol.master * busVol
        if (c.bus === 'bus_bgm') g *= MUSIC_GAIN[A.music.state] || 0.8
        try { el.volume = Math.max(0, Math.min(1, g)) } catch (e) { /* ignore */ }
      }
    }

    // —— 自适应音乐 ——
    A.setState = function (state) {
      const from = A.music.state
      const to = state
      const key = from + '→' + to
      const tr = TRANSITIONS[key] || { fade: 0.5, how: 'default' }
      A.music.state = to
      A.music.fade = tr.fade
      const eN = A.els['MUS_Theme_Normal']
      const eD = A.els['MUS_Theme_Death']
      if (to === 'result') {
        if (eN) { startEl(eN); schedulePause(eN, tr.fade) }
        if (eD) {
          cancelPause(eD)
          try { if (from !== 'result') eD.currentTime = 0 } catch (e) { /* ignore */ }
          startEl(eD)
        }
      } else if (to === 'run' || to === 'menu') {
        // 菜单 / 奔跑统一使用 MUS_Theme_Normal.mp3；进入运行状态时从头播放
        if (eN) {
          cancelPause(eN)
          try { if (from !== to) eN.currentTime = 0 } catch (e) { /* ignore */ }
          startEl(eN)
          if (A.unlocked && eN.paused) safePlay(eN)
        }
        if (eD) schedulePause(eD, tr.fade)
      }
      if (A.ctx) A._applyBgm(A.ctx.currentTime, tr.fade)
      A._syncFallbackVolumes()
      return { from, to, fade: tr.fade, how: tr.how }
    }
    function startEl(el) {
      el._wantPlay = true
      if (A.unlocked && el.paused) safePlay(el)
    }
    function schedulePause(el, delay) {
      el._wantPlay = false
      clearTimeout(el._pauseTimer)
      el._pauseTimer = setTimeout(() => {
        if (!el._wantPlay) { try { el.pause() } catch (e) { /* ignore */ } }
      }, delay * 1000 + 60)
    }
    function cancelPause(el) {
      clearTimeout(el._pauseTimer)
      el._wantPlay = true
    }

    A._applyBgm = function (t, dur) {
      if (!A.ctx) return
      const st = A.music.state
      const duck = A.laugh ? 0.7 : 1
      const pauseMul = A.paused ? 0.5 : 1
      const bgmBus = BUS_BASE.bgm * A.vol.bgm * duck * pauseMul
      ramp(A.nodes.bgm.gain, bgmBus, t, dur)
      const ga = st === 'menu' || st === 'run' ? MUSIC_GAIN[st] : 0
      const gb = st === 'result' ? MUSIC_GAIN.result : 0
      ramp(A.nodes.musicA.gain, ga, t, dur)
      ramp(A.nodes.musicB.gain, gb, t, dur)
      // 暂停时低通闷化；大笑时高频全开
      const hz = A.paused ? 560 : A.laugh ? 20000 : 18000
      ramp(A.nodes.bgmFilter.frequency, hz, t, A.paused ? 0.2 : 0.18)
    }
    A.setPaused = function (v) {
      v = !!v
      if (A.paused === v) return
      A.paused = v
      if (A.ctx) A._applyBgm(A.ctx.currentTime, v ? 0.18 : 0.25)
      A._syncFallbackVolumes()
    }
    A.setLaugh = function (v) {
      v = !!v
      if (A.laugh === v) return
      A.laugh = v
      if (A.ctx) A._applyBgm(A.ctx.currentTime, v ? 0.15 : 0.4)
    }
    A.setChapter = function (idx) {
      A.chapter = idx | 0
      if (A.ctx) A._applyAmbience(0.9)
    }
    A._applyAmbience = function (dur) {
      if (!A.ctx || !A.nodes.amb) return
      const p = AMB[A.chapter] || AMB[0]
      const t = A.ctx.currentTime
      const base = A.reduced ? 0.55 : 1
      ramp(A.nodes.ambFilter.frequency, p.hz, t, dur)
      ramp(A.nodes.ambFilter.Q, p.q, t, dur)
      const g = p.gain * 0.5 * base
      try {
        A.nodes.amb.gain.cancelScheduledValues(t)
        A.nodes.amb.gain.setTargetAtTime(g, t, Math.max(0.05, dur / 3))
      } catch (e) { A.nodes.amb.gain.value = g }
    }
    A.setReduced = function (v) {
      A.reduced = !!v
      A._applyAmbience(0.3)
    }

    // —— 播放：采样语音 / 音效 ——
    A.playClip = function (name, opts) {
      opts = opts || {}
      const c = CLIPS[name]
      if (!c) return null
      const bus = opts.bus || c.bus
      if (!A.ctx) return null
      A.stats.sfxTriggered++
      const t = A.ctx.currentTime
      const vol = opts.vol == null ? 1 : opts.vol
      const rate = opts.rate == null ? 1 : opts.rate
      const buf = A.buffers[name]
      const voice = { name, bus, t, gain: null, src: null, el: null }
      if (buf && A.graph) {
        const src = A.ctx.createBufferSource()
        src.buffer = buf
        src.playbackRate.value = rate
        const g = A.ctx.createGain()
        g.gain.value = vol
        src.connect(g)
        g.connect(bus === 'bus_vo' ? A.nodes.vo : bus === 'bus_bgm' ? A.nodes.bgm : A.nodes.sfx)
        src.start(t)
        voice.src = src
        voice.gain = g
        src.onended = () => { removeVoice(voice) }
      } else if (c.mode === 'preload') {
        // 预载解码失败 → 单个 HTMLAudio 实例补位
        try {
          const el = new Audio(c.file)
          el.volume = Math.max(0, Math.min(1, vol * (A.muted ? 0 : A.vol.master * A.vol.vo)))
          el.playbackRate = Math.min(2, Math.max(0.5, rate))
          el.play().catch(() => {})
          voice.el = el
          setTimeout(() => removeVoice(voice), 1500)
        } catch (e) { /* ignore */ }
      } else {
        // 流式语音：复用元素，保证单实例
        return A.playStream(name, opts)
      }
      A.voices.push(voice)
      enforceLimits()
      return voice
    }

    // 流式长语音（VO_*）：同一时刻只保留一个该片段的播放
    A.playStream = function (name, opts) {
      opts = opts || {}
      const c = CLIPS[name]
      if (!c) return null
      const el = A._ensureEl(name)
      if (!el) return null
      A.stats.sfxTriggered++
      try { el.currentTime = 0 } catch (e) { /* ignore */ }
      try { el.volume = Math.min(1, (opts.vol == null ? 1 : opts.vol) * (A.muted ? 0 : A.vol.master * A.vol.vo)) } catch (e) { /* ignore */ }
      if (A.unlocked) safePlay(el)
      // 同一片段只保留一个流式声部
      A.voices = A.voices.filter((v) => !(v.stream && v.name === name))
      const voice = { name, bus: c.bus, t: A.ctx ? A.ctx.currentTime : 0, el, gain: null, src: null, stream: true }
      el.onended = () => { removeVoice(voice) }
      A.voices.push(voice)
      enforceLimits()
      return voice
    }

    A.stopStream = function (name) {
      const el = A.els[name]
      if (el) { try { el.pause(); el.currentTime = 0 } catch (e) { /* ignore */ } }
      A.voices = A.voices.filter((v) => !(v.stream && v.name === name))
    }

    function removeVoice(voice) {
      const idx = A.voices.indexOf(voice)
      if (idx >= 0) A.voices.splice(idx, 1)
    }
    function killVoice(v) {
      try { if (v.src) v.src.stop() } catch (e) { /* ignore */ }
      if (v.el && v.el.pause) { try { v.el.pause() } catch (e) { /* ignore */ } }
      removeVoice(v)
      A.stats.forcedStops++
    }
    function enforceLimits() {
      // 先按总线封顶，再按全局封顶：踢掉同总线最早的普通音效
      const count = (bus) => A.voices.filter((v) => v.bus === bus).length
      for (const bus of ['bus_sfx', 'bus_vo']) {
        const lim = bus === 'bus_sfx' ? LIMIT.sfx : LIMIT.vo
        let c = count(bus)
        for (let i = 0; i < A.voices.length && c > lim; i++) {
          const v = A.voices[i]
          if (v.bus === bus) { killVoice(v); i--; c-- }
        }
      }
      while (A.voices.length > LIMIT.total) {
        const v = A.voices.find((x) => x.bus === 'bus_sfx') || A.voices[0]
        killVoice(v)
      }
      if (A.voices.length > A.stats.peakVoices) A.stats.peakVoices = A.voices.length
    }

    // —— 合成音效（WebAudio 振荡器 / 噪声，不占素材） ——
    function env(g, t, a, peak, d, end = 0.0001) {
      g.gain.cancelScheduledValues(t)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a)
      g.gain.exponentialRampToValueAtTime(Math.max(0.0001, end), t + a + d)
    }
    function tone(type, f0, f1, dur, vol, when = 0, bus = 'sfx') {
      if (!A.ctx) return
      const t = A.ctx.currentTime + when
      const o = A.ctx.createOscillator()
      const g = A.ctx.createGain()
      o.type = type
      o.frequency.setValueAtTime(f0, t)
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
      env(g, t, 0.008, vol, dur)
      o.connect(g)
      g.connect(bus === 'vo' ? A.nodes.vo : A.nodes.sfx)
      o.start(t)
      o.stop(t + dur + 0.05)
    }
    let noiseBuf = null
    function noise(dur, vol, f0, f1, q = 0.8, when = 0) {
      if (!A.ctx) return
      if (!noiseBuf) {
        const len = Math.floor(A.ctx.sampleRate * 0.5)
        noiseBuf = A.ctx.createBuffer(1, len, A.ctx.sampleRate)
        const d = noiseBuf.getChannelData(0)
        let s = 987654321
        for (let i = 0; i < len; i++) { s = (s * 1664525 + 1013904223) >>> 0; d[i] = (s / 4294967296) * 2 - 1 }
      }
      const t = A.ctx.currentTime + when
      const src = A.ctx.createBufferSource()
      src.buffer = noiseBuf
      const flt = A.ctx.createBiquadFilter()
      flt.type = 'bandpass'
      flt.Q.value = q
      flt.frequency.setValueAtTime(f0, t)
      flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur)
      const g = A.ctx.createGain()
      env(g, t, 0.006, vol, dur)
      src.connect(flt)
      flt.connect(g)
      g.connect(A.nodes.sfx)
      src.start(t)
      src.stop(t + dur + 0.05)
    }

    A.sfx = function (name, opts) {
      opts = opts || {}
      if (!A.ctx) return
      A.stats.sfxTriggered++
      switch (name) {
        case 'jump': tone('triangle', 320, 640, 0.12, 0.32); noise(0.08, 0.1, 900, 2200); break
        case 'djump': tone('triangle', 460, 900, 0.14, 0.34); tone('sine', 920, 1350, 0.12, 0.12, 0.02); noise(0.1, 0.12, 1400, 3200); break
        case 'land': tone('sine', 140, 62, 0.09, 0.3); noise(0.06, 0.14, 500, 160); break
        case 'stomp': tone('square', 520, 170, 0.08, 0.24); tone('sine', 760, 1180, 0.12, 0.2, 0.03); noise(0.07, 0.16, 1200, 400); break
        case 'bump': tone('sine', 150, 58, 0.13, 0.42); tone('square', 96, 50, 0.09, 0.2); noise(0.08, 0.22, 600, 180); break
        case 'scrape': noise(0.07, 0.12, 1500, 500, 1.2); tone('sawtooth', 120, 90, 0.06, 0.05); break
        case 'slide': noise(0.34, 0.28, 2600, 520, 0.7); tone('sawtooth', 190, 90, 0.22, 0.06); break
        case 'coin': {
          const step = Math.min(12, (opts.combo || 1) - 1)
          const f = 988 * Math.pow(2, step / 12)
          tone('sine', f, f, 0.075, 0.26)
          tone('triangle', f * 1.5, f * 1.5, 0.11, 0.17, 0.035)
          break
        }
        case 'power': {
          const seq = [523, 659, 784, 1047]
          seq.forEach((f, i) => tone('triangle', f, f, 0.11, 0.24, i * 0.055))
          tone('sine', 1568, 1568, 0.22, 0.12, 0.2)
          break
        }
        case 'can': [392, 523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.1, 0.22, i * 0.05)); break
        case 'shieldBreak': noise(0.2, 0.36, 3400, 900, 1.4); tone('sine', 1200, 400, 0.22, 0.2); break
        case 'smash': tone('square', 260, 80, 0.12, 0.2); noise(0.12, 0.24, 900, 300, 0.8); break
        case 'dash': noise(0.1, 0.12, 700, 1800); break
        case 'bossStart': tone('sawtooth', 120, 44, 0.55, 0.36); tone('sawtooth', 170, 62, 0.5, 0.2, 0.12); noise(0.42, 0.2, 320, 90); tone('sine', 62, 40, 0.5, 0.3, 0.05); break
        case 'bossHit': tone('square', 280, 110, 0.07, 0.26); tone('triangle', 660, 250, 0.09, 0.18, 0.01); noise(0.07, 0.16, 1900, 600, 0.7); break
        case 'bossDown': noise(0.55, 0.32, 2800, 220, 0.65); [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone('triangle', f, f, 0.16, 0.22, 0.12 + i * 0.075)); tone('sine', 2093, 2093, 0.45, 0.13, 0.62); break
        case 'boost': noise(0.36, 0.24, 600, 4200, 0.55); tone('sawtooth', 240, 900, 0.3, 0.16); tone('triangle', 520, 1320, 0.22, 0.15, 0.04); break
        case 'boostEnd': tone('triangle', 720, 380, 0.16, 0.12); break
        case 'fall': tone('sine', 900, 150, 0.5, 0.3); tone('triangle', 620, 90, 0.44, 0.16, 0.05); noise(0.3, 0.14, 520, 150); break
        case 'ledge': tone('sine', 260, 180, 0.07, 0.12); break
        case 'hit': tone('sawtooth', 240, 60, 0.34, 0.34); noise(0.22, 0.32, 700, 140); tone('sine', 90, 46, 0.3, 0.36); break
        case 'chapter': [523, 784, 1047].forEach((f, i) => tone('sine', f, f, 0.2, 0.16, i * 0.07)); break
        case 'revive': [330, 440, 554, 660, 880, 1108].forEach((f, i) => tone('triangle', f, f, 0.13, 0.22, i * 0.055)); break
        case 'ui': tone('sine', 660, 720, 0.055, 0.16); break
        case 'uiBig': tone('sine', 520, 780, 0.1, 0.22); tone('sine', 780, 1040, 0.12, 0.14, 0.05); break
        case 'magnet': tone('sine', 300, 620, 0.2, 0.2); tone('sine', 450, 930, 0.2, 0.14, 0.08); break
        case 'record': [660, 880, 1100, 1320].forEach((f, i) => tone('triangle', f, f, 0.14, 0.2, i * 0.07)); break
        case 'reward': [523, 659, 784, 1047, 1319].forEach((f, i) => tone('triangle', f, f, 0.12, 0.22, i * 0.055)); tone('sine', 1568, 1568, 0.3, 0.12, 0.28); noise(0.25, 0.1, 3000, 6000, 0.9, 0.05); break
        case 'combo': tone('sine', 1320, 1760, 0.1, 0.16); tone('sine', 1760, 1760, 0.12, 0.1, 0.06); break
        default: break
      }
    }

    // 供调试与审计：当前声部、峰值、总线状态
    A.getStats = function () {
      const g = (n) => (A.nodes[n] ? +A.nodes[n].gain.value.toFixed(3) : null)
      return {
        graph: A.graph,
        ctxState: A.ctx ? A.ctx.state : 'none',
        activeVoices: A.voices.length,
        peakVoices: A.stats.peakVoices,
        forcedStops: A.stats.forcedStops,
        sfxTriggered: A.stats.sfxTriggered,
        decodedClips: A.stats.decodedClips,
        decodedBytes: A.stats.decodedBytes,
        streamClips: A.stats.streamClips,
        loadErrors: A.stats.loadErrors.slice(),
        music: { state: A.music.state, fade: A.music.fade },
        paused: A.paused,
        laugh: A.laugh,
        chapter: A.chapter,
        gains: { master: g('master'), bgm: g('bgm'), sfx: g('sfx'), vo: g('vo'), amb: g('amb') },
        buses: BUS_NAME,
        vol: { ...A.vol },
        muted: A.muted,
        filterHz: A.nodes.bgmFilter ? Math.round(A.nodes.bgmFilter.frequency.value) : null,
        streams: Object.keys(A.els).reduce((o, k) => {
          const e = A.els[k]
          o[k] = { paused: !!e.paused, t: +(+e.currentTime || 0).toFixed(2), want: !!e._wantPlay, routed: !!e._routed, vol: +(+e.volume || 0).toFixed(2) }
          return o
        }, {})
      }
    }
    A.CLIPS = CLIPS
    A.BUS_BASE = BUS_BASE
    A.TRANSITIONS = TRANSITIONS
    return A
  }

  root.NKAudio = { create, CLIPS, BUS_BASE, BUS_NAME, TRANSITIONS, MUSIC_GAIN }
})(typeof window !== 'undefined' ? window : this)
