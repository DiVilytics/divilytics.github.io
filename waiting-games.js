// ── WAITING GAMES ─────────────────────────────────────────────────────────────
// The beta: a game saved with no connection waits on this device
// (localStorage) and uploads by itself once back online, from any page.
// Loaded on every page, after shared.js.
//
// A game waiting: { id, user, game, seats, tried?, error?, gone?, done? }
//   id     its id in the database, picked here: sent twice, it's still one game
//   user   whose it is: it uploads only signed in as them
//   tried  sent at least once, with no answer: it may be in the database
//   gone   deleted here after being tried: deleted there too, once online
//   done   uploaded: kept as a notification until its page is opened, or closed
const WAITING_GAMES_KEY = 'divilytics_waiting_games' + STORAGE_SCOPE;
const _SEND_MS = 15000;   // no answer by then: no connection

function _waitingAll() {
  try { return JSON.parse(localStorage.getItem(WAITING_GAMES_KEY)) || []; } catch (_) { return []; }
}
// Throws when the browser can't keep it (no room, private mode).
function _keepWaiting(list) {
  if (list.length) localStorage.setItem(WAITING_GAMES_KEY, JSON.stringify(list));
  else localStorage.removeItem(WAITING_GAMES_KEY);
}
const _setWaiting = (id, change) => _keepWaiting(_waitingAll().flatMap(w => w.id !== id ? [w] : change ? [{ ...w, ...change }] : []));

// The ones to show: yours (signed out, whoever's: they need the sign-in).
function waitingGames() {
  const id = getCurrentUser()?.id;
  return _waitingAll().filter(w => !w.gone && !w.done && (!id || w.user === id));
}
const uploadedGames = () => _waitingAll().filter(w => w.done && w.user === getCurrentUser()?.id);
const _waitingLabel = n => tn(n, '{n} game to upload', '{n} games to upload');

// ── SENDING ───────────────────────────────────────────────────────────────────

// Sends a game and its players: { ok }, { offline } (no answer: it can wait) or
// { error } (the database said no). Safe to send again: what's already there is
// left as it is (the ids are the same).
async function sendGame({ id, game, seats }) {
  if (navigator.onLine === false) return { offline: true };
  const late = new Promise(done => setTimeout(() => done({ offline: true }), _SEND_MS));
  return Promise.race([late, _sendGame(id, game, seats).catch(() => ({ offline: true }))]);
}
async function _sendGame(id, game, seats) {
  const noAnswer = r => !r.status || r.status >= 500 || r.status === 401 || r.status === 408 || r.status === 429;   // 401: the session to renew
  const there    = r => r.error.code === '23505';   // sent before
  // The session may have run out meanwhile, and renewing it takes a connection.
  const { data: { session } } = await db.auth.getSession();
  if (session?.user.id !== game.created_by) return { offline: true };
  const g = await db.from('games').insert({ id, ...game });
  if (g.error && !there(g)) return noAnswer(g) ? { offline: true } : { error: g.error.message };
  const s = await db.from('game_players').insert(seats.map(p => ({ game_id: id, ...p })));
  if (s.error && !there(s)) {
    if (noAnswer(s)) return { offline: true };
    await db.from('games').delete().eq('id', id);   // no game without its players
    return { error: s.error.message };
  }
  return { ok: true };
}

// ── WAITING ───────────────────────────────────────────────────────────────────

// Keeps a game that couldn't be sent. False when the browser can't keep it.
function keepWaitingGame({ id, game, seats }) {
  try { _keepWaiting([..._waitingAll(), { id, user: game.created_by, game, seats, tried: true }]); } catch (_) { return false; }
  _paintWaiting();
  return true;
}

// Uploads yours, oldest first: on opening a page, back online, back to the
// page, and every minute. Not while a game's timer runs here, and in one tab
// at a time. True when none is left.
let _uploading = null;
function uploadWaitingGames() {
  return _uploading ||= _uploadWaiting().finally(() => { _uploading = null; });
}
async function _uploadWaiting() {
  const user = getCurrentUser(), profile = getCurrentProfile();
  const mine = () => _waitingAll().filter(w => !w.done && w.user === user?.id);
  if (!IS_BETA || !user || !profile || !mine().length || navigator.onLine === false || liveGame.isRunning) return !mine().length;
  const run = async () => {
    const done = [];
    for (const w of mine()) {
      if (w.gone) {
        const { error } = await db.from('games').delete().eq('id', w.id);
        if (!error) _setWaiting(w.id, null);
        continue;
      }
      // Your nickname as it is now: it may have changed since.
      const seats = w.seats.map(s => s.user_id === user.id ? { ...s, nickname: profile.nickname } : s);
      const r = await sendGame({ id: w.id, game: w.game, seats });
      if (r.offline) break;
      if (r.ok && _waitingAll().some(x => x.id === w.id && x.gone)) continue;   // deleted while it was sent: the next round
      _setWaiting(w.id, r.ok ? { done: true, seats, error: null } : { error: r.error });
      if (r.ok) done.push(w.id);
    }
    _paintWaiting();
    if (done.length) _showUploaded(done);
    return !waitingGames().length;
  };
  return navigator.locks ? navigator.locks.request(WAITING_GAMES_KEY, run) : run();
}

// ── SHOWN ─────────────────────────────────────────────────────────────────────
// On New Game a line (#waitingLine) to Notifications, Offline (notifications.js):
// the ones waiting and, until opened or closed, those uploaded. Both count as
// notifications (refreshNotificationCount, shared.js).

const waitingNotifCount = () => IS_BETA && getCurrentUser() ? waitingGames().length + uploadedGames().length : 0;

function _paintWaiting() {
  if (!IS_BETA) return;
  _paintNotifCount();
  const line = document.getElementById('waitingLine'), n = waitingGames().length;
  if (line) {
    setVisible(line, !!n);
    line.innerHTML = `<span>⏳ ${_waitingLabel(n)}</span> ›`;
  }
  if (typeof ntPaintGames === 'function') ntPaintGames();
}

// Offline, before the copy is in place (offline.js), the page can't open: said
// here, instead of the browser's error.
function openWaitingGames(e) {
  if (navigator.onLine !== false || navigator.serviceWorker?.controller) return;
  e.preventDefault();
  showError('err', t("You're offline: the list opens once you're back online."));
}

const _waitingCardHTML = w => buildGameCardHTML(w.game, w.seats, { layout: 'rows', isSelf: p => !!p.user_id });

// The list in Notifications: these games, or the tour's demo.
function waitingListHTML(waiting = waitingGames(), uploaded = uploadedGames()) {
  const n = waiting.length;
  return (n ? `
    <section class="nt-card" id="ntWaiting">
      <div class="nt-head"><p class="nt-title"><strong>⏳ ${_waitingLabel(n)}</strong></p></div>
      <div class="err" id="waitingErr"></div>
      <p class="modal-hint">${t('Only on this phone for now. The upload starts by itself when you open DiVilytics online.')}</p>
      ${waiting.map(w => `
        <div class="game-card waiting-card">
          ${_waitingCardHTML(w)}
          ${w.error ? `<p class="waiting-why">${t('Not uploaded: {why}', { why: _esc(w.error) })}</p>` : ''}
          <button class="btn btn-danger btn-sm" type="button" onclick="deleteWaitingGame('${w.id}')">${t('Delete')}</button>
        </div>`).join('')}
      <div class="nt-actions">${isLikelySignedIn() || ntTouring
        ? `<button class="btn btn-primary btn-sm" id="waitingBtn" type="button" onclick="_uploadNow()">${t('Upload now')}</button>`
        : `<button class="btn btn-primary btn-sm" id="waitingBtn" type="button" onclick="goToSignIn()">${t('Sign in to upload')}</button>`}</div>
    </section>` : '') + uploaded.map(w => `
    <section class="nt-card nt-uploaded">
      <div class="nt-head"><p class="nt-title"><strong>✅ ${t('Game uploaded')}</strong></p>
        <button class="sheet-close" type="button" onclick="forgetUploaded(['${w.id}'])" aria-label="${t('Close')}">×</button></div>
      <div class="game-card waiting-card">${_waitingCardHTML(w)}</div>
      <div class="nt-actions"><a class="btn btn-primary btn-sm" href="${_uploadedHref(w.id)}">${t('Open')}</a></div>
    </section>`).join('');
}

async function _uploadNow() {
  clearError('waitingErr');
  document.getElementById('waitingBtn').disabled = true;
  const done = await uploadWaitingGames();
  _paintWaiting();   // the button too
  if (!done && !waitingGames().some(w => w.error)) showError('waitingErr', t('No connection. Try again later.'));
}

function deleteWaitingGame(id) {
  openConfirmSheet({
    id: 'waitingDeleteOverlay', title: t('Delete this game?'), danger: true, confirmLabel: t('Delete'),
    bodyHTML: `<p class="confirm-text">${t("It hasn't been uploaded: deleted here, it's gone.")}</p>`,
    onConfirm: () => {
      _setWaiting(id, _waitingAll().find(w => w.id === id)?.tried ? { gone: true } : null);
      _paintWaiting();
      uploadWaitingGames();
    },
  });
}

// Uploaded: a note over the page, to the game (with its QR code) or, with more
// than one, to Notifications, where they stay until opened or closed.
const _uploadedHref = id => `claim.html?game=${id}&saved=1`;
function _showUploaded(ids) {
  document.getElementById('uploadedNote')?.remove();
  if (typeof ntPaintGames === 'function' && ntMode === 'games') return;   // there already
  document.body.insertAdjacentHTML('beforeend', `
    <div class="uploaded-note" id="uploadedNote" role="status">
      <a href="${ids.length === 1 ? _uploadedHref(ids[0]) : 'notifications.html?games'}">✅ ${tn(ids.length, 'Game uploaded', '{n} games uploaded')} ›</a>
      <button class="sheet-close" type="button" aria-label="${t('Close')}">×</button>
    </div>`);
  document.querySelector('#uploadedNote button').onclick = () => { document.getElementById('uploadedNote').remove(); forgetUploaded(ids); };
}
function forgetUploaded(ids) {
  _keepWaiting(_waitingAll().filter(w => !(w.done && ids.includes(w.id))));
  _paintWaiting();
}

// Signed in or out (shared.js).
function waitingGamesAuth() {
  _paintWaiting();
  uploadWaitingGames();
}

if (IS_BETA) {
  if (location.pathname.endsWith('/claim.html')) forgetUploaded([new URLSearchParams(location.search).get('game')]);   // opened
  window.addEventListener('online', uploadWaitingGames);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) uploadWaitingGames(); });
  setInterval(() => { if (!document.hidden) uploadWaitingGames(); }, 60000);
  window.addEventListener('storage', e => { if (e.key === WAITING_GAMES_KEY) _paintWaiting(); });   // another tab
}
