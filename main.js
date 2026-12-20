"use strict";
// المتحكم (نقل لـ Controller.kt) وتشغيل الصفحة (بديل MainActivity.kt).

const now = () => performance.now() / 1000;

/** إحصاء اختياري بلا أي بيانات شخصية: نوع الحدث فقط. يعمل حين يُضبط T.STATS_URL. */
function stat(e) { if (T.STATS_URL) try { fetch(T.STATS_URL + "?e=" + e, { method: "POST", mode: "no-cors", keepalive: true }).catch(() => {}); } catch (_) {} }

/** التعرف على الكتابة اليدوية بخدمة Google للكتابة (لا يوجد نموذج يعمل داخل المتصفح). */
const Recognizer = {
  URL: "https://inputtools.google.com/request?ime=handwriting&app=mobilesearch&cs=1&oe=UTF-8",
  async recognize(strokes, w, h) {
    const body = { options: "enable_pre_space", requests: [{ writing_guide: { writing_area_width: Math.round(w), writing_area_height: Math.round(h) },
      ink: strokes.filter(s => s.length).map(s => [s.map(p => Math.round(p[0])), s.map(p => Math.round(p[1])), s.map(p => Math.round(p[2]))]), language: "" }] };
    // الكتابة باليد بالعربية فقط حاليًا؛ بقية اللغات تُكتب بلوحة مفاتيح الجهاز.
    for (const lang of this.languages()) {
      body.requests[0].language = lang;
      const n = await this.ask(body);
      if (n) return n;
    }
    return null;
  },
  languages() { return ["ar"]; },
  deviceLanguages() {
    const out = [];
    for (const l of (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en"])) {
      let c = String(l).toLowerCase();
      c = c.startsWith("zh") ? (/(tw|hk|mo|hant)/.test(c) ? "zh_TW" : "zh") : c.split("-")[0];
      if (c && !out.includes(c)) out.push(c);
    }
    if (!out.length) out.push("en");
    return out.slice(0, 3);
  },
  async ask(body) {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(this.URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
      const j = await r.json();
      if (j[0] !== "SUCCESS") return null;
      for (const c of j[1][0][1] || []) { const n = AnyName.clean(c); if (n) return n; }
      return null;
    } catch (_) { return null; } finally { clearTimeout(to); }
  },
};

class Controller {
  constructor(app) {
    this.app = app; this.sound = app.sound; this.dp = app.dp;
    this.state = newState(); this.undo = new UndoStack(); this.scene = null;
    this.engine = new GestureEngine(this, this.dp, T.DEFAULT_FINGER_MM * 96 / 25.4 * this.dp);
    this.nextId = 1;
    this.inkPoints = []; this.lastInkUp = -1; this.recognizing = false; this.inkT0 = 0;
    this.lastTick = -1; this.lastSoundT = -1; this.pendingTap = -1; this.pendingKiss = -1; this.dragStart = null; this.saving = false;
  }
  onSize(w, h) {
    if (w <= 0 || h <= 0) return;
    const s = this.scene;
    if (s && s.w === w && s.h === h) return;
    const ns = this.app.makeScene(w, h);
    if (s) { ns.typed = s.typed; ns.keyboardOpen = s.keyboardOpen; ns.musicOn = s.musicOn; }
    this.scene = ns;
    const t = now();
    ns.sync(this.state, t); ns.setPulse(this.state.pulseLevel, t); ns.setRain(this.state.rain, t);
    this.engine.width = w; this.engine.height = h;
  }

  // ───────── الحالة ─────────
  set(n) {
    this.state = n;
    const t = now(), s = this.scene;
    if (s) { s.sync(n, t); s.setPulse(n.pulseLevel, t); s.setRain(n.rain, t); }
    this.sound.rain(T.RAIN_VOLUME[n.rain]);
  }
  commit(n) { if (same(n, this.state)) return; this.undo.record(this.state); this.set(n); }
  dead() { return this.scene && this.scene.deathStart >= 0; }
  resetToBlank() {
    this.undo.clear(); this.sound.stopAll();
    if (this.scene) this.scene.reset();
    this.inkPoints = []; this.lastInkUp = -1; this.recognizing = false; this.pendingTap = -1; this.pendingKiss = -1;
    this.set(newState());
  }

  // ───────── الإطار ─────────
  tick() {
    const t = now(), dt = this.lastTick < 0 ? 0 : t - this.lastTick;
    this.lastTick = t;
    this.engine.tick(t * 1000);
    const s = this.scene; if (!s) return;
    s.step(dt);
    if (this.lastSoundT < 0) this.lastSoundT = t;
    for (const e of s.soundEvents(this.lastSoundT, t)) this.sound.play(e);
    this.lastSoundT = t;
    if (this.state.screen === "WRITING" && !this.recognizing && this.lastInkUp > 0 && t - this.lastInkUp >= T.RECOGNITION_IDLE_MS / 1000) this.recognize();
    if (this.pendingTap > 0 && t - this.pendingTap > T.DOUBLE_TAP_MS / 1000) { this.pendingTap = -1; this.pulseUp(); }
    if (this.pendingKiss > 0 && t - this.pendingKiss > T.DOUBLE_KISS_WINDOW_MS / 1000) { this.pendingKiss = -1; this.saveJpeg(); }
    if (s.deathStart >= 0 && t - s.deathStart > (T.DEATH_FLATLINE_MS + T.DEATH_NAME_MS + T.DEATH_FADE_MS) / 1000) this.resetToBlank();
  }
  draw(c) { if (this.scene) this.scene.draw(c, this.state, now()); }

  // ───────── الكتابة ─────────
  screen() { return this.state.screen; }
  isWritingUi(x, y) {
    const s = this.scene; if (!s) return false;
    const pad = 10 * this.dp;
    if (inRect(s.kbIcon, x, y, pad)) return true;
    if (s.musicIconVisible(this.state) && inRect(s.musicIcon, x, y, pad)) return true;
    return false;
  }
  inkDown(x, y, t) {
    const s = this.scene; if (!s) return;

    if (s.inkFadeStart >= 0) { s.strokes = []; this.inkPoints = []; s.inkFadeStart = -1; }
    if (!this.inkPoints.length) this.inkT0 = t;
    this.lastInkUp = -1;
    s.current = [x, y];
    this.inkPoints.push([[x / this.dp, y / this.dp, t - this.inkT0]]);
  }
  inkMove(x, y, t) {
    const s = this.scene;
    if (s && s.current) s.current.push(x, y);
    const last = this.inkPoints[this.inkPoints.length - 1];
    if (last) last.push([x / this.dp, y / this.dp, t - this.inkT0]);
  }
  inkUp() {
    const s = this.scene; if (!s) return;
    if (s.current) s.strokes.push(s.current);
    s.current = null; this.lastInkUp = now();
  }
  inkCancel() { if (this.scene) this.scene.current = null; this.inkPoints.pop(); }

  async recognize() {
    this.lastInkUp = -1;
    if (!this.inkPoints.length) return;
    this.recognizing = true;
    const s = this.scene; if (s) s.loading = true;
    const name = await Recognizer.recognize(this.inkPoints, this.scene.w / this.dp, this.scene.h / this.dp);
    this.recognizing = false;
    if (this.scene) this.scene.loading = false;
    if (this.state.screen !== "WRITING") return;
    if (this.lastInkUp > 0 || (this.scene && this.scene.current)) return; // كتب المزيد أثناء الانتظار: يُعاد التعرف
    if (name) this.accept(name); else this.rejectInk();
  }
  rejectInk() { const s = this.scene; if (!s) return; s.inkFadeStart = now(); s.kbNudge = now(); this.inkPoints = []; }
  async accept(name) {
    const s = this.scene; if (!s) return;
    s.loading = true;
    await Fonts.ready(name, this.state.font);
    s.loading = false;
    if (this.state.screen !== "WRITING") return;
    this.undo.record(this.state);
    s.strokes = []; s.current = null; this.inkPoints = []; s.inkFadeStart = -1;
    s.keyboardOpen = false; s.typed = ""; s.transitionStart = now();
    this.set(copy(this.state, { screen: Navigation.onNameRecognized(this.state.screen), name }));
    stat("name");
  }
  press(x, y) { const s = this.scene; if (s) s.pressedKey = this.state.screen === "WRITING" && s.keyboardOpen ? s.keyboard.hit(x, y) : null; }

  // ───────── النقر ─────────
  tap(x, y) {
    const s = this.scene; if (!s) return;
    s.pressedKey = null;
    if (this.dead()) return;
    const t = now(), st = this.state;
    switch (st.screen) {
      case "WRITING": {
        const pad = 10 * this.dp;
        if (s.musicIconVisible(st) && inRect(s.musicIcon, x, y, pad)) { s.musicOn = !s.musicOn; this.sound.music(s.musicOn ? T.MUSIC_VOLUME : 0); }
        else if (inRect(s.kbIcon, x, y, pad)) this.app.openKeyboard();
        break;
      }
      case "PANEL_COLOR": {
        const c = s.rainbowColor(x, y);
        if (c !== null) this.commit(copy(st, { nameColor: c })); else if (s.onHeart(x, y)) this.back();
        break;
      }
      case "PANEL_EFFECTS": {
        const slot = s.iconAt(x, y, ["SUN", "GIFT", "TONE", "EMBOSS"]);
        if (slot) this.toggleEffect({ SUN: "LIGHT", GIFT: "DEPTH", TONE: "HEART_TONE", EMBOSS: "EMBOSS" }[slot]);
        else if (s.onHeart(x, y)) this.back();
        break;
      }
      case "PANEL_MOTION":
        // في صفحة النبض: النقر على القلب ينبضه، والنقر خارجه يعيد للصفحة السابقة.
        if (!s.onHeart(x, y)) { this.pendingTap = -1; this.back(); return; }
        if (this.pendingTap > 0 && t - this.pendingTap <= T.DOUBLE_TAP_MS / 1000) { this.pendingTap = -1; this.commit(copy(st, { pulseLevel: Pulse.down(st.pulseLevel) })); }
        else this.pendingTap = t;
        break;
      case "PANEL_BACKGROUND":
        switch (s.iconAt(x, y, ["BUTTERFLY", "FLOWER", "WIND", "RAIN"])) {
          case "BUTTERFLY": this.addButterfly(t); break;
          case "FLOWER": this.addFlower(); break;
          case "WIND": this.gust(t); break;
          case "RAIN": if (st.rain < 3) this.commit(copy(st, { rain: st.rain + 1 })); else s.flashes.push(t); break;
          default: if (s.onHeart(x, y)) this.back();
        }
        break;
    }
  }
  back() { this.set(copy(this.state, { screen: Navigation.next(this.state.screen, "TAP_NAME"), activeEffect: null })); }
  pulseUp() {
    const s = this.scene; if (!s) return;
    const next = Pulse.up(this.state.pulseLevel);
    if (next !== null) { this.commit(copy(this.state, { pulseLevel: next })); return; }
    // الضغطة الخامسة: توقف القلب (القسم 9).
    s.deathStart = now(); s.gusts = [];
    this.sound.stopAll(); s.musicOn = false;
    s.setRain(0, now()); this.undo.clear();
    this.app.haptic();
  }
  toggleEffect(k) {
    const st = this.state, v = st.effects[k];
    this.commit(st.activeEffect === k ? copy(withEffect(st, k, copy(v, { enabled: false })), { activeEffect: null })
      : copy(withEffect(st, k, copy(v, { enabled: true })), { activeEffect: k }));
  }
  addFlower() {
    const st = this.state; if (st.flowers.length >= T.FLOWER_SLOTS || !this.scene) return;
    const used = new Set(st.flowers.map(f => f.slot)), slot = this.scene.flowerOrder().find(i => !used.has(i));
    this.commit(copy(st, { flowers: st.flowers.concat([{ slot, id: this.nextId++ }]) }));
  }
  addButterfly(t) {
    const st = this.state, n = Butterflies.next(st);
    if (n.kind === "stay") this.commit(copy(st, { butterflies: st.butterflies.concat([{ id: this.nextId++, perch: n.perch, slot: n.slot }]) }));
    else if (n.kind === "cross" && this.scene) {
      const k = st.crossings;
      this.scene.crossings.push({ start: t, dir: k % 2 === 0 ? -1 : 1, y: 0.18 + 0.12 * (k % 3), seed: this.nextId++ });
      this.commit(copy(st, { crossings: k + 1 }));
    }
  }
  gust(t) {
    const s = this.scene; if (!s) return;
    s.gustCount++;
    s.gusts.push({ start: t, dir: s.gustCount % 2 === 1 ? 1 : -1, duration: windDurationMs(s.gustCount) / 1000, release: 1.2 });
    s.gusts = s.gusts.filter(g => t - g.start <= 12);
  }

  // ───────── الضغطة المطولة ─────────
  hold(x, y) {
    const s = this.scene; if (!s) return;
    s.pressedKey = null;
    if (this.dead()) return;
    const t = now(), st = this.state;
    if (st.screen === "PANEL_MOTION") { if (s.onHeart(x, y)) { this.pendingTap = -1; this.commit(copy(st, { pulseLevel: Pulse.calm(st.pulseLevel) })); } }
    else if (st.screen === "PANEL_BACKGROUND") {
      const slot = s.iconAt(x, y, ["WIND", "RAIN"]);
      if (slot === "WIND") { for (const g of s.gusts) { const u = t - g.start; if (u < g.duration + g.release) { g.duration = Math.max(0, u); g.release = 0.5; } } }
      else if (slot === "RAIN") { if (st.rain > 0) this.commit(copy(st, { rain: st.rain - 1 })); }
      else {
        const f = s.flowerAt(x, y, st, t);
        if (f) this.commit(copy(st, { flowers: st.flowers.filter(o => o !== f), butterflies: st.butterflies.filter(b => !(b.perch === "FLOWER" && b.slot === f.slot)) }));
      }
    }
  }

  // ───────── سحب التأثير ─────────
  canDrag(x, y) { return this.state.screen === "PANEL_EFFECTS" && this.state.activeEffect && !this.scene.iconAt(x, y, ["SUN", "GIFT", "TONE", "EMBOSS"]); }
  drag(dx, dy, w, h) {
    const k = this.state.activeEffect; if (!k) return;
    if (!this.dragStart) this.dragStart = this.state;
    const v = this.state.effects[k], up = k === "LIGHT" ? -1 : 1;
    this.set(withEffect(this.state, k, copy(v, {
      strength: clamp(v.strength - up * dy / (h * T.DRAG_FULL_FRACTION), 0, 1),
      size: clamp(v.size + dx / (w * T.DRAG_FULL_FRACTION), 0, 1),
    })));
  }
  dragEnd() { const st = this.dragStart; if (!st) return; this.dragStart = null; if (!same(st, this.state)) this.undo.record(st); }

  // ───────── الإيماءات العامة ─────────
  swipe(g) {
    if (this.dead() || this.state.screen !== "HEART_MAIN") return;
    const next = Navigation.next(this.state.screen, g);
    let n = copy(this.state, { screen: next });
    if (next === "PANEL_BACKGROUND" && !this.state.sky) { n = copy(n, { sky: true }); this.scene.skyStart = now(); }
    this.set(n);
  }
  multiTap(fingers) {
    if (this.dead() || this.state.screen === "WRITING") return;
    const restored = fingers === 2 ? this.undo.undo(this.state) : this.undo.redo(this.state);
    if (!restored) return;
    this.scene.bounce = now();
    if (restored.screen === "WRITING") { const s = this.scene; s.strokes = []; s.current = null; s.inkFadeStart = -1; this.set(restored); return; }
    this.set(copy(restored, { sky: restored.sky || this.state.sky }));
  }
  async onShake() {
    if (this.dead() || this.state.screen === "WRITING" || this.shaking) return;
    const n = Math.max(1, Fonts.list(this.state.name).length), font = (this.state.font + 1) % n;
    this.shaking = true;
    await Fonts.ready(this.state.name, font);
    this.shaking = false;
    if (this.dead() || this.state.screen === "WRITING") return;
    this.commit(copy(this.state, { font }));
    this.scene.bounce = now();
  }

  // ───────── القبلة والحفظ ─────────
  kiss(x, y, long, strong) {
    const s = this.scene; if (!s || this.dead() || this.state.screen === "WRITING") return;
    const t = now();
    // تُقبل القبلة على القلب في الشاشة الرئيسية فقط؛ غير ذلك أثر رمادي يختفي ولا يُحتسب.
    const ok = strong && this.state.screen === "HEART_MAIN" && s.onHeart(x, y) && !this.saving;
    s.lips.push({ x, y, t, ok });
    if (!ok) return;
    s.kick = t; this.app.haptic();
    if (long) { this.pendingKiss = -1; this.saveMp4(); return; }
    if (this.pendingKiss > 0 && t - this.pendingKiss <= T.DOUBLE_KISS_WINDOW_MS / 1000) { this.pendingKiss = -1; this.saveGif(); }
    else this.pendingKiss = t;
  }
  exportScene() { const s = this.scene; if (!s) return null; const e = this.app.makeScene(s.w, s.h); e.copyTimeline(s); return e; }
  drawExport(es, ctx, cw, ch, snap, t) {
    ctx.setTransform(cw / es.w, 0, 0, ch / es.h, 0, 0); es.draw(ctx, snap, t, true); ctx.setTransform(1, 0, 0, 1, 0, 0);
    // شعار التطبيق في الزاوية السفلى من كل ما يُحفظ.
    const logo = this.app.icons.logo, lw = cw * T.LOGO_WIDTH_FRACTION, lh = lw * logo.height / logo.width, m = cw * T.LOGO_MARGIN_FRACTION;
    ctx.globalAlpha = T.LOGO_ALPHA; ctx.drawImage(logo, cw - m - lw, ch - m - lh, lw, lh); ctx.globalAlpha = 1;
  }
  exportSize(maxW, w, h, align = 2) { const k = Math.min(1, maxW / w); return [Math.floor(Math.round(w * k) / align) * align, Math.floor(Math.round(h * k) / align) * align]; }
  done(ok, kind) { if (!ok) return; if (this.scene) this.scene.savedAt = now(); stat(kind); }
  async background(job) { this.saving = true; try { await job(); } catch (e) { console.error(e); } finally { this.saving = false; } }

  saveJpeg() {
    const es = this.exportScene(); if (!es) return;
    const snap = copy(this.state, { activeEffect: null }), t = now();
    this.background(async () => {
      const cv = canvas(es.w, es.h), x = cv.getContext("2d");
      this.drawExport(es, x, cv.width, cv.height, snap, t);
      const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", T.JPEG_QUALITY));
      this.done(blob && deliver(blob, "jpg"), "jpg");
    });
  }
  saveGif() {
    const es = this.exportScene(); if (!es) return;
    const snap = copy(this.state, { activeEffect: null }), t0 = now();
    // المدة مضاعف كامل لدورة النبض، فيعود القلب في آخر إطار إلى حاله في أوله.
    const beat = snap.pulseLevel > 0 ? 60 / Pulse.bpm(snap.pulseLevel) : T.GIF_STILL_SECONDS;
    const seconds = Math.ceil(T.GIF_MIN_SECONDS / beat) * beat, count = Math.round(seconds * T.GIF_FPS);
    const dur = count / T.GIF_FPS, fade = T.GIF_LOOP_FADE_SECONDS;
    const [ew, eh] = this.exportSize(T.GIF_MAX_WIDTH, es.w, es.h);
    this.background(async () => {
      const cv = canvas(ew, eh), x = cv.getContext("2d", { willReadFrequently: true }), tmp = canvas(ew, eh), tx = tmp.getContext("2d");
      // المطر والفراشات لا تتكرر وحدها: آخر الصورة يذوب تدريجيًا في الإطار الأول.
      const frame = i => {
        const u = i / T.GIF_FPS, tb = t0 + fade + u;
        this.drawExport(es, x, ew, eh, snap, tb);
        const wgt = (u - (dur - fade)) / fade;
        if (wgt > 0) { tx.clearRect(0, 0, ew, eh); this.drawExport(es, tx, ew, eh, snap, tb - dur); x.globalAlpha = clamp(wgt, 0, 1); x.drawImage(tmp, 0, 0); x.globalAlpha = 1; }
        return x.getImageData(0, 0, ew, eh).data;
      };
      const enc = new GifEncoder(ew, eh);
      for (let i = 0; i < count; i += 2) { enc.sample(frame(i)); await nextFrame(); }
      enc.buildPalette(); await nextFrame();
      const delay = Math.round(100 / T.GIF_FPS);
      for (let i = 0; i < count; i++) { enc.addFrame(frame(i), delay); await nextFrame(); }
      this.done(deliver(enc.finish(), "gif"), "gif");
    });
  }
  saveMp4() {
    const s = this.scene, es = this.exportScene(); if (!es) return;
    const type = videoType(); if (!type) { this.saveGif(); return; }
    const snap = copy(this.state, { activeEffect: null }), t0 = now(), sec = T.VIDEO_SECONDS;
    const events = s.soundEvents(t0 - 0.001, t0 + sec).map(e => Object.assign({}, e, { t: e.t - t0 }));
    const rainVol = T.RAIN_VOLUME[snap.rain], musicVol = s.musicOn ? T.MUSIC_VOLUME : 0, musicFrom = this.sound.musicPos();
    const [ew, eh] = this.exportSize(T.VIDEO_WIDTH, es.w, es.h, T.VIDEO_ALIGN);
    this.background(async () => {
      const audio = await this.sound.offline(events, rainVol, sec, musicVol, musicFrom).catch(() => null);
      const cv = canvas(ew, eh), x = cv.getContext("2d");
      this.drawExport(es, x, ew, eh, snap, t0);
      const stream = cv.captureStream(T.VIDEO_FPS);
      const ac = this.sound.ctx;
      let src = null;
      if (audio && ac && ac.createMediaStreamDestination && ac.state === "running") {
        const dest = ac.createMediaStreamDestination();
        src = ac.createBufferSource(); src.buffer = audio; src.connect(dest);
        for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr);
      }
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: T.VIDEO_BITRATE, audioBitsPerSecond: 192000 });
      const parts = []; rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
      const stopped = new Promise(r => rec.onstop = r);
      rec.start(1000);
      const start = performance.now();
      if (src) src.start();
      await new Promise(res => {
        const loop = () => {
          const el = (performance.now() - start) / 1000;
          this.drawExport(es, x, ew, eh, snap, t0 + Math.min(el, sec));
          if (el >= sec) { res(); return; }
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });
      rec.stop(); await stopped;
      for (const tr of stream.getTracks()) tr.stop();
      const blob = new Blob(parts, { type: type.split(";")[0] });
      this.done(blob.size > 0 && deliver(blob, type.startsWith("video/mp4") ? "mp4" : "webm"), "video");
    });
  }
}

// ───────── تشغيل الصفحة ─────────
const ICON_FILES = { sun: "icon_sun", gift: "icon_gift", heart: "icon_heart", heartArrow: "icon_heart_arrow", butterflyRed: "icon_butterfly_red", butterflyPink: "icon_butterfly_pink",
  logo: "logo", flower: "icon_flower", rose: "icon_rose", wind: "icon_wind", rain: "icon_rain", drop: "icon_drop", rainbow: "icon_rainbow", meadow: "bg_meadow", music: "icon_music", lips: "icon_lips" };

function loadImage(src) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }); }

class App {
  constructor() {
    this.cv = document.getElementById("c"); this.ctx = this.cv.getContext("2d");
    this.dp = window.devicePixelRatio || 1;
    this.sound = new Sound();
  }
  async start() {
    const fonts = [];
    const fontJobs = Array.from({ length: T.FONT_COUNT }, async (_, i) => {
      const fam = "q" + i; fonts[i] = fam;
      try { const f = new FontFace(fam, `url(fonts/f${i}.ttf)`); await f.load(); document.fonts.add(f); } catch (_) {}
    });
    const icons = {};
    const imgJobs = Object.entries(ICON_FILES).map(async ([k, f]) => { icons[k] = await loadImage(`img/${f}.${k === "logo" ? "png" : "webp"}`); });
    await Promise.all([...fontJobs, ...imgJobs, this.sound.load()]);
    const rc = canvas(icons.rainbow.width, icons.rainbow.height), rx = rc.getContext("2d", { willReadFrequently: true });
    rx.drawImage(icons.rainbow, 0, 0); icons.rainbowPixels = rx.getImageData(0, 0, rc.width, rc.height);
    icons.lipsGrey = greyCopy(icons.lips);
    this.fonts = fonts; this.icons = icons; Fonts.arabic = fonts;
    this.ctl = new Controller(this);
    this.ctl.engine.attach(this.cv, (x, y) => [x * this.dp, y * this.dp]);
    this.listen(); this.setupInput();
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
    this.resize();
    stat("open");
    const frame = () => { this.resize(); this.ctl.tick(); this.ctl.draw(this.ctx); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  }
  makeScene(w, h) { return new Scene(w, h, this.dp, this.fonts, this.icons); }
  resize() {
    const dp = window.devicePixelRatio || 1;
    const w = Math.round(window.innerWidth * dp), h = Math.round(window.innerHeight * dp);
    if (this.cv.width === w && this.cv.height === h && dp === this.dp) return;
    if (document.activeElement === this.input) return; // لوحة مفاتيح الجهاز مفتوحة: لا يتغير المشهد
    this.dp = dp; this.ctl.dp = dp; this.ctl.engine.dp = dp;
    this.cv.width = w; this.cv.height = h;
    this.ctl.onSize(w, h);
  }
  /** لوحة مفاتيح الجهاز بلغة المستخدم: ما يُكتب بها يذهب إلى القلب مباشرة دون التعرف على الخط. */
  setupInput() {
    const i = this.input = document.getElementById("kb");
    const scene = () => this.ctl.scene;
    const submit = () => {
      const s = scene(), typed = s ? s.typed : "";
      i.value = ""; if (s) s.typed = "";
      if (!typed.trim()) return;
      const n = AnyName.clean(typed);
      if (n && this.ctl.state.screen === "WRITING") this.ctl.accept(n); else if (s) s.kbNudge = now();
    };
    i.addEventListener("input", () => { const s = scene(); if (s) s.typed = Array.from(i.value).slice(0, 24).join(""); });
    i.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); i.blur(); } });
    i.addEventListener("blur", submit);
  }
  openKeyboard() {
    const s = this.ctl.scene; if (s) { s.strokes = []; s.current = null; this.ctl.inkPoints = []; s.inkFadeStart = -1; }
    this.input.value = ""; this.input.focus();
  }
  haptic() { try { navigator.vibrate && navigator.vibrate(30); } catch (_) {} }
  listen() {
    const first = () => { this.sound.unlock(); this.keepAwake(); };
    this.cv.addEventListener("pointerdown", first);
    this.cv.addEventListener("pointerup", () => this.askMotion());
    document.addEventListener("visibilitychange", () => {
      // مثل التطبيق: الخروج من الصفحة يعيدها صفحة بيضاء.
      if (document.hidden) { if (!this.ctl.saving) this.ctl.resetToBlank(); this.sound.suspend(); }
      else this.keepAwake();
    });
    let lastShake = 0;
    window.addEventListener("devicemotion", e => {
      const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
      const g = Math.hypot(a.x, a.y, a.z) / 9.80665, t = performance.now();
      if (g > T.SHAKE_THRESHOLD_G && t - lastShake > T.SHAKE_COOLDOWN_MS) { lastShake = t; this.ctl.onShake(); }
    });
  }
  /** آيفون يطلب إذنًا لحساس الحركة (للهز)، ولا يُطلب إلا بعد ظهور القلب وبلمسة من المستخدم. */
  askMotion() {
    if (this.motionAsked || this.ctl.state.screen === "WRITING") return;
    this.motionAsked = true;
    const D = window.DeviceMotionEvent;
    if (D && typeof D.requestPermission === "function") D.requestPermission().catch(() => {});
  }
  async keepAwake() {
    try { if (navigator.wakeLock && !document.hidden && (!this.lock || this.lock.released)) this.lock = await navigator.wakeLock.request("screen"); } catch (_) {}
  }
}

window.__app = new App(); window.__app.start().then(() => { window.__ctl = window.__app.ctl; });
