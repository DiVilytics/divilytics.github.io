// ── STATE ─────────────────────────────────────────────────────────────────────
// Static character data (objectives, FAQ) is loaded from JSON via db.js.

let csMode    = 'chance';   // 'chance' (Δ Wins, as on the villains' Leaderboard) | 'pct' | 'count' | 'games'
let csChar    = null;      // character record from DB
let csBuckets = null;      // computed stats per player count
// Matchups (as on the Leaderboard): every official game (loadOfficialGames,
// loaded after the numbers; null until then, false if it couldn't), and the
// order of the opponents: 'score' in the Leaderboard's groups (Winning, Even,
// Losing, Too few), or all in one grid by 'w' its wins or 'n' the games
// together.
let csGames  = null;
let csMuSort = 'score';
let csAllChars  = [];        // full character list for search
let csBoxInfo   = {};        // loadBoxInfo(), used to order box groups by release date
let csAvg       = {};        // avg duration / rounds per table size: { all: { dur, turns }, 2: …, … }
let csLoading   = false;     // stats requested but not in yet: render() draws the layout with '-' values
// The tables' rows: Overall and 2p…6p and, in a dashed table under them, Solo
// by difficulty, Easy, Medium and Hard (solo.js: this villain's solo games,
// never counted in Overall). Tapping a row shows its numbers in the boxes on
// top; Overall at first.
let csRow       = 'all';     // 'all' | 2…6 | 'solo' (every solo game)
let csSolo      = null;      // this villain's solo games, { games, players }; null until loaded or if they couldn't load
// The filters (a villain's page only, renderDetailPage): the period and
// Sources and Rules, in the filter panel. With none on, the numbers are the
// server's (csBuckets, csAvg); with some, they're counted from every official
// game (csGames, once loaded: '-' until then). The period also narrows Solo;
// Sources and Rules don't (solo games have neither).
let csPeriod = null, csSrf = null, csFilters = null;
const _csFiltered = () => !!csPeriod && (!csPeriod.isAll() || !!csSrf.get());

// ── INIT ──────────────────────────────────────────────────────────────────────

async function init() {
  setActiveNav('villains.html');
  const params   = new URLSearchParams(location.search);
  const charName = (params.get('vil') || '').trim();
  // Detail view: the way back shows before any data loads (to its box once
  // known); the portrait and the name are already drawn (villains.html).
  if (charName) _setVillainBack();
  await initAuth();

  // A language switch brings back the grouping and the switches (lang.js).
  const saved = takeViewState();
  if (saved) { csMode = saved.mode; if (['score', 'w', 'n'].includes(saved.muSort)) csMuSort = saved.muSort; csRow = SOLO_LEVEL_IDS.includes(saved.row) ? 'solo' : saved.row ?? 'all'; }
  keepViewState(() => ({ rosterView: csRosterView, mode: csMode, muSort: csMuSort, row: csRow, period: csPeriod?.get(), srf: csSrf?.get() }));

  if (charName) { _csCreateFilters(saved); await renderDetailPage(charName); return; }

  // ?pace= opens the roster straight into pace view, scrolled to that band
  // (mirrors how ?box= scrolls to a box group).
  const pace = (params.get('pace') || '').trim().toLowerCase();
  if (['green', 'yellow', 'orange', 'red', 'gray'].includes(pace)) {
    csRosterView = 'pace';
    await renderRosterPage(`pace-${pace}`);
  } else {
    const box = (params.get('box') || '').trim();
    if (box) csRosterView = 'box';   // to that box's group
    else if (saved) csRosterView = saved.rosterView;
    await renderRosterPage(box);
  }
}

// Roster grouping mode: 'box' (the curated default), 'pace' (by the four
// objective paces) or 'az' (by name). The seg in the controls row flips them.
let csRosterView = 'box';

async function renderRosterPage(scrollBox) {
  document.title = `DiVilytics | ${t('Villains')}`;

  [csAllChars, csBoxInfo] = await Promise.all([loadCharacters(), loadBoxInfo()]);
  document.getElementById('csSearchInput').disabled = false;
  _attachCharSearch();

  const root = document.getElementById('csRoot');
  root.className = '';
  // On top, the whole F.A.Q. (a villain's page links to its own topic; on the
  // beta it's a page of the menu instead); then the roster.
  root.innerHTML =
    `<a class="home-section-link cs-faq-link release-only" href="faq.html">
       <span class="home-section-icon">📜</span>
       <div class="home-section-text">
         <span class="home-section-name">${t('Disney Villainous F.A.Q.')}</span>
         <span class="home-section-desc">${t('The official rules, plus clarifications, general and villain by villain.')}</span>
       </div>
     </a>
     <div class="cs-roster-controls">
       <span class="cs-roster-controls-lbl">${t('Groups:')}</span>
       ${_rosterViewSegHTML()}
     </div>
     <div id="csGroups">${_rosterGroupsHTML(csAllChars)}</div>`;

  if (scrollBox) {
    requestAnimationFrame(() => document.getElementById(scrollBox)?.scrollIntoView({ block: 'start' }));
  }
}

// 📦 by box, 🚦 by pace, 🔤 by name, as the villain menus' Groups (ui.js menuOrderSegHTML); the words in the tooltip.
function _rosterViewSegHTML() {
  return segHTML(menuOrderOpts(), csRosterView, v => `csSetRosterView('${v}')`, { sm: true, cls: 'cs-roster-seg' });
}

// Flip the grouping without reloading: re-render only the groups + seg state.
function csSetRosterView(v) {
  if (v === csRosterView) return;
  csRosterView = v;
  const groups = document.getElementById('csGroups');
  if (groups) groups.innerHTML = _rosterGroupsHTML(csAllChars);
  document.querySelectorAll('.cs-roster-seg .seg-btn')
    .forEach(b => { b.classList.toggle('on', b.dataset.id === v); b.setAttribute('aria-pressed', b.dataset.id === v); });
}

// The roster in its groups (villainGroups, ui.js; primary box only: reprint
// boxes such as Darkness Brewing don't get a group of their own here).
function _rosterGroupsHTML(chars) {
  return villainRosterHTML(villainGroups(chars, csBoxInfo, csRosterView),
    c => `villains.html?vil=${encodeURIComponent(c.name)}`);
}

function _showCsEmpty(html) {
  const el = document.getElementById('csRoot');
  el.className = '';
  el.innerHTML = html;
}

// A villain page's ← link (ui.js): up to the roster, at the villain's box once
// known.
function _setVillainBack() {
  document.getElementById('csBack').style.visibility = '';   // its room was kept (villains.html)
  setBackLink('csBack', {
    parent: { href: csChar?.box ? `villains.html?box=${boxAnchorId(csChar.box)}` : 'villains.html', label: t('Villains'),
              is: (u, f) => f === 'villains.html' && !u.searchParams.has('vil') },
  });
}

// The period and Sources and Rules, in the filter panel on their line above
// the summary (render attaches it); a change redraws the page.
function _csCreateFilters(saved) {
  csPeriod = createPeriodFilter('csPeriod', { onChange: () => render() });
  csSrf    = createSourceRulesFilter('csSrf', { onChange: () => render() });
  csFilters = createFilterPanel({
    sections: [
      { label: t('Period'), el: document.getElementById('csPeriod'), active: () => fpPeriodWords(csPeriod), idle: t('All time') },
      { label: t('More filters'), el: document.getElementById('csSrf'), active: () => fpSrfWords(csSrf), idle: t('All games'), lineOrder: -1 },
    ],
    onReset: () => { csPeriod.set(null); csSrf.set({ sources: [], rules: [], tour: false }); render(); },
    inline: true,
  });
  if (saved) { csPeriod.set(saved.period); csSrf.set(saved.srf); }
  csPeriod.load();
}

// The numbers with the filters on, from every official game: the rows' as
// _foldBuckets's and the averages as renderDetailPage's; null until the games
// are in.
function _csFilteredStats() {
  if (!csGames) return null;
  const name = csChar.name;
  const zero = () => ({ games: 0, wins: 0, exp: 0, vari: 0 });
  const buckets = { all: zero(), 2: zero(), 3: zero(), 4: zero(), 5: zero(), 6: zero() };
  const bySize = {};
  for (const g of gamesIn(csGames, csPeriod.range()).filter(csSrf.matches)) {
    const seat = g.seats.find(s => s.character === name);
    if (!seat) continue;
    const n = g.seats.length, w = seat.is_winner ? 1 : 0;
    for (const k of n >= 2 && n <= 6 ? ['all', n] : ['all']) {
      const b = buckets[k];
      b.games++; b.wins += w;
      if (n >= 2 && n <= 6) { b.exp += 1 / n; b.vari += 1 / n * (1 - 1 / n); }
      const a = bySize[k] ||= { dur: [], turns: [] };
      a.dur.push(g.duration_minutes); a.turns.push(g.num_turns);
    }
  }
  return { buckets, avg: Object.fromEntries(Object.entries(bySize).map(([k, b]) => [k, { dur: avg(b.dur), turns: avg(b.turns) }])) };
}

// This villain's solo games in the period picked.
function _csSoloIn() {
  if (!csSolo || !csPeriod || csPeriod.isAll()) return csSolo;
  const { from_ts, to_ts } = csPeriod.range();
  const from = Date.parse(from_ts), to = Date.parse(to_ts);
  const games = csSolo.games.filter(g => { const at = g.played_at && Date.parse(g.played_at); return at && at >= from && at < to; });
  const ids = new Set(games.map(g => g.id));
  return { games, players: csSolo.players.filter(p => ids.has(p.game_id)) };
}

// A villain's page: its numbers as kept on the device (keptData, db.js: its
// stats by table size, its averages, its solo games) and the official games'
// copy (its matchups) drawn at once, fully working; then both fetched again
// behind, and drawn again only if they changed. The first time, its final
// layout with '-' values while they load (same boxes, seg and table rows), so
// nothing shifts when the numbers arrive; the decks under them.
async function renderDetailPage(charName) {
  document.title = `DiVilytics | ${villainName(charName)}`;

  [csAllChars, csBoxInfo] = await Promise.all([loadCharacters(), loadBoxInfo()]);
  csChar     = csAllChars.find(c => c.name === charName);
  _setVillainBack();

  if (!csChar) {
    document.getElementById('csIdentity').innerHTML = '';
    _showCsEmpty(emptyStateHTML('⚠️', t('Villain not found'), t('“{name}” isn\'t a villain on DiVilytics.', { name: _esc(charName) })));
    return;
  }

  await _renderCharIdentity();
  document.getElementById('csSearchInput').disabled = false;
  _attachCharSearch();

  const key = 'vil:' + charName;
  const [kept, keptGames] = await Promise.all([keptData(key), keptOfficialGames()]);
  const show = d => {
    csBuckets = _foldBuckets(d.buckets);
    csAvg     = d.avg;
    csSolo    = d.solo;
    csLoading = false;
  };
  if (kept) {
    show(kept.value);
    csGames = keptGames;   // null: its matchups once the games are in
    render();
  } else {
    csBuckets = _foldBuckets([]); csAvg = {}; csSolo = null;
    csLoading = true;
    render();
  }
  renderDeck(charName);

  let error = null;
  const fresh = await freshData(key, async () => {
    const d = await _fetchVillain(charName);
    if (d?.error) { error = d.error; return null; }
    return d;
  }, kept);
  if (!fresh && !kept) {
    csLoading = false;
    _showCsEmpty(loadErrorHTML(t("Couldn't load the stats"), error));
    return;
  }
  if (fresh) show(fresh);
  // Then the matchups, from every official game (the Leaderboard's, kept).
  let games;
  try { games = await loadOfficialGames(); } catch (_) { games = false; }
  const sameGames = kept && keptGames && officialGamesUnchanged();
  if (!sameGames) csGames = games;
  if (fresh || !sameGames) render();
}

// A villain's numbers: its stats by table size (one RPC, server-side, no row
// limit), the average duration and rounds of every official game it was
// played in (by table size: each game with its number of seats; paged past
// the row cap so a heavily played villain's aren't from a sample) and its solo
// games. { error } if the stats can't load.
async function _fetchVillain(charName) {
  const [{ data: buckets, error }, { rows: dgames }, solo] = await Promise.all([
    db.rpc('character_bucket_stats', { char_name: charName }),
    _fetchAllRows(() => db
      .from('game_players')
      .select('games!inner(duration_minutes, num_turns, game_players(count))')
      .eq('character', charName)
      .is('games.variant', null)),   // official games only
    loadSoloGames(),
  ]);
  if (error) return { error };
  const bySize = {};   // 'all' | size → { dur: [], turns: [] }
  for (const { games: g } of dgames || []) {
    for (const k of ['all', g?.game_players?.[0]?.count]) {
      const b = bySize[k] ||= { dur: [], turns: [] };
      b.dur.push(g?.duration_minutes);
      b.turns.push(g?.num_turns);
    }
  }
  const avgs = Object.fromEntries(Object.entries(bySize).map(([k, b]) => [k, { dur: avg(b.dur), turns: avg(b.turns) }]));
  let soloOf = null;
  if (solo) {
    const seats = solo.players.filter(p => p.character === charName);
    const ids   = new Set(seats.map(p => p.game_id));
    soloOf = { games: solo.games.filter(g => ids.has(g.id)), players: seats };
  }
  const order = (b) => JSON.stringify(b);
  return { buckets: (buckets || []).slice().sort((a, b) => order(a) < order(b) ? -1 : 1), avg: avgs, solo: soloOf };
}

// Villains with no text in strategies.json (tools/check-data.mjs checks it).
const NO_STRATEGIES = new Set(['Prince Hans', 'Ernesto de la Cruz']);

async function _renderCharIdentity() {
  const [objectives, guides, decks, faq] = await Promise.all([loadObjectives(), loadVillainGuides(), loadVillainDecks(), loadFaq()]);
  // The objective lives in the guide sheet; every villain with an objective or a
  // guide gets the link, even if the sheet holds only the objective for now.
  const guideLink  = objectives[csChar.name] || guides[csChar.name]
    ? `<span class="char-meta-item"><button class="char-guide-link" type="button" onclick="openGuide()">${t('Villain guide')} ›</button></span>`
    : '';
  // Its decks, in their sheet (renderDeck, openDecks).
  const cardsLink  = decks[csChar.name]
    ? `<span class="char-meta-item"><button class="char-guide-link" type="button" onclick="openDecks()">${t('Decks')} ›</button></span>`
    : '';
  // Its realm, the board piece, wide and unmasked in the zoom (openRealm).
  const realmLink  = `<span class="char-meta-item"><button class="char-guide-link" type="button" onclick="openRealm()">${t('Realm')} ›</button></span>`;
  // Its rules clarifications, its topic on faq.html; grayed when the F.A.Q.
  // have none for it (as a player's Tournaments 0), so every villain has the
  // same line. [TAG] reworks (e.g. "Ursula [I2E]") are villains of their own:
  // only entries filed under their full name.
  const faqLink    = faq.villains?.[csChar.name]?.length
    ? `<span class="char-meta-item"><a class="char-guide-link" href="faq.html?topic=${encodeURIComponent(csChar.name)}">${t('F.A.Q.')} ›</a></span>`
    : `<span class="char-meta-item"><button class="char-guide-link" type="button" disabled>${t('F.A.Q.')} ›</button></span>`;
  // Its strategies, on the beta (strategies.html): the reworks have none yet.
  const stratLink  = !IS_BETA ? '' : !/\[/.test(csChar.name) && !NO_STRATEGIES.has(csChar.name)
    ? `<span class="char-meta-item"><a class="char-guide-link" href="strategies.html?vil=${encodeURIComponent(csChar.name)}">${t('Strategies')} ›</a></span>`
    : `<span class="char-meta-item"><button class="char-guide-link" type="button" disabled>${t('Strategies')} ›</button></span>`;
  // The identity (ui.js), then the links on a line of their own.
  const links = guideLink + cardsLink + realmLink + faqLink + stratLink;
  document.getElementById('csIdentity').innerHTML =
    villainIdentityHTML(csChar, csBoxInfo) + (links ? `<p class="char-meta"><span class="char-meta-row">${links}</span></p>` : '');
}

// Each row's games and wins, and for Δ Wins (chanceDelta, stats-table.js) the
// wins expected by chance and their variance: games / k and games / k (1 - 1/k)
// at k players, Overall their sums.
function _foldBuckets(buckets) {
  const zero = () => ({ games: 0, wins: 0, exp: 0, vari: 0 });
  const out = { all: zero(), 2: zero(), 3: zero(), 4: zero(), 5: zero(), 6: zero() };
  for (const b of buckets) {
    const n = b.player_count;
    const g = Number(b.games);
    const w = Number(b.wins);
    out.all.games += g;
    out.all.wins  += w;
    if (n >= 2 && n <= 6) {
      out[n] = { games: g, wins: w, exp: g / n, vari: g / n * (1 - 1 / n) };
      out.all.exp  += out[n].exp;
      out.all.vari += out[n].vari;
    }
  }
  return out;
}

// ── CONTROLS ──────────────────────────────────────────────────────────────────

function csSetMode(m) {
  csMode = m;
  render();
}

function csSetMuSort(k) {
  csMuSort = k;
  render();
}

// A row of the table: its numbers go in the boxes on top.
function csSelectRow(key) {
  csRow = key;
  render();
}

// A solo level's numbers: { games, wins, dur, turns }, the rounds those of
// the games won (a lost one runs to its last round).
function _soloStats(level) {
  const solo = _csSoloIn();
  if (!solo) return { games: 0, wins: 0 };
  const { games, players } = soloOfLevel(solo, level);
  const won = soloWonIds(players);
  return {
    games: players.length, wins: won.size,
    dur: avg(games.map(g => g.duration_minutes)), turns: avg(games.filter(g => won.has(g.id)).map(g => g.num_turns)),
  };
}

// ── SEARCH / AUTOCOMPLETE ─────────────────────────────────────────────────────

function _attachCharSearch() {
  attachSearchBox({
    inputId:    'csSearchInput',
    dropdownId: 'csDropdown',
    fetchOptions: q => {
      // Matches the names shown in the current language only.
      const lower = q.toLowerCase();
      return csAllChars.filter(c => villainName(c.name).toLowerCase().includes(lower)).slice(0, 8);
    },
    renderOption: c => `
      <div class="cs-option" data-name="${_esc(c.name)}">
        <img class="char-portrait" src="${charImgSrc(c.name)}" alt="">
        <span>${villainNameInline(c.name)}</span>
        <span class="cs-option-box">${_esc(c.box)}</span>
      </div>`,
    onSelect: opt => { location.href = `villains.html?vil=${encodeURIComponent(opt.dataset.name)}`; },
  });
}

// ── RENDER ────────────────────────────────────────────────────────────────────

function render() {
  const root = document.getElementById('csRoot');
  root.className = '';

  // Overall, a row per table size, then Solo (every solo game, whatever its
  // level), dashed as Solo is everywhere; the sizes as everywhere: 2P.
  const rows = [
    { label: t('Overall'), key: 'all' },
    ...[2, 3, 4, 5, 6].map(n => ({ label: `${n}P`, key: n })),
  ];
  const soloRow = { label: t('Solo'), key: 'solo' };
  const solo   = { solo: _soloStats('all') };
  const isSolo = key => key === 'solo';
  // With filters on, the numbers counted here ('-' until the games are in).
  const fil     = _csFiltered() ? _csFilteredStats() : null;
  const loading = csLoading || (_csFiltered() && !fil);
  const buckets = fil?.buckets || csBuckets, avgBy = fil?.avg || csAvg;
  const stats  = key => isSolo(key) ? solo.solo : buckets[key];
  const keys   = [...rows.map(r => r.key), 'solo'];
  // Solo has no Δ Wins (the Phantom isn't a player with the same chance): its
  // row shows - there, its % and counts otherwise.
  const soloOn = isSolo(csRow);
  const shown  = keys;
  const mode   = csMode;
  // The bars scale to the largest official row, as everywhere (Δ Wins's from
  // the middle, to the largest distance from 0); the solo rows have none
  // (they're not measured against the official games).
  const maxVal = Math.max(...rows.map(r => statValue(stats(r.key), mode))) || 1;
  const maxAbs = Math.max(...rows.map(r => Math.abs(statValue(stats(r.key), mode)))) || 1;
  // In % Wins, a row with fewer than MIN_GAMES_FOR_PCT games is grayed out, as
  // on the Leaderboard (stats-table.js).
  const few = b => mode === 'pct' && b.games < MIN_GAMES_FOR_PCT;   // none at all, too
  // Gold, as in the rankings, for the best table size (ties share it): not
  // Overall, their total, which would always lead the counts, nor a grayed row.
  const sizeVals = rows.filter(r => r.key !== 'all' && stats(r.key).games && !few(stats(r.key))).map(r => statValue(stats(r.key), mode));
  const best     = sizeVals.length ? Math.max(...sizeVals) : 0;
  // Both tables size their games column alike, so their columns line up.
  const widths = statGamesWidth(keys.map(stats));

  // The boxes on top: the selected row's numbers.
  const sel  = stats(csRow);
  const avgs = isSolo(csRow) ? solo[csRow] : (avgBy[csRow] || {});
  const rowHTML = (label, key) => {
    const b       = stats(key);
    const barW    = b.games ? statBarWidth(b, mode, maxVal) : 0;
    const dispVal = b.games && !(isSolo(key) && mode === 'chance') ? statCellHTML(b, mode) : '-';
    const gold    = typeof key === 'number' && b.games && !few(b) && best > 0 && statValue(b, mode) === best;
    const bar     = isSolo(key) ? '' : mode === 'chance' ? (b.games ? chanceBarHTML(b, maxAbs, gold) : '<div class="bar-bg bar-diverge"></div>') : `
          <div class="bar-bg">
            <div class="bar-fill${gold ? ' gold' : ''}" style="width:${barW}%"></div>
          </div>`;
    const arg     = typeof key === 'number' ? key : `'${key}'`;
    // Solo: its three levels side by side, in place of the bar and the value,
    // each its % Wins (Solo has no Δ Wins), wins or games, its games after.
    if (isSolo(key)) {
      const m = mode === 'chance' ? 'pct' : mode;
      const lvls = SOLO_LEVEL_IDS.map(id => {
        const l = _soloStats(id);
        const v = loading || !l.games ? '-' : `${statValueDisplay(l, m)}${m === 'games' ? '' : ` <span class="sv-games">(${l.games})</span>`}`;
        return `<span class="cs-solo-lvl"><span class="cs-solo-lvl-name">${_esc(soloLevelName(id))}</span><span class="cs-solo-lvl-val">${v}</span></span>`;
      }).join('');
      return `
      <div class="lb-row cs-row${csRow === key ? ' on' : ''}" role="button" tabindex="0" aria-pressed="${csRow === key}"
           onclick="csSelectRow(${arg})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();csSelectRow(${arg})}">
        <div class="row-label">${label}</div>
        <div class="cs-solo-lvls">${lvls}</div>
      </div>`;
    }
    return `
      <div class="lb-row cs-row${csRow === key ? ' on' : ''}${!loading && few(b) ? ' lb-row-unranked' : ''}" role="button" tabindex="0" aria-pressed="${csRow === key}"
           onclick="csSelectRow(${arg})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();csSelectRow(${arg})}">
        <div class="row-label">${label}</div>
        <div class="bar-cell">${bar}</div>
        <div class="row-val">${loading ? '-' : dispVal}</div>
      </div>`;
  };

  root.innerHTML = `
    <div class="fp-anchor" data-fp-anchor></div>
    <div class="summary">
      ${loading
        ? summaryBoxesHTML({ games: '-', wins: '-', solo: isSolo(csRow) })
        : summaryBoxesHTML({ games: sel.games, wins: sel.wins, dur: avgs.dur, turns: avgs.turns, solo: isSolo(csRow), chance: fmtChance(chanceDelta(sel)) })}
    </div>
    ${mode === 'chance' ? chanceHintHTML(t('Each row of the table counts only its own games; Overall counts them all.')) : ''}
    ${!loading && shown.some(k => few(stats(k))) ? `<p class="results-hint">${t('Grayed out: fewer than {n} games.', { n: MIN_GAMES_FOR_PCT })}</p>` : ''}
    <div class="lb-table cs-table mb-1-25" style="${widths}">
      <div class="lb-head">
        <span>${t('Players')}</span>
        <span></span>
        <span class="text-right lb-head-val">${statModeSelectHTML(mode, 'csSetMode', { chance: true })}</span>
      </div>
      ${rows.map(r => rowHTML(r.label, r.key)).join('')}
    </div>
    <!-- Solo apart, dashed as Solo is everywhere: never part of Overall. -->
    <div class="lb-table cs-table cs-solo-table mb-1-25" style="${widths}">
      ${rowHTML(soloRow.label, soloRow.key)}
    </div>
    ${soloOn ? soloHintHTML() : ''}
    ${_matchupsSectionHTML()}`;
  csFilters?.attach(root.querySelector('[data-fp-anchor]'));
}


// Matchups, as on the Leaderboard (stats-table.js matchupsOf): this villain
// against every other, Winning, Even, Losing and Too few games, in the games
// of the table size picked in the table (Overall and Solo: every official
// game), and of the filters. Its score on top; the opponents in the groups (Score) or in one grid
// by its wins or the games together.
function _matchupsSectionHTML() {
  const name = csChar?.name;
  if (!name || csGames === false) return '';
  const size = typeof csRow === 'number' ? csRow : 'all';
  const head = `
    <div class="pf-games-header">
      <span class="pf-games-title">${t('Matchups')}${size === 'all' ? '' : ` | ${size}P`}</span>
      ${pillSelectHTML([['score', 'Score'], ['w', 'Wins'], ['n', 'Games']], csMuSort, 'csSetMuSort', t('Sort by'))}
    </div>`;
  // Loading: the final layout with '-' for the numbers, every other villain
  // in one grid, so the page doesn't jump when the games arrive.
  if (!csGames) return head + `
    <p class="results-hint"><strong>${t('Score')}</strong> <span class="mu-score">-</span> (${muCountsHTML({ win: '-', even: '-', lose: '-', few: '-' })})</p>
    <p class="results-hint">${t('Under each opponent: wins of {villain} – wins of the opponent.', { villain: `<b>${_esc(villainName(name))}</b>` })}</p>
    <div class="cs-mu"><div class="mu-grid cs-mu-loading">${csAllChars.filter(c => c.name !== name).map(c =>
      `<span class="mu-opp">${charImgHTML(c.name)}<span>-</span></span>`).join('')}</div></div>`;
  const m = matchupsOf(pairRecords(gamesIn(csGames, csPeriod?.range() || {}, size).filter(g => !csSrf || csSrf.matches(g))), name, csAllChars);
  return head + `
    <p class="results-hint"><strong>${t('Score')}</strong> <span class="mu-score">${statValueDisplay({ mu: { win: m.win.length, lose: m.lose.length } }, 'matchups')}</span> (${muCountsHTML({ win: m.win.length, even: m.even.length, lose: m.lose.length, few: m.few.length })}) <button class="char-guide-link" type="button" onclick="openMatchupsInfo()">${t('How it\'s computed')} ›</button></p>
    <p class="results-hint">${t('Under each opponent: wins of {villain} – wins of the opponent.', { villain: `<b>${_esc(villainName(name))}</b>` })}</p>
    <div class="cs-mu">${csMuSort === 'score' ? matchupGroupsHTML(name, m) : matchupListHTML(name, m, csMuSort)}</div>`;
}

// ── DECKS ─────────────────────────────────────────────────────────────────────

// Card types in display order; any other type (Titan, Curse, Witch, ...) follows.
const DECK_TYPES  = ['Ally', 'Hero', 'Effect', 'Item', 'Condition'];
// Each type's banner color on the physical cards (as the wiki colors them),
// a deck-<color> class. Unlisted types fall back to purple. An extra deck can
// override it with its `banner` (Merlin's Transformations are gold like Heroes,
// while Mim's own are red).
const DECK_TYPE_COLOR = {
  Ally: 'ally', 'Ally/Item': 'ally', Transformation: 'ally',
  Hero: 'hero', 'Hero/Effect': 'hero', Guardian: 'hero',
  Effect: 'effect', Maui: 'effect',
  Item: 'item', Omnidroid: 'item', Remote: 'item',
  Condition: 'condition', Prince: 'condition', Relic: 'condition',
  Curse: 'curse', Ingredient: 'ingredient', Titan: 'titan', Witch: 'witch',
  Cheat: 'gray', Prisoner: 'gray',
};
const DECK_PLURAL = { Ally: 'Allies', Hero: 'Heroes', Witch: 'Witches', 'Ally/Item': 'Ally/Item', 'Hero/Effect': 'Hero/Effect' };
// A card type's label for a count, in the current language: Ally / Allies.
const _typeLabel = (type, n) => t(n === 1 ? type : (DECK_PLURAL[type] || `${type}s`));

function _deckTypeClass(type, banner) {
  return `deck-${banner || DECK_TYPE_COLOR[type] || 'other'}`;
}

const _cardTotal = cards => cards.reduce((n, c) => n + c.count, 0);

// Cards of the rendered decks, indexed by the rows' openCardSheet(i).
let _deckCards = [];

// The shown villain's card names in the current language (loadCardNames). A
// [TAG] rework is a separate villain with its own entries (shared cards are
// duplicated in the data), never borrowing from its base villain.
let _cardNameMap = {};
const _cardName = name => _cardNameMap[name] || name;
// Same for card texts: the Italian text when transcribed, else the wiki's English.
// "<name> (versions)", "(cost)" and "(strength)" translate a card's versions note
// and per-version values (Binding Contract, Card Guard's suits).
let _cardTextMap = {};

// Row summary of a cost/strength value: Card Guard's "1 (Club and Diamond) |
// 2 (Spade and Heart)" shortens to "1/2"; the sheet shows the full value.
function _shortStat(v) {
  return v.includes(' | ') ? v.split(' | ').map(p => p.split(' ')[0]).join('/') : v;
}

function _cardMetaHTML(c) {
  const parts = [];
  // Each part stays whole: a narrow column breaks the line at the "|".
  if (c.cost     != null) parts.push(`<span class="cs-deck-stat">${t('Cost')} ${_esc(_shortStat(c.cost))}</span>`);
  if (c.strength != null) parts.push(`<span class="cs-deck-stat">${t('Strength')} ${_esc(_shortStat(c.strength))}</span>`);
  return parts.length ? `<span class="cs-deck-meta">${parts.join(' | ')}</span>` : '';
}

// Card type keywords in card texts, singular and plural, English and Italian,
// colored like their card type (as on the printed cards). Capitalized only, the
// way the cards write them, so plain words stay as they are. The five base types
// are colored for every villain; a special type (Witch, Titan, Prince…) only for
// the villain whose deck has it. Ally/Item and Hero/Effect are covered by their
// parts. A keyword inside a mentioned card name ("Le Streghe di Morva", "Il
// Principe", "Omnidroide v.10") stays plain: it names a card, not a type.
const BASE_CARD_TYPES = ['Ally', 'Hero', 'Effect', 'Item', 'Condition'];
let _keywordRe    = null;
let _keywordClass = {};
let _cardNameRe   = null;   // the shown deck's card names that contain a keyword

const _reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The shown villain's keywords (each type's English and current-language forms)
// and the card names to leave plain (English and shown, with or without article).
function _setCardKeywords(deck) {
  const types = new Set(BASE_CARD_TYPES);
  const cards = [...(deck.villain || []), ...(deck.fate || []), ...(deck.extra || []).flatMap(e => e.cards)];
  // A special type with a single card ("Syndrome's Remote", "The Prince") names
  // that card even on its own ("…rispetto al Telecomando"), so it stays plain.
  const perType = {};
  for (const c of cards) perType[c.type] = (perType[c.type] || 0) + 1;
  for (const c of cards) if (!c.type.includes('/') && (BASE_CARD_TYPES.includes(c.type) || perType[c.type] > 1)) types.add(c.type);
  _keywordClass = {};
  for (const type of types) {
    const plural = DECK_PLURAL[type] || `${type}s`;
    for (const w of [type, plural, t(type), t(plural)]) _keywordClass[w] = DECK_TYPE_COLOR[type] || 'other';
  }
  const words = Object.keys(_keywordClass).sort((a, b) => b.length - a.length);
  _keywordRe = new RegExp(`(?<!\\p{L})(${words.join('|')})(?!\\p{L})`, 'gu');

  const anyCase = new RegExp(_keywordRe.source, 'giu');
  const names = new Set();
  for (const c of cards) for (const n of [c.name, _cardName(c.name)]) {
    if (!anyCase.test(n)) continue;
    anyCase.lastIndex = 0;
    names.add(_esc(n));
    const bare = n.replace(/^(the|il|lo|la|i|gli|le)\s+|^l'/i, '');
    if (bare !== n) names.add(_esc(bare));
  }
  _cardNameRe = names.size
    ? new RegExp(`(?<!\\p{L})(${[...names].sort((a, b) => b.length - a.length).map(_reEsc).join('|')})(?!\\p{L})`, 'giu')
    : null;
}

// Merlin's Transformations are Fate cards, so they take the Hero color, as
// printed: "Merlin Transformation", "Trasformazione di Merlino".
const _isMerlinForm = (w, at, str) => /^Trasformazion|^Transformation/.test(w)
  && (str.slice(Math.max(0, at - 7), at) === 'Merlin ' || str.startsWith(' di Merlino', at + w.length));

function _colorKeywords(html) {
  if (!_keywordRe) return html;
  const names = _cardNameRe ? [...html.matchAll(_cardNameRe)].map(m => [m.index, m.index + m[0].length]) : [];
  const inName = at => names.some(([a, b]) => at >= a && at < b);
  return html.replace(_keywordRe, (w, _, at, str) => inName(at) ? w
    : `<span class="cs-kw deck-${_isMerlinForm(w, at, str) ? 'hero' : _keywordClass[w]}">${w}</span>`);
}

const _cardTextHTML = text => text
  ? text.split('\n\n').map(p => `<p>${_colorKeywords(_esc(p)).replace(/\n/g, '<br>')}</p>`).join('')
  : `<p class="cs-card-empty">${t('No ability text.')}</p>`;

function openCardSheet(i) {
  const c = _deckCards[i];
  if (!c) return;
  const stat = (lbl, v) => v != null ? `<div class="cs-card-stat"><span>${lbl}</span><strong>${_esc(v.replace(/ \| /g, ', '))}</strong></div>` : '';
  document.getElementById('cardTitle').textContent = _cardName(c.name);
  document.getElementById('cardBody').innerHTML = `
    <div class="cs-card-stats">
      <div class="cs-card-stat"><span>${t('Type')}</span><strong class="${_deckTypeClass(c.type, c.banner)} cs-deck-type">${_esc(_typeLabel(c.type, 1))}</strong></div>
      <div class="cs-card-stat"><span>${t('Copies')}</span><strong>${c.count}</strong></div>
      ${stat(t('Cost'), _cardTextMap[`${c.name} (cost)`] ?? c.cost)}
      ${stat(t('Strength'), _cardTextMap[`${c.name} (strength)`] ?? c.strength)}
    </div>
    <div class="cs-card-text">${_cardTextHTML(_cardTextMap[c.name] ?? c.text)}</div>
    ${c.back ? `<div class="cs-card-back"><div class="cs-card-sub">${t('Other side: {name}', { name: _esc(_cardName(c.back.name)) })}</div><div class="cs-card-text">${_cardTextHTML(_cardTextMap[c.back.name] ?? c.back.text)}</div></div>` : ''}
    ${c.versions ? `<p class="cs-card-versions">${_esc(_cardTextMap[`${c.name} (versions)`] ?? c.versions)}</p>` : ''}`;
  openOverlay('cardOverlay');
}

// One deck: a header with its total, an optional note, then one column per
// card type. Main decks sort by copies then shown name; extras (`keepOrder`) keep the
// wiki's order (e.g. Omnidroid v.X8, v.X9, v.10). Tiles count as tiles.
function _deckHTML(title, cards, { note = '', unit = 'card', keepOrder = false, banner = null } = {}) {
  const byType = new Map();
  for (const c of cards) {
    if (!byType.has(c.type)) byType.set(c.type, []);
    byType.get(c.type).push(c);
  }
  const rank  = t => DECK_TYPES.includes(t) ? DECK_TYPES.indexOf(t) : DECK_TYPES.length;
  const types = [...byType.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const total = _cardTotal(cards);
  return `
    <div class="pf-games-header mt-1-5">
      <span class="pf-games-title">${_esc(t(title))}</span>
      <span class="cs-deck-total">${unit === 'tile' ? tn(total, '{n} tile', '{n} tiles') : tn(total, '{n} card', '{n} cards')}</span>
    </div>
    ${note ? `<p class="cs-deck-note">${_esc(t(note))}</p>` : ''}
    <div class="cs-deck">
      <div class="cs-deck-stack">
      ${types.map((type, i) => {
        const list = keepOrder ? byType.get(type) : byType.get(type).slice().sort((a, b) => b.count - a.count || _cardName(a.name).localeCompare(_cardName(b.name), LOCALE));
        const n    = _cardTotal(list);
        const lbl  = _typeLabel(type, n);
        return `
          <div class="cs-adv-col cs-deck-col ${_deckTypeClass(type, banner)}" data-i="${i}">
            <div class="cs-adv-title cs-deck-title"><span class="cs-deck-type">${_esc(lbl)}</span><span>×${n}</span></div>
            ${list.map(c => `
              <button class="cs-deck-row" type="button" onclick="openCardSheet(${_deckCards.push({ ...c, banner }) - 1})">
                <span class="cs-deck-card">
                  <span class="cs-deck-name">${_esc(_cardName(c.name))}</span>
                  ${_cardMetaHTML(c)}
                </span>
                <span class="cs-deck-count">×${c.count}</span>
              </button>`).join('')}
          </div>`;
      }).join('')}
      </div>
      <div class="cs-deck-stack"></div>
    </div>`;
}

// Spread each deck's type boxes over its two stacks so the columns end up as
// even as possible. A deck has at most a handful of types, so every split is
// tried (the first box always on the left) and the one with the shortest
// taller column wins; each column keeps the boxes in display order. Heights are
// the rendered ones, so wrapped names count. With Large text on a phone the
// deck is one column.
const DECK_STACK_GAP = 12;   // matches .cs-deck-stack gap
function _balanceDecks(root) {
  if (!root) return;
  for (const deck of root.querySelectorAll('.cs-deck')) {
    const [left, right] = deck.querySelectorAll(':scope > .cs-deck-stack');
    const boxes = [...deck.querySelectorAll('.cs-deck-col')].sort((a, b) => a.dataset.i - b.dataset.i);
    // One column (Large text on a phone, style.css): every box on the left, in order.
    if (getComputedStyle(deck).flexDirection === 'column') { boxes.forEach(b => left.appendChild(b)); continue; }
    const heights = boxes.map(b => b.offsetHeight + DECK_STACK_GAP);   // same width in either stack
    let best = null;
    for (let mask = 0; mask < (1 << boxes.length); mask += 2) {      // bit i set = box i on the right
      let hl = 0, hr = 0;
      heights.forEach((h, i) => { if (mask & (1 << i)) hr += h; else hl += h; });
      const score = [Math.max(hl, hr), Math.abs(hl - hr)];
      if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) best = { mask, score };
    }
    boxes.forEach((b, i) => (best.mask & (1 << i) ? right : left).appendChild(b));
  }
}
let _deckResizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(_deckResizeTimer);
  _deckResizeTimer = setTimeout(() => _balanceDecks(document.getElementById('csDeck')), 150);
});

// Villain deck, Fate deck, then any extra deck or tile (Maui deck, Merlin's
// Transformation deck, Omnidroids, ...). Data: villain-decks.json.
async function renderDeck(charName) {
  const el = document.getElementById('csDeck');
  if (!el) return;
  const [decks, names, texts] = await Promise.all([loadVillainDecks(), loadCardNames(), loadCardTexts()]);
  const deck = decks[charName];
  if (!deck) { el.innerHTML = ''; return; }
  _cardNameMap = names[charName] || {};
  _cardTextMap = texts[charName] || {};
  _setCardKeywords(deck);
  _deckCards = [];
  el.innerHTML = _deckHTML('Villain deck', deck.villain)
    + _deckHTML('Fate deck', deck.fate)
    + (deck.extra || []).map(e => _deckHTML(e.title, e.cards, {
        note: e.note, unit: /^Tiles?$/.test(e.title) ? 'tile' : 'card', keepOrder: true, banner: e.banner,
      })).join('');
  _balanceDecks(el);
}

// The decks in their sheet, as the guide's (Decks ›): balanced once shown, as
// the columns' heights are only known then.
function openDecks() {
  openOverlay('decksOverlay');
  _balanceDecks(document.getElementById('csDeck'));
}

// Its realm in the zoom (showPictureLightbox, avatar.js), as printed: no round
// mask. A villain with another side of it (Prince Hans, Frozen) shows both.
const REALM_SIDES = { 'Prince Hans': ['Prince Hans', 'Prince Hans Frozen'] };
function openRealm() {
  const names = REALM_SIDES[csChar.name] || [csChar.name];
  showPictureLightbox(names.map(n => `asset/realms/${n.replace(/ /g, '_')}.webp`));
}

// ── VILLAIN GUIDE ─────────────────────────────────────────────────────────────

// The Villain Guide of the shown villain in a sheet: the objective first
// (objectives.json, then the guide's explanation of it), then one heading per
// guide section (villain-guides.json). Card names in the text open that card's sheet: the first
// mention per section, as the shown name or the English one (an English guide
// in the Italian site), plurals included, possessives ("Sultan's Palace") not.
async function openGuide() {
  const [guides, objectives, decks] = await Promise.all([loadVillainGuides(), loadObjectives(), loadVillainDecks()]);
  const guide     = guides[csChar.name] || {};
  const objective = objectives[csChar.name];
  if (!objective && !guide.sections) return;
  const deck  = decks[csChar.name] || {};
  const cards = [...(deck.villain || []), ...(deck.fate || []), ...(deck.extra || []).flatMap(e => e.cards)];
  const byShown = new Map();
  // Matched ignoring case, since guides capitalize names freely ("Dadi Truccati"
  // for "Dadi truccati"), but only mentions starting with a capital count, so
  // plain words ("greed") are never linked.
  // Names also match without an Italian article ("il Genio" for "Il genio").
  for (const c of cards) for (const n of [c.name, _cardName(c.name)]) {
    for (const k of [n, n.replace(/^(il|lo|la|i|gli|le) |^l'/i, '')]) {
      if (!byShown.has(k.toLowerCase())) byShown.set(k.toLowerCase(), c);
    }
  }
  const names = [...byShown.keys()].sort((a, b) => b.length - a.length)
    .map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Not after "del/della…": that's a place ("Palazzo del Sultano"), like the
  // English possessive; not before "Transformation(s)" ("Merlin Transformations"
  // are Merlin's cards, not the Merlin card).
  const re = names.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?<!\\b(?:del|della|dello|dei|degli|delle) )(${names.join('|')})((?:e?s)?)(?![\\p{L}\\p{N}'’])(?!\\s+Transformations?\\b)`, 'giu') : null;
  const NOTE = /^(Note|Important|Beware|Example|Nota|Importante|Attenzione|Esempio):\s*/;

  // "• text" is a list item; "• Name: text" also puts the name in bold (Davy
  // Jones's treasures).
  const ITEM = /^• (?:([^:]+):\s*)?/;
  const paraHTML = (p, sectionLinked) => {
    const item = ITEM.exec(p);
    // List items link their own cards, even ones already linked in the section.
    const linked = item ? new Set() : sectionLinked;
    const m = item ? null : NOTE.exec(p);
    const body = item ? p.slice(item[0].length) : m ? p.slice(m[0].length) : p;
    let html = '', last = 0, hit;
    if (re) re.lastIndex = 0;
    while (re && (hit = re.exec(body))) {
      const c = byShown.get(hit[1].toLowerCase());
      // A lowercase start ("il Genio") retries one letter later, to find "Genio".
      if (!/^\p{Lu}/u.test(hit[1])) { re.lastIndex = hit.index + 1; continue; }
      if (linked.has(c.name)) continue;
      linked.add(c.name);
      html += _esc(body.slice(last, hit.index))
        + `<button class="guide-card ${_deckTypeClass(c.type)}" type="button" data-card="${_esc(c.name)}">${_esc(hit[0])}</button>`;
      last = hit.index + hit[0].length;
    }
    html += _esc(body.slice(last));
    if (item) return `<p class="guide-item">${item[1] ? `<strong>${_esc(item[1])}:</strong> ` : ''}${html}</p>`;
    return m ? `<p class="guide-note"><strong>${_esc(m[1])}:</strong> ${html}</p>` : `<p>${html}</p>`;
  };

  document.getElementById('guideTitle').textContent = `${t('Villain guide')} | ${villainName(csChar.name)}`;
  const body = document.getElementById('guideBody');
  const sectionHTML = (title, text, lead = '') => {
    const linked = new Set();
    return `<h4 class="guide-title">${_esc(title)}</h4>${lead}${text ? text.split('\n\n').map(p => paraHTML(p, linked)).join('') : ''}`;
  };
  body.innerHTML =
    (objective ? sectionHTML(t('Objective'), guide.objective, `<p class="guide-objective">${_esc(objective)}</p>`) : '')
    + (guide.sections || []).map(sec => sectionHTML(sec.title, sec.text)).join('');
  body.scrollTop = 0;
  openOverlay('guideOverlay');
}

// A card name in the guide opens its sheet on top (once the decks are drawn).
document.addEventListener('click', e => {
  const b = e.target.closest('.guide-card');
  if (!b) return;
  const i = _deckCards.findIndex(c => c.name === b.dataset.card);
  if (i >= 0) openCardSheet(i);
});

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around (ⓘ by the title): the roster's, or a villain's on its page
// (tour ids 'villains' and 'villain'), over the page as it is (tour.js).
function startVillainsTour() {
  if (!new URLSearchParams(location.search).get('vil')) return startTour([
    { el: '#csSearchWrap', text: t('Type a name to go straight to a villain.') },
    { el: '#csRoot .cs-faq-link', text: t('The <b>F.A.Q.</b>: the rules and their clarifications, general and villain by villain.') },
    { el: '.cs-roster-seg', text: t('<b>Groups</b>: 📦 by box, in release order, 🚦 by pace, 🔤 from A to Z.') },
    { el: '.char-roster-item', text: t('A villain opens its page: its numbers, its matchups, its guide, its decks and its F.A.Q.') },
  ], { id: 'villains' });
  const showFilters = open => () => csFilters?.show(open);
  startTour([
    { el: '#csIdentity .pf-identity', prep: showFilters(false), text: t('The villain: tap the portrait to enlarge it. Its box opens the villains at that box; the dot is its <b>pace</b> (how fast it usually wins), the figure its mover.') },
    { el: '#csIdentity .char-meta', prep: showFilters(false), text: IS_BETA
      ? t('Its <b>guide</b> (objective, how to play it, how to stop it), its <b>decks</b> card by card, its <b>realm</b>, its <b>F.A.Q.</b>, its <b>strategies</b>.')
      : t('Its <b>guide</b> (objective, how to play it, how to stop it), its <b>decks</b> card by card, its <b>realm</b>, its <b>F.A.Q.</b>') },
    { el: ['#csRoot .fp-row', '#csRoot .fp-panel'], prep: showFilters(true), text: t('The <b>filters</b>: the year or the month, the sources and the rules. The line sums up what\'s on.') },
    { el: '#csRoot .summary', prep: showFilters(false), text: t('Its games: how many, how long, its wins.') },
    { el: '#csRoot .cs-table', prep: showFilters(false), text: t('Its results by number of players; the column\'s menu picks the number shown. Tap a row: the matchups below are those of that table size.') },
    { el: ['#csRoot .pf-games-header', '#csRoot .pf-games-header + .results-hint'], prep: showFilters(false), text: t('<b>Matchups</b>: how it does against each other villain, sorted by score, wins or games. The score is the opponents it beats minus those that beat it.') },
    { el: ['#csRoot .cs-mu > :first-child', '#csRoot .cs-mu .mu-grid'], prep: showFilters(false), text: t('The opponents it beats, the even ones, those that beat it, and those with few games. Under each: its wins against that opponent – the opponent\'s.') },
  ], { id: 'villain', onEnd: () => csFilters?.show(false) });
}

// ── BOOT ──────────────────────────────────────────────────────────────────────
init();

