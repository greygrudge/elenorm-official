// ELENORM Admin Portal service worker.
//
// Registered with scope "/admin" from the admin surfaces so the installed
// Admin PWA has its own service worker registration, independent from the
// storefront worker at "/sw.js". It deliberately has NO fetch handler: it
// never caches or intercepts navigations, so the admin app always renders
// fresh server output. Push notifications are handled here as well, always
// routing into the admin app.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let payload = { title: "ELENORM Admin", body: "New notification", url: "/admin" };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (e) {
    payload.body = event.data ? event.data.text() : payload.body;
  }
  const url = typeof payload.url === "string" && payload.url.startsWith("/admin")
    ? payload.url
    : "/admin";
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || "/admin-icon-512.png",
      badge: payload.badge || "/badge-96.png",
      image: payload.image || payload.image_url || undefined,
      data: { url },
      tag: payload.tag || payload.order_number || "elenorm-admin-notification",
      renotify: true,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/admin";
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        try {
          const u = new URL(w.url);
          const t = new URL(target, self.registration.scope);
          if (u.origin === t.origin) {
            if ("navigate" in w) {
              try {
                await w.navigate(t.href);
              } catch {
                /* blocked; fall through to focus */
              }
            }
            return w.focus();
          }
        } catch {
          /* ignore malformed URLs */
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })(),
  );
});
