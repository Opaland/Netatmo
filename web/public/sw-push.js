// #800: what the service worker does with a Web Push (loaded into the generated worker by
// `importScripts`, vite.config.ts; tested by src/sw-push.test.ts).
//
// The collection sends an encrypted message {title, body, url, tag, calme?}: a title, a sentence without
// any value or name, and the page of the app that shows the rest. The browser decrypts it; here
// it becomes a notification and a badge on the app's icon. Touching the notification opens that
// page. The badge is cleared when the app is opened (src/pwa.ts).
//
// A push must always show a notification (browsers withdraw the permission of a worker that
// receives pushes silently): an unreadable message is shown with the default text. Nothing of a
// message is trusted: texts are cut, the address must be a page of this app (« #usages-veille »).
//
// #1199: `calme` is the quiet range chosen on this device ({from, to}, minutes of the day). It is
// compared here with the device's own clock, so a clock change or a trip needs nothing. In the
// range the notification is still shown, without sound or vibration; an unreadable range is none.
(() => {
  const TITLE = 'Historique énergie';
  const BODY = 'Une alerte de la collecte attend dans l’application.';
  const text = (v, max, fallback) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : fallback);
  const pageOf = (v) => (typeof v === 'string' && /^#[a-z0-9-]{1,80}$/.test(v) ? v : '');

  const minute = (v) => Number.isInteger(v) && v >= 0 && v < 1440;
  function quietNow(q) {
    if (typeof q !== 'object' || q === null || !minute(q.from) || !minute(q.to)) return false;
    const d = new Date();
    const now = d.getHours() * 60 + d.getMinutes();
    return q.from <= q.to ? now >= q.from && now < q.to : now >= q.from || now < q.to;
  }

  async function badge() {
    try {
      const waiting = await self.registration.getNotifications();
      await navigator.setAppBadge(Math.max(1, waiting.length));
    } catch {
      // no badge on this system (no setAppBadge, or refused): the notification is enough
    }
  }

  self.addEventListener('push', (event) => {
    let m = null;
    try {
      m = event.data ? event.data.json() : null;
    } catch {
      m = null;
    }
    if (typeof m !== 'object' || m === null) m = {};
    const options = {
      body: text(m.body, 240, BODY),
      tag: typeof m.tag === 'string' && /^[a-z]{1,20}$/.test(m.tag) ? m.tag : 'alerte',
      data: { hash: pageOf(m.url) },
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      ...(quietNow(m.calme) ? { silent: true } : {}),
    };
    event.waitUntil(self.registration.showNotification(text(m.title, 80, TITLE), options).then(badge));
  });

  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const hash = pageOf(event.notification.data && event.notification.data.hash);
    const scope = self.registration.scope;
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((pages) => {
        // #229: the origin is shared with the other Pages sites of the account: this app's pages only
        const page = pages.find((p) => p.url.startsWith(scope));
        if (!page) return self.clients.openWindow(scope + hash);
        if (hash) page.postMessage({ type: 'OPEN_PAGE', hash });
        return page.focus();
      }),
    );
  });
})();
