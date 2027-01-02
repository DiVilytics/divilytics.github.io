// The game in progress (timer, rounds, its state kept across reloads) is
// new-game-live.js, loaded before this file.

// ── STATE ─────────────────────────────────────────────────────────────────────

let chars            = [];
let boxInfo          = {};          // loadBoxInfo(), used to order box groups by release date
let orderSlots       = [];          // each: { id, char, isMe, isWinner }
// Solo (solo.js), the last choice of the players menu: one villain, yours, won
// against the game (👑, the row's isWinner) or lost, at a difficulty level.
let soloMode         = false;
let soloLevel        = SOLO_DEFAULT_LEVEL;
// Solo, live: the Phantom's rolls, { round: result }, each kept on the round
// its + led to (− takes it back). Kept with the game in progress.
let _soloRolls       = {};
let _dieTimer        = null;        // setInterval id of the rolling die
let orderNextId      = 0;
let slotTimers       = {};          // slotId → setInterval id (active spin animation)
let _shuffleTimer    = null;        // setInterval id for the shuffle-order animation
let _drawsPending    = 0;           // drawAll rows scheduled but not spinning yet
let _lastAuthId;                    // last auth user id the slots were rendered for (undefined = not baselined)

// Live-game timers stay here because they tick the DOM directly. All other
// "live game" state (start time, turns, exact duration, hasSession, hooks,
// persistence) lives in the shared `liveGame` module.
let liveTimerId     = null;        // 1s clock ticker
let _saveIntervalId = null;        // 30s background-persist
let _turnBumped     = false;       // + or − used since the last start (see stopLive)
// The rounds count for this game: + or − used at some point, or rounds already
// set before it started. Otherwise Pause leaves them empty (a game timed without
// the counter isn't one round long). Kept with the game in progress.
let _roundsCounted  = false;
// The game got going: paused after a minute or more, or with + or − used (the
// test by which stopLive fills in the duration and rounds). Its lineup changes
// only after a yes (_confirmLineup). Kept with the game in progress.
let _underway       = false;
// The play order isn't known (Unknown order, above the rows in Past game): the
// rows go unnumbered (–), Random order is off, and the game is saved without
// one (position null), as the imported logs. Kept with the draft and the game
// in progress. Not in Solo (one seat).
let orderUnknown    = false;
// Past game (the switch on top) or Play now. Play now is a game about to be
// played: no date field (the start sets it), no duration and rounds (the timer
// fills them; Edit details fixes them after), the order always known, and Save
// only once it has started. Past game records an
// earlier one: date (or the day alone, or none), duration and rounds typed in,
// Unknown order, Save only; no timer and nothing to draw (no draw pool, no
// 🎲, no Random order). Kept with the draft; a game in progress is Play now.
let pastGame        = false;

// Same order as the row buttons: the row's draw, then player marks (you,
// winner), so 👑, the last tap of a game, sits at the row's edge.
const LEGEND_ITEMS      = [t('🎲 = draw'), t('👤 = you'), t('👑 = winner')];
const SOLO_LEGEND_ITEMS = [t('🎲 = draw'), t('👑 = winner')];   // Solo: the row's two buttons
// Past game: no 🎲 on the rows.
const _legendItems = () => (soloMode ? SOLO_LEGEND_ITEMS : LEGEND_ITEMS).filter(s => !(pastGame && s === LEGEND_ITEMS[0]));

// The draw-pool character filter (excluded set + pace + My-boxes) lives in the
// shared pace-filter controller; `pace.excluded` is the single source of truth.
const pace = createPaceFilter({
  getChars:     () => chars,
  gridId:       'excludeGrid',
  paceColorsId: 'paceColors',
  paceModeId:   'paceMode',
  mineBtnId:    'ownedOnlyBtn',
  paceRow:      { id: 'paceRow', call: 'pace', draw: true },
  mineTitles: {
    signIn:  t('Sign in to filter by owned boxes'),
    noBoxes: t('Mark which boxes you own on the account page first'),
    on:      t('Pool limited to your boxes'),
    off:     t('Limit the pool to your boxes'),
  },
  onChange: () => { updateExcludeUI(); _updateActionBtns(); _syncResetBtn(); },
  mineByDefault: true,   // draw from your boxes when you've marked some
  onError:  showErr,
});

// ── INIT ──────────────────────────────────────────────────────────────────────

async function init() {

  // Build the default layout synchronously, the date and the two starter rows,
  // BEFORE the network awaits, so the form doesn't render empty (0 rows, no date,
  // "Add player" at the top) and then visibly fill in / shift once JS finishes.
  // The character <select> options fill in once chars load (no visible change).
  // A saved draft's rows and details go in here too, before the first render, so
  // they don't flash from empty to filled; its draw pool waits for the pool grid.
  _setDateToNow();
  _markFresh();
  orderSlots = [
    { id: orderNextId++, char: '', isMe: false, isWinner: false },
    { id: orderNextId++, char: '', isMe: false, isWinner: false },
  ];
  const draft = _restoreDraftForm();
  renderOrderSlots();
  _initLegend();   // before the network awaits too: until it runs, the legend wraps 3 + 1
  window.addEventListener('resize', () => _renderOdds());   // the bars are placed in px
  for (const id of ['fDate', 'fLocation', 'fDur', 'fTurns']) {
    for (const ev of ['input', 'change', 'blur']) document.getElementById(id)?.addEventListener(ev, () => { _updateDiscardBtn(); _saveDraft(); _syncDateToggle(); });
  }
  _syncDateToggle();
  _checkResume();   // a game in progress shows right away, not after an empty form
  const lines = () => _initButtonLines(['#lineupBtns', '#footerDefault']);   // ui.js
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lines, { once: true });
  else lines();

  // Re-render slots whenever auth state changes so 👤 (disabled when signed out)
  // updates in-place after sign-in / sign-out.
  await initAuth(async () => {
    await pace.loadOwnedBoxes();
    pace.updatePaceUI();
    // Re-render slots only on a genuine sign-in/out (auth id change), not on the
    // initial auth event or token refreshes, those are redundant here.
    const uid = getCurrentUser()?.id || null;
    const changed = _lastAuthId !== undefined && _lastAuthId !== uid;
    _lastAuthId = uid;
    if (changed && orderSlots.length) renderOrderSlots();
    _syncLiveSignIn();
  });
  // Baseline the auth id (unless the initial auth event already did) so that
  // first event counts as "no change".
  if (_lastAuthId === undefined) _lastAuthId = getCurrentUser()?.id || null;
  [chars, boxInfo] = await Promise.all([loadCharacters(), loadBoxInfo()]);
  await pace.loadOwnedBoxes();
  buildExcludeGrid(
    document.getElementById('excludeGrid'),
    chars,
    pace.excluded,
    () => { updateExcludeUI(); _syncResetBtn(); },   // a single villain tapped in or out
    boxInfo
  );
  onBeforeSignIn(_saveDraft);
  const poolRestored = !!draft?.pool && (pace.restoreState(draft.pool), true);
  // Re-render now that chars are loaded (fills the selects), auth is resolved and
  // any draft is back, then start saving it.
  renderOrderSlots();
  _formReady();
  _draftReady = true;   // from now on every change is saved (not this load: the hour counts from the last change)
  if (!poolRestored) pace.defaultToMine();   // boxes marked on the Account page: draw from those
  pace.updatePaceUI();
  updateExcludeUI();   // show the pool size from the start
  _initDrag();
  attachLocationAutocomplete('fLocation', 'fLocationDropdown');
  _loadOdds();   // after the form: nothing waits on it
  // Show me around from a link (?tour): the tour, once the page is ready.
  if (new URLSearchParams(location.search).has('tour')) {
    history.replaceState(null, '', location.pathname);
    startNewGameTour();
  }
}

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around (ⓘ by the intro, or a ?tour link): a few steps over a
// demo game (tour.js). The demo is never saved (_touring stops the draft and
// the live state), and the page reloads at the end, so your form and draw
// pool come back as they were. Not over a game in progress.
let _touring = false;
let _formReady;   // called once the villains are in (init)
const _whenFormReady = new Promise(done => { _formReady = done; });

async function startNewGameTour() {
  if (liveGame.hasSession) return showError('err', t('A game is in progress: finish or discard it first, then the tour can start.'));
  await _whenFormReady;   // the ⓘ tapped early: the demo needs the villains
  _touring = true;
  // The demo: Play now, 4 players with villains from your draw pool, you on the first row.
  if (pastGame) setPastGame(false);
  if (soloMode) _setSolo(false);
  if (document.getElementById('excludeBody')?.classList.contains('open')) toggleExclude();
  if (document.getElementById('rulesBody')?.classList.contains('open')) toggleRules();
  const pool = _tourPool();
  orderSlots = Array.from({ length: 4 }, (_, i) => ({ id: orderNextId++, char: pool[i] || '', isMe: i === 0 && !!getCurrentUser(), isWinner: false }));
  orderSlots.forEach(s => { if (s.char) new Image().src = moverImgSrc(s.char); });   // in by the game's steps
  orderUnknown = false;
  document.getElementById('fLocation').value = t('Forbidden Mountain');
  renderOrderSlots();
  _layoutLegend();
  // Each step sets the form or the demo game it shows (also going Back).
  // The QR sheet only on its step (Back from it closes it).
  const noQR = () => closeOverlay('qrOverlay');
  const past = on => () => { noQR(); _tourLive(false); _tourPaused(false); if (pastGame !== on) setPastGame(on); };
  const form = () => { noQR(); _tourLive(false); _tourPaused(false); };
  const live = (lock = false) => () => { noQR(); _tourPaused(false); _tourLive(true); setVisible('tapResume', lock); };
  const paused = () => { noQR(); _tourLive(false); _tourPaused(true); };
  // The demo's QR: DiVilytics itself, its link under it.
  const qr = () => { _tourLive(false); _tourPaused(true); showQRModal(shareUrl(''), 'qrCode', 'qrOverlay'); };
  startTour([
    { el: '#ngModeSeg', prep: past(false), text: t('<b>Play now</b> is for a game about to start: the timer sets its date and how long it lasted. <b>Past game</b> records one played earlier. Switching keeps the villains, the players and their order.') },
    { el: ['#rulesToggle', '#rulesSummary'], prep: past(false), text: t('<b>Rules</b> (folded, what\'s set on the line under it): The Worst Takes It All (the original box), Introduction to Evil, or Competitive for 2 players. The next game starts with the same.') },
    { el: ['#fDateRow', '#durRoundsRow'], prep: past(true), text: t('In <b>Past game</b>, the date and time: <b>No time</b> if you only remember the day, <b>No date</b> if not even that. The duration and rounds are optional.') },
    { el: '.draw-mode-row', prep: past(false), text: t('The number of players and, beside it, the <b>draw pool</b>: the villains that can be drawn (narrow it to your boxes or to a pace).') },
    { el: ['#ngMenuOrder', '#lineupBtns'], prep: form, text: t('<b>Sort</b> lists the villain menus by box 📦, by pace 🚦 or by name 🔤. <b>🎲 Villains</b> fills the rows from the draw pool (all of them again once every row has one); <b>🔀 Order</b> then shuffles the seats.') },
    { el: ['.ng-count', '#orderSlots'], prep: form, text: t('A row per player, in play order. Pick the villain or tap 🎲 to draw one; 👤 marks you and 👑 the winner; ⠿ drags a row to another seat. <b>+</b> and <b>−</b> by the player count add a row and take the last one away; swipe a row left to remove that one.') },
    // The chances to win (_renderOdds), shown on the demo's rows.
    { el: '#orderSlots', prep: form, text: t('The badge on each portrait is that villain\'s <b>chance to win</b>, with its bar: worked out from thousands of recorded games, counting only the villains and the play order, never the players. Drag a row to another seat and see how the order changes it.') },
    { el: '#footerDefault', prep: form, text: t('<b>Start game</b> starts the timer, as in the next steps. In Past game, <b>Save game</b> saves it right away.') },
    { el: ['#liveTime', '.live-turns'], prep: live(), noMenu: true, text: t('The game is on: the timer runs from the start. A round ends when every player has had their turn: tap + when the first player is up again (− fixes a wrong tap).') },
    { el: '#liveMovers', prep: live(), noMenu: true, text: t('When a villain wins, tap their mover: the game stops, with the winner, the duration and the rounds filled in, ready to save.') },
    { el: '#helpBtn', prep: live(), noMenu: true, text: t('<b>Help</b> during the game: the objective, guide, strategies, decks and F.A.Q. of the villains at the table, and a search in their cards and in the rules. The timer keeps running.') },
    { el: ['.tap-resume-ico', '.tap-resume-title'], prep: live(true), noMenu: true, text: t('Lock the phone and the game keeps going: the lock-screen controls, headphones and Bluetooth clickers run it (⏯ pause, ⏭ next round, ⏮ previous). After a reload this screen asks for one tap to turn them back on.') },
    ...navigator.wakeLock ? [{ el: '#wakeBtn', prep: live(), noMenu: true, text: t('Whether the <b>screen</b> locks by itself during the game or stays on: tap to change it. Your choice is remembered for the next games.') }] : [],
    { el: '#footerLive', prep: live(), noMenu: true, text: t('<b>Pause game</b> stops the timer: from there you save the game, or start it again.') },
    { el: '#footerDefault', prep: paused, text: t('Paused: <b>Resume game</b> starts the timer again; <b>Save game</b> saves the game with its duration and rounds (Edit details fixes them later).') },
    { el: '#qrOverlay .qr-wrap', prep: qr, text: t('Saved, the game\'s page opens with its <b>QR code</b>: pass the phone around, the others scan it and claim their villain, so the game goes on their profile too. It\'s on the game\'s page whenever you need it again.') },
  ], { id: 'new-game', onEnd: () => location.replace(location.pathname) });
}

// The demo game paused (or not): Resume game and Save game, as after Pause game.
function _tourPaused(on) {
  document.getElementById('startBtn').textContent = on ? t('Resume game') : t('Start game');
  setVisible('submitBtn', on || pastGame);
}

// The demo game in progress (or back to the form): the live panel drawn with
// made-up time and rounds, no game started, nothing saved.
function _tourLive(on) {
  if (!on) { setVisible('tapResume', false); return setLiveUI(false); }
  if (document.getElementById('liveContent').classList.contains('hidden')) window.scrollTo(0, 0);   // from the top, as a real one starts
  _renderLiveInfo();
  document.getElementById('liveTime').textContent = '23:47';
  document.getElementById('liveTurnCount').textContent = '4';
  document.getElementById('liveTurnMax').textContent = '';
  document.getElementById('liveMinusBtn').disabled = false;
  setLiveUI(true);
}

// The demo's villains: four from the draw pool, at random.
function _tourPool() {
  const pool = _slotPool(null).map(c => c.name);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool;
}

// ── DRAFT ─────────────────────────────────────────────────────────────────────
// The form (players, villains, 👤 / 👑, date and details) and the draw pool are
// kept in localStorage as you edit, so leaving the page, switching apps or a
// sign-in round-trip don't lose them. The draft expires an hour after the last
// change; Discard and saving the game clear it, pool included. A fresh pool is
// every villain, or only your boxes when you've marked some on the Account page
// (the one lasting way to shape it). An untouched date isn't kept: it comes back
// as "now". A game in progress has its own snapshot (liveGame) and wins over it.
const DRAFT_KEY    = 'divilytics_new_game_draft' + STORAGE_SCOPE;   // the beta's apart (config.js)
const DRAFT_MAX_MS = 60 * 60 * 1000;
let _draftReady = false;   // nothing is saved until init has restored (or not) the draft

// Saves the draft, or drops it when the page is back to a fresh one (nothing to keep).
function _saveDraft() {
  if (!_draftReady || _touring) return;
  if (!_isFormChanged()) { _dropDraft(); return; }
  const val = id => document.getElementById(id)?.value || '';
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      saved:     Date.now(),
      slots:     orderSlots.map(s => ({ char: s.char, isMe: s.isMe, isWinner: s.isWinner })),
      solo:      soloMode,
      soloLevel,
      noOrder:   orderUnknown,
      past:      pastGame,
      fDate:     pastGame && val('fDate') !== _freshDate ? val('fDate') : '',
      fDateMode: dateFieldMode(document.getElementById('fDate')),
      fLocation: val('fLocation'),
      fDur:      val('fDur'),
      fTurns:    val('fTurns'),
      // Pace+ is kept only with a selected color (it's then part of the pool):
      // on its own it's a setting, and a new page load starts from Pace.
      pool:      { excluded: [...pace.excluded], selectedPace: pace.selectedPace, pacePlus: !!pace.selectedPace && pace.pacePlus, mineOn: pace.mineOn },
    }));
  } catch (_) {}
}

function _dropDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
}

function _loadDraft() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch (_) {}
  if (d && !(Date.now() - d.saved <= DRAFT_MAX_MS)) {
    try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
    return null;
  }
  return d;
}

// Puts a saved draft's rows and details back on the page (synchronously, before
// the first render) and returns the draft, whose pool init() restores once the
// pool grid exists; a restored pool keeps the My boxes default from overriding it.
function _restoreDraftForm() {
  if (liveGame.loadSaved()) return null;   // a game in progress shows instead
  const d = _loadDraft();
  if (!d) return null;
  if (d.slots && (d.slots.length >= 2 || (d.solo && d.slots.length === 1))) {
    orderSlots = d.slots.map(s => ({ id: orderNextId++, char: s.char || '', isMe: !!s.isMe, isWinner: !!s.isWinner }));
    soloMode   = !!d.solo;
    orderUnknown = !!d.noOrder;
    // Drafts saved before the switch: a past game if its date, order,
    // duration or rounds were set by hand.
    pastGame   = d.past ?? !!(d.noOrder || d.fDate || (d.fDateMode && d.fDateMode !== 'full') || d.noDate || d.fDur || d.fTurns);
    if (!pastGame) orderUnknown = false;
    soloLevel  = SOLO_LEVELS[d.soloLevel] ? d.soloLevel : SOLO_DEFAULT_LEVEL;
    // The date as it was left, when it was changed: another date and time,
    // the day alone, or none (drafts saved before the modes: noDate).
    const mode = d.fDateMode || (d.noDate ? 'none' : 'full');
    if (pastGame && (mode !== 'full' || d.fDate)) setDateField(document.getElementById('fDate'), mode, d.fDate);
    document.getElementById('fLocation').value = d.fLocation || '';
    document.getElementById('fDur').value      = pastGame ? d.fDur   || '' : '';
    document.getElementById('fTurns').value    = pastGame ? d.fTurns || '' : '';
  }
  return d;
}

// Play now | Past game. Not while a game is in progress (it's played now):
// save it or discard it first. Back to Play now, what only a past game has
// goes: the date, the duration and rounds, Unknown order.
// ← / → Play now / Past game, before the game starts (shared.js).
const pageArrow = dir => segArrow(document.getElementById('ngModeSeg'), dir);

function setPastGame(on) {
  if (on === pastGame || liveGame.hasSession) return;
  pastGame = on;
  _setDateToNow();
  if (!on) {
    orderUnknown = false;
    document.getElementById('fDur').value   = '';
    document.getElementById('fTurns').value = '';
  } else {
    _cancelShuffle();
    if (document.getElementById('excludeBody')?.classList.contains('open')) toggleExclude();
  }
  clearError('err');
  renderOrderSlots();
  _layoutLegend();
  _saveDraft();
}

// What Play now and Past game show (setPastGame): the switch, off while a game
// is in progress; the date field and Unknown order (past only); the duration
// and rounds (past only: a game played now takes the timer's); the draw pool,
// the rows' 🎲 and Random order / Draw villains (now only); Start (now) and
// Save (past, or once started).
function _syncModeUI() {
  const session = liveGame.hasSession;
  for (const [id, on] of [['ngModePlay', !pastGame], ['ngModePast', pastGame]]) {
    const b = document.getElementById(id);
    if (!b) continue;
    b.classList.toggle('on', on);
    b.disabled = session && !on;
    b.title    = session && !on ? t('A game is in progress: save it or discard it first.') : '';
  }
  setVisible('fDateRow', pastGame);
  setVisible('durRoundsRow', pastGame);   // Play now: the timer's, fixed in Edit details
  setVisible('orderBtns', pastGame && !soloMode);
  setVisible('excludeToggle', !pastGame);
  setVisible('lineupBtns', !pastGame && !soloMode);
  setVisible('startBtn', !pastGame);
  setVisible('submitBtn', pastGame || session);
}

// The switch In order | No order (orderUnknown): the rows get back or lose their numbers.
function setOrderUnknown(on) {
  if (orderUnknown === on) return;
  orderUnknown = on;
  renderOrderSlots();
  _saveLiveState();
  _saveDraft();
}

function _setDateToNow() {
  setDateFieldNow(document.getElementById('fDate'));   // ui.js
  _syncDateToggle();
}

// The date is optional (a game remembered later): it starts at the current
// date and time, and the switch beside it picks Set date (the date and time),
// No time (the day alone) or No date (the field off) (A GAME'S DATE FIELD, ui.js). A game
// started live takes the start's.
function setDateMode(mode) {
  setDateFieldMode(document.getElementById('fDate'), mode);
  _syncDateToggle();
  _updateDiscardBtn();
  _saveDraft();
}
function _syncDateToggle() {
  const mode = dateFieldMode(document.getElementById('fDate'));
  for (const b of document.querySelectorAll('#fDateBtns .seg-btn')) b.classList.toggle('on', b.dataset.mode === mode);
}

// ── EXCLUDE CONTROLS ─────────────────────────────────────────────────────────

function toggleExclude() {
  const body   = document.getElementById('excludeBody');
  const chevron = document.getElementById('exChevron');
  const open   = body.classList.toggle('open');
  chevron.classList.toggle('open', open);
}

function updateExcludeUI() {
  const badge = document.getElementById('exBadge');
  if (!badge) return;
  badge.textContent = chars.length - pace.excluded.size;   // pool size: starts full, shrinks as you exclude
  badge.classList.add('visible');
  badge.classList.toggle('full', !pace.excluded.size);
  _updateDiscardBtn();
  _saveDraft();
}

// Bulk pool controls (wired to the filter toolbar) delegate to the shared
// pace-filter controller.
function excludeAll()    { pace.excludeAll(); }
function includeAll()    { pace.includeAll(); }
function resetPool()     { pace.resetToStart(); }   // back to your boxes (or everyone)
// Reset is off while the pool is already where it started.
function _syncResetBtn() {
  const btn = document.getElementById('resetPoolBtn');
  if (btn) btn.disabled = pace.isDefault();
  const all = document.getElementById('includeAllBtn');   // off with every villain in already
  if (all) all.disabled = !pace.excluded.size;
}

function applyExclude() {
  const body = document.getElementById('excludeBody');
  const chevron = document.getElementById('exChevron');
  body.classList.remove('open');
  chevron.classList.remove('open');
}

// ── PACE / MINE SELECTION ─────────────────────────────────────────────────────
// Pace is a single-select *inclusion* filter: clicking a color RESETS the pool
// to that color's characters (or the color plus its neighbors when Pace+ is
// on), it is not additive. "Mine" is a sticky toggle that further limits the
// pool to your boxes, and every reset takes it into account. The per-character
// pills below let you fine-tune on top after a reset. All of this lives in the
// shared pace-filter controller; these are just the toolbar's onclick targets.

function toggleMine()      { pace.toggleMine(); }

// ── PLAYERS LEGEND LAYOUT ─────────────────────────────────────────────────────
// Lay the legend out in balanced rows: keep it on one line if it fits, otherwise
// split it in half, and recurse on each half, so rows stay even ("2 + 2", never
// "3 + 1"), and the " | " separators only ever sit between items on a row.
let _legendResizeId = null;

function _layoutLegend() {
  const host = document.getElementById('playersLegend');
  if (host) layoutSeparatedRows(host, _legendItems());   // hidden (live game): keeps the current markup
}

// Lays out the legend now, again once the web font is in (a first pass may
// measure the fallback font), and whenever the legend's width changes (window
// resize, rotation, a browser that settles sizes after load).
function _initLegend() {
  _layoutLegend();
  document.fonts?.ready.then(_layoutLegend);
  const legend = document.getElementById('playersLegend');
  if (legend && window.ResizeObserver) {
    let lastW = 0;
    new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (w && w !== lastW) { lastW = w; _layoutLegend(); }
    }).observe(legend);
  }
  // Window resizes, and the Text size setting (same width, bigger text).
  window.addEventListener('resize', _onLegendResize);
}

function _onLegendResize() {
  clearTimeout(_legendResizeId);
  _legendResizeId = setTimeout(() => { _layoutLegend(); _fitLineupRow(); }, 150);
}

// 🎲 Villains, 🔀 Order and Groups: 📦 | 🚦 share a row; when they don't fit
// (Solo's level picker, a narrow screen, Large text), the switch wraps under
// the buttons.
function _fitLineupRow() {
  const row = document.querySelector('#formContent .lineup-label');
  if (!row) return;
  row.classList.remove('wrap');
  if (row.scrollWidth > row.clientWidth) row.classList.add('wrap');
}

// ── SLOT MANAGEMENT ──────────────────────────────────────────────────────────

// A game underway (_underway): what would change its lineup asks first. An
// accidental + (a player), say, leaves a row without a villain, and the game
// can't resume until it's filled or removed. Filling or removing an empty row
// doesn't ask.
function _confirmLineup(title, confirmLabel, apply) {
  if (!_underway) return apply();
  openConfirmSheet({
    id:       'lineupChangeSheet',
    title,
    bodyHTML: `<p class="confirm-text">${t('The game has started: its players, villains and order usually stay the same.')}</p>`,
    confirmLabel,
    onConfirm: apply,
  });
}

function addOrderSlot(char = '', isMe = false, isWinner = false) {
  if (orderSlots.length >= 6) return;
  _confirmLineup(t('Add a player?'), t('Add'), () => {
    orderSlots.push({ id: orderNextId++, char, isMe, isWinner });
    renderOrderSlots();
    _saveLiveState();
  });
}

function setPlayerCount(n) {
  _syncPlayerCount();   // the menu keeps the count until the change is made
  _confirmLineup(n === 'solo' ? t('Change to Solo?') : t('Change to {n} players?', { n }), t('Change'), () => _setPlayerCount(n));
}

function _setPlayerCount(n) {
  if (n === 'solo') { _setSolo(true); return; }
  if (soloMode) _setSolo(false);
  n = Math.max(2, Math.min(6, parseInt(n) || 2));
  while (orderSlots.length < n) orderSlots.push({ id: orderNextId++, char: '', isMe: false, isWinner: false });
  while (orderSlots.length > n) {
    const last = orderSlots[orderSlots.length - 1];
    if (slotTimers[last.id]) { clearInterval(slotTimers[last.id]); delete slotTimers[last.id]; }
    orderSlots.pop();
  }
  renderOrderSlots();
  _saveLiveState();
}

// Into Solo: the lineup becomes one row, the first villain already picked (or
// the first row). Out of it: back to two rows at least, nobody marked.
function _setSolo(on) {
  soloMode = on;
  if (on) {
    const keep = orderSlots.find(s => s.char) || orderSlots[0];
    for (const s of orderSlots) {
      if (s !== keep && slotTimers[s.id]) { clearInterval(slotTimers[s.id]); delete slotTimers[s.id]; }
    }
    orderSlots = [{ ...keep, isMe: false, isWinner: false }];
  } else {
    while (orderSlots.length < 2) orderSlots.push({ id: orderNextId++, char: '', isMe: false, isWinner: false });
  }
  renderOrderSlots();
  _saveLiveState();
}

// What only Solo shows (the level picker, what the variant is, its live hint
// and the level's rounds) and what it hides: Random order and Draw villains
// (one villain: its 🎲 does it), − / + a player, and the row's 👤 (the
// villain is yours). The one row can't be dragged: its ⠿ grays out.
function _syncSoloUI() {
  document.getElementById('orderSlots')?.classList.toggle('solo', soloMode);
  const levelEl = document.getElementById('soloLevelNg');
  if (levelEl) { levelEl.innerHTML = soloMode ? soloLevelSegHTML(soloLevel, 'setSoloLevel') : ''; setVisible('soloLevelNg', soloMode); }
  // The level's rounds and Fate under the rows, by the legend: the level picker's row keeps room for Groups.
  const ruleEl = document.getElementById('soloRuleNg');
  if (ruleEl) { ruleEl.innerHTML = soloMode ? soloLevelRuleHTML(soloLevel).replace('<br>', ' · ') : ''; setVisible('soloRuleNg', soloMode); }
  const hint = document.getElementById('soloHintNg');
  if (hint) { hint.innerHTML = soloMode ? soloHintHTML() : ''; setVisible('soloHintNg', soloMode); }
  setVisible('shuffleOrderBtn', !soloMode);
  setVisible('orderBtns', pastGame && !soloMode);
  setVisible('drawAllBtn', !soloMode);
  setVisible('lineupBtns', !pastGame && !soloMode);   // in Solo its half of the row goes to the level picker
  setVisible('liveHint', !soloMode);
  setVisible('liveHintSolo', soloMode);
  document.getElementById('playerCountSel')?.classList.toggle('solo', soloMode);
  const turns = document.getElementById('fTurns');
  if (turns) turns.max = soloMode ? _soloTurns() : 999;
  _layoutLegend();
}

// Solo: the level's rounds.
const _soloTurns = () => SOLO_LEVELS[soloLevel].turns;

function setSoloLevel(id) {
  if (!SOLO_LEVELS[id] || id === soloLevel) return;
  soloLevel = id;
  _syncSoloUI();
  _saveLiveState();
}

// − Remove player: the last row (swipe a row left to remove that one).
// From 2 players, − is Solo; from Solo, + is 2 players (as the count menu).
function removeLastSlot() {
  if (soloMode) return;
  if (orderSlots.length > 2) removeOrderSlot(orderSlots[orderSlots.length - 1].id);
  else setPlayerCount('solo');
}
function addPlayerSlot() {
  if (soloMode) setPlayerCount('2');
  else addOrderSlot();
}

function removeOrderSlot(id) {
  const slot = orderSlots.find(s => s.id === id);
  if (!slot || orderSlots.length <= 2) return;
  const remove = () => {
    if (slotTimers[id]) { clearInterval(slotTimers[id]); delete slotTimers[id]; }
    orderSlots = orderSlots.filter(s => s.id !== id);
    renderOrderSlots();
    _saveLiveState();
  };
  if (!slot.char) return remove();
  _confirmLineup(t('Remove {villain}?', { villain: villainName(slot.char) }), t('Remove'), remove);
}

function toggleMe(id) {
  if (!getCurrentUser()) {
    showErr(t('Sign in first to mark your villain.'));
    return;
  }
  for (const s of orderSlots) s.isMe = (s.id === id ? !s.isMe : false);
  renderOrderSlots();
  _saveLiveState();
}

function toggleWin(id) {
  for (const s of orderSlots) s.isWinner = (s.id === id ? !s.isWinner : false);
  setVisible('liveEndNote', false);   // it said who won
  renderOrderSlots();
  _saveLiveState();
}

function updateOrderSlot(id, char) {
  const slot = orderSlots.find(s => s.id === id);
  if (!slot) return;
  slot.char = char;
  renderOrderSlots();
  _saveLiveState();
}

// Pool of characters available for slot `excludeId` to draw from.
function _slotPool(excludeId) {
  const taken = new Set(orderSlots.filter(o => o.id !== excludeId && o.char).map(o => o.char));
  return chars.filter(c => !pace.excluded.has(c.name) && !taken.has(c.name));
}

// Stop an in-flight shuffle animation and settle the DOM to the final order.
function _cancelShuffle() {
  if (!_shuffleTimer) return;
  clearInterval(_shuffleTimer);
  _shuffleTimer = null;
  renderOrderSlots();
}

// The row's 🎲: over a villain, in a game underway, it asks first.
function tapDrawSlot(id) {
  const slot = orderSlots.find(s => s.id === id);
  if (!slot) return;
  if (!slot.char) return drawSlot(id);
  _confirmLineup(t('Draw another villain in place of {villain}?', { villain: villainName(slot.char) }), t('Draw'), () => drawSlot(id));
}

function drawSlot(id) {
  _cancelShuffle();
  const slot = orderSlots.find(s => s.id === id);
  if (!slot) return;

  const pool = _slotPool(id);
  if (!pool.length) return;

  if (slotTimers[id]) { clearInterval(slotTimers[id]); delete slotTimers[id]; }

  const slotEl     = document.querySelector(`.order-slot[data-id="${id}"]`);
  const portraitEl = slotEl?.querySelector('.order-slot-portrait');
  const nameEl     = slotEl?.querySelector('.order-slot-name');
  if (!portraitEl) return;

  _holdRowHeight(true);
  slotEl.classList.add('spinning');

  let ticks = 0;
  const total = 20;   // 20 ticks × 50ms = 1s per slot

  slotTimers[id] = setInterval(() => {
    const pick = pool[Math.floor(Math.random() * pool.length)];
    portraitEl.src = charImgSrc(pick.name);
    if (nameEl) nameEl.innerHTML = villainNameHTML(pick.name);
    ticks++;

    if (ticks >= total) {
      clearInterval(slotTimers[id]);
      delete slotTimers[id];

      // Land this slot IN PLACE, set its character and drop only its own
      // highlight. We deliberately don't re-render the whole list here, so the
      // other slots keep spinning and each clears its highlight as it lands
      // (sequentially, in the same order they started).
      const finalPool = _slotPool(id);
      if (finalPool.length) {
        const final = finalPool[Math.floor(Math.random() * finalPool.length)];
        slot.char = final.name;
        portraitEl.src = charImgSrc(final.name);
        if (nameEl) nameEl.innerHTML = villainNameHTML(final.name);
      }
      slotEl.classList.remove('spinning');
      _saveLiveState();

      // Once the whole draw has settled, re-render once to refresh the selects
      // and re-enable the buttons (nothing is spinning by then, so no flash).
      if (Object.keys(slotTimers).length === 0 && !_drawsPending) { _holdRowHeight(false); renderOrderSlots(); }
      else _updateActionBtns();
    }
  }, 50);

  _updateActionBtns();   // freeze the draw/shuffle/start buttons while spinning
}

// Draw villains: clear every slot, then draw each one in turn.
// The draw button adapts to the lineup: every row empty → "Draw villains";
// some empty → "Draw the rest" (keeps the villains already chosen); every row
// filled → "Redraw all". Disabled when the draw pool can't cover it.
function _drawMode() {
  const empty = orderSlots.filter(s => !s.char).length;
  return empty === orderSlots.length ? 'all' : empty ? 'rest' : 'redraw';
}

// Pool villains not yet in the lineup (manual picks outside the pool don't use it up).
function _freePool() {
  const taken = new Set(orderSlots.map(s => s.char).filter(Boolean));
  return chars.filter(c => !pace.excluded.has(c.name) && !taken.has(c.name));
}

function _canDrawAll() {
  const mode = _drawMode();
  if (mode === 'rest') return _freePool().length >= orderSlots.filter(s => !s.char).length;
  return chars.filter(c => !pace.excluded.has(c.name)).length >= orderSlots.length;
}

function drawAll() {
  if (!_canDrawAll()) return;
  // Only the empty rows: nothing to ask.
  if (_drawMode() === 'rest' || !orderSlots.some(s => s.char)) return _drawAll();
  _confirmLineup(t('Draw the villains again?'), t('Draw'), _drawAll);
}

function _drawAll() {
  if (!_canDrawAll()) return;
  _cancelShuffle();
  for (const id of Object.keys(slotTimers)) { clearInterval(slotTimers[id]); }
  slotTimers = {};
  const mode = _drawMode();
  if (mode !== 'rest') for (const s of orderSlots) s.char = '';
  const targets = mode === 'rest' ? orderSlots.filter(s => !s.char) : orderSlots;
  // The rows start one by one: until each spins, it still counts as drawing, so
  // the render below keeps the button's label ("Redraw all" stays, even though
  // every row is empty for a moment).
  _drawsPending = targets.length;
  _holdRowHeight(true);   // before the rows empty: an empty row is shorter
  renderOrderSlots();
  targets.forEach((s, i) => setTimeout(() => {
    _drawsPending--;
    drawSlot(s.id);
    // A row that couldn't draw starts no spin: make sure the draw still settles.
    if (!_drawsPending && !Object.keys(slotTimers).length) { _holdRowHeight(false); renderOrderSlots(); }
  }, i * 60));
}

// While villains are drawn, the rows keep the height they had (the names
// flicking by take one line, style.css): they fit the result once, at the end.
function _holdRowHeight(on) {
  const list = document.getElementById('orderSlots');
  if (!list) return;
  if (!on) { list.style.gridAutoRows = ''; return; }
  if (list.style.gridAutoRows) return;   // already held: this draw's starting height
  const h = Math.max(0, ...[...list.querySelectorAll('.order-slot')].map(r => r.offsetHeight));
  if (h) list.style.gridAutoRows = `minmax(${h}px, 1fr)`;
}

function shuffleOrder() {
  _confirmLineup(t('Shuffle the order?'), t('Shuffle'), _shuffleOrder);
}

function _shuffleOrder() {
  // Stop any in-flight animations.
  if (_shuffleTimer) { clearInterval(_shuffleTimer); _shuffleTimer = null; }
  for (const id of Object.keys(slotTimers)) { clearInterval(slotTimers[id]); }
  slotTimers = {};

  // Each player's position before this shuffle, so the spinning numbers ride
  // along with their player as the rows jumble.
  const origPos = new Map(orderSlots.map((s, i) => [s.id, i + 1]));

  // Decide the final shuffled order up front (uniform Fisher–Yates).
  for (let i = orderSlots.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [orderSlots[i], orderSlots[j]] = [orderSlots[j], orderSlots[i]];
  }

  const container = document.getElementById('orderSlots');
  const slotEls   = container ? [...container.querySelectorAll('.order-slot')] : [];
  if (slotEls.length !== orderSlots.length) {
    // No DOM to animate, just render the result.
    renderOrderSlots();
    _saveLiveState();
    return;
  }

  // Slot-machine shuffle: every row flashes through random orderings, each frame
  // a fresh permutation, so it reads as a genuine all-over shuffle, with each
  // character carrying its previous number, then settles on the real result
  // (numbers back in ascending order). Blue .spinning highlight throughout. Same
  // total length as the draw, but fewer, longer-held frames so it feels slower.
  slotEls.forEach(el => el.classList.add('spinning'));

  const FRAME_MS = 100;                         // longer hold per frame than the draw's 50ms
  const total    = Math.round(1000 / FRAME_MS); // 1s total, same as the draw, fewer frames
  let ticks = 0;
  _shuffleTimer = setInterval(() => {
    ticks++;
    if (ticks >= total) {
      clearInterval(_shuffleTimer);
      _shuffleTimer = null;
      renderOrderSlots();   // settle: final order, ascending numbers
      _saveLiveState();
      return;
    }
    const perm = [...orderSlots];
    for (let i = perm.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    slotEls.forEach((el, idx) => {
      const s        = perm[idx];
      const portrait = el.querySelector('.order-slot-portrait');
      const nameEl   = el.querySelector('.order-slot-name');
      const numEl    = el.querySelector('.row-num');
      if (portrait) portrait.src = s.char ? charImgSrc(s.char) : 'asset/players/default.svg';
      if (nameEl)   nameEl.innerHTML = s.char ? villainNameHTML(s.char) : `<span class="order-slot-empty">${t('Pick villain')}</span>`;
      if (numEl)    numEl.textContent = origPos.get(s.id) + '.';
    });
  }, FRAME_MS);

  _updateActionBtns();   // freeze the draw/shuffle/start buttons while spinning
}

// The villain menus' order (Box | Pace), remembered.
function ngMenuOrder(order) { setMenuOrder('new-game', order); renderOrderSlots(); }

function renderOrderSlots() {
  const orderBox = document.getElementById('ngMenuOrder');
  if (orderBox) orderBox.innerHTML = menuOrderSegHTML('new-game', 'ngMenuOrder');
  if (!Object.keys(slotTimers).length && !_drawsPending) _holdRowHeight(false);   // no draw running (one cut short included)
  const container = document.getElementById('orderSlots');

  // Only a row with a villain can be the winner: a row that lost its villain
  // (cleared, redrawn) loses the crown too.
  // 👑 once there's a game: Past game, or Play now after Start game.
  const canWin = pastGame || liveGame.hasSession;
  for (const s of orderSlots) if (!s.char || !canWin) s.isWinner = false;

  // Use the cached/likely sign-in status so the "Me" lock paints correctly on
  // the first synchronous render (before the session check resolves). It self-
  // corrects on the post-auth re-render if the cache turns out to be wrong.
  const isAuthed = isLikelySignedIn();
  container.innerHTML = orderSlots.map((s, i) => {
    const taken     = new Set(orderSlots.filter(o => o.id !== s.id && o.char).map(o => o.char));
    const available = chars.filter(c => !taken.has(c.name));
    const src       = s.char ? charImgSrc(s.char) : 'asset/players/default.svg';
    const nameTxt   = s.char ? villainNameHTML(s.char) : `<span class="order-slot-empty">${t('Pick villain')}</span>`;
    const meTitle   = isAuthed ? t('My villain') : t('Sign in to mark your villain');
    return `
      <div class="order-slot${s.isWinner ? ' winner' : ''}${s.isMe ? ' self' : ''}" data-id="${s.id}">
        <div class="drag-handle">
          <span class="drag-dots">⠿</span><span class="row-num">${orderUnknown ? '–' : `${i + 1}.`}</span>
          <span class="order-slot-pic">
            <img class="order-slot-portrait" src="${src}" onerror="this.src='asset/players/default.svg'" alt="">
            <span class="ng-odds" data-odds="${s.id}"></span>
          </span>
        </div>
        <div class="order-slot-info">
          <select class="order-slot-select" onchange="updateOrderSlot(${s.id}, this.value)" title="${t('Pick manually')}">
            ${charSelectHTML(available, s.char, boxInfo, menuOrder('new-game'))}
          </select>
          <div class="order-slot-name">${nameTxt}</div>
          <span class="chevron order-slot-chevron" aria-hidden="true">▼</span>
        </div>
        <div class="bar-bg ng-odds-bar" data-odds-bar="${s.id}"><div class="bar-fill" style="width:0"></div></div>
        <div class="order-slot-actions">
          ${pastGame ? '' : `<button class="pf-btn rand" onclick="tapDrawSlot(${s.id})" title="${t('Draw')}">🎲</button>`}
          ${soloMode ? '' : `
          <button class="pf-btn me${s.isMe ? ' on' : ''}" onclick="toggleMe(${s.id})" ${!isAuthed ? `title="${meTitle}" disabled` : s.char ? `title="${meTitle}"` : `title="${t('Pick a villain first')}" disabled`}>👤</button>`}
          <button class="pf-btn win${s.isWinner ? ' on' : ''}" onclick="toggleWin(${s.id})" ${!canWin ? `title="${t('Start the game first')}" disabled` : s.char ? `title="${t('Winner')}"` : `title="${t('Pick a villain first')}" disabled`}>👑</button>
        </div>
      </div>`;
  }).join('');

  _syncPlayerCount();
  _syncSoloUI();
  _updateActionBtns();
  _updateDiscardBtn();
}

function _updateActionBtns() {
  // While a draw or shuffle is animating, hold the draw/shuffle/start/save
  // buttons disabled, so they don't flicker as slots fill in one by one, and
  // can't be re-triggered mid-animation. They're recomputed once it settles.
  const animating = !!_shuffleTimer || Object.keys(slotTimers).length > 0 || _drawsPending > 0;

  const filled     = orderSlots.filter(s => s.char).length;

  const drawAllBtn      = document.getElementById('drawAllBtn');
  const shuffleBtn      = document.getElementById('shuffleOrderBtn');
  const startBtn        = document.getElementById('startBtn');
  const submitBtn       = document.getElementById('submitBtn');

  // Mid-draw the lineup is half filled: keep the label and every 🎲 as they
  // were, all disabled, and recompute once the draw has settled.
  document.getElementById('orderSlots')?.classList.toggle('busy', animating);   // ⠿ grays out
  if (animating) {
    if (drawAllBtn) drawAllBtn.disabled = true;
    document.querySelectorAll('.order-slot .pf-btn.rand').forEach(b => { b.disabled = true; });
  } else if (drawAllBtn) {
    // What it draws, on the button: 🎲 Villains (every row empty), 🎲 Missing
    // (the empty rows, the villains chosen kept), 🎲 Redraw (every row full: all
    // of them again; short, so it keeps to one line on a phone); the long form
    // in its tooltip.
    const mode  = _drawMode();
    const label = { all: t('Draw villains'), rest: t('Draw the rest'), redraw: t('Redraw all') }[mode];
    const can   = !chars.length || _canDrawAll();   // chars still loading: don't flash it disabled
    _setBtnLabel(drawAllBtn, `🎲 ${{ all: t('Villains'), rest: t('Missing'), redraw: t('Redraw#villains') }[mode]}`);
    drawAllBtn.disabled = animating || !can;
    drawAllBtn.title    = can ? label : t('Not enough villains in the draw pool');
  }
  // A row's 🎲: off when the pool has nothing it could draw (other than its own villain).
  if (chars.length && !animating) for (const s of orderSlots) {
    const btn = document.querySelector(`.order-slot[data-id="${s.id}"] .pf-btn.rand`);
    if (!btn) continue;
    const can = _slotPool(s.id).some(c => c.name !== s.char);
    btn.disabled = !can;
    btn.title    = can ? t('Draw') : t('No villains left in the draw pool');
  }
  _renderOdds(animating);
  if (shuffleBtn) {
    _setBtnLabel(shuffleBtn, `🔀 ${t('Order')}`);
    shuffleBtn.disabled = animating || filled < 2 || orderUnknown;
    shuffleBtn.title    = orderUnknown ? t('The play order is unknown') : filled < 2 && !animating ? t('Pick at least 2 villains first') : t('Random order');
  }
  for (const b of document.querySelectorAll('#orderBtns .seg-btn')) b.classList.toggle('on', (b.dataset.unknown === '1') === orderUnknown);
  _fitLineupRow();   // the 🎲 label may have changed
  // Start lights up once the lineup is complete, every player has a different
  // character and "me" is marked. Save additionally needs the winner marked.
  // Until then they gray out (with the reason as a tooltip). Date/sign-in are
  // still validated in the handlers.
  const lineupErr = _validateLineup();                     // null = ready to start
  // Solo: no 👑 is a lost game.
  const hasWinner = soloMode || orderSlots.some(s => s.isWinner);
  const saveErr   = lineupErr || (hasWinner ? null : t('Mark the winner with 👑.'));
  if (startBtn)  { startBtn.disabled  = animating || !!lineupErr; startBtn.title  = animating ? '' : (lineupErr || ''); }
  // Signed out: Save stays on and leads to sign-in (the game kept), so it's
  // clear what comes next; Start plays the game (the live panel says so).
  if (!isLikelySignedIn()) {
    if (submitBtn) { submitBtn.disabled = animating; submitBtn.title = animating ? '' : t('Sign in first: your game is kept'); }
    return;
  }
  if (submitBtn) { submitBtn.disabled = animating || !!saveErr;   submitBtn.title = animating ? '' : (saveErr   || ''); }
}

// ── CHANCES TO WIN ─────────────────────────────────────────────────────────
// Each villain's chance beside its row, from the villains and the play order
// (oddsFit / oddsAt, strength.js), once every row has a villain. Only while
// setting up a game to play: not in Solo, Past game, or a game in progress.
// Fitted each night by the Sync repo (odds_snapshot(), a few KB): read from
// there when it was fitted by this same code (oddsModel, strength.js), else
// fitted here from every game. Kept (localStorage) until the games change:
// with the games' version (gamesVersionKey, db.js); without it, once a day.
let _odds = null;
const ODDS_LS = 'divilytics_odds' + STORAGE_SCOPE;

async function _loadOdds() {
  const key = (await gamesVersionKey()) || new Date().toDateString();
  try {
    const c = JSON.parse(localStorage.getItem(ODDS_LS) || 'null');
    if (c?.key === key && c.odds) { _odds = c.odds; _renderOdds(); return; }
  } catch (_) {}
  try {
    _odds = await _nightlyOdds() || oddsFit(await loadOfficialGames());
    try { localStorage.setItem(ODDS_LS, JSON.stringify({ key, odds: _odds })); } catch (_) {}
    _renderOdds();
  } catch (e) { console.error('Chances to win failed:', e); }
}

// The night's chances, when fitted by this code; null otherwise (or before
// the migration that adds them).
async function _nightlyOdds() {
  try {
    const { data, error } = await db.rpc('odds_snapshot');
    const row = !error && data?.[0];
    return row && row.model === oddsModel() && row.odds?.villains ? row.odds : null;
  } catch (_) { return null; }
}

function _renderOdds(animating = false) {
  const show = !!_odds && !animating && !soloMode && !pastGame && !liveGame.hasSession
    && orderSlots.length >= 2 && orderSlots.every(s => s.char);
  const ps = show ? oddsAt(_odds, orderSlots.map(s => s.char)) : [];
  const box = document.getElementById('orderSlots');
  // A thermometer (the bar out of the portrait's ring, the bulb) when every
  // name fits on one line; when one takes two (a long name, a small screen,
  // Large text), every bar goes under its name instead, the names 3px higher
  // to clear it (has-odds), so a table keeps one look.
  box?.classList.remove('has-odds');
  const wraps = show && [...(box?.querySelectorAll('.order-slot-name') || [])]
    .some(n => n.offsetHeight > parseFloat(getComputedStyle(n).lineHeight) * 1.5);
  box?.classList.toggle('has-odds', show && wraps);
  box?.classList.toggle('thermo', show && !wraps);
  orderSlots.forEach((s, i) => {
    const el = document.querySelector(`.ng-odds[data-odds="${s.id}"]`);
    if (!el) return;
    el.textContent = show ? `${Math.round(ps[i] * 100)}%` : '';
    el.title = show ? t('{p}% to win', { p: Math.round(ps[i] * 100) }) : '';
    const bar = document.querySelector(`.ng-odds-bar[data-odds-bar="${s.id}"]`);   // the Leaderboard's bar, 0 to 100%
    if (!bar) return;
    bar.classList.toggle('on', show);
    bar.firstElementChild.style.width = show ? `${(ps[i] * 100).toFixed(1)}%` : '0';
    const row = bar.parentElement, info = row.querySelector('.order-slot-info');
    if (!show || !info) return;
    // Sub-pixel, from the row's border (offsetLeft rounds, and counts from the border).
    const rr = row.getBoundingClientRect(), ir = info.getBoundingClientRect();
    const x0 = rr.left + row.clientLeft, y1 = rr.bottom - row.clientTop;
    if (wraps) {
      const ink = 1.5;   // the letters start about this far inside their box (the font's side bearing)
      bar.style.left = `${ir.left - x0 + ink}px`;
      bar.style.width = `${ir.width - ink}px`;
      bar.style.bottom = '';
    } else {
      const br = el.getBoundingClientRect();
      const left = br.left + br.width / 2 + 9 - x0;   // where it comes out of the bulb's round bottom
      bar.style.left = `${left}px`;
      bar.style.width = `${ir.right - x0 - left}px`;
      bar.style.bottom = `${y1 - br.bottom}px`;   // its bottom on the bulb's
    }
  });
}

// ── DRAG TO REORDER ───────────────────────────────────────────────────────────

// Reorder rows by their ⠿ handle (attachRowDrag, ui.js). Solo has one row, and
// a draw or a shuffle in progress writes into the rows itself and sets the
// order when it settles, which would undo the drag.
function _initDrag() {
  // Swipe a row left to remove it (as − Remove player does the last one).
  attachRowSwipe(document.getElementById('orderSlots'), {
    rowSelector: '.order-slot',
    canStart: () => !soloMode && orderSlots.length > 2 && !_shuffleTimer && !Object.keys(slotTimers).length,
    onSwipe: row => removeOrderSlot(Number(row.dataset.id)),
  });
  attachRowDrag(document.getElementById('orderSlots'), {
    rowSelector: '.order-slot',
    canStart: () => soloMode ? false : (_shuffleTimer || Object.keys(slotTimers).length) ? 'block' : true,
    onDrop: (from, to) => {
      if (to !== from) orderSlots.splice(to, 0, orderSlots.splice(from, 1)[0]);
      renderOrderSlots();
      _saveLiveState();
    },
  });
}

// ── RULES (beta: GAME_RULES_SPEC.md) ─────────────────────────────────────────
// The game's rules (game-card.js: GAME_RULES): The Worst Takes It All the first
// time, then the last choice, remembered on this browser (Competitive's
// details too). Competitive only with 2 players: with more the game takes The
// Worst Takes It All, and Competitive comes back at 2. None in Solo.
const RULES_KEY = 'divilytics_game_rules';
let ngRules = (() => {
  try {
    const saved = localStorage.getItem(RULES_KEY);   // nothing saved yet: the default
    if (saved !== null) { const r = JSON.parse(saved); if (r === null || GAME_RULES[r?.preset]) return r; }
  } catch (_) {}
  return GAME_RULES_DEFAULT;
})();
let _lastCompetitive = ngRules?.preset === 'competitive' ? ngRules : GAME_RULES_COMPETITIVE;

// The rules this game gets now (null: not recorded).
function _ngEffectiveRules() {
  if (soloMode) return null;
  if (ngRules?.preset === 'competitive' && orderSlots.length !== 2) return GAME_RULES_DEFAULT;
  return ngRules;
}

function toggleRules() {
  const open = document.getElementById('rulesBody').classList.toggle('open');
  document.getElementById('rulesChevron').classList.toggle('open', open);
  setVisible('rulesSummary', !open);
}

function ngRulesPreset(id) {
  ngRules = gameRulesPick(id, _lastCompetitive);
  _saveRulesPref();
}

function ngRulesOption(key, value) {
  if (ngRules?.preset !== 'competitive') return;
  ngRules = { ...ngRules, [key]: value };
  _lastCompetitive = ngRules;
  _saveRulesPref();
}

function _saveRulesPref() {
  try { localStorage.setItem(RULES_KEY, JSON.stringify(ngRules)); } catch (_) {}
  _renderRules();
}

function _renderRules() {
  if (!document.getElementById('ngRules')) return;
  setVisible('ngRules', !soloMode);
  const two = orderSlots.length === 2;
  document.getElementById('rulesSummary').innerHTML = gameRulesSummaryHTML(_ngEffectiveRules());
  document.getElementById('rulesBody').innerHTML = gameRulesFieldHTML(ngRules, { two, fn: 'ngRules',
    note: ngRules?.preset === 'competitive' && !two ? t('Competitive is for 2 players: this game takes The Worst Takes It All.') : '' });
}

// − / + a player and the player count menu.
function _syncPlayerCount() {
  // − gone in Solo (the fewest; from 2 it goes there), + grayed out at 6 players (a game's most).
  const add = document.getElementById('orderAddBtn'), rem = document.getElementById('orderRemoveBtn');
  if (add) { add.disabled = !soloMode && orderSlots.length >= 6; add.title = add.disabled ? t('6 players at most') : t('Add player'); }
  if (rem) { rem.hidden = soloMode; rem.title = orderSlots.length <= 2 ? t('Solo') : t('Remove the last player'); }   // Solo: no fewer, and the menu's "Solo" needs the room
  const pcSel = document.getElementById('playerCountSel');
  if (pcSel) pcSel.value = soloMode ? 'solo' : String(orderSlots.length);
  _renderRules();   // Competitive only at 2; none in Solo
}

function showErr(msg) {
  showError('err', msg);
}

function _validateLineup() {
  if (soloMode) return orderSlots[0]?.char ? null : t('Choose your villain.');
  if (orderSlots.length < 2) return t('A game must have at least 2 players.');
  if (orderSlots.some(s => !s.char)) return t('Choose a villain for each player.');
  const names = orderSlots.map(s => s.char);
  if (new Set(names).size !== names.length) return t('Each player must use a different villain.');
  // 👤 is optional: a game you recorded for others is still yours (your page lists it).
  return null;
}

function startLive() {
  clearError('err');
  if (pastGame) return;
  // Signed out, the game starts too: the live panel says saving it will need a sign-in.
  const err = _validateLineup();
  if (err) return showErr(err);

  const fDurEl    = document.getElementById('fDur');
  const durOffset = liveGame.exactDurMs ?? (parseInt(fDurEl.value) || 0) * 60000;
  const resuming  = liveGame.hasSession;   // a paused game: keep the date it started on
  liveGame.markStarted(Date.now() - durOffset);

  if (!resuming) { _setDateToNow(); _soloRolls = {}; }
  setVisible('liveEndNote', false);

  // The counter shows the current round: a new game starts at 1, a resumed one
  // carries on from its rounds (and rounds set before the start count).
  const rounds = parseInt(document.getElementById('fTurns').value);
  liveGame.setTurns(rounds || 1);
  if (rounds) _roundsCounted = true;
  _turnBumped = false;
  _renderTurnCount();

  _renderLiveInfo();
  setLiveUI(true);
  renderOrderSlots();   // 👑 on, the chances off
  tickLive();
  liveTimerId = setInterval(tickLive, 1000);
  _updateDiscardBtn();
  liveGame.emit('start');
  _saveLiveState();
  if (!_saveIntervalId) _saveIntervalId = setInterval(_saveLiveState, 30000);
}

function stopLive() {
  if (!liveGame.isRunning) return;
  clearInterval(liveTimerId);
  liveTimerId = null;

  const ms = liveGame.elapsedMs;
  // Paused within the first minute without + or −: most likely an accidental
  // start, so duration and rounds stay as they were (empty) instead of "1 min"
  // and "1 round". The exact time is kept, so Resume carries on from it. The
  // rounds only when the counter was used (_roundsCounted).
  if (ms >= 60000 || _turnBumped) {
    _underway = true;
    document.getElementById('fDur').value = Math.max(1, Math.round(ms / 60000));
    if (_roundsCounted) document.getElementById('fTurns').value = liveGame.turns;
  }
  liveGame.markStopped(ms);

  setLiveUI(false);
  const sb = document.getElementById('startBtn');
  sb.textContent = t('Resume game');   // stays purple (btn-primary)
  _updateDiscardBtn();
  liveGame.emit('stop');
  _saveLiveState();
}

// ── SUBMIT (Save game) ────────────────────────────────────────────────────────

let _unanswered = null;   // { same, saved }: the last game sent, as it was (submitForm)
async function submitForm() {
  clearError('err');

  const date     = dateFieldValue(document.getElementById('fDate'));   // ui.js
  const dur      = parseInt(document.getElementById('fDur').value)   || null;
  const turns    = parseInt(document.getElementById('fTurns').value) || null;
  const place    = document.getElementById('fLocation').value.trim() || null;   // not `location`: that would hide window.location
  const btn      = document.getElementById('submitBtn');

  if (!getCurrentUser() && !isLikelySignedIn()) return goToSignIn();   // first: the game kept (onBeforeSignIn)
  if (date.error) return showErr(date.error);
  if (!pastGame && !liveGame.hasSession) return showErr(t('Start the game first, or pick Past game.'));

  const user    = getCurrentUser();
  const profile = getCurrentProfile();
  // Signed out: to the sign-in page and back (the game kept: onBeforeSignIn
  // saves the draft, the game in progress keeps itself), then Save game again.
  // While the session still loads, the message.
  if (!user)    return showErr(t('Sign in to save the game.'));   // the session still loading
  if (!profile) { _openNicknameModal(); return; }

  const lineupErr = _validateLineup();
  if (lineupErr) return showErr(lineupErr);
  if (soloMode) {
    if (turns > _soloTurns()) return showErr(t('A solo game on {level} ends by round {n}.', { level: soloLevelName(soloLevel), n: _soloTurns() }));
  } else if (!orderSlots.some(s => s.isWinner)) return showErr(t('Mark the winner with 👑.'));

  // Solo: the one seat is yours, won (👑) or lost against the game.
  const ps = soloMode
    ? [{ position: 0, character: orderSlots[0].char, is_winner: orderSlots[0].isWinner, user_id: user.id, nickname: profile.nickname }]
    : orderSlots.map((s, i) => ({
        position:  orderUnknown ? null : i,
        character: s.char,
        is_winner: s.isWinner,
        user_id:   s.isMe ? user.id          : null,
        nickname:  s.isMe ? profile.nickname : null,
      }));

  btn.disabled    = true;

  const gameData = {
    played_at:        date.played_at,      // null: undated, as the imports
    time_unknown:     date.time_unknown,   // the day alone
    time_zone:        date.time_zone,      // where it's played (Charts)
    duration_minutes: dur,
    num_turns:        turns,
    location:         place,
    created_by:       user.id,
    source:           'divilytics',   // recorded in this app (other sources: the imports)
    rules:            _ngEffectiveRules(),   // beta: how it was set up (null: not recorded)
    ...(soloMode ? { variant: 'solo', solo_level: soloLevel } : {}),
  };

  // Its ids are picked here, so that sent twice it's still one game
  // (waiting-games.js): Save again after no answer sends the same.
  const same = JSON.stringify([gameData, ps]);
  if (_unanswered?.same !== same) _unanswered = { same, saved: { id: crypto.randomUUID(), game: gameData, seats: ps.map(p => ({ id: crypto.randomUUID(), ...p })) } };
  const { saved } = _unanswered;
  const sent  = await sendGame(saved);
  btn.disabled = false;
  if (!sent.ok) {
    if (sent.error) return showErr(sent.error);
    // No connection: on the beta it waits on this phone, and the page is ready for another.
    if (!IS_BETA || !keepWaitingGame(saved)) return showErr(t('No connection. Try again later.'));
    _unanswered = null;   // another one, even alike, is another game
    _doDiscard();
    return window.scrollTo(0, 0);   // to the line that says so
  }

  // Clear live state (we just saved the game) and notify hooks
  _clearLiveState();
  _dropDraft();          // saved for good: the next visit starts fresh
  _draftReady = false;   // and nothing on this page re-creates it
  liveGame.emit('close');

  // The game's page, with the QR code on top for the other players; there the
  // lineup and the details can be checked and fixed (claim.js).
  location.replace(`claim.html?game=${saved.id}&saved=1`);
}

// ── BOOT ──────────────────────────────────────────────────────────────────────
init();
