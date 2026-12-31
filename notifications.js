// ── NOTIFICATIONS PAGE ────────────────────────────────────────────────
// Your open invitations, newest first: tournament names an organizer invited
// you to, on top (Accept: the name is yours; Decline: not invited to it
// again); and games (pending players, PLAYERS_SPEC.md):
// who named you, as which name, and the games it covers (their cards, your
// seat marked pending), with Accept (the games go on your page, all at once)
// and Decline (nobody can invite you to them again; you can still claim them
// yourself with their QR code). The menu's count follows
// (refreshNotificationCount, shared.js).

// The database's refusals (accept_invite / decline_invite), as players read them.
const NT_ERRORS = {
  no_invite:       'This invitation was withdrawn or already answered. The page is up to date now.',
  already_in_game: 'You already have a villain in one of these games.',
  no_profile:      'You need a nickname before you can accept.',
  seat_changed:    'This game was just changed or claimed. The page is up to date now.',
  not_your_invite: 'This invitation was withdrawn or already answered. The page is up to date now.',
  name_claimed:    'Someone else claimed this name meanwhile. The page is up to date now.',
  already_in_tournament: 'You already have a name in this tournament.',
};
const ntError = e => {
  const code = Object.keys(NT_ERRORS).find(k => e?.message?.includes(k));
  if (!code) console.warn('notification answer failed:', e);
  return t(code ? NT_ERRORS[code] : 'Something went wrong. Try again.');
};

// 20 invitations at a time (Load more); each shows its first 3 games (Show
// all for the rest, an upload's name can cover many), its count always whole.
const NT_PAGE = 20, NT_SHOWN = 3;
// Received (to you: Accept / Decline) or Sent (yours still waiting: Cancel),
// the switch on top, remembered on this browser. On the beta also Games: saved
// with no connection, from this device alone (waiting-games.js); opened by
// ?games, or by itself when there's nothing else.
let ntMode = (() => { try { return localStorage.getItem('divilytics_nt_mode') === 'sent' ? 'sent' : 'received'; } catch (_) { return 'received'; } })();
function setNtMode(mode) {
  ntMode = mode;
  try { if (mode !== 'games') localStorage.setItem('divilytics_nt_mode', mode); } catch (_) {}
  ntLoad();
}
function _ntSwitchHTML() {
  // How many are to be seen in Received and in Offline; the tour's demo has none.
  const n = ntTouring ? {} : { received: _notifCount, games: waitingNotifCount() };
  return segHTML([['received', 'Received'], ['sent', 'Sent'], ...(IS_BETA ? [['games', 'Offline']] : [])]
    .map(([id, l]) => ({ id, label: t(l) + (IS_BETA && n[id] ? `<span class="badge">${n[id]}</span>` : '') })), ntMode, id => `setNtMode('${id}')`);
}
// The counts changed.
function ntPaintSwitch() {
  const el = document.getElementById('ntSwitch');
  if (el.innerHTML && !ntTouring) el.innerHTML = _ntSwitchHTML();
}
// Games: drawn again when they change.
function ntPaintGames() {
  if (ntMode !== 'games' || ntTouring || !(getCurrentUser() || waitingGames().length)) return;
  const root = document.getElementById('ntRoot');
  root.innerHTML = waitingListHTML()
    || emptyStateHTML('📡', t('No games to upload'), t('Games saved with no connection show here until they upload.'));
  layoutGameCardMeta(root);
}
// ← / → Received / Sent (shared.js); not during the tour's demo.
const pageArrow = dir => !ntTouring && segArrow(document.querySelector('#ntSwitch .seg'), dir);
let ntInvites = [];   // [{ id, created_at, inviter, name, pid, games: [g, newest first], seats: { gameId: [seat] } }]
let ntTours = [];     // tournament invitations: [{ id, created_at, who, name, tour: { id, name } }], on top
let ntMore = false;   // more invitations after these

// Each load has its number: one overtaken by a newer (signing in and the
// switch at once) is dropped, so an invitation is never listed twice.
let ntLoadNo = 0;
let ntOpened = false;   // the first list has been drawn

async function ntLoad() {
  if (ntTouring) return;   // the tour's demo stays; it loads at the end
  const no = ++ntLoadNo;
  const root = document.getElementById('ntRoot');
  root.classList.remove('spinner');
  const me = getCurrentUser();
  if (!me && ntMode === 'games' && waitingGames().length) return ntPaintGames();
  if (!me) {
    document.getElementById('ntSwitch').innerHTML = '';
    root.innerHTML = emptyStateHTML('🔔', t('Notifications'), t('Sign in to see your invitations.'),
      `<button class="btn btn-primary btn-sm" type="button" onclick="goToSignIn()">${t('Sign in')}</button>`);
    return;
  }
  document.getElementById('ntSwitch').innerHTML = _ntSwitchHTML();
  document.dispatchEvent(new Event('datashown'));   // the offline tag's words (offline.js)
  if (ntMode === 'games') { ntOpened = true; return ntPaintGames(); }
  ntInvites = [];
  // No connection: the list as last seen, only to look at (ntRender).
  const key = `nt:${me.id}:${ntMode}`, off = workingOffline(), kept = off && (await keptData(key))?.value;
  const [ok, tours] = off ? [!!kept, kept?.tours] : await Promise.all([ntLoadPage(no), ntLoadTours()]);
  if (no !== ntLoadNo) return;   // a newer load draws the list
  if (kept) { ntInvites = kept.invites; ntMore = false; }
  else if (OFFLINE_ON && ok && tours) {
    idbSet(KEPT_DATA_PREFIX + key, JSON.stringify({ invites: ntInvites, tours }));
    dataFetched(key);
  }
  // Nothing received (or it can't load), and a game to upload: that one, on opening.
  if (ntMode === 'received' && !ntOpened && waitingNotifCount() && !(ok && tours && ntInvites.length + tours.length)) return setNtMode('games');
  if (!ok || !tours) { root.innerHTML = loadErrorHTML(t('Could not load your notifications.')); return; }
  ntTours = tours;
  if (!ntInvites.length && !ntTours.length) {
    ntOpened = true;
    root.innerHTML = ntMode === 'sent'
      ? emptyStateHTML('📤', t('No invitations waiting'), t('Those you send, from a game\'s page, an upload or a tournament, show here until they\'re answered.'))
      : emptyStateHTML('📥', t('No notifications'), t('When someone names you in a game or invites you to a tournament, the invitation shows up here.'));
    return;
  }
  ntOpened = true;
  ntRender();
}

// The next invitations, with their games (the shown ones' seats only) and who
// invited; false if they couldn't load. Added only if load `no` is still the latest.
async function ntLoadPage(no = ntLoadNo) {
  const me = getCurrentUser();
  const { data: invites, error } = await db.from('pending_invites')
    .select('id, created_at, invited_by, invited_user, pending_player_id, pending_players(name)')
    .eq(ntMode === 'sent' ? 'invited_by' : 'invited_user', me.id).order('created_at', { ascending: false })
    .range(ntInvites.length, ntInvites.length + NT_PAGE);   // one more: is there a next page?
  if (error) { console.warn('notifications:', error); return false; }
  ntMore = invites.length > NT_PAGE;
  const page = invites.slice(0, NT_PAGE);
  if (!page.length) return true;
  const mine = await _fetchInChunks(page.map(i => i.pending_player_id), ch => db.from('game_players').select('game_id, pending_player_id').in('pending_player_id', ch));
  const [games, people] = await Promise.all([
    _fetchInChunks([...new Set(mine.map(s => s.game_id))], ch => db.from('games').select('*').in('id', ch)),
    // The other side: who invited you, or whom you invited.
    _fetchInChunks([...new Set(page.map(i => ntMode === 'sent' ? i.invited_user : i.invited_by))], ch => db.from('profiles').select('id, nickname').in('id', ch)),
  ]);
  const nick = Object.fromEntries(people.map(p => [p.id, p.nickname]));
  const added = page.map(i => {
    const ids = new Set(mine.filter(s => s.pending_player_id === i.pending_player_id).map(s => s.game_id));
    return {
      id: i.id, created_at: i.created_at, inviter: nick[ntMode === 'sent' ? i.invited_user : i.invited_by] || t('A player'), name: i.pending_players?.name || '', pid: i.pending_player_id,
      games: games.filter(g => ids.has(g.id)).sort((a, b) => Date.parse(b.played_at || b.created_at) - Date.parse(a.played_at || a.created_at)),
      seats: {},
    };
  });
  await ntLoadSeats(added.flatMap(i => i.games.slice(0, NT_SHOWN).map(g => [i, g.id])));
  if (no === ntLoadNo) ntInvites.push(...added);
  return true;
}

// The tournament invitations (to you, or yours still waiting): their
// tournament, the name, the other side. Few at a time: all of them. null if
// they couldn't load.
async function ntLoadTours() {
  const me = getCurrentUser();
  const { data, error } = await db.from('tournament_invites')
    .select('id, created_at, invited_by, invited_user, tournament_players(name, tournaments!tournament_players_tournament_id_fkey(id, name))')
    .eq(ntMode === 'sent' ? 'invited_by' : 'invited_user', me.id).order('created_at', { ascending: false });
  if (error) { console.warn('tournament notifications:', error); return null; }
  const ids = [...new Set((data || []).map(i => ntMode === 'sent' ? i.invited_user : i.invited_by))];
  const people = ids.length ? (await db.from('profiles').select('id, nickname').in('id', ids)).data || [] : [];
  const nick = Object.fromEntries(people.map(p => [p.id, p.nickname]));
  return (data || []).map(i => ({
    id: i.id, created_at: i.created_at, who: nick[ntMode === 'sent' ? i.invited_user : i.invited_by] || t('A player'),
    name: i.tournament_players?.name || '', tour: i.tournament_players?.tournaments || {},
  }));
}

function ntTourCardHTML(i) {
  const tour = `<a class="nt-tour-link" href="tournaments.html?t=${i.tour.id}">${_esc(i.tour.name || '')}</a>`;
  return `
    <section class="nt-card" id="ntt-${i.id}">
      <div class="nt-head">
        <p class="nt-title">🏟️ ${ntMode === 'sent'
          ? t('You invited {who} to {tournament}', { who: `<strong>${_esc(i.who)}</strong>`, tournament: tour })
          : t('{who} invites you to {tournament}', { who: `<strong>${_esc(i.who)}</strong>`, tournament: tour })}
          <span class="nt-as">${t('as {name}', { name: `<span class="chip-pending">⏳ ${_esc(i.name)}</span>` })}</span></p>
        <p class="nt-when">${fmtDateShort(i.created_at)}</p>
      </div>
      <p class="modal-hint nt-error hidden"></p>
      <div class="nt-actions">${ntMode === 'sent'
        ? `<span class="nt-waiting">⏳ ${t('Waiting for an answer')}</span><button class="btn btn-ghost btn-sm" type="button" onclick="ntTourAnswer('${i.id}', 'cancel_tournament_invite')">${t('Cancel')}</button>`
        : `<button class="btn btn-ghost btn-sm" type="button" onclick="ntTourDecline('${i.id}')">${t('Decline')}</button>
        <button class="btn btn-primary btn-sm" type="button" onclick="ntTourAnswer('${i.id}', 'accept_tournament_invite')">${t('Accept')}</button>`}
      </div>
    </section>`;
}

function ntTourDecline(id) {
  const i = ntTours.find(x => x.id === id);
  openConfirmSheet({
    id: 'ntDeclineSheet',
    title: t('Decline the invitation?'),
    bodyHTML: `<p class="modal-hint">${t('Nobody can invite you to {name} again. You can still claim it yourself with the tournament\'s Sign-up QR.', { name: _esc(i?.name || '') })}</p>`,
    confirmLabel: t('Decline'),
    danger: true,
    onConfirm: () => ntTourAnswer(id, 'decline_tournament_invite'),
  });
}

async function ntTourAnswer(id, fn) {
  const card = document.getElementById(`ntt-${id}`);
  card?.querySelectorAll('button').forEach(b => { b.disabled = true; });
  const { error } = await db.rpc(fn, { target: id });
  if (error) {
    const msg = card?.querySelector('.nt-error');
    if (msg) { msg.textContent = ntError(error); msg.classList.remove('hidden'); }
    card?.querySelectorAll('button').forEach(b => { b.disabled = false; });
    if (/no_invite|name_claimed/.test(error.message || '')) await ntLoad();
    return;
  }
  await Promise.all([ntLoad(), refreshNotificationCount()]);
}

// Every seat of these games ([invitation, game id] pairs), for their cards.
async function ntLoadSeats(pairs) {
  const ids = [...new Set(pairs.map(([, id]) => id))];
  const seats = await _fetchInChunks(ids, ch => db.from('game_players').select('*').in('game_id', ch));
  for (const [i, id] of pairs) i.seats[id] = sortGamePlayers(seats.filter(s => s.game_id === id));
}

function ntCardHTML(i) {
  return `
    <section class="nt-card" id="nt-${i.id}">
      <div class="nt-head">
        <p class="nt-title">${ntMode === 'sent'
          ? t('You invited {who} to {n}', { who: `<strong>${_esc(i.inviter)}</strong>`, n: tn(i.games.length, '{n} game', '{n} games') })
          : t('{who} says you played {n}', { who: `<strong>${_esc(i.inviter)}</strong>`, n: tn(i.games.length, '{n} game', '{n} games') })}
          <span class="nt-as">${t('as {name}', { name: `<span class="chip-pending">⏳ ${_esc(i.name)}</span>` })}</span></p>
        <p class="nt-when">${fmtDateShort(i.created_at)}</p>
      </div>
      <div class="nt-games"></div>
      <p class="modal-hint nt-error hidden"></p>
      <div class="nt-actions">${ntMode === 'sent'
        ? `<span class="nt-waiting">⏳ ${t('Waiting for an answer')}</span><button class="btn btn-ghost btn-sm" type="button" onclick="ntCancel('${i.id}')">${t('Cancel')}</button>`
        : `<button class="btn btn-ghost btn-sm" type="button" onclick="ntDecline('${i.id}')">${i.games.length > 1 ? t('Decline all') : t('Decline')}</button>
        <button class="btn btn-primary btn-sm" type="button" onclick="ntAccept('${i.id}')">${i.games.length > 1 ? t('Accept all') : t('Accept')}</button>`}
      </div>
    </section>`;
}

// An invitation's game cards (game-card.js): your seat as the pending name,
// each to the game's page (a tap outside its buttons); the first NT_SHOWN, or
// all. With more than one game, each has its own Accept and Decline.
function ntFillGames(i, all = false) {
  const box = document.querySelector(`#nt-${i.id} .nt-games`);
  if (!box) return;
  box.innerHTML = '';
  for (const g of all ? i.games : i.games.slice(0, NT_SHOWN)) {
    const gp = (i.seats[g.id] || []).map(s => s.pending_player_id === i.pid ? { ...s, pending: { name: i.name } } : s);
    const seat = gp.find(s => s.pending_player_id === i.pid);
    const actions = ntMode === 'received' && i.games.length > 1 && seat ? `<div class="nt-game-actions">
        <button class="btn btn-ghost btn-sm" type="button" onclick="ntDeclineGame('${i.id}', '${g.id}', '${seat.id}')">${t('Decline')}</button>
        <button class="btn btn-ghost btn-sm nt-accept-one" type="button" onclick="ntAnswerGame('${i.id}', '${g.id}', '${seat.id}', 'accept_invite_seat')">${t('Accept')}</button>
      </div>` : '';
    // Purple is you: your pending seat (Received), or your own seat (Sent).
    const me = getCurrentUser()?.id;
    const card = buildGameCard(g, gp, { isSelf: p => ntMode === 'sent' ? !!me && p.user_id === me : p.pending_player_id === i.pid, layout: 'rows', actions });
    card.classList.add('nt-game');
    card.addEventListener('click', e => { if (!e.target.closest('button, a')) location.href = `claim.html?game=${g.id}`; });
    box.append(card);
  }
  if (!all && i.games.length > NT_SHOWN) {
    box.insertAdjacentHTML('beforeend', `<button class="btn-load-more nt-show-all" type="button" onclick="ntShowAll('${i.id}', this)">${t('Show all {n} games', { n: i.games.length })}</button>`);
  }
  layoutGameCardMeta(box);   // the details on as many lines as they need, as in the game log
}

async function ntShowAll(id, btn) {
  const i = ntInvites.find(x => x.id === id);
  if (!i) return;
  btn.disabled = true;
  await ntLoadSeats(i.games.filter(g => !i.seats[g.id]).map(g => [i, g.id]));
  ntFillGames(i, true);
}

function ntRender() {
  const root = document.getElementById('ntRoot');
  root.innerHTML = ntTours.map(ntTourCardHTML).join('') + ntInvites.map(ntCardHTML).join('');
  for (const i of ntInvites) ntFillGames(i);
  if (ntMore) appendLoadMore(root, async () => { if (await ntLoadPage()) ntRender(); });
  _ntSyncOffline();
}
// With no connection nothing can be answered, nor more of it loaded.
function _ntSyncOffline() {
  if (workingOffline() && !ntTouring) document.querySelectorAll('#ntRoot :is(.nt-actions, .nt-game-actions) button, #ntRoot .btn-load-more').forEach(b => { b.disabled = true; });
}
window.addEventListener('offline', _ntSyncOffline);
window.addEventListener('online', () => { if (OFFLINE_ON && ntMode !== 'games') ntLoad(); });

// One game of an invitation: Decline asks first (no invitation to it again).
function ntDeclineGame(id, gameId, seatId) {
  const i = ntInvites.find(x => x.id === id);
  openConfirmSheet({
    id: 'ntDeclineSheet',
    title: t('Decline this game?'),
    bodyHTML: `<p class="modal-hint">${t('{who} won\'t be able to invite you to this game again. You can still claim it yourself with its QR code.', { who: _esc(i?.inviter || '') })}</p>`,
    confirmLabel: t('Decline'),
    danger: true,
    onConfirm: () => ntAnswerGame(id, gameId, seatId, 'decline_invite_seat'),
  });
}

// One game answered: it leaves the invitation (the whole card once none is left).
async function ntAnswerGame(id, gameId, seatId, fn) {
  const i = ntInvites.find(x => x.id === id);
  const card = document.getElementById(`nt-${id}`);
  card?.querySelectorAll('button').forEach(b => { b.disabled = true; });
  const { error } = await db.rpc(fn, { target: id, seat_id: seatId });
  if (error) {
    const msg = card?.querySelector('.nt-error');
    if (msg) { msg.textContent = ntError(error); msg.classList.remove('hidden'); }
    card?.querySelectorAll('button').forEach(b => { b.disabled = false; });
    if (/no_invite|seat_changed/.test(error.message || '')) await ntLoad();
    return;
  }
  i.games = i.games.filter(g => g.id !== gameId);
  if (!i.games.length) { ntInvites = ntInvites.filter(x => x.id !== id); card?.remove(); }
  else if (card) {
    const all = !card.querySelector('.nt-show-all');
    card.outerHTML = ntCardHTML(i);
    await ntLoadSeats(i.games.filter(g => !i.seats[g.id]).slice(0, all ? undefined : NT_SHOWN).map(g => [i, g.id]));
    ntFillGames(i, all);
  }
  if (!ntInvites.length && !ntTours.length) await ntLoad();
  refreshNotificationCount();
}

// Sent: withdraw it (gone from their notifications; a game page's seat is free again).
async function ntCancel(id) {
  await ntAnswer(id, 'cancel_invite');
}

async function ntAccept(id) {
  await ntAnswer(id, 'accept_invite');
}

function ntDecline(id) {
  const i = ntInvites.find(x => x.id === id);
  openConfirmSheet({
    id: 'ntDeclineSheet',
    title: t('Decline the invitation?'),
    bodyHTML: `<p class="modal-hint">${t('{who} won\'t be able to invite you to these games again. You can still claim them yourself with their QR code.', { who: _esc(i?.inviter || '') })}</p>`,
    confirmLabel: t('Decline'),
    danger: true,
    onConfirm: () => ntAnswer(id, 'decline_invite'),
  });
}

async function ntAnswer(id, fn) {
  const card = document.getElementById(`nt-${id}`);
  card?.querySelectorAll('button').forEach(b => { b.disabled = true; });
  const { error } = await db.rpc(fn, { target: id });
  if (error) {
    const msg = card?.querySelector('.nt-error');
    if (msg) { msg.textContent = ntError(error); msg.classList.remove('hidden'); }
    card?.querySelectorAll('button').forEach(b => { b.disabled = false; });
    if (/no_invite|not_your_invite/.test(error.message || '')) await ntLoad();
    return;
  }
  await Promise.all([ntLoad(), refreshNotificationCount()]);
}

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around (ⓘ in the intro, or notifications.html?tour): a demo
// invitation to a tournament and one to two games, Received then Sent, signed
// in or not (tour.js). Their buttons do nothing (the list is inert); the
// real list loads again at the end.
let ntTouring = false;

function startNotificationsTour() {
  if (ntTouring) return;
  ntTouring = true;
  ntLoadNo++;   // a load on its way is dropped
  const realMode = ntMode;
  const root = document.getElementById('ntRoot');
  const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
  const seat = (g, i, character, extra = {}) => ({ id: `tour-${g}-${i}`, game_id: `tour-${g}`, position: i, character, is_winner: false, user_id: null, nickname: null, ...extra });
  const game = (n, h, turns, minutes) => ({ id: `tour-${n}`, played_at: ago(h), time_unknown: false, duration_minutes: minutes, num_turns: turns,
    location: t('Forbidden Mountain'), rules: null, variant: null, source: null });
  const show = mode => () => {
    ntMode = mode;
    document.getElementById('ntSwitch').innerHTML = _ntSwitchHTML();
    ntMore = false;
    ntTours = [{ id: 'tour-t', created_at: ago(5), who: 'Ada', name: 'Sam', tour: { id: '', name: t('Forbidden Mountain Cup') } }];
    ntInvites = [{
      id: 'tour-g', created_at: ago(26), inviter: 'Ada', name: 'Sam', pid: 'tour-p',
      games: [game(1, 28, 9, 52), game(2, 75, 11, 64)],
      seats: {
        'tour-1': [seat(1, 0, 'Maleficent', { user_id: 'tour-ada', nickname: 'Ada', is_winner: true }), seat(1, 1, 'Ursula', { pending_player_id: 'tour-p' }), seat(1, 2, 'Jafar')],
        'tour-2': [seat(2, 0, 'Hades', { pending_player_id: 'tour-p', is_winner: true }), seat(2, 1, 'Maleficent', { user_id: 'tour-ada', nickname: 'Ada' })],
      },
    }];
    root.classList.remove('spinner');
    root.removeAttribute('data-i18n');   // its "Loading…" not translated over the demo (lang.js)
    ntRender();
    root.inert = true;
  };
  // Games: one waiting, made up.
  const games = () => {
    show('games')();
    root.innerHTML = waitingListHTML([{ id: '', game: game(3, 1, 8, 47), seats: [seat(3, 0, 'Ursula', { user_id: 'tour-me', nickname: 'Sam' }), seat(3, 1, 'Jafar', { is_winner: true })] }], []);
    layoutGameCardMeta(root);
  };
  startTour([
    { el: '#ntSwitch', prep: show('received'), text: t('Signed in, your invitations: <b>Received</b>, for you to answer, and <b>Sent</b>, yours still waiting for an answer.') },
    { el: '#ntt-tour-t .nt-head', prep: show('received'), text: t('An organizer invites you to a <b>tournament</b>, as one of its names. These stay on top.') },
    { el: '#ntt-tour-t .nt-actions', prep: show('received'), text: t('<b>Accept</b> and the name is yours, its games on your page. <b>Decline</b> and nobody can invite you to it again: the tournament\'s Sign-up QR still works.') },
    { el: ['#nt-tour-g .nt-head', '#nt-tour-g .nt-game'], prep: show('received'), text: t('Someone says you <b>played</b> some games, as one of their names: here they are, your seat in purple. A game opens its page.') },
    { el: '#nt-tour-g .nt-game-actions', prep: show('received'), text: t('With more than one game, each has its own <b>Accept</b> and <b>Decline</b>: say no to a game that wasn\'t yours.') },
    { el: '#nt-tour-g > .nt-actions', prep: show('received'), text: t('<b>Accept all</b> puts them on your page and in your stats. <b>Decline all</b>: nobody can invite you to them again, but you can still claim one with its QR code.') },
    { el: ['#ntSwitch', '#ntt-tour-t .nt-actions'], prep: show('sent'), text: t('In <b>Sent</b>, those you made from a game\'s page, an upload or a tournament, until they\'re answered: <b>Cancel</b> withdraws one.') },
    ...(IS_BETA ? [{ el: ['#ntSwitch', '#ntWaiting'], prep: games, text: t('In <b>Offline</b>, the games saved with no connection: they wait on this phone and upload by themselves once you\'re back online.') }] : []),
  ], { id: 'notifications', onEnd: () => {
    ntTouring = false;
    ntMode = realMode;
    root.inert = false;
    ntTours = []; ntInvites = [];
    root.innerHTML = '';
    ntLoad();
  } });
}

(async () => {
  const asked = new URLSearchParams(location.search);
  if (IS_BETA && asked.has('games')) ntMode = 'games';
  if (asked.has('received')) ntMode = 'received';   // from a notification
  const ask = () => { if (!asked.has('tour') && !ntTouring) askPush(); };   // push.js
  await initAuth(() => { ntLoad(); ask(); });
  ntLoad();
  ask();
  if (new URLSearchParams(location.search).has('tour')) startNotificationsTour();
})();
