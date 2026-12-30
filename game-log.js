// ── STATE ─────────────────────────────────────────────────────────────────────

let glGames        = [];   // loaded glGames (current page)
let glPlayers      = [];   // game_players for loaded glGames
let glChars        = [];   // character list from DB
let glBoxInfo      = {};   // loadBoxInfo(), used to order box groups by release date

let glFilterLocation = null;
// The player filter: the games these nicknames played together (?player=,
// one per name), and My games (?mine=1, signed in; then My wins, ?mine=wins): alone, yours played or
// recorded; with players, yours played with them. 6 at most, you included.
let glFilterPlayers = [];
let glMyGames       = false;   // false | 'games' | 'wins' (the button's three steps)
let glNoAi          = false;   // Games against the AI: Excluded
const GL_MAX_PLAYERS = 6;   // the largest table

// The table size, All / 2p…6p / Solo (size-filter.js), and the period, All
// time / Year / Month (period-filter.js): any change reloads. Solo lists the
// solo games only (solo.js), never with the others.
const size   = createSizeFilter('glSize', { onChange: () => { _capWithPicks(); _syncCharModeUI(); _syncOnSolo(); load(true); } });
const period = createPeriodFilter('glPeriod', { onChange: () => load(true) });

// Villain filter mode. 'only': games played entirely within the included set
// (the pool built by excluding, pace and My boxes). 'with': games that have
// every selected villain at the table; the grid starts all struck through and
// a tap picks a villain (picked = not in pace.excluded). The 'only' selection
// is set aside meanwhile and comes back on switching back. In the UI the modes
// read "Among these" and "With these".
let glCharMode     = 'only';
let _onlySnapshot  = null;

// With these picks at most as many villains as the table holds: 6, the size
// picked (2p…6p), or 1 on Solo (a solo game has one villain). At the limit the
// other villains gray out; a smaller limit keeps the villains picked first.
// The same filter serves the official games and Solo.
const _withLimit = () => size.isSolo() ? 1 : typeof size.value() === 'number' ? size.value() : TABLE_SIZES[TABLE_SIZES.length - 1];
let _withOrder = [];   // With these: the picked villains, in the order they were picked

// The "included characters" filter (excluded set + pace + My-boxes) lives in the
// shared pace-filter controller; `pace.excluded` is the single source of truth.
const pace = createPaceFilter({
  getChars:     () => glChars,
  gridId:       'charGrid',
  paceColorsId: 'glPaceColors',
  paceModeId:   'glPaceMode',
  mineBtnId:    'glMineBtn',
  paceRow:      { id: 'glPaceRow', call: 'pace', draw: false },
  mineTitles: {
    signIn:  t('Sign in to use your boxes'),
    noBoxes: t('Mark which boxes you own on the account page first'),
    on:      t('Limited to your boxes'),
    off:     t('Limit to villains in your boxes'),
  },
  onChange: () => { updateFilterUI(); _syncResetBtn(); },
  onError:  showErr,
});

let _gameOffset     = 0;
let _totalGames     = 0;
let _hasMore        = false;
let _loaded         = false;   // true once the first load() has fetched data
// A filter can change again before its games arrive: only the latest load()
// renders (a Load more too is dropped once a new list has been asked for).
let _loadToken      = 0;
let _glFresh        = null;   // the first page fetched again behind the kept one (load)

// ── INIT ──────────────────────────────────────────────────────────────────────

async function init() {
  await initAuth(async () => {
    await pace.loadOwnedBoxes();
    pace.updatePaceUI();
    _syncMyGamesBtn();
    if (glMyGames && !getCurrentUser()) { glMyGames = false; _syncPlayerUrl(); load(true); return; }   // signed out
    render();
  });
  const params = new URLSearchParams(location.search);
  glFilterPlayers = [...new Set(params.getAll('player').filter(Boolean))].slice(0, GL_MAX_PLAYERS);
  glMyGames       = !getCurrentUser() ? false : { 1: 'games', wins: 'wins' }[params.get('mine')] || false;
  _syncMyGamesBtn();
  [glChars, glBoxInfo] = await Promise.all([loadCharacters(), loadBoxInfo()]);
  // Your boxes (My boxes in the villains filter): behind the list.
  pace.loadOwnedBoxes().then(() => pace.updatePaceUI());
  buildExcludeGrid(
    document.getElementById('charGrid'),
    glChars,
    pace.excluded,
    (name, excluded) => {   // a single villain tapped in or out
      if (!excluded) _capWithPicks();   // never past the limit
      updateFilterUI();
      _syncResetBtn();
    },
    glBoxInfo
  );
  // A language switch brings back the filters and the games loaded (lang.js).
  const saved = takeViewState();
  if (saved) {
    size.set(saved.count);
    size.setLevel(saved.level);
    glFilterLocation = saved.location;
    period.set(saved.period);
    glCharMode    = saved.charMode;
    _onlySnapshot = saved.onlySnapshot;
    pace.restoreState(saved.pace);
    _syncCharModeUI();
    srf.set(saved.srf);
    _setNoAi(saved.noAi);
  }
  keepViewState(() => ({
    count: size.value(), level: size.level(), location: glFilterLocation, period: period.get(),   // the player: in the address
    charMode: glCharMode, onlySnapshot: _onlySnapshot,
    pace: _paceState(),
    srf: srf.get(), noAi: glNoAi,
    loaded: glGames.length,
  }));
  _syncOnSolo();
  _attachSearch();
  await Promise.all([_probeWithMode(), period.load()]);
  await load();
  updateFilterUI();      // show the included-character count from the start
  pace.updatePaceUI();   // initialize the pace swatches + My-boxes button
  filters.refresh();     // the funnel's count, once the Villains' summary is drawn
  // Load more until as many games are listed as before (stops if one fails),
  // on the fresh first page.
  await _glFresh;
  for (let n = -1; saved && _hasMore && glGames.length < saved.loaded && glGames.length > n; ) {
    n = glGames.length;
    await load(false);
  }
}

// Sources and Rules (beta, source-rules-filter.js): the list reloads when a
// panel closes with other picks; hidden on Solo.
const srf = createSourceRulesFilter('glSrf', { onChange: () => load(true) });
// Size, period, and Villains | Sources | Rules in the filter panel, its funnel
// beside the results line (filter-panel.js).
const filters = createFilterPanel({
  sections: [
    { label: t('Players'), el: document.getElementById('glSize'),   active: () => fpSizeWords(size) },
    { label: t('Period'),  el: document.getElementById('glPeriod'), active: () => fpPeriodWords(period) },
    { label: t('More filters'), el: document.querySelector('.fp-src .filter-row'),
      active: () => [...(_charFilterActive() ? [`${t('Villains')} ${document.getElementById('charFilterSummary').textContent.replace(/^\s*\|\s*/, '')}`] : []), ...fpSrfWords(srf)] },
    { label: t('Games against the AI'), el: document.getElementById('glAi'), active: () => glNoAi && !size.isSolo() ? [t('Without AI')] : [] },
  ],
  onReset: () => {
    size.set('all'); period.set(null); srf.set({ sources: [], rules: [], tour: false }); _setNoAi(false);
    glSetCharMode('only'); pace.resetToStart(); updateFilterUI();
    _syncCharModeUI(); _syncOnSolo();
    load(true);
  },
});
filters.attach(document.querySelector('.list-header'));

function _setNoAi(on) {
  glNoAi = !!on;
  document.getElementById('glAi').innerHTML = fpAiPillsHTML(glNoAi, 'glPickNoAi');
}
function glPickNoAi(on) {
  if (on === glNoAi) return;
  _setNoAi(on);
  load(true);
}
_setNoAi(false);
// Solo games have no source, rules or AI: those filters hide.
function _syncOnSolo() {
  srf.setHidden(size.isSolo());
  document.getElementById('glAi').closest('.fp-sec').classList.toggle('hidden', size.isSolo());
}

// ── DATA ──────────────────────────────────────────────────────────────────────

async function load(reset = true) {
  if (reset) {
    _gameOffset = 0;
    // Don't wipe the DOM yet. keep current cards visible while fetching
  }
  const token = reset ? ++_loadToken : _loadToken;
  if (size.isSolo()) return _loadSolo(reset, token);

  // 'only': char_filter is the INCLUDED set (everything not excluded). Nothing
  // excluded → null (no restriction); excluding everything → empty array → no
  // games. 'with': with_filter is the picked villains; none picked → no filter.
  const included = glChars.filter(c => !pace.excluded.has(c.name)).map(c => c.name);
  const withArr  = glCharMode === 'with' && included.length ? included : null;
  const charArr  = glCharMode === 'only' && pace.excluded.size ? included : null;
  const countVal = size.value() !== 'all' ? size.value() : null;
  const locVal   = glFilterLocation || null;

  // All time sends no range, the same calls as before the period existed.
  const range   = period.isAll() ? {} : period.range();
  const filters = withArr
    ? { with_filter: withArr, count_filter: countVal, location_filter: locVal, ...range }
    : { char_filter: charArr, count_filter: countVal, location_filter: locVal, ...range };
  // Sources and rules (beta): sent only when picked, the same calls as before otherwise.
  Object.assign(filters, srf.params(), _playerParams(), glNoAi ? { people_only: true } : {});
  const suffix  = withArr ? '_with' : '';
  // A page of games, its players and tournaments, and the count; null if it
  // couldn't load (the error kept for the message).
  let error = null;
  const fetchPage = async offset => {
    const [page, count] = await Promise.all([
      db.rpc('get_game_page' + suffix, { ...filters, page_offset: offset, page_size: offset ? GAMES_MORE : GAMES_FIRST }),
      db.rpc('get_game_count' + suffix, filters),
    ]);
    if (page.error) { error = page.error; return null; }
    const games = page.data || [];
    const [players] = await Promise.all([fetchPlayersForGames(games.map(x => x.id)), attachTournaments(games)]);
    // In a set order (the database gives one by position only), so the same
    // page reads the same.
    players.sort((a, b) => String(a.game_id).localeCompare(String(b.game_id)) || a.position - b.position);
    return { games, players, total: Number(count.data) || 0 };
  };
  const failed = () => { document.getElementById('root').innerHTML = loadErrorHTML(t("Couldn't load the games"), error); };

  if (reset) {
    // The first page as kept on the device for these filters: drawn at once
    // (keptData, db.js); then fetched again behind (_glFresh), and drawn again
    // only if it changed.
    const key  = 'gl:' + suffix + JSON.stringify(filters);
    const kept = await keptData(key);
    if (token !== _loadToken) return;
    const show = d => {
      glGames = d.games; glPlayers = d.players; _gameOffset = d.games.length; _totalGames = d.total;
      _hasMore = glGames.length < _totalGames;
      _loaded  = true;
      document.getElementById('root').className = '';
      render();
    };
    if (kept) show(kept.value);
    _glFresh = freshData(key, () => fetchPage(0), kept).then(d => {
      if (token !== _loadToken) return;
      if (d) show(d);
      else if (!kept) failed();
    });
    if (!kept) await _glFresh;
    return;
  }

  const d = await fetchPage(_gameOffset);
  if (token !== _loadToken) return;
  if (!d) return failed();
  const g = d.games, newPlayers = d.players;
  _totalGames = d.total;
  const existingGameIds = new Set(glGames.map(x => x.id));
  const freshGames   = g.filter(x => !existingGameIds.has(x.id));
  const freshPlayers = newPlayers.filter(p => !existingGameIds.has(p.game_id));
  glGames   = [...glGames, ...freshGames];
  glPlayers = [...glPlayers, ...freshPlayers];
  _gameOffset += g.length;

  _hasMore = glGames.length < _totalGames;
  _loaded  = true;

  document.getElementById('root').className = '';
  render();
}

// Solo (solo.js): every solo game is loaded at once (they're few), then
// filtered and paged here: the level, then Among these keeps the games of an
// included villain, With these the picked villain's (one at most; none picked:
// every game).
async function _loadSolo(reset, token) {
  const solo = await loadSoloGames();
  if (token !== _loadToken) return;
  if (!solo) {
    document.getElementById('root').innerHTML = loadErrorHTML(t("Couldn't load the solo games"));
    return;
  }
  const included  = new Set(glChars.filter(c => !pace.excluded.has(c.name)).map(c => c.name));
  const villainOk = v => glCharMode === 'with' ? !included.size || included.has(v) : included.has(v);
  const villainOf = Object.fromEntries(solo.players.map(p => [p.game_id, p.character]));
  const { player_filter: nicks, creator_filter: by } = _playerParams();
  const nicksOf   = {};
  for (const p of solo.players) (nicksOf[p.game_id] ||= new Set()).add(p.nickname);
  const playerOk  = g => !nicks && !by || nicks && nicks.every(n => nicksOf[g.id]?.has(n)) || by && g.created_by === by;
  const games = soloOfLevel(soloInPeriod(solo, period.isAll() ? {} : period.range()), size.level()).games.filter(g =>
    (!glFilterLocation || g.location === glFilterLocation) && villainOk(villainOf[g.id]) && playerOk(g));

  glGames   = games.slice(0, reset ? GAMES_FIRST : glGames.length + GAMES_MORE);
  const ids = new Set(glGames.map(g => g.id));
  glPlayers = solo.players.filter(p => ids.has(p.game_id));
  _gameOffset = glGames.length;
  _totalGames = games.length;
  _hasMore = glGames.length < _totalGames;
  _loaded  = true;
  document.getElementById('root').className = '';
  render();
}

// ── FILTER ────────────────────────────────────────────────────────────────────

function toggleCharFilter() {
  const panel   = document.getElementById('charFilterPanel');
  const chevron = document.getElementById('charChevron');
  const open    = panel.classList.toggle('open');
  chevron.classList.toggle('open', open);
  if (!open) load(true);   // closing the menu commits the selection
}

// Updates the panel UI only. The game list is NOT refetched here, that happens
// when the panel closes (Done or the toggle), so toggling characters never
// reloads mid-edit.
function updateFilterUI() {
  // With these at its limit: the villains not picked gray out.
  _syncWithOrder();
  document.getElementById('charFilterPanel').classList.toggle('with-capped', glCharMode === 'with' && _withOrder.length >= _withLimit());
  _syncBoxNames();
  // The toggle sums the filter up: "Villains | among 12" or "Villains | with
  // Ursula, Jafar" (names up to two, then a count); nothing after it when off.
  const picked = glChars.filter(c => !pace.excluded.has(c.name)).map(c => c.name);
  let summary = '';
  if (_charFilterActive()) {
    summary = glCharMode === 'with'
      ? (picked.length <= 2
          ? t('with {names}', { names: picked.map(villainNameInline).join(', ') })
          : t('with {n}', { n: picked.length }))
      : t('among {n}', { n: picked.length });
  }
  document.getElementById('charFilterSummary').innerHTML = summary ? `<span class="sep"> | </span>${summary}` : '';
}

// True when the villain filter actually narrows the list.
function _charFilterActive() {
  return glCharMode === 'with' ? pace.excluded.size < glChars.length : pace.excluded.size > 0;
}

// The 'with' mode needs the get_game_page_with / get_game_count_with functions;
// without them the switch stays hidden and the filter works as before.
// Its answer kept on the device: the switch shows at once, checked behind.
async function _probeWithMode() {
  const kept = await keptData('gl_with_mode');
  const fresh = freshData('gl_with_mode', async () => {
    const { error } = await db.rpc('get_game_count_with', { with_filter: [], count_filter: null, location_filter: null });
    return { ok: !error };
  }, kept).then(v => { if (v) setVisible('glCharMode', v.ok); });
  if (kept) setVisible('glCharMode', kept.value.ok);
  else await fresh;
}

// The filter's state, to set aside and bring back.
const _paceState = () => ({ excluded: [...pace.excluded], selectedPace: pace.selectedPace, pacePlus: pace.pacePlus, mineOn: pace.mineOn });

// Keeps _withOrder in step with the picks (a new pick goes last).
function _syncWithOrder() {
  if (glCharMode !== 'with') { _withOrder = []; return; }
  const picked = new Set(glChars.filter(c => !pace.excluded.has(c.name)).map(c => c.name));
  _withOrder = _withOrder.filter(n => picked.has(n));
  for (const n of picked) if (!_withOrder.includes(n)) _withOrder.push(n);
}

// With these: a box name picks its whole box or clears it, never part of it.
// It clears the box when any of its villains is picked; it picks them all only
// if they all fit under the limit, otherwise it grays out.
function _syncBoxNames() {
  const free = _withLimit() - _withOrder.length;
  for (const group of document.querySelectorAll('#charGrid .box-group')) {
    const names = new Set([...group.querySelectorAll('.char-pill')].map(p => p.dataset.name));
    const none  = [...names].every(n => pace.excluded.has(n));   // none of the box picked
    const btn = group.querySelector('.box-name');
    if (btn) btn.disabled = glCharMode === 'with' && none && names.size > free;
  }
}

// With these: down to the limit, keeping the villains picked first.
function _capWithPicks() {
  _syncWithOrder();
  if (_withOrder.length <= _withLimit()) return;
  const keep = new Set(_withOrder.slice(0, _withLimit()));
  pace.restoreState({ ..._paceState(), excluded: glChars.map(c => c.name).filter(n => !keep.has(n)) });
}

function glSetCharMode(mode) {
  if (mode === glCharMode) return;
  if (mode === 'with') {
    _onlySnapshot = _paceState();
    glCharMode = mode;
    pace.excludeAll();
  } else {
    glCharMode = mode;
    pace.restoreState(_onlySnapshot || {});
  }
  _syncCharModeUI();
}

function _syncCharModeUI() {
  const withMode = glCharMode === 'with';
  document.getElementById('charFilterPanel').classList.toggle('with-mode', withMode);
  document.querySelectorAll('#glCharMode .seg-btn').forEach(b => b.classList.toggle('on', b.dataset.mode === glCharMode));
  // What the mode does, its key words in bold (static strings, so innerHTML is safe).
  const solo = size.isSolo();
  document.getElementById('glFilterHint').innerHTML = withMode
    ? (solo ? t('Shows the solo games of the <strong>selected</strong> villain (a solo game has only one).')
            : t('Shows games played with <strong>at least</strong> the selected villains (others can play too).'))
    : (solo ? t('Shows the solo games of the <strong>included</strong> villains.')
            : t('Shows games played <strong>only</strong> among the included villains (not necessarily all of them).'));
  updateFilterUI();
  _syncResetBtn();
}

// ── PACE / MY-BOXES SELECTION ──────────────────────────────────────────────────
// Exactly the new-game model, applied to the log: clicking a character excludes
// it (struck through), pace is a single-select that RESETS the pool to that
// color's band (Pace+ also covers the neighbors), and "My boxes" is a sticky
// toggle every reset takes into account. The included set (everything not
// excluded) feeds char_filter, so games using any excluded character drop out.
// State + DOM sync live in the shared pace-filter controller; these are just the
// filter toolbar's onclick targets.

function glToggleMine()      { pace.toggleMine(); }
function glExcludeAll()      { pace.excludeAll(); }
function glIncludeAll()      { pace.includeAll(); }
// Reset: back to no filter, everyone in ('only') or nobody picked ('with').
function glResetFilter()     { if (glCharMode === 'with') pace.excludeAll(); else pace.resetToStart(); }
// Reset is off while the filter is already at its start.
function _syncResetBtn() {
  const btn = document.getElementById('glResetBtn');
  if (!btn) return;
  btn.disabled = glCharMode === 'with' ? pace.excluded.size >= glChars.length : pace.isDefault();
  const all = document.getElementById('glIncludeAll');   // off with every villain in already
  if (all) all.disabled = !pace.excluded.size;
}

function showErr(msg) {
  showError('err', msg);
}

// "Done" just closes the panel, closing is what commits the selection.
function applyCharFilter() {
  if (document.getElementById('charFilterPanel').classList.contains('open')) toggleCharFilter();
}

function clearLocationFilter() {
  glFilterLocation = null;
  load(true);
}

// The header's search: players (as the profile's search) and locations
// (search_locations does the DISTINCT + LIMIT server-side), asked per
// keystroke. A pick becomes a pill over the list and the box empties.
function _attachSearch() {
  document.getElementById('locationSearchInput').disabled = false;
  attachSearchBox({
    inputId:    'locationSearchInput',
    dropdownId: 'locationDropdown',
    debounceMs: 200,
    fetchOptions: async q => {
      const [players, locs] = await Promise.all([
        db.from('profiles').select('nickname, avatar_url, default_avatar').ilike('nickname', `${q}%`).not('nickname', 'is', null).limit(5),
        db.rpc('search_locations', { q }),
      ]);
      const picked = new Set(_pickedNicks());
      return [...(players.data || []).filter(p => !picked.has(p.nickname)), ...(locs.data || []).slice(0, 5).map(l => ({ location: l }))];
    },
    renderOption: o => o.location != null
      ? `<div class="cs-option" data-loc="${_esc(o.location)}"><span class="gl-opt-ico" aria-hidden="true">📍</span><span>${_esc(o.location)}</span></div>`
      : `<div class="cs-option" data-nick="${_esc(o.nickname)}">${playerAvatarHTML(resolveAvatar(o))}<span>${_esc(o.nickname)}</span></div>`,
    onSelect: opt => opt.dataset.nick != null ? _applyPlayer(opt.dataset.nick) : _applyLocationOption(opt.dataset.loc),
  });
}

function _closeSearch() {
  document.getElementById('locationSearchInput').value = '';
  document.getElementById('locationDropdown').classList.remove('open');
}

function _applyLocationOption(loc) {
  glFilterLocation = loc;
  _closeSearch();
  load(true);
}

// ── PLAYER FILTER ─────────────────────────────────────────────────────────────

// Every nickname the games must have at the table: you (My games) first.
const _myNick = () => glMyGames && getCurrentUser() ? getCurrentProfile()?.nickname || null : null;
const _pickedNicks = () => [...new Set([_myNick(), ...glFilterPlayers].filter(Boolean))];

// What the database gets (get_game_page's player_filter, a list played
// together, and creator_filter): My games alone are yours played or recorded
// (the ones you can open or delete); with players, the games you played with them.
function _playerParams() {
  const me = getCurrentUser(), nicks = _pickedNicks();
  // My wins: the games you won, with the players picked (winner_filter).
  if (glMyGames === 'wins' && me) return { player_filter: nicks.length ? nicks : null, winner_filter: me.id };
  if (glMyGames && me && !glFilterPlayers.length) return { player_filter: nicks.length ? nicks : null, creator_filter: me.id };
  return nicks.length ? { player_filter: nicks } : {};
}

function _applyPlayer(nick) {
  _closeSearch();
  if (_pickedNicks().includes(nick) || _pickedNicks().length >= GL_MAX_PLAYERS) return;
  glFilterPlayers = [...glFilterPlayers, nick];
  _syncPlayerUrl();
  load(true);
}

function clearPlayerFilter(i) {
  glFilterPlayers = glFilterPlayers.filter((_, j) => j !== i);
  _syncPlayerUrl();
  load(true);
}

// One button, three steps: 👤 My games, then 👑 My wins, then off.
function glToggleMyGames() {
  glMyGames = { false: 'games', games: 'wins', wins: false }[glMyGames];
  if (glMyGames) glFilterPlayers = glFilterPlayers.filter(n => n !== getCurrentProfile()?.nickname);   // you're in already
  _syncPlayerUrl();
  load(true);
}

function _syncMyGamesBtn() {
  const btn = document.getElementById('glMyGamesBtn');
  if (!btn) return;
  setVisible(btn, !!getCurrentUser());
  btn.classList.toggle('on', !!glMyGames);
  btn.classList.toggle('win', glMyGames === 'wins');   // 👑 My wins in gold
  btn.setAttribute('aria-pressed', !!glMyGames);
  btn.textContent = glMyGames === 'wins' ? `👑 ${t('My wins')}` : `👤 ${t('My games')}`;
}

// The player in the address, so the page can be linked and comes back as it was.
function _syncPlayerUrl() {
  _syncMyGamesBtn();
  const p = new URLSearchParams(location.search);
  p.delete('player'); p.delete('mine');
  if (glMyGames) p.set('mine', glMyGames === 'wins' ? 'wins' : '1');
  for (const n of glFilterPlayers) p.append('player', n);
  const q = p.toString();
  history.replaceState(history.state, '', location.pathname + (q ? `?${q}` : '') + location.hash);
}

// ── DOWNLOAD ──────────────────────────────────────────────────────────────────
// The beta, signed in: the games of these filters in a CSV file (gameLogCsvRows,
// games-csv.js), without names. Not with a player picked, whose games it would
// tell (yours are in Account's file), nor on Solo (every solo game is somebody's).
function _syncDownloadBtn() {
  setVisible('glDownloadBtn', IS_BETA && !!getCurrentUser() && !size.isSolo() && !glFilterPlayers.length && !glMyGames && _totalGames > 0);
}

// The online games against the AI, as loadOfficialGames gives the others.
async function _aiGames() {
  const { rows, error } = await _fetchAllRows(() => db.from('games')
    .select('id, played_at, time_unknown, time_zone, duration_minutes, num_turns, source, rules, location, game_players(character, position, is_winner, is_ai)').eq('variant', 'ai').order('id'));
  if (error) throw error;
  return rows.map(({ game_players, ...g }) => ({ ...g, ai: true, seats: game_players, at: g.played_at ? Date.parse(g.played_at) : null, tournament: false }));
}

// The list's filters on every game (load() asks the database the same).
async function _listedGames() {
  const included = new Set(glChars.filter(c => !pace.excluded.has(c.name)).map(c => c.name));
  const loc = glFilterLocation;
  const [people, ai, there] = await Promise.all([loadOfficialGames(), glNoAi ? [] : _aiGames(),
    loc && _fetchAllRows(() => db.from('games').select('id').eq('location', loc).is('variant', null).order('id'))]);   // the games kept have no place
  if (there?.error) throw there.error;
  const ids = there && new Set(there.rows.map(r => r.id.slice(0, 12)));
  const villainsOk = g => glCharMode === 'with' ? [...included].every(v => g.seats.some(s => s.character === v))
    : !pace.excluded.size || g.seats.every(s => !s.character || included.has(s.character));
  return gamesIn([...people, ...ai], period.range(), size.value()).filter(g => srf.matches(g) && villainsOk(g) && (!loc || (g.ai ? g.location === loc : ids.has(g.id.slice(0, 12)))));
}

// At most this many files a day, per account on this device; said only once reached.
const GL_DOWNLOADS_A_DAY = 50;
const _downloadsKey = () => `divilytics_gl_downloads_${getCurrentUser()?.id}`;
function _downloadsToday() {
  try {
    const d = JSON.parse(localStorage.getItem(_downloadsKey()));
    return d?.day === new Date().toDateString() ? d.n : 0;
  } catch (_) { return 0; }
}
function _countDownload() {
  try { localStorage.setItem(_downloadsKey(), JSON.stringify({ day: new Date().toDateString(), n: _downloadsToday() + 1 })); } catch (_) {}
}

async function glDownload() {
  document.querySelectorAll('.filter-char-panel.open .filter-apply-btn').forEach(b => b.click());   // picks not applied yet
  clearError('err');
  if (_downloadsToday() >= GL_DOWNLOADS_A_DAY) return showErr(t("You've reached today's download limit. Try again tomorrow."));
  const btn = document.getElementById('glDownloadBtn');
  btn.disabled = true;
  try {
    const games = await _listedGames();
    if (!games.length) return showErr(t('No games for this filter'));
    const ai = games.filter(g => g.ai).length;
    openConfirmSheet({
      id: 'glDownloadSheet', title: t('Download these games'), confirmLabel: t('Download'),
      bodyHTML: `<p class="modal-hint">${tn(games.length, "You're downloading <strong>{n} game</strong> as a CSV file, with date, villains, winner, duration and source.",
          "You're downloading <strong>{n} games</strong> as a CSV file, with date, villains, winner, duration and source.")}</p>
        <p class="modal-hint">${t("If you share this data, please credit DiVilytics and the sources.")}</p>
        ${ai ? `<p class="modal-hint">⚠️ ${tn(ai, '<strong>{n} game is against the AI</strong>. To leave it out, use the filters.', '<strong>{n} games are against the AI</strong>. To leave them out, use the filters.')}</p>` : ''}`,
      onConfirm: () => {
        _downloadCsv(gameLogCsvRows(games), `DiVilytics-game-log-${new Date().toISOString().slice(0, 10)}.csv`);
        _countDownload();
      },
    });
  } catch (e) {
    console.error('glDownload failed:', e);
    showErr(t("Couldn't load the games"));
  } finally {
    btn.disabled = false;
  }
}

// Open: the filters, the games loaded and the scroll are kept for the ← back (lang.js).
function glRememberOpen() { saveViewState(); }

// ── RENDER ────────────────────────────────────────────────────────────────────

function render() {
  // Don't render the empty/"no games" state before the first load has run,
  // otherwise the initAuth callback flashes it over the loading spinner.
  if (!_loaded) return;
  _syncDownloadBtn();

  const hint         = document.getElementById('resultsHint');
  const solo         = size.isSolo();
  const filterActive = (size.value() !== 'all' && !solo) || size.level() !== 'all' || _charFilterActive() || glFilterLocation !== null || !period.isAll()
                     || glFilterPlayers.length > 0 || glMyGames;
  const root         = document.getElementById('root');

  const pillArea = document.getElementById('locationPillArea');
  if (pillArea) pillArea.innerHTML =
    glFilterPlayers.map((n, i) => filterPillHTML(`👤 ${n}`, `clearPlayerFilter(${i})`)).join('')
    + (glFilterLocation ? locationFilterPillHTML(`📍 ${glFilterLocation}`, 'clearLocationFilter') : '');

  // Solo: what it is, above its games.
  const soloHint = solo ? soloHintHTML() : '';

  if (_totalGames === 0) {
    hint.textContent = '';
    root.className = '';
    if (solo && !filterActive) {
      root.innerHTML = soloHint + emptyStateHTML('⚔️', t('No solo games yet'), t('To record one, pick Solo in New Game, where you choose the number of players.'),
        `<a class="btn btn-primary" href="new-game.html">${t('+ New Game')}</a>`);
    } else if (!filterActive) {
      root.innerHTML = emptyStateHTML('⚔️', t('No games yet'), t('Record your first game to get started.'),
        `<a class="btn btn-primary" href="new-game.html">${t('+ New Game')}</a>`);
    } else if (solo) {
      root.innerHTML = soloHint + emptyStateHTML('🔍', t('No games for this filter'), t('Try adjusting the filters.'));
    } else {
      root.innerHTML = emptyStateHTML('🔍', t('No games for this filter'), t('Try adjusting the filters.'));
    }
    return;
  }

  hint.textContent = glGames.length < _totalGames
    ? t('{shown} of {total} games', { shown: glGames.length, total: _totalGames })
    : tn(_totalGames, '{n} game', '{n} games');

  // Pre-group glPlayers by game_id to avoid O(n²) scans in the render loop
  const byGame = {};
  for (const p of glPlayers) {
    if (!byGame[p.game_id]) byGame[p.game_id] = [];
    byGame[p.game_id].push(p);
  }

  root.className = 'games-list';
  root.innerHTML = soloHint;

  for (const g of glGames) {
    const gp = sortGamePlayers(byGame[g.id] || []);
    root.appendChild(buildCard(g, gp));
  }
  layoutGameCardMeta(root);

  if (_hasMore) appendLoadMore(root, () => load(false));
}

function buildCard(g, gp) {
  const me = getCurrentUser();
  return buildGameCard(g, gp, {
    isSelf: p => me && p.user_id === me.id,
    actions: gameCardActionsHTML(g, gp, { onOpen: 'glRememberOpen', onDeleted: 'load' }),   // game-card.js
    onLocationClick: loc => _applyLocationOption(loc),
    layout: 'rows',
    soloLabel: !size.isSolo(),   // a list of solo games only: no need to say it
  });
}

// ── BOOT ──────────────────────────────────────────────────────────────────────
// The filters always start fresh: a page the browser brings back from its
// back/forward cache (Safari keeps it as you left it) is loaded again.
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around (ⓘ by the intro): the search, the filters (their panel open,
// section by section), your games, the download and a game's card, on the list as it is
// (tour.js). Signed out, My games, the download and Open show as they would signed in. Nothing
// is applied: at the end the panels fold and the list is drawn as it was.
function startGameLogTour() {
  const panel = document.getElementById('charFilterPanel');
  const villains = open => { panel.classList.toggle('open', open); document.getElementById('charChevron').classList.toggle('open', open); };
  const panelOpen = (open, vil = false) => () => { villains(vil); filters.show(open); };
  // The buttons a signed-in player has, on the first card and above the list.
  const mine = () => {
    filters.show(false); villains(false);
    setVisible('glMyGamesBtn', true);
    setVisible('glDownloadBtn', IS_BETA);
    const card = document.querySelector('#root .game-card');
    if (card && !card.querySelector('.card-actions')) card.insertAdjacentHTML('beforeend', `<div class="card-actions tour-demo"><a class="btn btn-ghost">${t('Open')}</a></div>`);
  };
  startTour([
    { el: '#locationSearch', prep: panelOpen(false), text: t('Search a <b>player or a place</b>: each one you pick is a pill over the list, which keeps the games with all of them. Tap a pill (<b>Clear</b>) to drop it.') },
    { el: '.fp-row > .fp-btn', prep: panelOpen(false), text: t('The <b>filters</b>, under the funnel: it shows how many are on, the line beside it which.') },
    { el: '#glSize', prep: panelOpen(true), text: t('The number of players: <b>All</b>, or 2P to 6P. <b>Solo</b>, the unofficial solo variant, is dashed and has its <b>Difficulty</b> beside it.') },
    { el: '#glPeriod', prep: panelOpen(true), text: t('<b>All time</b>, a year, or a month of that year.') },
    { el: ['#charFilterToggle', '#charFilterPanel .filter-top', '#glFilterHint', '#charFilterPanel .filter-actions'], prep: panelOpen(true, true), text: t('The <b>villains</b>: <b>Among these</b> keeps the games played only among the villains on, <b>With these</b> those with all the picked ones at the table. My boxes and the paces pick many at once.') },
    { el: () => [...document.querySelectorAll('#glSrf > .filter-char-toggle')], prep: panelOpen(true), text: t('The <b>sources</b> (recorded here, online games, the community\'s) and the <b>rules</b>. Under them, whether to list the online <b>games against the AI</b> too.') },
    { el: '#glMyGamesBtn', prep: mine, text: t('Signed in, <b>👤 My games</b>: only the games you played or recorded. Tap it again for <b>👑 My wins</b>, once more for every game.') },
    IS_BETA && { el: '#glDownloadBtn', prep: mine, text: t('Signed in, <b>download</b> the games of these filters: a CSV file without players or places.') },
    { el: '#root .game-card', prep: mine, text: t('A game: when, how long, its rounds and its place; the villains in play order, each with its player, 👑 the winner. A villain or a player opens their page.') },
    { el: '#root .card-actions', prep: mine, text: t('<b>Open</b>, on the games you played or recorded, shows the game\'s page: its QR code, the villains to claim, its details to fix.') },
  ].filter(Boolean), { id: 'game-log', onEnd: () => { villains(false); filters.show(false); _syncMyGamesBtn(); render(); } });
}

init();
