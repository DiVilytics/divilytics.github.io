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
  if (r.headers.has('range') || r.headers.has('x-offline-copy')) return;   // sounds; offline.js filling the copy
  e.respondWith(answer(r, url));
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
