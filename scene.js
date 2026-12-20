"use strict";
// المشهد كله: نقل لـ Scene.kt و Keyboard.kt. الإحداثيات بالبكسل الفعلي للشاشة، وdp = devicePixelRatio.

/** ساعة النبض: أزمنة النبضات من بداية مرحلة السرعة (القسم 9). */
class BeatClock {
  constructor(start, level) { this.start = start; this.level = level; this.times = [start]; }
  period(k) {
    const base = 60 / Pulse.bpm(this.level);
    return this.level >= T.PULSE_MAX_LEVEL ? base * (1 + T.ALARM_JITTER * (hash(k, 77) * 2 - 1)) : base;
  }
  beat(k) { while (this.times.length <= k) this.times.push(this.times[this.times.length - 1] + this.period(this.times.length - 1)); return this.times[k]; }
  indexAt(t) {
    if (this.level === 0 || t < this.start) return -1;
    let k = Math.max(0, this.times.length - 2);
    if (this.beat(k) > t) k = 0;
    while (this.beat(k + 1) <= t) k++;
    return k;
  }
  phase(t) { const k = this.indexAt(t); if (k < 0) return 1; return (t - this.beat(k)) / (this.beat(k + 1) - this.beat(k)); }
}

const rect = (l, t, r, b) => ({ left: l, top: t, right: r, bottom: b, get w() { return this.right - this.left; }, get h() { return this.bottom - this.top; }, get cx() { return (this.left + this.right) / 2; }, get cy() { return (this.top + this.bottom) / 2; } });
const inRect = (r, x, y, pad = 0) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;

// ───────── لوحة المفاتيح (القسم 5.1) ─────────
class Keyboard {
  constructor(w, h, dp, family) {
    this.w = w; this.h = h; this.dp = dp; this.family = family;
    this.top = h * (1 - T.KB_HEIGHT_FRACTION);
    const g = new HeartGeometry(100, 100);
    const s = 1 / (g.right - g.left), o = g.outline, u = new Float64Array(o.length);
    for (let i = 0; i < o.length; i += 2) { u[i] = (o[i] - g.left) * s; u[i + 1] = (o[i + 1] - g.top) * s; }
    this.unit = u; this.unitH = (g.bottom - g.top) * s;
    this.keys = [];
    const rows = ["ض ص ث ق ف غ ع ه خ ح ج", "ش س ي ب ل ا ت ن م ك ط", "ئ ء ؤ ر ى ة و ز ظ د ذ"];
    const gap = T.KB_KEY_GAP_DP * dp, rowH = (h - this.top - gap * 6) / 4, keyW = (w - gap * 2) / 11;
    rows.forEach((row, r) => row.split(" ").forEach((ch, i) => {
      const right = w - gap - i * keyW, y = this.top + gap + r * (rowH + gap);
      this.keys.push({ kind: "LETTER", letter: ch, rect: rect(right - keyW, y, right, y + rowH) });
    }));
    const y = this.top + gap + 3 * (rowH + gap);
    ["أ", "إ", "آ"].forEach((ch, i) => { const right = w - gap - i * keyW; this.keys.push({ kind: "LETTER", letter: ch, rect: rect(right - keyW, y, right, y + rowH) }); });
    const spaceRight = w - gap - 3 * keyW, delRight = spaceRight - keyW * 4;
    this.keys.push({ kind: "SPACE", letter: " ", rect: rect(spaceRight - keyW * 4, y, spaceRight, y + rowH) });
    this.keys.push({ kind: "DELETE", letter: "", rect: rect(delRight - keyW * 2, y, delRight, y + rowH) });
    this.keys.push({ kind: "ENTER", letter: "", rect: rect(gap, y, delRight - keyW * 2, y + rowH) });
  }
  hit(x, y) { return this.keys.find(k => x >= k.rect.left && x < k.rect.right && y >= k.rect.top && y < k.rect.bottom) || null; }
  contains(y) { return y >= this.top; }
  heartPath(cx, cy, width) {
    const u = this.unit, p = new Path2D(), oy = this.unitH / 2;
    for (let i = 0; i < u.length; i += 2) { const x = cx + (u[i] - 0.5) * width, y = cy + (u[i + 1] - oy) * width; if (i) p.lineTo(x, y); else p.moveTo(x, y); }
    p.closePath(); return p;
  }
  draw(c, pressed) {
    const dp = this.dp;
    c.fillStyle = C.css(0xFFFFF1F3); c.fillRect(0, this.top, this.w, this.h - this.top);
    for (const k of this.keys) {
      const r = k.rect;
      c.fillStyle = C.css(k === pressed ? C.darken(T.HEART_RED, 0.25) : T.HEART_RED);
      const size = Math.min(r.w * 0.94, r.h / this.unitH * 0.94);
      if (k.kind === "SPACE") {
        const rh = r.h * 0.56, l = r.left + r.w * 0.04, rr = r.right - r.w * 0.04, t = r.cy - rh / 2;
        c.beginPath(); c.moveTo(l + rh / 2, t); c.lineTo(rr - rh / 2, t); c.arc(rr - rh / 2, r.cy, rh / 2, -Math.PI / 2, Math.PI / 2); c.lineTo(l + rh / 2, t + rh); c.arc(l + rh / 2, r.cy, rh / 2, Math.PI / 2, Math.PI * 1.5); c.fill();
      } else c.fill(this.heartPath(r.cx, r.cy, size));
      c.fillStyle = c.strokeStyle = "#fff";
      if (k.kind === "LETTER") {
        c.font = `${size * 0.58}px ${this.family}`; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.direction = "rtl";
        c.fillText(k.letter, r.cx, r.cy + size * 0.58 * 0.05);
      } else if (k.kind === "DELETE" || k.kind === "ENTER") {
        c.lineCap = c.lineJoin = "round"; c.beginPath();
        if (k.kind === "DELETE") {
          c.lineWidth = 2.6 * dp; const s = r.h * 0.16, cx = r.cx, cy = r.cy - s * 0.2;
          c.moveTo(cx + s * 1.4, cy); c.lineTo(cx - s * 1.2, cy); c.moveTo(cx - s * 0.3, cy - s * 0.9); c.lineTo(cx - s * 1.2, cy); c.lineTo(cx - s * 0.3, cy + s * 0.9);
        } else {
          c.lineWidth = 3 * dp; const s = r.h * 0.17, cx = r.cx, cy = r.cy - s * 0.2;
          c.moveTo(cx - s * 1.1, cy); c.lineTo(cx - s * 0.3, cy + s * 0.8); c.lineTo(cx + s * 1.2, cy - s * 0.9);
        }
        c.stroke();
      }
    }
  }
  /** أيقونة لوحة المفاتيح: إطار مستدير وقلوب صغيرة مكان المفاتيح. */
  drawIcon(c, r, scale) {
    const dp = this.dp;
    c.save(); c.translate(r.cx, r.cy); c.scale(scale, scale); c.translate(-r.cx, -r.cy);
    c.strokeStyle = c.fillStyle = C.css(T.HEART_RED); c.lineWidth = 2.2 * dp;
    const b = rect(r.left, r.top + r.h * 0.18, r.right, r.bottom - r.h * 0.18), rad = 6 * dp;
    c.beginPath(); c.moveTo(b.left + rad, b.top); c.arcTo(b.right, b.top, b.right, b.bottom, rad); c.arcTo(b.right, b.bottom, b.left, b.bottom, rad);
    c.arcTo(b.left, b.bottom, b.left, b.top, rad); c.arcTo(b.left, b.top, b.right, b.top, rad); c.closePath(); c.stroke();
    const cols = 4, rows = 2, cw = b.w / (cols + 1), ch = b.h / (rows + 1.6);
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++)
      c.fill(this.heartPath(b.left + cw * (col + 1), b.top + ch * (row + 0.9), cw * 0.62));
    c.lineWidth = 2.4 * dp; c.lineCap = "round";
    const sy = b.bottom - ch * 0.55;
    c.beginPath(); c.moveTo(b.left + cw * 1.3, sy); c.lineTo(b.right - cw * 1.3, sy); c.stroke();
    c.restore();
  }
}

// ───────── المشهد ─────────
class Scene {
  constructor(w, h, dp, fonts, icons) {
    this.w = w; this.h = h; this.dp = dp; this.fonts = fonts; this.icons = icons;
    this.geo = new HeartGeometry(w, h);
    this.painter = new Painter(this.geo, dp);
    this.keyboard = new Keyboard(w, h, dp, fonts[0]);
    this.layouts = new Map(); this.artKey = null; this.art = null; this.greyArt = null;
    // الكتابة.
    this.strokes = []; this.current = null; this.inkFadeStart = -1; this.typed = ""; this.keyboardOpen = false;
    this.pressedKey = null; this.loading = false; this.kbNudge = -10;
    const sz = T.KB_ICON_SIZE_DP * dp, m = T.KB_ICON_MARGIN_DP * dp, b = h - T.BOTTOM_ICON_MARGIN_DP * dp;
    this.kbIconLow = rect(w - m - sz, b - sz * 0.8, w - m, b);
    const bh = h * (1 - T.KB_HEIGHT_FRACTION) - m;
    this.kbIconHigh = rect(w - m - sz, bh - sz * 0.8, w - m, bh);
    const ms = T.MUSIC_ICON_SIZE_DP * dp;
    this.musicIcon = rect(m, b - ms, m + ms, b);
    this.musicOn = false;
    // الحركة والزمن.
    this.transitionStart = -10; this.heartScale = 1; this.targetScale = 1; this.beat = new BeatClock(0, 0);
    this.kick = -10; this.bounce = -10; this.skyStart = -10; this.deathStart = -1; this.savedAt = -10;
    this.rainSegs = []; this.flashes = []; this.gusts = []; this.gustCount = 0; this.crossings = []; this.lips = [];
    this.flowerBirth = new Map(); this.wilting = []; this.butterflyBirth = new Map(); this.goneButterflies = [];
    this.lastFlowers = []; this.lastButterflies = [];
    this.perches = new Map(); this.perchKey = null;
    this.env = null; this.glowMasks = new Map(); this.glowTint = null; this.fades = new Map();
    this.spots = []; for (let i = 0; i < T.FLOWER_SPOTS.length / 2; i++) this.spots.push([T.FLOWER_SPOTS[i * 2], T.FLOWER_SPOTS[i * 2 + 1]]);
  }
  get kbIcon() { return this.kbIconLow; }
  musicIconVisible(s) { return s.screen === "WRITING" && !this.typed && !this.strokes.length && !this.current && this.deathStart < 0; }

  layout(name, font) {
    const k = name + "\u0000" + font;
    if (!this.layouts.has(k)) this.layouts.set(k, NameFitter.fit(name, Fonts.family(name, font), this.geo, Fonts.embolden(name, font)));
    return this.layouts.get(k);
  }
  getArt(s) {
    const k = JSON.stringify([s.name, s.font, s.nameColor, s.effects]);
    if (k !== this.artKey || !this.art) {
      this.art = this.painter.paint(s.name ? this.layout(s.name, s.font) : null, s);
      this.artKey = k; this.greyArt = null;
    }
    return this.art;
  }

  sync(s, t) {
    const ids = new Set(s.flowers.map(f => f.id));
    for (const f of s.flowers) if (!this.flowerBirth.has(f.id)) this.flowerBirth.set(f.id, t);
    for (const f of this.lastFlowers) if (!ids.has(f.id)) this.wilting.push({ slot: f.slot, id: f.id, t });
    const bids = new Set(s.butterflies.map(b => b.id));
    for (const b of s.butterflies) if (!this.butterflyBirth.has(b.id)) this.butterflyBirth.set(b.id, t);
    for (const b of this.lastButterflies) if (!bids.has(b.id)) this.goneButterflies.push({ b, t });
    this.wilting = this.wilting.filter(l => !ids.has(l.id));
    this.lastFlowers = s.flowers; this.lastButterflies = s.butterflies;
    this.targetScale = s.screen === "PANEL_MOTION" ? T.MOTION_HEART_SCALE : 1;
  }
  setPulse(level, t) { if (level !== this.beat.level) this.beat = new BeatClock(t, level); }
  setRain(level, t) {
    const last = this.rainSegs[this.rainSegs.length - 1];
    if ((last ? last.level : 0) === level && last) return;
    if (!last && level === 0) return;
    this.rainSegs.push({ start: t, level, seed: Math.floor(t * 1000) });
    while (this.rainSegs.length > 4) this.rainSegs.shift();
  }
  rainLevel() { const l = this.rainSegs[this.rainSegs.length - 1]; return l ? l.level : 0; }

  copyTimeline(o) {
    this.beat = o.beat; this.kick = o.kick; this.bounce = o.bounce; this.skyStart = o.skyStart; this.deathStart = o.deathStart;
    this.heartScale = o.targetScale; this.targetScale = o.targetScale; this.transitionStart = -10;
    for (const [k, v] of o.perches) this.perches.set(k, v); this.perchKey = o.perchKey;
    this.rainSegs = o.rainSegs.slice(); this.flashes = o.flashes.slice();
    this.gusts = o.gusts.map(g => Object.assign({}, g)); this.crossings = o.crossings.slice();
    this.lastFlowers = o.lastFlowers; this.lastButterflies = o.lastButterflies;
    for (const f of this.lastFlowers) this.flowerBirth.set(f.id, -10);
    for (const b of this.lastButterflies) this.butterflyBirth.set(b.id, -10);
    this.layouts = o.layouts;
  }
  reset() {
    this.strokes = []; this.current = null; this.inkFadeStart = -1; this.typed = ""; this.keyboardOpen = false; this.musicOn = false;
    this.beat = new BeatClock(0, 0); this.rainSegs = []; this.flashes = []; this.gusts = []; this.gustCount = 0;
    this.crossings = []; this.lips = []; this.flowerBirth.clear(); this.wilting = []; this.butterflyBirth.clear();
    this.goneButterflies = []; this.lastFlowers = []; this.lastButterflies = [];
    this.deathStart = -1; this.skyStart = -10; this.heartScale = 1; this.targetScale = 1;
  }
  step(dt) { const k = 1 - Math.exp(-dt * 9); this.heartScale += (this.targetScale - this.heartScale) * k; }

  pulseScale(t) {
    let s = this.beat.level > 0 && this.deathStart < 0 ? Pulse.scaleAt(this.beat.phase(t)) : 1;
    const kk = t - this.kick; if (kk >= 0 && kk <= 0.45) s *= 1 + 0.10 * Math.sin(kk / 0.45 * Math.PI);
    const bb = t - this.bounce; if (bb >= 0 && bb <= 0.35) s *= 1 - 0.04 * Math.sin(bb / 0.35 * Math.PI);
    return s;
  }
  totalScale(t) { return this.heartScale * this.pulseScale(t); }
  onHeart(x, y) { return this.geo.contains(x, y, this.heartScale); }

  iconRect(slot) {
    const s = T.ICON_SIZE_DP * this.dp, g = this.geo, w = this.w, h = this.h;
    const sideY = g.cy + (g.bottom - g.top) * 0.38;
    let cx, cy;
    if (slot === "SUN" || slot === "BUTTERFLY") { cx = w / 2; cy = Math.max(s * 0.75, g.top * 0.5); }
    else if (slot === "GIFT" || slot === "FLOWER") { cx = w / 2; cy = h - Math.max(s * 0.8, (h - g.bottom) * 0.42); }
    else if (slot === "TONE" || slot === "WIND") { cx = w - s * 0.75; cy = sideY; }
    else { cx = s * 0.75; cy = sideY; }
    return rect(cx - s / 2, cy - s / 2, cx + s / 2, cy + s / 2);
  }
  iconAt(x, y, slots) { return slots.find(sl => { const r = this.iconRect(sl); return inRect(r, x, y, r.w * 0.2); }) || null; }
  get rainbowRect() { const s = this.w * T.RAINBOW_WIDTH_FRACTION; return rect(this.w * 0.03, this.h * 0.97 - s, this.w * 0.03 + s, this.h * 0.97); }
  rainbowColor(x, y) {
    const r = this.rainbowRect, px = this.icons.rainbowPixels;
    if (!inRect(r, x, y)) return null;
    const bx = clamp(Math.floor((x - r.left) / r.w * px.width), 0, px.width - 1);
    const by = clamp(Math.floor((y - r.top) / r.h * px.height), 0, px.height - 1);
    const i = (by * px.width + bx) * 4, d = px.data;
    if (d[i + 3] < 140) return null;
    return C.make(255, d[i], d[i + 1], d[i + 2]);
  }

  // ───────── الورود ─────────
  get groundTop() { const g = this.geo; return g.bottom - (g.bottom - g.top) * 0.04 + this.h * T.GROUND_GAP_FRACTION; }
  depthOf(slot) { return this.spots[slot % this.spots.length][1]; }
  flowerBase(slot) {
    const sp = this.spots[slot % this.spots.length], gt = this.groundTop, depth = this.h - gt;
    return [this.w * sp[0], gt + depth * (T.FLOWER_BACK_BASE + (T.FLOWER_FRONT_BASE - T.FLOWER_BACK_BASE) * sp[1])];
  }
  flowerHeight(slot) {
    const v = this.depthOf(slot), k = T.FLOWER_BACK_HEIGHT + (T.FLOWER_FRONT_HEIGHT - T.FLOWER_BACK_HEIGHT) * v;
    return this.w * k * (0.9 + 0.2 * hash(slot, 7));
  }
  flowerOrder() { return Array.from({ length: T.FLOWER_SLOTS }, (_, i) => i); }

  drawMeadow(c, bg, alpha) {
    const hz = bg.height * T.MEADOW_HORIZON, top = this.groundTop, w = this.w, h = this.h;
    const k = Math.max(w / bg.width, top / hz), sw = w / k, sx = (bg.width - sw) / 2;
    c.globalAlpha = alpha;
    const sy = Math.max(0, hz - top / k);
    c.drawImage(bg, sx, sy, sw, hz - sy, 0, 0, w, top);
    c.drawImage(bg, sx, hz, sw, bg.height - hz, 0, top, w, h - top);
    c.globalAlpha = 1;
  }

  windAngle(t, slot) {
    let a = 0;
    for (const g of this.gusts) {
      const u = t - g.start;
      if (u < 0 || u > g.duration + g.release) continue;
      const rise = smooth(u / 0.7), fall = u > g.duration ? 1 - smooth((u - g.duration) / g.release) : 1;
      const sway = 0.78 + 0.22 * Math.sin(2 * Math.PI * 0.8 * u + slot * 0.9);
      a += g.dir * T.WIND_MAX_ANGLE_DEG * rise * fall * sway;
    }
    return a + 0.8 * Math.sin(t * 1.1 + slot * 1.7);
  }
  flowerHead(slot, t) {
    const [bx, by] = this.flowerBase(slot), hh = this.flowerHeight(slot) * 0.93, a = this.windAngle(t, slot) * Math.PI / 180;
    return [bx + Math.sin(a) * hh, by - Math.cos(a) * hh];
  }
  flowerAt(x, y, s, t) {
    const list = s.flowers.slice().sort((a, b) => this.depthOf(a.slot) - this.depthOf(b.slot));
    for (let i = list.length - 1; i >= 0; i--) {
      const f = list[i], [hx, hy] = this.flowerHead(f.slot, t), hw = this.flowerHeight(f.slot) * 0.32;
      if (Math.abs(x - hx) < hw && y > hy - hw && y < hy + this.flowerHeight(f.slot) * 0.6) return f;
    }
    return null;
  }
  fadedRose(k) {
    const q = Math.floor(k * 50);
    if (!this.fades.has(q)) this.fades.set(q, fadedCopy(this.icons.rose, q / 50));
    return this.fades.get(q);
  }
  drawFlower(c, slot, t, grow, wilt, alpha) {
    const [bx, by] = this.flowerBase(slot), hh = this.flowerHeight(slot), rose = this.icons.rose, ww = hh * rose.width / rose.height;
    c.save();
    c.translate(bx, by + hh * 0.25 * wilt);
    c.rotate((this.windAngle(t, slot) + 28 * wilt * (slot % 2 === 0 ? 1 : -1)) * Math.PI / 180);
    c.scale(0.55 + 0.45 * smooth(grow * 1.3 - 0.3), easeOutBack(grow));
    c.globalAlpha = clamp(alpha * (1 - wilt), 0, 1);
    const fade = T.FLOWER_BACK_FADE * (1 - this.depthOf(slot));
    c.drawImage(fade > 0.01 ? this.fadedRose(fade) : rose, -ww / 2, -hh, ww, hh);
    c.restore();
  }

  // ───────── الفراشات ─────────
  bSize() { return this.w * T.BUTTERFLY_SIZE_FRACTION; }
  perchPoint(b, s, t, scale) {
    if (b.perch === "FLOWER") { const [x, y] = this.flowerHead(b.slot, t); return [x, y - this.bSize() * 0.25]; }
    const [x, y] = this.randomPerch(b, s), g = this.geo;
    return [g.cx + (x - g.cx) * scale, g.cy + (y - g.cy) * scale];
  }
  randomPerch(b, s) {
    const key = s.name + "\u0000" + s.font;
    if (key !== this.perchKey) { this.perches.clear(); this.perchKey = key; }
    if (this.perches.has(b.id)) return this.perches.get(b.id);
    const g = this.geo;
    const nb = s.name ? this.layout(s.name, s.font).bounds : { left: g.cx - 50, top: g.cy - 30, right: g.cx + 50, bottom: g.cy + 30 };
    const sz = this.bSize(), hh = g.bottom - g.top, rnd = rng(b.id * 7919 + 17);
    const others = s.butterflies.filter(o => o.id !== b.id && o.perch !== "FLOWER").map(o => this.perches.get(o.id)).filter(Boolean);
    let best = null, bestD = -1;
    for (let it = 0; it < 40; it++) {
      const above = b.perch !== "BELOW";
      const y = above ? g.top + hh * 0.12 + rnd() * Math.max(1, nb.top - sz * 0.15 - (g.top + hh * 0.12))
        : nb.bottom + sz * 0.3 + rnd() * Math.max(1, g.bottom - hh * 0.30 - (nb.bottom + sz * 0.3));
      const x = g.left + g.heartWidth * (0.12 + 0.76 * rnd());
      if (!g.contains(x, y, 0.86)) continue;
      let d = Infinity; for (const o of others) d = Math.min(d, Math.hypot(o[0] - x, o[1] - y));
      if (d > bestD) { bestD = d; best = [x, y]; }
    }
    const r = best || [g.cx, b.perch === "BELOW" ? nb.bottom + sz * 0.5 : nb.top - sz * 0.5];
    this.perches.set(b.id, r); return r;
  }
  drawButterfly(c, x, y, size, t, seed, angle, alpha, flapHz) {
    const flap = 0.35 + 0.65 * Math.abs(Math.cos(Math.PI * flapHz * t + seed * 0.37));
    const img = this.icons.butterflyPink, bw = size, bh = size * img.height / img.width;
    c.save(); c.translate(x, y); c.rotate(angle * Math.PI / 180); c.scale(flap, 1);
    c.globalAlpha = clamp(alpha, 0, 1);
    c.drawImage(img, -bw / 2, -bh / 2, bw, bh);
    c.restore();
  }
  drawButterflies(c, s, t, onFlowers, scale, dead) {
    const h = this.h, w = this.w;
    for (const b of s.butterflies) {
      if ((b.perch === "FLOWER") !== onFlowers) continue;
      let [x, y] = this.perchPoint(b, s, t, onFlowers ? 1 : scale);
      const seed = b.id;
      const sz = this.bSize() * (onFlowers ? 0.72 : 1) * (onFlowers ? 1 : Math.max(0.75, scale)) * (0.82 + 0.3 * hash(b.id, 41));
      const born = t - (this.butterflyBirth.has(b.id) ? this.butterflyBirth.get(b.id) : -10);
      const enter = smooth(born / 0.9);
      if (!onFlowers) { x += sz * 0.10 * Math.sin(1.3 * t + seed); y += sz * 0.08 * Math.sin(1.7 * t + seed * 2); }
      y -= (1 - enter) * h * 0.35;
      let angle = (hash(b.id, 42) - 0.5) * 50 + 8 * Math.sin(0.9 * t + seed), alpha = enter;
      if (dead > 0) { y += h * dead * dead * 1.2; angle += 140 * dead; alpha *= 1 - dead; }
      this.drawButterfly(c, x, y, sz, t, seed, angle, alpha, onFlowers ? T.BUTTERFLY_FLAP_HZ * 0.45 : T.BUTTERFLY_FLAP_HZ);
    }
    if (onFlowers) return;
    this.goneButterflies = this.goneButterflies.filter(g => t - g.t <= 1.2);
    for (const g of this.goneButterflies) {
      const u = t - g.t; if (u < 0) continue;
      const [x, y] = this.perchPoint(g.b, s, t, scale);
      this.drawButterfly(c, x + u * w * 0.2, y - u * u * h * 0.5, this.bSize(), t, g.b.id, -20 * u, 1 - u / 1.2, T.BUTTERFLY_FLAP_HZ * 1.5);
    }
    for (const cr of this.crossings) {
      const u = (t - cr.start) * 1000 / T.BUTTERFLY_CROSS_MS;
      if (u < 0 || u > 1) continue;
      const sz = this.bSize() * 0.85;
      const x = cr.dir > 0 ? -sz + (w + 2 * sz) * u : w + sz - (w + 2 * sz) * u;
      const y = h * cr.y + h * 0.05 * Math.sin(2 * Math.PI * 1.4 * u + cr.seed);
      this.drawButterfly(c, x, y, sz, t, cr.seed, cr.dir * 12, 1, T.BUTTERFLY_FLAP_HZ * 1.2);
    }
  }

  // ───────── المطر ─────────
  envelope() { return this.env || (this.env = this.geo.envelope(1)); }
  drops(t, scale, layer) {
    const out = [], ds = T.RAIN_DROP_SIZE_DP * this.dp, w = this.w, h = this.h, g = this.geo;
    this.rainSegs.forEach((seg, i) => {
      if (seg.level === 0) return;
      const nx = this.rainSegs[i + 1];
      const end = nx ? nx.start : (this.deathStart >= 0 ? this.deathStart : Infinity);
      const rate = T.RAIN_DROPS_PER_S[seg.level], v = T.RAIN_SPEED_FRACTION[seg.level] * h;
      const life = (h + ds * 4) / (v * 0.8) + 6;
      const k0 = Math.max(0, Math.floor((t - life - seg.start) * rate)), k1 = Math.floor((Math.min(t, end) - seg.start) * rate);
      for (let k = k0; k <= k1; k++) {
        const tk = seg.start + (k + 0.5) / rate;
        if (tk > t || tk > end) continue;
        const r1 = hash(seg.seed, k), r2 = hash(seg.seed + 1, k), r3 = hash(seg.seed + 2, k);
        const x = r1 * w, speed = v * (0.85 + 0.3 * r2), size = ds * (0.7 + 0.6 * r3), y0 = -size * 2;
        const y = y0 + speed * (t - tk);
        const kind = r3 < T.RAIN_FRONT_SHARE ? 1 : r3 < T.RAIN_FRONT_SHARE + T.RAIN_HIT_SHARE ? 2 : 0;
        if (kind === 2) {
          const ux = (x - g.cx) / scale + g.cx;
          if (ux <= g.left + g.heartWidth * 0.04 || ux >= g.right - g.heartWidth * 0.04) { if (layer === 0 && y < h + size) out.push({ x, y, size, alpha: 0.75, trail: 0 }); continue; }
          const env = this.envelope();
          const topY = g.cy + (env.top(ux) - g.cy) * scale, botY = g.cy + (env.bottom(ux) - g.cy) * scale;
          if (y < topY) { if (layer === 1) out.push({ x, y, size, alpha: 0.85, trail: 0 }); continue; }
          if (layer !== 2) continue;
          const tHit = tk + (topY - y0) / speed, u = t - tHit;
          const ty = topY + T.RAIN_TRICKLE_DP_PER_S * this.dp * scale * u * (0.6 + 0.8 * r2);
          if (ty > botY - size) continue;
          out.push({ x: x + size * 0.3 * Math.sin(u * 2.3 + r1 * 9), y: ty, size: size * 0.75, alpha: 0.9, trail: ty - topY });
          continue;
        }
        if (y > h + size * 2) continue;
        if ((kind === 1 && layer === 1) || (kind === 0 && layer === 0)) out.push({ x, y, size, alpha: kind === 1 ? 0.9 : 0.7, trail: 0 });
      }
    });
    return out;
  }
  drawDrops(c, t, scale, layer) {
    const img = this.icons.drop, ratio = img.height / img.width;
    for (const d of this.drops(t, scale, layer)) {
      if (d.trail > 0) {
        const gr = c.createLinearGradient(d.x, d.y - d.trail, d.x, d.y);
        gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(1, "rgba(255,255,255,0.35)");
        c.strokeStyle = gr; c.lineWidth = d.size * 0.35; c.lineCap = "round";
        c.beginPath(); c.moveTo(d.x, d.y - d.trail); c.lineTo(d.x, d.y); c.stroke();
      }
      c.globalAlpha = d.alpha;
      c.drawImage(img, d.x - d.size / 2, d.y - d.size * ratio / 2, d.size, d.size * ratio);
      c.globalAlpha = 1;
    }
  }
  flashAlpha(t) {
    let a = 0;
    for (const f of this.flashes) {
      const u = (t - f) * 1000 / T.LIGHTNING_MS;
      if (u < 0 || u > 1) continue;
      a = Math.max(a, u < 0.15 ? 0.9 : u < 0.3 ? 0.25 : u < 0.42 ? 0.7 * (1 - u) : 0.55 * (1 - u));
    }
    return a;
  }

  // ───────── الأحداث الصوتية بين زمنين ─────────
  soundEvents(from, to) {
    const out = [], b = this.beat;
    if (this.deathStart < 0 && b.level > 0) {
      for (let k = Math.max(0, b.indexAt(from)); ; k++) {
        const bt = b.beat(k);
        if (bt > to) break;
        if (bt > from || (k === 0 && bt === from)) {
          out.push({ t: bt, sfx: "beat", volume: T.BEAT_VOLUME[b.level] });
          if (b.level >= T.PULSE_MAX_LEVEL) out.push({ t: bt + 0.06, sfx: "monitor", volume: T.MONITOR_VOLUME });
        }
      }
    }
    for (const f of this.flashes) if (f + 0.25 > from && f + 0.25 <= to) out.push({ t: f + 0.25, sfx: "thunder", volume: T.THUNDER_VOLUME });
    if (this.deathStart > from && this.deathStart <= to) out.push({ t: this.deathStart, sfx: "flatline", volume: T.FLATLINE_VOLUME });
    return out;
  }

  // ───────── الرسم ─────────
  deathProgress(t) { return this.deathStart < 0 ? 0 : clamp((t - this.deathStart) * 1000 / T.DEATH_FLATLINE_MS, 0, 1); }

  draw(c, s, t, exp = false) {
    const w = this.w, h = this.h;
    c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
    if (s.screen === "WRITING") { this.drawWriting(c, s, t); return; }
    const dead = this.deathProgress(t);
    const after = this.deathStart < 0 ? 0 : (t - this.deathStart) * 1000 - T.DEATH_FLATLINE_MS;
    c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
    if (s.sky) {
      const a = exp ? 1 : smooth((t - this.skyStart) * 1000 / T.SKY_FADE_MS);
      this.drawMeadow(c, this.icons.meadow, a * (1 - dead * 0.6));
    }
    if (after > 0) { this.drawDeathName(c, s, after); return; }

    const scale = this.totalScale(t);
    for (const f of s.flowers.slice().sort((a, b) => this.depthOf(a.slot) - this.depthOf(b.slot))) {
      const g = (t - (this.flowerBirth.has(f.id) ? this.flowerBirth.get(f.id) : -10)) * 1000 / T.FLOWER_GROW_MS;
      this.drawFlower(c, f.slot, t, exp ? 1 : clamp(g, 0, 1), dead, 1);
    }
    this.wilting = this.wilting.filter(l => (t - l.t) * 1000 / T.FLOWER_WILT_MS <= 1);
    for (const l of this.wilting) this.drawFlower(c, l.slot, t, 1, Math.max(0, (t - l.t) * 1000 / T.FLOWER_WILT_MS), 1);
    this.drawButterflies(c, s, t, true, 1, dead);
    this.drawDrops(c, t, scale, 0);

    // القلب.
    const art = this.getArt(s), g = this.geo;
    const appear = exp ? 1 : smooth((t - this.transitionStart) * 1000 / T.TRANSITION_MS);
    const shiver = this.beat.level >= T.PULSE_MAX_LEVEL && this.deathStart < 0 ? T.ALARM_SHIVER_DP * this.dp * Math.sin(t * 63) : 0;
    c.save();
    c.translate(shiver, 0);
    const sc = scale * (0.85 + 0.15 * appear);
    c.translate(g.cx, g.cy); c.scale(sc, sc); c.translate(-g.cx, -g.cy);
    this.drawSunGlow(c, s, appear * (1 - dead));
    c.globalAlpha = appear;
    c.drawImage(art.canvas, art.left, art.top);
    if (dead > 0) {
      if (!this.greyArt) this.greyArt = greyCopy(art.canvas);
      c.globalAlpha = appear * dead; c.drawImage(this.greyArt, art.left, art.top);
    }
    c.restore(); c.globalAlpha = 1;

    this.drawDrops(c, t, scale, 2);
    this.drawButterflies(c, s, t, false, scale, dead);
    this.drawDrops(c, t, scale, 1);
    c.globalAlpha = 1;

    const fa = this.flashAlpha(t);
    if (fa > 0) { c.fillStyle = `rgba(255,255,255,${fa})`; c.fillRect(0, 0, w, h); }
    if (exp) return;

    const ic = this.icons;
    if (s.screen === "PANEL_COLOR") { const r = this.rainbowRect; c.drawImage(ic.rainbow, r.left, r.top, r.w, r.h); }
    else if (s.screen === "PANEL_EFFECTS") {
      this.drawIcon(c, "SUN", ic.sun, s.activeEffect === "LIGHT", t);
      this.drawIcon(c, "GIFT", ic.gift, s.activeEffect === "DEPTH", t);
      this.drawIcon(c, "TONE", ic.heart, s.activeEffect === "HEART_TONE", t);
      this.drawIcon(c, "EMBOSS", ic.heartArrow, s.activeEffect === "EMBOSS", t);
    } else if (s.screen === "PANEL_BACKGROUND" && this.deathStart < 0) {
      this.drawIcon(c, "BUTTERFLY", ic.butterflyRed, false, t);
      this.drawIcon(c, "FLOWER", ic.flower, false, t);
      this.drawIcon(c, "WIND", ic.wind, false, t);
      this.drawIcon(c, "RAIN", ic.rain, false, t);
    }
    this.drawLips(c, t);
    const sv = (t - this.savedAt) * 1000 / T.SAVED_FLASH_MS;
    if (sv >= 0 && sv <= 1) { c.fillStyle = `rgba(255,255,255,${0.85 * (1 - sv)})`; c.fillRect(0, 0, w, h); }
  }

  drawDeathName(c, s, after) {
    if (!s.name) return;
    const fade = after < T.DEATH_NAME_MS ? 1 : 1 - (after - T.DEATH_NAME_MS) / T.DEATH_FADE_MS;
    if (fade <= 0) return;
    const g = this.geo;
    c.save(); c.translate(g.cx, g.cy); c.scale(this.heartScale, this.heartScale); c.translate(-g.cx, -g.cy);
    NameFitter.draw(c, this.layout(s.name, s.font), C.css(C.alpha(T.DEAD_GREY, fade)));
    c.restore();
  }

  drawIcon(c, slot, img, active, t) {
    const r0 = this.iconRect(slot), ratio = img.width / img.height;
    let l = r0.left, tp = r0.top, rw = r0.w, rh = r0.h;
    if (ratio > 1) { rh = rw / ratio; tp = r0.cy - rh / 2; } else { rw = rh * ratio; l = r0.cx - rw / 2; }
    c.save();
    if (active) {
      const sc = T.ICON_ACTIVE_SCALE * (1 + 0.03 * Math.sin(t * 5));
      c.translate(r0.cx, r0.cy); c.scale(sc, sc); c.translate(-r0.cx, -r0.cy);
      blurred(c, q => { q.beginPath(); q.arc(r0.cx, r0.cy, rw * 0.48, 0, Math.PI * 2); q.fill(); }, C.css(C.alpha(0xFFFFF3B0, 0.85)), rw * 0.25 * sc);
    }
    c.drawImage(img, l, tp, rw, rh);
    c.restore();
  }

  /** قناع التوهج لكل درجة امتداد: حافة القلب مموّهة بدقة منخفضة. */
  glowMask(level) {
    if (this.glowMasks.has(level)) return this.glowMasks.get(level);
    const k = T.SUN_GLOW_MASK_SCALE, g = this.geo, f = level / (T.SUN_GLOW_LEVELS - 1);
    const blur = (T.SUN_GLOW_MIN_BLUR_DP + (T.SUN_GLOW_MAX_BLUR_DP - T.SUN_GLOW_MIN_BLUR_DP) * f) * this.dp;
    const m = blur * 2.2, left = g.left - m, top = g.top - m;
    const cv = canvas((g.right - g.left + m * 2) * k + 1, (g.bottom - g.top + m * 2) * k + 1), x = cv.getContext("2d");
    x.scale(k, k); x.translate(-left, -top);
    const hp = g.path();
    blurred(x, q => q.fill(hp), "#fff", blur * k);
    const r = { cv, left, top, scale: k }; this.glowMasks.set(level, r); return r;
  }
  tinted(mask, color) {
    const key = mask.cv.width + ":" + mask.cv.height + ":" + color;
    if (!mask.tint || mask.tintKey !== key) {
      const t = mask.tint || canvas(mask.cv.width, mask.cv.height), x = t.getContext("2d");
      x.globalCompositeOperation = "copy"; x.drawImage(mask.cv, 0, 0);
      x.globalCompositeOperation = "source-in"; x.fillStyle = color; x.fillRect(0, 0, t.width, t.height);
      mask.tint = t; mask.tintKey = key;
    }
    return mask.tint;
  }
  drawSunGlow(c, s, k) {
    const light = s.effects.LIGHT;
    if (!light.enabled || k <= 0) return;
    const color = C.css(C.mix(0xFFFFFFFF, T.SUN_GLOW_RED, light.size));
    const a = (T.SUN_GLOW_MIN_ALPHA + (T.SUN_GLOW_MAX_ALPHA - T.SUN_GLOW_MIN_ALPHA) * light.strength) * k;
    const g = this.glowMask(Math.round(light.strength * (T.SUN_GLOW_LEVELS - 1))), near = this.glowMask(0);
    const prev = c.globalAlpha;
    c.globalAlpha = clamp(a, 0, 1);
    c.drawImage(this.tinted(g, color), g.left, g.top, g.cv.width / g.scale, g.cv.height / g.scale);
    c.globalAlpha = clamp(a * 0.7, 0, 1);
    c.drawImage(this.tinted(near, color), near.left, near.top, near.cv.width / near.scale, near.cv.height / near.scale);
    c.globalAlpha = prev;
  }

  /** أثر القبلة: المقبولة حمراء تتلاشى بهدوء، والمرفوضة رمادية باهتة تختفي سريعًا. */
  drawLips(c, t) {
    this.lips = this.lips.filter(l => (t - l.t) * 1000 / (l.ok ? T.LIPS_OK_MS : T.LIPS_REJECT_MS) <= 1);
    for (const l of this.lips) {
      const u = (t - l.t) * 1000 / (l.ok ? T.LIPS_OK_MS : T.LIPS_REJECT_MS);
      const fade = u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4, pop = 0.92 + 0.08 * smooth(u * 5);
      const img = l.ok ? this.icons.lips : this.icons.lipsGrey;
      const ww = this.geo.heartWidth * this.heartScale * T.LIPS_WIDTH_OF_HEART * pop, hh = ww * img.height / img.width;
      c.globalAlpha = clamp((l.ok ? T.LIPS_OK_ALPHA : T.LIPS_REJECT_ALPHA) * fade, 0, 1);
      c.drawImage(img, l.x - ww / 2, l.y - hh / 2, ww, hh);
    }
    c.globalAlpha = 1;
  }

  // ───────── شاشة الكتابة ─────────
  drawMusicIcon(c, t) {
    const img = this.icons.music, mi = this.musicIcon;
    const ang = this.musicOn ? Math.sin(t * 4.2) * 9 : 0, hop = this.musicOn ? -Math.abs(Math.sin(t * 4.2)) * mi.h * 0.08 : 0;
    const sz = mi.h, ww = sz * img.width / img.height;
    c.save(); c.translate(mi.cx, mi.bottom + hop); c.rotate(ang * Math.PI / 180);
    c.globalAlpha = this.musicOn ? 1 : 120 / 255;
    c.drawImage(img, -ww / 2, -sz, ww, sz);
    c.restore(); c.globalAlpha = 1;
  }
  drawWriting(c, s, t) {
    const w = this.w, h = this.h;
    c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
    const fade = this.inkFadeStart < 0 ? 1 : 1 - clamp((t - this.inkFadeStart) * 1000 / T.INK_FADE_MS, 0, 1);
    c.lineWidth = T.INK_WIDTH_DP * this.dp; c.lineCap = c.lineJoin = "round"; c.strokeStyle = C.css(C.alpha(T.INK_COLOR, fade));
    const line = st => { c.beginPath(); c.moveTo(st[0], st[1]); for (let i = 2; i < st.length; i += 2) c.lineTo(st[i], st[i + 1]); if (st.length === 2) c.lineTo(st[0] + 0.01, st[1]); c.stroke(); };
    for (const st of this.strokes) line(st);
    if (this.current) line(this.current);

    if (this.loading) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 4);
      c.fillStyle = C.css(C.alpha(T.HEART_RED, 0.10 + 0.12 * pulse));
      c.fill(this.geo.path(0.12));
    }
    const nudge = (t - this.kbNudge) * 1000 / T.KB_ICON_NUDGE_MS;
    const ns = nudge >= 0 && nudge <= 1 ? 1 + 0.25 * Math.abs(Math.sin(nudge * 2 * Math.PI)) : 1;
    this.keyboard.drawIcon(c, this.kbIcon, ns);
    if (this.musicIconVisible(s)) this.drawMusicIcon(c, t);
    // ما يكتبه المستخدم بلوحة مفاتيح جهازه يظهر أعلى الشاشة، فوق اللوحة.
    if (this.typed) {
      let size = w * T.KB_TYPED_SIZE_FRACTION;
      const fam = Fonts.family(this.typed, 0);
      c.font = `${size}px ${fam}`; c.direction = Fonts.rtl(this.typed) ? "rtl" : "ltr"; c.textAlign = "center"; c.textBaseline = "alphabetic";
      const tw = c.measureText(this.typed).width;
      if (tw > w * 0.86) { size *= w * 0.86 / tw; c.font = `${size}px ${fam}`; }
      c.fillStyle = C.css(T.HEART_RED);
      c.fillText(this.typed, w / 2, h * 0.28);
    }
  }
}
