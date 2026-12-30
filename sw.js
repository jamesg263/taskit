// switchflow service worker.
//  - Pages: ask the network, but if it takes longer than 1.5s serve the cached copy so the app opens fast.
//  - Everything else on this site (css, js, icons): serve the cached copy instantly and refresh it in the background.
// Firebase and Google requests are never touched.
const CACHE = "switchflow-v6";
const SHELL = ["/", "/index.html", "/login.html", "/sign-up.html", "/auth-theme.css", "/auth-extra.js", "/manifest.json", "/fx.css", "/fx.js", "/plans.js", "/site-config.js", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const store = (req, res) => { if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; };

async function page(req) {
  const net = fetch(req).then((res) => store(req, res));
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 1500));
  try {
    const first = await Promise.race([net, timeout]);
    if (first) return first;
    const hit = (await caches.match(req)) || (await caches.match("/index.html"));
    return hit || net;
  } catch (e) {
    return (await caches.match(req)) || (await caches.match("/index.html")) || Response.error();
  }
}

async function asset(req) {
  const hit = await caches.match(req);
  const net = fetch(req).then((res) => store(req, res)).catch(() => null);
  return hit || (await net) || Response.error();
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  event.respondWith(req.mode === "navigate" || req.destination === "document" ? page(req) : asset(req));
});