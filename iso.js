/* Объёмная карта лагеря · Штаб лагерей · версия 2
   Лагерь сверху под углом (изометрия) на Canvas 2D, без 3D-движка, чтобы шло на слабых телефонах.
   Неподвижная часть (земля, частокол, дома, деревья) рисуется один раз в два слоя-картинки,
   а каждый кадр сверху рисуются только костры, свет, жители, дозорные и подписи.
   Камера летит между районами плавно, по кривой, с лёгким отлётом. Соседние районы при этом гаснут.
   Данные (ники, лагеря) приходят из app.js, который читает residents.json. */
(function () {
  'use strict';

  const TX = 16, TY = 8;            /* половина ширины и высоты клетки в мировых единицах */
  const PH = 3;                     /* высота площадки района */
  const WALL = 15;                  /* высота частокола */
  const YELLOW = '#ffd24a';
  const ORDER = ['СТ', 'МС', 'ЛЗ', 'КС', 'РЗ'];

  /* Районы на сетке 12×12: [gx0, gy0, gx1, gy1] */
  const BOX = {
    СТ: [0.45, 0.6, 11.55, 2.75],
    МС: [0.45, 3.15, 5.7, 7.3],
    ЛЗ: [6.3, 3.15, 11.55, 7.3],
    КС: [0.45, 7.7, 5.7, 11.55],
    РЗ: [6.3, 7.7, 11.55, 11.55]
  };
  const FIRE = { СТ: [6, 2.35] };
  for (const k of ['МС', 'ЛЗ', 'КС', 'РЗ']) { const b = BOX[k]; FIRE[k] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2 + 0.1]; }

  function seatsOf(k) {
    if (k === 'СТ') {
      const r = [];
      for (let j = 0; j < 5; j++) r.push([1.5 + j * 2.25, 1.15]);
      for (let j = 0; j < 5; j++) r.push([2.6 + j * 2.2, 2.0]);
      return r;
    }
    const [fx, fy] = FIRE[k], r = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 4 + Math.PI * 2 * i / 10;           /* первое место ближе к зрителю */
      r.push([fx + Math.cos(a) * 2.2, fy + Math.sin(a) * 1.5]);
    }
    return r;
  }
  const SEATS = {}; for (const k in BOX) SEATS[k] = seatsOf(k);

  /* Значки районов (те же, что на прежней карте), рисуются в подписях */
  const ICON = {
    СТ: 'M0 22V4h6v4h4V4h6v4h4V4h6v18M10 22v-8h6v8', МС: 'M2 20l10-10M8 6l4-4 6 6-4 4M14 14l6 6',
    ЛЗ: 'M8 2h6v6h6v6h-6v6H8v-6H2V8h6z', КС: 'M2 10h20l-2 10H4zM6 10V6h12v4M9 4h6',
    РЗ: 'M11 22V10M5 6a8 8 0 0 1 12 0M2 3a12 12 0 0 1 18 0M8 9a4 4 0 0 1 6 0'
  };
  const PATH = {}; if (window.Path2D) for (const k in ICON) PATH[k] = new Path2D(ICON[k]);

  /* Повторяемый «случай», чтобы деревья и камни не прыгали между кадрами */
  function rnd(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const R = rnd(1802);
  const TREES = [], STONES = [], TUFTS = [], GRAVEL = [];
  while (TREES.length < 64) {
    const gx = -4 + R() * 20, gy = -4 + R() * 20;
    if (gx > -1.3 && gx < 13.3 && gy > -1.3 && gy < 13.3) continue;
    if (gy < -0.5 && gx > 4.6 && gx < 7.4) continue;              /* дорога от ворот */
    TREES.push([gx, gy, 0.85 + R() * 0.5, R()]);
  }
  TREES.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
  for (let i = 0; i < 70; i++) STONES.push([-3 + R() * 18, -3 + R() * 18, R()]);
  for (let i = 0; i < 90; i++) TUFTS.push([-3.5 + R() * 19, -3.5 + R() * 19, R()]);
  for (let i = 0; i < 160; i++) GRAVEL.push([R(), R(), R()]);
  const hash = s => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  const SKIN = ['#e2b892', '#c99572', '#a8714f', '#eccaa8'];
  const PANTS = ['#2c3138', '#3a3428', '#283244', '#33382b'];

  let A = null;                     /* то, что передал app.js */
  let cv, ctx, W = 0, H = 0, dpr = 1;
  const cam = { x: 0, y: 92, s: 1 };
  let tw = null, zoomK = null, prevK = null, focusA = 0, hits = [], t = 0, clock = 0, last = 0, visible = true, dirty = true;
  const still = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* Слои-картинки неподвижной части лагеря */
  const X0 = -330, Y0 = -135, WU = 660, HU = 405;
  let CS = 2.6;                     /* точек слоя на мировую единицу: подбирается под экран */
  const layer = { camp: null, bg: null, fg: null };
  let fade = null, fadeT = -1;

  /* ---------- Проекция: P и S переключаются между экраном и слоями ---------- */
  let S = 1;
  function Pcam(gx, gy, h) { return [W / 2 + ((gx - gy) * TX - cam.x) * cam.s, H / 2 + ((gx + gy) * TY - (h || 0) - cam.y) * cam.s]; }
  function Pcache(gx, gy, h) { return [((gx - gy) * TX - X0) * CS, ((gx + gy) * TY - (h || 0) - Y0) * CS]; }
  let P = Pcam;
  function toGrid(sx, sy) {
    const wx = (sx - W / 2) / cam.s + cam.x, wy = (sy - H / 2) / cam.s + cam.y + PH;
    return [(wx / TX + wy / TY) / 2, (wy / TY - wx / TX) / 2];
  }

  /* ---------- Рисование ---------- */
  function path(pts) { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); }
  function poly(pts, fill, stroke, lw) {
    path(pts);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
  }
  function line(a, b, col, lw) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke(); }
  function rr(x, y, w, h, r, fill) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); else ctx.rect(x, y, w, h);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  }
  function ell(x, y, rx, ry, fill) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(.1, rx), Math.max(.1, ry), 0, 0, 7); ctx.fillStyle = fill; ctx.fill(); }
  function hex2(hex) { const n = parseInt(hex.slice(1, 7), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
  function shade(hex, f) {
    if (hex[0] !== '#') return hex;
    const m = v => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
    const [r, g, b] = hex2(hex); return '#' + [m(r), m(g), m(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  function rgba(hex, a) { const [r, g, b] = hex2(hex); return `rgba(${r},${g},${b},${a})`; }
  /* Грань с переходом света: сверху светлее (луна), снизу темнее */
  function face(pts, top, bot) {
    let y0 = 1e9, y1 = -1e9; for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    if (y1 - y0 < .5) { poly(pts, top); return; }
    const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, top); g.addColorStop(1, bot);
    poly(pts, g);
  }
  function glow(p, r, c) {
    if (r < 1) return;
    const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
    g.addColorStop(0, c); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(p[0] - r, p[1] - r, r * 2, r * 2);
  }
  function lit(fn) { ctx.globalCompositeOperation = 'lighter'; fn(); ctx.globalCompositeOperation = 'source-over'; }

  /* Коробка: крыша и две передние стены, у стен свет сверху */
  function box(x0, y0, x1, y1, h0, h1, top, left, right) {
    face([P(x0, y1, h0), P(x1, y1, h0), P(x1, y1, h1), P(x0, y1, h1)], shade(left, .08), shade(left, -.25));
    face([P(x1, y0, h0), P(x1, y1, h0), P(x1, y1, h1), P(x1, y0, h1)], shade(right, .05), shade(right, -.3));
    poly([P(x0, y0, h1), P(x1, y0, h1), P(x1, y1, h1), P(x0, y1, h1)], top);
  }
  /* Дом с двускатной крышей, конёк вдоль gx */
  function house(x0, y0, x1, y1, h, rh, wall, roof, o) {
    o = o || {};
    const ym = (y0 + y1) / 2, e = 0.12, lw = Math.max(.6, .5 * S);
    box(x0, y0, x1, y1, PH, h, wall, wall, shade(wall, -.12));
    for (let i = 1; i < 4; i++) { const hh = PH + (h - PH) * i / 4; line(P(x0, y1, hh), P(x1, y1, hh), 'rgba(0,0,0,.18)', lw); line(P(x1, y0, hh), P(x1, y1, hh), 'rgba(0,0,0,.2)', lw); }
    poly([P(x0 - e, y0 - e, h), P(x1 + e, y0 - e, h), P(x1 + e, ym, h + rh), P(x0 - e, ym, h + rh)], shade(roof, -.15));
    poly([P(x1 + e, y0 - e, h), P(x1 + e, y1 + e, h), P(x1 + e, ym, h + rh)], shade(wall, -.22));
    face([P(x0 - e, ym, h + rh), P(x1 + e, ym, h + rh), P(x1 + e, y1 + e, h), P(x0 - e, y1 + e, h)], shade(roof, .12), shade(roof, -.2));
    const n = Math.max(3, Math.round((x1 - x0) * 3));
    for (let i = 1; i < n; i++) { const gx = x0 + (x1 - x0) * i / n; line(P(gx, ym, h + rh), P(gx, y1 + e, h), 'rgba(0,0,0,.18)', lw); }
    line(P(x0 - e, ym, h + rh), P(x1 + e, ym, h + rh), shade(roof, .3), Math.max(1, .8 * S));
    if (o.win) for (const [gx, w] of o.win) win(gx, y1, w, PH + 3.5, PH + 7.5);
    if (o.door) win(o.door, y1, 0.32, PH, PH + 8, '#1a130d');
  }
  /* Окно или дверь в стене gy = const */
  function win(c, wall, w, h0, h1, col) {
    poly([P(c - w, wall, h0), P(c + w, wall, h0), P(c + w, wall, h1), P(c - w, wall, h1)], col || '#ffc46b', 'rgba(0,0,0,.45)', Math.max(.6, .5 * S));
    if (!col) lit(() => glow(P(c, wall, (h0 + h1) / 2), 14 * S, 'rgba(255,170,80,.22)'));
  }
  function pyramid(x0, y0, x1, y1, h0, h1, left, right) {
    const ap = P((x0 + x1) / 2, (y0 + y1) / 2, h1);
    face([P(x0, y1, h0), P(x1, y1, h0), ap], shade(left, .1), shade(left, -.2));
    face([P(x1, y0, h0), P(x1, y1, h0), ap], shade(right, .05), shade(right, -.25));
  }

  /* ---------- Земля и окрестности ---------- */
  function ground(isP) {
    const c = P(6, 6), g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], 380 * S);
    g.addColorStop(0, '#222c3a'); g.addColorStop(.6, '#18202c'); g.addColorStop(1, '#0d1219');
    poly([P(-6, isP ? -1.15 : -6), P(18, isP ? -1.15 : -6), P(18, 18), P(-6, 18)], g);
    if (!isP) { face([P(5.3, -6), P(6.7, -6), P(6.7, 0), P(5.3, 0)], 'rgba(44,52,64,.5)', 'rgba(44,52,64,.95)'); for (let i = 0; i < 6; i++) line(P(5.7, -i - .3), P(5.7, -i - .8), 'rgba(0,0,0,.25)', S * .8); }
    poly([P(-0.5, -0.5), P(12.5, -0.5), P(12.5, 12.5), P(-0.5, 12.5)], '#27303d');
    /* мощёные дорожки между районами */
    poly([P(5.7, 2.95), P(6.3, 2.95), P(6.3, 11.75), P(5.7, 11.75)], '#343d4a');
    poly([P(0.25, 2.8), P(11.75, 2.8), P(11.75, 3.1), P(0.25, 3.1)], '#343d4a');
    poly([P(0.25, 7.3), P(11.75, 7.3), P(11.75, 7.7), P(0.25, 7.7)], '#343d4a');
    const lw = Math.max(.5, .4 * S);
    for (let i = 0; i < 26; i++) { const gy = 3.2 + i * 0.33; line(P(5.75, gy), P(6.25, gy), 'rgba(0,0,0,.22)', lw); }
    for (let i = 0; i < 34; i++) { const gx = 0.4 + i * 0.33; line(P(gx, 7.33), P(gx, 7.67), 'rgba(0,0,0,.22)', lw); }
    for (const [gx, gy, v] of STONES) { if (isP && gy < -1) continue; const p = P(gx, gy); ell(p[0], p[1], (1.2 + v) * S, (.6 + v * .4) * S, v > .5 ? '#323b48' : '#2a323e'); }
    ctx.lineWidth = Math.max(.6, .5 * S);
    for (const [gx, gy, v] of TUFTS) {
      if (isP && gy < -1) continue; if (gx > -0.6 && gx < 12.6 && gy > -0.6 && gy < 12.6) continue;
      const p = P(gx, gy); ctx.strokeStyle = v > .5 ? '#2c3b33' : '#25332c';
      ctx.beginPath(); for (const dx of [-1.4, 0, 1.4]) { ctx.moveTo(p[0] + dx * S, p[1]); ctx.lineTo(p[0] + dx * 1.6 * S, p[1] - 3 * S); } ctx.stroke();
    }
  }
  function tree(gx, gy, k, v) {
    const b = P(gx, gy), s = S * k;
    ell(b[0] + 3 * s, b[1] + 1 * s, 8 * s, 3 * s, 'rgba(0,0,0,.3)');
    line([b[0], b[1]], [b[0], b[1] - 5 * s], '#2a1f17', 1.6 * s);
    for (let i = 0; i < 4; i++) {
      const y = b[1] - (4 + i * 5.5) * s, w = (9 - i * 2) * s, hgt = 10 * s;
      poly([[b[0] - w, y], [b[0] + w, y], [b[0], y - hgt]], v > .5 ? '#13252a' : '#112126');
      poly([[b[0] - w, y], [b[0], y - hgt], [b[0] - w * .25, y]], 'rgba(120,160,190,.09)');
    }
  }
  function trees(front, isP) {
    for (const [gx, gy, k, v] of TREES) {
      const d = gx + gy;
      if (front ? d < 12 : d >= 12) continue;
      if (isP && gy < -1) continue;
      tree(gx, gy, k, v);
    }
  }

  /* ---------- Частокол, ворота, дамба, вышки ---------- */
  function palisade(a, b, h, base, alpha) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / 0.42)), along = (b[0] - a[0]) !== 0;
    ctx.globalAlpha = alpha;
    if (alpha === 1) { /* тень у основания внутри */
      const nx = along ? 0 : 1, ny = along ? 1 : 0;
      face([P(a[0], a[1]), P(b[0], b[1]), P(b[0] + nx * .7, b[1] + ny * .7), P(a[0] + nx * .7, a[1] + ny * .7)], 'rgba(0,0,0,.35)', 'rgba(0,0,0,0)');
    }
    const lt = shade(base, .18), dk = shade(base, -.4);
    for (let i = 0; i < n; i++) {
      const f0 = i / n, f1 = (i + 1) / n, fm = (f0 + f1) / 2;
      const p = f => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      const [x0, y0] = p(f0 + .02 / n * 4), [x1, y1] = p(f1 - .02 / n * 4), [xm, ym] = p(fm), hh = h + ((i * 7) % 3) * .8;
      const q0 = P(x0, y0, 0), q1 = P(x1, y1, 0), q2 = P(x1, y1, hh), q3 = P(xm, ym, hh + 3), q4 = P(x0, y0, hh);
      const g = ctx.createLinearGradient(q0[0], 0, q1[0] + .01, 0);
      g.addColorStop(0, lt); g.addColorStop(.5, base); g.addColorStop(1, dk);
      poly([q0, q1, q2, q3, q4], g);
    }
    for (const f of [.32, .72]) line(P(a[0], a[1], h * f), P(b[0], b[1], h * f), 'rgba(20,14,10,.7)', Math.max(1, 1.1 * S));
    ctx.globalAlpha = 1;
  }
  function gate(col) {
    const y = 0;
    for (const gx of [5.05, 6.95]) box(gx - .18, y - .18, gx + .18, y + .18, 0, WALL + 9, '#5a4530', '#4a3826', '#3a2c1e');
    box(4.85, -.15, 7.15, .15, WALL + 6, WALL + 8.5, '#5f4a34', '#4a3826', '#3a2c1e');
    poly([P(5.25, y, 0), P(6.75, y, 0), P(6.75, y, WALL + 5.5), P(5.25, y, WALL + 5.5)], '#140f0b');
    face([P(5.25, y, 0), P(5.85, y + .35, 0), P(5.85, y + .35, WALL + 4), P(5.25, y, WALL + 4)], '#6a5038', '#3b2c1e');
    face([P(6.75, y, 0), P(6.15, y + .35, 0), P(6.15, y + .35, WALL + 4), P(6.75, y, WALL + 4)], '#5a4430', '#33261a');
    const t0 = P(5.55, y, WALL + 6), t1 = P(6.45, y, WALL + 6), b1 = P(6.45, y, WALL - 3), b0 = P(5.55, y, WALL - 3), tip = P(6, y, WALL - 5.5);
    face([t0, t1, b1, tip, b0], shade(col, .1), shade(col, -.35));
    const m = P(6, y, WALL + 1.5); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(1, .8 * S);
    ctx.beginPath(); ctx.arc(m[0], m[1], 2.6 * S, 0, 7); ctx.stroke();
    for (const gx of [4.75, 7.25]) { const p = P(gx, y + .1, WALL + 2); rr(p[0] - .8 * S, p[1] - 1 * S, 1.6 * S, 5 * S, .5 * S, '#3a2c1e'); }
  }
  function dam() {
    const x0 = -1.5, x1 = 13.5, y = -0.2, h = 26, lw = Math.max(.6, .5 * S);
    face([P(x0, y, 0), P(x1, y, 0), P(x1, y, h), P(x0, y, h)], '#6a7480', '#3a424c');
    poly([P(x0, y - 1, h), P(x1, y - 1, h), P(x1, y, h), P(x0, y, h)], '#7b8591');
    for (let i = 0; i <= 15; i++) { const gx = x0 + i; line(P(gx, y, 0), P(gx, y, h), 'rgba(0,0,0,.18)', lw); }
    for (let i = 1; i < 4; i++) line(P(x0, y, h * i / 4), P(x1, y, h * i / 4), 'rgba(0,0,0,.18)', lw);
    for (let i = 0; i < 12; i++) { const p = P(x0 + 0.75 + i * 1.25, y - .5, h + 1); rr(p[0] - .7 * S, p[1] - 4 * S, 1.4 * S, 4 * S, .4 * S, '#444c56'); }
    poly([P(5.1, y, 1), P(6.9, y, 1), P(6.9, y, 15), P(5.1, y, 15)], '#222930');
    poly([P(5.35, y, 3), P(6.65, y, 3), P(6.65, y, 12.5), P(5.35, y, 12.5)], 'rgba(255,200,110,.75)');
    lit(() => glow(P(6, y, 7), 26 * S, 'rgba(255,180,90,.25)'));
  }
  function tower(gx, gy, col) {
    const c = '#4f3d2c', lw = Math.max(1, 1.1 * S);
    for (const [dx, dy] of [[-.45, -.45], [.45, -.45], [.45, .45], [-.45, .45]]) line(P(gx + dx, gy + dy, 0), P(gx + dx * .8, gy + dy * .8, 26), c, lw * 1.3);
    for (const hh of [4, 14]) {
      line(P(gx - .45, gy + .45, hh), P(gx + .4, gy + .4, hh + 10), c, lw * .7); line(P(gx + .4, gy + .4, hh), P(gx - .4, gy + .4, hh + 10), c, lw * .7);
      line(P(gx + .45, gy - .45, hh), P(gx + .4, gy + .4, hh + 10), c, lw * .7); line(P(gx + .4, gy + .4, hh), P(gx + .4, gy - .4, hh + 10), c, lw * .7);
    }
    box(gx - .7, gy - .7, gx + .7, gy + .7, 24, 26.5, '#6b543c', '#4c3b2a', '#3d2f22');
    person(gx, gy - .1, 26.5, { col: '#4a5a46', v: 2, guard: true, small: true });
    for (const [dx, dy] of [[-.7, .7], [.7, .7], [.7, -.7], [-.7, -.7]]) line(P(gx + dx, gy + dy, 26.5), P(gx + dx, gy + dy, 35), c, lw * .8);
    line(P(gx - .7, gy + .7, 30), P(gx + .7, gy + .7, 30), c, lw * .8); line(P(gx + .7, gy - .7, 30), P(gx + .7, gy + .7, 30), c, lw * .8);
    pyramid(gx - .85, gy - .85, gx + .85, gy + .85, 35, 43, shade(col, -.3), shade(col, -.5));
    const lp = P(gx + .55, gy + .55, 33); ell(lp[0], lp[1], 1.4 * S, 1.1 * S, '#d8dde3');
  }

  /* ---------- Площадки районов: у каждого свой пол и свой бордюр ---------- */
  function platform(k, col, isP) {
    const [x0, y0, x1, y1] = BOX[k];
    box(x0, y0, x1, y1, 0, PH, '#2a3340', shade(col, -.55), shade(col, -.65));
    const top = [P(x0, y0, PH), P(x1, y0, PH), P(x1, y1, PH), P(x0, y1, PH)];
    poly(top, '#2b3542'); poly(top, rgba(col, .14));
    ctx.save(); path(top); ctx.clip();
    const lw = Math.max(.6, .5 * S), ln = (a, b, c) => line(a, b, c, lw);
    if (k === 'СТ') { /* каменная мостовая */
      for (let gx = x0; gx <= x1; gx += .55) ln(P(gx, y0, PH), P(gx, y1, PH), 'rgba(0,0,0,.2)');
      for (let gy = y0; gy <= y1; gy += .55) ln(P(x0, gy, PH), P(x1, gy, PH), 'rgba(0,0,0,.2)');
    } else if (k === 'МС') { /* доски */
      poly(top, 'rgba(150,110,70,.10)');
      for (let gy = y0; gy <= y1; gy += .32) ln(P(x0, gy, PH), P(x1, gy, PH), 'rgba(0,0,0,.22)');
      for (let i = 0; i < 40; i++) { const gx = x0 + ((i * 1.37) % (x1 - x0)), gy = y0 + (Math.floor(i / 3) * .32) % (y1 - y0); ln(P(gx, gy, PH), P(gx, gy + .32, PH), 'rgba(0,0,0,.2)'); }
    } else if (k === 'ЛЗ') { /* светлая плитка */
      poly(top, 'rgba(220,230,240,.07)');
      for (let gx = x0; gx <= x1; gx += .7) ln(P(gx, y0, PH), P(gx, y1, PH), 'rgba(255,255,255,.07)');
      for (let gy = y0; gy <= y1; gy += .7) ln(P(x0, gy, PH), P(x1, gy, PH), 'rgba(255,255,255,.07)');
    } else if (k === 'КС') { /* гравий */
      for (const [u, v, w] of GRAVEL) { const p = P(x0 + u * (x1 - x0), y0 + v * (y1 - y0), PH); ell(p[0], p[1], (.5 + w * .5) * S, (.3 + w * .3) * S, w > .5 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.2)'); }
    } else { /* земля и следы колёс */
      poly(top, 'rgba(90,70,50,.12)');
      for (const o of [0, .45]) { ctx.beginPath(); for (let i = 0; i <= 12; i++) { const f = i / 12, p = P(x0 + .9 + o + Math.sin(f * 3) * .5, y0 + .3 + f * (y1 - y0 - .6), PH); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); } ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = Math.max(1, 1.2 * S); ctx.stroke(); }
    }
    ctx.restore();
    poly(top, null, shade(col, .25), Math.max(1, 1 * S));
    for (const [gx, gy] of corners(k)) {
      line(P(gx, gy, PH), P(gx, gy, PH + 9), '#3a2c20', Math.max(1, .9 * S));
      const l = P(gx, gy, PH + 10); rr(l[0] - 1.2 * S, l[1] - 1.4 * S, 2.4 * S, 2.8 * S, .6 * S, isP ? '#cfe8ff' : '#ffcf7a');
    }
  }
  function corners(k) { const [x0, y0, x1, y1] = BOX[k]; return [[x0 + .15, y0 + .15], [x1 - .15, y0 + .15], [x0 + .15, y1 - .15], [x1 - .15, y1 - .15]]; }
  const LAMPS = []; for (const k of ORDER) LAMPS.push(...corners(k));

  /* ---------- Постройки ---------- */
  function crate(gx, gy, h) {
    const h0 = h || PH;
    box(gx - .3, gy - .3, gx + .3, gy + .3, h0, h0 + 5, '#7a5d3d', '#5b442c', '#4a3723');
    line(P(gx - .3, gy + .3, h0), P(gx + .3, gy + .3, h0 + 5), 'rgba(0,0,0,.3)', Math.max(.6, .5 * S));
  }
  function barrel(gx, gy) {
    const p = P(gx, gy, PH), s = S, g = ctx.createLinearGradient(p[0] - 2.6 * s, 0, p[0] + 2.6 * s, 0);
    g.addColorStop(0, '#5a6672'); g.addColorStop(.5, '#3c4650'); g.addColorStop(1, '#262d34');
    ctx.fillStyle = g; ctx.fillRect(p[0] - 2.6 * s, p[1] - 7.5 * s, 5.2 * s, 7.5 * s);
    ell(p[0], p[1], 2.6 * s, 1.2 * s, '#262d34'); ell(p[0], p[1] - 7.5 * s, 2.6 * s, 1.2 * s, '#66727e');
    line([p[0] - 2.6 * s, p[1] - 2.5 * s], [p[0] + 2.6 * s, p[1] - 2.5 * s], 'rgba(0,0,0,.35)', .6 * s);
    line([p[0] - 2.6 * s, p[1] - 5 * s], [p[0] + 2.6 * s, p[1] - 5 * s], 'rgba(0,0,0,.35)', .6 * s);
  }
  function sandbags(gx0, gx1, gy) {
    for (let r = 0; r < 2; r++) for (let gx = gx0 + (r ? .2 : 0); gx < gx1; gx += .42) {
      const p = P(gx, gy, PH + r * 2.4); ell(p[0], p[1] - 1.2 * S, 3.6 * S, 1.8 * S, r ? '#8b7d62' : '#7a6d55'); ell(p[0] - .8 * S, p[1] - 1.8 * S, 2 * S, .8 * S, 'rgba(255,255,255,.08)');
    }
  }
  function props(k, camp) {
    const b = BOX[k], isP = camp === 'P';
    if (k === 'СТ') {
      if (!isP) { sandbags(2.4, 4.2, 2.45); sandbags(7.8, 9.6, 2.45); }
      barrel(0.95, 2.2); barrel(11.05, 2.25); crate(10.6, 1.05); crate(1.2, 1.0);
    } else if (k === 'МС') {
      if (isP) { /* турбинный зал */
        house(b[0] + .1, b[1] + .1, b[0] + 2.4, b[1] + 1.5, PH + 15, 4, '#5d6772', '#4a535d', { win: [[b[0] + .7, .25], [b[0] + 1.5, .25]] });
        for (let i = 0; i < 2; i++) { const p = P(b[0] + 3 + i * .9, b[1] + .6, PH), g = ctx.createLinearGradient(p[0] - 4 * S, 0, p[0] + 4 * S, 0); g.addColorStop(0, '#8b96a2'); g.addColorStop(1, '#3d454e'); ctx.fillStyle = g; ctx.fillRect(p[0] - 4 * S, p[1] - 11 * S, 8 * S, 11 * S); ell(p[0], p[1] - 11 * S, 4 * S, 1.8 * S, '#9aa5b0'); }
      } else { /* мастерская с трубой и наковальней */
        house(b[0] + .1, b[1] + .1, b[0] + 1.9, b[1] + 1.35, PH + 10, 5, '#6a5038', '#7a3e2c', { win: [[b[0] + .55, .22]], door: b[0] + 1.3 });
        box(b[0] + 1.4, b[1] + .2, b[0] + 1.7, b[1] + .5, PH + 12, PH + 21, '#5a5f66', '#4a4f56', '#3c4046');
        const a = P(b[0] + 2.6, b[1] + 1.7, PH); rr(a[0] - 1 * S, a[1] - 4 * S, 2 * S, 4 * S, .3 * S, '#3a3f46'); rr(a[0] - 3 * S, a[1] - 6 * S, 6 * S, 2 * S, .8 * S, '#5d636b');
      }
      crate(b[2] - .55, b[1] + .55); crate(b[2] - .55, b[1] + 1.2); crate(b[2] - 1.2, b[1] + .55); crate(b[2] - .55, b[1] + .55, PH + 5);
    } else if (k === 'ЛЗ') {
      const x0 = b[2] - 1.2, y0 = b[1] + .1, x1 = x0 + 1.1, y1 = y0 + .85, ym = (y0 + y1) / 2;
      poly([P(x1, y0, PH), P(x1, y1, PH), P(x1, ym, PH + 11)], '#a8ab9f');
      face([P(x0, ym, PH + 11), P(x1, ym, PH + 11), P(x1, y1 + .1, PH), P(x0, y1 + .1, PH)], '#e4e6dc', '#a9ad9f');
      for (let i = 1; i < 5; i++) { const gx = x0 + (x1 - x0) * i / 5; line(P(gx, ym, PH + 11), P(gx, y1 + .1, PH), 'rgba(0,0,0,.12)', Math.max(.6, .6 * S)); }
      const m = P(x0 + .55, y1 - .15, PH + 5); ctx.fillStyle = '#d83a3a'; ctx.fillRect(m[0] - 3.4 * S, m[1] - 1.1 * S, 6.8 * S, 2.2 * S); ctx.fillRect(m[0] - 1.1 * S, m[1] - 3.4 * S, 2.2 * S, 6.8 * S);
      box(b[0] + .5, b[1] + .4, b[0] + 1.6, b[1] + .8, PH + 1.5, PH + 2.3, '#7a8a6a', '#5b6a4f', '#4c5942');
      crate(b[0] + .55, b[1] + 1.4);
    } else if (k === 'КС') {
      house(b[0] + .1, b[3] - 1.5, b[0] + 1.9, b[3] - .1, PH + 10, 5, '#5f4834', '#5a4a3a', { door: b[0] + 1.0, win: [[b[0] + 1.6, .18]] });
      const p = P(b[2] - .75, b[1] + .75, PH);
      for (const dx of [-3.2, 3.2]) line([p[0] + dx * S, p[1]], [p[0] + dx * .8 * S, p[1] - 12 * S], '#4f3d2c', S);
      const g = ctx.createLinearGradient(p[0] - 5 * S, 0, p[0] + 5 * S, 0); g.addColorStop(0, '#5a7a92'); g.addColorStop(1, '#2b3c4a');
      ctx.fillStyle = g; ctx.fillRect(p[0] - 5 * S, p[1] - 21 * S, 10 * S, 9 * S);
      ell(p[0], p[1] - 12 * S, 5 * S, 2 * S, '#2b3c4a'); ell(p[0], p[1] - 21 * S, 5 * S, 2 * S, '#6a8ca6');
      barrel(b[2] - .5, b[3] - .5); barrel(b[2] - 1.05, b[3] - .45); barrel(b[2] - .55, b[3] - 1.05);
      for (let i = 0; i < 3; i++) { const q = P(b[0] + 2.3 + i * .35, b[3] - .45, PH); ell(q[0], q[1] - 2 * S, 3 * S, 2.2 * S, '#9a8a6c'); }
    } else if (k === 'РЗ') {
      house(b[2] - 1.9, b[1] + .1, b[2] - .2, b[1] + 1.25, PH + 9, 4, '#4f5a48', '#3f4a3a', { win: [[b[2] - 1.4, .22]] });
      const mx = b[2] - .55, my = b[1] + 1.8, p = P(mx, my, PH), top = [p[0], p[1] - 44 * S], lw = Math.max(.6, .5 * S);
      line([p[0] - 3.5 * S, p[1]], top, '#9aa0a8', Math.max(1, .8 * S)); line([p[0] + 3.5 * S, p[1]], top, '#9aa0a8', Math.max(1, .8 * S));
      for (let i = 1; i < 7; i++) { const y = p[1] - i * 6.3 * S, w = 3.5 * (1 - i / 7.3) * S; line([p[0] - w, y], [p[0] + w, y - 6.3 * S], '#6b7179', lw); line([p[0] + w, y], [p[0] - w, y - 6.3 * S], '#6b7179', lw); }
      ell(top[0], top[1] + 8 * S, 3 * S, 1.2 * S, '#8a9098');
      const jx = b[0] + 1.2, jy = b[3] - .9;
      for (const [wx, wy] of [[jx - .45, jy + .42], [jx + .45, jy + .42], [jx + .72, jy - .25], [jx + .72, jy + .25]]) { const q = P(wx, wy, PH + 1.6); ell(q[0], q[1], 1.9 * S, 1.9 * S, '#111418'); ell(q[0], q[1], .8 * S, .8 * S, '#4a4f56'); }
      box(jx - .75, jy - .4, jx + .75, jy + .4, PH + 1.6, PH + 6, '#5a6748', '#465238', '#38422d');
      box(jx - .7, jy - .36, jx + .05, jy + .36, PH + 6, PH + 9.5, '#647256', '#4c583f', '#3e4833');
      poly([P(jx + .05, jy - .34, PH + 6), P(jx + .05, jy + .34, PH + 6), P(jx + .05, jy + .34, PH + 9.2), P(jx + .05, jy - .34, PH + 9.2)], 'rgba(150,190,220,.35)');
      box(b[0] + 2.6, b[1] + .4, b[0] + 3.5, b[1] + 1, PH + 4, PH + 4.8, '#c7b48a', '#5b442c', '#4a3723');
    }
  }
  const MAST = () => { const b = BOX.РЗ; return [b[2] - .55, b[1] + 1.8, PH + 44]; };

  /* ---------- Звенья: раскладка района ----------
     До 10 жителей район выглядит как раньше: костёр и круг из 10 мест.
     Больше 10: район делится на клетки-звенья, в каждой домик, свой костерок и 10 мест. */
  const ZCOL = { СТ: '#6b6f75', МС: '#6a5038', ЛЗ: '#c9cdc2', КС: '#5f4834', РЗ: '#4f5a48' };
  let LAY = {}, layKey = '';
  function pods(k, n) {
    const b = BOX[k], pad = .12, x0 = b[0] + pad, y0 = b[1] + pad, w = b[2] - pad - x0, h = b[3] - pad - y0;
    let best = null;
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c), cw = w / c, ch = h / r, score = -Math.min(cw, ch) + (c * r - n) * .05 + Math.abs(Math.log(cw / ch)) * .3;
      if (!best || score < best.score) best = { c, r, cw, ch, score };
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      const col = i % best.c, row = Math.floor(i / best.c), e = .06;
      const cx0 = x0 + col * best.cw + e, cy0 = y0 + row * best.ch + e, cx1 = cx0 + best.cw - 2 * e, cy1 = cy0 + best.ch - 2 * e;
      const cw = cx1 - cx0, ch = cy1 - cy0, m = Math.min(cw, ch), hw = Math.min(1.3, m * .34);
      const fx = (cx0 + cx1) / 2 + cw * .06, fy = (cy0 + cy1) / 2 + ch * .08, seats = [];
      for (let j = 0; j < 10; j++) { const a = Math.PI / 4 + Math.PI * 2 * j / 10; seats.push([fx + Math.cos(a) * cw * .36, fy + Math.sin(a) * ch * .33]); }
      out.push({ z: i + 1, cell: [cx0, cy0, cx1, cy1], hut: [cx0 + .05, cy0 + .05, cx0 + .05 + hw * 1.15, cy0 + .05 + hw], hs: Math.max(.45, Math.min(1.1, m / 2.2)), fire: [fx, fy], seats, sc: Math.max(.3, Math.min(1, m / 3.4)) });
    }
    return out;
  }
  function layout(camp, people) {
    const cnt = {}; for (const k of ORDER) cnt[k] = 0;
    for (const p of people) cnt[p.d.k] = Math.max(cnt[p.d.k], p.z || 1);
    const key = camp + ORDER.map(k => cnt[k]).join(',');
    if (key === layKey) return;
    layKey = key; LAY = {};
    for (const k of ORDER) {
      const n = Math.max(1, cnt[k]);
      LAY[k] = n === 1 ? [{ z: 1, cell: BOX[k], hut: null, hs: 1, fire: FIRE[k], seats: SEATS[k], sc: 1, classic: true }] : pods(k, n);
    }
  }
  const classic = k => !!(LAY[k] && LAY[k][0].classic);
  const podOf = (k, z) => (LAY[k] || [])[(z || 1) - 1];

  /* ---------- Подвижное: огонь, дым, человечки ---------- */
  function fire(gx, gy, seed, sc) {
    sc = sc || 1;
    const b = P(gx, gy, PH), s = S * sc, f = still ? 1 : 0.86 + 0.14 * Math.sin(t * 9 + seed) * Math.sin(t * 5.3 + seed * 2);
    if (s > .9) for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; ell(b[0] + Math.cos(a) * 6.5 * s, b[1] + Math.sin(a) * 3 * s, 1.6 * s, 1.1 * s, i % 2 ? '#5d636b' : '#4a5058'); }
    ell(b[0], b[1], 5.5 * s, 2.5 * s, '#1c1511');
    line([b[0] - 5 * s, b[1] + 1 * s], [b[0] + 5 * s, b[1] - 1.5 * s], '#6a4428', 2.2 * s);
    line([b[0] - 4.5 * s, b[1] - 1.8 * s], [b[0] + 4.5 * s, b[1] + 1.4 * s], '#57381f', 2.2 * s);
    const sway = still ? 0 : Math.sin(t * 7 + seed) * 1.3 * s;
    const fl = (w, h, c0, c1) => {
      const g = ctx.createLinearGradient(0, b[1], 0, b[1] - h * s * f); g.addColorStop(0, c0); g.addColorStop(1, c1);
      ctx.beginPath(); ctx.moveTo(b[0] - w * s, b[1] - .5 * s);
      ctx.bezierCurveTo(b[0] - w * 1.1 * s, b[1] - h * .5 * s * f, b[0] + sway * .5, b[1] - h * .7 * s * f, b[0] + sway, b[1] - h * s * f);
      ctx.bezierCurveTo(b[0] + sway * .5, b[1] - h * .7 * s * f, b[0] + w * 1.1 * s, b[1] - h * .5 * s * f, b[0] + w * s, b[1] - .5 * s);
      ctx.closePath(); ctx.fillStyle = g; ctx.fill();
    };
    fl(5.2, 15, '#ff6a1f', 'rgba(200,40,10,0)'); fl(3.8, 11, '#ffab3a', 'rgba(255,90,20,.2)'); if (s > .6) fl(2.1, 7, '#fff1b8', 'rgba(255,190,80,.4)');
    if (!still && s > .9) for (let i = 0; i < 7; i++) {
      const ph = (t * 0.55 + i / 7 + seed * 0.13) % 1;
      ctx.globalAlpha = (1 - ph) * .9; ctx.fillStyle = i % 2 ? '#ffd27a' : '#ff9c45';
      ctx.fillRect(b[0] + Math.sin(i * 2.4 + t * 1.3) * 5 * s * ph, b[1] - (10 + ph * 28) * s, 1.3 * s, 1.3 * s);
    }
    ctx.globalAlpha = 1;
  }
  function smoke(p) {
    if (still) return;
    for (let i = 0; i < 6; i++) {
      const ph = (t * .22 + i / 6) % 1, r = (2 + ph * 6) * S;
      ell(p[0] + Math.sin(ph * 4 + i) * 4 * S + ph * 10 * S, p[1] - ph * 34 * S, r, r * .85, `rgba(150,160,175,${(.16 * (1 - ph)).toFixed(3)})`);
    }
  }
  /* Домик звена */
  function hut(k, pd, col) {
    const [x0, y0, x1, y1] = pd.hut, hs = pd.hs;
    house(x0, y0, x1, y1, PH + 8 * hs, 4 * hs, ZCOL[k], shade(col, -.25), { win: [[(x0 + x1) / 2 + .12 * (x1 - x0), Math.max(.08, (x1 - x0) * .14)]] });
  }

  /* Человечек. o: col, v (вариант), walk (фаза шага), guard, small, me, fx (x костра на экране), sc (масштаб звена) */
  function person(gx, gy, h, o) {
    const b = P(gx, gy, h), s = S * (o.small ? .78 : 1) * (o.sc || 1), v = o.v || 0;
    if (b[0] < -40 || b[0] > W + 40 || b[1] < -40 || b[1] > H + 60) return [b[0], b[1] - 17 * s];   /* вне экрана не рисуем */
    if (s < 1.25) { /* издалека: простая фигурка, чтобы сотни жителей не тормозили */
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(b[0] - 2.5 * s, b[1] - .6 * s, 5 * s, 1.4 * s);
      ctx.fillStyle = o.guard ? '#2f3a2c' : PANTS[v % 4]; ctx.fillRect(b[0] - 2 * s, b[1] - 5 * s, 4 * s, 5 * s);
      ctx.fillStyle = o.col; ctx.fillRect(b[0] - 3 * s, b[1] - 11.5 * s, 6 * s, 7 * s);
      ctx.fillStyle = SKIN[v % 4]; ctx.fillRect(b[0] - 2.4 * s, b[1] - 16.5 * s, 4.8 * s, 4.8 * s);
      if (o.me) { ctx.strokeStyle = YELLOW; ctx.lineWidth = 2; ctx.strokeRect(b[0] - 5 * s - 1, b[1] - 18 * s - 1, 10 * s + 2, 19 * s + 2); }
      return [b[0], b[1] - 17 * s];
    }
    ell(b[0] + .8 * s, b[1] + .3 * s, 4.6 * s, 2 * s, 'rgba(0,0,0,.4)');
    if (o.me) { ctx.strokeStyle = YELLOW; ctx.lineWidth = Math.max(2, 1.3 * s); ctx.beginPath(); ctx.ellipse(b[0], b[1], 7.5 * s, 3.4 * s, 0, 0, 7); ctx.stroke(); }
    const st = o.walk ? Math.sin(o.walk) : 0, bob = o.walk ? Math.abs(Math.cos(o.walk)) * .7 : (still ? 0 : Math.sin(t * 2 + v) * .25);
    const pants = o.guard ? '#2f3a2c' : PANTS[v % 4];
    rr(b[0] - 2 * s + st * .9 * s, b[1] - 5.4 * s, 1.7 * s, 4.6 * s, .7 * s, pants); rr(b[0] - 2.2 * s + st * 1.1 * s, b[1] - 1.4 * s, 2.1 * s, 1.5 * s, .6 * s, '#15181d');
    rr(b[0] + .3 * s - st * .9 * s, b[1] - 5.4 * s, 1.7 * s, 4.6 * s, .7 * s, shade(pants, -.15)); rr(b[0] + .2 * s - st * 1.1 * s, b[1] - 1.4 * s, 2.1 * s, 1.5 * s, .6 * s, '#111317');
    const y = b[1] - bob * s;
    rr(b[0] + 1.8 * s, y - 11 * s, 2.3 * s, 5.4 * s, .9 * s, o.guard ? '#3d4a36' : '#5c4630');
    const g = ctx.createLinearGradient(b[0] - 3.2 * s, 0, b[0] + 3.2 * s, 0);
    g.addColorStop(0, shade(o.col, .25)); g.addColorStop(.45, o.col); g.addColorStop(1, shade(o.col, -.45));
    rr(b[0] - 3.2 * s, y - 11.8 * s, 6.4 * s, 7 * s, 2.2 * s, g);
    ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(b[0] - 3 * s, y - 5.8 * s, 6 * s, .8 * s);
    line([b[0], y - 11.5 * s], [b[0], y - 6 * s], 'rgba(255,255,255,.25)', Math.max(.5, .35 * s));
    const sw = st * 1.2 * s;
    rr(b[0] - 4.4 * s, y - 11.2 * s + sw * .3, 1.6 * s, 5.4 * s, .8 * s, shade(o.col, .1));
    rr(b[0] + 2.8 * s, y - 11.2 * s - sw * .3, 1.6 * s, 5.4 * s, .8 * s, shade(o.col, -.35));
    ell(b[0] - 3.6 * s, y - 5.6 * s + sw * .3, .9 * s, .9 * s, SKIN[v % 4]);
    if (o.guard) line([b[0] + 3 * s, y - 5 * s], [b[0] + .5 * s, y - 15 * s], '#1b1e22', 1.3 * s);
    const hy = y - 14.4 * s, skin = SKIN[v % 4], hg = ctx.createRadialGradient(b[0] - 1 * s, hy - 1 * s, .3 * s, b[0], hy, 3 * s);
    hg.addColorStop(0, shade(skin, .15)); hg.addColorStop(1, shade(skin, -.2));
    ell(b[0], hy, 2.8 * s, 2.8 * s, hg);
    ell(b[0] - 1 * s, hy + .2 * s, .38 * s, .45 * s, '#1a1410'); ell(b[0] + .7 * s, hy + .2 * s, .38 * s, .45 * s, '#1a1410');
    const hv = o.guard ? 9 : (v >> 2) % 4;
    ctx.beginPath();
    if (hv === 9) { ctx.arc(b[0], hy - .6 * s, 3.1 * s, Math.PI, 0); ctx.fillStyle = '#4b5a3e'; ctx.fill(); ell(b[0], hy - .6 * s, 3.6 * s, .9 * s, '#3c4932'); }
    else if (hv === 0) { ctx.arc(b[0], hy - .5 * s, 3 * s, Math.PI, 0); ctx.fillStyle = shade(o.col, -.3); ctx.fill(); rr(b[0] - 3 * s, hy - 1.2 * s, 6 * s, 1.3 * s, .6 * s, shade(o.col, -.5)); ell(b[0], hy - 3.6 * s, 1 * s, 1 * s, shade(o.col, .3)); }
    else if (hv === 1) { ctx.arc(b[0], hy - .6 * s, 3 * s, Math.PI, 0); ctx.fillStyle = '#23272d'; ctx.fill(); ell(b[0] - 2.6 * s, hy - .6 * s, 2.2 * s, .7 * s, '#1a1d22'); }
    else if (hv === 2) { ctx.arc(b[0], hy, 3.3 * s, Math.PI * .9, Math.PI * 2.1); ctx.lineWidth = 1.4 * s; ctx.strokeStyle = shade(o.col, -.4); ctx.stroke(); }
    else { ctx.arc(b[0], hy - .4 * s, 2.9 * s, Math.PI * 1.05, Math.PI * 1.95); ctx.fillStyle = ['#2a1d14', '#6b4a2b', '#141414', '#8a6a3a'][v % 4]; ctx.fill(); }
    if (o.fx != null) { /* отсвет костра на той стороне, что ближе к огню */
      const sd = o.fx < b[0] ? -1 : 1;
      ctx.globalAlpha = .5; rr(b[0] + (sd < 0 ? -3.2 : 2.2) * s, y - 11.5 * s, 1 * s, 6.4 * s, .5 * s, '#ff9a3c');
      ell(b[0] + sd * 2.1 * s, hy, .8 * s, 2 * s, '#ffb060'); ctx.globalAlpha = 1;
    }
    return [b[0], hy - 3.4 * s];
  }
  function ghost(gx, gy, sc) {
    const b = P(gx, gy, PH), s = S * (sc || 1);
    ctx.setLineDash([2 * s, 2 * s]); ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(b[0], b[1], 4.2 * s, 2 * s, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  }
  function guardAt(u) {
    const a = 0.3, b = 11.7, L = (b - a) * 4;
    u = ((u % L) + L) % L;
    const side = Math.floor(u / (b - a)), f = u % (b - a);
    if (side === 0) return [a + f, 0.3];
    if (side === 1) return [b, a + f];
    if (side === 2) return [b - f, b];
    return [0.3, b - f];
  }

  /* ---------- Слои неподвижной части: строим один раз на лагерь ---------- */
  function buildLayers(campK, col) {
    const isP = campK === 'P', mk = () => { const c = document.createElement('canvas'); c.width = Math.round(WU * CS); c.height = Math.round(HU * CS); return c; };
    if (!layer.bg || layer.bg.width !== Math.round(WU * CS)) { layer.bg = mk(); layer.fg = mk(); }
    const keepCtx = ctx;
    P = Pcache; S = CS;
    ctx = layer.bg.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, layer.bg.width, layer.bg.height);
    ground(isP);
    trees(false, isP);
    if (isP) dam(); else { palisade([0, 0], [5.05, 0], WALL, '#5a4532', 1); palisade([6.95, 0], [12, 0], WALL, '#5a4532', 1); gate(col); }
    palisade([0, 0], [0, 12], WALL, '#4a3828', 1);
    tower(0, 0, col);
    if (!isP) tower(12, 0, col);
    tower(0, 12, col);
    for (const k of ORDER) platform(k, col, isP);
    /* постройки района, если в нём одно звено; при нескольких звеньях место занимают домики звеньев */
    for (const k of ORDER.slice().sort((a, b) => (BOX[a][0] + BOX[a][1]) - (BOX[b][0] + BOX[b][1]))) if (classic(k)) props(k, campK);
    ctx = layer.fg.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, layer.fg.width, layer.fg.height);
    palisade([12, 0], [12, 12], 8, '#4a3828', .78);
    palisade([0, 12], [12, 12], 8, '#5a4532', .78);
    tower(12, 12, col);
    trees(true, isP);
    ctx = keepCtx; P = Pcam; S = cam.s;
    layer.camp = campK + col + layKey;
  }
  function blit(img) { ctx.drawImage(img, W / 2 + (X0 - cam.x) * cam.s, H / 2 + (Y0 - cam.y) * cam.s, WU * cam.s, HU * cam.s); }

  /* ---------- Подписи (поверх сцены, в пикселях экрана) ---------- */
  const clash = (a, list) => list.some(b => a.x < b.x + b.w + 3 && b.x < a.x + a.w + 3 && a.y < b.y + b.h + 3 && b.y < a.y + a.h + 3);
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : (m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); };
  function chip(x, y, txt, o) {
    ctx.font = o.font;
    const fsz = parseInt(o.font.match(/(\d+)px/)[1], 10), pad = o.pad || 8, ic = o.icon && PATH[o.icon] ? fsz + 5 : 0;
    const tw2 = ctx.measureText(txt).width;
    let bw = 0; if (o.badge) { ctx.font = o.bfont; bw = ctx.measureText(o.badge).width + 12; }
    const w = tw2 + pad * 2 + ic + (bw ? bw + 6 : 0), h = fsz + 12, r = { x: x - w / 2, y: y - h, w, h };
    return { r, draw() {
      rr(r.x + 1, r.y + 2, r.w, r.h, h / 2, 'rgba(0,0,0,.35)');
      rr(r.x, r.y, r.w, r.h, h / 2, o.bg);
      if (o.border) { ctx.strokeStyle = o.border; ctx.lineWidth = 1; ctx.stroke(); }
      if (ic) {
        ctx.save(); ctx.translate(r.x + pad, r.y + h / 2 - (fsz + 2) / 2); const k = (fsz + 2) / 26; ctx.scale(k, k);
        ctx.strokeStyle = o.ic || '#fff'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(PATH[o.icon]); ctx.restore();
      }
      ctx.fillStyle = o.fg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = o.font;
      ctx.fillText(txt, r.x + pad + ic, r.y + h / 2 + 1);
      if (bw) {
        ctx.font = o.bfont; const bx = r.x + r.w - pad - bw + 4;
        rr(bx, r.y + 4, bw, h - 8, (h - 8) / 2, o.bbg); ctx.fillStyle = o.bfg; ctx.textAlign = 'center'; ctx.fillText(o.badge, bx + bw / 2, r.y + h / 2 + 1);
      }
    } };
  }
  function hull(pts) {
    pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of pts.slice().reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  /* Камера смотрит на: весь лагерь (zoomK = null), район (zoomZ = null) или одно звено */
  let zoomZ = null, prevZ = null;
  const atZveno = () => !!zoomK && (zoomZ != null || classic(zoomK));
  function focusBox() {
    const k = zoomK || prevK; if (!k) return null;
    const z = zoomK ? zoomZ : prevZ;
    if (z != null && !classic(k) && podOf(k, z)) return podOf(k, z).cell;
    return BOX[k];
  }

  /* ---------- Кадр ---------- */
  function frame() {
    if (!A || !W) return;
    const st = A.st, c = A.camps()[st.camp];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b0f16'; ctx.fillRect(0, 0, W, H);
    if (!c) return;
    const col = c.col, isP = st.camp === 'P', duty = A.dutyDist(st.day), dutyK = duty && duty.k;
    const people = A.all().filter(p => p.c === st.camp);
    layout(st.camp, people);
    if (layer.camp !== st.camp + col + layKey) buildLayers(st.camp, col);
    P = Pcam; S = cam.s;

    if (isP) { /* вода за дамбой двигается, поэтому не в слое */
      const wg = ctx.createLinearGradient(0, Pcam(6, -6)[1], 0, Pcam(6, -1)[1] + 1); wg.addColorStop(0, '#081626'); wg.addColorStop(1, '#123552');
      poly([Pcam(-6, -6), Pcam(18, -6), Pcam(18, -1), Pcam(-6, -1)], wg);
      const off = still ? 0 : (t * 0.18) % 0.6;
      for (let k = 0; k < 9; k++) { const gy = -1.3 - k * 0.6 + off; ctx.globalAlpha = 0.1 + 0.07 * Math.sin(t + k); line(Pcam(-6, gy), Pcam(18, gy), '#7fb6e6', 1); }
      ctx.globalAlpha = 1;
      lit(() => { for (let i = 0; i < 12; i++) glow(Pcam(-0.75 + i * 1.25, -2.2), 9 * S, 'rgba(255,210,130,.12)'); });
    }
    blit(layer.bg);

    /* свет: костры, фонари, факелы, огни дамбы, огонёк на мачте */
    lit(() => {
      for (const k of ORDER) for (const pd of LAY[k]) { const [fx, fy] = pd.fire, p = Pcam(fx, fy, PH + 4 * pd.sc), f = still ? 1 : .9 + .1 * Math.sin(t * 8 + fx + fy); glow(p, 62 * S * f * pd.sc, 'rgba(255,130,45,.30)'); if (pd.sc > .5) glow(p, 22 * S * pd.sc, 'rgba(255,190,110,.25)'); }
      for (const [gx, gy] of LAMPS) glow(Pcam(gx, gy, PH + 10), 16 * S, isP ? 'rgba(170,215,255,.22)' : 'rgba(255,190,100,.22)');
      if (!isP) for (const gx of [4.75, 7.25]) { const f = still ? 1 : .8 + .2 * Math.sin(t * 11 + gx); glow(Pcam(gx, .1, WALL + 7), 22 * S * f, 'rgba(255,150,60,.35)'); }
      if (isP) for (let i = 0; i < 12; i++) { if (still || Math.sin(t * 1.6 + i * 1.7) > -0.7) glow(Pcam(-.75 + i * 1.25, -.7, 31), 9 * S, 'rgba(255,220,150,.5)'); }
      if (classic('РЗ') && (still || Math.sin(t * 4) > 0)) { const m = MAST(); glow(Pcam(m[0], m[1], m[2]), 14 * S, 'rgba(255,60,60,.6)'); }
    });
    if (!isP) for (const gx of [4.75, 7.25]) { const p = Pcam(gx, .1, WALL + 6.5), f = still ? 1 : .85 + .15 * Math.sin(t * 13 + gx); ell(p[0], p[1] - 2 * S * f, 1.4 * S, 2.6 * S * f, '#ffb347'); ell(p[0], p[1] - 1.6 * S, .7 * S, 1.4 * S, '#fff0b0'); }
    if (classic('РЗ')) { const m = MAST(), p = Pcam(m[0], m[1], m[2]); ell(p[0], p[1], 1.6 * S, 1.6 * S, still || Math.sin(t * 4) > 0 ? '#ff5050' : '#5a2020'); }
    if (!isP && classic('МС')) { const mb = BOX.МС; smoke(Pcam(mb[0] + 1.55, mb[1] + .35, PH + 21)); }

    /* подсветка дежурного и выбранного района, выбранного звена */
    for (const k of ORDER) {
      const [x0, y0, x1, y1] = BOX[k], top = [Pcam(x0, y0, PH), Pcam(x1, y0, PH), Pcam(x1, y1, PH), Pcam(x0, y1, PH)];
      if (k === dutyK) {
        const a = still ? 1 : .55 + .45 * Math.sin(t * 3.2);
        ctx.globalAlpha = a * .35; poly(top, null, YELLOW, Math.max(5, 3.5 * S));
        ctx.globalAlpha = a; poly(top, null, YELLOW, Math.max(1.6, 1.2 * S)); ctx.globalAlpha = 1;
      } else if (k === (zoomK || st.dist)) { ctx.globalAlpha = .4; poly(top, null, col, Math.max(5, 3.5 * S)); ctx.globalAlpha = 1; poly(top, null, '#ffffff', Math.max(1.4, 1 * S)); }
      if (!classic(k) && (zoomK === k || !zoomK)) for (const pd of LAY[k]) {
        const [a0, b0, a1, b1] = pd.cell, sel = zoomK === k && zoomZ === pd.z, mine = st.me && st.me.c === st.camp && st.me.d.k === k && st.me.z === pd.z;
        poly([Pcam(a0, b0, PH), Pcam(a1, b0, PH), Pcam(a1, b1, PH), Pcam(a0, b1, PH)], sel ? rgba(col, .16) : null, mine ? YELLOW : sel ? '#ffffff' : 'rgba(255,255,255,.16)', sel || mine ? Math.max(1.4, 1 * S) : 1);
      }
    }

    /* всё подвижное на земле: сортируем по глубине */
    const L = [], heads = [], show = atZveno();
    hits = [];
    for (const k of ORDER) {
      const here = people.filter(p => p.d.k === k);
      for (const pd of LAY[k]) {
        const [fx, fy] = pd.fire, sc = pd.sc, seed = (k.charCodeAt(0) + pd.z * 3) % 11;
        if (pd.hut) { const hb = pd.hut; L.push([hb[2] + hb[3] - .4, () => hut(k, pd, col)]); }
        L.push([fx + fy, () => fire(fx, fy, seed, sc)]);
        const fsx = Pcam(fx, fy, PH)[0], focus = show && zoomK === k && (classic(k) || zoomZ === pd.z);
        pd.seats.forEach(([gx, gy], i) => {
          const p = here.find(x => x.z === pd.z && x.seat === i + 1);
          if (!p) { if (focus) L.push([gx + gy, () => ghost(gx, gy, sc)]); return; }
          const me = st.me === p, v = hash(p.nick);
          L.push([gx + gy, () => {
            const head = person(gx, gy, PH, { col, v, me, fx: fsx, sc });
            if (focus) { hits.push({ x: head[0], y: head[1] + 9 * cam.s * sc, r: Math.max(18, 11 * cam.s * sc), p }); heads.push({ x: head[0], y: head[1], p, me }); }
            else if (me) heads.push({ x: head[0], y: head[1], p, me });
          }]);
        });
      }
    }
    for (let i = 0; i < (isP ? 2 : 3); i++) {
      const u = still ? i * 14 : t * 0.5 + i * 15.2, [gx, gy] = guardAt(u);
      L.push([gx + gy, () => person(gx, gy, 0, { col: '#4a5a46', v: 2 + i, guard: true, small: true, walk: still ? 0 : t * 6 + i })]);
    }
    L.sort((a, b) => a[0] - b[0]);
    for (const [, fn] of L) fn();

    blit(layer.fg);

    /* прожекторы с вышек */
    lit(() => {
      for (const [gx, gy, base] of isP ? [[0, 0, .8]] : [[0, 0, .8], [12, 0, 2.3]]) {
        const a = base + (still ? 0 : Math.sin(t * 0.4 + gx) * 0.6), r = 7, sp = 0.2;
        const o = Pcam(gx + .55, gy + .55, 33), p1 = Pcam(gx + Math.cos(a - sp) * r, gy + Math.sin(a - sp) * r), p2 = Pcam(gx + Math.cos(a + sp) * r, gy + Math.sin(a + sp) * r);
        const g = ctx.createLinearGradient(o[0], o[1], (p1[0] + p2[0]) / 2 + .01, (p1[1] + p2[1]) / 2);
        g.addColorStop(0, 'rgba(255,245,210,.16)'); g.addColorStop(1, 'rgba(255,245,210,.02)');
        poly([o, p1, p2], g);
        glow(Pcam(gx + Math.cos(a) * r, gy + Math.sin(a) * r), 26 * S, 'rgba(255,245,210,.10)');
      }
    });

    /* всё вокруг выбранного района или звена гаснет */
    const fb = focusBox();
    if (focusA > .01 && fb) {
      const [x0, y0, x1, y1] = fb, pts = [];
      for (const [gx, gy] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) { pts.push(Pcam(gx, gy, 0)); pts.push(Pcam(gx, gy, 46)); }
      const hl = hull(pts);
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.moveTo(hl[0][0], hl[0][1]); for (let i = hl.length - 1; i > 0; i--) ctx.lineTo(hl[i][0], hl[i][1]); ctx.closePath();
      ctx.fillStyle = `rgba(6,9,15,${(.5 * focusA).toFixed(3)})`; ctx.fill('evenodd');
    }

    /* ночь по краям */
    const vg = ctx.createRadialGradient(W / 2, H * .45, Math.min(W, H) * .3, W / 2, H / 2, Math.max(W, H) * .78);
    vg.addColorStop(0, 'rgba(5,8,14,0)'); vg.addColorStop(1, 'rgba(5,8,14,.8)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);

    /* подписи */
    const placed = [], fs = Math.round(Math.max(11, Math.min(13, W / 30))), ofs = Math.round(Math.max(10, Math.min(12, W / 34)));
    const nIn = k => people.filter(q => q.d.k === k).length;
    const lab = Math.max(0, 1 - focusA * 1.6);
    if (lab > .02) { /* весь лагерь: районы */
      ctx.globalAlpha = lab;
      for (const d of A.DIST) {
        const [x0, y0, x1, y1] = BOX[d.k], p = Pcam((x0 + x1) / 2, (y0 + y1) / 2, d.k === 'СТ' ? 30 : 26);
        const n = nIn(d.k), nz = LAY[d.k].length, isDuty = d.k === dutyK;
        let lb = null;
        for (const dy of [0, -17, 17, -34, 34]) {
          lb = chip(p[0], p[1] + dy, A.dname(st.camp, d), { font: `600 ${ofs}px Rubik, sans-serif`, bg: 'rgba(14,18,26,.86)', border: isDuty ? YELLOW : rgba(col, .9), fg: '#fff', icon: d.k, ic: isDuty ? YELLOW : shade(col, .35), badge: nz > 1 ? `${n} · ${nz} зв.` : `${n}/${A.MAX_SEATS}`, bfont: `700 ${ofs - 1}px Rubik, sans-serif`, bbg: isDuty ? YELLOW : col, bfg: isDuty ? '#111' : '#fff', pad: 6 });
          if (!clash(lb.r, placed)) break;
        }
        placed.push(lb.r); lb.draw();
      }
      ctx.globalAlpha = 1;
    }
    if (zoomK && focusA > .02) { /* шапка района или звена */
      const d = A.DIST.find(x => x.k === zoomK), isDuty = zoomK === dutyK, nz = LAY[zoomK].length;
      let badge;
      if (atZveno()) { const z = classic(zoomK) ? 1 : zoomZ; badge = `звено ${z} · ${people.filter(q => q.d.k === zoomK && q.z === z).length}/${A.MAX_SEATS}`; }
      else badge = `${nz} ${plural(nz, 'звено', 'звена', 'звеньев')} · ${nIn(zoomK)}`;
      ctx.globalAlpha = Math.min(1, focusA * 1.4);
      const lb = chip(W / 2, H - 32, A.dname(st.camp, d), { font: `${fs + 2}px "Russo One", sans-serif`, bg: 'rgba(14,18,26,.9)', border: isDuty ? YELLOW : rgba(col, .95), fg: '#fff', icon: zoomK, ic: isDuty ? YELLOW : shade(col, .35), badge, bfont: `600 ${fs - 1}px Rubik, sans-serif`, bbg: isDuty ? YELLOW : col, bfg: isDuty ? '#111' : '#fff', pad: 10 });
      placed.push(lb.r); lb.draw();
      if (!atZveno()) { /* район: подписи звеньев над домиками */
        for (const pd of LAY[zoomK]) {
          const hb = pd.hut, p = Pcam((hb[0] + hb[2]) / 2, (hb[1] + hb[3]) / 2, PH + 14 * pd.hs);
          const n = people.filter(q => q.d.k === zoomK && q.z === pd.z).length, mine = st.me && st.me.c === st.camp && st.me.d.k === zoomK && st.me.z === pd.z;
          for (const dy of [0, -15, 15, -30]) {
            const zl = chip(p[0], p[1] + dy, `Звено ${pd.z} · ${n}`, { font: `600 ${ofs - 1}px Rubik, sans-serif`, bg: mine ? YELLOW : 'rgba(14,18,26,.88)', border: mine ? null : rgba(col, .8), fg: mine ? '#111' : '#fff', pad: 6 });
            if (!clash(zl.r, placed)) { placed.push(zl.r); zl.draw(); break; }
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    /* ники над головами: сначала свой, потом по порядку, без наложений */
    heads.sort((a, b) => (b.me - a.me) || (a.y - b.y));
    const nf = `500 ${Math.round(Math.max(11, Math.min(13, W / 32)))}px Rubik, sans-serif`;
    for (const h of heads) {
      ctx.globalAlpha = h.me && !show ? 1 : Math.min(1, focusA * 1.4 + (zoomK ? 0 : 1));
      const opt = { font: nf, bg: h.me ? YELLOW : 'rgba(12,15,21,.88)', border: h.me ? null : 'rgba(255,255,255,.14)', fg: h.me ? '#111' : '#fff', pad: 8 };
      let best = null;
      for (const [dx, dy] of [[0, 0], [0, -17], [0, 17], [-36, -8], [36, -8], [0, -34], [-36, 10], [36, 10], [0, 34], [0, -51], [-62, -26], [62, -26]]) {
        const lb = chip(h.x + dx, h.y - 4 + dy, cut(h.p.nick, 14), opt);
        if (!clash(lb.r, placed) && lb.r.y > 2 && lb.r.y + lb.r.h < H - 30 && lb.r.x > 2 && lb.r.x + lb.r.w < W - 2) { best = { lb, dx, dy }; break; }
      }
      if (!best) best = { lb: chip(Math.max(50, Math.min(W - 50, h.x)), Math.max(30, h.y - 4), cut(h.p.nick, 14), opt), dx: 0, dy: 0 };
      if (best.dx || best.dy) line([h.x, h.y], [best.lb.r.x + best.lb.r.w / 2, best.lb.r.y + (best.dy < 0 ? best.lb.r.h : 0)], 'rgba(255,255,255,.35)', 1);
      placed.push(best.lb.r); best.lb.draw();
      if (h.me) { const y = best.lb.r.y - 6 - (still ? 0 : Math.abs(Math.sin(t * 4)) * 5); poly([[h.x - 6, y - 8], [h.x + 6, y - 8], [h.x, y]], YELLOW); }
    }
    ctx.globalAlpha = 1;
    if (c.count == null && !people.length) chip(W / 2, H - 34, `${c.name} ждёт жителей · ${c.where}`, { font: `500 ${fs}px Rubik, sans-serif`, bg: 'rgba(12,15,21,.88)', border: rgba(col, .8), fg: '#fff', pad: 12 }).draw();

    /* смена лагеря: прежний кадр тает поверх нового */
    if (fade && fadeT >= 0) {
      const u = Math.min(1, (clock - fadeT) / 0.5);
      if (u >= 1) fadeT = -1;
      else { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1 - ease(u); const k = 1 + u * .06; ctx.drawImage(fade, -cv.width * (k - 1) / 2, -cv.height * (k - 1) / 2, cv.width * k, cv.height * k); ctx.restore(); }
    }
  }

  /* ---------- Камера: полёт по кривой с плавным разгоном и торможением ---------- */
  function ease(u) { return u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; }
  function target(k, z) {
    const ov = Math.min(W / 430, H / 285);
    if (!k) return { x: 0, y: 84, s: ov };
    const pd = z != null && LAY[k] && !classic(k) ? podOf(k, z) : null;
    let [x0, y0, x1, y1] = pd ? pd.cell : BOX[k];
    if (pd) { /* звено: смотрим на круг жителей, а не на всю клетку, чтобы ники не слипались */
      const xs0 = pd.seats.map(q => q[0]), ys0 = pd.seats.map(q => q[1]), m = .2;
      x0 = Math.min(...xs0) - m; x1 = Math.max(...xs0) + m; y0 = Math.min(...ys0) - m; y1 = Math.max(...ys0) + m;
    }
    const xs = [x0 - y0, x1 - y0, x1 - y1, x0 - y1].map(v => v * TX), ys = [x0 + y0, x1 + y1].map(v => v * TY);
    const w = Math.max(...xs) - Math.min(...xs), h = ys[1] - ys[0];
    return { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (ys[0] + ys[1]) / 2 - (pd ? 6 : 18), s: Math.min(W / (w + (pd ? 10 : 24)), H / (h + (pd ? 30 : 120)), ov * (pd ? 9 : 3)) };
  }
  function fly(arc) {
    const to = target(zoomK, zoomZ);
    if (still || !W) { cam.x = to.x; cam.y = to.y; cam.s = to.s; tw = null; focusA = zoomK ? 1 : 0; dirty = true; return; }
    tw = { fx: cam.x, fy: cam.y, fs: cam.s, to, t0: clock, dur: arc > .1 ? .85 : .7, arc, fa: focusA, ta: zoomK ? 1 : 0 };
    dirty = true;
  }
  function step(now) {
    requestAnimationFrame(step);
    if (!visible || document.hidden) { last = now; return; }
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    const busy = tw || fadeT >= 0;
    if (dt < 0.03 && !dirty && !busy) return;      /* в покое не чаще ~30 кадров в секунду */
    last = now; clock += dt;
    if (!still) t += dt;
    if (tw) {
      const u = Math.min(1, (clock - tw.t0) / tw.dur), e = ease(u), lift = 1 - tw.arc * Math.sin(Math.PI * u);
      cam.x = tw.fx + (tw.to.x - tw.fx) * e; cam.y = tw.fy + (tw.to.y - tw.fy) * e;
      cam.s = (tw.fs + (tw.to.s - tw.fs) * e) * lift;
      focusA = tw.fa + (tw.ta - tw.fa) * e;
      if (u >= 1) { tw = null; if (!zoomK) { prevK = null; prevZ = null; } }
    }
    if (still && !dirty && !busy) return;
    dirty = false;
    frame();
  }

  function resize() {
    const r = cv.getBoundingClientRect();
    W = Math.round(r.width); H = Math.round(r.height);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    if (A) layout(A.st.camp, A.all().filter(p => p.c === A.st.camp));
    const cs = Math.min(3.4, Math.max(1.6, dpr * Math.min(W / 430, H / 285) * 3));
    if (Math.abs(cs - CS) > .2) { CS = cs; layer.camp = null; }
    const to = target(zoomK, zoomZ); cam.x = to.x; cam.y = to.y; cam.s = to.s; tw = null; focusA = zoomK ? 1 : 0; dirty = true;
  }
  function ui() {
    const on = !!zoomK;
    for (const id of ['all', 'prev', 'next']) { const b = document.getElementById(id); if (b) b.hidden = !on; }
    const hint = document.getElementById('hint');
    if (hint) hint.textContent = !on ? 'Нажми на район, чтобы увидеть звенья и ники' : atZveno() ? 'Нажми на жителя, чтобы открыть паспорт. Свайп листает звенья' : 'Нажми на звено, чтобы увидеть его жителей';
  }
  /* k: район, z: звено (null = весь район) */
  function setView(k, z) {
    k = k || null;
    if (k && A) layout(A.st.camp, A.all().filter(p => p.c === A.st.camp));
    if (k && classic(k)) z = null;
    if (k === zoomK && (z == null ? null : z) === zoomZ) return;
    const arc = zoomK && k ? .25 : .08;
    if (zoomK) { prevK = zoomK; prevZ = zoomZ; }
    zoomK = k; zoomZ = k && z != null ? z : null; ui(); fly(arc);
  }
  /* Листаем звенья по порядку через все районы; на уровне района листаем районы */
  function go(dir) {
    if (!zoomK) return;
    if (!atZveno()) { const i = ORDER.indexOf(zoomK), k = ORDER[(i + dir + ORDER.length) % ORDER.length]; setView(k, null); A.onZone(k, 1); return; }
    const seq = []; for (const k of ORDER) for (const pd of LAY[k]) seq.push([k, classic(k) ? null : pd.z]);
    const i = seq.findIndex(([k, z]) => k === zoomK && z === zoomZ), [k, z] = seq[(i + dir + seq.length) % seq.length];
    setView(k, z); A.onZone(k, z || 1);
  }

  let down = null, swiped = false;
  function tap(e) {
    if (swiped) { swiped = false; return; }
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (atZveno()) {
      let best = null, bd = 1e9;
      for (const h of hits) { const d = Math.hypot(h.x - x, h.y - y); if (d < h.r && d < bd) { bd = d; best = h; } }
      if (best) { A.onPerson(best.p); return; }
    }
    const [gx, gy] = toGrid(x, y), inside = (b, m) => gx >= b[0] - m && gx <= b[2] + m && gy >= b[1] - m && gy <= b[3] + m;
    const k = ORDER.find(q => inside(BOX[q], .2));
    if (!k) { if (atZveno() && !classic(zoomK)) setView(zoomK, null); else if (zoomK) setView(null); return; }
    if (classic(k)) { if (k !== zoomK) { setView(k, null); A.onZone(k, 1); } return; }
    if (k !== zoomK) { setView(k, null); A.onZone(k, 1); return; }
    const pd = LAY[k].find(q => inside(q.cell, 0));
    if (pd && pd.z !== zoomZ) { setView(k, pd.z); A.onZone(k, pd.z); }
    else if (!pd && zoomZ != null) setView(k, null);
  }

  window.Iso = {
    init(api) {
      A = api;
      cv = document.getElementById('map'); if (!cv || !cv.getContext) return;
      ctx = cv.getContext('2d');
      cv.addEventListener('click', tap);
      /* свайп влево и вправо листает звенья (или районы) */
      cv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
      cv.addEventListener('pointerup', e => {
        if (!down || !zoomK) { down = null; return; }
        const dx = e.clientX - down[0], dy = e.clientY - down[1]; down = null;
        if (Math.abs(dx) > 50 && Math.abs(dy) < 40) { swiped = true; go(dx < 0 ? 1 : -1); }
      });
      const bind = (id, fn) => { const b = document.getElementById(id); if (b) b.addEventListener('click', fn); };
      bind('all', () => setView(null)); bind('prev', () => go(-1)); bind('next', () => go(1));
      if (window.ResizeObserver) { const ro = new ResizeObserver(resize); ro.observe(cv); } else addEventListener('resize', resize);
      if (window.IntersectionObserver) { const io = new IntersectionObserver(es => { visible = es[0].isIntersecting; }); io.observe(cv); }
      if (document.fonts && document.fonts.load) Promise.all([document.fonts.load('14px "Russo One"'), document.fonts.load('500 12px Rubik')]).then(() => { dirty = true; }, () => {});
      resize(); ui();
      requestAnimationFrame(step);
    },
    update() { dirty = true; },
    overview() {
      /* смена лагеря: запоминаем кадр, чтобы он плавно растаял */
      if (cv && W && !still) {
        if (!fade) fade = document.createElement('canvas');
        fade.width = cv.width; fade.height = cv.height; fade.getContext('2d').drawImage(cv, 0, 0); fadeT = clock;
      }
      if (zoomK) { prevK = zoomK; prevZ = zoomZ; }
      zoomK = null; zoomZ = null; ui(); fly(.08);
    },
    focus(k, z) { setView(k, z == null ? null : z); }
  };
})();
