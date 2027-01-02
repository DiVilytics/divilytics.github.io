// ── THE COPY FOR WHEN THERE'S NO CONNECTION ───────────────────────────────────
// The beta: every page opens from a copy kept on this device (the browser's
// Cache Storage), which sw.js answers with at once: with no connection, or a
// slow one, nothing to wait for. It's made by itself, in the background, one per
// version and language: every page looks whether a new version is out
// (offline-files.json, made by .github/stamp.py) and makes its copy, downloading
// only the files that changed; the next page opens from it, and the old one goes
// only once it's whole. The first one of all is of use before that: once the code
// is there, pages open from it, and the pictures follow. The database's data
// isn't in it: pages keep what they showed last (keptData, db.js).
// Loaded on every page, last of the shared scripts.
const OFFLINE_ON = IS_BETA;   // off, a browser that has it drops it at its next visit
// Used with no connection: the tournaments are to look at (tournaments.js and its form, tournament-game.js).
const workingOffline = () => OFFLINE_ON && isOffline();

// Every page, but the 404 and the test ones (tests/unit/offline.test.mjs checks).
const OFFLINE_PAGES = ['index', 'new-game', 'tournaments', 'tournament-game', 'game-log', 'claim', 'leaderboard', 'charts', 'players', 'villains',
  'faq', 'profile', 'notifications', 'account', 'sign-in', 'connect', 'changelog'].map(p => `${p}.html`);

const _OFFLINE_BASE   = new URL('./', location.href).pathname;   // as sw.js's
const _OFFLINE_COPIES = `offline:${_OFFLINE_BASE}:`;
const _OFFLINE_READY  = `${_OFFLINE_BASE}offline-ready`;
const _OFFLINE_BEHIND = `${_OFFLINE_BASE}offline-behind`;

// The data files, in this language (the loaders, db.js).
function _offlineData() {
  const it = url => url.replace(/\.json$/, `.${LANG}.json`), en = LANG === 'en';
  return [DATA_BOX_INFO_URL, DATA_CHARACTER_EXTRA_BOXES_URL, DATA_DECKS_URL, en ? DATA_STRATEGIES_URL : it(DATA_STRATEGIES_URL),
    ...[DATA_OBJECTIVES_URL, DATA_FAQ_URL, DATA_TOURNAMENT_HELP_URL, DATA_CHANGELOG_URL, DATA_GUIDES_URL].flatMap(u => en ? [u] : [u, it(u)]),
    ...en ? [DATA_ERRATA_URL] : [DATA_CARD_NAMES_URL, DATA_CARD_TEXTS_URL].map(u => u.replace('{lang}', LANG))].map(_versioned);
}

// What comes first: all it takes to open a page (up to _OFFLINE_OPENS), then the
// strategies (the largest text: a villain's page, the search, the help during a game),
// the logo, the default avatar and yours, the game's sound, the villains' portraits,
// their movers. Not in it, too heavy: the cards' pictures and the realms.
const _OFFLINE_OPENS = 1;
const _offlineTurn = f => /\.(js|css)(\?|$)/.test(f) ? 0 : /strategies/.test(f) ? 2 : /\.(json|woff2)(\?|$)/.test(f) ? 1
  : f.startsWith('asset/audio/') ? 4 : f.startsWith('asset/villains/') ? 5 : f.startsWith('asset/movers/') ? 6 : 3;

async function _offlineGet(url, fresh, gone = null) {
  const r = await fetch(url, { headers: { 'x-offline-copy': '1' }, cache: fresh ? 'no-cache' : 'default' });
  if (gone?.(r)) return null;
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
}

// The files an older copy has just as the new version's (sums: their fingerprints):
// taken from it, once their content is checked.
async function _offlineKept(name, sums) {
  const old = await Promise.all((await caches.keys()).filter(n => n.startsWith(_OFFLINE_COPIES) && n !== name).map(n => caches.open(n)));
  return async f => {
    const path = f.split('?')[0], sum = sums[decodeURIComponent(path)];
    if (!sum) return null;
    for (const c of old) {
      const r = await c.match(path, { ignoreSearch: true });
      if (!r) continue;
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await r.clone().arrayBuffer()));
      if ([...hash.slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('') === sum) return r;
    }
    return null;
  };
}

async function _makeOfflineCopy() {
  const dev = ASSET_VERSION === 'dev';   // locally: again at every visit
  // The version out now: often newer than this page's, which came from the copy.
  const out = dev ? { version: 'dev', files: {} } : await _offlineGet('offline-files.json', true).then(r => r.json());
  const name = `${_OFFLINE_COPIES}${out.version}:${LANG}`, olds = (await caches.keys()).filter(n => n.startsWith(_OFFLINE_COPIES) && n !== name);
  const copy = await caches.open(name), ready = await copy.match(_OFFLINE_READY);
  // Whole (x-whole). Made by the version before, which can't know of a new page or data
  // file: this version's own pages add what's missing, once.
  if (!dev && ready?.headers.get('x-whole') && (out.version !== ASSET_VERSION || ready.headers.get('x-by') === ASSET_VERSION)) return;
  for (const n of ready || dev ? [] : olds) {
    const c = await caches.open(n);
    if (!await c.match(_OFFLINE_BEHIND)) await c.put(_OFFLINE_BEHIND, new Response(String(Date.now())));
  }
  if (navigator.connection?.saveData && !olds.length) return;   // saving data: no first copy (an update is light)
  return _downloadCopy(copy, name, dev, out, !olds.length);   // in silence: nobody's waiting for it
}

async function _downloadCopy(copy, name, dev, { version, files: sums }, first) {
  // The pages, and the scripts and pictures they name. All of that version: with
  // another one out meanwhile, the next page makes its copy.
  const files = new Set(_offlineData().map(f => f.replace(/\?v=.*/, `?v=${version}`))), pages = [];
  // Small, all at once. A page this version has and the new one doesn't (404) is left out.
  const gone = r => version !== ASSET_VERSION && r.status === 404;
  const got = await Promise.all(OFFLINE_PAGES.map(async p => !dev && await copy.match(p) || _offlineGet(p, true, gone)));
  for (const [i, r] of got.entries()) {
    if (!r) continue;
    const html = await r.clone().text();
    for (const [, f] of html.matchAll(/(?:src|href)="((?!https?:|\/|data:)[^"#$]+\.(?:js|css|svg|png|webp)(?:\?[^"]*)?)"/g)) {
      if (!dev && /\.(js|css)\?/.test(f) && !f.endsWith(`?v=${version}`)) return;
      files.add(f);
    }
    pages.push([OFFLINE_PAGES[i], r]);
  }
  const kept = dev ? () => null : await _offlineKept(name, sums), get = async f => await kept(f) || await _offlineGet(f, dev);
  const sheet = [...files].find(f => f.startsWith('style.css'));
  const css = await (!dev && await copy.match(sheet) || await get(sheet)).text();
  for (const [, f] of css.matchAll(/url\((asset\/[^)]+)\)/g)) if (!/cyrillic|vietnamese|math/.test(f)) files.add(f);
  // The villains' portraits and movers (tapped in a game), and your avatar.
  files.add('asset/players/default.svg');
  files.add('asset/audio/empty-light.mp3');   // the lock-screen controls (new-game-audio.js)
  const chars = await loadCharacters();
  if (!chars.length) return;
  for (const c of chars) files.add(charImgSrc(c.name)).add(moverImgSrc(c.name));
  const me = _cachedNavAvatar(), built = me && parseAvatarRecipe(me);
  for (const f of built ? avatarLayerSrcs(built) : me ? [me] : []) if (f.startsWith('asset/')) files.add(f);

  const fill = list => Promise.all(Array.from({ length: 4 }, async () => {
    for (let f; (f = list.shift());) if (dev || !await copy.match(f)) await copy.put(f, await get(f));
  }));
  const ready = whole => copy.put(_OFFLINE_READY, new Response(String(Date.now()), { headers: { 'x-by': ASSET_VERSION, ...whole && { 'x-whole': '1' } } }));
  const list = [...files].sort((a, b) => _offlineTurn(a) - _offlineTurn(b)), opens = list.filter(f => _offlineTurn(f) <= _OFFLINE_OPENS);
  await fill(opens);
  for (const [p, r] of pages) await copy.put(p, r);
  if (first && !dev) await ready(false);   // the first copy: the pictures not there yet come from the network
  await fill(list.slice(list.findIndex(f => _offlineTurn(f) > _OFFLINE_OPENS)));
  await ready(true);
  for (const old of await caches.keys()) if (old.startsWith(_OFFLINE_COPIES) && old !== name) await caches.delete(old);
}

// While there's no connection: a tag over the menu, at its right end, on every
// page (gone with it in a game). Tapped, it says when the page's data is from
// (dataShown, db.js: the oldest of what it shows) and what can be done.
// Home has no data of its own, nor do Notifications' waiting games: the last
// time anything was fetched on this device.
let _lastFetched = null;
function _offlineWhy() {
  const page = location.pathname.split('/').pop().replace('.html', '') || 'index';
  if (page === 'new-game') return t("You're offline: you can play and save, the game uploads later.");
  // The games' copy only where it's all there is: beside it, it serves the filters.
  const at = [...dataShown].filter(([kind]) => kind !== 'games' || dataShown.size === 1).map(([, x]) => x);
  if (!at.length && _lastFetched && ['index', 'notifications'].includes(page)) at.push(_lastFetched);
  const from = !at.length ? '' : at.every(Boolean) ? t('Data updated on {date}', { date: fmtDateTime(new Date(Math.min(...at)).toISOString()) })
    : t("You're offline: this is what was here on your last visit.");
  const can = page === 'notifications' ? getCurrentUser() && (ntMode === 'games' ? t("Your games upload by themselves once you're back online.")
    : t("You can answer invitations once you're back online.")) : {
    index: at.length && t('Each page shows the data it last downloaded.'),
    tournaments: t('Offline, tournaments can only be looked at.'),
    'tournament-game': t("Play on, and save the game once you're back online.") }[page];
  return [from, can].filter(Boolean).join('<br>') || t("You're offline.");
}
function _offlineTag() {
  document.getElementById('offlineTag')?.remove();
  if (!isOffline()) return;
  document.getElementById('menu')?.insertAdjacentHTML('beforeend', `<button class="offline-tag" id="offlineTag" type="button" aria-expanded="false"><span role="status"><i aria-hidden="true">📡</i> Offline</span><span class="offline-why">${_offlineWhy()}</span></button>`);
  const tag = document.getElementById('offlineTag');
  idbGet(`${KEPT_DATA_PREFIX}at:last`).then(at => { _lastFetched = at; document.dispatchEvent(new Event('datashown')); });
  if (tag) tag.onclick = () => tag.setAttribute('aria-expanded', tag.getAttribute('aria-expanded') !== 'true');
}
// A tap anywhere else closes it, or Esc.
const _closeOfflineTag = () => document.getElementById('offlineTag')?.setAttribute('aria-expanded', 'false');
document.addEventListener('click', e => { if (!e.target.closest?.('#offlineTag')) _closeOfflineTag(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') _closeOfflineTag(); });
document.addEventListener('datashown', () => { const el = document.querySelector('#offlineTag .offline-why'); if (el) el.innerHTML = _offlineWhy(); });

if (OFFLINE_ON) {
  _offlineTag();
  window.addEventListener('online', _offlineTag);
  window.addEventListener('offline', _offlineTag);
  // Added to the home screen from the beta, it opens the beta: the release's pages can't open offline yet.
  document.querySelector('link[rel="manifest"]')?.setAttribute('href', 'asset/favicon/site-beta.webmanifest');
  if (navigator.serviceWorker && window.caches) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    // Once the page is done, one tab at a time; what fails is tried again at the next page.
    window.addEventListener('load', () => setTimeout(() => {
      if (navigator.onLine === false) return;
      const make = () => _makeOfflineCopy().catch(e => console.warn("Couldn't keep the copy for offline:", e));
      if (navigator.locks) navigator.locks.request(_OFFLINE_COPIES, { ifAvailable: true }, lock => lock && make()); else make();
    }, 3000));
    // Installed: asks the browser not to clear what's kept here (games to upload too).
    if (window.matchMedia('(display-mode: standalone)').matches) navigator.storage?.persist?.().catch(() => {});
  }
} else if (navigator.serviceWorker?.controller) {
  navigator.serviceWorker.getRegistration().then(r => r?.unregister());
  caches.keys().then(names => names.filter(n => n.startsWith(_OFFLINE_COPIES)).forEach(n => caches.delete(n)));
}
