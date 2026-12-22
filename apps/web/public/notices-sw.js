/*
 * Notifications, on the service worker's side (decision 0030). Added to the
 * generated worker (vite.config.ts). It knows nothing of the database: the app
 * leaves it a short agenda, which it reads when the browser wakes it up.
 */
const AGENDA = 'alvea-agenda';
const file = (name) => new URL(name, self.registration.scope).href;
const read = async (name, fallback) => {
  const res = await (await caches.open(AGENDA)).match(file(name));
  return res ? res.json() : fallback;
};
const write = async (name, value) => (await caches.open(AGENDA)).put(file(name), new Response(JSON.stringify(value)));

/** A click opens the object, in the window that is there or in a new one. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const id = event.notification.data && event.notification.data.objectId;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => w.url.startsWith(self.registration.scope) && !w.url.includes('/penpot/'));
      if (open) {
        if (id) open.postMessage({ type: 'alvea.open', objectId: id });
        return open.focus();
      }
      return self.clients.openWindow(id ? `${self.registration.scope}?objet=${encodeURIComponent(id)}` : self.registration.scope);
    })(),
  );
});

/**
 * Sent by our server at the time it rings (decision 0032). A browser wants
 * something shown each time: what the page already said comes without a sound,
 * in the place of the first.
 */
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let n = {};
      try {
        n = event.data.json();
      } catch {
        // Unreadable: still shown, in general terms.
      }
      const told = new Set(await read('told.json', []));
      // A try is a new one each time.
      const id = n.id === 'try' ? `try:${n.at}` : n.id || 'alvea';
      await self.registration.showNotification(n.title || 'Alvéa', { body: n.body || '', tag: id, silent: told.has(id), icon: file('icon-192.png'), badge: file('icon-192.png'), data: { objectId: n.objectId || null } });
      told.add(id);
      await write('told.json', [...told].slice(-300));
    })(),
  );
});

/**
 * An installed app is woken up now and then by some browsers, about twice a
 * day: what rings before the next time is said then, rather than not at all.
 */
const AHEAD = 12 * 3600 * 1000;
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== AGENDA) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window' });
      if (windows.some((w) => w.visibilityState === 'visible')) return; // the app says it itself, on time
      const agenda = await read('agenda.json', []);
      const told = new Set(await read('told.json', []));
      const now = Date.now();
      const due = agenda.filter((n) => !told.has(n.id) && Date.parse(n.at) <= now + AHEAD);
      for (const n of due.slice(0, 5)) {
        const at = new Date(n.at);
        const later = at.getTime() > now + 60000 ? `${at.toLocaleDateString('fr-FR') === new Date(now).toLocaleDateString('fr-FR') ? 'Aujourd’hui' : 'Demain'} à ${at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}, ` : '';
        await self.registration.showNotification(n.title, { body: later + n.body, tag: n.id, icon: file('icon-192.png'), badge: file('icon-192.png'), data: { objectId: n.objectId } });
        told.add(n.id);
      }
      await write('told.json', [...told].slice(-300));
    })(),
  );
});
