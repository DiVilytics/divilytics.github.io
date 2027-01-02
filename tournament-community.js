// ── TOURNAMENTS: THE COMMUNITY'S ─────────────────────────────────────────────
// The competitive community's double eliminations (Battle Royale 2 and 4), to
// read: community-tournaments.json says which games of the log make each match,
// so nothing is saved twice. Everyone keeps one villain the whole tournament,
// each a different one: villains are shown, never the players' names.
// A match: [villain, villain, winner (0/1), last day, games], its games
// [game id, who went first (0/1), who won (0/1)]; [villain] alone: a free slot
// in front of them. Loaded before tournaments.js, and where a game's card or
// page says its match (ctWhere).

// The matches by their bracket's numbers (32 slots), a column per stage. Losers:
// at even stages, and in their final, whoever has just lost in the Winners comes in.
const _ctRange = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const _ctStages = ranges => ranges.map(([a, b], i) => [t('Stage {n}', { n: i + 1 }), _ctRange(a, b)]);
const CT_VIEWS = {
  winners: { label: () => t('Winners'), rows: 16, hint: () => t('A win goes on, a loss goes down to the Losers. Tap a match for its games.'),
    cols: () => [..._ctStages([[1, 16], [25, 32], [41, 44], [53, 54]]), [t('Winners final'), [59]]] },
  losers:  { label: () => t('Losers'), rows: 8, hint: () => t('A second loss is out. ↓ has just come down from the Winners.'),
    cols: () => [..._ctStages([[17, 24], [33, 40], [45, 48], [49, 52], [55, 56], [57, 58], [60, 60]]), [t('Losers final'), [61]]] },
  final:   { label: () => t('Final'), rows: 2, hint: () => t('Who comes from the Winners has no loss yet: beating them takes two matches.'),
    cols: () => [[t('Final'), [62, 63]]] },
};

let ctTour = null;        // the open one, its matches as { n, vs, won, day, games }
let ctView = 'winners';
let ctPath = null;        // the villain whose matches stand out

async function _ctLoadAll() {
  const all = await loadCommunityTournaments();
  return Object.entries(all).map(([id, x]) => {
    const last = {};   // villain → their match before
    const matches = Object.entries(x.matches).map(([n, [a, b, won, day, games]]) => {
      const m = { n: +n, vs: b ? [a, b] : [a], won: won ?? 0, day, games: games || [], from: {}, next: {} };   // from, next: by villain
      for (const v of m.vs) { m.from[v] = last[v] || null; if (last[v]) last[v].next[v] = m; last[v] = m; }
      return m;
    });
    return { ...x, id, matches, played: matches.filter(m => m.vs.length > 1), winner: matches.at(-1).vs[matches.at(-1).won] };
  });
}

// ── IN THE LIST ───────────────────────────────────────────────────────────────
// The same cards as everyone's (tournamentCardHTML), among them by date: each
// as a tournaments row, their organizer from the file.
let ctList = [];
async function ctLoadList() {
  try {
    ctList = (await _ctLoadAll()).map(x => ({
      name: x.name, href: `tournaments.html?b=${x.id}`, finished_at: x.last_day,
      tournament_players: [{ count: _ctVillains(x).length }],
      tournament_tables: [x.first_day, x.last_day].map(day => ({ games: { played_at: `${day}T12:00` } })),   // noon here: the same day in every time zone
      card: { organizer: x.organizer, winners: [{ villain: x.winner }] },
    }));
  } catch (_) {}   // the list without them: the page works the same
}
const _ctVillains = x => [...new Set(x.matches.flatMap(m => m.vs))];

// ── ONE TOURNAMENT ────────────────────────────────────────────────────────────

async function ctLoad(id) {
  const root = document.getElementById('tnRoot');
  try { ctTour = (await _ctLoadAll()).find(x => x.id === id); }
  catch (e) { root.className = ''; root.innerHTML = loadErrorHTML(t("Couldn't load the tournament"), e); return; }
  if (!ctTour) { location.replace('tournaments.html'); return; }
  document.title = `DiVilytics | ${ctTour.name}`;
  // From a game's page or card (?m=<match>): that match, in view and open.
  const at = ctTour.played.find(m => m.n === +new URLSearchParams(location.search).get('m'));
  if (at) ctView = _ctPlace(at.n)[2];
  ctRender();
  if (!at) return;
  document.querySelector(`[data-ct="${at.n}"]`).scrollIntoView({ block: 'center', inline: 'center' });
  ctOpenMatch(at.n);
}

function ctRender() {
  const root = document.getElementById('tnRoot'), x = ctTour;
  root.className = '';
  root.innerHTML = `
    <div class="claim-game-info tn-state finished">
      <div class="tn-box-head"><div class="claim-date tn-box-name"><span class="tn-box-ico" aria-hidden="true">🏟️</span>${_esc(x.name)}</div></div>
      <div class="claim-meta">${fmtDayRange(x.first_day, x.last_day)}</div>
      <div class="claim-meta">${tn(1, 'Organizer: {names}', 'Organizers: {names}', { names: _esc(x.organizer) })}</div>
      <div class="claim-meta">${t('{n} players | {m} matches | {g} games', { n: _ctVillains(x).length, m: x.played.length, g: x.played.reduce((s, m) => s + m.games.length, 0) })}</div>
      <div class="claim-meta">${t('Best of 3, one villain each for the whole tournament.')}</div>
      <div class="ct-winner">${TOURNAMENT_MEDALS[0]} ${charImgHTML(x.winner)}${villainNameInline(x.winner)}</div>
    </div>
    <div class="controls mb-1">${segHTML(Object.entries(CT_VIEWS).map(([id, v]) => ({ id, label: v.label() })), ctView, id => `ctSetView('${id}')`, { cls: 'tn-view-seg' })}</div>
    <div id="ctBody"></div>`;
  _ctRenderBody();
}

function ctSetView(id) {
  ctView = id;
  document.querySelectorAll('#tnRoot .tn-view-seg .seg-btn').forEach((b, i) => b.classList.toggle('on', Object.keys(CT_VIEWS)[i] === id));
  _ctRenderBody();
}

function _ctRenderBody() {
  const view = CT_VIEWS[ctView], cols = view.cols(), byN = new Map(ctTour.matches.map(m => [m.n, m]));
  const name = (m, v, i) => {
    const won = m.vs.length < 2 || m.won === i;
    const down = ctView === 'losers' && m.n > 24 && m.from[v]?.won !== m.from[v]?.vs.indexOf(v);
    return `<div class="tn-bk-name ${won ? 'won' : 'waiting'}${v === ctPath ? ' self' : ''}">${charImgHTML(v)}<span class="tn-bk-text">${villainNameInline(v)}</span>${m === ctTour.matches.at(-1) && won ? ' 👑' : ''}${down ? `<span class="ct-down" title="${_esc(t('Just down from the Winners'))}">↓</span>` : ''}${
      m.vs.length > 1 ? `<span class="ct-score">${m.games.filter(g => g[2] === i).length}</span>` : ''}</div>`;
  };
  const boxes = cols.map(([, ns], c) => ns.map((n, j) => {
    const m = byN.get(n), span = view.rows / ns.length;
    if (!m) return '';
    const cls = !ctPath ? '' : m.vs.includes(ctPath) ? ' self' : ' ct-off';
    return `<button class="tn-bk-box${cls}" type="button" data-ct="${n}" style="grid-column:${c + 1}; grid-row:${j * span + 2} / span ${span}"${m.vs.length > 1 ? ` onclick="ctOpenMatch(${n})"` : ' disabled'}>
      ${n === 63 ? `<div class="tn-bk-title">${t('Decider')}</div>` : ''}${m.vs.map((v, i) => name(m, v, i)).join('')}</button>`;
  }).join('')).join('');
  document.getElementById('ctBody').innerHTML = `
    ${ctPath ? `<div class="ct-path">${filterPillHTML(villainName(ctPath), "ctShowPath('')")}</div>` : ''}
    <p class="results-hint">${view.hint()}</p>
    <div class="tn-bracket-wrap"><div class="tn-bracket ct-bracket" id="ctBracket" style="grid-template-columns: repeat(${cols.length}, minmax(var(--tn-bk-w), 1fr))">
      <svg class="tn-bk-lines" aria-hidden="true"></svg>${cols.map(([label], c) => `<div class="tn-bk-head" style="grid-column:${c + 1}">${label}</div>`).join('')}${boxes}</div></div>`;
  _ctDrawLines();
  requestAnimationFrame(_ctDrawLines);
}

// From each match to the one its winner plays next, in the same view.
function _ctDrawLines() {
  const el = document.getElementById('ctBracket');
  if (!el || ctView === 'final') return;
  const at = el.getBoundingClientRect(), svg = el.querySelector('.tn-bk-lines');
  const box = n => el.querySelector(`[data-ct="${n}"]`)?.getBoundingClientRect();
  const paths = ctTour.matches.map(m => {
    const a = box(m.n), b = box(m.next[m.vs[m.won]]?.n);
    if (!a || !b) return '';
    const x1 = a.right - at.left, x2 = b.left - at.left;
    return `M${x1},${a.top + a.height / 2 - at.top}H${(x1 + x2) / 2}V${b.top + b.height / 2 - at.top}H${x2}`;
  });
  svg.setAttribute('width', el.scrollWidth);
  svg.setAttribute('height', el.scrollHeight);
  svg.innerHTML = `<path d="${paths.join('')}"/>`;
}
window.addEventListener('resize', _ctDrawLines);

// Where a match is: "Losers | Stage 2", or the final's own name.
function ctWhere(n) {
  if (n === 63) return t('Decider');
  const [view, col] = _ctPlace(n);
  return n >= 59 && n !== 60 ? col[0] : `${view.label()} | ${col[0]}`;
}
function _ctPlace(n) {
  for (const [id, view] of Object.entries(CT_VIEWS)) {
    const col = view.cols().find(([, ns]) => ns.includes(n));
    if (col) return [view, col, id];
  }
}

// A match tapped: its games (each opens its page), and where the two go next.
function ctOpenMatch(n) {
  const m = ctTour.matches.find(x => x.n === n);
  const game = ([id, first, won], i) => `
    <a class="ct-game" href="claim.html?game=${id}"><span class="ct-game-n">${i + 1}</span>${[first, 1 - first].map(k =>
      `<span class="tn-bk-name ${k === won ? 'won' : 'waiting'}">${charImgHTML(m.vs[k])}<span class="tn-bk-text">${villainNameInline(m.vs[k])}</span>${k === won ? ' 👑' : ''}</span>`).join('')}</a>`;
  const next = v => {
    const to = m.next[v];
    const what = to ? ctWhere(to.n) : m === ctTour.matches.at(-1) && m.vs[m.won] === v ? t('Wins the tournament') : t('Out');
    return `<div class="ct-next"><span class="tn-bk-name">${charImgHTML(v)}<span class="tn-bk-text">${villainNameInline(v)}</span></span><span class="ct-next-to">${what}</span>
      <button class="btn btn-ghost btn-sm" type="button" data-villain="${_esc(v)}" onclick="ctShowPath(this.dataset.villain)">${t('Path')}</button></div>`;
  };
  document.getElementById('tnTableSheetTitle').textContent = ctWhere(m.n);
  document.getElementById('tnTableSheetBody').innerHTML = `
    <p class="results-hint">${fmtDayLong(m.day)} | ${t('On the left who went first')}</p>
    ${m.games.map(game).join('')}
    <div class="section-label ct-next-label">${t('Then')}</div>
    ${[m.vs[m.won], m.vs[1 - m.won]].map(next).join('')}`;
  openOverlay('tnTableSheet');
}

// A villain's matches stand out in every view, until cleared.
function ctShowPath(villain) {
  ctPath = villain || null;
  closeOverlay('tnTableSheet');
  _ctRenderBody();
}

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around on one of these (startTournamentTour): over the page itself,
// put back as it was at the end.
function startCommunityTour() {
  if (!ctTour) return;
  const was = { view: ctView, path: ctPath }, first = ctTour.played[0], sheet = document.getElementById('tnTableSheet');
  const page = () => { if (sheet.classList.contains('open')) closeOverlay('tnTableSheet'); ctPath = null; ctSetView('winners'); };
  const match = () => { if (!sheet.classList.contains('open')) { page(); ctOpenMatch(first.n); } };
  startTour([
    { el: '#tnRoot .tn-state', prep: page, text: t('A tournament of the competitive community, from its games in the log: when it was played, how many played and who won. Everyone keeps the same villain, so the villains stand for the players.') },
    { el: '.tn-view-seg', prep: page, text: t('Two losses and you\'re out. <b>Winners</b>: who hasn\'t lost yet. <b>Losers</b>: who has lost once. <b>Final</b>: the last one left of each.') },
    { el: `[data-ct="${first.n}"]`, prep: page, text: t('A match, with the games each won: the line leads to the winner\'s next one. Tap it for its games.') },
    { el: () => [...document.querySelectorAll('#tnTableSheet .ct-game')], prep: match, text: t('The match\'s games: each opens its page.') },
    { el: () => [...document.querySelectorAll('#tnTableSheet .ct-next')], prep: match, text: t('Where the two go next. <b>Path</b> lights up all of a villain\'s matches.') },
  ], { id: 'tournament-community', onEnd: () => { page(); ctPath = was.path; ctSetView(was.view); } });
}
