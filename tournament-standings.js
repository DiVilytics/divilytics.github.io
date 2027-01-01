// ── TOURNAMENTS: STANDINGS AND BRACKET ───────────────────────────────────────
// Split from tournaments.js (shared state and the page there): the Players |
// Tables | Standings switch, the standings, the log, the next stage, and the
// knockout's bracket. Loaded before tournaments.js.

// ── STANDINGS, LOG, NEXT STAGE ────────────────────────────────────────────────
// Once started: Tables (the current stage and the players), Standings (the
// ranking by the tournament's scoring and tiebreaks, tournament-rules.js) and
// Log (every stage's tables, places and points). A finished tournament opens on
// its final standings, the top three with their medals (🥇 🥈 🥉; tied places share one).

let tnView = null;   // 'players' | 'tables' | 'standings' (null: the default for the tournament)

// The same three tabs while it runs and once finished: Players (claims, drops,
// withdrawals), Tables (your game, the current stage, then every earlier one)
// and Standings. It opens on Tables while running, on Standings once finished.
function _tnViewSegHTML() {
  if (!tnView) tnView = tnTour.finished_at ? 'standings' : 'tables';
  const last = tournamentIsKnockout(tnTour) ? t('Bracket') : t('Standings');
  return `<div class="controls mb-1">${segHTML([{ id: 'players', label: t('Players') }, { id: 'tables', label: t('Tables') }, { id: 'standings', label: last }],
    tnView, v => `tnSetView('${v}')`, { cls: 'tn-view-seg' })}</div>`;
}

function tnSetView(v) {
  tnView = v;
  tnRenderTournament();
}

function _tnSeatPoints(tb, seat) {
  return tournamentSeatPoints(tnTour, tb.seats.length, seat);
}
const _tnPointsLabel = p => t(p === 1 ? '{n} pt' : '{n} pts', { n: fmtTournamentPoints(p) });

// Under a row tied on points with a neighbor (finalists aside: the final
// orders them): the tiebreak that separates them, with its value, or that the
// place is shared.
function _tnTieNote(rows, r) {
  const i = rows.indexOf(r);
  const tied = [rows[i - 1], rows[i + 1]].filter(x => x && !x.final && x.points === r.points);
  if (!tied.length) return '';
  for (const id of tournamentTiebreaks(tnTour)) {
    const tb = TOURNAMENT_TIEBREAKS[id];
    if (tied.some(x => _tnCompareValues(tb.value(x), tb.value(r)) !== 0)) return `${t('Tiebreak')}: ${t(tb.name)} ${tb.note(r)}`;
  }
  return t('Shared place');
}

// The standings, drawn like the Leaderboard's table: rank (medals for the
// top three), player, points with their 1st places in parentheses, a bar.
function _tnStandingsHTML(mine) {
  // A saved final table: its ranking on top (no points), then everyone's
  // points from the stages, ranked by points alone (the finalists too).
  const finalTb = tnTour.final_table ? tnTables.find(tb => tournamentIsFinal(tnTour, tb.stage) && tb.saved_at) : null;
  const rows = tournamentStandings(tnTour, tnTables, { players: tnPlayers, stage: finalTb ? tournamentLastStage(tnTour) : Infinity });
  // Shown from the start: everyone at 0 until the first table is saved (no
  // tie notes until then).
  const started = rows.some(r => r.played || r.byes);
  const max = Math.max(...rows.map(r => r.points)) || 1;
  const digits = String(Math.max(0, ...rows.map(r => r.firsts))).length;
  // Medals: the final's, or (no final) the standings' once finished.
  const medals = !finalTb && !!tnTour.finished_at;
  const body = rows.map(r => _tnRankRowHTML(r.player_id, r.rank, medals, mine, started && !r.final ? _tnTieNote(rows, r) : '', `
        <div class="row-val row-val-stack">
          <span class="sv"><span class="sv-main">${fmtTournamentPoints(r.points)}</span><span class="sv-games">(${r.firsts})</span></span>
          <div class="bar-bg"><div class="bar-fill${r.rank === 1 ? ' gold' : ''}" style="width:${Math.max(0, r.points / max * 100)}%"></div></div>
        </div>`)).join('');
  const scoring = TOURNAMENT_SCORINGS[tnTour.scoring];
  const final = finalTb ? `
    <div class="section-label">${t('Final table')}</div>
    <div class="lb-table tn-final-rank">
      ${finalTb.seats.slice().sort((a, b) => a.place - b.place).map(s =>
        _tnRankRowHTML(s.player_id, s.place, true, mine, `${villainNameHTML(s.character)}${s.dropped ? ` | 🏳️ ${t('Dropped')}` : ''}`, '')).join('')}
    </div>
    <div class="section-label">${t('Points')}</div>` : '';
  return `${final}
    <div class="lb-table tn-standings" style="--sv-games: calc(${digits} * 0.6em + 0.65em)">
      <div class="lb-head"><span>#</span><span>${t('Player')}</span><span class="text-right">${t('Points')} <span class="lb-head-sub">(${t('1st places')})</span></span></div>
      ${body}
    </div>
    <p class="results-hint">${_esc(t(scoring?.hint || ''))} ${_tnTiesLine()}${finalTb ? ` ${t('The final table decides the top places; the points are the stages\' alone.')}` : tnTour.final_table ? ` ${t('With a final table, the finalists come first, in the final\'s order.')}` : ''}</p>`;
}

// "Ties: Buchholz, then Placements." (none: shared places).
function _tnTiesLine() {
  const ids = tournamentTiebreaks(tnTour);
  if (!ids.length) return t('Equal points share the place.');
  return t('Ties: {list}.', { list: ids.map(id => t(TOURNAMENT_TIEBREAKS[id].name)).join(t(', then ')) });
}

// A row of a ranking (the standings, the final's): the rank (a medal for the
// top three when given), the player (linked once claimed, as in the
// Leaderboard), a line under the name, and what goes on the right.
function _tnRankRowHTML(playerId, rank, medals, mine, sub, valueHTML) {
  const p = tnPlayers.find(x => x.id === playerId);
  const prof = p?.user_id ? tnProfiles.get(p.user_id) : null;
  const avatar = prof ? avatarHTML(resolveAvatar(prof)) : '<img class="player-avatar guest-avatar" src="asset/players/default.svg" alt="">';
  const name = prof
    ? `<a class="row-name row-name-link" href="players.html?nick=${encodeURIComponent(prof.nickname)}">${_esc(tnPlayerName(p))}</a>`
    : `<span class="row-name">${_esc(tnPlayerName(p))}</span>`;
  const color = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : '';
  return `
      <div class="lb-row${mine && playerId === mine.id ? ' lb-row-self' : ''}">
        <div class="rank-num ${medals ? color : ''}">${medals && rank <= 3 ? `<span class="tn-medal">${TOURNAMENT_MEDALS[rank - 1]}</span>` : rank}</div>
        <div class="row-identity">${avatar}<div class="row-id-text">${name}${sub ? `<div class="row-sub">${sub}</div>` : ''}</div></div>
        ${valueHTML}
      </div>`;
}

// ── BRACKET (knockout) ──
// One column per stage, a box per table of the bracket, each centered on the
// tables that feed it, joined by lines (_tnDrawBracket). A saved table shows
// who advanced (the final: its winner and places), one being played its
// players, one still to come "To be drawn". Tapping a drawn table opens it
// whole (tnBracketTable). Wider than a phone, it scrolls sideways.
function _tnBracketHTML(mine) {
  const F = tnTour.stages, k = tnTour.table_size / tnTour.advance;
  const leaves = tournamentKoTables(tnTour, 1);
  const byId = new Map(tnPlayers.map(p => [p.id, p]));
  const name = id => _esc(tnPlayerName(byId.get(id)));
  const score = (tb, id) => (tb.match ? `<span class="tn-bk-place tn-bk-score">${tb.saved_at ? _tnMatchScore(tb, id) : tournamentMatchWins(tb, id)}</span>` : '');   // best of 3 or 5
  const heads = [], boxes = [];
  for (let st = 1; st <= F; st++) {
    const span = k ** (st - 1), last = st === F;
    heads.push(`<div class="tn-bk-head" style="grid-column:${st}">${last ? t('Final') : t('Stage {n}', { n: st })}</div>`);
    for (let j = 1; j <= tournamentKoTables(tnTour, st); j++) {
      const tb = tnTables.find(x => x.stage === st && x.table_no === j);
      const self = !!mine && !!tb?.seats.some(s => s.player_id === mine.id);
      let body;
      if (!tb) {
        body = `<div class="tn-bk-empty">${st <= tnTour.current_stage ? t('Not played') : t('To be drawn')}</div>`;
      } else if (tb.saved_at) {
        const top = tb.seats.filter(s => s.place != null && (last || s.place <= tnTour.advance)).sort((a, b) => a.place - b.place);
        body = top.map(s => `<div class="tn-bk-name${s.place === 1 ? ' won' : ''}${mine && s.player_id === mine.id ? ' self' : ''}">
          ${tnTour.advance > 1 || last ? `<span class="tn-bk-place">${fmtPlace(s.place)}</span>` : ''}${charImgHTML(s.character)}<span class="tn-bk-text">${name(s.player_id)}</span>${last && s.place === 1 ? ' 👑' : ''}${s.place === 1 ? score(tb, s.player_id) : ''}</div>`).join('');
      } else {
        body = tb.seats.map(s => `<div class="tn-bk-name waiting${mine && s.player_id === mine.id ? ' self' : ''}">${charImgHTML(s.character)}<span class="tn-bk-text">${name(s.player_id)}</span>${score(tb, s.player_id)}</div>`).join('');
      }
      boxes.push(`<button class="tn-bk-box${self ? ' self' : ''}${tb && !tb.saved_at ? ' live' : ''}" type="button" data-bk="${st}-${j}"
        style="grid-column:${st}; grid-row:${(j - 1) * span + 2} / span ${span}"${tb ? ` onclick="tnBracketTable('${tb.id}')"` : ' disabled'}>
        <div class="tn-bk-title">${last ? t('Final') : t('Table {n}', { n: j })}</div>${body}</button>`);
    }
  }
  const hint = tnTour.advance > 1
    ? t('The top {n} of each table play the next stage, at the table its lines lead to. Tap a table to see it whole.', { n: tnTour.advance })
    : t('The winner of each table plays the next stage, at the table its lines lead to. Tap a table to see it whole.');
  return `
    <div class="tn-bracket-wrap"><div class="tn-bracket" id="tnBracket" data-k="${k}" data-stages="${F}"
      style="grid-template-columns: repeat(${F}, minmax(var(--tn-bk-w), 1fr)); grid-template-rows: auto repeat(${leaves}, auto)">
      <svg class="tn-bk-lines" aria-hidden="true"></svg>${heads.join('')}${boxes.join('')}</div></div>
    <p class="results-hint">${hint}</p>`;
}

// The lines: from each table's right edge to the middle of the gap, down or
// up to the table it feeds, and into its left edge.
function _tnDrawBracket() {
  const el = document.getElementById('tnBracket');
  if (!el) return;
  const k = +el.dataset.k, F = +el.dataset.stages, svg = el.querySelector('.tn-bk-lines');
  const at = el.getBoundingClientRect();
  const box = (st, j) => el.querySelector(`[data-bk="${st}-${j}"]`)?.getBoundingClientRect();
  const paths = [];
  for (let st = 2; st <= F; st++) {
    for (let j = 1; ; j++) {
      const to = box(st, j);
      if (!to) break;
      const y2 = to.top + to.height / 2 - at.top, x2 = to.left - at.left;
      for (let c = (j - 1) * k + 1; c <= j * k; c++) {
        const from = box(st - 1, c);
        if (!from) continue;
        const x1 = from.right - at.left, y1 = from.top + from.height / 2 - at.top, mx = (x1 + x2) / 2;
        paths.push(`M${x1},${y1}H${mx}V${y2}H${x2}`);
      }
    }
  }
  svg.setAttribute('width', el.scrollWidth);
  svg.setAttribute('height', el.scrollHeight);
  svg.innerHTML = `<path d="${paths.join('')}"/>`;
}
window.addEventListener('resize', () => _tnDrawBracket());

function tnBracketTable(tableId) {
  const tb = tnTables.find(x => x.id === tableId);
  if (!tb) return;
  const mine = tnPlayers.find(p => p.user_id && p.user_id === getCurrentUser()?.id);
  document.getElementById('tnTableSheetTitle').textContent = tournamentIsLastTable(tnTour, tb.stage)
    ? t('Final') : `${tournamentStageName(tnTour, tb.stage)} | ${t('Table {n}', { n: tb.table_no })}`;
  document.getElementById('tnTableSheetBody').innerHTML = _tnTableHTML(tb, mine?.id);
  openOverlay('tnTableSheet');
}

// Tables: your game and the current stage (all its tables, with the
// organizer's draw buttons), then the earlier stages' saved tables and byes,
// newest first. A finished tournament has only those.
function _tnTablesHTML(mine) {
  const myId = mine?.id;
  const out = [];
  if (!tnTour.finished_at) out.push(_tnStageHTML(mine));   // (your game: above the views)
  for (let st = tnTour.finished_at ? tnTour.current_stage : tnTour.current_stage - 1; st >= 1; st--) {
    const tables = tnTables.filter(tb => tb.stage === st && tb.saved_at);
    if (!tables.length) continue;
    out.push(`<div class="section-label">${tnStageLabel(st)}</div>
      <div class="tn-tables">${tables.map(tb => _tnTableHTML(tb, myId)).join('')}</div>`);
  }
  return out.join('');
}

function tnNextStage() {
  const next = tnTour.current_stage + 1;
  const playing = tournamentPlaying(tnPlayers, next, tnTour, tnTables).length;
  const nobody = !playing;   // the tournament ends here
  const ko = tournamentIsKnockout(tnTour);
  if (!_tnVillainsFit(playing, tnTour, ko ? tournamentDrawStage(tnTour, tnPlayers, tnTables).map(tb => tb.length) : null)) return;
  const last = ko && next === tnTour.stages;
  openConfirmSheet({
    id:           'tnNextSheet',
    title:        nobody ? t('End the tournament?') : last ? t('Draw the final?') : t('Draw stage {n}?', { n: next }),
    bodyHTML:     `<p class="confirm-text">${_tnDrawSummary(next)}</p>`,
    confirmLabel: nobody ? t('End tournament') : last ? t('Draw the final') : t('Draw stage {n}', { n: next }),
    onConfirm:    async () => {
      const error = await _tnDrawNext();
      tnView = 'tables';
      await _tnAfter(error);
    },
  });
}

// The next stage's tables, then their villains (each player's so far: the tables before).
async function _tnDrawNext() {
  const tables   = tournamentDrawStage(tnTour, tnPlayers, tnTables);
  const villains = tables.some(tb => tb.length) ? tournamentStageVillains(tnTour, tables, tnTables, _tnPaceOf()) : [];
  return (await db.rpc('next_tournament_stage', { target: tnTour.id, tables, villains })).error;
}

// A late player: an organizer adds them to the running tournament; they play
// from the next stage, from 0 points (add_tournament_player). Only if the
// pool's copies still give the next stage's tables different villains.
function tnAddLatePlayer() {
  const next = tnTour.current_stage + 1;
  if (!_tnVillainsFit((tournamentFixed(tnTour) ? tnPlayers : tournamentPlaying(tnPlayers, next)).length + 1)) return;   // Always the same: who left keeps their villain
  openConfirmSheet({
    id:           'tnLateSheet',
    title:        t('Add a player'),
    bodyHTML:     `<div class="field"><label for="tnLateName">${t('Name')}</label><input type="text" id="tnLateName" maxlength="30" autocomplete="off"></div>
                   <div class="err" id="tnLateErr"></div>
                   <p class="modal-hint">${t('They play from stage {n}, starting from 0 points. To claim the name, they scan the tournament\'s QR code.', { n: next })}</p>`,
    confirmLabel: t('Add player'),
    onConfirm:    async () => {
      const name = document.getElementById('tnLateName').value.trim();
      if (!name) { showError('tnLateErr', t('Give the player a name.')); throw new Error('name'); }
      const { error } = await db.rpc('add_tournament_player', { target: tnTour.id, player_name: name });
      if (error) { showError('tnLateErr', _tnErrorMsg(error)); throw error; }
      tnView = 'players';
      await tnLoad(tnTour.id);
    },
  });
  setTimeout(() => document.getElementById('tnLateName')?.focus(), 50);
}

async function tnWithdraw(playerId, withdrawn) {
  const go = async () => {
    const { error } = await db.rpc('withdraw_tournament_player', { target_player: playerId, withdrawn });
    await _tnAfter(error);
  };
  // During a match (best of 3 or 5) the other wins it at once: asked first.
  const tb = withdrawn && tnTables.find(x => x.stage === tnTour.current_stage && x.match && !x.saved_at && !x.started_at && x.seats.some(s => s.player_id === playerId));
  if (!tb) return go();
  const name = id => `<strong class="text-emph">${_esc(tnPlayerName(tnPlayers.find(p => p.id === id)))}</strong>`;
  openConfirmSheet({
    id:           'tnWithdrawSheet',
    title:        t('Withdraw during a match?'),
    bodyHTML:     `<p class="confirm-text">${t('{name} leaves, and {other} wins the match.', { name: name(playerId), other: name(tb.seats.find(s => s.player_id !== playerId).player_id) })}</p>`,
    confirmLabel: t('Withdraw'),
    danger:       true,
    onConfirm:    go,
  });
}

// The organizer fixes a saved table: New Game's rows, dragged by ⠿ into place
// order (1st on top), each with 🏳️ for a drop; and, under them, the play
// order (the villains stay the drawn ones). Drops always sit at the bottom:
// marking one moves it just above the earlier drops (the latest drop), taking
// one back moves it just below the others; dragging keeps that order.
const _tnGameRow = id => tnTables.flatMap(tournamentTableGames).find(x => x.id === id);   // a table's game, or one of a match's
let tnEdit = null;   // { tableId, rows: [{ position, dropped }] } in place order

function tnEditTable(tableId) {
  const tb = _tnGameRow(tableId);
  if (!tb) return;
  const entering = !tb.saved_at;   // Enter result: a table nobody recorded, in play order to start
  tnEdit = {
    tableId,
    rows:  tb.seats.slice().sort((a, b) => entering ? a.position - b.position : a.place - b.place).map(s => ({ position: s.position, dropped: !!s.dropped })),
    order: tb.seats.map(s => s.position).sort((a, b) => a - b),   // the seats in play order
  };
  const first = entering ? null : tb.seats.find(s => s.place === 1);   // the standard game's duration and rounds are 1st place's
  openConfirmSheet({
    id:           'tnEditSheet',
    title:        [t('Table {n}', { n: tb.table_no }), _tnMatchGame(tb)].filter(Boolean).join(' | '),
    bodyHTML:     _tnEditBodyHTML(tb, entering, first),
    confirmLabel: entering ? t('Save result') : t('Save Changes'),
    onConfirm:    () => _tnSaveTableResult(tableId, entering),
  });
  for (const [id, list] of [['tnEditRows', 'rows'], ['tnEditOrder', 'order']]) {
    const box = document.getElementById(id);
    if (box.dataset.drag) continue;
    box.dataset.drag = '1';
    attachRowDrag(box, {
      rowSelector: '.order-slot',
      onDrop: (from, to) => {
        if (to !== from) tnEdit[list].splice(to, 0, tnEdit[list].splice(from, 1)[0]);
        _tnRenderEditRows();
      },
    });
  }
  _tnRenderEditRows();
}

// The sheet: a new result's date and time (optional: empty is now; a past
// tournament's games get theirs), duration and rounds (optional: a game recorded on a phone has the
// timer's, a result typed in afterwards those the organizer knows, or none),
// the ranking rows and, for a saved table, its play order.
function _tnEditBodyHTML(tb, entering, first) {
  return `${entering && tb.recorder && tb.recorder !== getCurrentUser()?.id
    ? `<p class="modal-hint">${t("{name}'s phone has this game open: once you save the result here, it can no longer save it.", { name: _esc(tnProfiles.get(tb.recorder)?.nickname || '-') })}</p>` : ''}
  ${entering ? `<div class="field"><label for="tnEditDate">${t('Date &amp; time')} <span class="optional">(${t('optional')})</span></label>
    <input type="datetime-local" id="tnEditDate"><p class="modal-hint">${t('Leave it empty for a game just played.')}</p></div>` : ''}
  <div class="form-row">
    <div class="field"><label>${t('Duration <span class="optional">(min)</span>')}</label><input type="number" id="tnEditDur" min="1" max="999" placeholder="${t('optional')}" value="${first?.minutes || ''}"></div>
    <div class="field"><label>${t('Rounds <span class="optional"></span>')}</label><input type="number" id="tnEditTurns" min="1" max="999" placeholder="${t('optional')}" value="${first?.round || ''}"></div>
  </div>
  <div class="section-label lineup-label"><span>${t('Ranking')}</span>
    <span class="players-legend"><span class="sep-item">${t('⠿ = drag')}</span> | <span class="sep-item">${t('🏳️ = dropped')}</span></span></div>
  <div class="err" id="tnEditErr"></div>
  <div class="tn-edit-rows" id="tnEditRows"></div>
  <p class="modal-hint">${t('Drag the villains into their places. Drops stay at the bottom; the standard game follows (1st place won it, with the duration and rounds above, if given).')}</p>
  <div class="${entering ? 'hidden' : ''}">
    <div class="section-label">${t('Play order')}</div>
    <div class="tn-edit-rows" id="tnEditOrder"></div>
    <p class="modal-hint">${t('If the table played in another order than the drawn one, drag the villains into it. Their villains stay the drawn ones.')}</p>
  </div>`;
}

async function _tnSaveTableResult(tableId, entering) {
  let playedAt = new Date().toISOString();
  if (entering) {
    const el = document.getElementById('tnEditDate');
    if (el.validity.badInput) { showError('tnEditErr', t('Give both the date and the time, or leave them empty.')); throw new Error('date'); }
    if (el.value) {
      const date = dateFieldValue(el);
      if (date.error) { showError('tnEditErr', date.error); throw new Error('date'); }
      playedAt = date.played_at;
    }
  }
  const results = tnEdit.rows.map((r, i) => ({ position: r.position, place: i + 1, dropped: r.dropped }));
  // A new play order: each seat's new position (sent only when it changed).
  if (!entering && tnEdit.order.some((pos, i) => pos !== i)) for (const r of results) r.order = tnEdit.order.indexOf(r.position);
  // The game's duration and rounds go to whoever is 1st now (empty: as they were).
  const dur = parseInt(document.getElementById('tnEditDur').value), turns = parseInt(document.getElementById('tnEditTurns').value);
  if (dur > 0)   results[0].minutes = dur;
  if (turns > 0) results[0].round   = turns;
  // A new result: an organizer saves it without taking the table (a phone
  // with the game open can't save it after); this phone's game of it, if
  // any, is over.
  const error = entering
    ? (await db.rpc('save_tournament_table', { target_table: tableId, played_at: playedAt, results, time_zone: browserTimeZone() })).error
    : (await db.rpc('edit_tournament_table', { target_table: tableId, results })).error;
  // The recording phone saved it first: its result stands.
  if (error?.message === 'saved_from_phone') { await _tnAfter(error); return; }
  if (error) { showError('tnEditErr', _tnErrorMsg(error)); throw error; }
  if (entering && _tnSavedGame()?.tournament?.tableId === tableId) { liveGame.clear(); liveGame.emit('close'); paintMenu(); }
  await tnLoad(tnTour.id);
}

// A villain's row in the sheet: ⠿, the place or seat number, portrait, names.
function _tnEditRowHTML(s, num, cls = '', actions = '') {
  const name = tnPlayerName(tnPlayers.find(p => p.id === s.player_id));
  return `
    <div class="order-slot tn-edit-row${cls}">
      <div class="drag-handle">
        <span class="drag-dots">⠿</span><span class="row-num tn-edit-place">${num}</span>
        <img class="order-slot-portrait" src="${charImgSrc(s.character)}" onerror="this.src='asset/players/default.svg'" alt="">
      </div>
      <div class="claim-who"><div class="claim-name">${villainNameHTML(s.character)}</div><div class="claim-nick">${_esc(name)}</div></div>
      ${actions}
    </div>`;
}

function _tnRenderEditRows() {
  // Drops at the bottom, each group keeping its order.
  tnEdit.rows = [...tnEdit.rows.filter(r => !r.dropped), ...tnEdit.rows.filter(r => r.dropped)];
  const tb = _tnGameRow(tnEdit.tableId);
  const playing = tnEdit.rows.filter(r => !r.dropped).length;
  document.getElementById('tnEditRows').innerHTML = tnEdit.rows.map((r, i) => {
    const s = tb.seats.find(x => x.position === r.position);
    const last = !r.dropped && playing === 1;   // someone finishes 1st
    return _tnEditRowHTML(s, fmtPlace(i + 1), `${i === 0 ? ' winner' : ''}${r.dropped ? ' dropped' : ''}`, `
      <div class="order-slot-actions">
        <button class="pf-btn drop${r.dropped ? ' on' : ''}" type="button" onclick="tnToggleDrop(${r.position})"
                ${last ? `disabled title="${t('Someone has to finish 1st')}"` : `title="${t('Dropped')}"`}>🏳️</button>
      </div>`);
  }).join('');
  document.getElementById('tnEditOrder').innerHTML = tnEdit.order
    .map((pos, i) => _tnEditRowHTML(tb.seats.find(x => x.position === pos), `${i + 1}.`)).join('');
}

function tnToggleDrop(position) {
  const i = tnEdit.rows.findIndex(r => r.position === position);
  const [row] = tnEdit.rows.splice(i, 1);
  row.dropped = !row.dropped;
  // A new drop: the latest, just above the earlier ones; taken back: last of the others.
  const firstDrop = tnEdit.rows.findIndex(r => r.dropped);
  tnEdit.rows.splice(firstDrop < 0 ? tnEdit.rows.length : firstDrop, 0, row);
  _tnRenderEditRows();
}
