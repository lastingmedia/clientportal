// The portal's service worker. It exists so the app can be installed; it deliberately caches NOTHING. Bookings, payments and personal pages must
// always come fresh from the server, and a cached copy of a signed-in page would be a privacy risk on a shared device. Offline, it only shows a
// short "you're offline" page instead of the browser's error.
const OFFLINE = "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Offline</title><body style=\"font-family:system-ui,sans-serif;background:#f6f7f9;color:#20242c;color-scheme:light;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center\"><div><h1>You're offline</h1><p>Check your connection, then reload.</p></div>";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return; // everything else goes straight to the network, untouched
  event.respondWith(fetch(event.request).catch(() => new Response(OFFLINE, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});

// Chrome alerts: show the notification a new client message sent, and open the conversation when it's clicked.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  event.waitUntil(self.registration.showNotification(data.title || "Client Portal", {
    body: data.body || "", tag: data.tag || "lasting-media", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url: data.url || "/" },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ("focus" in c) { c.navigate(url).catch(() => {}); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
