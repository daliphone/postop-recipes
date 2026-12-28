const CACHE_NAME = 'postop-recipe-pwa-v2.1';
const RUNTIME_CACHE = 'postop-recipe-runtime-v2.1';

const CORE_ASSETS = [
  './',
  './index.html',
  './recipes_v2.json',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/icon.svg'
];

// 安裝階段：預先快取核心檔案以支援離線瀏覽
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

// 啟用階段：清除舊版快取並立即接管頁面
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// 允許頁面主動通知跳過等待
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// 攔截請求：食譜 JSON 與 HTML 採「網路優先、離線備援」，靜態與 CDN 資源採「快取優先並背景更新」
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;
  const isNetworkFirst =
    request.mode === 'navigate' ||
    (isSameOrigin && (
      url.pathname.endsWith('/') ||
      url.pathname.endsWith('/index.html') ||
      url.pathname.endsWith('/recipes_v2.json') ||
      url.pathname.endsWith('/manifest.json')
    ));

  if (isNetworkFirst) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request, { ignoreSearch: true });
          if (cached) return cached;
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('', { status: 503, statusText: 'Offline' });
        })
    );
    return;
  }

  // 同網域靜態圖示或外部 CDN（Tailwind / Google Fonts）：Stale-While-Revalidate
  const isCacheableExternal =
    url.hostname === 'cdn.tailwindcss.com' ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com';

  if (isSameOrigin || isCacheableExternal) {
    event.respondWith(
      caches.open(isSameOrigin ? CACHE_NAME : RUNTIME_CACHE).then(async (cache) => {
        const cached = await cache.match(request, { ignoreSearch: isSameOrigin });
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && (response.ok || response.type === 'opaque')) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
  }
});
