/**
 * 離線用的 Service Worker:把網頁本身、轉接頭、圖示、Chart.js 存在手機裡,沒網路也能打開。
 * 記帳資料(script.google.com 的 API)不經過這裡快取,由 shim.js 自己處理離線狀況。
 * CACHE_VERSION 由 build-web.js 每次產生時自動換掉,讓手機抓到新版畫面。
 */
const CACHE_VERSION = '291987064d43';
const CACHE_NAME = 'ledger-web-' + CACHE_VERSION;
const SHELL_FILES = [
  './',
  './index.html',
  './shim.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  'https://cdn.jsdelivr.net/npm/chart.js@4'
];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE_NAME).then(function (cache) { return cache.addAll(SHELL_FILES); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('ledger-web-') === 0 && k !== CACHE_NAME; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('google.com') || url.hostname.endsWith('googleusercontent.com')) return;

  // 網頁本身:有網路就拿最新版,沒網路才用手機裡存的
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).then(function (res) {
      const copy = res.clone();
      caches.open(CACHE_NAME).then(function (cache) { cache.put('./index.html', copy); });
      return res;
    }).catch(function () {
      return caches.match('./index.html');
    }));
    return;
  }

  // 其他檔案:先用手機裡存的,沒有才上網抓
  event.respondWith(caches.match(req).then(function (hit) {
    return hit || fetch(req);
  }));
});
