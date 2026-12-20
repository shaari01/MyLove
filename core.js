"use strict";
// القواعد والحالة والقلب والاسم: نقل مباشر لملفات Kotlin (AppState, HeartGeometry, NameLayout, Painter).

// ───────── الألوان (ARGB كأعداد) ─────────
const C = {
  a: c => (c >>> 24) & 255, r: c => (c >>> 16) & 255, g: c => (c >>> 8) & 255, b: c => c & 255,
  make: (a, r, g, b) => (((a & 255) << 24) | ((r & 255) << 16) | ((g & 255) << 8) | (b & 255)) >>> 0,
  mix(x, y, t) {
    const k = Math.min(1, Math.max(0, t));
    const ch = s => Math.round(((x >>> s) & 255) + ((((y >>> s) & 255) - ((x >>> s) & 255)) * k));
    return C.make(ch(24), ch(16), ch(8), ch(0));
  },
  lighten: (c, t) => C.mix(c, 0xFFFFFFFF, t),
  darken: (c, t) => C.mix(c, 0xFF000000, t),
  alpha: (c, a) => (((c & 0x00FFFFFF) | (Math.round(Math.min(1, Math.max(0, a)) * 255) << 24)) >>> 0),
  css(c, mul = 1) { return `rgba(${C.r(c)},${C.g(c)},${C.b(c)},${(C.a(c) / 255 * mul).toFixed(4)})`; },
  heart(tone) {
    if (!tone.enabled) return T.HEART_RED;
    const u = tone.size;
    let c = u >= 0.5 ? C.mix(T.HEART_RED, T.HEART_ORANGE, (u - 0.5) * 2) : C.mix(T.HEART_RED, T.HEART_PURPLE, (0.5 - u) * 2);
    const s = tone.strength;
    c = s >= 0.5 ? C.lighten(c, (s - 0.5) * 2 * T.HEART_LIGHTNESS_RANGE) : C.darken(c, (0.5 - s) * 2 * T.HEART_LIGHTNESS_RANGE);
    return c;
  },
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = x => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const easeOutBack = x => { const t = clamp(x, 0, 1) - 1; return 1 + t * t * (2.2 * t + 1.2); };
/** عشوائية ثابتة من رقمين (بديل hash في Scene.kt). */
function hash(a, b = 0) {
  let x = (Math.imul(a | 0, 0x9E3779B1) ^ Math.imul((b | 0) + 0x632BE5AB, 0x85EBCA77)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7FEB352D) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846CA68B) >>> 0; x ^= x >>> 16;
  return (x >>> 8) / 16777216;
}
function rng(seed) { // mulberry32
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ───────── الحالة (القسم 4) ─────────
const EFFECTS = ["LIGHT", "DEPTH", "HEART_TONE", "EMBOSS"];
function newState() {
  const effects = {};
  for (const k of EFFECTS) effects[k] = { enabled: false, strength: T.EFFECT_DEFAULT, size: T.EFFECT_DEFAULT };
  return { screen: "WRITING", name: "", font: 0, nameColor: T.NAME_WHITE, effects, activeEffect: null,
    pulseLevel: 0, sky: false, flowers: [], butterflies: [], crossings: 0, rain: 0 };
}
const copy = (s, patch) => Object.assign({}, s, patch);
const withEffect = (s, k, v) => copy(s, { effects: Object.assign({}, s.effects, { [k]: v }) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const Navigation = {
  onNameRecognized: cur => cur === "WRITING" ? "HEART_MAIN" : cur,
  next(cur, g) {
    if (cur === "WRITING") return cur;
    if (cur === "HEART_MAIN") return ({ SWIPE_LEFT: "PANEL_COLOR", SWIPE_RIGHT: "PANEL_EFFECTS", SWIPE_DOWN: "PANEL_MOTION", SWIPE_UP: "PANEL_BACKGROUND" })[g] || cur;
    return g === "TAP_NAME" ? "HEART_MAIN" : cur;
  },
};

class UndoStack {
  constructor() { this.past = []; this.future = []; }
  clear() { this.past = []; this.future = []; }
  record(s) { this.past.push(s); if (this.past.length > T.UNDO_LIMIT) this.past.shift(); this.future = []; }
  undo(cur) { if (!this.past.length) return null; this.future.push(cur); return this.past.pop(); }
  redo(cur) { if (!this.future.length) return null; this.past.push(cur); return this.future.pop(); }
}

const Pulse = {
  bpm: l => T.PULSE_BPM[clamp(l, 0, T.PULSE_MAX_LEVEL)],
  up: l => l >= T.PULSE_MAX_LEVEL ? null : l + 1,
  down: l => Math.max(0, l - 1),
  calm: l => l > 1 ? 1 : 0,
  scaleAt(phase) {
    const t = T.PULSE_KEY_TIMES, s = T.PULSE_KEY_SCALES;
    for (let i = 0; i < t.length - 1; i++) {
      if (phase <= t[i + 1]) {
        const k = (phase - t[i]) / (t[i + 1] - t[i]);
        const e = (1 - Math.cos(k * Math.PI)) / 2;
        return s[i] + (s[i + 1] - s[i]) * e;
      }
    }
    return 1;
  },
};

const Butterflies = {
  next(s) {
    const hover = s.butterflies.filter(b => b.perch !== "FLOWER").length;
    if (hover < T.BUTTERFLY_HOVER_MAX) {
      const used = new Set(s.butterflies.map(b => b.perch));
      return { kind: "stay", perch: ["ABOVE_RIGHT", "ABOVE_LEFT", "BELOW"].find(p => !used.has(p)), slot: -1 };
    }
    const onFlowers = s.butterflies.filter(b => b.perch === "FLOWER");
    const presses = hover + onFlowers.length + s.crossings;
    if (presses < T.BUTTERFLY_HOVER_MAX + T.BUTTERFLY_FLOWER_MAX) {
      const taken = new Set(onFlowers.map(b => b.slot));
      const free = s.flowers.map(f => f.slot).find(sl => !taken.has(sl));
      if (free !== undefined) return { kind: "stay", perch: "FLOWER", slot: free };
    }
    return s.crossings < T.BUTTERFLY_CROSS_MAX ? { kind: "cross" } : { kind: "nothing" };
  },
};
const windDurationMs = n => Math.min(T.WIND_MAX_MS, T.WIND_FIRST_MS + Math.max(0, n - 1) * T.WIND_STEP_MS);

const ArabicName = {
  isArabic: ch => { const c = ch.charCodeAt(0); return (c >= 0x0600 && c <= 0x06FF) || (c >= 0x0750 && c <= 0x077F); },
  clean(raw) {
    const s = raw.replace(/\s+/g, " ").trim().replace(/[ً-ٰٟـ]/g, "");
    if (!s || s.length > 24) return null;
    for (const ch of s) if (ch !== " " && !ArabicName.isArabic(ch)) return null;
    return s;
  },
};

// ───────── القلب على الشاشة ─────────
class HeartGeometry {
  constructor(width, height) {
    this.width = width; this.height = height;
    this.heartWidth = width * T.HEART_WIDTH_FRACTION;
    let maxY = 0; for (let i = 1; i < HEART_POINTS.length; i += 2) maxY = Math.max(maxY, HEART_POINTS[i]);
    const h = maxY * this.heartWidth;
    this.cx = width / 2; this.cy = height * T.HEART_CENTER_Y_FRACTION;
    this.left = this.cx - this.heartWidth / 2; this.right = this.cx + this.heartWidth / 2;
    this.top = this.cy - h / 2; this.bottom = this.cy + h / 2;
    this.outline = this.sampleOutline(1, 900);
  }
  sampleOutline(scale, n) {
    const p = HEART_POINTS, m = p.length / 2, hw = this.heartWidth * scale;
    const off = (this.bottom - this.top) / this.heartWidth / 2;
    const xs = new Float64Array(m), ys = new Float64Array(m);
    for (let i = 0; i < m; i++) { xs[i] = this.cx + p[i * 2] * hw; ys[i] = this.cy + (p[i * 2 + 1] - off) * hw; }
    const cum = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) { const j = (i + 1) % m; cum[i + 1] = cum[i] + Math.hypot(xs[j] - xs[i], ys[j] - ys[i]); }
    const out = new Float64Array(n * 2); let seg = 0;
    for (let k = 0; k < n; k++) {
      const d = cum[m] * k / n;
      while (seg < m - 1 && cum[seg + 1] < d) seg++;
      const j = (seg + 1) % m;
      const f = cum[seg + 1] > cum[seg] ? (d - cum[seg]) / (cum[seg + 1] - cum[seg]) : 0;
      out[k * 2] = xs[seg] + (xs[j] - xs[seg]) * f; out[k * 2 + 1] = ys[seg] + (ys[j] - ys[seg]) * f;
    }
    return out;
  }
  path(scale = 1) { return HeartGeometry.polyPath(this.sampleOutline(scale, 900)); }
  contains(x, y, scale = 1) { return HeartGeometry.polyContains(this.outline, (x - this.cx) / scale + this.cx, (y - this.cy) / scale + this.cy); }
  envelope(scale) {
    const poly = this.sampleOutline(scale, 900), cols = 480, m = poly.length / 2;
    let minX = Infinity, maxX = -Infinity;
    for (let i = 0; i < poly.length; i += 2) { minX = Math.min(minX, poly[i]); maxX = Math.max(maxX, poly[i]); }
    const tops = new Float64Array(cols), bots = new Float64Array(cols);
    for (let c = 0; c < cols; c++) {
      const x = minX + (maxX - minX) * (0.002 + 0.996 * c / (cols - 1));
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < m; i++) {
        const ax = poly[i * 2], ay = poly[i * 2 + 1], bx = poly[((i + 1) % m) * 2], by = poly[((i + 1) % m) * 2 + 1];
        if ((ax <= x && bx > x) || (bx <= x && ax > x)) { const y = ay + (x - ax) / (bx - ax) * (by - ay); lo = Math.min(lo, y); hi = Math.max(hi, y); }
      }
      if (lo === Infinity) { lo = this.cy; hi = this.cy; }
      tops[c] = lo; bots[c] = hi;
    }
    const at = (a, x) => { const f = clamp((x - minX) / (maxX - minX) * (cols - 1), 0, cols - 1); const i = Math.min(cols - 2, Math.floor(f)); const t = f - i; return a[i] + (a[i + 1] - a[i]) * t; };
    return { top: x => at(tops, x), bottom: x => at(bots, x) };
  }
  static polyPath(poly) {
    const p = new Path2D(); p.moveTo(poly[0], poly[1]);
    for (let i = 2; i < poly.length; i += 2) p.lineTo(poly[i], poly[i + 1]);
    p.closePath(); return p;
  }
  static polyContains(poly, x, y) {
    let inside = false; const n = poly.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = poly[i * 2], yi = poly[i * 2 + 1], xj = poly[j * 2], yj = poly[j * 2 + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
}

// ───────── رسم مموّه: ظل الكانفس يعمل في كل المتصفحات (حتى سفاري) ─────────
const FAR = 20000;
/** يرسم ظل draw() وحده مموّهًا بنصف قطر Android r، مزاحًا (dx,dy). */
function blurred(ctx, draw, color, r, dx = 0, dy = 0) {
  ctx.save();
  const m = ctx.getTransform();
  ctx.setTransform(1, 0, 0, 1, -FAR, 0);
  ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  ctx.shadowColor = color; ctx.shadowBlur = Math.max(0.01, 2 * (0.57735 * r + 0.5));
  ctx.shadowOffsetX = FAR + dx; ctx.shadowOffsetY = dy;
  ctx.fillStyle = ctx.strokeStyle = "#000";
  draw(ctx);
  ctx.restore();
}
function canvas(w, h) { const c = document.createElement("canvas"); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
/** نسخة رمادية من صورة (بديل ColorMatrix.setSaturation(0)). */
function greyCopy(img) {
  const c = canvas(img.width, img.height), x = c.getContext("2d");
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) { const v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; p[i] = p[i + 1] = p[i + 2] = v; }
  x.putImageData(d, 0, 0); return c;
}
/** نسخة أفتح نحو الأبيض بالنسبة q (منظور جوي للورود البعيدة). */
function fadedCopy(img, q) {
  const c = canvas(img.width, img.height), x = c.getContext("2d");
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data, m = 1 - q, add = 255 * q;
  for (let i = 0; i < p.length; i += 4) { p[i] = p[i] * m + add; p[i + 1] = p[i + 1] * m + add; p[i + 2] = p[i + 2] * m + add; }
  x.putImageData(d, 0, 0); return c;
}

// ───────── الاسم داخل القلب (القسم 5.2) ─────────
const BASE_SIZE = 200;
/** الاسم بالخط family جاهزًا في موضعه: نقاط محيطه تُستخرج من رسمه بالبكسل. */
const NameFitter = {
  fit(name, family, geo, embolden) {
    const probe = canvas(4, 4).getContext("2d");
    const dir = Fonts.rtl(name) ? "rtl" : "ltr";
    probe.font = `${BASE_SIZE}px ${family}`; probe.direction = dir; probe.textAlign = "center"; probe.textBaseline = "alphabetic";
    const m = probe.measureText(name);
    const pad = 30;
    const L = Math.ceil(m.actualBoundingBoxLeft || m.width / 2), R = Math.ceil(m.actualBoundingBoxRight || m.width / 2);
    const A = Math.ceil(m.actualBoundingBoxAscent || BASE_SIZE), D = Math.ceil(m.actualBoundingBoxDescent || BASE_SIZE * 0.4);
    const cw = L + R + pad * 2, ch = A + D + pad * 2, ox = pad + L, oy = pad + A;
    const c = canvas(cw, ch), x = c.getContext("2d");
    x.font = probe.font; x.direction = dir; x.textAlign = "center"; x.textBaseline = "alphabetic"; x.fillStyle = "#000";
    x.fillText(name, ox, oy);
    const px = x.getImageData(0, 0, c.width, c.height).data, W = c.width, H = c.height;
    const on = (i, j) => i >= 0 && j >= 0 && i < W && j < H && px[(j * W + i) * 4 + 3] >= 128;
    let bl = Infinity, bt = Infinity, br = -Infinity, bb = -Infinity;
    const pts = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (!on(i, j)) continue;
      bl = Math.min(bl, i); br = Math.max(br, i + 1); bt = Math.min(bt, j); bb = Math.max(bb, j + 1);
      if (!on(i - 1, j) || !on(i + 1, j) || !on(i, j - 1) || !on(i, j + 1)) if (((i * 7 + j * 13) % 3) === 0) pts.push(i + 0.5, j + 0.5);
    }
    if (bl === Infinity) return null;
    const b = { left: bl, top: bt, right: br, bottom: bb, cx: (bl + br) / 2, cy: (bt + bb) / 2, w: br - bl, h: bb - bt };
    const inset = 1 - T.NAME_INSET_FRACTION, heartH = geo.bottom - geo.top;
    const maxScale = T.NAME_MAX_HEIGHT_FRACTION * geo.heartWidth / b.h;
    const fits = (s, y) => {
      for (let i = 0; i < pts.length; i += 2)
        if (!geo.contains(geo.cx + (pts[i] - b.cx) * s, y + (pts[i + 1] - b.cy) * s, inset)) return false;
      return true;
    };
    let best = 0, bestY = geo.top + heartH * T.NAME_BAND_CENTER;
    for (const band of [T.NAME_BAND_CENTER, 0.38, 0.46, 0.34, 0.50]) {
      const y = geo.top + heartH * band;
      let lo = 0, hi = maxScale;
      if (fits(hi, y)) lo = hi; else for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (fits(mid, y)) lo = mid; else hi = mid; }
      if (lo > best * 1.03) { best = lo; bestY = y; }
    }
    const s = best;
    const bounds = { left: geo.cx - b.w / 2 * s, right: geo.cx + b.w / 2 * s, top: bestY - b.h / 2 * s, bottom: bestY + b.h / 2 * s };
    return { name, family, dir, s, tx: geo.cx, ty: bestY, bcx: b.cx, bcy: b.cy, ox, oy, bounds, stroke: (bounds.bottom - bounds.top) * embolden };
  },
  /** يرسم الاسم بالتحويل المحفوظ: fill = ملء، stroke للخطوط الرفيعة. */
  draw(ctx, lay, style) {
    ctx.save();
    ctx.translate(lay.tx, lay.ty); ctx.scale(lay.s, lay.s); ctx.translate(-lay.bcx, -lay.bcy);
    ctx.font = `${BASE_SIZE}px ${lay.family}`; ctx.direction = lay.dir; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    if (style) ctx.fillStyle = ctx.strokeStyle = style;
    ctx.fillText(lay.name, lay.ox, lay.oy);
    if (lay.stroke > 0) { ctx.lineWidth = lay.stroke / lay.s; ctx.lineJoin = "round"; ctx.strokeText(lay.name, lay.ox, lay.oy); }
    ctx.restore();
  },
};

// ───────── صورة القلب والاسم بكل التأثيرات (Painter.kt) ─────────
class Painter {
  constructor(geo, dp) { this.geo = geo; this.dp = dp; this.heartPath = geo.path(); this.margin = 24 * dp; }
  paint(lay, state) {
    const g = this.geo, m = this.margin;
    const c = canvas(g.right - g.left + m * 2, g.bottom - g.top + m * 2), x = c.getContext("2d");
    const ox = g.left - m, oy = g.top - m;
    x.translate(-ox, -oy);
    this.draw(x, lay, state, ox, oy, c.width, c.height);
    return { canvas: c, left: ox, top: oy };
  }
  draw(x, lay, state, ox, oy, cw, ch) {
    const g = this.geo, depth = state.effects.DEPTH, emboss = state.effects.EMBOSS;
    const base = C.heart(state.effects.HEART_TONE), hw = g.heartWidth, hh = g.bottom - g.top, hp = this.heartPath;
    if (depth.enabled) {
      const k = 0.15 + 0.30 * depth.strength;
      const gr = x.createRadialGradient(g.cx - hw * 0.22, g.top + hh * 0.28, 0, g.cx - hw * 0.22, g.top + hh * 0.28, hw * 1.05);
      gr.addColorStop(0, C.css(C.lighten(base, k))); gr.addColorStop(0.45, C.css(base)); gr.addColorStop(1, C.css(C.darken(base, k)));
      x.fillStyle = gr;
    } else x.fillStyle = C.css(base);
    x.fill(hp);
    if (depth.enabled) {
      x.save(); x.clip(hp);
      const rim = hw * (0.05 + 0.10 * depth.size);
      blurred(x, q => { q.lineWidth = rim * 2; q.stroke(hp); }, C.css(C.alpha(C.darken(base, 0.6), 0.25 + 0.40 * depth.strength)), rim, rim * 0.35, rim * 0.45);
      const hl = C.css(C.alpha(0xFFFFFFFF, 0.20 + 0.45 * depth.strength));
      blurred(x, q => {
        q.translate(g.cx - hw * 0.24, g.top + hh * 0.20); q.rotate(-32 * Math.PI / 180); q.translate(-(g.cx - hw * 0.24), -(g.top + hh * 0.20));
        q.beginPath(); q.ellipse(g.cx - hw * 0.24, g.top + hh * 0.20, hw * 0.12, hh * 0.07, 0, 0, Math.PI * 2); q.fill();
      }, hl, hw * 0.05);
      blurred(x, q => { q.beginPath(); q.ellipse(g.cx + hw * 0.23, g.top + hh * 0.16, hw * 0.07, hh * 0.04, 0, 0, Math.PI * 2); q.fill(); },
        C.css(C.alpha(0xFFFFFFFF, 0.10 + 0.25 * depth.strength)), hw * 0.05);
      x.restore();
    }
    if (lay) this.drawName(x, lay, state.nameColor, emboss, ox, oy, cw, ch);
  }
  drawName(x, lay, color, emboss, ox, oy, cw, ch) {
    const d = (T.EMBOSS_MIN_DP + emboss.size * T.EMBOSS_MAX_DP) * this.dp;
    if (emboss.enabled) {
      const sh = C.css(C.alpha(T.EMBOSS_SHADOW, T.EMBOSS_SHADOW_ALPHA_MIN + (1 - T.EMBOSS_SHADOW_ALPHA_MIN) * emboss.strength));
      blurred(x, q => NameFitter.draw(q, lay, "#000"), sh, d * 0.7, d * 0.7, d * 1.0);
    }
    NameFitter.draw(x, lay, C.css(color));
    if (emboss.enabled) {
      this.rim(x, lay, C.alpha(T.EMBOSS_SHADOW, 0.45 + 0.55 * emboss.strength), -d * 0.6, d, ox, oy, cw, ch);
      this.rim(x, lay, C.alpha(C.lighten(color, 0.85), 0.50 + 0.50 * emboss.strength), d * 0.55, d, ox, oy, cw, ch);
    }
  }
  /** حافة داخل الحروف: الاسم ناقص نسخة منه مزاحة ومموّهة. */
  rim(x, lay, color, shift, d, ox, oy, cw, ch) {
    const l = canvas(cw, ch), q = l.getContext("2d");
    q.translate(-ox, -oy);
    NameFitter.draw(q, lay, C.css(color));
    q.globalCompositeOperation = "destination-out";
    blurred(q, z => NameFitter.draw(z, lay, "#000"), "#000", d * 0.45, shift, shift);
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(l, 0, 0); x.restore();
  }
}
