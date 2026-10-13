// ELENORM service worker — handles push for BOTH admin and customer.
// Payload determines routing; falls back to home for customers, /admin only
// if the push explicitly targets an admin URL.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let payload = { title: "ELENORM", body: "New notification", url: "/" };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (e) {
    payload.body = event.data ? event.data.text() : payload.body;
  }
  const opts = {
    body: payload.body,
    icon: payload.icon || "/icon-512.png",
    badge: payload.badge || "/badge-96.png",
    image: payload.image || payload.image_url || undefined,
    data: { url: payload.url || "/" },
    tag: payload.tag || payload.order_number || "elenorm-notification",
    renotify: true,
  };
  event.waitUntil(self.registration.showNotification(payload.title, opts));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Prefer an already-open same-origin window
      for (const w of wins) {
        try {
          const u = new URL(w.url);
          const t = new URL(target, self.registration.scope);
          if (u.origin === t.origin) {
            if ("navigate" in w) {
              try {
                await w.navigate(t.href);
              } catch {
                /* cross-origin or blocked; fall through */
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
