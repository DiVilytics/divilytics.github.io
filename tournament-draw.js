// ── TOURNAMENTS: EDIT DRAW ───────────────────────────────────────────────────
// Split from tournaments.js (shared state and the page there): the Tables
// view's Edit draw, moving the players and villains of a stage not yet
// started. Loaded before tournaments.js.

// ── EDIT DRAW (in the Tables view) ──
// For an organizer, the current stage's open tables (no phone took them, no
// result entered; a bye too) are always editable in the Tables view: who sits
// where and in which order (⠿, across tables), each seat's villain (its menu,
// or 🎲: tournamentRedrawVillains), 🎲 a table's or every table's villains,
// and how many tables (+ Add table; an emptied one goes). Each change is saved
// at once (edit_tournament_stage); one that breaks the draw's rules is refused
// and undone, the reason shown: up to the table size, never a villain twice
// at a table, none over its copies in the stage, a knockout's bracket after
// stage 1. The started and saved tables stay, as cards.
// Always the same: a villain changes only in its player's first stage. Picking
// one another seat here has swaps the two.
const _tnDrawOwn = () => tournamentFixed(tnTour) ? tournamentFixedVillains(tnTables.filter(tb => tb.stage < tnTour.current_stage)) : new Map();
const _tnDrawOpen = tb => !tb.started_at && !tb.game_id && !tb.match;   // a match going on keeps its players
let tnDraw = null;        // { stage, items: [{ head: table_no } | { player_id, character, dropped }], locked: [tables] }
let _tnDrawSaved = '';    // the items as last saved: a refused change goes back to them
let tnDrawSaving = false;

// The editor's state from the tables loaded (a table added and still empty stays).
function _tnDrawInit() {
  const st = tnTour.current_stage;
  const stage = tnTables.filter(tb => tb.stage === st).sort((a, b) => a.table_no - b.table_no);
  const open = stage.filter(_tnDrawOpen);
  const added = tnDraw?.stage === st ? tnDraw.items.filter(x => 'head' in x && !stage.some(tb => tb.table_no === x.head)) : [];
  tnDraw = {
    stage: st,
    locked: stage.filter(tb => !_tnDrawOpen(tb)),
    items: [...open.flatMap(tb => [{ head: tb.table_no }, ...tb.seats.slice().sort((a, b) => a.position - b.position).map(s => ({ player_id: s.player_id, character: s.character, dropped: !!s.dropped }))]), ...added],
  };
  _tnDrawSaved = JSON.stringify(tnDraw.items);
}

// The editor (an organizer's, the stage running): its tools on top (🎲 every
// open table's villains, 🔀 their order, Undo draw, Redraw; the menus' order
// is on the stage's title row), then the open tables, + Add table.
function _tnDrawEditorHTML(tables) {
  _tnDrawInit();
  const canUndo = !tables.some(tb => tb.game_id || tb.match);
  const off = canUndo ? '' : ` disabled title="${_esc(t('A game of this stage is saved: its draw stays.'))}"`;
  const open = tnDraw.items.some(x => !('head' in x)), own = _tnDrawOwn();
  const draws = tnDraw.items.some(x => !('head' in x) && !own.has(x.player_id));
  return `
    <div class="tn-draw-tools">
      <div class="tn-draw-tools-btns">
        ${draws ? `<button class="btn btn-ghost" type="button" onclick="tnDrawRedrawAll()" title="${_esc(t('Draw every open table\'s villains again'))}">🎲 ${t('Villains')}</button>` : ''}
        ${open ? `<button class="btn btn-ghost" type="button" onclick="tnDrawShuffleAll()" title="${_esc(t('Shuffle the play order at every open table'))}">🔀 ${t('Order')}</button>` : ''}
        <button class="btn btn-ghost" type="button" onclick="tnUndoStage()"${canUndo ? ` title="${_esc(t('Undo draw'))}"` : off}>↩️ ${t('Undo')}</button>
        <button class="btn btn-ghost" type="button" onclick="tnRedrawStage()"${canUndo ? ` title="${_esc(t('Draw the stage again from scratch'))}"` : off}>🔄 ${t('Redraw')}</button>
      </div>
    </div>
    <div class="err" id="tnDrawErr"></div>
    ${open || tnDraw.items.length ? `<div class="tn-edit-rows tn-draw-rows" id="tnDrawRows"></div>` : ''}
    ${open && !tournamentIsKnockout(tnTour) ? `<button class="add-row-btn" type="button" onclick="tnDrawAddTable()">${t('+ Add table')}</button>` : ''}`;
}

// After the page is drawn: the rows, and dragging them.
function _tnDrawMount() {
  const box = document.getElementById('tnDrawRows');
  if (!box) return;
  _tnRenderDraw();
  if (box.dataset.drag) return;
  box.dataset.drag = '1';
  attachRowDrag(box, {
    rowSelector: '.tn-draw-item',
    canStart: () => !tnDrawSaving && !tnDrawAnimating,
    onDrop: (from, to) => {
      // The list's rows (heads, seats, and the tables' button rows) in their
      // new order, back to the items: the button rows aren't items.
      const rows = [...box.querySelectorAll('.tn-draw-item')];
      if (to !== from) rows.splice(to, 0, rows.splice(from, 1)[0]);
      const items = rows.filter(r => r.dataset.i != null).map(r => tnDraw.items[+r.dataset.i]);
      // A seat dropped above the first table goes to it.
      if (!('head' in items[0])) { const i = items.findIndex(x => 'head' in x); items.unshift(items.splice(i, 1)[0]); }
      tnDraw.items = items;
      _tnDrawCommit();
    },
  });
}

// A change saved at once; one that breaks a rule goes back, its reason shown.
async function _tnDrawCommit() {
  const err = _tnDrawProblem();
  if (err) {
    tnDraw.items = JSON.parse(_tnDrawSaved);
    _tnRenderDraw();
    showError('tnDrawErr', err);
    return;
  }
  const tables = _tnDrawTables().filter(tb => tb.seats.length);
  const was = JSON.parse(_tnDrawSaved).filter(x => !('head' in x)).map(x => [x.player_id, x.character]);
  const now = tnDraw.items.filter(x => !('head' in x)).map(x => [x.player_id, x.character]);
  const order = items => JSON.stringify(_tnDrawTables(items).filter(tb => tb.seats.length));
  _tnRenderDraw();
  if (JSON.stringify(was) === JSON.stringify(now) && order(JSON.parse(_tnDrawSaved)) === order(tnDraw.items)) return;   // only an empty table moved
  if (tnTouring) { _tnDrawSaved = JSON.stringify(tnDraw.items); return; }   // the tour's demo: nothing saved
  tnDrawSaving = true;
  const { error } = await db.rpc('edit_tournament_stage', { target: tnTour.id, tables });
  tnDrawSaving = false;
  if (error) {
    tnDraw.items = JSON.parse(_tnDrawSaved);
    _tnRenderDraw();
    showError('tnDrawErr', _tnErrorMsg(error));
    return;
  }
  await tnLoad(tnTour.id);
}

// The items as tables: [{ table_no, seats: [{ player_id, character }] }].
function _tnDrawTables(items = tnDraw.items) {
  const out = [];
  for (const x of items) {
    if ('head' in x) out.push({ table_no: x.head, seats: [] });
    else out.at(-1).seats.push({ player_id: x.player_id, character: x.character });
  }
  return out;
}

// What breaks the draw's rules, first found (null: nothing).
function _tnDrawProblem() {
  const tables = _tnDrawTables();
  const copies = tournamentPoolCopies(tnTour.villain_pool);
  const used = {};
  for (const tb of tnDraw.locked) for (const s of tb.seats) used[s.character] = (used[s.character] || 0) + 1;
  for (const tb of tables) {
    if (tb.seats.length > tnTour.table_size) return t('Table {n} has {k} players: at most {size}.', { n: tb.table_no, k: tb.seats.length, size: tnTour.table_size });
    const seen = new Set();
    for (const s of tb.seats) {
      if (!s.character) return t('Every seat needs a villain.');
      if (seen.has(s.character)) return t('Table {n} has {villain} twice.', { n: tb.table_no, villain: villainName(s.character) });
      seen.add(s.character);
      used[s.character] = (used[s.character] || 0) + 1;
    }
  }
  for (const [v, n] of Object.entries(used)) {
    if (n > (copies[v] || 0)) return tn(copies[v] || 0, '{villain} is at {count} tables: the pool has {n} copy.', '{villain} is at {count} tables: the pool has {n} copies.', { villain: villainName(v), count: n });
  }
  // A knockout after stage 1: each player at the table their table before leads to.
  const st = tnTour.current_stage;
  if (tournamentIsKnockout(tnTour) && st > 1) {
    const k = tnTour.table_size / tnTour.advance;
    const from = new Map(tnTables.filter(tb => tb.stage === st - 1).flatMap(tb => tb.seats.map(s => [s.player_id, tb.table_no])));
    for (const tb of tables) for (const s of tb.seats) {
      if (Math.floor((from.get(s.player_id) - 1) / k) !== tb.table_no - 1) {
        return t('In the bracket, {name} plays at table {n}.', { name: tnPlayerName(tnPlayers.find(p => p.id === s.player_id)), n: Math.floor((from.get(s.player_id) - 1) / k) + 1 });
      }
    }
  }
  return null;
}

function _tnRenderDraw() {
  if (!document.getElementById('tnDrawRows')) return;
  const ko = tournamentIsKnockout(tnTour);
  const pool = tnChars.filter(c => tnTour.villain_pool.includes(c.name));
  const tables = _tnDrawTables();
  const sizeOf = new Map(tables.map(tb => [tb.table_no, tb.seats.length]));
  // A seat's menu: the villains it can take, its own, plus those not at its
  // table and with a copy left in the stage (the locked tables counted).
  const copies = tournamentPoolCopies(tnTour.villain_pool);
  const used = {};
  for (const s of [...tnDraw.locked.flatMap(tb => tb.seats), ...tables.flatMap(tb => tb.seats)]) used[s.character] = (used[s.character] || 0) + 1;
  const tableOf = new Map(tables.flatMap(tb => tb.seats.map(s => [s.player_id, tb])));
  const own = _tnDrawOwn(), fixed = tournamentFixed(tnTour);
  const taken = new Set([...own.values(), ...tnDraw.locked.flatMap(tb => tb.seats.map(s => s.character))]);
  const choices = x => {
    if (fixed) return pool.filter(c => c.name === x.character || (!own.has(x.player_id) && !taken.has(c.name)));
    const here = new Set(tableOf.get(x.player_id).seats.map(s => s.character));
    return pool.filter(c => c.name === x.character || (!here.has(c.name) && (used[c.name] || 0) < (copies[c.name] || 0)));
  };
  let seat = 0;
  document.getElementById('tnDrawRows').innerHTML = tnDraw.items.map((x, i) => {
    if ('head' in x) {
      seat = 0;
      const n = sizeOf.get(x.head);
      return `${_tnDrawFootHTML(i)}<div class="tn-draw-item tn-draw-head" data-i="${i}">
        <span>${t('Table {n}', { n: x.head })} <span class="tn-draw-size">${n} / ${tnTour.table_size}</span></span>
        <span class="tn-draw-head-actions">
          ${!n && !ko ? `<button class="btn btn-ghost btn-sm" type="button" onclick="tnDrawRemoveTable(${x.head})">${t('Remove')}</button>` : ''}
          ${n > 1 ? `<button class="pf-btn rand" type="button" onclick="tnDrawShuffleTable(${x.head})" title="${_esc(t('Shuffle this table\'s play order'))}">🔀</button>` : ''}
          ${tables.find(tb => tb.table_no === x.head).seats.some(s => !own.has(s.player_id)) ? `<button class="pf-btn rand" type="button" onclick="tnDrawRedrawTable(${x.head})" title="${_esc(t('Draw this table\'s villains again'))}">🎲</button>` : ''}
        </span>
        ${!n ? `<span class="tn-draw-empty">${t('Empty: drag players here; an empty table goes when you save.')}</span>` : ''}
      </div>`;
    }
    seat++;
    const name = tnPlayerName(tnPlayers.find(p => p.id === x.player_id)), kept = own.has(x.player_id);
    return `<div class="order-slot tn-draw-item${x.dropped ? ' dropped' : ''}" data-i="${i}">
      <div class="drag-handle"><span class="drag-dots">⠿</span><span class="row-num">${seat}.</span>
        <img class="order-slot-portrait" src="${charImgSrc(x.character)}" onerror="this.src='asset/players/default.svg'" alt=""></div>
      <div class="order-slot-info">
        ${kept ? '' : `<select class="order-slot-select" onchange="tnDrawVillain(${i}, this.value)" aria-label="${_esc(t('Pick villain'))}">${charSelectHTML(choices(x), x.character, tnBoxInfo, menuOrder('draw'))}</select>`}
        <div class="order-slot-name"><span class="tn-draw-vname">${villainNameHTML(x.character)}</span><span class="tn-draw-player">${_esc(name)}${x.dropped ? ` | 🏳️ ${t('Withdrawn')}` : ''}</span></div>
        ${kept ? '' : '<span class="chevron order-slot-chevron" aria-hidden="true">▼</span>'}
      </div>
      ${kept ? '' : `<div class="order-slot-actions"><button class="pf-btn rand" type="button" onclick="tnDrawRedrawSeat(${i})" title="${_esc(t('Draw this villain again'))}">🎲</button></div>`}
    </div>`;
  }).join('') + _tnDrawFootHTML(tnDraw.items.length);
  clearError('tnDrawErr');
}

// Under a table's last seat (before the item at `at`): its Enter result and
// Start game, on a row of their own (a phone's narrow header has no room).
// A row of the list, so dragging moves it along, but it can't be dragged.
function _tnDrawFootHTML(at) {
  let h = at - 1;
  while (h >= 0 && !('head' in tnDraw.items[h])) h--;
  if (h < 0 || h === at - 1) return '';   // no table before, or an empty one
  const no = tnDraw.items[h].head;
  const tb = tnTables.find(x => x.stage === tnDraw.stage && x.table_no === no);
  const actions = tb ? _tnTableActionHTML(tb) : '';
  return actions ? `<div class="tn-draw-item tn-draw-foot" data-foot="${no}">${actions}</div>` : '';
}

function tnDrawMenuOrder(order) {
  setMenuOrder('draw', order);
  document.getElementById('tnDrawOrder').innerHTML = menuOrderSegHTML('draw', 'tnDrawMenuOrder');
  _tnRenderDraw();
}

// 🎲: those seats' villains drawn again by the tournament's rules
// (tournamentRedrawVillains), the other seats and the locked tables kept.
function _tnDrawRedraw(ids) {
  if (!ids.length || tnDrawAnimating) return;
  const before = tnTables.filter(tb => tb.stage < tnTour.current_stage);
  const got = tournamentRedrawVillains(tnTour, [...tnDraw.locked, ..._tnDrawTables()], before, ids, _tnPaceOf());
  const same = got && tnDraw.items.every(x => !got[x.player_id] || got[x.player_id] === x.character);
  if (!got || (same && tournamentFixed(tnTour))) { showError('tnDrawErr', t('The draw pool has no villains left for these seats.')); return; }
  _tnAnimateVillains(got, () => {
    for (const x of tnDraw.items) if (got[x.player_id]) x.character = got[x.player_id];
    _tnDrawCommit();
  });
}

// Random order: the players of every open table (🔀 on top) or of one (its
// 🔀) shuffled, their play order, as New Game's Random order.
function tnDrawShuffleAll() { _tnDrawShuffle(null); }
function tnDrawShuffleTable(no) { _tnDrawShuffle(no); }
function _tnDrawShuffle(only) {
  if (tnDrawAnimating) return;
  const items = tnDraw.items.slice(), groups = [];
  let cur = null;
  items.forEach((x, i) => { if ('head' in x) groups.push(cur = (only == null || x.head === only) ? [] : null); else cur?.push(i); });
  for (let k = groups.length - 1; k >= 0; k--) if (!groups[k]) groups.splice(k, 1);
  const next = items.slice();
  for (const g of groups) {
    const seats = g.map(i => items[i]);
    for (let k = seats.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [seats[k], seats[j]] = [seats[j], seats[k]]; }
    g.forEach((i, k) => { next[i] = seats[k]; });
  }
  _tnAnimateShuffle(groups, () => { tnDraw.items = next; _tnDrawCommit(); });
}

// The draw's animations, New Game's (new-game.js drawSlot, _shuffleOrder): a
// 🎲 seat flicks through the pool's villains for a second, the rows one after
// another, then lands; Random order flashes each table's rows through random
// orders (each player keeps their number), then settles. Nothing else can be
// done meanwhile, and the page doesn't reload (_tnBusy).
let tnDrawAnimating = false;
const _tnRowEl = i => document.querySelector(`#tnDrawRows .tn-draw-item[data-i="${i}"]`);
function _tnAnimateVillains(got, done) {
  const pool = tnTour.villain_pool.length ? [...new Set(tnTour.villain_pool)] : [];
  const rows = tnDraw.items.map((x, i) => got[x.player_id] ? _tnRowEl(i) : null).filter(Boolean);
  if (!rows.length || !pool.length) return done();
  tnDrawAnimating = true;
  let left = rows.length;
  rows.forEach((el, k) => setTimeout(() => {
    el.classList.add('spinning');
    const portrait = el.querySelector('.order-slot-portrait'), name = el.querySelector('.tn-draw-vname');
    let ticks = 0;
    const timer = setInterval(() => {
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (portrait) portrait.src = charImgSrc(pick);
      if (name) name.innerHTML = villainNameHTML(pick);
      if (++ticks < 20) return;   // 20 × 50 ms: a second, as New Game's
      clearInterval(timer);
      const final = got[tnDraw.items[+el.dataset.i].player_id];
      if (portrait) portrait.src = charImgSrc(final);
      if (name) name.innerHTML = villainNameHTML(final);
      el.classList.remove('spinning');
      if (--left === 0) { tnDrawAnimating = false; done(); }
    }, 50);
  }, k * 60));
}
function _tnAnimateShuffle(groups, done) {
  const tables = groups.map(g => g.map(i => ({ el: _tnRowEl(i), x: tnDraw.items[i], n: g.indexOf(i) + 1 }))).filter(g => g.length > 1 && g.every(r => r.el));
  if (!tables.length) return done();
  tnDrawAnimating = true;
  tables.flat().forEach(r => r.el.classList.add('spinning'));
  let ticks = 0;
  const timer = setInterval(() => {
    if (++ticks >= 10) {   // 10 × 100 ms: a second, as New Game's
      clearInterval(timer);
      tables.flat().forEach(r => r.el.classList.remove('spinning'));
      tnDrawAnimating = false;
      return done();
    }
    for (const g of tables) {
      const perm = g.slice();
      for (let k = perm.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [perm[k], perm[j]] = [perm[j], perm[k]]; }
      g.forEach((r, k) => {
        const s = perm[k];
        const portrait = r.el.querySelector('.order-slot-portrait');
        if (portrait) portrait.src = charImgSrc(s.x.character);
        r.el.querySelector('.tn-draw-vname').innerHTML = villainNameHTML(s.x.character);
        r.el.querySelector('.tn-draw-player').textContent = tnPlayerName(tnPlayers.find(p => p.id === s.x.player_id));
        r.el.querySelector('.row-num').textContent = `${s.n}.`;
      });
    }
  }, 100);
}
function tnDrawRedrawSeat(i) { _tnDrawRedraw([tnDraw.items[i].player_id]); }
function tnDrawRedrawTable(no) { _tnDrawRedraw(_tnDrawTables().find(tb => tb.table_no === no)?.seats.map(s => s.player_id) || []); }
function tnDrawRedrawAll() { _tnDrawRedraw(_tnDrawTables().flatMap(tb => tb.seats.map(s => s.player_id))); }

function tnDrawVillain(i, name) {
  if (!name) return _tnRenderDraw();
  const other = tournamentFixed(tnTour) && tnDraw.items.find((x, j) => j !== i && x.character === name);
  if (other) other.character = tnDraw.items[i].character;   // they swap
  tnDraw.items[i].character = name;
  _tnDrawCommit();
}

function tnDrawAddTable() {
  const taken = [...tnDraw.items.filter(x => 'head' in x).map(x => x.head), ...tnDraw.locked.map(tb => tb.table_no)];
  tnDraw.items.push({ head: Math.max(0, ...taken) + 1 });
  _tnRenderDraw();
}

function tnDrawRemoveTable(no) {
  tnDraw.items = tnDraw.items.filter(x => x.head !== no);
  if (!tnDraw.items.length || !('head' in tnDraw.items[0])) return tnDrawAddTable();
  _tnRenderDraw();
}

// What the next draw makes: "Stage 3 of 5: 2 tables and 1 bye, Swiss pairing."
function _tnDrawSummary(stage) {
  const playing = tournamentPlaying(tnPlayers, stage, tnTour, tnTables).length;
  if (!playing) return t('Nobody is still playing: the tournament ends here, on the standings as they are.');
  if (tournamentIsKnockout(tnTour)) {
    const tables = tournamentKoTables(tnTour, stage);
    const head = stage === tnTour.stages ? t('The final: the {n} who advanced play one table.', { n: playing })
      : t('Stage {n} of {m}: {what}, by the bracket.', { n: stage, m: tnTour.stages, what: tn(tables, '{n} table', '{n} tables') });
    return `${head} ${t('It can be undone until a game is saved.')}`;
  }
  const sizes = tournamentSplit(playing, tnTour.table_size, tnTour.table_split);
  const tables = sizes.filter(n => n > 1).length, byes = sizes.length - tables;
  const what = byes ? t('{tables} and {byes}', { tables: tn(tables, '{n} table', '{n} tables'), byes: tn(byes, '{n} bye', '{n} byes') }) : tn(tables, '{n} table', '{n} tables');
  const pairing = (TOURNAMENT_PAIRINGS[tnTour.pairing] || TOURNAMENT_PAIRINGS.random).name;
  const head = tnTour.stages ? t('Stage {n} of {m}: {what}, {pairing} pairing.', { n: stage, m: tnTour.stages, what, pairing: t(pairing) })
    : t('Stage {n}: {what}, {pairing} pairing.', { n: stage, what, pairing: t(pairing) });
  return `${head} ${t('It can be undone until a game is saved (a bye isn\'t a game).')}`;
}

// A stage's name: "Stage 2 of 3" ("Stage 2" while open; of the stage they
// ended at, once ended early), or "Final" for the final table.
function tnStageLabel(stage) {
  return tournamentStageName(tnTour, stage);
}

// The final: the top of the standings play one last table (tournament-rules.js).
function tnDrawFinal() {
  const { players, villains } = tournamentDrawFinal(tnTour, tnPlayers, tnTables, _tnPaceOf());
  const names = players.map(id => _esc(tnPlayerName(tnPlayers.find(p => p.id === id))));
  // Fewer than two still playing: no final to play. One left wins it, like a
  // bye; nobody left, the standings as they are.
  const body = players.length > 1
    ? `${t('The top {n} of the standings play one last table, and its ranking decides the tournament\'s top places: {names}.', { n: players.length, names: `<strong class="text-emph">${new Intl.ListFormat(LOCALE, { type: 'conjunction' }).format(names)}</strong>` })} ${t('It can be undone until it is saved.')}`
    : players.length ? t('Only {name} is still playing: they win the final and the tournament ends.', { name: `<strong class="text-emph">${names[0]}</strong>` })
    : t('Nobody is still playing: there is no final and the tournament ends on the standings as they are.');
  // Before the planned last stage (or open): the stages end here.
  const early = tnTour.current_stage !== tnTour.stages
    ? `<p class="confirm-text">${t('The stages end with stage {n}: no stage is drawn after it.', { n: tnTour.current_stage })}</p>` : '';
  openConfirmSheet({
    id:           'tnFinalSheet',
    title:        players.length > 1 ? t('Draw the final?') : t('End the tournament?'),
    bodyHTML:     `${early}<p class="confirm-text">${body}</p>`,
    confirmLabel: players.length > 1 ? t('Draw the final') : t('End tournament'),
    onConfirm:    async () => {
      const { error } = await db.rpc('draw_tournament_final', { target: tnTour.id, villains, players });
      tnView = 'tables';
      await _tnAfter(error);
    },
  });
}

// The final table drawn again (Redraw), from the standings as they are now.
async function _tnDrawFinalNow() {
  const { players, villains } = tournamentDrawFinal(tnTour, tnPlayers, tnTables, _tnPaceOf());
  return (await db.rpc('draw_tournament_final', { target: tnTour.id, villains, players })).error;
}

// Undo draw: the stage's tables go (games in progress on a phone too) and the
// tournament is back at the stage before, or in the lobby from stage 1.
function tnUndoStage() {
  const st = tnTour.current_stage;
  const isFinal = tournamentIsFinal(tnTour, st);
  openConfirmSheet({
    id:           'tnUndoSheet',
    title:        isFinal ? t('Undo the draw of the final?') : t('Undo the draw of stage {n}?', { n: st }),
    bodyHTML:     `<p class="confirm-text">${isFinal
      ? t('Its table is cancelled, a game in progress included, and the tournament goes back to the end of stage {n}: the stages go on, or the final is drawn again.', { n: st - 1 })
      : st === 1
      ? t('Its tables are cancelled, games in progress included, and the tournament goes back to before the start: the settings and the players change in Edit options, and Start draws everything again.')
      : t('Its tables are cancelled, games in progress included, and the tournament goes back to stage {n}: you can bring players back, then draw again.', { n: st - 1 })}</p>`,
    confirmLabel: t('Undo draw'),
    danger:       true,
    onConfirm:    async () => {
      const { error } = await db.rpc('undo_tournament_stage', { target: tnTour.id });
      tnView = 'tables';
      await _tnAfter(error);
    },
  });
}

// Redraw: the stage undone and drawn again at once, its tables and villains
// (stage 1 as Start, the final table as Draw the final, else as Draw stage).
function tnRedrawStage() {
  const st = tnTour.current_stage;
  openConfirmSheet({
    id:           'tnRedrawSheet',
    title:        t('Draw {stage} again?', { stage: tnStageLabel(st) }),
    bodyHTML:     `<p class="confirm-text">${t('Its tables and villains are drawn again from scratch, games in progress included.')}</p>`,
    confirmLabel: t('Redraw'),
    danger:       true,
    onConfirm:    async () => {
      const final = tournamentIsFinal(tnTour, st);
      let { error } = await db.rpc('undo_tournament_stage', { target: tnTour.id });
      if (!error) {
        await tnLoad(tnTour.id);
        error = st === 1 ? await _tnDrawStart() : final ? await _tnDrawFinalNow() : await _tnDrawNext();
      }
      tnView = 'tables';
      await _tnAfter(error);
    },
  });
}

// End tournament, without a final table: the stages end after this one, the
// standings as they are. Reopen takes it back while nothing else is drawn.
function tnEndStages() {
  openConfirmSheet({
    id:           'tnEndSheet',
    title:        t('End the tournament?'),
    bodyHTML:     `<p class="confirm-text">${t('The stages end with stage {n}, and the tournament ends on the standings as they are. Reopen takes it back.', { n: tnTour.current_stage })}</p>`,
    confirmLabel: t('End tournament'),
    onConfirm:    async () => {
      const { error } = await db.rpc('end_tournament_stages', { target: tnTour.id, ended: true });
      await _tnAfter(error);
    },
  });
}

async function tnReopen() {
  const { error } = await db.rpc('end_tournament_stages', { target: tnTour.id, ended: false });
  await _tnAfter(error);
}

// Best of 3 or 5: the game a table is at ("Game 2"), and a match's score from a
// player's side ("1 - 0"; '' before its second game).
const _tnMatchGame = tb => (tnTour.best_of > 1 && tb.seats.length > 1 ? t('Game {n}', { n: tb.game_no }) : '');
function _tnMatchScore(tb, id) {
  const other = tb.seats.find(s => s.player_id !== id);
  return tb.match && other ? `${tournamentMatchWins(tb, id)} - ${tournamentMatchWins(tb, other.player_id)}` : '';
}
// A match's saved games, a row each: who won, Open and, for an organizer, Edit result.
function _tnMatchGamesHTML(tb) {
  if (!tb.match) return '';
  const isOrg = _tnIsOrg(getCurrentUser());
  return `<div class="tn-match-games">${tb.match.filter(g => g.game_id).map(g => {
    const won = g.seats.find(s => s.place === 1);
    return `<div class="tn-match-game"><span class="tn-bk-place">${t('Game {n}', { n: g.game_no })}</span>
      <div class="tn-bk-name">${charImgHTML(won.character)}<span class="tn-bk-text">${villainNameHTML(won.character)}</span> 👑</div>
      <a class="btn btn-ghost btn-sm" href="claim.html?game=${g.game_id}">${t('Open')}</a>
      ${isOrg ? `<button class="btn btn-ghost btn-sm" type="button" onclick="tnEditTable('${g.id}')">${t('Edit')}</button>` : ''}</div>`;
  }).join('')}</div>`;
}

// A table, drawn like a game card: its players in play order with their
// villains (a saved table: in place order, with their places).
function _tnTableHTML(tb, myId) {
  const bye = tb.seats.length === 1;
  const recorder = tb.recorder ? tnProfiles.get(tb.recorder)?.nickname : null;
  const notPlayed = tournamentTableNotPlayed(tb);
  const status = bye ? t('Bye')
    : notPlayed   ? t('Not played: everyone withdrew')
    : tb.saved_at ? t('Saved')
    : recorder    ? t("In progress on {name}'s phone", { name: _esc(recorder) })
    : t('Waiting');
  const game = tb.saved_at ? '' : _tnMatchGame(tb);
  const byName = new Map(tnPlayers.map(p => [p.id, p]));
  const seats  = tb.saved_at && !bye ? tb.seats.slice().sort((a, b) => a.place - b.place) : tb.seats;
  const chips = seats.map(s => {
    const won  = tb.saved_at && !bye && s.place === 1;
    const self = s.player_id === myId;
    const name = tnPlayerNameHTML(byName.get(s.player_id));
    return `
      <div class="chip${won ? ' winner' : ''}${self ? ' self' : ''}">
        <span class="chip-seat">${bye ? '' : tb.saved_at ? fmtPlace(s.place) : s.position + 1}</span>
        <a class="char-link chip-img" href="villains.html?vil=${encodeURIComponent(s.character)}">${charImgHTML(s.character)}</a>
        <div class="chip-body">
          <div class="chip-char"><a class="char-link" href="villains.html?vil=${encodeURIComponent(s.character)}">${villainNameHTML(s.character)}</a></div>
          <div class="chip-nick">${[name, s.dropped ? `🏳️ ${tb.game_id ? t('Dropped') : t('Withdrawn')}` : null, tb.match ? tn(tournamentMatchWins(tb, s.player_id), '{n} win', '{n} wins') : null, tb.saved_at && !tournamentIsKnockout(tnTour) ? _tnPointsLabel(_tnSeatPoints(tb, s)) : null].filter(Boolean).join(' | ')}</div>
        </div>
        ${won ? '<span class="win-star">👑</span>' : ''}
      </div>`;
  }).join('');
  return `
    <div class="game-card tn-table">
      <div class="card-body">
        <div class="card-top card-top-wrap">
          <div class="card-date">${t('Table {n}', { n: tb.table_no })}</div>
          <div class="card-meta">${[game, status].filter(Boolean).join(' | ')}</div>
        </div>
        <div class="card-players rows tn-seats">${chips}</div>
        ${_tnMatchGamesHTML(tb)}
      </div>
      ${(action => action ? `<div class="card-actions">${action}</div>` : '')(_tnTableActionHTML(tb))}
    </div>`;
}
