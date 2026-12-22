/*
 * Runs in the background so a turn notification can arrive while the site
 * is closed. It keeps no copies of pages: the line must always be live.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const show = (d, extra = {}) =>
  self.registration.showNotification(d.title, {
    body: d.body,
    lang: d.lang,
    dir: d.lang === "ar" ? "rtl" : "ltr",
    tag: d.tag,
    renotify: true,
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    vibrate: [200, 100, 200],
    data: d,
    actions: d.yes ? [{ action: "yes", title: d.yes }] : [],
    ...extra,
  });

self.addEventListener("push", (event) => {
  let d;
  try {
    d = event.data.json();
  } catch {
    d = { title: "دورك", body: "", lang: "ar", tag: "dorak", url: "/my-turn" };
  }
  event.waitUntil(show(d));
});

async function openTurn(url) {
  const target = new URL(url || "/my-turn", self.location.origin);
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const open = windows.find((w) => new URL(w.url).pathname === target.pathname);
  return open ? open.focus() : self.clients.openWindow(target.href);
}

self.addEventListener("notificationclick", (event) => {
  const d = event.notification.data || {};
  event.notification.close();
  if (event.action !== "yes") return event.waitUntil(openTurn(d.url));
  // "Yes, I'm coming" straight from the notification. If it doesn't go through, open the page.
  return event.waitUntil(
    fetch("/api/queue/confirm", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticketId: d.ticketId }),
    })
      .then((r) => (r.ok ? show({ ...d, title: d.confirmed, body: "", yes: null }, { renotify: false, vibrate: [] }) : openTurn(d.url)))
      .catch(() => openTurn(d.url)),
  );
});
