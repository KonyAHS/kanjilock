// Imported by the generated service worker: shows memory-note reminders and opens the kanji on tap.
self.addEventListener('push', (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(d.title || 'KanjiLock', {
      body: d.body || '',
      tag: 'kanjilock-note',
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      lang: 'ja',
      data: { key: d.key || '' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const key = (event.notification.data && event.notification.data.key) || '';
  const url = new URL(key ? `./#note=${encodeURIComponent(key)}` : './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const c = list[0];
      if (c) {
        c.postMessage({ type: 'open-note', key });
        return c.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
