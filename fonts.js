"use strict";
// خطوط كل لغات العالم. العربية بخطوط التطبيق التسعة (محمّلة مع الصفحة).
// بقية الكتابات بخطوط Google المجانية، ويُنزَّل منها حروف الاسم فقط (text=) فيبقى الحجم صغيرًا حتى للصينية.

const SCRIPT_FONTS = {
  Latin: ["Great Vibes", "Pacifico", "Dancing Script", "Lobster", "Playfair Display", "Satisfy", "Abril Fatface", "Sacramento", "Righteous"],
  Cyrillic: ["Lobster", "Pacifico", "Caveat", "Marck Script", "Playfair Display", "Comfortaa", "Bad Script", "Amatic SC", "Rubik"],
  Greek: ["Comfortaa", "Playfair Display", "GFS Didot", "Advent Pro", "Roboto Slab", "Noto Serif"],
  Han: ["Ma Shan Zheng", "ZCOOL KuaiLe", "Zhi Mang Xing", "Long Cang", "ZCOOL XiaoWei", "Liu Jian Mao Cao", "Noto Serif SC", "ZCOOL QingKe HuangYou", "Noto Sans SC"],
  Kana: ["Yusei Magic", "Hachi Maru Pop", "Kosugi Maru", "Zen Maru Gothic", "Yomogi", "Klee One", "Dela Gothic One", "Shippori Mincho", "Reggae One"],
  Hangul: ["Nanum Pen Script", "Jua", "Gaegu", "Nanum Brush Script", "Do Hyeon", "Black Han Sans", "Gowun Batang", "Hi Melody", "Gamja Flower"],
  Devanagari: ["Kalam", "Yatra One", "Tiro Devanagari Hindi", "Rozha One", "Laila", "Amita", "Sura", "Khand", "Martel"],
  Bengali: ["Galada", "Hind Siliguri", "Atma", "Mina", "Tiro Bangla", "Noto Serif Bengali"],
  Tamil: ["Arima", "Catamaran", "Hind Madurai", "Mukta Malar", "Pavanam", "Meera Inimai"],
  Thai: ["Mali", "Sriracha", "Itim", "Charm", "Chonburi", "Kanit", "Pattaya", "Prompt", "Mitr"],
  Hebrew: ["Suez One", "Secular One", "Frank Ruhl Libre", "Rubik", "Varela Round", "Bellefair", "David Libre", "Karantina", "Amatic SC"],
  Armenian: ["Noto Sans Armenian", "Noto Serif Armenian"],
  Georgian: ["Noto Sans Georgian", "Noto Serif Georgian"],
  Ethiopic: ["Noto Sans Ethiopic", "Abyssinica SIL"],
};
const SCRIPT_TESTS = [
  ["Arabic", /\p{Script=Arabic}/u], ["Han", /\p{Script=Han}/u], ["Kana", /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ["Hangul", /\p{Script=Hangul}/u], ["Cyrillic", /\p{Script=Cyrillic}/u], ["Greek", /\p{Script=Greek}/u],
  ["Devanagari", /\p{Script=Devanagari}/u], ["Bengali", /\p{Script=Bengali}/u], ["Tamil", /\p{Script=Tamil}/u],
  ["Thai", /\p{Script=Thai}/u], ["Hebrew", /\p{Script=Hebrew}/u], ["Armenian", /\p{Script=Armenian}/u],
  ["Georgian", /\p{Script=Georgian}/u], ["Ethiopic", /\p{Script=Ethiopic}/u], ["Latin", /\p{Script=Latin}/u],
];

const Fonts = {
  arabic: [],          // أسماء عائلات خطوط التطبيق q0..q8
  loaded: new Set(),   // "عائلة|اسم" نُزّل لها ما يلزم
  script(name) { for (const [k, re] of SCRIPT_TESTS) if (re.test(name)) return k; return "Other"; },
  rtl(name) { const s = this.script(name); return s === "Arabic" || s === "Hebrew"; },
  list(name) { const s = this.script(name); return s === "Arabic" ? this.arabic : SCRIPT_FONTS[s] || []; },
  /** عائلة الخط للاسم في الترتيب font، مع بدائل الجهاز. */
  family(name, font) {
    const l = this.list(name);
    if (!l.length) return "sans-serif";
    const f = l[font % l.length];
    return this.script(name) === "Arabic" ? f : `"${f}", "q0", sans-serif`;
  },
  embolden(name, font) { return this.script(name) === "Arabic" ? T.FONT_EMBOLDEN[font % T.FONT_EMBOLDEN.length] : 0; },
  /** يضمن تنزيل حروف الاسم بالخط المطلوب قبل رسمه؛ بلا إنترنت يُرسم بخط الجهاز. */
  async ready(name, font) {
    const l = this.list(name);
    if (!l.length || this.script(name) === "Arabic") return;
    const fam = l[font % l.length], key = fam + "|" + name;
    if (this.loaded.has(key)) return;
    try {
      const text = encodeURIComponent(Array.from(new Set(Array.from(name.replace(/\s/g, "")))).join(""));
      const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam).replace(/%20/g, "+")}&text=${text}&display=block`;
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 6000);
      const css = await (await fetch(url, { signal: ctl.signal })).text();
      clearTimeout(to);
      const faces = [];
      for (const m of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
        const src = /src:\s*url\(([^)]+)\)/.exec(m[1]);
        if (!src) continue;
        const f = new FontFace(fam, `url(${src[1]})`);
        faces.push(f.load().then(ff => document.fonts.add(ff)));
      }
      await Promise.race([Promise.all(faces), new Promise(r => setTimeout(r, 6000))]);
    } catch (_) {}
    this.loaded.add(key);
  },
};

/** يقبل اسمًا بأي لغة: حروف وعلامات ومسافات وشرطة وفاصلة علوية، حتى 24 حرفًا. */
const AnyName = {
  clean(raw) {
    let s = String(raw).replace(/\s+/g, " ").trim();
    s = s.replace(/[ً-ٰٟـ]/g, ""); // تشكيل العربية والتطويل
    if (!s || Array.from(s).length > 24) return null;
    if (!/^[\p{L}\p{M} '’\-]+$/u.test(s) || !/\p{L}/u.test(s)) return null;
    return s;
  },
};
