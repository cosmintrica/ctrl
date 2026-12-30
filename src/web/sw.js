// Offline shell. FILES and VERSION are filled in by scripts/build.mjs.
const VERSION = "__VERSION__";
const FILES = __FILES__;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("ctrl-") && key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  // Every address is the app, except those of files, such as licenses.txt.
  const app = () => (request.mode === "navigate" ? caches.match("/") : undefined);
  event.respondWith(caches.match(request).then((hit) => hit ?? app()).then((hit) => hit ?? fetch(request)));
});
