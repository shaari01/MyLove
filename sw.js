"use strict";
// يحفظ ملفات التطبيق على الجهاز فيفتح دون إنترنت. التعرف على الكتابة وخطوط اللغات الأخرى تحتاج الإنترنت.
const CACHE = "mylove-v3";
const FILES = [
    "./",
    "core.js",
    "fonts.js",
    "fonts/OFL.txt",
    "fonts/f0.ttf",
    "fonts/f1.ttf",
    "fonts/f2.ttf",
    "fonts/f3.ttf",
    "fonts/f4.ttf",
    "fonts/f5.ttf",
    "fonts/f6.ttf",
    "fonts/f7.ttf",
    "fonts/f8.ttf",
    "gestures.js",
    "img/apple-touch-icon.png",
    "img/bg_meadow.webp",
    "img/favicon.png",
    "img/icon-192.png",
    "img/icon-512.png",
    "img/icon-maskable-512.png",
    "img/icon_butterfly_pink.webp",
    "img/icon_butterfly_red.webp",
    "img/icon_drop.webp",
    "img/icon_flower.webp",
    "img/icon_gift.webp",
    "img/icon_heart.webp",
    "img/icon_heart_arrow.webp",
    "img/icon_lips.webp",
    "img/icon_music.webp",
    "img/icon_rain.webp",
    "img/icon_rainbow.webp",
    "img/icon_rose.webp",
    "img/icon_sun.webp",
    "img/icon_wind.webp",
    "img/logo.png",
    "index.html",
    "main.js",
    "manifest.webmanifest",
    "save.js",
    "scene.js",
    "snd/beat.mp3",
    "snd/flatline.mp3",
    "snd/monitor.mp3",
    "snd/music.mp3",
    "snd/rain.wav",
    "snd/thunder.mp3",
    "sound.js",
    "tuning.js",
];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  // خطوط Google: تُحفظ بعد أول تنزيل.
  if (u.host === "fonts.googleapis.com" || u.host === "fonts.gstatic.com") {
    e.respondWith(caches.open(CACHE).then(c => c.match(e.request).then(r => r || fetch(e.request).then(n => { if (n.ok) c.put(e.request, n.clone()); return n; }))));
    return;
  }
  if (u.origin !== location.origin) return;
  // ملفات التطبيق: من الشبكة أولًا (فيصل كل تحديث)، ومن الجهاز حين لا يوجد إنترنت.
  e.respondWith(fetch(e.request).then(n => { if (n.ok) { const k = n.clone(); caches.open(CACHE).then(c => c.put(e.request, k)); } return n; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
