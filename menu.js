// ── THE MENU ──────────────────────────────────────────────────────────────────
// A bar floating at the bottom of a phone's screen, on top of a wide one and in
// an iPhone's Safari (not installed): five
// entries, each opening the list of its pages over it. Play is what you do now
// (your tournaments under way or to start too), Log what was played. On the beta its logo is purple (style.css, THE MENU).
//
// Loaded first in <body>, before the page itself, and drawn at once from what
// the browser keeps (your avatar, the notifications' count, a game in progress,
// your tournaments), so it never flickers in. shared.js draws it again
// (paintMenu) when any of them changes.

// An entry: its name, its icon (none: the logo) and its pages
// [address, name, the other pages that belong to it, a tournament of yours].
const _MENU_TABS = [
  { id: 'games',    name: t('Log'),      ico: '🕒', pages: () => [['game-log.html', t('Games'), ['claim.html']], ['tournaments.html', t('Tournaments')]] },
  { id: 'stats',    name: t('Stats'),    ico: '📈', pages: () => [['leaderboard.html', t('Leaderboard')], ['charts.html', t('Charts')], ['players.html', t('Players')]] },
  { id: 'play',     name: t('Play'),     ico: '⚔️',
    pages: () => [_menuGame() || ['new-game.html', t('New Game'), ['tournament-game.html']], ['tournaments.html?new', t('New tournament')],
      ..._menuTours().map(x => [`tournaments.html?t=${x.id}`, x.name, [], x])] },
  { id: 'villains', name: t('Villains'), ico: '🎭', pages: () => [['villains.html', t('Villains')], ['faq.html', 'F.A.Q.'], ['strategies.html', t('Strategies')]] },
  // The home page, then your pages, then Account with the settings' switches
  // (_menuSettingsHTML), a line between one part and the next.
  { id: 'you',      name: t('Menu'),
    pages: () => [['index.html', t('Home')], ...(_menuSignedIn() ? [['profile.html', t('Profile')], ['notifications.html', t('Notifications')], ['account.html', t('Account'), ['connect.html']]]
      : [['sign-in.html', t('Sign in'), ['profile.html', 'notifications.html', 'account.html', 'connect.html']]])] },
];
const _MENU_LOGO = '<img class="menu-logo" src="asset/logos/logo-clear-b.svg" alt="">';
// Home's is the logo, Menu's own: nothing small beside it there.
const _MENU_ICO = { 'index.html': _MENU_LOGO, 'game-log.html': '🕒', 'leaderboard.html': '🏆', 'charts.html': '📊', 'players.html': '👥', 'new-game.html': '⚔️', 'tournament-game.html': '⚔️', 'tournaments.html': '🏟️',
  'villains.html': '🎭', 'faq.html': '📜', 'strategies.html': '💡', 'notifications.html': '🔔', 'account.html': '🔑', 'sign-in.html': '🔑' };

// Kept in the browser. The first two are shared.js's and config.js's
// (NAV_AUTH_LS, LIVE_GAME_KEY), whose files load after this one.
const _MENU_AVATAR_LS  = 'divilytics:navAvatar';
const _MENU_LIVE_LS    = 'divilytics_live_game' + (IS_BETA ? '_beta' : '');
const _MENU_DRAWN_LS   = 'divilytics_menu_avatar';   // { src, html }: your avatar as drawn (one built from parts needs avatar.js)
const _MENU_FIRE_LS    = 'divilytics_menu_fire';     // on your best win streak: your avatar's ring is gold
const _MENU_TOURS_LS   = 'divilytics_menu_tours';    // { user, list: [{ id, name, org, live }] }
const _MENU_NOTIF_SS   = 'divilytics_menu_notif';    // sessionStorage: the last count read
const _MENU_REOPEN_SS  = 'divilytics_menu_reopen';   // sessionStorage: the list to open again after a language switch
const _menuKept = key => { try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; } };
const _menuKeep = (key, val) => { try { val ? localStorage.setItem(key, JSON.stringify(val)) : localStorage.removeItem(key); } catch (_) {} };
const _menuEsc  = s => { const d = document.createElement('div'); d.textContent = s; return d.innerHTML.replace(/"/g, '&quot;'); };

let _menuEl     = null;
let _menuOpen   = null;   // the entry whose list shows
let _menuGoing  = null;   // the page just picked, lit while it loads

function _menuAvatarSrc() { try { return localStorage.getItem(_MENU_AVATAR_LS); } catch (_) { return null; } }
// Signed in, or so it was last time, while the page still checks.
function _menuSignedIn() { return typeof isLikelySignedIn === 'function' ? isLikelySignedIn() : !!_menuAvatarSrc(); }
function _menuAvatarHTML() {
  const src = _menuSignedIn() && _menuAvatarSrc();
  if (!src) return '<img src="asset/players/default.svg" alt="">';
  if (typeof avatarHTML === 'function') {
    const html = avatarHTML(src, { cls: 'menu-avatar' });
    _menuKeep(_MENU_DRAWN_LS, { src, html });
    return html;
  }
  const kept = _menuKept(_MENU_DRAWN_LS);
  return kept?.src === src ? kept.html : '<img src="asset/players/default.svg" alt="">';
}

// Your page says it (players.js), all time: the ring follows at its next visit.
function keepMenuFire(on) {
  _menuKeep(_MENU_FIRE_LS, on);
  paintMenu();
}

// Your open notifications (refreshNotificationCount, shared.js).
function keepMenuNotif(n) {
  if (!_menuEl) return;
  try { n ? sessionStorage.setItem(_MENU_NOTIF_SS, n) : sessionStorage.removeItem(_MENU_NOTIF_SS); } catch (_) {}
}
function _menuNotif() {
  let n = 0;
  try { n = +sessionStorage.getItem(_MENU_NOTIF_SS) || 0; } catch (_) {}
  return !_menuSignedIn() || !n ? '' : n > 9 ? '9+' : String(n);
}

// The game in progress or paused (there's at most one), in New Game's place: it
// has to be saved or discarded before another. A tournament's is on its page.
function _menuGame() {
  const game = _menuKept(_MENU_LIVE_LS), table = game?.tournament;
  if (!game) return null;
  const name = game.liveStart ? t('Game in progress') : t('Game paused');
  return table ? [`tournament-game.html?table=${table.tableId}`, name, ['tournament-game.html', 'new-game.html']] : ['new-game.html', name, ['tournament-game.html']];
}

// Your tournaments (you play in them or organize them) not over yet, straight
// from Play: the newest three, those in progress first (a red dot), then those
// to start. `org`: you organize it, said under its name.
function _menuTours() {
  const kept = _menuSignedIn() && _menuKept(_MENU_TOURS_LS);
  const id = typeof getCurrentUser === 'function' ? getCurrentUser()?.id : null;
  return kept && (!id || kept.user === id) ? kept.list : [];
}
async function refreshMenuTours() {
  const id = _menuEl && getCurrentUser()?.id;
  if (!id) return;
  const [tours, mine] = await Promise.all([
    db.from('tournaments').select('id, name, current_stage, tournament_organizers(user_id)').is('finished_at', null).order('created_at', { ascending: false }),
    db.from('tournament_players').select('tournament_id').eq('user_id', id).is('withdrawn_after', null),
  ]);
  if (tours.error || mine.error) return;
  const playing = new Set(mine.data.map(x => x.tournament_id));
  const list = tours.data.map(x => ({ id: x.id, name: x.name, org: x.tournament_organizers.some(o => o.user_id === id), live: x.current_stage > 0 }))
    .filter(x => x.org || playing.has(x.id)).sort((a, b) => b.live - a.live).slice(0, 3);
  _menuKeep(_MENU_TOURS_LS, { user: id, list });
  paintMenu();
}

// Signed out: nothing of yours left behind.
function forgetMenu() {
  if (!_menuEl) return;
  keepMenuNotif(0);
  _menuKeep(_MENU_TOURS_LS, null);
  _menuKeep(_MENU_DRAWN_LS, null);
  _menuKeep(_MENU_FIRE_LS, null);
}

// ── DRAWING ───────────────────────────────────────────────────────────────────

const _menuPage = () => _menuGoing || (location.pathname.split('/').pop() || 'index.html');

// Drawn again only when it reads differently (its focus and animations stay).
function _menuDraw(el, html) {
  if (el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}

function paintMenu() {
  if (!_menuEl) return;
  const [bar, list] = [document.getElementById('menuBar'), document.getElementById('menuList')];
  const page = _menuPage().split('?')[0], game = _menuKept(_MENU_LIVE_LS), notif = _menuNotif(), signedIn = _menuSignedIn();
  document.documentElement.toggleAttribute('data-signed-in', signedIn);   // .in-only, .out-only (style.css)
  document.documentElement.toggleAttribute('data-on-fire', signedIn && !!_menuKept(_MENU_FIRE_LS));

  // One of your tournaments and a new one, by their own entries; any other page by its name.
  const query = new URLSearchParams(_menuGoing ? _menuGoing.split('?')[1] : location.search), id = query.get('t');
  const here = page !== 'tournaments.html' ? page : query.has('new') ? `${page}?new` : _menuTours().some(x => x.id === id) ? `${page}?t=${id}` : page;
  const isIn = ([p, , more = []]) => p === here || more.includes(page);
  const tab  = _MENU_TABS.find(x => x.pages().some(isIn));
  const avatar = _menuAvatarHTML();

  _menuDraw(bar, _MENU_TABS.map(x => {
    const pages = x.pages(), open = x.id === _menuOpen;
    const cls  = [x.id === 'play' && game && !game.liveStart && 'paused', open && 'open'].filter(Boolean).join(' ');
    const dot  = x.id === 'play' && game ? ' data-dot=""' : x.id === 'you' && notif ? ` data-dot="${notif}"` : '';
    const lit  = x === tab ? ' aria-current="page"' : '';
    // The page you're on, small beside its entry's icon, unless it's the same.
    const file = x === tab && pages.length > 1 && pages.find(isIn)[0].split('?')[0];
    const ico  = file && (_MENU_ICO[file] || avatar);   // your profile: the avatar
    const sub  = ico && ico !== (x.ico || _MENU_LOGO) ? `<b class="menu-sub">${ico}</b>` : '';
    const body = `<i aria-hidden="true"${dot}>${x.ico || _MENU_LOGO}${sub}</i><span>${x.name}</span>`;
    return pages.length > 1
      ? `<button type="button" data-tab="${x.id}" class="${cls}" aria-expanded="${open}"${lit}>${body}</button>`
      : `<a href="${pages[0][0]}" data-tab="${x.id}" class="${cls}"${lit}>${body}</a>`;
  }).join(''));

  const pages = _MENU_TABS.find(x => x.id === _menuOpen)?.pages() || [];
  _menuDraw(list, pages.map((p, i) => {
    const [href, name, , tour] = p, file = href.split('?')[0];
    const role = tour && [tour.org && t('you organize'), tour.live === false && t('to start')].filter(Boolean).join(' | ');
    const dot = file === 'notifications.html' && notif ? ` data-dot="${notif}"` : game && i === 0 && _menuOpen === 'play' ? ` class="live${game.liveStart ? '' : ' paused'}" data-dot=""` : tour?.live ? ' class="live" data-dot=""' : '';
    const ico = _MENU_ICO[file] || avatar;   // your profile
    return `<a href="${_menuEsc(href)}"${(_menuOpen === 'you' && (i === 1 || file === 'account.html')) || (tour && !pages[i - 1][3]) ? ' class="after"' : ''}${isIn(p) ? ' aria-current="page"' : ''}><i aria-hidden="true"${dot}>${ico}</i><span>${_menuEsc(name)}${role ? `<small>${role}</small>` : ''}</span></a>`;
  }).join('') + (_menuOpen === 'you' ? _menuSettingsHTML(!signedIn) : ''));
  _paintMenuSettings();
  list.hidden = !pages.length;
  _shadeMenu(!!pages.length);
  _placeMenuList();

  // While a game's timer runs, on its page: no menu, no wrong taps.
  _menuEl.hidden = !!game?.liveStart && (game.tournament ? ['tournaments.html', 'tournament-game.html'] : ['new-game.html']).includes(page);
}

// The page darkens under an open list, and clears at once when it closes: an
// iPhone colors its status bar by whatever is fixed over the page, so a shade
// fading out left it dark after the page. Off the page, not only clear: the
// bar's glass kept its tint otherwise.
function _shadeMenu(on) {
  const shade = document.getElementById('menuShade');
  if (on === shade.classList.contains('on')) return;
  shade.hidden = !on;
  if (on) void shade.offsetWidth;   // drawn once clear, so it fades in
  shade.classList.toggle('on', on);
}

// The settings: theme, text size and language, switched right in the list, which
// stays open to try them (the language loads the page again, the list open
// there from the start: _MENU_REOPEN_SS); their keys light the choice too.
// Under Account, one part with it; signed out, a part of their own (`line`).
function _menuSettingsHTML(line) {
  const row = (label, attr, opts) => `<div class="seg" role="group" aria-label="${_menuEsc(label)}">${opts.map(([val, face, name]) =>
    `<button class="seg-btn" type="button" ${attr}="${val}" title="${_menuEsc(name)}" aria-label="${_menuEsc(name)}">${face}</button>`).join('')}</div>`;
  const a = '<span class="ts-a">A</span>';
  return `<div class="menu-settings${line ? ' after' : ''}">
    ${row(t('Theme'), 'data-theme-opt', [['light', '☀️', t('Light')], ['dark', '🌙', t('Dark')], ['auto', '🌗', t('Auto')]])}
    ${row(t('Text size'), 'data-text-opt', [['small', a, t('Small')], ['medium', a, t('Medium')], ['large', a, t('Large')]])}
    ${row(t('Language'), 'data-lang', [['en', 'EN', 'English'], ['it', 'IT', 'Italiano']])}
  </div>`;
}
function _paintMenuSettings() {
  let theme = 'auto';
  try { theme = localStorage.getItem('theme') || 'auto'; } catch (_) {}
  const now = { themeOpt: theme, textOpt: document.documentElement.dataset.text || 'medium', lang: LANG };
  document.querySelectorAll('#menuList .seg-btn').forEach(b => {
    const [key, val] = Object.entries(b.dataset)[0];
    b.classList.toggle('on', val === now[key]);
    b.setAttribute('aria-pressed', val === now[key]);
  });
}
function _pickMenuSetting({ themeOpt, textOpt, lang }) {
  if (themeOpt) setTheme(themeOpt);
  if (textOpt)  setTextSize(textOpt);
  if (lang && lang !== LANG) {
    try { sessionStorage.setItem(_MENU_REOPEN_SS, _menuOpen); } catch (_) {}
    setLang(lang);
  }
  _paintMenuSettings();
}

// The list, centered over its entry, within the bar's ends.
function _placeMenuList() {
  const b = _menuEl?.querySelector('#menuBar .open'), list = document.getElementById('menuList');
  if (!b) return;
  const x = b.offsetLeft + b.offsetWidth / 2, left = Math.max(0, Math.min(x - list.offsetWidth / 2, _menuEl.offsetWidth - list.offsetWidth));
  list.style.left = `${left}px`;
  list.style.setProperty('--from', `${x - left}px`);
}

function openMenu(id) {
  _menuOpen = id;
  document.getElementById('menuList')?.classList.remove('still');
  paintMenu();
}
// Returns whether a list was open.
function closeMenu() {
  if (!_menuOpen) return false;
  openMenu(null);
  return true;
}

// ── START ─────────────────────────────────────────────────────────────────────

document.currentScript.insertAdjacentHTML('afterend',
  `<div id="menuShade" hidden></div><div id="menu" role="navigation" aria-label="${_menuEsc(t('Menu'))}"><div id="menuList" hidden></div><div id="menuBar"></div></div>`);
_menuEl = document.getElementById('menu');
try {
  _menuOpen = sessionStorage.getItem(_MENU_REOPEN_SS);
  sessionStorage.removeItem(_MENU_REOPEN_SS);
} catch (_) {}
document.getElementById('menuList').classList.toggle('still', !!_menuOpen);   // it was there: no animation
paintMenu();

document.getElementById('menuShade').addEventListener('click', closeMenu);
_menuEl.addEventListener('click', e => {
  const btn = e.target.closest('button'), link = e.target.closest('a');
  if (btn?.matches('.seg-btn')) return _pickMenuSetting(btn.dataset);
  if (btn) return openMenu(_menuOpen === btn.dataset.tab ? null : btn.dataset.tab);
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // in a new tab: this page stays as it is
  const href = link.getAttribute('href');
  if (href === 'sign-in.html') {   // and back to this page once signed in
    e.preventDefault();
    if (_menuPage() === href) return closeMenu();
    goToSignIn();
  }
  _menuGoing = href;
  openMenu(null);
});
// Back to this page as it was left (the browser's Back): nothing on its way.
window.addEventListener('pageshow', e => { if (e.persisted) { _menuGoing = null; openMenu(null); } });
window.addEventListener('resize', _placeMenuList);
