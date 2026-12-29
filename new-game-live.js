// ── NEW GAME: THE GAME IN PROGRESS ───────────────────────────────────────────
// Split from new-game.js (state, the form and Save there): the live game
// (timer, rounds, movers), its state kept across reloads, and a game in
// progress on landing. Loaded before new-game.js.

// ── LIVE GAME ─────────────────────────────────────────────────────────────────

// The line under "Game in progress": player count and, when set, the location;
// then the villains' movers in play order, each a button to tap when its
// villain wins. Drawn on start and on resume (the form fields are hidden while live).
function _renderLiveInfo() {
  const movers = document.getElementById('liveMovers');
  if (movers) movers.innerHTML = orderSlots.filter(s => s.char).map(s =>
    `<button class="live-mover" type="button" onclick="tapLiveMover(${s.id})" title="${_esc(villainName(s.char))}">${moverImgHTML(s.char)}</button>`).join('');
  const infoEl   = document.getElementById('liveInfo');
  const location = document.getElementById('fLocation').value.trim();
  if (infoEl) infoEl.innerHTML = [
    soloMode ? `${t('Solo')} | ${soloLevelTagHTML(soloLevel)}` : tn(orderSlots.length, '{n} player', '{n} players'),
    location ? _esc(t('Playing at {location}', { location })) : null,
  ].filter(Boolean).join(' | ');
}

function setLiveUI(on) {
  setVisible('formContent',   !on);
  setVisible('waitingBox',    !on);
  setVisible('ngModeSeg',     !on);
  setVisible('liveContent',    on);
  setVisible('footerDefault', !on);
  setVisible('footerLive',     on);
  _syncLiveSignIn();
}

// Signed out, a game in progress says that saving it will need a sign-in.
function _syncLiveSignIn() {
  setVisible('liveSignIn', !isLikelySignedIn());
}

function fmtElapsed(ms) {
  const s   = Math.max(0, Math.floor(ms / 1000));
  const h   = Math.floor(s / 3600);
  const m   = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = n => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

function tickLive() {
  if (!liveGame.isRunning) return;
  document.getElementById('liveTime').textContent = fmtElapsed(liveGame.elapsedMs);
}

// The live round and its − button, disabled at round 1 (the lowest round); in
// Solo the round out of the level's, and the Phantom's die.
function _renderTurnCount() {
  document.getElementById('liveTurnCount').textContent = liveGame.turns;
  document.getElementById('liveTurnMax').textContent   = soloMode ? `/${_soloTurns()}` : '';
  document.getElementById('liveMinusBtn').disabled = liveGame.turns <= 1;
  _renderSoloDie();
}

// Solo: + ends your turn, and the Phantom's 10-sided die rolls at once (Fated
// on 1 to the level's number); − goes back a round, + again shows the roll it
// already had. + after the last round ends the game: lost.
function bumpTurn(delta) {
  if (delta < 0 && liveGame.turns <= 1) return;   // round 1 is the lowest (also from the lock screen)
  if (delta > 0 && soloMode && liveGame.turns >= _soloTurns()) { _endSoloLost(); return; }
  _turnBumped    = true;
  _roundsCounted = true;
  // A round's roll is rolled once, the first time + reaches it, and kept: −
  // and + again show the same fate (no new roll to try your luck).
  let rolled = false;
  if (soloMode && delta > 0 && _soloRolls[liveGame.turns + 1] == null) {
    _soloRolls[liveGame.turns + 1] = soloRollDie();
    rolled = true;
  }
  liveGame.bumpTurns(delta);   // the lock screen reads the roll (liveMediaLines)
  _renderTurnCount();
  if (rolled) _animateDie();
  if (!liveTimerId) {
    const fTurns = document.getElementById('fTurns');
    if (fTurns) fTurns.value = liveGame.turns || '';
  }
  _saveLiveState();
}

// Solo: the Phantom's die under the counter, in the level's color: the roll
// that led to this round, Fated (the die filled) or Safe; before the first +,
// only the rule. On the last round it says what + does then.
function _renderSoloDie(rolling = false) {
  const el = document.getElementById('liveDie');
  if (!el) return;
  setVisible('liveDie', soloMode);
  if (!rolling) { clearInterval(_dieTimer); _dieTimer = null; }
  if (!soloMode) return;
  const { turns, fate } = SOLO_LEVELS[soloLevel];
  const roll  = _soloRolls[liveGame.turns];
  const fated = roll != null && roll <= fate;
  el.className = `live-die lvl-${soloLevel}${roll == null ? ' unrolled' : rolling ? '' : fated ? ' fated' : ' safe'}`;
  el.innerHTML = `
    <div class="die-face${rolling ? ' rolling' : ''}" aria-hidden="true">${roll ?? '?'}</div>
    <div class="die-text">
      <strong>${roll == null ? t("The Phantom's die") : rolling ? t('Rolling…') : fated ? t('Fated') : t('Safe')}</strong>
      <span>${_esc(soloFatedOn(soloLevel))}</span>
    </div>`;
  // The last round: said plainly under the counter, + in red (and off on the
  // lock screen: new-game-audio.js asks liveNextAllowed).
  const last = liveGame.turns >= turns;
  const note = document.getElementById('liveLast');
  if (note) { note.textContent = last ? t('Last round: + ends the game.') : ''; setVisible(note, last); }
  document.getElementById('livePlusBtn')?.classList.toggle('end', last);
}

// Whether the lock screen's + may move on (new-game-audio.js): not past a solo
// game's last round, which only the app's + ends.
function liveNextAllowed() {
  return !(soloMode && liveGame.turns >= _soloTurns());
}

// The roll, shown tumbling for half a second before it lands (not when the
// page is hidden, a + from the lock screen, or with reduced motion).
function _animateDie() {
  if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  _renderSoloDie(true);
  const face = document.querySelector('#liveDie .die-face');
  let frames = 0;
  _dieTimer = setInterval(() => {
    if (++frames >= 10) { _renderSoloDie(); return; }
    if (face) face.textContent = 1 + Math.floor(Math.random() * SOLO_DIE);
  }, 50);
}

// Solo: + after the last round. The game stops as if paused, lost (no 👑), its
// rounds the level's; the note says so, and Resume game takes it back.
function _endSoloLost() {
  _endLive(null, t('Round {n} is over: the game is lost. Save it, or tap Resume game if + was a mistake.', { n: _soloTurns() }));
}

// A mover tapped: did its villain win (in Solo: objective reached)? Yes ends
// the game there, with 👑 on its row.
function tapLiveMover(id) {
  const slot = orderSlots.find(s => s.id === id);
  if (!slot || !liveGame.isRunning) return;
  const villain = villainName(slot.char);
  openConfirmSheet({
    id:           'liveWinSheet',
    title:        soloMode ? t('Objective reached?') : t('{villain} won?', { villain }),
    bodyHTML:     `<p class="confirm-text">${soloMode
      ? t('The game ends here, won: the timer stops and the game is ready to save.')
      : t('The game ends here: the timer stops and the game is ready to save, with 👑 on {villain}.', { villain: `<strong class="text-emph">${villainNameInline(slot.char)}</strong>` })}</p>`,
    confirmLabel: `👑 ${t('Yes, end the game')}`,
    onConfirm:    () => _endLive(id, soloMode
      ? t('Objective reached: the game is won. Save it, or tap Resume game if it was a mistake.')
      : t('{villain} won: save the game, or tap Resume game if it was a mistake.', { villain })),
  });
}

// The game ended from the live panel, won by a row (its id) or lost (null):
// it stops as if paused, the duration and the rounds go in however short the
// game (the rounds only if the counter was used, but always in Solo), 👑 on
// the winner, and a note above the form says so; Resume game takes it back.
function _endLive(winnerId, note) {
  for (const s of orderSlots) s.isWinner = s.id === winnerId;
  _turnBumped = true;
  if (soloMode) _roundsCounted = true;
  stopLive();
  renderOrderSlots();
  _saveLiveState();
  const el = document.getElementById('liveEndNote');
  if (!el) return;
  el.textContent = note;
  el.classList.toggle('solo', soloMode);
  setVisible(el, true);
  window.scrollTo(0, 0);
}

// The lock screen's two lines (new-game-audio.js adds the minutes to the
// first): the round, and "location: the villains in play order" (in Solo, the
// Phantom's last roll once there is one).
function liveMediaLines() {
  const round    = t('Round {n}', { n: liveGame.turns });
  const location = document.getElementById('fLocation')?.value.trim();
  const names    = orderSlots.filter(s => s.char).map(s => villainName(s.char)).join(', ');
  const villains = location ? `${location}: ${names}` : names;
  const roll     = soloMode ? _soloRolls[liveGame.turns] : null;
  if (!soloMode) return { title: round, artist: villains };
  return {
    title:  `${round}/${_soloTurns()}${liveNextAllowed() ? '' : ` | ${t('Last round')}`}`,
    artist: roll == null ? villains : `🎲 ${roll} | ${roll <= SOLO_LEVELS[soloLevel].fate ? t('Fated') : t('Safe')}`,
  };
}

// ── LIVE STATE PERSISTENCE ────────────────────────────────────────────────────

function _saveLiveState() {
  if (_touring) return;   // the tour's demo is never saved
  liveGame.persist({
    slots:     orderSlots,
    solo:      soloMode,
    soloLevel,
    soloRolls: _soloRolls,
    roundsCounted: _roundsCounted,
    noOrder:   orderUnknown,
    underway:  _underway,
    fDate:     document.getElementById('fDate')?.value     || '',
    fDateMode: dateFieldMode(document.getElementById('fDate')),
    fLocation: document.getElementById('fLocation')?.value || '',
    fDur:      document.getElementById('fDur')?.value      || '',
    fTurns:    document.getElementById('fTurns')?.value    || '',
  });
  _saveDraft();
  paintMenu();
}

function _clearLiveState() {
  liveGame.clear();
  _underway = false;
  if (_saveIntervalId) { clearInterval(_saveIntervalId); _saveIntervalId = null; }
  _updateDiscardBtn();
  paintMenu();
}

// The date a fresh page shows (set on load and after a discard), so editing it
// counts as a change.
let _freshDate = '';
function _markFresh() { _freshDate = document.getElementById('fDate')?.value || ''; }

// True when the page differs from a fresh load: player count, villains, 👤 / 👑
// marks, date, location, duration, rounds, or a draw pool other than the
// default (every villain, or your boxes).
function _isFormChanged() {
  const val = id => document.getElementById(id)?.value || '';
  return orderSlots.length !== 2
      || orderSlots.some(s => s.char || s.isMe || s.isWinner)
      || pastGame   // its date, duration and rounds are its own
      || !!(val('fLocation') || val('fDur') || val('fTurns'))
      || orderUnknown
      || !pace.isDefault();
}

// Discard is always there; it's enabled as soon as anything changed, or while a
// game session exists.
function _updateDiscardBtn() {
  _syncModeUI();           // the session may have just started or ended
  _balanceButtonLines();   // a footer label may just have changed (Start ↔ Resume)
  const btn = document.getElementById('discardBtn');
  if (btn) btn.disabled = !(liveGame.hasSession || _isFormChanged());
}

// The Discard button asks with the app
// confirm sheet: the browser's native confirm() is suppressed (auto-cancelled)
// in some in-app browsers and installed web apps.
function _confirmDiscard(onConfirm) {
  openConfirmSheet({
    id:           'discardGameOverlay',
    title:        t('Discard this game?'),
    bodyHTML:     `<p class="confirm-text">${t('This resets the form (villains, players, details and draw pool) and clears any saved progress.')}</p>`,
    confirmLabel: t('Discard'),
    danger:       true,
    onConfirm,
  });
}

function discardLiveGame() { _confirmDiscard(_doDiscard); }

function _doDiscard() {

  if (liveTimerId) { clearInterval(liveTimerId); liveTimerId = null; }
  _clearLiveState();
  liveGame.emit('close');

  const sbD = document.getElementById('startBtn');
  sbD.textContent = t('Start game');   // stays purple (btn-primary)
  clearError('err');
  document.getElementById('fLocation').value = '';
  document.getElementById('fDur').value = '';
  document.getElementById('fTurns').value = '';
  _setDateToNow();

  for (const id of Object.keys(slotTimers)) { clearInterval(slotTimers[id]); }
  slotTimers = {};
  orderSlots = [];
  soloMode   = false;
  soloLevel  = SOLO_DEFAULT_LEVEL;
  _soloRolls = {};
  _roundsCounted = false;
  orderUnknown   = false;
  pastGame       = false;
  setVisible('liveEndNote', false);
  addOrderSlot();
  addOrderSlot();

  pace.reset();           // the pool goes back to the default too:
  pace.defaultToMine();   // every villain, or your boxes

  setLiveUI(false);
  _markFresh();
  _updateDiscardBtn();
  _saveDraft();           // nothing left to keep: drops the draft
}

// ── GAME IN PROGRESS ─────────────────────────────────────────────────────────
// There's at most one game. When one is saved (running or paused), landing on
// the page shows it straight away, the running timer included, and Start game
// reads Resume game. Starting another one takes Discard (or saving this one).

function _checkResume() {
  const state = liveGame.loadSaved();
  if (!state) {
    // Drop any stale (48h) or incomplete snapshot still sitting in storage.
    if (localStorage.getItem(liveGame.KEY)) liveGame.clear();
    return;
  }
  // A tournament table's game (tournaments.js): it lives on its tournament's
  // page; New Game only points there, its own form left alone.
  if (state.tournament) {
    const g = state.tournament;
    const card = document.createElement('div');
    card.innerHTML = emptyStateHTML('🏟️', t('A tournament game is in progress'),
      t('{name}, table {n}: save it or discard it on its tournament page before starting another game.', { name: _esc(g.tourName), n: g.tableNo }),
      `<a class="btn btn-primary btn-sm" href="tournament-game.html?table=${g.tableId}">${t('Open it')}</a>`);
    document.getElementById('formContent').before(card);
    setVisible('formContent', false);
    setVisible('ngModeSeg', false);
    setVisible('footerDefault', false);
    return;
  }
  liveGame.restoreFrom(state);
  pastGame = false;
  document.getElementById('startBtn').textContent = t('Resume game');   // stays purple (btn-primary)
  clearError('err');

  setDateField(document.getElementById('fDate'), state.fDateMode || (state.fDate ? 'full' : 'none'), state.fDate || '');
  _syncDateToggle();
  document.getElementById('fLocation').value = state.fLocation || '';
  document.getElementById('fDur').value      = state.fDur      || '';
  document.getElementById('fTurns').value    = state.fTurns    || '';

  orderSlots = (state.slots || []).map(s => ({
    id:       orderNextId++,
    char:     s.char || '',
    isMe:     !!s.isMe,
    isWinner: !!s.isWinner,
  }));
  soloMode   = !!state.solo;
  soloLevel  = SOLO_LEVELS[state.soloLevel] ? state.soloLevel : SOLO_DEFAULT_LEVEL;
  _soloRolls = state.soloRolls || {};
  // Games saved before the flag: the counter was used if it moved past 1.
  _roundsCounted = state.roundsCounted ?? (state.liveTurns > 1 || !!state.fTurns);
  orderUnknown   = !!state.noOrder;
  // Games saved before the flag: paused with a minute or more, or past round 1.
  _underway = state.underway ?? (state.fDurExactMs >= 60000 || state.liveTurns > 1);
  renderOrderSlots();

  if (state.liveStart) {
    if (liveGame.turns < 1) liveGame.setTurns(1);   // games saved before the counter started at 1
    _renderTurnCount();
    _renderLiveInfo();
    setLiveUI(true);
    tickLive();
    liveTimerId = setInterval(tickLive, 1000);
    // Once every script is in: new-game-audio.js (lock-screen controls) loads after this one.
    const start = () => liveGame.emit('start');
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
    _saveLiveState();
    if (!_saveIntervalId) _saveIntervalId = setInterval(_saveLiveState, 30000);
  }
  _updateDiscardBtn();
}
