// ── TOURNAMENTS (beta) ────────────────────────────────────────────────────────
// tournaments.html. Without a parameter: every tournament.
// ?new: the New Tournament form. ?t=<id>: one tournament, with its settings,
// its players by name and, once started, the current stage's tables.
//
// The organizers (whoever created it, and whoever joined with the organizers'
// QR code, all alike) type the players' names (New Tournament, Edit tournament
// until the first game starts). A signed-in player claims their name with
// That's me (and with it every seat of theirs in the tournament's games), at
// any time. Start draws stage 1's tables and villains, each next stage's are
// drawn with it. The form (New and Edit tournament) is tournament-form.js; the
// rules (pairing, scoring, villain draw, the knockout's bracket) live in
// tournament-rules.js; the database (DiVilytics-Sync, the tournaments
// migration) keeps the facts, checks every write and answers with the codes in
// TN_ERRORS. While a tournament is open and not finished, the page reloads it
// every few seconds, so names, claims and tables show up as they change.
//
// Also on this page: tournament-draw.js (Edit draw), tournament-standings.js
// (the Players | Tables | Standings switch, standings, bracket) and
// tournament-tour.js (Show me around), loaded before this file.

let tnChars    = [];
// Each villain's pace, for Same pace (tournament-rules.js).
const _tnPaceOf = () => Object.fromEntries(tnChars.map(c => [c.name, c.pace || null]));
let tnBoxInfo  = {};
let tnList     = null;        // the list view's tournaments
let tnTour     = null;        // the open tournament (a tournaments row)
let tnPlayers  = [];          // its players (tournament_players rows)
let tnTables   = [];          // its tables, each with .seats in play order
let tnOrganizers = [];        // its organizers' user ids, the longest-standing first
let tnProfiles = new Map();   // user id → profile (organizers, claimed names, recorders)
const TN_POLL_MS  = 8000;
let   tnPollTimer = null;
let   tnSnapshot  = '';       // the data last drawn: a reload redraws only on a change

// ── INIT ──────────────────────────────────────────────────────────────────────

async function init() {
  const params = new URLSearchParams(location.search);
  // A ?tour link's Show me around, once the page is there: on the list, New Tournament or a tournament.
  const tour = params.has('tour');
  if (tour) {
    params.delete('tour');
    history.replaceState(null, '', location.pathname + (params.size ? `?${params}`.replace('new=', 'new') : ''));
  }
  _tnSyncIntro();
  const shown = async loading => { await loading; if (tour) startTournamentTour(); };
  if (params.has('new')) document.getElementById('tnTitle').textContent = t('New Tournament');
  await initAuth(() => _tnAuthChanged());
  [tnChars, tnBoxInfo] = await Promise.all([loadCharacters(), loadBoxInfo()]);
  tournamentSetPaces(_tnPaceOf());   // Wins by pace (tournament-rules.js)
  if (params.has('new')) return shown(tnOpenForm(null));
  if (params.get('b')) { _tnSetBack(); return shown(ctLoad(params.get('b'))); }   // the community's (tournament-community.js)
  const id = params.get('t');
  if (id) {
    // A link with the claim code (the QR code), or the organizers' code (their
    // QR code): kept on this phone, out of the address.
    const url = new URL(location.href);
    if (params.get('c')) { _tnSaveCode(id, params.get('c')); url.searchParams.delete('c'); }
    if (params.get('o')) { _tnSaveInvite(id, params.get('o')); url.searchParams.delete('o'); }
    history.replaceState(null, '', url);
    _tnSetBack();
    return shown(tnLoad(id));
  }
  shown(tnLoadList());
}

// The ← link (ui.js): a tournament up to the list. New Tournament, an entry of
// the menu, has none, nor Edit tournament: Cancel.
function _tnSetBack() {
  setBackLink('tnBack', { parent: { href: 'tournaments.html', label: t('Tournaments'), is: (u, f) => f === 'tournaments.html' && !u.searchParams.has('t') && !u.searchParams.has('new') && !u.searchParams.has('b') } });
}

// Back to a tournament, from a table's game or another page (the browser's
// back can show it as it was): reloaded quietly.
window.addEventListener('pageshow', e => {
  if (tnTouring) return;
  if (e.persisted && tnTour && !_tnFormOpen()) tnLoad(tnTour.id, { quiet: true });
  else if (e.persisted && tnList) tnLoadList();
});

function _tnAuthChanged() {
  if (tnTouring) return;   // the tour's demo stays as it is
  if (!_tnFormOpen() && tnTour) tnRenderTournament();
  if (_tnFormOpen() && tnPool) tnPool.loadOwnedBoxes().then(() => tnPool.updatePaceUI());
  if (_tnFormOpen()) { _tnRenderFormPlayers(); _tnSyncSignInNote(); }   // 👤 on, the sign-in line gone
}

// ── SHARED BITS ───────────────────────────────────────────────────────────────

// The claim code: names are claimed only with it, as a game is only from its
// QR code. It comes with the tournament's link or QR code (?c=), kept on this
// phone; the organizers and whoever claimed a name can read it (and so share
// it), the others only have it from a link.
const _tnCodeKey = id => `divilytics_tn_code_${id}${STORAGE_SCOPE}`;
function _tnSaveCode(id, code) { try { localStorage.setItem(_tnCodeKey(id), code); } catch (_) {} }
function _tnCode() {
  if (!tnTour) return null;
  if (tnTouring) return _tnTourRole === 'viewer' ? null : 'tour';
  try { return localStorage.getItem(_tnCodeKey(tnTour.id)); } catch (_) { return null; }
}
// Signing in from here: the code rides along in the return address, so it
// comes back even if sign-in ends in another browser.
onBeforeSignIn(() => {
  const code = _tnCode(), invite = _tnInvite();
  if (!code && !invite) return;
  const url = new URL(location.href);
  if (code)   url.searchParams.set('c', code);
  if (invite) url.searchParams.set('o', invite);
  history.replaceState(null, '', url);
});

// The organizers: whoever created the tournament and whoever joined with the
// organizers' code (their QR code, which only organizers can read and share).
// They are all alike: each can do everything, add organizers and remove any
// of them, themselves included, as long as one is left.
// With no connection a tournament is only looked at: nobody organizes, claims,
// joins or starts a table (its phones must agree). A game this phone already
// has goes on. The tour's demo is as ever.
const _tnViewOnly = () => workingOffline() && !tnTouring;
const _tnIsOrg = user => !!user && !_tnViewOnly() && tnOrganizers.includes(user.id);
for (const e of ['online', 'offline']) window.addEventListener(e, () => {
  if (_tnFormOpen()) _tnSyncOffline();
  else if (tnTour && !tnTouring) { tnRenderTournament(); if (!isOffline()) tnLoad(tnTour.id, { quiet: true }); }
});

// The organizers' code from their QR code: an invitation, kept on this phone
// until it's used (Become an organizer) or you already are one.
const _tnInviteKey = id => `divilytics_tn_org_${id}${STORAGE_SCOPE}`;
function _tnSaveInvite(id, code) { try { localStorage.setItem(_tnInviteKey(id), code); } catch (_) {} }
function _tnInvite() {
  if (!tnTour) return null;
  try { return localStorage.getItem(_tnInviteKey(tnTour.id)); } catch (_) { return null; }
}
function _tnDropInvite() { try { localStorage.removeItem(_tnInviteKey(tnTour.id)); } catch (_) {} }

async function _tnFetchCode() {
  const user = getCurrentUser();
  if (_tnCode() || !user || (!_tnIsOrg(user) && !tnPlayers.some(p => p.user_id === user.id))) return;
  const { data } = await db.from('tournament_claim_codes').select('code').eq('tournament_id', tnTour.id).maybeSingle();
  if (data?.code) _tnSaveCode(tnTour.id, data.code);
}


// A player's name as shown everywhere: the nickname of whoever claimed it,
// else the name an organizer typed.
function tnPlayerName(p) {
  if (!p) return '';
  return (p.user_id && tnProfiles.get(p.user_id)?.nickname) || p.name;
}

// By the name shown ("Player 2" before "Player 10").
// A player's name, linked to their profile once claimed (as the standings).
function tnPlayerNameHTML(p) {
  const prof = p?.user_id ? tnProfiles.get(p.user_id) : null;
  return prof ? `<a class="tn-name-link" href="players.html?nick=${encodeURIComponent(prof.nickname)}">${_esc(tnPlayerName(p))}</a>` : _esc(tnPlayerName(p));
}
const _tnByName = (a, b) => tnPlayerName(a).localeCompare(tnPlayerName(b), LOCALE, { numeric: true, sensitivity: 'base' });

// Every list of the players: the claimed names first, then the others, each
// block alphabetical (the standings too, among equal places).
function _tnSortPlayers() {
  tnPlayers.sort((a, b) => (!a.user_id - !b.user_id) || _tnByName(a, b));
}

async function _tnLoadProfiles(ids) {
  const want = [...new Set(ids.filter(id => id && !tnProfiles.has(id)))];
  if (!want.length) return;
  const { data } = await db.from('profiles').select('id, nickname, avatar_url, default_avatar').in('id', want);
  for (const p of data || []) tnProfiles.set(p.id, p);
}



// A failed action: a banner on top of the page, as on the game page.
function _tnShowError(msg) {
  const root = document.getElementById('tnRoot');
  root.querySelector(':scope > .err')?.remove();
  const el = document.createElement('div');
  el.className = 'err';
  root.prepend(el);
  showError(el, msg);
}

// ── INVITATIONS ───────────────────────────────────────────────────────────────
// An organizer invites someone on DiVilytics to an unclaimed name (Players
// view: Invite, a player search); they answer from their notifications
// (notifications.js): Accept takes the name, Decline keeps them from being
// invited to it again. While it waits the row says so, with Withdraw.
let tnInvites = new Map();   // player id → { id, invited_user }: the open ones (an organizer's view)
async function _tnLoadInvites() {
  tnInvites = new Map();
  if (!_tnIsOrg(getCurrentUser()) || !tnPlayers.length || tnTouring) return;
  const { data } = await db.from('tournament_invites').select('id, player_id, invited_user').in('player_id', tnPlayers.map(p => p.id));
  for (const i of data || []) tnInvites.set(i.player_id, i);
}

const TN_INVITE_ERRORS = {
  already_in_tournament: 'They already have a name in this tournament.',
  declined:              'They declined this name: they can still claim it themselves with the Sign-up QR.',
  name_claimed:          'Someone just claimed this name.',
  invite_self:           'To take this name yourself, tap That\'s me.',
  no_invite:             'This invitation was already answered or withdrawn.',
};
const _tnInviteError = e => TN_INVITE_ERRORS[e?.message] ? t(TN_INVITE_ERRORS[e.message]) : _tnErrorMsg(e);

let _tnInvitePlayer = null;
function tnOpenInvite(playerId) {
  const p = tnPlayers.find(x => x.id === playerId);
  if (!p) return;
  _tnInvitePlayer = p;
  document.getElementById('tnInviteTitle').textContent = t('Invite to {name}', { name: p.name });
  const input = document.getElementById('tnInviteInput');
  input.value = '';
  document.getElementById('tnInviteError').classList.add('hidden');
  _tnAttachInviteSearch();
  openOverlay('tnInviteOverlay');
  setTimeout(() => input.focus(), 50);
}

function _tnAttachInviteSearch() {
  const input = document.getElementById('tnInviteInput');
  if (input.dataset.wired) return;
  input.dataset.wired = '1';
  attachSearchBox({
    inputId:    'tnInviteInput',
    dropdownId: 'tnInviteDropdown',
    debounceMs: 200,
    fetchOptions: async q => {
      const { data } = await db.from('profiles').select('id, nickname, avatar_url, default_avatar')
        .ilike('nickname', `${q}%`).not('nickname', 'is', null).limit(10);
      // Not you, nor anyone who already has a name in it.
      const taken = new Set(tnPlayers.map(p => p.user_id).filter(Boolean).concat(getCurrentUser()?.id));
      return (data || []).filter(p => !taken.has(p.id)).slice(0, 8);
    },
    renderOption: p => `
      <div class="cs-option" data-id="${p.id}">
        ${playerAvatarHTML(resolveAvatar(p))}
        <span>${_esc(p.nickname)}</span>
      </div>`,
    onSelect: opt => tnInvite(opt.dataset.id),
  });
}

async function tnInvite(userId) {
  if (!_tnInvitePlayer) return;
  const { error } = await db.rpc('invite_tournament_player', { target_player: _tnInvitePlayer.id, invitee: userId });
  if (error) {
    const err = document.getElementById('tnInviteError');
    err.textContent = _tnInviteError(error);
    err.classList.remove('hidden');
    return;
  }
  closeOverlay('tnInviteOverlay');
  await tnLoad(tnTour.id);
}

async function tnCancelInvite(inviteId) {
  const { error } = await db.rpc('cancel_tournament_invite', { target: inviteId });
  if (error) _tnShowError(_tnInviteError(error));
  await tnLoad(tnTour.id);
}

// ── THE LIST ──────────────────────────────────────────────────────────────────

// The list: as kept on the device the last time (keptData, db.js; yours on top
// by who you are), drawn at once and working; then fetched again, and drawn
// again only if it changed.
async function tnLoadList() {
  const root = document.getElementById('tnRoot');
  const key  = 'tn_list:';
  const [kept] = await Promise.all([keptData(key), ctLoadList()]);
  if (kept) _tnShowList(kept.value);
  let error = null;
  const fresh = await freshData(key, async () => {
    const res = await db.from('tournaments').select('*, tournament_tables(games(played_at)), tournament_players!tournament_players_tournament_id_fkey(count), tournament_organizers(user_id, added_at)').order('created_at', { ascending: false });
    if (res.error) { error = res.error; return null; }
    const list = res.data || [];
    for (const tour of list) tour.tournament_organizers?.sort((a, b) => a.added_at.localeCompare(b.added_at) || String(a.user_id).localeCompare(String(b.user_id)));
    const winners = await _tnListWinners(list.filter(tour => tour.finished_at));
    await _tnLoadProfiles([...list.flatMap(_tnCardOrganizers), ...[...winners.values()].flat().map(p => p.user_id)]);
    const ids = new Set([...list.flatMap(_tnCardOrganizers), ...[...winners.values()].flat().map(p => p.user_id)]);
    return {
      list,
      winners: [...winners].map(([id, ps]) => [id, ps.map(p => ({ name: p.name, user_id: p.user_id }))]),
      profiles: [...tnProfiles.values()].filter(p => ids.has(p.id)),
    };
  }, kept);
  if (fresh) return _tnShowList(fresh);
  if (kept) return;   // the same (or it couldn't load: the kept one stays)
  root.className = '';
  root.innerHTML = loadErrorHTML(t("Couldn't load the tournaments"), error);
}

// The list from its data (tnLoadList): each winner's name, and their nickname
// once claimed (their profile's link).
function _tnShowList(d) {
  if (tnTouring) return;   // the tour's demo list stays
  tnList    = d.list;
  for (const p of d.profiles) tnProfiles.set(p.id, p);
  tnWinners = new Map(d.winners.map(([id, ps]) => [id, ps.map(p => ({ name: tnPlayerName(p), nick: p.user_id ? tnProfiles.get(p.user_id)?.nickname || null : null }))]));
  document.getElementById('tnRoot').className = '';
  tnRenderList();
}

// The finished tournaments' winners (their standings' 1st, ties included):
// tournament id → [players]. Nothing for one that can't load.
let tnWinners = new Map();
async function _tnListWinners(finished) {
  const out = new Map();
  if (!finished.length) return out;
  try {
    const ids = finished.map(x => x.id);
    const [tables, players] = await Promise.all([
      _fetchInChunks(ids, chunk => db.from('tournament_tables')
        .select('*, tournament_seats(player_id, position, place, dropped, character)').in('tournament_id', chunk)),
      _fetchInChunks(ids, chunk => db.from('tournament_players').select('id, tournament_id, name, user_id, withdrawn_after, joined_stage').in('tournament_id', chunk)),
    ]);
    for (const tour of finished) {
      const tbs = tournamentMatches(tables.filter(r => r.tournament_id === tour.id).map(r => ({ ...r, seats: r.tournament_seats || [] })));
      const ps = players.filter(p => p.tournament_id === tour.id);
      const byId = new Map(ps.map(p => [p.id, p]));
      out.set(tour.id, tournamentStandings(tour, tbs, { players: ps }).filter(r => r.rank === 1).map(r => byId.get(r.player_id)).filter(Boolean));
    }
  } catch (_) {}
  return out;
}

// A listed tournament's organizers (from tournament_organizers), the longest-standing first.
const _tnCardOrganizers = tour => (tour.tournament_organizers || [])
  .slice().sort((a, b) => a.added_at.localeCompare(b.added_at)).map(o => o.user_id);
// Their nicknames as a card shows them: "Ikron and Norrell".
const _tnOrganizerNames = ids => new Intl.ListFormat(LOCALE, { type: 'conjunction' })
  .format(ids.map(id => tnProfiles.get(id)?.nickname).filter(Boolean));

// Every tournament, the last played first (by its last game's day; before any,
// the day it was created), the community's among them (ctList,
// tournament-community.js). Yours not over yet are in Play too (menu.js), where
// New Tournament is.
function tnRenderList() {
  const root = document.getElementById('tnRoot');
  const all  = [...tnList, ...ctList];
  if (!all.length) {
    root.innerHTML = emptyStateHTML('🏟️', t('No tournaments yet'), t('Add the players, and DiVilytics draws the tables and the villains of every stage.'),
      `<a class="btn btn-primary" href="tournaments.html?new">${t('+ New Tournament')}</a>`);
    return;
  }
  const last = tour => tournamentDays(tour.tournament_tables)?.[1] || _localDateTimeValue(new Date(tour.created_at)).slice(0, 10);
  const list = all.sort((a, b) => last(b).localeCompare(last(a)));
  root.innerHTML = `
    <div class="list-header"><div class="results-hint">${tn(list.length, '{n} tournament', '{n} tournaments')}</div></div>
    <div class="tn-list">${list.map(tour => tournamentCardHTML(tour, tour.card || { organizer: _tnOrganizerNames(_tnCardOrganizers(tour)), winners: tnWinners.get(tour.id) })).join('')}</div>`;
}


// ← / → a started tournament's Players / Tables / Standings (shared.js).
const pageArrow = dir => segArrow(document.querySelector('#tnRoot .tn-view-seg'), dir);

// ── ONE TOURNAMENT ────────────────────────────────────────────────────────────

// Loads the tournament and draws it; quiet (the reloads): no spinner, and a
// redraw only when something changed.
async function tnLoad(id, { quiet = false } = {}) {
  const root = document.getElementById('tnRoot');
  // Opening it: as kept on the device the last time (keptData, db.js), drawn
  // at once and working; then fetched as always, and drawn again only if it
  // changed, as a reload. Your view of it: its key has who you are.
  const key  = `tn:${id}:${getCurrentUser()?.id || ''}`;
  const kept = quiet ? null : await keptData(key);
  if (kept) _tnShow(kept.value);
  const loading = Promise.all([
    db.from('tournaments').select('*').eq('id', id).maybeSingle(),
    db.from('tournament_players').select('*').eq('tournament_id', id).order('joined_at'),
    db.from('tournament_tables').select('*, tournament_seats(*), games(played_at)').eq('tournament_id', id).order('stage').order('table_no'),
    db.from('tournament_organizers').select('user_id').eq('tournament_id', id).order('added_at'),
  ]);
  const [tourRes, playersRes, tablesRes, orgsRes] = await (quiet ? loading : whileDownloading(loading));
  const error = tourRes.error || playersRes.error || tablesRes.error || orgsRes.error;
  if ((quiet || kept) && error) { _tnSchedulePoll(); return; }
  root.className = '';
  // A malformed id (22P02: not a uuid) is a wrong link, like a missing tournament.
  if (error && error.code !== '22P02') { root.innerHTML = loadErrorHTML(t("Couldn't load the tournament"), error); return; }
  if (!tourRes.data) {
    if (quiet) { _tnSchedulePoll(); return; }
    tnTour = null;
    idbDeletePrefix(KEPT_DATA_PREFIX + key);
    root.innerHTML = emptyStateHTML('⚠️', t('Tournament not found'), t('This tournament may have been deleted, or the link is wrong.'),
      `<a class="btn btn-ghost btn-sm" href="tournaments.html">${t('All tournaments')}</a>`);
    return;
  }
  tnTour    = tourRes.data;
  tnPlayers = playersRes.data || [];
  tnTables  = tournamentMatches((tablesRes.data || []).map(tb => ({ ...tb, seats: (tb.tournament_seats || []).sort((a, b) => a.position - b.position) })));
  tnOrganizers = (orgsRes.data || []).map(o => o.user_id);
  await _tnLoadInvites();
  await _tnLoadProfiles([...tnOrganizers, ...tnPlayers.map(p => p.user_id), ...tnTables.map(tb => tb.recorder), ...[...tnInvites.values()].map(i => i.invited_user)]);
  if (_tnIsOrg(getCurrentUser())) _tnDropInvite();   // already one of them
  dataFetched(key);
  idbSet(KEPT_DATA_PREFIX + key, JSON.stringify({
    tour: tnTour, players: tnPlayers, tables: tnTables, organizers: tnOrganizers,
    invites: [...tnInvites.values()], profiles: [...tnProfiles.values()],
  }));
  _tnSortPlayers();
  await _tnFetchCode();
  _tnSchedulePoll();
  const snap = JSON.stringify([tnTour, tnPlayers, tnTables, tnOrganizers]);
  if ((quiet || kept) && snap === tnSnapshot) return;
  if (tnSnapshot) refreshMenuTours();   // it changed: started, over, renamed
  tnSnapshot = snap;
  if (!_tnFormOpen()) tnRenderTournament();
}

// A tournament as kept (tnLoad): drawn as a load would.
function _tnShow(d) {
  tnTour = d.tour; tnPlayers = d.players; tnTables = d.tables; tnOrganizers = d.organizers;
  tnInvites = new Map(d.invites.map(i => [i.player_id, i]));
  for (const p of d.profiles) tnProfiles.set(p.id, p);
  _tnSortPlayers();
  tnSnapshot = JSON.stringify([tnTour, tnPlayers, tnTables, tnOrganizers]);
  document.getElementById('tnRoot').className = '';
  if (!_tnFormOpen()) tnRenderTournament();
}

// The reloads: every few seconds while the page is visible and the tournament
// isn't finished, skipped while you type a name, a sheet is open or the
// settings are being edited; and at once when the page comes back into view.
function _tnSchedulePoll() {
  clearTimeout(tnPollTimer);
  if (!tnTour || tnTour.finished_at || tnTouring) return;
  tnPollTimer = setTimeout(() => {
    if (document.visibilityState === 'visible' && !_tnBusy()) tnLoad(tnTour.id, { quiet: true });
    else _tnSchedulePoll();
  }, TN_POLL_MS);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && tnTour && !tnTour.finished_at && !_tnBusy() && !tnTouring) tnLoad(tnTour.id, { quiet: true });
});

function _tnBusy() {
  const input = document.getElementById('tnAddName');
  // The draw being edited: saving, a row dragged, a villain menu open, a table added and still empty.
  const rows = document.getElementById('tnDrawRows');
  if (tnDrawSaving || tnDrawAnimating || rows?.querySelector('.dragging') || rows?.contains(document.activeElement)
      || (tnDraw && tnDraw.items.some((x, i, a) => 'head' in x && (!a[i + 1] || 'head' in a[i + 1])))) return true;
  return _tnFormOpen() || !!document.querySelector('.overlay.open')
    || (!!input && (input.value.trim() !== '' || document.activeElement === input));
}

function tnRenderTournament() {
  const root = document.getElementById('tnRoot');
  root.className = '';
  setVisible('tnTourBtn', true);   // away while its options are edited
  _tnSyncIntro();
  const user  = getCurrentUser();
  const isOrg = _tnIsOrg(user);
  const lobby = tnTour.current_stage === 0;
  const mine  = user ? tnPlayers.find(p => p.user_id === user.id) : null;

  // On top the tournament (name, date, organizer, status); under it, after a
  // gap, Options (folded until tapped: one per row), with ⓘ for Tournament options.
  const organizer = tn(tnOrganizers.length, 'Organizer: {names}', 'Organizers: {names}', { names: _esc(_tnOrganizerNames(tnOrganizers) || '-') });
  const ko = tournamentIsKnockout(tnTour);
  const options = _tnOptionsHTML();
  const nPlayers = tn(tnPlayers.length, '{n} player', '{n} players');
  const state = _tnState(mine);

  // The QR code's icon at the box's top right, as sharing is everywhere. An
  // organizer's: Sign-up QR (the tournament with its claim code, for
  // the players to claim their names), its sheet's switch going to the
  // organizers' (to become one). Everyone else's: Tournament QR, the page only.
  const qr = `
    <div class="tn-box-qr">
      ${isOrg ? qrBtnHTML('tnShareSignup()', t('Sign-up QR')) : qrBtnHTML('tnShare()', t('Tournament QR'))}
    </div>`;

  const ctx  = { user, isOrg, lobby, mine };
  const rows = tnPlayers.map((p, i) => _tnPlayerRowHTML(p, i, ctx)).join('');

  root.innerHTML = `
    <div class="claim-game-info tn-state ${state.cls}">
      <div class="tn-box-head"><div class="claim-date tn-box-name"><span class="tn-box-ico" aria-hidden="true">🏟️</span>${_esc(tnTour.name)}</div>${qr}</div>
      <div class="claim-meta">${fmtTournamentDate(tnTour, tnTables.flatMap(tournamentTableGames))}</div>
      <div class="claim-meta">${organizer}</div>
      <div class="claim-meta">${nPlayers}</div>
      ${state.html}
      <div class="claim-meta tn-options-title">
        <button class="tn-options-toggle" type="button" onclick="tnToggleOptions()" aria-expanded="${tnOptionsOpen}"><strong>${t('Options')}</strong> <span class="chevron${tnOptionsOpen ? ' open' : ''}">▼</span></button>
        <button class="tn-info" type="button" onclick="tnHelp()" title="${_esc(t('Tournament options'))}">ⓘ</button>
        ${isOrg ? `<button class="btn btn-ghost btn-sm tn-edit-opts" type="button" onclick="tnOpenForm(tnTour)">${t('Edit options')}</button>` : ''}
      </div>
      <div class="tn-options${tnOptionsOpen ? '' : ' hidden'}">${options}</div>
    </div>
    ${state.after}
    ${_tnInviteHTML(user, isOrg)}
    ${tnTour.finished_at ? '' : _tnYourGameHTML(mine)}
    ${lobby ? '' : _tnViewSegHTML()}
    ${lobby || tnView === 'players' ? `
      ${lobby ? `<div class="section-label">${t('Players')}</div>` : ''}
      ${tnPlayers.length ? `<div class="tn-player-rows">${rows}</div>` : `<p class="tn-hint">${t('No players yet.')}</p>`}
      ${isOrg && !lobby && !ko && tournamentMoreStages(tnTour)
        ? `<button class="add-row-btn tn-late-btn" type="button" onclick="tnAddLatePlayer()">${t('+ Add player')}</button>
           <p class="tn-hint">${t('A player added now plays from stage {n}, starting from 0 points.', { n: tnTour.current_stage + 1 })}</p>` : ''}
      ${!user && !_tnViewOnly() && _tnCode() && tnPlayers.some(p => !p.user_id)
        ? `<p class="tn-hint">${t('Sign in to claim your name.')} <button class="btn btn-ghost btn-sm" type="button" onclick="goToSignIn()">${t('Sign in')}</button></p>` : ''}
      ${_tnOrganizersHTML(user, isOrg)}`
      : tnView === 'standings' ? (ko ? _tnBracketHTML(mine) : _tnStandingsHTML(mine)) : _tnTablesHTML(mine)}
    ${isOrg ? `<div class="new-game-footer tn-bottom-row" id="tnLobbyActions">
      <button class="btn btn-danger" type="button" onclick="tnDelete()">${t('Delete tournament')}</button>
      ${lobby ? `<button class="btn btn-primary" type="button" onclick="tnStart()">${t('Start tournament')}</button>` : _tnNextStageHTML()}
    </div>` : ''}`;
  _tnDrawMount();
  _tnBottomLines();
  _tnDrawBracket();
  requestAnimationFrame(() => _tnDrawBracket());   // once the fonts and portraits are laid out
}

// The tournament's options, one per row, each with its name as the form calls
// it: a knockout's own, or the points format's.
function _tnOptionsHTML() {
  const opt = (label, value) => `<div class="claim-meta">${t(label)}: ${value}</div>`;
  const name = (rules, id, dflt) => t((rules[id] || rules[dflt]).name);
  const bestOf = tnTour.table_size === 2 ? opt('Games per match', name(TOURNAMENT_BEST_OF, tnTour.best_of, 1)) : '';
  const playOrder = opt('Play order', name(TOURNAMENT_PLAY_ORDERS, tnTour.play_order, 'random'));
  const villainMatch = (tournamentFixed(tnTour) ? '' : opt('Villains at a table', name(TOURNAMENT_VILLAIN_MATCHES, tnTour.villain_match, 'any')))
    + opt('Villain repeats', name(TOURNAMENT_VILLAIN_REPEATS, tnTour.villain_repeats, 'avoid'));
  // What the organizer set: the draw pool (its villains and copies) and, on the
  // beta, the game rules; with the points format, the points each place scores
  // (Custom: at every table size) and what a bye is worth.
  const copies = Object.values(tournamentPoolCopies(tnTour.villain_pool));
  const extra = copies.reduce((sum, c) => sum + c - 1, 0);
  const pool = opt('Draw pool', [tn(copies.length, '{n} villain', '{n} villains'), extra ? tn(extra, '{n} extra copy', '{n} extra copies') : null].filter(Boolean).join(' | '));
  const rules = opt('Game rules', _esc(gameRulesText(tnTour.rules)));
  const row = n => tournamentPointsRow(tnTour, n).map(fmtTournamentPoints).join(' ');
  const scoring = () => {
    if (tnTour.scoring !== 'custom') return opt('Scoring', `${TOURNAMENT_SCORINGS[tnTour.scoring] ? name(TOURNAMENT_SCORINGS, tnTour.scoring) : _esc(tnTour.scoring)} (${row(tnTour.table_size)})`);
    const sizes = Array.from({ length: tnTour.table_size - 1 }, (_, i) => tnTour.table_size - i);
    return opt('Scoring', `${t('Custom')}: ${sizes.map(n => `${tn(n, '{n} player', '{n} players')} ${row(n)}`).join(' | ')}`);
  };
  const full = tournamentPointsRow(tnTour, tnTour.table_size);
  const bye = TOURNAMENT_BYES[tnTour.bye] || TOURNAMENT_BYES.last;
  const tiebreaks = opt('Tiebreaks', tournamentTiebreaks(tnTour).map(id => t(TOURNAMENT_TIEBREAKS[id].name)).join(t(', then ')) || t('None'));
  if (tournamentIsKnockout(tnTour)) return [
    opt('Format', t(TOURNAMENT_FORMATS.knockout.name)),
    opt('Table size', tnTour.table_size),
    bestOf,
    opt('Advance from each table', tnTour.advance),
    opt('Stages', tnTour.stages),
    playOrder,
    villainMatch,
    pool,
    rules,
  ].join('');
  return [
    opt('Format', t(TOURNAMENT_FORMATS.points.name)),
    opt('Table size', tnTour.table_size),
    bestOf,
    opt('Tables', name(TOURNAMENT_SPLITS, tnTour.table_split, 'even')),
    opt('Stages', [tnTour.stages ?? t('Open-ended'), tnTour.ended_stage ? t('ended after stage {n}', { n: tnTour.ended_stage }) : null].filter(Boolean).join(' | ')),
    opt('Pairing', TOURNAMENT_PAIRINGS[tnTour.pairing] ? name(TOURNAMENT_PAIRINGS, tnTour.pairing) : _esc(tnTour.pairing)),
    playOrder,
    scoring(),
    opt('Bye', `${name(TOURNAMENT_BYES, tnTour.bye, 'last')} (${_tnPointsLabel(bye.points(full[0], full[full.length - 1]))})`),
    opt('Final table', t(TN_FINAL[tnTour.final_table ? 'on' : 'off'].name)),
    tiebreaks,
    villainMatch,
    pool,
    rules,
  ].join('');
}

// A player, in New Tournament's row: their number, the avatar of whoever
// claimed the name (or the default), the name (the nickname once claimed),
// whether it's claimed or withdrawn, and That's me / Release (and, once
// started, an organizer's Withdraw / Bring back). Players are added, renamed
// and removed in Edit tournament, not here.
function _tnPlayerRowHTML(p, i, { user, isOrg, lobby, mine }) {
  const prof   = p.user_id ? tnProfiles.get(p.user_id) : null;
  const isMine = !!user && p.user_id === user.id;
  const avatar = prof
    ? avatarHTML(resolveAvatar(prof), { cls: 'order-slot-portrait' })
    : '<img class="order-slot-portrait" src="asset/players/default.svg" alt="">';
  const canClaim = !_tnViewOnly() && !p.user_id && !!user && !mine && (!!_tnCode() || isOrg);
  // Drops in saved games, and a withdrawal (the standings leave them out).
  const drops = tnTables.filter(tb => tb.game_id && tb.seats.some(x => x.player_id === p.id && x.dropped)).length;
  const inv = !p.user_id && isOrg ? tnInvites.get(p.id) : null;
  const status = [
    // A late player's stage first: the row cuts what doesn't fit.
    p.joined_stage ? (tnTour.current_stage < p.joined_stage ? t('Plays from stage {n}', { n: p.joined_stage }) : t('Joined at stage {n}', { n: p.joined_stage })) : '',
    p.user_id ? '' : inv ? `⏳ ${t('Invited: {name}', { name: _esc(tnProfiles.get(inv.invited_user)?.nickname || '') })}` : t('Unclaimed'),
    drops ? `🏳️ ${tn(drops, '{n} drop', '{n} drops')}` : '',
    p.withdrawn_after != null ? t('Withdrawn after stage {n}', { n: p.withdrawn_after }) : '',
  ].filter(Boolean).join(' | ');
  const actions = [
    canClaim ? `<button class="btn btn-ghost btn-sm" type="button" onclick="tnClaim('${p.id}')">${t("That's me")}</button>` : '',
    isOrg && !p.user_id ? (inv
      ? `<button class="btn btn-ghost btn-sm" type="button" onclick="tnCancelInvite('${inv.id}')">${t('Withdraw invite')}</button>`
      : `<button class="btn btn-ghost btn-sm" type="button" onclick="tnOpenInvite('${p.id}')">${t('Invite')}</button>`) : '',
    isMine && !_tnViewOnly() ? `<button class="btn btn-ghost btn-sm" type="button" onclick="tnRelease('${p.id}')">${t('Release')}</button>` : '',
    isOrg && !lobby && !tnTour.finished_at
      ? `<button class="btn btn-ghost btn-sm" type="button" onclick="tnWithdraw('${p.id}', ${p.withdrawn_after == null})">${p.withdrawn_after == null ? t('Withdraw') : t('Bring back')}</button>` : '',
  ].join('');
  return `
    <div class="order-slot tn-player-row${isMine ? ' mine' : ''}">
      <span class="row-num">${i + 1}.</span>
      ${avatar}
      <div class="order-slot-info"><span class="order-slot-name">${tnPlayerNameHTML(p)}</span>${status ? `<span class="tn-row-status">${status}</span>` : ''}</div>
      ${actions ? `<div class="order-slot-actions">${actions}</div>` : ''}
    </div>`;
}

// Opened with the organizers' QR code and not one of them yet: the invitation,
// with Become an organizer (Sign in first, when signed out).
function _tnInviteHTML(user, isOrg) {
  if (!_tnInvite() || isOrg || _tnViewOnly()) return '';
  return `
    <div class="claim-game-info tn-you">
      <div class="claim-date">${t('Organize this tournament')}</div>
      <div class="claim-meta">${t('This QR code makes you one of its organizers: you can do everything they do, playing included.')}</div>
      <div class="tn-you-actions">${user
        ? `<button class="btn btn-primary btn-sm" type="button" onclick="tnJoinOrganizers()">${t('Become an organizer')}</button>`
        : `<button class="btn btn-primary btn-sm" type="button" onclick="goToSignIn()">${t('Sign in')}</button>`}</div>
    </div>`;
}

// The organizers, under the players: avatar and nickname; to an organizer,
// Remove for each of the others and Step down for themselves (while another
// is left), and how to add one.
function _tnOrganizersHTML(user, isOrg) {
  const rows = tnOrganizers.map(id => {
    const prof = tnProfiles.get(id);
    const self = user?.id === id;
    const action = isOrg && tnOrganizers.length > 1
      ? `<button class="btn btn-ghost btn-sm" type="button" onclick="tnRemoveOrganizer('${id}')">${self ? t('Step down') : t('Remove')}</button>` : '';
    return `
      <div class="order-slot tn-player-row${self ? ' mine' : ''}">
        ${prof ? avatarHTML(resolveAvatar(prof), { cls: 'order-slot-portrait' }) : '<img class="order-slot-portrait" src="asset/players/default.svg" alt="">'}
        <div class="order-slot-info"><span class="order-slot-name">${_esc(prof?.nickname || '-')}</span></div>
        ${action ? `<div class="order-slot-actions">${action}</div>` : ''}
      </div>`;
  }).join('');
  return `
    <div class="section-label">${t('Organizers')}</div>
    <div class="tn-player-rows">${rows}</div>
    ${isOrg ? `<p class="tn-hint">${t('To add an organizer, share the Organizer QR: whoever scans it, signed in, becomes one.')}</p>` : ''}`;
}

// Options, folded at first: tapping the title opens them (kept open through the reloads).
let tnOptionsOpen = false;
function tnToggleOptions() {
  tnOptionsOpen = !tnOptionsOpen;
  tnRenderTournament();
}

// ── Tournament options ──
// The sheet behind every ⓘ: each option, what its choices do
// (asset/data/tournament-help.json, .it.json; db.js loadTournamentHelp). A
// paragraph that opens with an option's name ("Random: ...") shows the name
// in bold; section opens it at that option's.
async function tnHelp(section) {
  const help = await loadTournamentHelp();
  document.getElementById('tnHelpBody').innerHTML = Object.entries(help).map(([id, { title, paras }]) => `
    <section class="tn-help-section" id="tnHelp-${id}">
      <h4>${_esc(title)}</h4>
      ${paras.map(p => `<p>${_esc(p).replace(/^[^:.;,]{1,24}:/, '<strong>$&</strong>')}</p>`).join('')}
    </section>`).join('');
  openOverlay('tnHelpSheet');
  if (section) document.getElementById(`tnHelp-${section}`)?.scrollIntoView({ block: 'start' });
  else document.getElementById('tnHelpBody').scrollTop = 0;
}

// A finished tournament, above the tabs, highlighted like your game: that it's
// over, who won and, for a player in it, their final place and points.
// Where the tournament stands, inside its box (after its data, before its
// Options): { cls, html, after }. Not started; running: its stage and the
// tables saved; over: 🏁, the winner and your place (the box gold when there's
// a winner; purple is the tables'). after: Reopen, under the box, for an
// organizer who ended it early.
function _tnState(mine) {
  if (!tnTour.finished_at) {
    if (tournamentState(tnTour) === 'lobby') return { cls: 'lobby', html: `<div class="claim-meta tn-state-line">${t('Not started')}</div>`, after: '' };
    const stage = tnTables.filter(tb => tb.stage === tnTour.current_stage);
    return { cls: 'running', after: '', html: `
      <div class="claim-meta tn-state-line">${tournamentStatusHTML(tnTour)} | ${t('{n} of {m} tables saved', { n: stage.filter(tb => tb.saved_at).length, m: stage.length })}</div>` };
  }
  const rows = tournamentStandings(tnTour, tnTables, { players: tnPlayers });
  const byId = new Map(tnPlayers.map(p => [p.id, p]));
  const winners = rows.filter(r => r.rank === 1).map(r => `<strong class="text-emph">${_esc(tnPlayerName(byId.get(r.player_id)))}</strong>`);
  const me = mine ? rows.find(r => r.player_id === mine.id) : null;
  const medal = me && me.rank <= 3 ? `${TOURNAMENT_MEDALS[me.rank - 1]} ` : '';
  // A knockout: your place at the final, or the stage you went out in (no points).
  const ko = tournamentIsKnockout(tnTour);
  const meLine = !me ? '' : !ko ? `${medal}${t('You finished {place}', { place: fmtPlace(me.rank) })} | ${_tnPointsLabel(me.points)}`
    : me.reached === tnTour.stages ? `${medal}${t('You finished {place}', { place: fmtPlace(me.rank) })}`
    : me.reached ? t('Out in stage {n}', { n: me.reached }) : '';
  // Ended by an organizer, without a final: theirs to reopen.
  const reopen = _tnIsOrg(getCurrentUser()) && !ko && !tnTour.final_table && tnTour.ended_stage === tnTour.current_stage;
  return {
    cls: winners.length ? 'finished' : 'over',
    html: `
      <div class="claim-meta tn-state-line tn-over-title">🏁 ${t('Tournament over')}</div>
      ${winners.length ? `<div class="claim-meta">${tn(winners.length, 'Winner: {names}', 'Winners: {names}', { names: new Intl.ListFormat(LOCALE, { type: 'conjunction' }).format(winners) })}</div>` : ''}
      ${meLine ? `<div class="claim-meta tn-over-you">${meLine}</div>` : ''}`,
    after: reopen ? `<div class="claim-share-row"><button class="btn btn-ghost btn-sm" type="button" onclick="tnReopen()">${t('Reopen')}</button></div>
      <p class="tn-hint tn-hint-center">${t('Ended by an organizer after stage {n}: Reopen and the stages go on.', { n: tnTour.ended_stage })}</p>` : '',
  };
}

// Your game in the current stage, on top: your table, your villain and your
// turn (or your bye), with the table's button. For a claimed name still playing.
function _tnYourGameHTML(mine) {
  if (!mine || mine.withdrawn_after != null || tnTour.finished_at) return '';
  const tb = tnTables.find(x => x.stage === tnTour.current_stage && x.seats.some(s => s.player_id === mine.id));
  if (!tb) return '';
  const seat = tb.seats.find(s => s.player_id === mine.id);
  const head = `${t('Your game')} | ${tournamentIsLastTable(tnTour, tb.stage) ? t('Final') : t('Stage {n}', { n: tb.stage })}`;
  if (tb.seats.length === 1) {
    const bye = tournamentIsKnockout(tnTour) ? t('Nobody else is left at your table: you go on without playing.') : t('You have a bye in this stage (it counts as last).');
    return `<div class="claim-game-info tn-you"><div class="claim-date">${head}</div><div class="claim-meta">${bye}</div></div>`;
  }
  const action = _tnTableActionHTML(tb);
  const line = tb.saved_at
    ? t('Saved: you finished {place}.', { place: fmtPlace(seat.place) })
    : [_tnMatchGame(tb), t('{place} to play.', { place: fmtPlace(seat.position + 1) })].filter(Boolean).join(' | ');
  const score = _tnMatchScore(tb, mine.id);
  return `
    <div class="claim-game-info tn-you">
      <div class="claim-date">${head} | ${t('Table {n}', { n: tb.table_no })}</div>
      <div class="tn-you-villain">${charImgHTML(seat.character)}
        <div class="claim-who"><div class="claim-name">${villainNameHTML(seat.character)}</div><div class="claim-nick">${line}${score ? ` <strong class="text-emph">${score}</strong>` : ''}</div></div>
        ${moverImgHTML(seat.character, 'cs-mover')}
      </div>
      ${action ? `<div class="tn-you-actions">${action}</div>` : ''}
      ${tb.saved_at ? '' : `<p class="tn-you-how">${t('One phone at the table records the game: tap a villain\'s mover when it wins or drops out, and the ranking fills up.')}
        <a class="tn-info${tourGlowClass('table-game')}" href="tournament-game.html?tour" title="${_esc(t('Show me around'))}">ⓘ</a></p>`}
    </div>`;
}

// The current stage: its tables, yours first.
function _tnStageHTML(mine) {
  const stage  = tnTour.current_stage;
  const myId   = mine?.id;
  const atMine = tb => tb.seats.some(s => s.player_id === myId);
  const tables = tnTables.filter(tb => tb.stage === stage)
    .sort((a, b) => (atMine(b) - atMine(a)) || a.table_no - b.table_no);
  // (The tables saved: in the tournament's box on top, _tnState.)
  // An organizer edits the open tables right here (the editor); the others,
  // and everyone else's view, as cards.
  const edit   = _tnIsOrg(getCurrentUser()) && !tnTour.finished_at && tables.length > 0;
  const cards  = edit ? tables.filter(tb => !_tnDrawOpen(tb)) : tables;
  return `
    <div class="section-label section-label-row"><span>${tnStageLabel(stage)}</span>${edit && tables.some(_tnDrawOpen) ? `<span id="tnDrawOrder">${menuOrderSegHTML('draw', 'tnDrawMenuOrder')}</span>` : ''}</div>
    ${edit ? _tnDrawEditorHTML(tables) : ''}
    ${cards.length ? `<div class="tn-tables">${cards.map(tb => _tnTableHTML(tb, myId)).join('')}</div>` : ''}
`;
}

// The bottom row as New Game's: its buttons in equal parts on one line, the
// labels on two lines together when one doesn't fit (ui.js _balanceButtonLines;
// the row is drawn again with the page, so it's balanced after each draw).
let _tnLinesOn = false;
function _tnBottomLines() {
  if (!document.getElementById('tnLobbyActions')) return;
  if (!_tnLinesOn) { _tnLinesOn = true; _initButtonLines(['#tnLobbyActions']); }
  else _balanceButtonLines();
}

// The organizer's next draw, in the bottom row after Delete tournament: Draw
// stage (once every table of the stage is saved: off until then, the reason
// on hover; Undo draw and Redraw are the editor's, on top), then Draw the
// final (with one; at the last stage it's the only way on), then End
// tournament (without; the last stage ends it by itself).
function _tnNextStageHTML() {
  if (!tnTour.current_stage || tnTour.finished_at) return '';
  const tables = tnTables.filter(tb => tb.stage === tnTour.current_stage);
  const more  = tournamentMoreStages(tnTour);
  const ko    = tournamentIsKnockout(tnTour);   // its last stage is the final: no early end
  const atEnd = !tnTour.finished_at && tnTour.ended_stage == null && !tournamentIsFinal(tnTour, tnTour.current_stage);
  const final = !ko && atEnd && tnTour.final_table;
  const end   = !ko && more && !tnTour.final_table;
  const next  = tnTour.current_stage + 1;
  const ready = tables.every(tb => tb.saved_at);
  if (!more && !final && !end) return '';
  const off = ready ? '' : ` disabled title="${_esc(t('Every table of this stage has to be saved first.'))}"`;
  const btn = (cls, fn, label) => `<button class="btn ${cls}" type="button" onclick="${fn}()"${off}>${label}</button>`;
  return [
    more  ? btn('btn-primary', 'tnNextStage', ko && next === tnTour.stages ? t('Draw the final') : t('Draw stage {n}', { n: next })) : '',
    final ? btn(more ? 'btn-ghost' : 'btn-primary', 'tnDrawFinal', t('Draw the final')) : '',
    end   ? btn('btn-save', 'tnEndStages', t('End tournament')) : '',
  ].join('');
}

// ── ACTIONS ───────────────────────────────────────────────────────────────────

// The QR code: with the claim code when you have it (an organizer, a player
// with a name), so whoever scans it can claim theirs.
// Tournament QR: the page only, to follow it (anyone shares it).
function tnShare() {
  _tnQrSeg(null);
  _tnQR(t('Tournament QR'), t('Whoever scans this follows the tournament.'), '');
}

// Sign-up QR (an organizer's): the page with the tournament's claim code, so
// the players who scan it claim their names.
async function tnShareSignup() {
  await _tnFetchCode();
  const code = _tnCode();
  if (!code) return _tnShowError(t('Only an organizer can do this.'));
  _tnQrSeg('signup');
  _tnQR(t('Sign-up QR'), t('Players scan this to follow the tournament and claim their name.'), `&c=${encodeURIComponent(code)}`);
}

// The organizers' QR code: whoever scans it, signed in, can become one.
async function tnShareOrganizers() {
  const { data, error } = await db.from('tournament_organizer_codes').select('code').eq('tournament_id', tnTour.id).maybeSingle();
  if (error || !data?.code) return _tnShowError(error ? _tnErrorMsg(error) : t('Only an organizer can do this.'));
  _tnQrSeg('org');
  _tnQR(t('Organizer QR'), t('Whoever scans this, signed in, can become an organizer, with everything you can do. Share it only with people you trust.'), `&o=${encodeURIComponent(data.code)}`);
}

// An organizer's QR sheet: the switch Players | Organizers on top (null: none);
// with Organizers on, Done turns gold as the switch.
function _tnQrSeg(on) {
  setVisible('qrSeg', !!on);
  document.getElementById('qrDone')?.classList.toggle('btn-gold', on === 'org');
  for (const b of document.querySelectorAll('#qrSeg .seg-btn')) b.classList.toggle('on', b.dataset.q === on);
}

function _tnQR(title, hint, query) {
  document.getElementById('qrTitle').textContent = title;
  document.getElementById('qrHint').textContent = hint;
  showQRModal(shareUrl(`tournaments.html?t=${tnTour.id}${query}`), 'qrCode', 'qrOverlay');
}

// After an action: the tournament as it is now, and the error if it failed.
async function _tnAfter(error) {
  await tnLoad(tnTour.id);
  if (error) _tnShowError(_tnErrorMsg(error));
}

async function tnJoinOrganizers() {
  if (!getCurrentProfile()) return _openNicknameModal();
  const { error } = await db.rpc('join_tournament_organizers', { target: tnTour.id, organizer_code: _tnInvite() });
  if (!error || error.message === 'wrong_organizer_code') _tnDropInvite();   // used, or no good
  await _tnAfter(error);
}

// Remove an organizer, or step down (yourself); one has to be left.
function tnRemoveOrganizer(userId) {
  const self = userId === getCurrentUser()?.id;
  const name = `<strong class="text-emph">${_esc(tnProfiles.get(userId)?.nickname || '-')}</strong>`;
  openConfirmSheet({
    id:           'tnRemoveOrgSheet',
    title:        self ? t('Step down as organizer?') : t('Remove this organizer?'),
    bodyHTML:     `<p class="confirm-text">${self
      ? t('You can no longer run the tournament; the other organizers go on. To come back, you need the Organizer QR from one of them.')
      : t('{name} can no longer run the tournament. To come back, they need the Organizer QR again.', { name })}</p>`,
    confirmLabel: self ? t('Step down') : t('Remove'),
    danger:       true,
    onConfirm:    async () => {
      const { error } = await db.rpc('remove_tournament_organizer', { target: tnTour.id, who: userId });
      await _tnAfter(error);
    },
  });
}

async function tnClaim(playerId) {
  if (!getCurrentProfile()) return _openNicknameModal();
  const { error } = await db.rpc('claim_tournament_player', { target_player: playerId, claim_code: _tnCode() });
  await _tnAfter(error);
}

function tnRelease(playerId) {
  const p = tnPlayers.find(x => x.id === playerId);
  if (!p) return;
  openConfirmSheet({
    id:           'tnReleaseSheet',
    title:        t('Release this name?'),
    bodyHTML:     `<p class="confirm-text">${t('{name} and its villains in the tournament\'s games go back to unclaimed, for you or someone else to claim.', { name: `<strong class="text-emph">${_esc(tnPlayerName(p))}</strong>` })}</p>`,
    confirmLabel: t('Release'),
    danger:       true,
    onConfirm:    async () => {
      const { error } = await db.rpc('release_tournament_player', { target_player: playerId });
      await _tnAfter(error);
    },
  });
}

// Whether the pool's copies give n players at the tournament's tables
// different villains at each table; if not, the error says so (Start, Draw).
function _tnVillainsFit(n, tour = tnTour, sizes = null) {
  sizes ??= tournamentIsKnockout(tour) && tour.current_stage === 0 ? tournamentKoStartSizes(tour, n) : tournamentSplit(n, tour.table_size, tour.table_split);
  if (!n || tournamentVillainsFit(tour.villain_pool, sizes.filter(x => x > 0), tournamentFixed(tour))) {
    document.querySelector('#tnRoot > .err')?.remove();   // an earlier no, now fixed
    return true;
  }
  _tnShowError(tournamentFixed(tour) ? _tnFixedShort(n, tour.villain_pool) : t("With the draw pool's copies, {n} players can't all have different villains at their tables: add villains or copies in Edit options.", { n }));
  return false;
}

// Always the same, with fewer villains than players.
const _tnFixedShort = (n, pool) => t('Each player needs a villain of their own: {n} players, {v} villains in the draw pool.', { n, v: new Set(pool).size });

// Start: stage 1's tables and villains are drawn here (tournament-rules.js)
// and checked by the database; each next stage's with it.
function tnStart() {
  const n = tnPlayers.length;
  if (n < 2) return _tnShowError(t('A tournament needs at least 2 players.'));
  if (tournamentIsKnockout(tnTour) && (n < tournamentKoMin(tnTour) || n > tournamentKoMax(tnTour))) {
    return _tnShowError(t('This knockout takes from {min} to {max} players.', { min: tournamentKoMin(tnTour), max: tournamentKoMax(tnTour) }));
  }
  if (!_tnVillainsFit(n)) return;
  const sizes = tournamentIsKnockout(tnTour) ? tournamentKoStartSizes(tnTour, n) : tournamentSplit(n, tnTour.table_size, tnTour.table_split);
  openConfirmSheet({
    id:           'tnStartSheet',
    title:        t('Start the tournament?'),
    bodyHTML:     `<p class="confirm-text">${t('Stage 1 is drawn: {tables} and a villain for every player.', { tables: tn(sizes.length, '{n} table', '{n} tables') })}</p>`,
    confirmLabel: t('Start tournament'),
    onConfirm:    async () => _tnAfter(await _tnDrawStart()),
  });
}

// Stage 1's tables, and its villains for them.
async function _tnDrawStart() {
  const tables   = tournamentDrawStage(tnTour, tnPlayers, []);
  const villains = tournamentStageVillains(tnTour, tables, [], _tnPaceOf());
  return (await db.rpc('start_tournament', { target: tnTour.id, villains, tables })).error;
}

function tnDelete() {
  const games = tnTables.flatMap(tournamentTableGames).filter(tb => tb.game_id).length;
  openConfirmSheet({
    id:           'tnDeleteSheet',
    title:        t('Delete tournament?'),
    bodyHTML:     `<p class="confirm-text">${t('This will permanently delete the tournament, its players and tables. This action cannot be undone.')}</p>`
                + (games ? `<p class="confirm-text">${tn(games, 'Its {n} game is deleted too, from the Game Log and from every profile.', 'Its {n} games are deleted too, from the Game Log and from every profile.')}</p>` : ''),
    confirmLabel: t('Delete tournament'),
    danger:       true,
    onConfirm:    async () => {
      const { error } = await db.rpc('delete_tournament', { target: tnTour.id });
      if (error) { await _tnAfter(error); return; }
      location.replace('tournaments.html');
    },
  });
}

// ── RECORDING A TABLE ─────────────────────────────────────────────────────────
// Who can record a table, its card's buttons, and Start game: the phone takes
// the table (take_tournament_table: an organizer, or a player at it who
// claimed their name; one at a time) and the game runs on its own page,
// tournament-game.html (tournament-game.js), on New Game's engine. One game in
// progress per phone, New Game's or a table's.

const _tnSavedGame = () => liveGame.loadSaved();

// Who can record a table: an organizer, or a player at it who claimed their name.
function _tnCanRecord(tb) {
  const user = getCurrentUser();
  if (!user || _tnViewOnly() || tb.saved_at || tb.seats.length < 2) return false;
  if (_tnIsOrg(user)) return true;
  const mine = tnPlayers.find(p => p.user_id === user.id);
  return !!mine && tb.seats.some(s => s.player_id === mine.id);
}

// The table card's button: Resume on the phone that runs it; Start game when
// nobody records it (or you do, from another session). The organizer can
// always Enter result instead, also when another phone has the game open (a
// phone gone flat): that phone can't save it any more.
function _tnTableActionHTML(tb) {
  if (tb.saved_at) {
    if (!tb.game_id || tb.match) return '';   // a match: each of its games has them (_tnMatchGamesHTML)
    const isOrg = _tnIsOrg(getCurrentUser());
    return `<a class="btn btn-ghost" href="claim.html?game=${tb.game_id}">${t('Open')}</a>`
      + (isOrg ? `<button class="btn btn-ghost" type="button" onclick="tnEditTable('${tb.id}')">${t('Edit result')}</button>` : '');
  }
  const saved = _tnSavedGame();
  if (saved?.tournament?.tableId === tb.id) return `<a class="btn btn-primary" href="tournament-game.html?table=${tb.id}">${t('Resume game')}</a>`;
  if (!_tnCanRecord(tb)) return '';
  const user = getCurrentUser();
  const isOrg = _tnIsOrg(user);
  // The organizer can also type a table's result without playing it on a phone.
  const enter = isOrg ? `<button class="btn btn-ghost" type="button" onclick="tnEditTable('${tb.id}')">${t('Enter result')}</button>` : '';
  if (!tb.recorder || tb.recorder === user.id) return `${enter}<button class="btn btn-primary" type="button" onclick="tnStartTable('${tb.id}')">${tnTour.best_of > 1 ? t('Start game {n}', { n: tb.game_no }) : t('Start game')}</button>`;
  return enter;
}

async function tnStartTable(tableId) {
  const tb = tnTables.find(x => x.id === tableId);
  if (!tb) return;
  const saved = _tnSavedGame();
  if (saved && saved.tournament?.tableId !== tableId) {
    return _tnShowError(t('Another game is in progress on this phone: save it or discard it first.'));
  }
  const { error } = await db.rpc('take_tournament_table', { target_table: tableId });
  if (error) return _tnAfter(error);
  const byId = new Map(tnPlayers.map(p => [p.id, p]));
  const game = {
    tourId: tnTour.id, tableId, stage: tb.stage, tableNo: tb.table_no, tourName: tnTour.name, isFinal: tournamentIsLastTable(tnTour, tb.stage),
    gameNo: tnTour.best_of > 1 ? tb.game_no : null,
    startedAt: Date.now(),
    seats: tb.seats.map(s => ({ position: s.position, player_id: s.player_id, character: s.character, name: tnPlayerName(byId.get(s.player_id)),
      mine: !!getCurrentUser() && byId.get(s.player_id)?.user_id === getCurrentUser().id })),
    // Who withdrew before the game: dropped from the start (the last places).
    actions: tb.seats.filter(s => s.dropped).map((s, i) => ({ position: s.position, place: tb.seats.length - i, minutes: null, round: null, dropped: true, withdrawn: true })),
  };
  liveGame.clear();
  liveGame.markStarted(Date.now());
  liveGame.setTurns(1);
  liveGame.persist({ slots: game.seats, tournament: game });
  location.href = `tournament-game.html?table=${tableId}`;   // the game has a page of its own
}

// ── BOOT ──────────────────────────────────────────────────────────────────────
init();
