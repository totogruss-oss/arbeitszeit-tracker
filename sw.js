// Service Worker: App-Hülle offline verfügbar, Daten immer live von Supabase.
const CACHE = "az-v8";
const SHELL = ["./", "index.html", "styles.css", "app.js", "calc.js", "docs.js", "config.js", "vendor/supabase-js-2.121.0.js", "vendor/hanken-grotesk-6.0.2.woff2", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // Supabase nicht anfassen
  // Netzwerk zuerst (damit Updates sofort ankommen), Cache als Rückfall
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request)));
});
