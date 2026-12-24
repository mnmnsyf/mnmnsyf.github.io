// 惊喜特效：哪天放什么、长什么样，全部来自 tasks.json 的 "effects" 列表（见 task-board-data 仓库的 AGENTS.md）。
// 这里只提供几种通用的“积木”（layer kind）：fall 往下飘、rise 往上升、streak 划过、burst 炸开、glow 光晕。
// 数据里的每一项把积木拼起来。这里不写任何日期或节日。
(function () {
  'use strict';
  const KINDS = ['fall', 'rise', 'streak', 'burst', 'glow'];
  const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i;
  const num = (v, d, lo, hi) => { v = +v; if (!isFinite(v)) v = d; return Math.min(hi, Math.max(lo, v)); };
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const colors = v => { const a = (Array.isArray(v) ? v : [v]).filter(c => typeof c === 'string' && COLOR.test(c.trim())).map(c => c.trim()); return a.length ? a.slice(0, 12) : null; };
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---- which effect is on for a date ----
  function matches(e, day) {
    const md = day.slice(5);
    const one = d => typeof d === 'string' && (d === day || (/^\d{2}-\d{2}$/.test(d) && d === md));
    if (one(e.date)) return true;
    if (Array.isArray(e.dates) && e.dates.some(one)) return true;
    if (typeof e.from === 'string' && typeof e.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.from) && /^\d{4}-\d{2}-\d{2}$/.test(e.to)) return day >= e.from && day <= e.to;
    return false;
  }
  function clean(e) {
    if (!e || typeof e !== 'object') return null;
    const layers = (Array.isArray(e.layers) ? e.layers : []).filter(l => l && KINDS.includes(l.kind)).slice(0, 4);
    const icon = str(e.icon, 4), message = str(e.message, 40), say = str(e.say, 80);
    if (!layers.length && !icon && !message) return null;
    return { id: str(e.id, 60) || 'fx', icon, message, say, duration: num(e.duration, 6, 2, 12), layers };
  }
  function forDay(list, day) {
    if (!Array.isArray(list)) return null;
    for (const e of list) if (e && matches(e, day)) { const c = clean(e); if (c) return c; }
    return null;
  }

  // ---- drawing ----
  let canvas = null, raf = 0, msgEl = null;
  function stop() {
    cancelAnimationFrame(raf); raf = 0;
    if (canvas) { canvas.remove(); canvas = null; }
    if (msgEl) { msgEl.remove(); msgEl = null; }
  }
  function particle(l, W, H, base) {
    const p = { shape: l.shape, emoji: l.emoji, color: pick(l.colors), size: rnd(l.size[0], l.size[1]), rot: rnd(0, 6.28), vr: rnd(-0.08, 0.08), phase: rnd(0, 6.28), life: 1, ...base };
    return p;
  }
  function build(e, W, H) {
    const parts = [];
    for (const raw of e.layers) {
      const l = {
        kind: raw.kind,
        shape: ['dot', 'rect', 'emoji', 'star'].includes(raw.shape) ? raw.shape : (raw.emoji ? 'emoji' : raw.kind === 'burst' ? 'rect' : 'dot'),
        emoji: str(raw.emoji, 4) || '✦',
        colors: colors(raw.colors || raw.color) || ['#ffffff'],
        count: Math.round(num(raw.count, raw.kind === 'burst' ? 90 : raw.kind === 'streak' ? 7 : 50, 1, 300)),
        speed: num(raw.speed, 1, 0.2, 4),
        size: Array.isArray(raw.size) ? [num(raw.size[0], 3, 1, 60), num(raw.size[1], 6, 1, 60)] : [num(raw.size, 4, 1, 60), num(raw.size, 4, 1, 60) * 1.6],
        sway: num(raw.sway, 1, 0, 4),
        angle: num(raw.angle, 35, -80, 80),
        origin: ['top', 'center', 'random', 'bottom'].includes(raw.origin) ? raw.origin : 'top',
        times: Math.round(num(raw.times, 1, 1, 8)),
        strength: num(raw.strength, 0.35, 0.05, 1)
      };
      if (l.size[1] < l.size[0]) l.size = [l.size[1], l.size[0]];
      if (l.kind === 'fall') for (let i = 0; i < l.count; i++) parts.push(particle(l, W, H, { k: 'fall', x: rnd(0, W), y: rnd(-H * 0.5, H * 0.35), vy: rnd(0.6, 1.4) * l.speed, sway: l.sway }));
      if (l.kind === 'rise') for (let i = 0; i < l.count; i++) parts.push(particle(l, W, H, { k: 'rise', x: rnd(0, W), y: rnd(H * 0.35, H * 1.15), vy: -rnd(1.2, 2.2) * l.speed, sway: l.sway }));
      if (l.kind === 'streak') for (let i = 0; i < l.count; i++) {
        const a = l.angle * Math.PI / 180;
        parts.push(particle(l, W, H, { k: 'streak', x: rnd(-W * 0.2, W * 0.9), y: rnd(-H * 0.3, H * 0.4), vx: Math.cos(a) * 7 * l.speed, vy: Math.sin(Math.abs(a)) * 7 * l.speed, len: rnd(50, 110), delay: rnd(0, e.duration * 0.7) }));
      }
      if (l.kind === 'burst') for (let b = 0; b < l.times; b++) {
        const ox = l.origin === 'random' ? rnd(W * 0.15, W * 0.85) : W / 2;
        const oy = l.origin === 'top' ? -10 : l.origin === 'bottom' ? H + 10 : l.origin === 'random' ? rnd(H * 0.15, H * 0.5) : H * 0.4;
        const delay = l.times > 1 ? b * (e.duration * 0.7 / l.times) : 0;
        const per = Math.max(1, Math.round(l.count / l.times));
        for (let i = 0; i < per; i++) {
          const ang = l.origin === 'top' ? rnd(0.15, Math.PI - 0.15) : l.origin === 'bottom' ? -rnd(0.3, Math.PI - 0.3) : rnd(0, 6.28);
          const sp = rnd(2, 7) * l.speed;
          parts.push(particle(l, W, H, { k: 'burst', x: ox, y: oy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, delay, fade: l.origin === 'random' || l.origin === 'center' }));
        }
      }
      if (l.kind === 'glow') parts.push({ k: 'glow', colors: l.colors, strength: l.strength, phase: 0 });
    }
    return parts;
  }
  function drawShape(g, p, alpha) {
    g.globalAlpha = alpha; g.shadowBlur = 0;
    if (p.shape === 'emoji') { g.font = Math.round(p.size * 3) + 'px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.save(); g.translate(p.x, p.y); g.rotate(p.k === 'burst' ? p.rot : 0); g.fillText(p.emoji, 0, 0); g.restore(); return; }
    g.fillStyle = p.color;
    // a soft dark edge so white snow and stars still show on light cards
    g.shadowColor = 'rgba(20,40,70,.35)'; g.shadowBlur = 3;
    if (p.shape === 'rect') { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); g.restore(); return; }
    if (p.shape === 'star') { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? p.size / 2.4 : p.size; g.lineTo(Math.cos(i * Math.PI / 5) * r, Math.sin(i * Math.PI / 5) * r); } g.closePath(); g.fill(); g.restore(); return; }
    g.beginPath(); g.arc(p.x, p.y, p.size / 2, 0, 6.28); g.fill();
    g.shadowBlur = 0;
  }

  function play(e, opts) {
    stop();
    if (!e) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (e.message) {
      msgEl = document.createElement('div'); msgEl.className = 'fx-msg'; msgEl.textContent = (e.icon ? e.icon + ' ' : '') + e.message;
      document.body.appendChild(msgEl);
      requestAnimationFrame(() => msgEl && msgEl.classList.add('on'));
      setTimeout(() => { if (msgEl) msgEl.classList.remove('on'); }, Math.max(2500, e.duration * 1000 - 800));
      setTimeout(() => { if (msgEl && !raf) { msgEl.remove(); msgEl = null; } }, e.duration * 1000 + 600);
    }
    if (reduce || !e.layers.length) return;
    canvas = document.createElement('canvas'); canvas.className = 'fx-canvas';
    document.body.appendChild(canvas);
    const dpr = window.devicePixelRatio || 1;
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const g = canvas.getContext('2d'); g.scale(dpr, dpr);
    const parts = build(e, W, H);
    const t0 = performance.now(), T = e.duration * 1000;
    const tick = now => {
      const t = now - t0, sec = t / 1000;
      if (t > T + 300) { stop(); return; }
      const fadeAll = t > T - 900 ? Math.max(0, (T - t) / 900) : Math.min(1, t / 300);
      g.clearRect(0, 0, W, H);
      for (const p of parts) {
        if (p.k === 'glow') {
          const a = p.strength * 0.55 * fadeAll * (0.6 + 0.4 * Math.sin(sec * 3));
          p.colors.forEach((c, i) => {
            const x = ((i + 0.5) / p.colors.length) * W;
            const grd = g.createRadialGradient(x, 0, 0, x, 0, W * 0.32);
            grd.addColorStop(0, c); grd.addColorStop(1, 'rgba(0,0,0,0)');
            g.globalAlpha = a; g.fillStyle = grd; g.fillRect(0, 0, W, H * 0.35);
          });
          continue;
        }
        if (p.delay && sec < p.delay) continue;
        if (p.k === 'fall' || p.k === 'rise') {
          p.y += p.vy; p.x += Math.sin(sec * 1.5 + p.phase) * 0.6 * p.sway; p.rot += p.vr;
          if (p.k === 'fall' && p.y > H + 20 && t < T - 1500) { p.y = -20; p.x = rnd(0, W); }
          if (p.k === 'rise' && p.y < -40 && t < T - 1500) { p.y = H + 30; p.x = rnd(0, W); }
          drawShape(g, p, fadeAll * 0.9);
        } else if (p.k === 'streak') {
          p.x += p.vx; p.y += p.vy;
          if (p.x > W + 120 || p.y > H + 120) { if (t < T - 1500) { p.x = rnd(-W * 0.2, W * 0.6); p.y = rnd(-H * 0.3, H * 0.2); p.delay = sec + rnd(0.3, 1.5); } continue; }
          const len = p.len, n = Math.hypot(p.vx, p.vy) || 1;
          const tx = p.x - p.vx / n * len, ty = p.y - p.vy / n * len;
          const grd = g.createLinearGradient(p.x, p.y, tx, ty);
          grd.addColorStop(0, p.color); grd.addColorStop(1, 'rgba(255,255,255,0)');
          g.shadowColor = 'rgba(20,40,70,.45)'; g.shadowBlur = 4;
          g.globalAlpha = fadeAll; g.strokeStyle = grd; g.lineWidth = Math.max(1, p.size / 2); g.lineCap = 'round';
          g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(tx, ty); g.stroke();
          g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, Math.max(1, p.size / 2), 0, 6.28); g.fill();
          g.shadowBlur = 0;
        } else if (p.k === 'burst') {
          p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.vx *= 0.985; p.rot += p.vr * 3;
          if (p.fade) p.life = Math.max(0, p.life - 0.012);
          if (p.life <= 0 || p.y > H + 30) continue;
          drawShape(g, p, fadeAll * p.life);
        }
      }
      g.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  window.TBFX = { forDay, play, stop };
})();
