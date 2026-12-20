"use strict";
// الإيماءات: نقل لـ Gestures.kt فوق أحداث المؤشر في المتصفح.
// أحداث المؤشر المتعددة تُجمع لتشبه MotionEvent: المؤشر الأساسي أقدم إصبع باقٍ.
// عرض البقعة (width/height) بالبكسل CSS يُحوّل إلى بكسل الشاشة. بعض الأجهزة لا تعطي حجمًا (0 أو 1):
// هناك تُعرف القبلة بنقطتين فأكثر تلمسان معًا وتثبتان (تجارب المالك على S26).

class GestureEngine {
  constructor(l, dp, defaultFingerPx) {
    this.l = l; this.dp = dp;
    this.width = 1; this.height = 1;
    this.fingerSize = defaultFingerPx; this.fingerSamples = 0;
    this.sizeSeen = 0;            // أكبر عرض بقعة رآه المتصفح (CSS): ≤ 1 يعني جهازًا بلا أحجام.
    this.mode = "NONE";
    this.ptrs = new Map();
    this.touching = false; this.lastTouchEnd = 0;
  }
  get sizeless() { return this.sizeSeen <= 1; }

  major(e) { const m = Math.max(e.width || 0, e.height || 0); if (e.pointerType !== "mouse") this.sizeSeen = Math.max(this.sizeSeen, m); return m * this.dp; }
  primary() { let p = null; for (const v of this.ptrs.values()) if (!p || v.order < p.order) p = v; return p; }

  attach(el, toPx) {
    this.toPx = toPx;
    const opt = { passive: false };
    el.addEventListener("pointerdown", e => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (_) {} this.down(e); }, opt);
    el.addEventListener("pointermove", e => { e.preventDefault(); this.move(e); }, opt);
    el.addEventListener("pointerup", e => { e.preventDefault(); this.up(e, false); }, opt);
    el.addEventListener("pointercancel", e => { this.up(e, true); }, opt);
    el.addEventListener("contextmenu", e => e.preventDefault());
  }

  down(e) {
    const [x, y] = this.toPx(e.clientX, e.clientY), t = e.timeStamp, m = this.major(e);
    const first = this.ptrs.size === 0;
    this.ptrs.set(e.pointerId, { x, y, order: t, t0: t, mouse: e.pointerType === "mouse" });
    this.lastEventTime = t;
    if (first) {
      this.touching = true;
      const screen = this.l.screen();
      this.mode = screen === "WRITING" && !this.l.isWritingUi(x, y) ? "INK" : "UNDECIDED";
      this.downTime = t; this.maxPointers = 1; this.together = 1; this.cancelled = false;
      this.mouse = e.pointerType === "mouse";
      this.startX = x; this.startY = y; this.lastX = x; this.lastY = y;
      this.maxMove = 0; this.held = false; this.kissFired = false;
      this.kissMajor = 0; this.kissX = x; this.kissY = y;
      this.sample(x, y, m);
      if (this.mode === "INK") this.l.inkDown(x, y, t); else this.l.press(x, y);
    } else {
      this.maxPointers = Math.max(this.maxPointers, this.ptrs.size);
      if (t - this.downTime <= T.KISS_NOSIZE_TOGETHER_MS) this.together = Math.max(this.together, this.ptrs.size);
      if (this.mode === "INK") { this.l.inkCancel(); this.mode = "UNDECIDED"; }
      this.sample(x, y, m);
    }
  }

  move(e) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    const [x, y] = this.toPx(e.clientX, e.clientY), t = e.timeStamp;
    const hist = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    p.x = x; p.y = y;
    this.lastEventTime = t;
    this.sample(x, y, this.major(e));
    if (this.kissFired || this.cancelled) return;
    if (p !== this.primary()) return;
    this.maxMove = Math.max(this.maxMove, Math.hypot(x - this.startX, y - this.startY));
    const dx = x - this.lastX, dy = y - this.lastY;
    const n = this.ptrs.size;
    if (this.mode === "INK") {
      if (n === 1) {
        for (const h of hist) { const [hx, hy] = this.toPx(h.clientX, h.clientY); this.l.inkMove(hx, hy, h.timeStamp); }
        if (!hist.length) this.l.inkMove(x, y, t);
        this.recordFinger(this.major(e));
      }
    } else if (this.mode === "UNDECIDED") {
      const limit = this.bigBlob() ? this.width * T.KISS_MAX_MOVE_FRACTION : T.TAP_SLOP_DP * this.dp;
      if (n === 1 && !this.held && this.maxMove > limit)
        this.mode = this.l.screen() === "PANEL_EFFECTS" && this.l.canDrag(this.startX, this.startY) ? "DRAG" : "SWIPE";
    } else if (this.mode === "DRAG") { if (n === 1) this.l.drag(dx, dy, this.width, this.height); }
    this.lastX = x; this.lastY = y;
  }

  up(e, cancel) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    const [x, y] = cancel ? [p.x, p.y] : this.toPx(e.clientX, e.clientY);
    this.ptrs.delete(e.pointerId);
    if (cancel) this.cancelled = true;
    const t = e.timeStamp;
    if (this.ptrs.size > 0) {
      const q = this.primary();
      if (q) { this.lastX = q.x; this.lastY = q.y; }
      return;
    }
    this.touching = false; this.lastTouchEnd = t; this.lastEventTime = t;
    if (this.cancelled) this.onCancel(t); else this.finish(x, y, t, this.l.screen(), e);
  }

  onCancel(t) {
    // بعض الأجهزة تلغي اللمسة الكبيرة الثابتة على أنها كف: نعدّها قبلة.
    const dur = t - this.downTime, screen = this.l.screen();
    const asKiss = this.mode === "UNDECIDED" && screen !== "WRITING" && !this.kissFired && this.isKissShape(true, dur);
    if (asKiss) { this.kissFired = true; this.l.kiss(this.kissX, this.kissY, dur >= T.KISS_LONG_MS, this.isStrongKiss(true)); }
    if (this.mode === "INK") this.l.inkCancel();
    if (this.mode === "DRAG") this.l.dragEnd();
    this.mode = "NONE";
  }

  /** كل إطار: الضغطة المطولة والقبلة المطولة. */
  tick(now) {
    if (this.mode === "NONE" || this.mode === "INK" || this.kissFired || this.cancelled) return;
    const dur = now - this.downTime;
    if (this.mode === "UNDECIDED" && dur >= T.KISS_LONG_MS && this.isKissShape(false, dur)) {
      this.kissFired = true;
      this.l.kiss(this.kissX, this.kissY, true, this.isStrongKiss(false));
      return;
    }
    if (this.mode === "UNDECIDED" && !this.held && this.maxPointers === 1 && this.maxMove <= T.TAP_SLOP_DP * this.dp && dur >= T.LONG_PRESS_MS) {
      if (this.kissMajor < this.fingerSize * T.KISS_SINGLE_FINGER_RATIO) { this.held = true; this.l.hold(this.startX, this.startY); }
    }
  }

  finish(x, y, t, screen, e) {
    const duration = t - this.downTime, prev = this.mode;
    this.mode = "NONE";
    if (this.kissFired) return;
    if (prev === "INK") { this.l.inkUp(t); return; }
    if (prev === "DRAG") { this.l.dragEnd(); return; }
    const isTap = this.maxMove <= T.TAP_SLOP_DP * this.dp;
    if (screen !== "WRITING" && duration >= T.KISS_MIN_MS && this.isKissShape(false, duration)) {
      this.l.kiss(this.kissX, this.kissY, duration >= T.KISS_LONG_MS, this.isStrongKiss(false)); return;
    }
    if (this.held) return;
    if (isTap && duration <= T.TAP_MAX_MS * (this.maxPointers > 1 ? 1.6 : 1)) {
      if (this.maxPointers === 1) { this.recordFinger(this.major(e)); this.l.tap(x, y); }
      else if (this.maxPointers === 2) this.l.multiTap(2);
      else if (this.maxPointers === 3) this.l.multiTap(3);
      return;
    }
    if (prev === "SWIPE" && this.maxPointers === 1) {
      const dx = x - this.startX, dy = y - this.startY, horizontal = Math.abs(dx) > Math.abs(dy);
      const dist = horizontal ? Math.abs(dx) : Math.abs(dy);
      const limit = (horizontal ? this.width : this.height) * T.SWIPE_MIN_FRACTION;
      const v = dist / Math.max(0.001, duration / 1000);
      if (dist >= limit && v >= T.SWIPE_MIN_VELOCITY_PX_PER_S * this.dp / 2.625)
        this.l.swipe(horizontal ? (dx > 0 ? "SWIPE_RIGHT" : "SWIPE_LEFT") : (dy > 0 ? "SWIPE_DOWN" : "SWIPE_UP"));
    }
  }

  /**
   * شكل الشفتين (القسم 11.1). على الويب (تجارب المالك على A71 وS26):
   * - أجهزة تعطي الحجم: الشفتان 2–4 نقاط أكبرها أعرض من الإصبع، أو نقطة واحدة كبيرة جدًا ثابتة.
   * - أجهزة بلا حجم: نقطتان فأكثر تلمسان معًا وتثبتان مدة أطول من نقرة التراجع.
   */
  isKissShape(cancelled, dur) {
    if (this.mouse || dur < T.KISS_MIN_MS) return false;
    if (this.maxPointers > T.KISS_MAX_POINTERS) return false;
    const moveMulti = this.width * T.KISS_MAX_MOVE_FRACTION;
    if (this.sizeless) {
      if (this.together >= 2) return dur >= T.KISS_NOSIZE_MIN_MS && this.maxMove <= moveMulti;
      return cancelled && dur >= 250;
    }
    const ratio = this.kissMajor / Math.max(0.5, this.fingerSize);
    if (ratio > T.KISS_MAX_FINGER_RATIO) return false;
    if (cancelled || this.maxPointers >= 2) return ratio >= T.KISS_MULTI_FINGER_RATIO && this.maxMove <= moveMulti;
    return ratio >= T.KISS_SINGLE_FINGER_RATIO && dur >= 250 && this.maxMove <= this.fingerSize * 6;
  }
  isStrongKiss(cancelled) {
    if (this.sizeless) return true;
    if (!cancelled && this.maxPointers < 2) return true;
    return this.kissMajor / Math.max(0.5, this.fingerSize) >= T.KISS_ACCEPT_RATIO;
  }
  bigBlob() { return !this.sizeless && this.kissMajor >= this.fingerSize * T.KISS_MULTI_FINGER_RATIO; }

  sample(x, y, m) { if (m > this.kissMajor) { this.kissMajor = m; this.kissX = x; this.kissY = y; } }

  recordFinger(major) {
    if (major <= 0 || this.sizeless) return;
    if (major > this.fingerSize * 3 && this.fingerSamples > 5) return;
    this.fingerSamples++;
    const k = this.fingerSamples < 20 ? 1 / this.fingerSamples : 0.05;
    this.fingerSize += (major - this.fingerSize) * k;
  }
}
