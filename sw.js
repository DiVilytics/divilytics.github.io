// ── WITHOUT A CONNECTION ──────────────────────────────────────────────────────
// The service worker (registered by offline.js): the network answers first,
// always; the copy kept on this device answers when it doesn't. So a page is
// never older than it could be, and an update needs nothing from anyone.
// It keeps nothing itself: offline.js fills the copy, a whole version at a time.
// Kept this small on purpose: a mistake here would outlive its fix.
const BASE    = new URL('./', location).pathname;   // '/beta/' or '/': its pages
const COPIES  = `offline:${BASE}:`;                 // + the version and the language (offline.js)
const READY   = `${BASE}offline-ready`;             // in a copy once it's whole, with when
const WAIT_MS = 5000;                               // no answer by then: the copy

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const r = e.request, url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(BASE)) return;
  if (r.headers.has('x-offline-copy')) return;   // offline.js filling the copy
  // A sound is asked for in parts: from the copy only with no connection at all.
  if (r.headers.has('range')) {
    if (navigator.onLine === false) e.respondWith(part(r, url));
    return;
  }
  e.respondWith(answer(r, url));
});

// A notification (push.js turns them on; the Edge Function "push" writes it): a
// new one takes the last one's place. Tapped, it opens the invitations.
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data.json(); } catch (_) {}
  e.waitUntil(self.registration.showNotification(m.title || 'DiVilytics', { body: m.body || '', tag: 'invites', renotify: true,
    icon: 'asset/favicon/web-app-manifest-192x192.png' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const page = `${BASE}notifications.html?received`;
    const open = (await self.clients.matchAll({ type: 'window' })).find(c => new URL(c.url).pathname.startsWith(`${BASE}notifications`));
    // Already there: that window, with the new one. Never another page's, which may have a game on.
    try { if (open) { await open.focus(); return await open.navigate(page); } } catch (_) {}   // it can't: a new one
    return self.clients.openWindow(page);
  })());
});

// The newest whole copy's answer, if it has one.
async function kept(r, url) {
  let best = null, when = 0;
  for (const name of await caches.keys()) {
    if (!name.startsWith(COPIES)) continue;
    const c = await caches.open(name), at = await c.match(READY).then(x => x?.text());
    if (+at > when) { best = c; when = +at; }
  }
  if (!best) return;
  if (r.mode !== 'navigate') return best.match(url.href);
  // A page, whatever its address asks for; with or without .html, as on GitHub Pages.
  const p = url.pathname;
  return best.match(p.endsWith('/') ? `${p}index.html` : /\.\w+$/.test(p) ? p : `${p}.html`);
}

async function part(r, url) {
  const c = await kept(r, url);
  if (!c) return fetch(r);
  const all = await c.blob(), [, from, to] = /bytes=(\d+)-(\d*)/.exec(r.headers.get('range')) || [0, 0, ''];
  const end = Math.min(to === '' ? Infinity : +to, all.size - 1);
  return new Response(all.slice(+from, end + 1), { status: 206, headers: {
    'content-type': c.headers.get('content-type'), 'content-length': end + 1 - from, 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${end}/${all.size}`,
  } });
}

async function answer(r, url) {
  // A file of a given version (?v=, .github/stamp.py) never changes: the copy's
  // goes with the page that asks for it, never a newer one's.
  if (url.searchParams.has('v')) {
    const c = await kept(r, url);
    if (c) return c;
  }
  const net  = fetch(r);
  const late = new Promise(done => setTimeout(done, WAIT_MS));
  const got  = await Promise.race([net, late]).catch(() => null);
  if (got && got.status < 500) return got;
  return await kept(r, url) || net;
}
