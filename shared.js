// ── LIVE GAME STATE ───────────────────────────────────────────────────────────
//
// In-memory state + localStorage persistence for an in-progress recorded game.
// new-game.js drives all the writes; shared.js's nav badge only reads.
// DOM tickers (the 1s clock and the periodic save) live in new-game.js.
const liveGame = (() => {
  // KEY and MAX_AGE_MS come from config.js (loaded earlier).
  const KEY        = LIVE_GAME_KEY;
  const MAX_AGE_MS = LIVE_GAME_MAX_AGE_MS;

  let _start      = null;        // ms since epoch when current run began (null = paused/never)
  let _turns      = 0;
  let _exactDurMs = null;        // captured at stopLive, used to seed next run
  let _hasSession = false;       // true once a real game has been started

  const _hooks = { start: [], stop: [], turnBump: [], close: [] };

  return {
    KEY,
    MAX_AGE_MS,

    // queries
    get hasSession() { return _hasSession; },
    get startedAt()  { return _start; },
    get isRunning()  { return _start != null; },
    get isPaused()   { return _hasSession && _start == null; },
    get turns()      { return _turns; },
    get elapsedMs()  { return _start != null ? Date.now() - _start : 0; },
    get exactDurMs() { return _exactDurMs; },

    // mutators (caller wires DOM)
    markStarted(startTs) { _start = startTs; _hasSession = true; _exactDurMs = null; },
    markStopped(durMs)   { _exactDurMs = durMs; _start = null; },
    setTurns(n)          { _turns = n; },
    bumpTurns(delta) {
      _turns = Math.max(1, _turns + delta);   // the current round: never below 1
      this.emit('turnBump');
    },

    // event hooks
    on(name, fn) { _hooks[name]?.push(fn); },
    emit(name)   { _hooks[name]?.forEach(fn => fn()); },

    // persistence, `extras` carries the form/slot data that only new-game.js knows
    persist(extras = {}) {
      if (!_hasSession) return;
      try {
        localStorage.setItem(KEY, JSON.stringify({
          saved:       Date.now(),
          liveStart:   _start,
          liveTurns:   _turns,
          isLive:      _start != null,
          fDurExactMs: _exactDurMs,
          ...extras,
        }));
      } catch (_) {}
    },
    clear() {
      _start      = null;
      _turns      = 0;
      _exactDurMs = null;
      _hasSession = false;
      localStorage.removeItem(KEY);
    },
    // Returns the saved snapshot, or null if absent / stale / invalid.
    loadSaved() {
      let s;
      try { s = JSON.parse(localStorage.getItem(KEY)); } catch (_) { return null; }
      if (!s || !s.slots || !s.slots.length) return null;
      if (Date.now() - s.saved > MAX_AGE_MS)  return null;
      // Running for 48h: someone forgot to pause and stopped playing long ago.
      if (s.liveStart && Date.now() - s.liveStart > MAX_AGE_MS) return null;
      if (!s.liveStart && !s.fDurExactMs)     return null;
      return s;
    },
    restoreFrom(state) {
      _hasSession = true;
      _start      = state.liveStart   || null;
      _turns      = state.liveTurns   || 0;
      _exactDurMs = state.fDurExactMs || null;
    },
  };
})();

// Cross-tab sync: another tab may have started/stopped a game (the menu's dot).
window.addEventListener('storage', e => {
  if (e.key === liveGame.KEY) paintMenu();
});

// ── AUTH ──────────────────────────────────────────────────────────────────────

let _currentUser    = null;
let _currentProfile = null;
let _profileLoadFailed = false;  // true when the last fetch errored (likely offline), don't prompt for nickname
let _authChangeHook = null;
let _authResolved   = false;     // true once the session check has actually run

// Cache the signed-in nav avatar so the first paint (before the async session
// check) shows it instead of the guest button, avoids a guest→avatar flash on
// every page load for returning users.
const NAV_AUTH_LS = 'divilytics:navAvatar';
function _cachedNavAvatar() {
  try { return localStorage.getItem(NAV_AUTH_LS) || null; } catch (_) { return null; }
}
function _setCachedNavAvatar(src) {
  try {
    if (src) localStorage.setItem(NAV_AUTH_LS, src);
    else     localStorage.removeItem(NAV_AUTH_LS);
  } catch (_) {}
}

async function initAuth(onChange) {
  _authChangeHook = onChange;
  _injectNicknameModal();
  _updateAuthUI();  // render sign-in button immediately, before async session check

  const { data: { session } } = await db.auth.getSession();
  _authResolved = true;
  if (session?.user) {
    _currentUser = session.user;
    // Your kept profile at once, checked in the background: a change (another
    // device) redraws the menu and tells the page, as a sign-in would.
    const kept = _keptProfile(session.user.id);
    if (kept) {
      _currentProfile = kept;
      _loadProfile().then(p => {
        if (_profileLoadFailed) { _currentProfile = kept; return; }   // offline: the kept one stays
        if (JSON.stringify(p) === JSON.stringify(kept)) return;
        _updateAuthUI();
        if (_authChangeHook) _authChangeHook(_currentUser, _currentProfile);
      });
    } else {
      await _loadProfile();
    }
    refreshNotificationCount();   // no wait: the page goes on
    loadPush();                   // push.js
  } else {
    _setCachedNavAvatar(null);   // not logged in, drop any stale cached avatar
  }

  db.auth.onAuthStateChange(async (event, session) => {
    if (IS_BETA && !session && event !== 'SIGNED_OUT' && _keptSession()) return;   // no connection to renew it (db.js)
    _authResolved = true;
    const prevId = _currentUser?.id;
    _currentUser = session?.user || null;

    if (_currentUser && _currentUser.id !== prevId) {
      await _loadProfile();
      refreshNotificationCount();
      loadPush();
    }
    if (!_currentUser) { _currentProfile = null; _setCachedNavAvatar(null); _keepProfile(null); }

    _updateAuthUI();

    if (event === 'SIGNED_IN' && _currentUser && !_currentProfile && !_profileLoadFailed) {
      _openNicknameModal();
    }

    if (_authChangeHook) _authChangeHook(_currentUser, _currentProfile);
    waitingGamesAuth();   // waiting-games.js
  });

  _updateAuthUI();
  waitingGamesAuth();

  // Force nickname setup if logged in but no profile yet
  // (e.g. user closed the tab before finishing setup and came back).
  // Skip when the profile fetch errored, likely offline with a cached page,
  // and we can't tell whether a profile actually exists.
  if (_currentUser && !_currentProfile && !_profileLoadFailed) {
    _openNicknameModal();
  }

  return { user: _currentUser, profile: _currentProfile };
}

async function _loadProfile() {
  if (!_currentUser) return null;
  const { data, error } = await db
    .from('profiles')
    .select('*')
    .eq('id', _currentUser.id)
    .maybeSingle();
  if (error) {
    console.warn('_loadProfile error:', error);
    _profileLoadFailed = true;
    _currentProfile = null;
  } else {
    _profileLoadFailed = false;
    _currentProfile = data || null;
    if (data) _keepProfile(data);
  }
  return _currentProfile;
}

// Your profile kept on the device (localStorage, with your id): a page opens
// signed in at once, without waiting for it (initAuth), and checks it after.
// Dropped on sign-out.
const PROFILE_LS = 'divilytics_profile' + STORAGE_SCOPE;
function _keepProfile(p) {
  try {
    if (p) localStorage.setItem(PROFILE_LS, JSON.stringify(p));
    else   localStorage.removeItem(PROFILE_LS);
  } catch (_) {}
}
function _keptProfile(userId) {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_LS) || 'null');
    return p?.id === userId ? p : null;
  } catch (_) { return null; }
}

function getCurrentUser()    { return _currentUser; }
function getCurrentProfile() { return _currentProfile; }

// Best-guess sign-in status for a synchronous first paint: the real value once
// the session check has resolved, otherwise the kept avatar's hint ("was
// signed in last time"). Lets UI render the right state immediately; if the
// cache is wrong it self-corrects on the next render after auth resolves.
function isLikelySignedIn() {
  return _authResolved ? !!_currentUser : !!_cachedNavAvatar();
}

const _preSignInHooks = [];
function onBeforeSignIn(fn) { _preSignInHooks.push(fn); }

// Navigate to the dedicated sign-in page, remembering where to return after
// the OAuth round-trip (sign-in.js).
function goToSignIn() {
  for (const fn of _preSignInHooks) { try { fn(); } catch (_) {} }
  const returnTo = encodeURIComponent(window.location.href);
  window.location.href = `sign-in.html?returnTo=${returnTo}`;
}

// A live game's time: 05:09, or 1:05:09 from the first hour.
function fmtElapsed(ms) {
  const s   = Math.max(0, Math.floor(ms / 1000));
  const h   = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = n => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

// Opened from its icon; an iPhone or iPad.
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);   // iPadOS reports a Mac

// Notifications on this device (push.js, the beta) off, from the release too:
// whose they are is kept under PUSH_KEY, or 'off' (chosen: turned off in Account,
// where they stay off for the next sign-in too).
const PUSH_KEY = 'divilytics_push';
async function dropPush(chosen = false) {
  try {
    const key = localStorage.getItem(PUSH_KEY);
    if (chosen) localStorage.setItem(PUSH_KEY, 'off');
    if (!key || key === 'off') return;
    if (!chosen) localStorage.removeItem(PUSH_KEY);
    const sub = await (await navigator.serviceWorker?.getRegistration('/beta/'))?.pushManager?.getSubscription();
    if (!sub) return;
    // An address left in the database goes at the next notification (it answers "gone").
    await Promise.allSettled([db.rpc('remove_push_device', { endpoint: sub.endpoint }), sub.unsubscribe()]);
  } catch (e) { console.warn('push off:', e); }
}

// With games still to upload, it asks first (they stay on the device, waiting-games.js).
async function signOut() {
  const n = IS_BETA ? waitingGames().length : 0;
  if (!n) return _signOut();
  openConfirmSheet({
    id: 'signOutOverlay', title: _waitingLabel(n), confirmLabel: t('Sign out'),
    bodyHTML: `<p class="confirm-text">${t('Only on this phone for now: to upload, sign in again with this account.')}</p>`,
    onConfirm: _signOut,
  });
}
async function _signOut() {
  await dropPush();
  await db.auth.signOut();
  idbDeletePrefix(KEPT_DATA_PREFIX);   // the pages' data kept for a quick open (keptData, db.js)
  _keepProfile(null);
  _currentUser    = null;
  _currentProfile = null;
  forgetMenu();
  _updateAuthUI();
  if (_authChangeHook) _authChangeHook(null, null);
}

// Your avatar kept for the menu (menu.js), dropped once surely signed out.
function _updateAuthUI() {
  if (_currentUser) _setCachedNavAvatar(resolveAvatar(_currentProfile));
  else if (_authResolved) _setCachedNavAvatar(null);
  _paintNotifCount();
}

// ── NOTIFICATIONS ─────────────────────────────────────────────────────
// Your open invitations to games you played (pending players, PLAYERS_SPEC.md)
// and to tournament names (an organizer's):
// their count on the menu (menu.js). Counted once per
// page once signed in (refreshNotificationCount: again after an answer).
// On the beta, with the games waiting on this device to upload, and those
// uploaded (waiting-games.js).
let _notifCount = 0, _notifCounted = false;   // counted: until then the menu keeps the last count
const _notifTotal = () => _notifCount + (typeof waitingNotifCount === 'function' ? waitingNotifCount() : 0);   // its file loads after this one
async function refreshNotificationCount() {
  if (!_currentUser) _notifCount = 0;
  else {
    // Games you were named in, and tournament names you were invited to.
    const [games, tours] = await Promise.all([
      db.from('pending_invites').select('id', { count: 'exact', head: true }).eq('invited_user', _currentUser.id),
      db.from('tournament_invites').select('id', { count: 'exact', head: true }).eq('invited_user', _currentUser.id),
    ]);
    _notifCount = (games.error ? 0 : games.count || 0) + (tours.error ? 0 : tours.count || 0);
  }
  _notifCounted = true;
  refreshMenuTours();
  _paintNotifCount();
}
function _paintNotifCount() {
  const n = _notifTotal();
  if (_authResolved && (n || _notifCounted)) keepMenuNotif(n);
  paintMenu();
  if (typeof ntPaintSwitch === 'function') ntPaintSwitch();   // notifications.js
}

// ── TEXT SIZE ─────────────────────────────────────────────────────────────────
// Text size: Small, Medium (default) or Large, kept in localStorage like the
// theme. The scale is CSS (--ts); a 'resize' event re-runs the layouts that
// measure text (the New Game legend, the game cards' details line, the buttons'
// lines, the scatter's dots).
function setTextSize(size) {
  if (size !== 'small' && size !== 'large') size = 'medium';
  if (size === 'medium') delete document.documentElement.dataset.text;
  else document.documentElement.dataset.text = size;
  try { localStorage.setItem('textSize', size); } catch (_) {}
  _paintMenuSettings();   // menu.js
  window.dispatchEvent(new Event('resize'));
}

// The menu again, now with avatar.js, before the session check.
_updateAuthUI();

// ── KEYBOARD ─────────────────────────────────────────────────────────────────
// Single-key shortcuts, the same in both languages: a letter per page, 1 2 for
// the language, [ ] \ for the theme, ; ' for the text size, / for the page's
// search box, ← → for its tabs on top (pageArrow), ? for the list of them all,
// and Escape to close what's on top.
// Keys typed in a field are left alone, so phones (whose only keyboard is the
// on-screen one, in a field) never trigger them; Cmd / Ctrl combinations stay
// the browser's; media keys (headphones, clickers: the live game's controls,
// new-game-audio.js) aren't characters, so they never match. The match is on
// the character typed, so it follows the keyboard layout.

// In the help list: Home and Account with the settings (as in the menu), the others under
// Pages: the menu's entries (menu.js), a gap between one and the next, Play
// first as on the home page.
const _KBD_PAGES = [
  ['h', 'index.html',       'Home'],
  ['n', 'new-game.html',    'New Game', { gapAfter: true }],
  ['g', 'game-log.html',    'Games'],
  ['t', 'tournaments.html', 'Tournaments', { gapAfter: true }],
  ['l', 'leaderboard.html', 'Leaderboard'],
  ['c', 'charts.html',      'Charts'],
  ['p', 'players.html',     'Players', { gapAfter: true }],
  ['v', 'villains.html',    'Villains'],
  ['f', 'faq.html',         'Rules and F.A.Q.', { gapAfter: true }],
  ['m', 'profile.html',     'Profile'],
  ['r', 'notifications.html', 'Notifications'],
  ['a', 'account.html',     'Account'],   // in the help list, with the settings
];
// The beta first, then in the order of the menu's settings: theme, text size,
// language. The help list leaves a gap between the groups.
const _kbdSettingGroup = k => '[]\\'.includes(k) ? 'theme' : '-0='.includes(k) ? 'text' : k === 'b' ? 'beta' : 'lang';
const _KBD_SETTINGS = [
  // The other version: Account's Join / Leave the beta (lang.js), the same page.
  ['b',  IS_BETA ? 'Leave the beta' : 'Join the beta', () => switchBeta()],
  ['[',  'Light theme', () => setTheme('light')],
  [']',  'Dark theme',  () => setTheme('dark')],
  ['\\', 'Auto theme',  () => setTheme('auto')],
  ['-',  'Small text',  () => setTextSize('small')],
  ['0',  'Medium text', () => setTextSize('medium')],
  ['=',  'Large text',  () => setTextSize('large')],
  ['e',  'English',     () => setLang('en')],
  ['i',  'Italiano',    () => setLang('it')],
];

function _isTextField(el) {
  return el instanceof Element && (el.isContentEditable || el.matches('input, textarea, select'));
}

// The bare page you're on does nothing; a page with a query (a villain, a
// player, an F.A.Q. topic) goes back to its main view.
function _goToPage(file) {
  const here = location.pathname.split('/').pop() || 'index.html';
  if (here === file && !location.search) return;
  if (file === 'account.html' && _authResolved && !_currentUser) {
    if (here !== 'sign-in.html') goToSignIn();
    return;
  }
  // Closed first, so going Back to this page doesn't show them still open.
  _toggleKbdHelp(false);
  _closePopups();
  closeMenu();
  location.href = file;
}

// The search box in the page header (Game Log, Villains, Players, F.A.Q.),
// when it's there and ready.
function _pageSearchBox() {
  const input = document.querySelector('.page-header .cs-search input');
  return input && !input.disabled && input.offsetParent ? input : null;
}

// A pop-up open with fields in it, or with no × (one to answer).
const _popupKeepsKeys = () => [...document.querySelectorAll('.overlay.open')].some(o =>
  o.classList.contains('no-drag') || !o.querySelector('.sheet-close') || o.querySelector('input, textarea, select'));

// The pop-ups closed, as by their × (before the page's search box, or another page).
function _closePopups() {
  if (document.querySelector('.avatar-lightbox.open')) closeAvatarLightbox();
  [...document.querySelectorAll('.overlay.open')].reverse().forEach(_closeSheetByDrag);
}

function _kbdHelpOpen() {
  return !!document.getElementById('kbdHelp')?.classList.contains('open');
}

// The list of shortcuts: the "Tap to continue" look (New Game), on top of the
// page; a click anywhere closes it. Settings keys work under it, to try them.
function _toggleKbdHelp(open = !_kbdHelpOpen()) {
  let el = document.getElementById('kbdHelp');
  if (!open) { el?.classList.remove('open'); return; }
  if (!el) {
    // ⏯︎ is drawn smaller than ⏮︎ ⏭︎ in most fonts: enlarged to match them.
    const row = (key, label, gap) => `<div class="kbd-help-row${gap ? ' gap-after' : ''}"><kbd>${key === '⏯︎' ? `<span class="kbd-pp">${key}</span>` : _esc(key)}</kbd><span>${_esc(label)}</span></div>`;
    const group = (title, rows, note = '') =>
      `<section class="kbd-help-group"><div class="kbd-help-lbl">${_esc(title)}</div>${rows.map(r => row(...r)).join('')}${note ? `<p class="kbd-help-note">${_esc(note)}</p>` : ''}</section>`;
    el = document.createElement('div');
    el.id = 'kbdHelp';
    el.className = 'kbd-help';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', t('Keyboard shortcuts'));
    el.innerHTML = `
      <div class="kbd-help-card">
        <div class="kbd-help-ico">⌨️</div>
        <div class="kbd-help-title">${_esc(t('Keyboard shortcuts'))}</div>
        <div class="kbd-help-groups">
          <div class="kbd-help-col">
          ${group(t('Pages'), _KBD_PAGES.filter(([k]) => k !== 'h' && k !== 'a').map(([k, , label, o]) => [k.toUpperCase(), t(label), o?.gapAfter]))}
          ${group(t('During a game'), [['⏯︎', t('Pause or resume the timer')], ['⏮︎', t('Previous round')], ['⏭︎', t('Next round')]],
                  t('Media keys, headphones and Bluetooth clickers, on New Game.'))}
          </div>
          <div class="kbd-help-col">
          ${group(t('Home and settings'), [['H', t('Home'), true], ['A', t('Account')], ..._KBD_SETTINGS.map(([k, label], i, all) => [k.toUpperCase(), t(label), i + 1 < all.length && _kbdSettingGroup(k) !== _kbdSettingGroup(all[i + 1][0])])])}
          ${group(t('Other'), [['/', t('Search box')], ['←', t('Previous tab')], ['→', t('Next tab')], ['?', t('This list')]])}
          </div>
        </div>
        <div class="kbd-help-foot">${row('Esc', t('Close pop-up, or leave text field'))}</div>
      </div>`;
    el.addEventListener('click', () => _toggleKbdHelp(false));
    document.body.appendChild(el);
  }
  el.classList.add('open');
}

// The button a click left focused gets the browser's outline at the first key, as
// if chosen: dropped, but kept for who moves with Tab, to go on from there.
let _byTab = false;
document.addEventListener('pointerdown', () => { _byTab = false; }, true);
document.addEventListener('keydown', e => { if (e.key === 'Tab') _byTab = true; }, true);

function dropClickFocus() {
  if (!_byTab && !_isTextField(document.activeElement)) document.activeElement?.blur();
}

// Escape closes one thing, the topmost: this list, the avatar zoom, a sheet
// (as dragging it down does, ui.js), the menu's list. With nothing open it
// leaves the text field, so the shortcuts work again.
function _escape() {
  if (_kbdHelpOpen()) { _toggleKbdHelp(false); return true; }
  if (document.querySelector('.avatar-lightbox.open')) { closeAvatarLightbox(); dropClickFocus(); return true; }
  const sheets = document.querySelectorAll('.overlay.open');
  const sheet = sheets[sheets.length - 1];
  if (sheet) {
    const closed = !sheet.classList.contains('no-drag') && _closeSheetByDrag(sheet);
    if (closed) dropClickFocus();
    return closed;
  }
  if (closeMenu()) return true;
  const el = document.activeElement;
  if (_isTextField(el)) { el.blur(); return true; }
  return false;
}

function _kbdAction(key) {
  const page = _KBD_PAGES.find(([k]) => k === key);
  if (page) return () => _goToPage(page[1]);
  const setting = _KBD_SETTINGS.find(([k]) => k === key);
  if (setting) return setting[2];
  if (key === '?') return () => _toggleKbdHelp();
  if (key === '/') {
    // Only where there's a search box, so elsewhere / stays the browser's
    // (Firefox's quick find).
    const input = _pageSearchBox();
    return input && (() => { _toggleKbdHelp(false); _closePopups(); input.focus(); input.select(); });
  }
  return null;
}

document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing) return;
  if (e.key === 'Escape') { if (_escape()) e.preventDefault(); return; }
  if (e.repeat || e.metaKey || (e.ctrlKey && !e.getModifierState('AltGraph'))) return;
  if (e.key.length !== 1 || _isTextField(e.target)) return;
  // Alt + a letter or digit is the browser's menus (Windows) or a special
  // character (Mac); Alt / AltGr with a symbol is how some layouts type [ ] \.
  const alnum = /^[a-z0-9]$/i.test(e.key);
  if (alnum && e.altKey) return;
  const key = alnum ? e.key.toLowerCase() : e.key, action = _kbdAction(key);
  // Over a pop-up too: the theme and the text size always, the rest unless it
  // has something to fill in or to answer, which a stray key would lose.
  if (!action || (_popupKeepsKeys() && !['theme', 'text'].includes(_kbdSettingGroup(key)))) return;
  e.preventDefault();
  action();
});

// ← / → the page's tabs on top, round the list: a page that has them defines
// pageArrow(dir), dir -1 or 1, false when they aren't shown (New Game's Play
// now / Past game, the Leaderboard's Villains / Players, a tournament's
// Players / Tables / Standings, the Notifications' Received / Sent, the Charts). Not in a
// text field (nor a <select>, which takes the arrows itself), nor under a
// pop-up or a tour (which takes them first).
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || _isTextField(e.target)) return;
  if (typeof pageArrow !== 'function' || document.querySelector('.overlay.open, .avatar-lightbox.open, .kbd-help.open')) return;
  if (pageArrow(e.key === 'ArrowRight' ? 1 : -1) !== false) e.preventDefault();
});
// A segmented control's next or previous button (round), clicked as a tap
// would; false if it isn't shown.
function segArrow(seg, dir) {
  if (!seg?.offsetParent) return false;
  const btns = [...seg.querySelectorAll('.seg-btn')].filter(b => b.offsetParent && !b.disabled);
  const i = btns.findIndex(b => b.classList.contains('on'));
  if (!btns.length) return false;
  btns[(i + dir + btns.length) % btns.length].click();
}

// ── NICKNAME MODAL ────────────────────────────────────────────────────────────

let _nickMode      = 'create';  // 'create' | 'update'
let _nickOnSuccess = null;      // optional callback(newNick)

function _injectNicknameModal() {
  if (document.getElementById('nicknameOverlay')) return;
  const tpl = document.createElement('div');
  tpl.innerHTML = `
    <div class="overlay" id="nicknameOverlay">
      <div class="sheet">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h3 id="nickModalTitle">${t('Choose your nickname and avatar')}</h3>
        </div>
        <div class="sheet-body">
          <p id="nickModalHint" class="modal-hint">
            ${t("Your nickname identifies you on game records and the leaderboard, with your avatar beside it. You can change both later from your Account page.")}
          </p>
          <div class="err" id="nickErr"></div>
          <div class="nick-identity">
            <img class="acct-identity-avatar nick-avatar-preview" id="nickAvatarPreview" src="asset/players/default.svg" alt="">
            <div class="field">
              <label>${t('Nickname')}</label>
              <input type="text" id="nickInput" maxlength="30" placeholder="${t('Nickname')}" autocomplete="off">
            </div>
          </div>
          <div class="field" id="nickAvatarField">
            <label>${t('Avatar')}</label>
            <div class="avatar-picker" id="nickAvatarPicker"></div>
          </div>
        </div>
        <div class="sheet-footer">
          <button class="btn btn-primary" id="nickSaveBtn" onclick="_saveNickname()">${t('Save')}</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(tpl.firstElementChild);
}

function _openNicknameModal(onSuccess) {
  _nickMode = 'create';
  _nickOnSuccess = onSuccess || null;
  if (!document.getElementById('nicknameOverlay')) return;
  document.getElementById('nicknameOverlay').classList.add('no-drag');   // required: no dragging it away
  document.getElementById('nickModalTitle').textContent = t('Choose your nickname and avatar');
  document.getElementById('nickModalHint').textContent  = t("Your nickname identifies you on game records and the leaderboard, with your avatar beside it. You can change both later from your Profile page.");
  document.getElementById('nickInput').value = '';
  _buildNickAvatarPicker();
  document.getElementById('nickSaveBtn').textContent = t('Save');
  clearError('nickErr');
  openOverlay('nicknameOverlay');
  setTimeout(() => document.getElementById('nickInput')?.focus(), 120);
}

// A new profile also picks its avatar, under the nickname: the preset images,
// as on the account page (building one stays there). None picked = the default.
let _nickAvatar = null;

function _buildNickAvatarPicker() {
  _nickAvatar = null;
  const preview = document.getElementById('nickAvatarPreview');
  preview.src = 'asset/players/default.svg';
  preview.style.display = '';
  document.getElementById('nickAvatarField').style.display = '';
  const picker = document.getElementById('nickAvatarPicker');
  picker.innerHTML = '';
  for (let i = 1; i <= AVATAR_PRESET_COUNT; i++) {
    const img = document.createElement('img');
    img.className = 'avatar-option';
    img.src = img.dataset.value = presetAvatarSrc(i);
    img.alt = t('Player {n}', { n: i });
    img.onerror = () => { img.src = 'asset/players/default.svg'; };
    img.onclick = () => {   // a second tap on the picked one drops it
      _nickAvatar = _nickAvatar === img.dataset.value ? null : img.dataset.value;
      picker.querySelectorAll('.avatar-option').forEach(el => el.classList.toggle('selected', el.dataset.value === _nickAvatar));
      preview.src = _nickAvatar || 'asset/players/default.svg';
    };
    picker.appendChild(img);
  }
}

function openChangeNicknameModal(onSuccess) {
  _nickMode = 'update';
  _nickOnSuccess = onSuccess || null;
  const overlay = document.getElementById('nicknameOverlay');
  if (!overlay) return;
  overlay.classList.remove('no-drag');   // optional: drag down to cancel
  document.getElementById('nickAvatarField').style.display = 'none';   // the avatar is changed on its own (profile-edit.js)
  document.getElementById('nickAvatarPreview').style.display = 'none';
  document.getElementById('nickSaveBtn').textContent = t('Save Nickname');
  overlay._dragClose = () => { _closeNicknameModal(); return true; };
  document.getElementById('nickModalTitle').textContent = t('Change your nickname');
  document.getElementById('nickModalHint').textContent  = t('Your nickname will be updated on all past and future game records.');
  document.getElementById('nickInput').value = _currentProfile?.nickname || '';
  clearError('nickErr');
  openOverlay('nicknameOverlay');
  setTimeout(() => document.getElementById('nickInput')?.focus(), 120);
}

function _closeNicknameModal() {
  const overlay = document.getElementById('nicknameOverlay');
  if (!overlay) return;
  closeOverlay('nicknameOverlay');
}

async function _saveNickname() {
  const input = document.getElementById('nickInput');
  const errEl = document.getElementById('nickErr');
  const nick  = input?.value.trim() || '';

  clearError(errEl);

  if (nick.length < 2) {
    showError(errEl, t('Nickname must be at least 2 characters.'));
    return;
  }
  // "Player 3" is what a tournament calls a player nobody named.
  if (/^(player|giocatore)\s*\d+$/i.test(nick)) {
    showError(errEl, t('A nickname can\'t be "Player" and a number.'));
    return;
  }

  const friendlyDupMsg = err =>
    err.message.includes('unique') || err.message.includes('duplicate')
      ? t('That nickname is already taken. Try another.')
      : err.message;

  if (_nickMode === 'update') {
    if (nick === _currentProfile?.nickname) { _closeNicknameModal(); return; }

    const { error } = await db.from('profiles').update({ nickname: nick }).eq('id', _currentUser.id);
    if (error) { showError(errEl, friendlyDupMsg(error)); return; }

    // Your seats follow the new nickname by themselves (a database trigger).
    _currentProfile = { ..._currentProfile, nickname: nick };
  } else {
    const { error } = await db.from('profiles').insert({ id: _currentUser.id, nickname: nick, avatar_url: _nickAvatar });
    if (error) { showError(errEl, friendlyDupMsg(error)); return; }

    _currentProfile = { id: _currentUser.id, nickname: nick, avatar_url: _nickAvatar };
  }

  _closeNicknameModal();
  _updateAuthUI();
  if (_authChangeHook) _authChangeHook(_currentUser, _currentProfile);
  if (_nickOnSuccess) _nickOnSuccess(nick);
}
