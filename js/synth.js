/* 効果音の合成エンジン — 簿記ドパミンクエスト（effects.js の synth 部分）と同じ音
   Web Audio でその場で合成し、音源ファイルや外部通信は使わない。 */
(function () {
'use strict';
const semi = (f, s) => f * Math.pow(2, s / 12), rand = (a, b) => a + Math.random() * (b - a);
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const HUES = ['#ff3d9a', '#ffb300', '#29a3f0', '#7c4dff', '#2ecc71', '#ff7a00'];
// コンプレッサー手前の音量。OfflineAudioContextで実測し、正解音が従来版と同じ大きさになる値（自動メイクアップは働かない）。
const TRIM = 1;

/* ================= synth: 合成効果音 ================= */
// ac は AudioContext（本番）か OfflineAudioContext（検証）。always は検証用で、状態や音量を問わず鳴らす。
function createSynth(ac, opt = {}) {
  const level = opt.level || (() => .6), always = !!opt.always, wall = () => performance.now();
  let master = null, bus = null, verbIn = null, noiseBuf = null, built = false, voices = [];
  if (ac) { master = ac.createGain(); master.gain.value = level(); master.connect(ac.destination); bus = master; }
  function build() {
    if (built) return; built = true;
    // 和音が重なっても割れないよう、穏やかなコンプレッサーを通す。
    try {
      const comp = ac.createDynamicsCompressor(), trim = ac.createGain();
      comp.threshold.value = -9; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = .003; comp.release.value = .22;
      trim.gain.value = TRIM; trim.connect(comp); comp.connect(master); bus = trim;
    } catch (e) { bus = master; }
    // 生成したインパルス応答による小部屋程度の残響。
    try {
      const rate = ac.sampleRate, len = Math.floor(rate * 1.4), ir = ac.createBuffer(2, len, rate), conv = ac.createConvolver(), wet = ac.createGain();
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
      conv.buffer = ir; wet.gain.value = .28; verbIn = ac.createGain(); verbIn.connect(conv); conv.connect(wet); wet.connect(bus);
    } catch (e) { verbIn = null; }
    try { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; } catch (e) { noiseBuf = null; }
  }
  const live = () => !!ac && (always || (ac.state === 'running' && level() > 0));
  // 同時発音の目安。連打される小さな音だけを上限で間引く。
  function busy(cap) { const t = wall(); voices = voices.filter(e => e > t); return voices.length >= cap; }
  const claim = sec => { voices.push(wall() + sec * 1000 + 40); };
  function route(node, t, o) {
    let n = node;
    if (o.pan && ac.createStereoPanner) { try { const p = ac.createStereoPanner(); p.pan.setValueAtTime(Math.max(-1, Math.min(1, o.pan)), t); n.connect(p); n = p; } catch (e) { n = node; } }
    n.connect(bus);
    if (o.verb && verbIn) { const s = ac.createGain(); s.gain.value = o.verb; n.connect(s); s.connect(verbIn); }
  }
  function env(g, t, vol, a, dur) { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.0002, vol), t + a); g.gain.exponentialRampToValueAtTime(.0001, t + Math.max(a + .012, dur)); }
  function tone(f, dur, type = 'square', vol = .2, when = 0, slide = 0, o = {}) {
    if (!live()) return; build();
    const t = ac.currentTime + Math.max(0, when), osc = ac.createOscillator(), g = ac.createGain();
    osc.type = type; osc.frequency.setValueAtTime(f, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + dur);
    if (o.detune && osc.detune) osc.detune.setValueAtTime(o.detune, t);
    let src = osc;
    if (o.lp) { const bq = ac.createBiquadFilter(); bq.type = 'lowpass'; bq.frequency.setValueAtTime(o.lp, t); bq.Q.value = o.q || .7; osc.connect(bq); src = bq; }
    src.connect(g); env(g, t, vol, o.attack || .006, dur); route(g, t, o);
    osc.start(t); osc.stop(t + dur + .05); claim(when + dur);
  }
  function noise(dur, vol = .2, when = 0, o = {}) {
    if (!live()) return; build(); if (!noiseBuf) return;
    const t = ac.currentTime + Math.max(0, when), src = ac.createBufferSource(), bq = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = noiseBuf; src.loop = true;
    bq.type = o.type || 'bandpass'; bq.frequency.setValueAtTime(o.f || 2000, t);
    if (o.to) bq.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    bq.Q.value = o.q == null ? 1 : o.q;
    src.connect(bq); bq.connect(g); env(g, t, vol, o.attack || .003, dur); route(g, t, o);
    src.start(t, Math.random() * .5); src.stop(t + dur + .05); claim(when + dur);
  }
  // ---- 楽器 ----
  const kick = (when = 0, vol = .4, f0 = 160, f1 = 45, dur = .16) => tone(f0, dur, 'sine', vol, when, f1 / f0, { attack: .002 });
  const crash = (when = 0, vol = .1, dur = 1.3) => noise(dur, vol, when, { type: 'highpass', f: 5200, q: .4, verb: .5 });
  const swish = (when = 0, vol = .08, up = true, dur = .22) => noise(dur, vol, when, { f: up ? 500 : 3200, to: up ? 3800 : 420, q: 1.3, attack: dur * .45 });
  const timp = (when = 0, f = 98, vol = .3) => { tone(f, .55, 'sine', vol, when, .8, { attack: .003, verb: .25 }); noise(.06, vol * .25, when, { type: 'lowpass', f: 700 }); };
  function bell(f, when = 0, vol = .1, dur = .9, pan = 0) {
    [[1, 1, 1], [2.76, .35, .5], [5.4, .15, .25]].forEach(([m, v, d]) => { if (f * m < 12000) tone(f * m, dur * d, 'sine', vol * v, when, 0, { attack: .002, verb: .32, pan }); });
  }
  function sparkle(n = 5, when = 0, vol = .04, base = 2093) {
    const top = Math.min(base, 2093);
    for (let i = 0; i < n; i++) tone(semi(top, PENTA[Math.random() * 6 | 0]), rand(.07, .15), 'sine', vol, when + i * rand(.025, .05), 0, { attack: .002, pan: rand(-.7, .7), verb: .45 });
  }
  function lead(f, when, dur, vol = .05) {
    tone(f, dur, 'sawtooth', vol, when, 0, { lp: Math.min(5000, f * 4), q: 1, attack: .015, verb: .2 });
    tone(f, dur, 'square', vol * .5, when, 0, { lp: Math.min(4000, f * 3), attack: .015, detune: 6 });
  }
  // 金管風の和音: ノコギリ波2本をずらし、フィルターを一瞬開いて閉じる。
  function brass(freqs, when = 0, dur = .5, vol = .03) {
    if (!live()) return; build();
    for (const f of freqs) for (const d of [-9, 9]) {
      const t = ac.currentTime + Math.max(0, when), o = ac.createOscillator(), bq = ac.createBiquadFilter(), g = ac.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); if (o.detune) o.detune.setValueAtTime(d, t);
      bq.type = 'lowpass'; bq.Q.value = 1.2; bq.frequency.setValueAtTime(Math.min(4000, f * 1.5), t);
      bq.frequency.exponentialRampToValueAtTime(Math.min(9000, f * 7), t + .05); bq.frequency.exponentialRampToValueAtTime(Math.min(6000, f * 2.6), t + dur);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .03); g.gain.setValueAtTime(vol, t + Math.max(.04, dur * .7)); g.gain.exponentialRampToValueAtTime(.0001, t + dur + .1);
      o.connect(bq); bq.connect(g); route(g, t, { pan: d / 25, verb: .22 }); o.start(t); o.stop(t + dur + .14); claim(when + dur + .1);
    }
  }
  const C5 = 523.25;
  const SFX = {
    // ---- 操作音: 宅建版の音階はそのまま、輪郭だけ足す ----
    move() { tone(rand(1150, 1300), .03, 'square', .045, 0, 0, { lp: 5200, pan: rand(-.2, .2) }); },
    bump() { tone(140, .07, 'square', .08, 0, 0, { lp: 1400 }); noise(.06, .05, 0, { type: 'lowpass', f: 380 }); },
    ok() { noise(.018, .03, 0, { type: 'highpass', f: 4500 }); tone(660, .05, 'square', .085, 0, 0, { lp: 5400 }); tone(990, .08, 'square', .085, .045, 0, { lp: 5400, verb: .1 }); },
    back() { tone(520, .05, 'square', .07, 0, 0, { lp: 4200 }); tone(350, .08, 'square', .07, .045, 0, { lp: 3600 }); noise(.05, .03, .02, { f: 1800, to: 600, q: 1.2 }); },
    tick() { tone(1800, .02, 'square', .04, 0, 0, { lp: 6500 }); },
    // テンキー: 打鍵音に、数字ごとに違う音程の粒を重ねる。
    key(d) {
      tone(1800, .02, 'square', .035, 0, 0, { lp: 6500 });
      const n = { '000': 10, '00': 9, '.': 8, '±': 6 }[d] ?? (d === 'C' || d === '⌫' ? -1 : +d);
      if (n >= 0) tone(semi(659.25, PENTA[n % PENTA.length]), .06, 'triangle', .06, .003, 0, { pan: (n % 10 - 4.5) / 8, verb: .06 });
      else tone(420, .06, 'triangle', .05, .003, .7);
    },
    select(i = 0) { const f = semi(880, PENTA[(+i || 0) % 5]); noise(.015, .03, 0, { type: 'highpass', f: 5000 }); tone(f, .07, 'triangle', .085, 0, 0, { attack: .002 }); tone(f * 2, .045, 'square', .025, .012, 0, { lp: 4500, verb: .12 }); },
    pick() { noise(.02, .03, 0, { type: 'highpass', f: 5000 }); tone(988, .1, 'triangle', .08, 0, 0, { attack: .002 }); tone(1319, .14, 'triangle', .075, .05, 0, { attack: .002, verb: .15 }); },
    add() { tone(520, .08, 'sine', .09, 0, 1.7, { attack: .003 }); tone(1568, .05, 'triangle', .04, .06, 0, { verb: .12 }); },
    remove() { swish(0, .05, false, .14); tone(500, .09, 'triangle', .06, 0, .55); },
    whoosh() { swish(0, .075, true, .2); },
    // ---- 正誤 ----
    // 正解: 打撃＋上昇アルペジオ＋きらめき。コンボで音程が上がり、5連続で低音、10連続で金管が加わる。
    correct(combo = 1) {
      const c = Math.max(1, combo | 0), base = semi(C5, PENTA[Math.min(c - 1, 8)]), fever = c >= 10;
      kick(0, .3, 170, 50, .13); noise(.03, .07, 0, { f: 3600, q: .8 });
      [0, 4, 7, 12].forEach((s, i) => { const f = semi(base, s), w = i * .05, p = -.3 + i * .2;
        tone(f, .11, 'square', .08, w, 0, { lp: 5600, pan: p });
        tone(f, .14, 'triangle', .05, w, 0, { detune: 7, pan: -p, verb: .15 }); });
      tone(semi(base, 12), .36, 'triangle', .08, .2, 0, { verb: .3 });
      sparkle(fever ? 7 : 4, .2, fever ? .042 : .032, semi(base, 12));
      if (c >= 5) tone(semi(base, -12), .32, 'triangle', .085);
      if (fever) brass([0, 4, 7].map(s => semi(base, s - 12)), .18, .45, .026);
    },
    // 不正解でも明るく: 「ぽよん」と跳ねて、すぐ上向きの和音で励ます。
    wrong() {
      noise(.05, .04, 0, { type: 'lowpass', f: 700 });
      tone(262, .2, 'sine', .12, 0, 1.6, { attack: .004 }); tone(524, .09, 'triangle', .04, .02, .7);
      [0, 4, 7, 12].forEach((s, i) => tone(semi(523.25, s), .15, 'triangle', .065, .26 + i * .045, 0, { verb: .25, pan: -.3 + i * .2 }));
      sparkle(3, .44, .028, 1568);
    },
    // コンボが途切れても、積み上げた数をたたえる明るい音。
    comboBreak() {
      swish(0, .04, true, .15);
      [0, 4, 7, 12].forEach((s, i) => tone(semi(659.25, s), .09, 'square', .045, .1 + i * .05, 0, { lp: 5600, pan: -.4 + i * .25, verb: .2 }));
      bell(1568, .32, .05, .7); sparkle(5, .3, .03, 2093);
    },
    // ---- パチスロ風（模試） ----
    lever() { noise(.04, .12, 0, { f: 900, q: 1.2 }); tone(130, .09, 'sine', .25, 0, .45, { attack: .002 }); noise(.012, .06, .045, { type: 'highpass', f: 4000 }); },
    // リールの回転音: ノイズを毎秒21回刻み、モーターのうなりを重ねる。
    reelSpin(dur = 2.8) {
      if (!live()) return; build(); if (!noiseBuf) return;
      const t = ac.currentTime, d = Math.max(.3, dur), src = ac.createBufferSource(), bq = ac.createBiquadFilter(), am = ac.createGain(), g = ac.createGain(), lfo = ac.createOscillator(), depth = ac.createGain();
      src.buffer = noiseBuf; src.loop = true; bq.type = 'bandpass'; bq.frequency.setValueAtTime(2300, t); bq.Q.value = 1.4;
      lfo.type = 'square'; lfo.frequency.setValueAtTime(21, t); depth.gain.value = .5; am.gain.value = .5; lfo.connect(depth); depth.connect(am.gain);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.07, t + .08); g.gain.setValueAtTime(.07, t + d - .1); g.gain.exponentialRampToValueAtTime(.0001, t + d);
      src.connect(bq); bq.connect(am); am.connect(g); route(g, t, {});
      src.start(t, Math.random() * .5); src.stop(t + d + .05); lfo.start(t); lfo.stop(t + d + .05); claim(d);
      tone(95, d, 'sawtooth', .02, 0, 0, { lp: 320, attack: .08 });
    },
    reelStop(i = 0) { kick(0, .34, 150, 48, .12); noise(.025, .09, 0, { f: 1800, q: 1.5 }); tone(semi(880, [0, 3, 7][(i | 0) % 3]), .07, 'triangle', .07, .005, 0, { pan: -.5 + ((i | 0) % 3) * .5 }); },
    // 確定音「キュイン」: 速いビブラートつきの上昇音。
    kyuin(when = 0) {
      if (!live()) return; build();
      const t = ac.currentTime + Math.max(0, when), o = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), dep = ac.createGain(), bq = ac.createBiquadFilter();
      o.type = 'square'; o.frequency.setValueAtTime(700, t); o.frequency.exponentialRampToValueAtTime(2600, t + .16);
      lfo.type = 'sine'; lfo.frequency.setValueAtTime(28, t); dep.gain.value = 60; lfo.connect(dep); dep.connect(o.frequency);
      bq.type = 'lowpass'; bq.frequency.setValueAtTime(5200, t); bq.Q.value = .7;
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.06, t + .02); g.gain.setValueAtTime(.06, t + .3); g.gain.exponentialRampToValueAtTime(.0001, t + .62);
      o.connect(bq); bq.connect(g); route(g, t, { verb: .3 }); o.start(t); o.stop(t + .66); lfo.start(t); lfo.stop(t + .66); claim(when + .62);
      tone(2600, .5, 'sine', .025, when + .16, 0, { verb: .4 });
    },
    // 「GOGO!」ランプ点灯の「ペカッ」。
    peka() { tone(2637, .06, 'square', .05, 0, 0, { lp: 6500 }); tone(3520, .14, 'square', .05, .055, 0, { lp: 7000, verb: .25 }); bell(1760, .05, .06, .9); sparkle(5, .1, .03, 2093); },
    // ボーナス確定のファンファーレ（8bit風）。tier 1〜4 で調が上がる。
    bigBonus(tier = 1) {
      const b = semi(523.25, [0, 0, 2, 5, 7][tier | 0] || 0);
      [[0, 0, .1], [4, .12, .1], [7, .24, .1], [12, .36, .22], [7, .62, .1], [12, .74, .1], [16, .86, .1], [19, .98, .5]].forEach(([s, w, d], i) => { tone(semi(b, s), d, 'square', .055, w, 0, { lp: 6000, pan: -.3 + (i % 4) * .2, verb: .15 }); tone(semi(b, s - 12), d, 'triangle', .045, w); });
      [0, .36, .62, .98].forEach(w => kick(w, .3)); [.18, .5, .8].forEach(w => noise(.08, .08, w, { type: 'highpass', f: 2000 }));
      crash(.98, .1, 1.4); brass([b / 2, semi(b, 4) / 2, semi(b, 7) / 2, b], .98, .9, .028); sparkle(10, 1, .035, 2093);
    },
    // メダル払い出し「チャリチャリ」。
    payout(n = 20) { const m = Math.min(48, Math.max(4, n | 0)); for (let i = 0; i < m; i++) { const w = i * .045; tone(rand(2900, 3600), .05, 'sine', .035, w, 0, { attack: .001, pan: rand(-.5, .5) }); tone(rand(4200, 5200), .03, 'sine', .015, w + .006, 0, { attack: .001 }); } },
    // 100点の「フリーズ」: 低いうなりで止め、明けに「ギュイーン」。
    freeze() { tone(70, 1.1, 'sine', .35, 0, .5, { attack: .005 }); noise(.4, .08, 0, { type: 'lowpass', f: 300 }); },
    premium(when = 0) {
      tone(180, .7, 'sawtooth', .07, when, 14, { lp: 4200 }); noise(.7, .06, when, { f: 300, to: 7000, q: 1, attack: .6 });
      kick(when + .7, .45); crash(when + .7, .14, 2); [0, 4, 7, 11, 14].forEach((s, i) => bell(semi(1046.5, s), when + .72 + i * .06, .045, 1, -.5 + i * .25));
    },
    chance() { [0, 7, 12, 16].forEach((s, i) => tone(semi(880, s), .07, 'square', .05, i * .045, 0, { lp: 6000, verb: .2 })); bell(2349, .2, .05, .7); },
    complete() { [0, 7, 12].forEach((s, i) => tone(semi(1046.5, s), .09, 'sine', .07, i * .07, 0, { verb: .3 })); sparkle(3, .2, .025, 2093); },
    lampOn(i = 0) { kick(0, .18, 140, 60, .08); tone(semi(1318.5, PENTA[(i | 0) % 6]), .08, 'square', .04, .01, 0, { lp: 6000, verb: .15 }); },
    gameStart() { SFX.lever(); SFX.reelSpin(.9); [0, 4, 7, 12].forEach((s, i) => tone(semi(659.25, s), .08, 'square', .05, .95 + i * .05, 0, { lp: 6000, verb: .15 })); kick(.95, .25); },
    combo(n = 3, when = 0) {
      const b = semi(659.25, Math.min(12, Math.floor(n / 3) * 2));
      swish(when, .05, true, .16); kick(when + .12, .16);
      [0, 4, 7, 11, 14].forEach((s, i) => tone(semi(b, s), .1, 'square', .05, when + .12 + i * .032, 0, { lp: 5600, pan: -.4 + i * .2, verb: .2 }));
    },
    crit() {
      swish(0, .08, true, .2); kick(.18, .36); crash(.18, .07, 1);
      [2093, 2637, 3136].forEach((f, i) => bell(f, .18 + i * .045, .055, 1, -.4 + i * .4));
      for (let i = 0; i < 8; i++) tone(rand(1800, 3200), .06, 'square', .03, .2 + i * .03, 0, { lp: 6500, pan: rand(-.6, .6) });
    },
    fever() {
      tone(200, .5, 'sawtooth', .06, 0, 6, { lp: 2600 }); noise(.5, .06, 0, { f: 400, to: 5200, q: 1.2, attack: .4 });
      kick(.5, .42); crash(.5, .11, 1.5);
      [0, 3, 7, 10, 12, 15, 19, 22, 24].forEach((s, i) => tone(semi(440, s), .09, 'square', .055, .52 + i * .04, 0, { lp: 5200, pan: -.5 + i * .12, verb: .2 }));
      brass([220, 261.63, 329.63, 392], .52, .7, .024);
    },
    level() {
      kick(0, .32); timp(0, 131, .2);
      [[0, 0], [4, .1], [7, .2], [12, .3], [7, .42], [12, .52], [16, .62], [19, .72], [24, .82]].forEach(([s, w], i) => tone(semi(C5, s), .16, 'square', .07, w, 0, { lp: 5400, pan: -.4 + i * .1, verb: .15 }));
      tone(semi(C5, 24), .7, 'triangle', .08, .95, 0, { verb: .35 });
      brass([261.63, 329.63, 392], .3, .2, .022); brass([261.63, 329.63, 392, 523.25], .82, 1, .03);
      kick(.82, .38); crash(.82, .1, 1.6); timp(.82, 98, .25); sparkle(10, .9, .036, 2093);
    },
    coin() { tone(1568, .04, 'square', .045, 0, 0, { lp: 6500 }); tone(2093, .1, 'square', .045, .04, 0, { lp: 6500, verb: .12 }); },
    // XPゲージへコインが届いた音。連続しても割れないよう間引く。
    coinTick(i = 0) { if (busy(44)) return; const f = semi(1568, PENTA[(i | 0) % 6]); tone(f, .035, 'square', .03, 0, 0, { lp: 6500, pan: rand(-.3, .3) }); tone(f * 1.335, .06, 'square', .028, .03, 0, { lp: 6500, verb: .1 }); },
    // レジの「ガチャ・チーン」。獲得XPの確定に使う。
    register(when = 0) {
      noise(.045, .09, when, { f: 1300, q: 1.6 }); tone(180, .04, 'square', .045, when, 0, { lp: 900 }); noise(.03, .06, when + .05, { f: 2600, q: 2 });
      bell(2637, when + .07, .09, 1.1, .15); bell(3951, when + .07, .045, .8, -.15); tone(1318.5, .5, 'triangle', .045, when + .07, 0, { verb: .3 });
    },
    chip(i = 0, when = 0) { const f = semi(1046.5, PENTA[Math.min(i | 0, 8)]); noise(.012, .025, when, { type: 'highpass', f: 6000 }); tone(f, .06, 'triangle', .07, when, 0, { attack: .002, pan: -.3 + (i % 4) * .2 }); tone(f * 1.5, .05, 'sine', .03, when + .02, 0, { verb: .2 }); },
    // ハンコ: 低い打撃と紙を叩く音。
    stamp(ok = true, when = 0) { kick(when, .45, 130, 38, .2); noise(.08, .2, when, { type: 'lowpass', f: 2400, q: .5 }); noise(.04, .05, when + .005, { type: 'highpass', f: 5200 }); if (ok) bell(1568, when + .05, .028, .5); },
    // 借方と貸方の合計がそろった。
    balance() { bell(1046.5, 0, .06, .7, -.2); bell(1568, .07, .055, .8, .2); sparkle(4, .12, .022, 2093); },
    start() { [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(semi(392, s), .12, 'square', .075, i * .045, 0, { lp: 5400, pan: -.45 + i * .15, verb: .1 })); },
    questStart() { swish(0, .06, true, .26); SFX.start(); kick(.32, .24); crash(.32, .05, .7); },
    rank() { tone(80, .5, 'sawtooth', .12, 0, .4, { lp: 900 }); tone(160, .3, 'square', .08, 0, 0, { lp: 1300 }); kick(0, .45, 120, 35, .3); noise(.14, .1, 0, { type: 'lowpass', f: 1600 }); crash(0, .05, .9); },
    fanfare(r = 'A') {
      const big = r === 'S', seq = big ? [[0, 0, .14], [4, .14, .14], [7, .28, .14], [12, .42, .55]] : [[0, 0, .12], [7, .12, .12], [12, .24, .42]], hit = seq[seq.length - 1][1];
      seq.forEach(([s, w, d]) => lead(semi(C5, s), w, d, .05));
      brass([261.63, 329.63, 392, 523.25], hit, big ? 1 : .6, .028); kick(hit, .35);
      if (big) { crash(hit, .11, 1.6); timp(hit, 98, .25); sparkle(12, hit + .08, .036, 2093); } else sparkle(6, hit + .06, .032, 2093);
    },
    drumroll(dur = 1.5) {
      let t = 0, gap = .08, i = 0;
      while (t < dur && i < 64) { noise(.06, .035 + .085 * (t / dur), t, { f: 1700, q: .7, pan: i % 2 ? .15 : -.15 }); t += gap; gap = Math.max(.034, gap * .955); i++; }
      timp(0, 82, .12); timp(dur * .5, 82, .16);
    },
    count(p = 0) { if (busy(48)) return; tone(semi(880, Math.round(p * 14)), .03, 'square', .026, 0, 0, { lp: 6000 }); },
    pass() {
      kick(0, .45); timp(0, 98, .3); crash(0, .12, 2);
      brass([261.63, 329.63, 392], 0, .2, .026); brass([349.23, 440, 523.25], .22, .2, .026); brass([392, 493.88, 587.33], .44, .2, .026); brass([523.25, 659.25, 783.99, 1046.5], .66, 1.2, .03);
      [[392, 0, .2], [523.25, .22, .2], [587.33, .44, .2], [783.99, .66, .8]].forEach(([f, w, d]) => lead(f, w, d, .045));
      kick(.66, .42); crash(.66, .12, 2); timp(.66, 65.41, .3);
      bell(2093, .7, .07, 1.4, -.3); bell(2637, .82, .06, 1.3, .3); sparkle(14, .75, .035, 2093);
    },
    // 不合格でも明るく: 弾んで上がるフレーズで「次回に期待」。
    fail() {
      [[0, 0], [4, .1], [7, .2], [9, .3], [7, .42], [12, .54]].forEach(([s, w], i) => tone(semi(C5, s), .14, 'square', .055, w, 0, { lp: 5200, pan: -.4 + i * .15, verb: .18 }));
      kick(.54, .2); bell(2093, .7, .05, .9); sparkle(6, .7, .03, 2093);
    },
    record() { [0, 4, 7, 12, 16, 19, 24, 28].forEach((s, i) => tone(semi(659.25, s), .07, 'square', .045, i * .035, 0, { lp: 6500, pan: -.5 + i * .14 })); bell(2637, .3, .065, 1, 0); sparkle(8, .32, .032, 2093); },
    daily() { SFX.coin(); tone(2093, .1, 'square', .04, .12, 0, { lp: 6500 }); tone(2637, .16, 'square', .04, .2, 0, { lp: 6500, verb: .2 }); brass([523.25, 659.25, 783.99], .26, .5, .024); sparkle(8, .3, .032, 2093); },
    memo() { SFX.coin(); tone(660, .05, 'square', .07, .09, 0, { lp: 5400 }); tone(990, .08, 'square', .07, .135, 0, { lp: 5400, verb: .1 }); sparkle(4, .15, .03, 2093); },
    boom() { if (busy(50)) return; kick(0, .22, 110, 40, .25); noise(.5, .06, .01, { type: 'highpass', f: 3000, q: .5, verb: .4, attack: .01 }); sparkle(3, .06, .02, 1568); },
  };
  return { SFX, live, busy, setLevel(v) { if (master) master.gain.value = v; } };
}
window.SQSynth = createSynth;
})();
