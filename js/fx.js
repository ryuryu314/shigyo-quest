/* 士業ドパミンクエスト — ドパミン演出（効果音・BGM・粒子・バナー・ハンコ・XPゲージ・読み上げ）
 * 効果音と BGM は簿記ドパミンクエストと同じ（js/synth.js・js/bgm.js。Web Audio でその場で合成し、音源ファイルや外部通信は使わない）。
 * 音量の決め方・ファンファーレ中に BGM を下げる仕組み・iPhone の音の解錠も簿記クエストに合わせている。
 * 動きは transform / opacity と canvas だけ。「演出」オフや「視差効果を減らす」では揺れ・点滅を出さない。
 */
(function () {
  'use strict';
  const SQ = window.SQ;
  const $ = s => document.querySelector(s);
  const set = () => SQ.store.S.set;
  const motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const calm = () => !set().fx || (motion && motion.matches);
  const rand = (a, b) => a + Math.random() * (b - a);

  /* ================= 効果音と BGM（簿記ドパミンクエストと同じ） ================= */
  let ac = null;
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
  const level = () => (set().vol / 100) * 0.6;
  const syn = window.SQSynth ? window.SQSynth(ac, { level }) : { SFX: {}, setLevel() { /* noop */ } };
  const SFX = syn.SFX;
  // BGM は効果音とは別の音量で、大きなファンファーレの間だけ下げる
  const bgmLevel = () => ((set().bgm == null ? 40 : set().bgm) / 100) * 0.25;
  const bgm = window.createBgm && ac ? window.createBgm(ac, { level: bgmLevel }) : null;
  const DUCK = new Set(['level', 'fever', 'crit', 'pass', 'bigBonus', 'premium', 'fanfare', 'record', 'daily', 'freeze']);
  let feverOn = false;
  // iOS の古い版は無音バッファの再生を伴わないと解錠されないことがある
  function unlock() {
    if (!ac || ac.state === 'running') return undefined;
    try { const b = ac.createBuffer(1, 1, 22050), s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(0); } catch (e) { /* unsupported */ }
    try { const p = ac.resume(); return p && p.then ? p.catch(() => {}) : undefined; } catch (e) { return undefined; }
  }
  function hint() { const h = $('#sound-hint'); if (h) h.classList.toggle('show', !!ac && (set().vol > 0 || bgmLevel() > 0) && ac.state !== 'running'); }
  if (ac) { ac.onstatechange = hint; setTimeout(hint, 1500); }
  addEventListener('touchend', unlock, { passive: true });
  addEventListener('pointerdown', unlock, { passive: true });
  addEventListener('keydown', unlock);
  function run(name, args) { try { SFX[name](...args); } catch (e) { /* 音が出なくても操作は止めない */ } }
  // iOS などでは最初の操作で再生が許可されるまで非同期に待つ
  function play(name, ...args) {
    if (!SFX[name] || !ac || set().vol <= 0) return;
    if (bgm && DUCK.has(name)) bgm.duck();
    if (ac.state === 'running') run(name, args);
    else { const pending = unlock(); if (pending) pending.then(() => { if (ac && ac.state === 'running') run(name, args); }); }
  }
  function setVol() { syn.setLevel(level()); hint(); }
  // 曲: menu（ホームなど）・practice（練習）・fever（練習で5コンボ以上）・exam（本試験モード）
  const bgmPlay = name => { if (bgm) bgm.play(name === 'practice' && feverOn ? 'fever' : name); };
  const bgmStop = () => { if (bgm) bgm.stop(); };
  const bgmHold = on => { if (bgm) bgm.hold(on); };
  const setBgmVol = () => { if (bgm) bgm.setLevel(); hint(); };

  /* ================= 粒子（#fx canvas） ================= */
  const cv = $('#fx'), cx = cv.getContext('2d');
  let W = 0, H = 0, DPR = 1, P = [], raf = 0;
  function resize() { DPR = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * DPR; cv.height = H * DPR; cx.setTransform(DPR, 0, 0, DPR, 0, 0); }
  resize(); addEventListener('resize', resize);
  const HUES = ['#7c4dff', '#ff3d9a', '#ffb300', '#29a3f0', '#2ecc71', '#ff7a00'];
  function add(p) { if (P.length < 700) P.push(p); if (!raf) raf = requestAnimationFrame(loop); }
  function burst(x, y, color, n, spd) {
    if (calm()) n = Math.min(n || 20, 8);
    for (let i = 0; i < (n || 24); i++) { const a = rand(0, 6.283), v = rand(1.5, spd || 8); add({ k: 'd', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, g: 0.18, r: rand(2, 5), life: 1, dec: rand(0.015, 0.03), c: color || HUES[i % HUES.length] }); }
  }
  function stars(x, y, n) { for (let i = 0; i < (calm() ? 4 : n || 10); i++) { const a = rand(0, 6.283), v = rand(2, 7); add({ k: 's', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, g: 0.1, r: rand(5, 10), rot: rand(0, 6), vr: rand(-0.2, 0.2), life: 1, dec: rand(0.015, 0.025), c: HUES[i % HUES.length] }); } }
  function confetti(n) {
    if (calm()) n = Math.min(n || 120, 30);
    for (let i = 0; i < (n || 120); i++) add({ k: 'c', x: rand(0, W), y: rand(-H * 0.4, -10), vx: rand(-1.2, 1.2), vy: rand(2, 5), g: 0.04, w: rand(6, 11), h: rand(3, 6), rot: rand(0, 6), vr: rand(-0.15, 0.15), life: 1, dec: rand(0.003, 0.006), c: HUES[i % HUES.length] });
  }
  function clear() { P = []; if (raf) cancelAnimationFrame(raf); raf = 0; cx.clearRect(0, 0, W, H); }
  function ring(x, y, color) { add({ k: 'r', x, y, r: 8, vr: 9, life: 1, dec: 0.035, c: color || '#ffb300' }); }
  function starPath(r) { cx.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; cx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } cx.closePath(); }
  function loop() {
    cx.clearRect(0, 0, W, H);
    P = P.filter(p => {
      p.life -= p.dec;
      if (p.life <= 0 || p.y > H + 40) return false;
      cx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.4));
      if (p.k === 'r') { p.r += p.vr; p.vr *= 0.93; cx.strokeStyle = p.c; cx.lineWidth = 4 * p.life; cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, 6.283); cx.stroke(); return true; }
      p.vy += p.g; p.x += p.vx; p.y += p.vy; p.vx *= 0.99;
      cx.fillStyle = p.c;
      if (p.k === 'd') { cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, 6.283); cx.fill(); }
      else { p.rot += p.vr; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot); if (p.k === 's') { starPath(p.r); cx.fill(); } else cx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); cx.restore(); }
      return true;
    });
    cx.globalAlpha = 1;
    raf = P.length ? requestAnimationFrame(loop) : 0;
    if (!raf) cx.clearRect(0, 0, W, H);
  }

  /* ================= DOM 演出 ================= */
  function pop(text, x, y, cls) {
    const el = document.createElement('div');
    el.className = 'pop ' + (cls || ''); el.textContent = text; el.setAttribute('aria-hidden', 'true');
    el.style.left = (x == null ? W / 2 : x) + 'px'; el.style.top = (y == null ? H * 0.42 : y) + 'px';
    document.body.appendChild(el); setTimeout(() => el.remove(), 1300);
  }
  // 同時に起きた節目は重ねず、順番に見せる
  const queue = []; let showing = false;
  function banner(text, cls, sub) { queue.push({ text, cls, sub }); if (queue.length > 4) queue.splice(0, queue.length - 4); if (!showing) next(); }
  function next() {
    const b = queue.shift();
    if (!b) { showing = false; return; }
    showing = true;
    const el = document.createElement('div');
    el.className = 'banner ' + (b.cls || ''); el.setAttribute('aria-hidden', 'true');
    el.innerHTML = SQ.esc(b.text) + (b.sub ? '<small>' + SQ.esc(b.sub) + '</small>' : '');
    document.body.appendChild(el);
    setTimeout(() => { el.remove(); next(); }, calm() ? 900 : 1400);
  }
  function flash(color) { if (calm()) return; const f = $('#flash'); f.style.background = color || '#fff'; f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
  function shake(el, big) { if (calm() || !el) return; const c = big ? 'shake2' : 'shake'; el.classList.remove(c); void el.offsetWidth; el.classList.add(c); }
  function bump(el) { if (!el) return; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  // 画面中央の正誤マーク（本試験モード）
  let judgeEl = null;
  function judge(kind, word, sub) {
    if (judgeEl) judgeEl.remove();
    const el = document.createElement('div');
    el.className = 'judge ' + kind; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<b>' + (kind === 'ok' ? '◯' : kind === 'mid' ? '△' : '✕') + '</b><span>' + SQ.esc(word || '') + '</span>' + (sub ? '<small>' + SQ.esc(sub) + '</small>' : '');
    document.body.appendChild(el); judgeEl = el;
    setTimeout(() => { if (judgeEl === el) { el.remove(); judgeEl = null; } }, 900);
  }
  // ハンコ：正解は朱色、不正解はオレンジの「伸びしろ」。押した瞬間の音は簿記クエストと同じく少し遅らせる
  function stamp(host, ok, text) {
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'stamp ' + (ok ? 'ok' : 'ng'); el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<b>' + SQ.esc(text || (ok ? '正解' : '伸びしろ')) + '</b>';
    host.appendChild(el);
    play('stamp', !!ok, 0.19);
  }
  // フィーバー：画面の光と、練習中の BGM をフィーバーの曲に（簿記クエストと同じ）
  function fever(on) {
    feverOn = !!on;
    document.body.classList.toggle('fever', feverOn && !calm());
    if (bgm && /^(practice|fever)$/.test(bgm.current() || '')) bgm.play(feverOn ? 'fever' : 'practice');
  }
  // tick(p) は数字が回る間に呼ぶ（簿記クエストの「カウント」の音）
  function countUp(el, to, ms, digits, tick) {
    if (!el) return;
    const d = digits || 0;
    if (calm()) { el.textContent = to.toFixed(d); return; }
    const t0 = performance.now();
    const step = t => { const k = Math.min(1, (t - t0) / (ms || 900)), e = 1 - Math.pow(1 - k, 3); el.textContent = (to * e).toFixed(d); if (tick) tick(k); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  /* ================= XPゲージ ================= */
  // 獲得XPをゲージへ集める音（コインが届く「チャリ」を数回、最後にレジの「ガチャ・チーン」で確定）
  let xpTimer = 0, xpPay = 0;
  function xpGain(gain, before, after) {
    const el = $('#xpbar');
    const a = SQ.levelOf(before), b = SQ.levelOf(after);
    el.querySelector('.xl b').textContent = b.lv;
    el.querySelector('.xg').textContent = '+' + gain + ' XP';
    const u = el.querySelector('u');
    if (b.lv > a.lv) { u.style.transform = 'scaleX(1)'; setTimeout(() => { u.style.transition = 'none'; u.style.transform = 'scaleX(0)'; void u.offsetWidth; u.style.transition = ''; u.style.transform = 'scaleX(' + (b.into / b.need) + ')'; }, 300); }
    else u.style.transform = 'scaleX(' + (b.into / b.need) + ')';
    el.classList.add('show'); el.classList.toggle('lvup', b.lv > a.lv);
    clearTimeout(xpTimer); xpTimer = setTimeout(() => el.classList.remove('show', 'lvup'), 1800);
    const pay = ++xpPay, total = Math.min(12, 3 + Math.round(gain / 6)), gap = 70;
    if (!calm()) for (let i = 1; i <= total; i++) setTimeout(() => { if (pay === xpPay) play('coinTick', i); }, 120 + i * gap);
    const at = calm() ? 450 : 160 + (total + 1) * gap;
    setTimeout(() => { if (pay === xpPay) play('register'); }, at);
    if (b.lv > a.lv) {
      const t = SQ.titleOf(b.lv), up = t !== SQ.titleOf(a.lv);
      setTimeout(() => {
        play('level'); confetti(60);
        banner('LEVEL UP', 'lv', 'Lv.' + b.lv + (up ? '　称号「' + t + '」' : ''));
        if (up) setTimeout(() => play('record'), 1500);
      }, at + 320);
    }
  }

  /* ================= 読み上げ（口述の試験官） ================= */
  // 読み上げの間は BGM を下げたままにする（簿記クエストと同じ）
  function speak(text) {
    if (!set().voice || !window.speechSynthesis) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text).replace(/^(主査|副査)「|」$/g, ''));
      u.lang = 'ja-JP'; u.rate = 1.05;
      const v = speechSynthesis.getVoices().find(v => /ja/i.test(v.lang));
      if (v) u.voice = v;
      u.onstart = () => bgmHold(true);
      u.onend = u.onerror = () => bgmHold(false);
      speechSynthesis.speak(u);
    } catch (e) { /* 読み上げできない端末では黙って続ける */ }
  }
  function hush() { try { window.speechSynthesis && speechSynthesis.cancel(); } catch (e) { /* noop */ } bgmHold(false); }
  // 一度もタップされていないページで振動を呼ぶとブラウザが警告を出すので、操作があった後だけ
  function haptic(ms) {
    const ua = navigator.userActivation;
    if (!set().fx || !navigator.vibrate || (ua && !ua.hasBeenActive)) return;
    try { navigator.vibrate(ms || 10); } catch (e) { /* noop */ }
  }

  SQ.fx = {
    play, setVol, unlock, burst, stars, confetti, ring, clear, pop, banner, flash, shake, bump, judge, stamp, fever, countUp, xpGain, speak, hush, haptic, calm,
    bgm: bgmPlay, bgmStop, bgmHold, setBgmVol, bgmNow: () => (bgm ? bgm.current() : null), sounds: () => Object.keys(SFX), audio: () => ac
  };
})();
