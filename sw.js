/* 讓網頁沒網路也能打開、下次打開是瞬間。改了任何檔案就把 V 改成新版號 */
const V = 'ps-2.23.085';
const FILES = ['./', 'index.html', 'app.css', 'theme.js', 'config.js', 'logic.js', 'ui.js', 'scan.js', 'app.js', 'map.js', 'prod.js', 'shelf.js', 'guide.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-180.png', 'vendor/zxing.min.js'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(V).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== V && k.indexOf('ps-') === 0; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // 後台的資料一律直接連，不快取
  if (u.pathname.indexOf(new URL('test/', self.registration.scope).pathname) === 0) return; // test/ 是測試版，有自己的離線快取
  e.respondWith(caches.open(V).then(function (c) { return c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true }).then(function (r) { return r || fetch(e.request); }); }));
});
