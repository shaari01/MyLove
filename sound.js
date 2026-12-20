"use strict";
// الأصوات (القسم 12): نقل لـ Sound.kt على WebAudio. المطر والموسيقى حلقتان بحجم يتدرج،
// والمؤثرات أصوات منفردة، وكلها تمر بـ tanh كما في الخلاط الأصلي.

const SFX_FILES = { beat: "snd/beat.mp3", monitor: "snd/monitor.mp3", flatline: "snd/flatline.mp3", thunder: "snd/thunder.mp3", rain: "snd/rain.wav", music: "snd/music.mp3" };

function tanhCurve() { const n = 4096, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 8 - 4; c[i] = Math.tanh(x); } return c; }

class Sound {
  constructor() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = AC ? new AC() : null;
    this.buffers = {}; this.voices = new Set();
    this.rainTarget = 0; this.musicTarget = 0; this.musicSrc = null;
    if (!this.ctx) return;
    const c = this.ctx;
    // المدخل يُصغَّر 4× لأن المنحنى يغطي ±4: الناتج tanh(x) تمامًا.
    this.input = c.createGain(); this.input.gain.value = 0.25;
    this.shaper = c.createWaveShaper(); this.shaper.curve = tanhCurve(); this.shaper.oversample = "none";
    this.out = c.createGain();
    this.input.connect(this.shaper); this.shaper.connect(this.out); this.out.connect(c.destination);
    this.pre = c.createGain(); this.pre.connect(this.input); // مجموع الأصوات قبل القص
    this.rainGain = c.createGain(); this.rainGain.gain.value = 0; this.rainGain.connect(this.pre);
    this.musicGain = c.createGain(); this.musicGain.gain.value = 0; this.musicGain.connect(this.pre);
  }
  async load() {
    if (!this.ctx) return;
    await Promise.all(Object.entries(SFX_FILES).map(async ([k, url]) => {
      try { const b = await (await fetch(url)).arrayBuffer(); this.buffers[k] = await new Promise((ok, no) => this.ctx.decodeAudioData(b, ok, no)); } catch (_) {}
    }));
    if (this.buffers.rain) {
      const s = this.ctx.createBufferSource(); s.buffer = this.buffers.rain; s.loop = true; s.connect(this.rainGain); s.start();
    }
  }
  unlock() { if (this.ctx && this.ctx.state !== "running") this.ctx.resume().catch(() => {}); }
  suspend() { if (this.ctx) this.ctx.suspend().catch(() => {}); }

  /** يحوّل زمن المشهد (ثوانٍ performance) إلى زمن الصوت. */
  at(t) { return Math.max(this.ctx.currentTime, this.ctx.currentTime + (t - performance.now() / 1000)); }
  play(e) {
    const b = this.buffers[e.sfx];
    if (!this.ctx || !b || this.ctx.state !== "running") return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = b; g.gain.value = e.volume; s.connect(g); g.connect(this.pre);
    s.start(this.at(e.t));
    this.voices.add(s); s.onended = () => this.voices.delete(s);
  }
  ramp(param, from, to, perUnit) {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now); param.setValueAtTime(from, now);
    param.linearRampToValueAtTime(to, now + Math.abs(to - from) * perUnit + 0.001);
  }
  rain(v) {
    if (!this.ctx || v === this.rainTarget) return;
    this.ramp(this.rainGain.gain, this.rainGain.gain.value, v, 0.6); this.rainTarget = v;
  }
  music(v) {
    if (!this.ctx || v === this.musicTarget) return;
    this.musicTarget = v;
    const fade = T.MUSIC_FADE_MS / 1000;
    if (v > 0 && !this.musicSrc && this.buffers.music) {
      const s = this.ctx.createBufferSource(); s.buffer = this.buffers.music; s.loop = true; s.connect(this.musicGain); s.start();
      this.musicSrc = s; this.musicStart = this.ctx.currentTime;
    }
    this.ramp(this.musicGain.gain, this.musicGain.gain.value, v, fade);
    if (v === 0 && this.musicSrc) {
      const s = this.musicSrc; this.musicSrc = null;
      try { s.stop(this.ctx.currentTime + Math.abs(this.musicGain.gain.value) * fade + 0.05); } catch (_) {}
    }
  }
  /** يوقف المؤثرات والمطر والموسيقى فورًا. */
  stopAll() {
    if (!this.ctx) return;
    for (const s of this.voices) try { s.stop(); } catch (_) {}
    this.voices.clear();
    const now = this.ctx.currentTime;
    for (const g of [this.rainGain.gain, this.musicGain.gain]) { g.cancelScheduledValues(now); g.setValueAtTime(0, now); }
    this.rainTarget = 0; this.musicTarget = 0;
    if (this.musicSrc) { try { this.musicSrc.stop(); } catch (_) {} this.musicSrc = null; }
  }
  /** موضع الموسيقى الآن (ثوانٍ)، ليبدأ الفيديو من حيث يسمعها المستخدم. */
  musicPos() { return this.musicSrc && this.buffers.music ? (this.ctx.currentTime - this.musicStart) % this.buffers.music.duration : 0; }

  /** مزج دون اتصال لمدة sec (للفيديو): الأحداث بزمن نسبي، والمطر والموسيقى بحجم ثابت. */
  async offline(events, rainVol, sec, musicVol, musicFrom) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC || !this.ctx) return null;
    const rate = 44100, c = new OAC(2, Math.ceil(sec * rate), rate);
    const input = c.createGain(); input.gain.value = 1;
    const sh = c.createWaveShaper(); sh.curve = tanhCurve();
    const pre = c.createGain(); pre.gain.value = 0.25;
    pre.connect(sh); sh.connect(c.destination);
    const add = (buf, vol, when, loop, offset) => {
      if (!buf) return;
      const s = c.createBufferSource(), g = c.createGain();
      s.buffer = buf; s.loop = !!loop; g.gain.value = vol; s.connect(g); g.connect(pre);
      s.start(Math.max(0, when), offset || 0);
    };
    if (rainVol > 0) add(this.buffers.rain, rainVol, 0, true);
    if (musicVol > 0) add(this.buffers.music, musicVol, 0, true, musicFrom);
    for (const e of events) add(this.buffers[e.sfx], e.volume, e.t, false);
    return await c.startRendering();
  }
}
