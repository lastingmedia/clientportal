// The portal's service worker. It exists so the app can be installed; it deliberately caches NOTHING. Bookings, payments and personal pages must
// always come fresh from the server, and a cached copy of a signed-in page would be a privacy risk on a shared device. Offline, it only shows a
// short "you're offline" page instead of the browser's error.
const OFFLINE = "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Offline</title><body style=\"font-family:system-ui,sans-serif;background:#131317;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center\"><div><h1>You're offline</h1><p>Check your connection, then reload.</p></div>";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return; // everything else goes straight to the network, untouched
  event.respondWith(fetch(event.request).catch(() => new Response(OFFLINE, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
