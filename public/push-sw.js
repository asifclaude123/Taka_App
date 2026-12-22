// Reminder notifications. Loaded into the app's service worker (see vite.config.ts importScripts).
self.addEventListener('push', event => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch (e) { d = { body: event.data ? event.data.text() : '' } }
  event.waitUntil(self.registration.showNotification(d.title || 'Taka', {
    body: d.body || 'আজকের খরচগুলো লিখে ফেলুন।',
    tag: d.tag || 'taka-reminder',
    renotify: true,
    icon: 'icon-192.png',
    badge: 'badge-96.png',
    vibrate: [60, 40, 60],
    data: { url: self.registration.scope },
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) { if (c.url.startsWith(self.registration.scope)) { await c.focus(); return } }
    await self.clients.openWindow(url)
  })())
})
