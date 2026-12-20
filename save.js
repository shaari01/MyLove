"use strict";
// الحفظ: صورة JPG، صورة متحركة GIF (نقل لـ GifEncoder.kt)، وفيديو بالصوت (MediaRecorder).

const nextFrame = () => new Promise(r => setTimeout(r, 0));

/** يسلّم الملف للمستخدم: تنزيل مباشر (في آيفون يُحفظ في تطبيق «الملفات»). */
function deliver(blob, ext) {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  const name = `mylove-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; a.style.display = "none";
  document.body.appendChild(a); a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 60000);
  return true;
}

/** مُرمّز GIF: لوحة عامة بالقطع الوسيط من عيّنات كل الإطارات، وضغط LZW، وتكرار لا نهائي. */
class GifEncoder {
  constructor(width, height) {
    this.width = width; this.height = height; this.hist = new Uint32Array(32768);
    this.lut = new Uint8Array(32768); this.chunks = []; this.buf = []; this.started = false;
  }
  static key(d, i) { return ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3); }
  sample(d) { for (let i = 0; i < d.length; i += 12) this.hist[GifEncoder.key(d, i)]++; }
  buildPalette() {
    const colors = this.medianCut(256);
    this.palette = new Uint32Array(256); colors.forEach((c, i) => this.palette[i] = c);
    const n = colors.length, cr = new Int32Array(n), cg = new Int32Array(n), cb = new Int32Array(n);
    colors.forEach((c, i) => { cr[i] = (c >> 16) & 255; cg[i] = (c >> 8) & 255; cb[i] = c & 255; });
    for (let k = 0; k < 32768; k++) {
      const r = ((k >> 10) & 31) * 8 + 4, g = ((k >> 5) & 31) * 8 + 4, b = (k & 31) * 8 + 4;
      let best = 0, bd = Infinity;
      for (let i = 0; i < n; i++) { const dr = cr[i] - r, dg = cg[i] - g, db = cb[i] - b, d = dr * dr * 3 + dg * dg * 4 + db * db * 2; if (d < bd) { bd = d; best = i; } }
      this.lut[k] = best;
    }
  }
  medianCut(n) {
    const hist = this.hist, used = [];
    for (let k = 0; k < 32768; k++) if (hist[k] > 0) used.push(k);
    if (!used.length) return [0];
    const boxes = [used];
    while (boxes.length < n) {
      let bi = -1, bestScore = 0, bestCh = 0;
      boxes.forEach((b, i) => {
        if (b.length < 2) return;
        let count = 0; const mins = [31, 31, 31], maxs = [0, 0, 0];
        for (const k of b) {
          count += hist[k];
          const ch = [(k >> 10) & 31, (k >> 5) & 31, k & 31];
          for (let c = 0; c < 3; c++) { if (ch[c] < mins[c]) mins[c] = ch[c]; if (ch[c] > maxs[c]) maxs[c] = ch[c]; }
        }
        const ranges = [maxs[0] - mins[0], maxs[1] - mins[1], maxs[2] - mins[2]];
        const ch = ranges.indexOf(Math.max(...ranges)), score = ranges[ch] * (count + 1);
        if (ranges[ch] > 0 && score > bestScore) { bestScore = score; bi = i; bestCh = ch; }
      });
      if (bi < 0) break;
      const b = boxes.splice(bi, 1)[0], shift = [10, 5, 0][bestCh];
      const sorted = b.slice().sort((x, y) => ((x >> shift) & 31) - ((y >> shift) & 31));
      let total = 0; for (const k of sorted) total += hist[k];
      let acc = 0, cut = 1;
      for (let i = 0; i < sorted.length; i++) { acc += hist[sorted[i]]; if (acc * 2 >= total) { cut = clamp(i + 1, 1, sorted.length - 1); break; } }
      boxes.push(sorted.slice(0, cut), sorted.slice(cut));
    }
    return boxes.map(b => {
      let r = 0, g = 0, bl = 0, w = 0;
      for (const k of b) { const h = hist[k]; r += ((k >> 10) & 31) * h; g += ((k >> 5) & 31) * h; bl += (k & 31) * h; w += h; }
      w = Math.max(1, w);
      return ((Math.floor(r * 255 / (31 * w)) << 16) | (Math.floor(g * 255 / (31 * w)) << 8) | Math.floor(bl * 255 / (31 * w))) >>> 0;
    });
  }
  byte(v) { this.buf.push(v & 255); if (this.buf.length >= 65536) this.flush(); }
  short(v) { this.byte(v); this.byte(v >> 8); }
  str(s) { for (const ch of s) this.byte(ch.charCodeAt(0)); }
  flush() { if (this.buf.length) { this.chunks.push(new Uint8Array(this.buf)); this.buf = []; } }
  header() {
    this.str("GIF89a"); this.short(this.width); this.short(this.height);
    this.byte(0xF7); this.byte(0); this.byte(0);
    for (const c of this.palette) { this.byte(c >> 16); this.byte(c >> 8); this.byte(c); }
    this.byte(0x21); this.byte(0xFF); this.byte(11); this.str("NETSCAPE2.0"); this.byte(3); this.byte(1); this.short(0); this.byte(0);
    this.started = true;
  }
  addFrame(d, delayCs) {
    if (!this.started) this.header();
    this.byte(0x21); this.byte(0xF9); this.byte(4); this.byte(0); this.short(delayCs); this.byte(0); this.byte(0);
    this.byte(0x2C); this.short(0); this.short(0); this.short(this.width); this.short(this.height); this.byte(0);
    const n = this.width * this.height, idx = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) idx[i] = this.lut[GifEncoder.key(d, j)];
    this.lzw(idx);
  }
  finish() { this.byte(0x3B); this.flush(); return new Blob(this.chunks, { type: "image/gif" }); }
  lzw(data) {
    const minCode = 8, clear = 1 << minCode, eoi = clear + 1;
    this.byte(minCode);
    const block = new Uint8Array(255); let blockLen = 0, bitBuf = 0, bitCount = 0, codeSize = minCode + 1;
    const emitByte = b => { block[blockLen++] = b; if (blockLen === 255) { this.byte(255); for (let i = 0; i < 255; i++) this.byte(block[i]); blockLen = 0; } };
    const emit = code => { bitBuf |= code << bitCount; bitCount += codeSize; while (bitCount >= 8) { emitByte(bitBuf & 255); bitBuf >>>= 8; bitCount -= 8; } };
    const table = new Map(); let next = eoi + 1;
    emit(clear);
    let prefix = data[0];
    for (let i = 1; i < data.length; i++) {
      const k = data[i], key = (prefix << 8) | k, found = table.get(key);
      if (found !== undefined) { prefix = found; continue; }
      emit(prefix);
      if (next < 4096) { table.set(key, next++); if (next > (1 << codeSize) && codeSize < 12) codeSize++; }
      else { emit(clear); table.clear(); next = eoi + 1; codeSize = minCode + 1; }
      prefix = k;
    }
    emit(prefix);
    if (next >= (1 << codeSize) && codeSize < 12) codeSize++;
    emit(eoi);
    if (bitCount > 0) emitByte(bitBuf & 255);
    if (blockLen > 0) { this.byte(blockLen); for (let i = 0; i < blockLen; i++) this.byte(block[i]); }
    this.byte(0);
  }
}

/** أنسب صيغة فيديو يسجلها المتصفح: MP4 إن أمكن (آيفون وكروم الحديث)، وإلا WebM. */
function videoType() {
  if (!window.MediaRecorder) return null;
  for (const t of ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"])
    if (MediaRecorder.isTypeSupported(t)) return t;
  return null;
}
