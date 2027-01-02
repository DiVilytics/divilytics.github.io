// ── SUPABASE ──────────────────────────────────────────────────────────────────
// SUPABASE_URL and SUPABASE_ANON_KEY come from config.js (loaded earlier).

const { createClient } = supabase;
// With no connection (the beta, offline.js) the database's requests fail at
// once, instead of being tried again for seconds.
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, !IS_BETA ? {} : { global: { fetch: (url, o) =>
  navigator.onLine === false && String(url?.url || url).includes('/rest/')
    ? Promise.resolve(new Response('{"message":"offline"}', { status: 599, headers: { 'content-type': 'application/json' } }))
    : fetch(url, o) } });

// A sign-in lasts an hour, then it's renewed, which takes a connection: without
// one you're still who you were (nothing can be sent meanwhile anyway). When
// the renewal is refused instead, supabase drops the kept session, and so do we.
function _keptSession() {
  try { const s = JSON.parse(localStorage.getItem(db.auth.storageKey)); return s?.user && s.access_token ? s : null; } catch (_) { return null; }
}
if (IS_BETA) {
  const get = db.auth.getSession.bind(db.auth);
  db.auth.getSession = async () => {
    const kept = _keptSession(), asKept = { data: { session: kept }, error: null };
    if (!kept) return get();
    if (navigator.onLine === false) return asKept;
    const late = new Promise(done => setTimeout(done, 5000, asKept));
    return Promise.race([late, get().then(r => r.data.session || !_keptSession() ? r : asKept)]);
  };
}

// ── UTILITIES ─────────────────────────────────────────────────────────────────

function _esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── PAGINATION HELPERS ────────────────────────────────────────────────────────
// PostgREST caps a single response (commonly ~1000 rows). These let the client
// assemble complete result sets past that cap, no server-side RPC needed.

// Run an `.in(col, ids)` query in chunks of ids, keeping each response under the
// row cap (and the URL short), then concatenate. `build(idChunk)` returns the
// query for one chunk. Chunks run in parallel and order is NOT preserved across
// them, so sort in JS afterwards if you need a global order.
async function _fetchInChunks(ids, build, chunkSize = 150) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += chunkSize) chunks.push(ids.slice(i, i + chunkSize));
  const pages = await Promise.all(chunks.map(async chunk => {
    const { data, error } = await build(chunk);
    if (error) { console.warn('_fetchInChunks error:', error); return []; }
    return data || [];
  }));
  return pages.flat();
}

// Page through a single query past the row cap with `.range()`. `build()` must
// return a FRESH query builder each call. Returns { rows, error }, error is the
// first page error, with whatever rows were gathered before it.
async function _fetchAllRows(build, pageSize = 1000) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1);
    if (error) { console.warn('_fetchAllRows error:', error); return { rows, error }; }
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return { rows, error: null };
}

// ── PROFILE FETCH ─────────────────────────────────────────────────────────────

// Fetch a single profile row. `match` is one filter pair, e.g. { id: '...' }
// or { nickname: '...' }. Returns null on miss / error.
async function fetchProfile(match, fields = '*') {
  const [key, val] = Object.entries(match)[0];
  if (val == null) return null;
  const { data, error } = await db
    .from('profiles')
    .select(fields)
    .eq(key, val)
    .maybeSingle();
  if (error) console.warn('fetchProfile error:', error);
  return data || null;
}

// Fetch all profiles. Used by leaderboard for nickname → avatar mapping.
// Paged so the result is complete past the ~1000-row PostgREST response cap.
async function fetchAllProfiles(fields = 'nickname, avatar_url, default_avatar') {
  const { rows, error } = await _fetchAllRows(() => db.from('profiles').select(fields));
  if (error) console.warn('fetchAllProfiles error:', error);
  return rows;
}

// ── GAMES + PLAYERS HYDRATION ────────────────────────────────────────────────

// Fetch the player rows for a set of game ids, ordered by position. Returns []
// for an empty input. Used wherever we already have a list of game ids and
// want their participants (the game log, fetchGamesWithPlayers).
async function fetchPlayersForGames(ids) {
  if (!ids.length) return [];
  // Chunked so a player/character with many games never hits the row cap.
  // Callers group + sort by game, so cross-chunk order doesn't matter.
  return _fetchInChunks(ids, chunk =>
    db.from('game_players').select('*').in('game_id', chunk).order('position'));
}

// Marks the games that belong to a tournament (tournaments.js): g.tournament =
// { id, name, stage, tableNo }, or { id, name, match } for the community's
// (community-tournaments.json). The game cards show 🏟️ for them, the game
// page links back, and only the tournament changes them. Games stay as they
// are when the lookup fails.
async function attachTournaments(games) {
  const ids = games.map(g => g.id);
  if (!ids.length) return games;
  const community = _attachCommunityTournaments(games);
  try {
    const rows = await _fetchInChunks(ids, chunk => db.from('tournament_tables')
      .select('game_id, stage, table_no, tournament_id, tournaments(name)').in('game_id', chunk));
    const byGame = new Map(rows.map(r => [r.game_id, { id: r.tournament_id, name: r.tournaments?.name || '', stage: r.stage, tableNo: r.table_no }]));
    for (const g of games) if (byGame.has(g.id)) g.tournament = byGame.get(g.id);
  } catch (_) {}
  await community;
  return games;
}
// The file is read only when a game can be in it.
async function _attachCommunityTournaments(games) {
  const theirs = games.filter(g => g.source === 'competitive-1v1');
  if (!theirs.length) return;
  try {
    const byGame = new Map();
    for (const [id, x] of Object.entries(await loadCommunityTournaments()))
      for (const [n, [, , , , played]] of Object.entries(x.matches))
        for (const [game] of played || []) byGame.set(game, { id, name: x.name, match: +n });
    for (const g of theirs) if (byGame.has(g.id)) g.tournament = byGame.get(g.id);
  } catch (_) {}
}

// Fetch full game rows by id. `orderByPlayedAtDesc` returns newest first.
async function fetchGamesByIds(ids, { orderByPlayedAtDesc = false } = {}) {
  if (!ids.length) return [];
  const games = await _fetchInChunks(ids, chunk => db.from('games').select('*').in('id', chunk));
  // Order is lost across chunks, so sort in JS when the caller wants newest-first.
  // Games with no date go last.
  const at = g => (g.played_at ? new Date(g.played_at).getTime() : -Infinity);
  if (orderByPlayedAtDesc) games.sort((a, b) => (at(b) - at(a)) || 0);
  return games;
}

// Convenience: returns { games, players } for a set of ids in one trip. Only
// the official games among them and their players: solo games (variant
// 'solo', the unofficial solo variant, solo.js) have statistics of their own.
// { variant: 'solo' } returns those instead, { variant: 'any' } both.
async function fetchGamesWithPlayers(ids, opts = {}) {
  if (!ids.length) return { games: [], players: [] };
  const [games, players] = await Promise.all([
    fetchGamesByIds(ids, opts),
    fetchPlayersForGames(ids),
  ]);
  return opts.variant === 'any' ? { games, players } : gamesOfVariant({ games, players }, opts.variant ?? null);
}

// ── EVERY OFFICIAL GAME ───────────────────────────────────────────────────────
// Every official game with its seats, { id, played_at, at (ms, null when
// undated), created_at, time_unknown, time_zone, duration_minutes, num_turns,
// source, rules, tournament (a tournament table's game), seats: [{ character,
// user_id, position, is_winner }] }: Charts, the Leaderboard's and a villain's
// Matchups, the chances to win in New Game. Loaded once per visit, shared by
// everything on the page; a failed load is retried next time.
//
// Kept on the device (IndexedDB: 13,000 games are past localStorage's room)
// with the database's version (games_version(), migration of 2026-12-15): the
// same version, the copy as it is; only `added` moved, the games saved since
// the copy (10 minutes back, for seats saved just after their game); `changed`
// moved, every game again. Without the version (the migration not run yet, or
// the call failed), every game, as before.
let _officialGames = null;
let _gamesVersion  = null;   // a promise: { added, changed } or null
const _GAMES_SEL   = 'id, played_at, created_at, time_unknown, time_zone, duration_minutes, num_turns, source, rules, tournament_tables(id), game_players(character, user_id, position, is_winner)';
const _GAMES_KEY   = 'official_games_2' + STORAGE_SCOPE;   // the number: the games' shape (2: with its fmt, from games_compact)
const _GAMES_BACK  = 10 * 60 * 1000;

function gamesVersion() {
  return _gamesVersion ||= db.rpc('games_version')
    .then(({ data, error }) => (error || !data?.[0]) ? null : { added: Number(data[0].added), changed: Number(data[0].changed) })
    .catch(() => null);
}
// The version as one string, for what's computed from the games (New Game's
// chances); null without one.
async function gamesVersionKey() {
  const v = await gamesVersion();
  return v ? `${v.added}.${v.changed}` : null;
}

// The official games saved from `since` (ISO; none: all), in parallel pages
// past PostgREST's 1000-row cap.
async function _fetchOfficialGames(since = null) {
  const q = sel => { let r = db.from('games').select(sel, sel === 'id' ? { count: 'exact', head: true } : undefined).is('variant', null); return since ? r.gte('created_at', since) : r; };
  const { count, error } = await q('id');
  if (error) throw error;
  const PAGE = 1000;
  const pages = await Promise.all(Array.from({ length: Math.ceil((count || 0) / PAGE) + 1 }, (_, i) =>
    q(_GAMES_SEL).order('id').range(i * PAGE, i * PAGE + PAGE - 1)));
  const failed = pages.find(r => r.error);
  if (failed) throw failed.error;
  return pages.flatMap(r => r.data || []).map(({ game_players, tournament_tables, ...g }) => ({
    ...g, seats: game_players || [], at: g.played_at ? Date.parse(g.played_at) : null,
    tournament: Array.isArray(tournament_tables) ? tournament_tables.length > 0 : !!tournament_tables,   // one table at most: an object
  }));
}

// The same in one call (games_compact(), migrations 20261216120000 and
// 130000): each game an array, its seats arrays. Format 2 (1 until the second
// migration): a game's id is its first 12 characters (enough to tell them
// apart), the dates in seconds (1: the whole id, milliseconds). Without the
// function (the migration not run yet), the pages above. { games, fmt }: a
// copy is only merged with games of its own format (the ids must match).
async function _fetchCompactGames(since = null) {
  const { data, error } = await db.rpc('games_compact', since ? { since } : {});
  if (error || (data?.v !== 1 && data?.v !== 2)) return { games: await _fetchOfficialGames(since), fmt: 'rows' };
  const unit = data.v === 2 ? 1000 : 1;
  const ms = x => x == null ? null : x * unit;
  const iso = x => x == null ? null : new Date(x * unit).toISOString();
  return { fmt: 'compact' + data.v, games: data.games.map(([id, played, created, time_unknown, time_zone, duration_minutes, num_turns, source, rules, tournament, seats]) => ({
    id, played_at: iso(played), created_at: iso(created), time_unknown, time_zone, duration_minutes, num_turns, source, rules, tournament,
    seats: seats.map(([character, user_id, position, is_winner]) => ({ character, user_id, position, is_winner })),
    at: ms(played),
  })) };
}

// The copy on the device as it is, without asking whether it's still current
// (null without one): a page draws it at once, then loadOfficialGames().
// officialGamesUnchanged(): true once loadOfficialGames() found that copy
// current, so a page drawn from it needn't draw again.
let _officialUnchanged = false;
async function keptOfficialGames() {
  const kept = await idbGet(_GAMES_KEY);
  if (!Array.isArray(kept?.games)) return null;
  await dataKept('games');
  return kept.games;
}
const officialGamesUnchanged = () => _officialUnchanged;

function loadOfficialGames() {
  return _officialGames ||= whileDownloading((async () => {
    const v = await gamesVersion();
    if (!v) {
      const kept = navigator.onLine === false && await keptOfficialGames();
      return kept || (await _fetchCompactGames()).games;
    }
    const kept = await idbGet(_GAMES_KEY);
    let games, fmt = kept?.fmt;
    if (kept?.changed === v.changed && kept.added === v.added && Array.isArray(kept.games)) {
      games = kept.games;
      _officialUnchanged = true;
    } else if (kept?.changed === v.changed && Array.isArray(kept.games) && kept.latest) {
      const fresh = await _fetchCompactGames(new Date(Date.parse(kept.latest) - _GAMES_BACK).toISOString());
      if (fresh.fmt === kept.fmt) {
        const byId = new Map(kept.games.map(g => [g.id, g]));
        for (const g of fresh.games) byId.set(g.id, g);
        games = [...byId.values()];
      } else ({ games, fmt } = await _fetchCompactGames());   // another format since the copy: every game
    } else {
      ({ games, fmt } = await _fetchCompactGames());
    }
    if (games !== kept?.games) {
      const latest = games.reduce((m, g) => (g.created_at && (!m || g.created_at > m) ? g.created_at : m), null);
      idbSet(_GAMES_KEY, { ...v, fmt, latest, games });   // in the background; a failure only means no copy
    }
    dataFetched('games');
    return games;
  })()).catch(e => { _officialGames = null; throw e; });
}

// ── INDEXEDDB ─────────────────────────────────────────────────────────────────
// A tiny key-value store on the device, for what's too big for localStorage.
// Never throws: a missing or broken IndexedDB (private mode, an old browser)
// gives null on read and drops the write.
let _idb = null;
function _idbOpen() {
  return _idb ||= new Promise(resolve => {
    try {
      const r = indexedDB.open('divilytics', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => resolve(r.result);
      r.onerror = r.onblocked = () => resolve(null);
    } catch (_) { resolve(null); }
  });
}
async function idbGet(key) {
  const d = await _idbOpen();
  if (!d) return null;
  return new Promise(resolve => {
    try {
      const r = d.transaction('kv').objectStore('kv').get(key);
      r.onsuccess = () => resolve(r.result ?? null);
      r.onerror = () => resolve(null);
    } catch (_) { resolve(null); }
  });
}
async function idbSet(key, value) {
  const d = await _idbOpen();
  if (!d) return;
  try { d.transaction('kv', 'readwrite').objectStore('kv').put(value, key); } catch (_) {}
}
// ── KEPT DATA ─────────────────────────────────────────────────────────────────
// What a page fetched, kept on the device (IndexedDB, `data:` + key, as JSON),
// so its next opening draws it at once and works with it, while the page
// fetches it again: drawn again only when it differs.
//   const kept = await keptData(key);              { value, json } or null
//   const fresh = await freshData(key, fetch, kept);
// freshData: fetch()'s value when it differs from the copy (stored for next
// time), null when it's the same or fetch() failed (gave null or threw); so
// without a copy, null means it couldn't load. Rows the database returns in
// no set order go in a set one first (or the same data would look new).
// Dropped on sign-out (shared.js).
const KEPT_DATA_PREFIX = 'data:';
// While something newer is downloaded (a page's data; not the offline
// copy, which nobody waits for), a thin light runs around the menu (html.downloading, style.css):
// only past 0.8 s, or it would flash at every page; at the end it fades still
// running (.fading), then stops.
let _downloads = 0, _downloadTimer = null;
function whileDownloading(promise) {
  if (navigator.onLine === false) return promise;
  const lit = document.documentElement.classList;
  const after = (ms, fn) => { clearTimeout(_downloadTimer); _downloadTimer = setTimeout(fn, ms); };
  if (!_downloads++) after(800, () => { lit.add('downloading'); lit.remove('fading'); });
  const done = () => {
    if (--_downloads) return;
    lit.add('fading');
    after(1000, () => lit.remove('downloading', 'fading'));
  };
  promise.then(done, done);
  return promise;
}
// When what the page shows was last fetched, for the offline tag (offline.js):
// by kind (a key up to its ':'), the last one read. What isn't the page's own
// data doesn't count. null: kept before the dates were.
const dataShown = new Map();
function _dataShown(key, at) {
  const kind = key.split(':')[0];
  if (['profiles', 'gl_with_mode', 'oldest_game', 'boxes', 'identities'].includes(kind)) return;
  dataShown.set(kind, at);
  document.dispatchEvent(new Event('datashown'));
}
// Shown from a copy: its date.
async function dataKept(key) { _dataShown(key, await idbGet(`${KEPT_DATA_PREFIX}at:${key}`)); }
// Fetched now, the same as the copy or not.
function dataFetched(key) {
  const at = Date.now();
  idbSet(`${KEPT_DATA_PREFIX}at:${key}`, at);
  idbSet(`${KEPT_DATA_PREFIX}at:last`, at);   // anything at all (Home's offline tag)
  _dataShown(key, at);
}
// The pages' HTML copies of before (view:…, 2026-12): dropped once.
try { if (!localStorage.getItem('divilytics_views_dropped')) { idbDeletePrefix('view:'); localStorage.setItem('divilytics_views_dropped', '1'); } } catch (_) {}

async function keptData(key) {
  const json = await idbGet(KEPT_DATA_PREFIX + key);
  if (typeof json !== 'string') return null;
  await dataKept(key);
  try { return { value: JSON.parse(json), json }; } catch (_) { return null; }
}

async function freshData(key, fetch, kept = null) {
  let value = null;
  try { value = await whileDownloading(fetch()); } catch (e) { console.warn(`Couldn't load ${key}:`, e); }
  if (value == null) return null;
  dataFetched(key);
  const json = JSON.stringify(value);
  if (json === kept?.json) return null;
  idbSet(KEPT_DATA_PREFIX + key, json);
  return value;
}

// Drops every key starting with `prefix` (the views kept on sign-out, ui.js).
async function idbDeletePrefix(prefix) {
  const d = await _idbOpen();
  if (!d) return;
  try { d.transaction('kv', 'readwrite').objectStore('kv').delete(IDBKeyRange.bound(prefix, prefix + '\uffff')); } catch (_) {}
}

// Those of a period ({ from_ts, to_ts }, period-filter.js; none: all time) and
// a table size (2-6, or 'all').
function gamesIn(all, { from_ts, to_ts } = {}, n = 'all') {
  const from = from_ts && Date.parse(from_ts), to = to_ts && Date.parse(to_ts);
  return all.filter(g =>
    (!from || (g.at != null && g.at >= from && g.at < to)) &&
    (n === 'all' || g.seats.length === n));
}

// The games of one variant (null: official, 'solo') out of { games, players },
// with their players.
function gamesOfVariant({ games, players }, variant = null) {
  const kept = games.filter(g => (g.variant ?? null) === variant);
  const ids  = new Set(kept.map(g => g.id));
  return { games: kept, players: players.filter(p => ids.has(p.game_id)) };
}

// ── STATIC DATA LOADERS ──────────────────────────────────────────────────────
// Tiny cache of the JSON data files referenced from config.js. Each loader
// returns the parsed object on first call and serves the same instance on
// subsequent calls.

// A data file's address for this release (ASSET_VERSION, config.js).
const _versioned = url => `${url}?v=${ASSET_VERSION}`;

async function _fetchJson(url) {
  try {
    const r = await fetch(_versioned(url));
    if (!r.ok) { console.warn(`fetchJson ${url}: ${r.status}`); return {}; }
    return await r.json();
  } catch (e) {
    console.warn(`fetchJson ${url}:`, e);
    return {};
  }
}

// TRANSLATED DATA: one rule for every file. The English file is the default;
// `<file>.<LANG>.json` holds translated entries, and each translated entry
// replaces its English entry as a whole (never a mix of the two). Entries it
// doesn't have stay English; in English the translation file isn't read.
// `depth` says where entries sit: 1 = top-level keys (a villain's objective or
// guide), 2 = one level down (faq.json's villains.<name>).
function _mergeLocalized(base, over, depth) {
  const out = { ...base };
  for (const k of Object.keys(over)) {
    const both = depth > 1 && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])
      && over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]);
    out[k] = both ? _mergeLocalized(base[k], over[k], depth - 1) : over[k];
  }
  return out;
}

async function _fetchJsonLocalized(url, depth = 1) {
  const base = await _fetchJson(url);
  if (LANG === 'en') return base;
  try {
    const r = await fetch(_versioned(url.replace(/\.json$/, `.${LANG}.json`)));
    return r.ok ? _mergeLocalized(base, await r.json(), depth) : base;
  } catch (_) { return base; }
}

// What's new (changelog.html, and the home card's date and dot): { 'YYYY-MM-DD':
// { title, new?, improved?, fixed? } }, each group a list of items written for
// players. changelog.it.json translates entries whole, like the other files.
// Opening the page stores what it showed under CHANGELOG_SEEN_KEY: the newest
// entry's date and its number of items ('2026-10-07#9'), so an entry extended
// later the same day counts as new again. Item counts match in every language.
const CHANGELOG_SEEN_KEY = 'changelogSeen';
let _changelog = null;
// A week marked "beta": true (in English; its translation too) is still on the
// beta only: the release leaves it out. Releasing it takes the mark away.
async function loadChangelog() {
  if (!_changelog) {
    const log = await _fetchJsonLocalized(DATA_CHANGELOG_URL);
    _changelog = IS_BETA ? log : Object.fromEntries(Object.entries(log).filter(([, e]) => !e.beta));
  }
  return _changelog;
}

// An entry's fingerprint: any change to its title or points changes it.
function _changelogHash(e) {
  let h = 0;
  for (const ch of JSON.stringify([e.title, e.items])) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
}

// The stamp of a log's newest entry (a week, keyed by its Monday), the value
// stored once it's been seen: the week and its fingerprint.
function changelogStamp(log) {
  const day = Object.keys(log).sort().pop();
  return day ? `${day}#${_changelogHash(log[day])}` : null;
}

// The stamp seen last ('' = never; an old bare date counts as fully seen).
function changelogSeen() {
  try { return localStorage.getItem(CHANGELOG_SEEN_KEY) || ''; } catch (_) { return ''; }
}

// Whether an entry is newer than `seen`: a later week, or the seen week
// changed since (a point added or reworded). Nothing counts as new before a
// first visit, so a newcomer's page isn't all purple.
function changelogUnseen(day, entry, seen) {
  if (!seen) return false;
  const [seenDay, seenHash] = seen.split('#');
  return day > seenDay || (day === seenDay && seenHash != null && _changelogHash(entry) !== seenHash);
}

let _objectives = null;
async function loadObjectives() {
  if (!_objectives) _objectives = await _fetchJsonLocalized(DATA_OBJECTIVES_URL);
  return _objectives;
}

// Strategies: { villain: { url?, rev?, names? (cardLinker's `also`), groups: [{ id, title?, items: [{ term?,
// actions?, text }] }] } }. English from the community wiki (url and rev: the
// page and its version), Italian from Villainous Italia's guides. Unlike the
// other files, each language stands on its own: a villain without a text in
// yours isn't there. Shown on the villain's page.
let _strategies = null;
async function loadStrategies() {
  if (_strategies) return _strategies;
  const data = await _fetchJson(LANG === 'en' ? DATA_STRATEGIES_URL : DATA_STRATEGIES_URL.replace(/\.json$/, `.${LANG}.json`));
  if (Object.keys(data).length) _strategies = data;   // not arrived: asked again the next time
  return data;
}

// Rules F.A.Q.: { rulebooks: { id: { title, desc, intro, groups } },
// general: [{ title, intro?, items }], villains: { name: items } }, each group
// { title, intro?, items } and each item { term, text, villain?, source? }.
// Shown on faq.html (the Rules) and, a villain's, on its page. In Italian, faq.it.json (same shape) replaces what it
// covers, a rulebook or a villain at a time; what it lacks stays English.
let _faq = null;
// Tournament options (tournaments.js, the ⓘ sheet): { id: { title, paras } }
// in order, each section translated whole by tournament-help.it.json.
let _tnHelp = null;
async function loadTournamentHelp() {
  if (!_tnHelp) _tnHelp = await _fetchJsonLocalized(DATA_TOURNAMENT_HELP_URL);
  return _tnHelp;
}

// In English, general and villains come from MetaCross's errata instead
// (errata.json, _errataFaq), and errata holds its title, author and version.
async function loadFaq() {
  if (!_faq) {
    _faq = await _fetchJsonLocalized(DATA_FAQ_URL, 2);
    if (LANG === 'en') {
      try { Object.assign(_faq, _errataFaq(await _fetchJson(DATA_ERRATA_URL))); }
      catch (err) { console.error('errata.json', err); }   // the translated F.A.Q. stays
    }
  }
  return _faq;
}

// errata.json as F.A.Q. topics. General: the introduction's sections, then the
// Notes not tied to a card (long rules split by _rulePills). A villain: the setup
// (objectives, notes), its special mechanics, Recipe Pages and the like, then
// every card of the Villain and Fate decks, then the notes about the villain.
// A card item adds marks (the document's *, **, ***, +, !, (?)), meta (deck
// line: copies, cost, type, strength), notes and links; items carry `group`
// (their heading on the villain's page). Paragraphs are split by \n.
// A long rule (not a card) in smaller pills: its paragraphs, a few at a time up
// to about RULE_PILL characters. An example, a "Similarly"/"However" follow-up,
// or what comes after a line ending in a colon stays with the paragraph before
// (up to twice that size);
// an "Important:" paragraph is a pill of its own. Every pill after the first
// keeps the rule's name with its position, the first one too ("Fate decks (1/3)").
// A rule with no name of its own takes its section's.
const RULE_PILL = 500;
function _rulePills(term, paras) {
  paras = paras.filter(p => p.trim());
  if (!paras.length) return [];
  const chunks = [];
  for (const p of paras) {
    const prev = chunks[chunks.length - 1];
    const important = /^Important:/.test(p);
    const attached = prev && !prev.important && !important &&
      (/^(For example|Another example|Example|Similarly|However|Likewise|Note that)\b/.test(p) || /:\s*$/.test(prev.paras[prev.paras.length - 1]));
    const size = prev ? prev.paras.join('').length : 0;
    if (prev && !important && !prev.important && size + p.length <= (attached ? 2 * RULE_PILL : RULE_PILL)) prev.paras.push(p);
    else chunks.push({ important, paras: [p] });
  }
  const plain = chunks.filter(c => !c.important);
  return chunks.map(c => ({
    term: c.important ? t('Important') : plain.length > 1 ? `${term} (${plain.indexOf(c) + 1}/${plain.length})` : term,
    text: (c.important ? [c.paras[0].replace(/^Important:\s*/, ''), ...c.paras.slice(1)] : c.paras).join('\n'),
  }));
}

// "Getting vs. Gaining Strength" -> "Getting vs Gaining Strength".
const _vs = s => s.replace(/\bvs\./g, 'vs');
// A general note's title: its subject when it starts with one ("How To Use The
// Life Potion: ..."), else Note.
function _noteTitle(n) {
  const m = n.match(/^([^:.]{3,60}):\s+(.+)$/s);
  return m ? { term: m[1], text: m[2] } : { term: t('Note'), text: n };
}

function _errataFaq(e) {
  const links = e.links || [];
  const linksFor = text => links.filter(l => l.text && text.includes(l.text));
  // Symbology is left out: each card shows its marks as labels (faq.js).
  const general = e.introduction.filter(sec => sec.title !== 'Symbology').map(sec => ({
    title: _vs(sec.title),
    items: [
      ..._rulePills(_vs(sec.title), sec.paragraphs),
      ...sec.subsections.flatMap(sub => _rulePills(_vs(sub.title), sub.paragraphs)),
    ],
  }));
  const notes = [...(e.notes_important || []).map(n => ({ term: 'Important', text: n })),
                 ...(e.general_notes || []).map(n => ({ ..._noteTitle(n), links: linksFor(n) }))];
  if (notes.length) general.push({ title: 'Notes', items: notes });
  const villains = {};
  for (const [name, v] of Object.entries(e.villains)) {
    const items = [];
    for (const o of v.objectives) {
      const [label, ...rest] = o.split(/(?<=Objective):\s*/);
      items.push({ group: 'Setup', term: label, text: rest.join(': ') || o });
    }
    for (const n of v.notes) items.push({ group: 'Setup', term: t('Setup'), text: n });
    for (const m of v.mechanics)
      items.push(..._rulePills(m.name, m.text.split('\n')).map((p, i) => ({ ...p, group: m.section || 'Special rules', marks: i ? [] : m.marks })));
    for (const p of v.pages || [])
      items.push(..._rulePills(`${p.number}. ${p.name}`, p.text.split('\n')).map((x, i) => ({ ...x, group: p.section || 'Pages', marks: i ? [] : p.marks })));
    for (const c of v.cards) {
      const meta = [typeof c.copies === 'number' && tn(c.copies, '{n} copy', '{n} copies'), c.cost !== '-' && `${t('Cost')} ${c.cost}`, c.type,
                    c.strength !== '-' && `${t('Strength')} ${c.strength}`].filter(Boolean).join(' · ');
      // The document names no source card by card; ** and *** mean the card
      // itself was updated in a later printing.
      const updated = c.marks.includes('**') || c.marks.includes('***');
      const group = c.deck ? `${c.deck[0].toUpperCase()}${c.deck.slice(1)} deck` : c.section || 'Special cards';
      items.push({ group, term: c.name, text: c.text,
                   marks: c.marks, meta, notes: c.notes || [], links: (c.notes || []).flatMap(linksFor), card: true,
                   source: updated ? t('Updated card (later printing)') : undefined });
    }
    for (const n of v.villain_notes || []) items.push({ group: 'Notes', term: t('Note'), text: n, links: linksFor(n) });
    villains[name] = items;
  }
  return { general, villains, errata: { title: e.title, author: e.author, version: e.version, url: e.url } };
}

// Villain Guides from the game boxes: { villain: { objective?, sections: [{ title,
// text }] } }; `objective` explains the objective (objectives.json), texts split
// paragraphs by blank lines. Translated per villain (villain-guides.it.json).
let _guides = null;
async function loadVillainGuides() {
  if (!_guides) _guides = await _fetchJsonLocalized(DATA_GUIDES_URL);
  return _guides;
}

// The competitive community's tournaments (tournament-community.js): their brackets, over the log's games.
let _communityTours = null;
async function loadCommunityTournaments() {
  if (!_communityTours) _communityTours = await _fetchJson(DATA_COMMUNITY_TOURS_URL);
  return _communityTours;
}

// Villain decks from the Disney Villainous Wiki: name -> [{ name, count, type }].
let _decks = null;
async function loadVillainDecks() {
  if (!_decks) _decks = await _fetchJson(DATA_DECKS_URL);
  return _decks;
}

// Card names in the current language: { villain: { 'English name': 'translated' } }
// (card-names.it.json, from the Villainous Italia card list). Empty in English;
// any name or villain it lacks is shown in English.
let _cardNames = null;
async function loadCardNames() {
  if (LANG === 'en') return {};
  if (!_cardNames) _cardNames = await _fetchJson(DATA_CARD_NAMES_URL.replace('{lang}', LANG));
  return _cardNames;
}

// Card texts in the current language, same shape as the names (card-texts.it.json,
// transcribed from the Italian cards). Empty in English; missing cards stay English.
let _cardTexts = null;
async function loadCardTexts() {
  if (LANG === 'en') return {};
  if (!_cardTexts) _cardTexts = await _fetchJson(DATA_CARD_TEXTS_URL.replace('{lang}', LANG));
  return _cardTexts;
}

let _boxInfo = null;
async function loadBoxInfo() {
  if (!_boxInfo) _boxInfo = await _fetchJson(DATA_BOX_INFO_URL);
  return _boxInfo;
}

let _charExtraBoxes = null;
async function loadCharacterExtraBoxes() {
  if (!_charExtraBoxes) _charExtraBoxes = await _fetchJson(DATA_CHARACTER_EXTRA_BOXES_URL);
  return _charExtraBoxes;
}

// ── CHARACTER CACHE ───────────────────────────────────────────────────────────

// Kept on the device for the release (ASSET_VERSION): a page uses the copy at
// once and fetches the table in the background for the next one, so a villain
// added to the table shows from the visit after. No copy: the table, as before.
let _chars = null;
const _CHARS_KEY = 'characters_1' + STORAGE_SCOPE;

async function _fetchCharacters() {
  const { data, error } = await db.from('characters').select('*').order('sort_order');
  if (error) {
    console.error('Failed to load characters:', error.message);
    return null;
  }
  idbSet(_CHARS_KEY, { v: ASSET_VERSION, rows: data || [] });
  return data || [];
}

async function loadCharacters() {
  if (_chars) return _chars;
  const kept = await idbGet(_CHARS_KEY);
  const fresh = kept?.v === ASSET_VERSION && Array.isArray(kept.rows) ? null : _fetchCharacters();
  const [rows, extraBoxes] = await Promise.all([fresh || kept.rows, loadCharacterExtraBoxes()]);
  if (!fresh) _fetchCharacters();   // the next visit's copy
  if (!rows) return [];
  // `extraBoxes` decorates every character with the additional boxes it's
  // reprinted into (character-extra-boxes.json), so callers get it for free.
  _chars ||= rows.map(c => ({ ...c, extraBoxes: extraBoxes[c.name] || [] }));
  return _chars;
}
