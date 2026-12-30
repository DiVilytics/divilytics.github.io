// ── VISITS ────────────────────────────────────────────────────────────────────
// Counts a visit on GoatCounter (divilytics.goatcounter.com): no cookies,
// nothing kept in the browser, only totals there. Not their count.js: it also
// sends the address's query, where ours has nicknames and invitation codes.
// Sent: the page (never what follows ?), the other site you come from (its
// name alone) and the screen's width. Only from the site online, once a page.
(() => {
  // Google Analytics' cookies, from before 2026-12-30: gone at the first visit.
  for (const c of document.cookie.split('; ')) {
    const name = c.split('=')[0];
    if (/^_ga/.test(name)) for (const d of ['', `; domain=${location.hostname}`]) document.cookie = `${name}=; max-age=0; path=/${d}`;
  }
  if (location.hostname !== 'divilytics.github.io' || navigator.webdriver) return;
  const page = document.currentScript?.dataset.page || location.pathname.replace(/index\.html$/, '');
  const from = (() => { try { const u = new URL(document.referrer); return u.host === location.host ? '' : u.origin; } catch (_) { return ''; } })();
  const count = () => navigator.sendBeacon?.(`https://divilytics.goatcounter.com/count?${new URLSearchParams({ p: page, r: from, s: screen.width, rnd: Math.random().toString(36).slice(2, 7) })}`);
  if (document.visibilityState === 'visible') return count();
  document.addEventListener('visibilitychange', function seen() {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', seen);
    count();
  });
})();
