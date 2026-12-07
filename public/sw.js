const CACHE = "safety-pwa-5";
const ROOT = new URL("./", self.location.href).pathname.replace(/\/$/, "");
const path = (suffix) => `${ROOT}${suffix}`;
const PRECACHE = [path("/"), path("/offline.html"), path("/manifest.webmanifest"), path("/icons/icon-192.png"), path("/icons/icon-512.png")];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
  // 안내 그림은 첫 설치에 넣지 않고, 도움말을 처음 열 때 캐시합니다.
  if (event.data && event.data.type === "CACHE_GUIDE" && Array.isArray(event.data.urls)) {
    const urls = event.data.urls.filter((url) => typeof url === "string").slice(0, 24);
    event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(urls.map((url) => cache.add(url).catch(() => undefined)))));
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(`${ROOT}/`) && url.pathname !== ROOT) return;
  if (url.pathname === path("/config.js") || url.pathname === path("/version.json")) {
    event.respondWith(fetch(request, { cache: "no-store" }));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          void caches.open(CACHE).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(async () => (await caches.match(request)) || (await caches.match(path("/offline.html")))),
    );
    return;
  }
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetched = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || fetched;
    }),
  );
});
