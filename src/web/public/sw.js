// Service worker: мгновенный холодный старт (оболочка из кэша, обновление в фоне) и push-уведомления.
// API никогда не кэшируется — данные всегда с сервера.
const CACHE = "shell-v1";
const SCOPE = new URL(self.registration.scope).pathname; // /<секрет>/

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(SCOPE)) return;
  const rel = url.pathname.slice(SCOPE.length);
  if (rel.startsWith("api/") || rel === "sw.js") return;
  // Версионированные app.js?v= / app.css?v= не меняются — сразу из кэша
  if (url.searchParams.has("v")) return e.respondWith(cacheFirst(req));
  e.respondWith(staleWhileRevalidate(req, e, rel === "" || rel === "index.html"));
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, e, isPage) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: isPage });
  const net = fetch(req).then(async (res) => {
    if (res.ok) {
      await cache.put(req, res.clone());
      if (isPage) await prune(cache, await res.clone().text());
    }
    return res;
  }).catch(() => hit || Response.error());
  if (hit) { e.waitUntil(net); return hit; }
  return net;
}

// Старые версии app.js / app.css после деплоя — удалить
async function prune(cache, html) {
  const keep = new Set([...html.matchAll(/(app\.(?:css|js)\?v=[\w]+)/g)].map((m) => m[1]));
  for (const k of await cache.keys()) {
    const u = new URL(k.url);
    if (u.searchParams.has("v") && !keep.has(u.pathname.split("/").pop() + u.search)) await cache.delete(k);
  }
}

// ---------- Push ----------
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Сейчас", {
    body: d.body || "", tag: d.tag || undefined, renotify: !!d.tag, icon: "icon-180.png", badge: "icon-180.png",
    data: { url: d.url || "./" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const mine = wins.find((c) => new URL(c.url).pathname.startsWith(SCOPE));
    if (mine) {
      await mine.focus();
      mine.postMessage({ type: "open", url: e.notification.data?.url || "" });
      return;
    }
    await self.clients.openWindow(new URL(e.notification.data?.url || "./", self.registration.scope).href);
  })());
});
