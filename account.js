let _acctChars      = [];
let _acctBoxInfo    = {};
let _acctOwnedBoxes = new Set();
let _acctOrganized  = 0;    // tournaments this user organized (their own export)
let _acctIdentities = null;   // list of { provider, identity_id, email, last_sign_in_at, ... }; null: not known

// Providers we support, in display order. Keep in sync with sign-in.html.
const ACCT_PROVIDERS = [
  { key: 'discord', label: 'Discord', logo: 'asset/signin/discord.png' },
  { key: 'google',  label: 'Google',  logo: 'asset/signin/google.png'  },
];

// ── INIT ──────────────────────────────────────────────────────────────────────

async function init() {
  await initAuth(() => _onAuthChange());
  const user = getCurrentUser();
  if (!user) { location.href = 'index.html'; return; }
  // Achievements live on the player page (players.html), not here.
  const [chars, boxInfo, ownedRes, organizedRes] = await Promise.all([
    loadCharacters(),
    loadBoxInfo(),
    db.from('profile_boxes').select('box').eq('user_id', user.id),
    db.from('tournament_organizers').select('tournament_id', { count: 'exact', head: true }).eq('user_id', user.id),
  ]);
  _acctOrganized = organizedRes.count || 0;
  _acctChars      = chars;
  _acctBoxInfo    = boxInfo;
  // No connection: your boxes as kept (pace-filter.js keeps the same).
  if (ownedRes.error) {
    _acctOwnedBoxes = new Set((await keptData(`boxes:${user.id}`))?.value);
    await dataKept(`account:${user.id}`);
  } else {
    _acctOwnedBoxes = new Set(ownedRes.data.map(r => r.box));
    _keepBoxes();
    dataFetched(`account:${user.id}`);
  }
  await _loadIdentities();
  _renderPage();
}

const _keepBoxes = () => idbSet(`${KEPT_DATA_PREFIX}boxes:${getCurrentUser().id}`, JSON.stringify([..._acctOwnedBoxes]));

async function _loadIdentities() {
  const user = getCurrentUser(), key = `identities:${user.id}`;
  try {
    const { data, error } = isOffline() ? { error: 'offline' } : await db.auth.getUserIdentities();
    if (error) throw error;
    _acctIdentities = data?.identities || [];
    idbSet(KEPT_DATA_PREFIX + key, JSON.stringify(_acctIdentities.map(i => ({ provider: i.provider, email: i.identity_data?.email || i.email || '' }))));
  } catch (e) {
    // As last seen here, or as the sign-in itself says.
    if (!isOffline()) console.warn('getUserIdentities failed:', e);
    _acctIdentities = (await keptData(key))?.value || (user.identities?.length ? user.identities : null);
  }
}
function _paintIdentities() {
  const host = document.getElementById('identitiesList');
  if (host) host.innerHTML = _renderIdentitiesHTML();
}
window.addEventListener('offline', _paintIdentities);
window.addEventListener('online', async () => {
  if (!document.getElementById('identitiesList')) return;
  await _loadIdentities();
  _paintIdentities();
});

function _onAuthChange() {
  if (!getCurrentUser()) location.href = 'index.html';
}

// ── RENDER ────────────────────────────────────────────────────────────────────

function _renderPage() {
  _acctNick = getCurrentProfile()?.nickname || null;   // the files' names, Delete profile's check
  const root = document.getElementById('acctRoot');
  root.className = '';
  root.innerHTML = `
    <div class="acct-section">
      <div class="section-label">${t('My boxes')}</div>
      <div class="err" id="boxesErr"></div>
      <div class="box-picker" id="boxPicker"></div>
    </div>

    ${IS_BETA ? `<div class="acct-section" id="pushSection">
      <div class="section-label">${t('Notifications')}</div>
      <div class="acct-push" id="acctPush"></div>
    </div>` : ''}

    <div class="acct-section" id="onlineSection">
      <div class="section-label">${t('Online games')}</div>
      ${onlineAppsHTML()}
    </div>

    <div class="acct-section" id="dataSection">
      <div class="section-label">${t('Your data')}</div>
      <div class="acct-actions acct-wide">
        <button class="btn btn-ghost" id="exportDataBtn" onclick="exportMyData()">${t('Download my data')}</button>
        <button class="btn btn-ghost" id="exportTournamentsBtn" onclick="exportMyTournaments()"${_acctOrganized ? '' : ` disabled title="${_esc(t("You haven't organized a tournament"))}"`}>${t('Download my tournaments')}</button>
        <button class="btn btn-ghost" onclick="openUploadGames()">${t('Upload games')}</button>
      </div>
      <div id="myUploads"></div>
    </div>

    <div class="acct-section" id="signInSection">
      <div class="section-label">${t('Sign-in')}</div>
      <div class="err" id="identitiesErr"></div>
      <div id="identitiesList" class="acct-identities">${_renderIdentitiesHTML()}</div>
      <div class="acct-actions acct-wide">
        <button class="btn btn-ghost" onclick="signOut()">${t('Sign out')}</button>
      </div>
    </div>

    <div class="acct-section beta-section" id="betaSection">${_betaSectionHTML()}</div>

    <div class="acct-section acct-danger">
      <div class="section-label">${t('Danger zone')}</div>
      <div class="acct-actions acct-wide"><button class="btn btn-danger" onclick="openDeleteAccount()">${t('Delete profile')}</button></div>
    </div>
  `;

  renderMyUploads();   // games-csv.js
  _buildBoxPicker();
  paintPush();         // push.js
}

function _buildBoxPicker() {
  const picker = document.getElementById('boxPicker');
  if (!picker) return;
  // A box that only reprints characters (no character has it as their primary
  // `box`, e.g. Darkness Brewing) still needs to be markable as owned, so
  // extraBoxes count too.
  const boxNames = [...new Set(_acctChars.flatMap(c => [c.box, ...(c.extraBoxes || [])]).filter(Boolean))];
  boxNames.sort((a, b) => {
    const oa = _acctBoxInfo[a]?.order ?? 999;
    const ob = _acctBoxInfo[b]?.order ?? 999;
    return oa - ob || a.localeCompare(b);
  });
  picker.innerHTML = boxNames.map(box => {
    const info  = _acctBoxInfo[box] || {};
    const owned = _acctOwnedBoxes.has(box);
    const year  = info.year ? `<span class="box-option-year">${info.year}</span>` : '';
    return `
      <button class="box-option${owned ? ' selected' : ''}" data-box="${_esc(box)}" type="button" onclick="_toggleBox(this.dataset.box)" title="${_esc(box)}">
        ${boxImgHTML(info.slug)}
        <span class="box-option-name">${_esc(box)}</span>
        ${year}
      </button>`;
  }).join('');
}

async function _toggleBox(box) {
  const user = getCurrentUser();
  if (!user) return;
  const wasOwned = _acctOwnedBoxes.has(box);
  if (wasOwned) _acctOwnedBoxes.delete(box);
  else          _acctOwnedBoxes.add(box);
  const btn = document.querySelector(`.box-option[data-box="${CSS.escape(box)}"]`);
  if (btn) btn.classList.toggle('selected', !wasOwned);
  clearError('boxesErr');

  const { error } = wasOwned
    ? await db.from('profile_boxes').delete().eq('user_id', user.id).eq('box', box)
    : await db.from('profile_boxes').insert({ user_id: user.id, box });

  if (error) {
    if (wasOwned) _acctOwnedBoxes.add(box);
    else          _acctOwnedBoxes.delete(box);
    if (btn) btn.classList.toggle('selected', wasOwned);
    showError('boxesErr', isOffline() ? t("You're offline: change your boxes once you're back online.") : error.message);
  } else _keepBoxes();
}

// ── DATA EXPORT ──────────────────────────────────────────────────────────────

// CSV field escaping (RFC 4180): quote and double up internal quotes only
// when the value contains a comma, quote or newline.

// Sortable "YYYY-MM-DD HH:MM" in local time, deliberately not the locale-
// formatted `fmtDateTime` (ui.js): a spreadsheet sorts/parses this correctly
// regardless of the viewer's locale, month names don't.
function _csvDateTime(iso) {
  if (!iso) return '';   // game with no recorded date
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function exportMyData() {
  const user = getCurrentUser();
  if (!user) return;
  const btn = document.getElementById('exportDataBtn');
  btn.disabled    = true;

  try {
    const gpAll = await _fetchAllRows(() => db.from('game_players').select('*').eq('user_id', user.id));

    // One row per player per game (not one row per game with player1/2/3…
    // columns), so every game's variable player count (2-6) fits without
    // padding, and the file filters/pivots cleanly in a spreadsheet. Solo games
    // too, marked in their own column.
    const gameIds = [...new Set(gpAll.rows.map(r => r.game_id))];
    const { games, players } = await fetchGamesWithPlayers(gameIds, { orderByPlayedAtDesc: true, variant: 'any' });
    const playersByGame = {};
    for (const p of players) (playersByGame[p.game_id] ||= []).push(p);

    const rows = [GAMES_CSV_HEADER];   // the file Upload games reads back (games-csv.js)
    for (const g of games) {
      // Its time on its own zone's clock (the zone beside it), else this browser's; date-only: the day.
      const zone = g.time_zone && csvTimeZone(g.time_zone);
      const dateStr = !g.played_at ? '' : isDateOnly(g) ? g.played_at.slice(0, 10) : csvDateTimeIn(g.played_at, zone);
      for (const p of sortGamePlayers(playersByGame[g.id] || [])) {
        rows.push([
          g.id,
          dateStr,
          zone || '',
          g.location || '',
          g.duration_minutes ?? '',
          g.num_turns ?? '',
          p.nickname || '',
          p.character,
          p.position == null ? '' : p.position + 1,   // empty: play order not recorded
          p.is_winner ? 'yes' : 'no',
          g.variant === 'solo' ? 'yes' : 'no',
          GAMES_CSV_LEVELS[g.solo_level] || '',   // a solo game's level (solo.js)
          gameRulesToCsv(g.rules),   // the game rules (game-card.js)
        ]);
      }
    }
    _downloadCsv(rows, `DiVilytics-${_acctNick || user.id}-${new Date().toISOString().slice(0, 10)}.csv`);

    btn.textContent = t('Downloaded ✓');
    setTimeout(() => { btn.disabled = false; btn.textContent = t('Download my data'); }, 1500);
  } catch (e) {
    console.error('exportMyData failed:', e);
    btn.disabled    = false;
    btn.textContent = t('Download failed. Retry');
  }
}

// The tournaments you organized, in a file of their own: one row per seat of
// every table (a bye too), with its stage, table, standard game, place, drop,
// the time and round it was placed at and its points (tournament-rules.js).
async function exportMyTournaments() {
  const user = getCurrentUser();
  if (!user) return;
  const btn = document.getElementById('exportTournamentsBtn');
  btn.disabled    = true;
  try {
    const { data: orgRows, error: orgError } = await db.from('tournament_organizers').select('tournament_id').eq('user_id', user.id);
    if (orgError) throw orgError;
    const { data: tours, error } = await db.from('tournaments').select('*').in('id', orgRows.map(r => r.tournament_id)).order('created_at');
    if (error) throw error;
    const ids = tours.map(x => x.id);
    const [players, tables] = await Promise.all([
      _fetchInChunks(ids, chunk => db.from('tournament_players').select('id, name, user_id').in('tournament_id', chunk)),
      _fetchInChunks(ids, chunk => db.from('tournament_tables').select('*, tournament_seats(*)').in('tournament_id', chunk)),
    ]);
    const games = await fetchGamesByIds(tables.map(tb => tb.game_id).filter(Boolean));
    const gameById = new Map(games.map(g => [g.id, g]));
    const playerById = new Map(players.map(p => [p.id, p]));
    const nickById = new Map();
    const claimed = [...new Set(players.map(p => p.user_id).filter(Boolean))];
    if (claimed.length) {
      const { data } = await db.from('profiles').select('id, nickname').in('id', claimed);
      for (const p of data || []) nickById.set(p.id, p.nickname);
    }

    const header = ['Tournament', 'Stage', 'Table', 'Game', 'Game ID', 'Date', 'Duration (min)', 'Rounds', 'Player', 'Nickname', 'Villain', 'Seat', 'Place', 'Dropped', 'Bye', 'Placed at (min)', 'Placed in round', 'Points'];
    const rows = [header];
    for (const tour of tours) {
      const mine = tables.filter(tb => tb.tournament_id === tour.id).sort((a, b) => a.stage - b.stage || a.table_no - b.table_no || a.game_no - b.game_no);
      const deciding = new Set(tournamentMatches(mine).map(tb => tb.id));   // a match scores once, at its last game
      for (const tb of mine) {
        const g = gameById.get(tb.game_id);
        const seats = (tb.tournament_seats || []).slice().sort((a, b) => a.position - b.position);
        for (const st of seats) {
          const p = playerById.get(st.player_id);
          rows.push([
            tour.name, tb.stage, tb.table_no, tb.game_no ?? 1, g?.id || '', g ? _csvDateTime(g.played_at) : '',
            g?.duration_minutes ?? '', g?.num_turns ?? '',
            p?.name || '', p?.user_id ? nickById.get(p.user_id) || '' : '',
            st.character, seats.length > 1 ? st.position + 1 : '',
            st.place ?? '', st.dropped ? 'yes' : 'no', seats.length === 1 ? 'yes' : 'no',
            st.minutes ?? '', st.round ?? '',
            st.place != null && deciding.has(tb.id) && !tournamentIsKnockout(tour) ? tournamentSeatPoints(tour, seats.length, st) : '',   // a knockout has no points
          ]);
        }
      }
    }
    _downloadCsv(rows, `DiVilytics-tournaments-${_acctNick || user.id}-${new Date().toISOString().slice(0, 10)}.csv`);
    btn.textContent = t('Downloaded ✓');
    setTimeout(() => { btn.disabled = false; btn.textContent = t('Download my tournaments'); }, 1500);
  } catch (e) {
    console.error('exportMyTournaments failed:', e);
    btn.disabled    = false;
    btn.textContent = t('Download failed. Retry');
  }
}

// ── DELETE ACCOUNT ────────────────────────────────────────────────────────────

function openDeleteAccount() {
  document.getElementById('delAccountInput').value = '';
  clearError('delAccountErr');
  _syncDelBtn();
  openOverlay('delAccountOverlay');
  setTimeout(() => document.getElementById('delAccountInput')?.focus(), 120);
}

function closeDeleteAccount() {
  closeOverlay('delAccountOverlay');
}

function _syncDelBtn() {
  const input = document.getElementById('delAccountInput');
  const btn   = document.getElementById('delAccountBtn');
  if (!input || !btn) return;
  btn.disabled = (input.value !== _acctNick);
}

async function confirmDeleteAccount() {
  const errEl = document.getElementById('delAccountErr');
  clearError(errEl);

  const user = getCurrentUser();
  if (!user) return;

  const btn = document.getElementById('delAccountBtn');
  btn.disabled    = true;

  const fail = msg => {
    showError(errEl, msg);
    btn.disabled    = false;
    btn.textContent = t('Delete my profile');
  };

  // The profile and the account behind it, email included
  // (delete_my_account); a database trigger clears your name from your seats.
  const { error } = await db.rpc('delete_my_account');
  if (error) return fail(error.message);

  _keepWaiting(_waitingAll().filter(w => w.user !== user.id));   // its games never uploaded (waiting-games.js)
  await db.auth.signOut({ scope: 'local' });   // the account is gone: only this browser is left to clear
  location.href = 'index.html';
}

// ── BETA ──────────────────────────────────────────────────────────────────────
// Join the beta (lang.js): this browser then opens the beta instead of the
// release. Joining from the release goes to the beta's account page, leaving
// from the beta back to the release's.

function _betaSectionHTML() {
  const joined = betaJoined();
  return `
    <div class="section-label">${t('Beta')}</div>
    <p class="acct-note">${joined && IS_BETA
      ? t("You're on the beta: on this browser, DiVilytics always opens here.")
      : t('Try new features before everyone else. Your account and your games are the same on both.')}</p>
    <div class="acct-actions acct-wide"><button class="btn btn-ghost" onclick="setBeta(${!joined})">${joined ? t('Leave the beta') : t('Join the beta')}</button></div>`;
}

function setBeta(join) {
  setBetaJoined(join);   // lang.js
  if (join === IS_BETA) { document.getElementById('betaSection').innerHTML = _betaSectionHTML(); return; }
  goToBeta(join);
}

// ── LINKED IDENTITIES ─────────────────────────────────────────────────────────

function _renderIdentitiesHTML() {
  const off = isOffline(), linkedSet = new Set((_acctIdentities || []).map(i => i.provider));
  const canUnlink = linkedSet.size > 1;  // refuse to remove the last identity

  return (off ? `<p class="modal-hint">${t("You're offline: link or unlink accounts once you're back online.")}</p>` : '') + ACCT_PROVIDERS.map(p => {
    const identity = _acctIdentities?.find(i => i.provider === p.key);
    const isLinked = !!identity;
    const meta     = identity?.identity_data?.email || identity?.email || '';

    let actionHTML;
    if (isLinked) {
      actionHTML = `
        <span class="identity-linked-badge">${t('Linked')}</span>
        <button class="btn btn-ghost btn-sm" ${canUnlink && !off ? '' : 'disabled'} title="${t(canUnlink ? 'Unlink this provider' : 'You need at least one sign-in method')}"
                onclick="unlinkIdentity('${_esc(p.key)}')">${t('Unlink')}</button>
      `;
    } else if (!_acctIdentities) {
      actionHTML = '';
    } else {
      actionHTML = `<button class="btn btn-primary btn-sm" ${off ? 'disabled ' : ''}onclick="linkIdentity('${_esc(p.key)}')">${t('Link')}</button>`;
    }

    return `
      <div class="identity-row">
        <img class="identity-logo" src="${_esc(p.logo)}" alt="">
        <div class="identity-text">
          <div class="identity-name">${_esc(p.label)}</div>
          ${meta ? `<div class="identity-meta">${_esc(meta)}</div>` : ''}
        </div>
        <div class="identity-actions">${actionHTML}</div>
      </div>
    `;
  }).join('');
}

async function linkIdentity(provider) {
  clearError('identitiesErr');
  const { error } = await db.auth.linkIdentity({
    provider,
    options: { redirectTo: window.location.href },
  });
  if (error) {
    // Common case: "Manual linking is not enabled" or provider not configured.
    showError('identitiesErr', error.message);
  }
}

async function unlinkIdentity(provider) {
  clearError('identitiesErr');
  const identity = _acctIdentities.find(i => i.provider === provider);
  if (!identity) return;

  // Safety: never unlink the last identity (would leave the user stranded).
  if (_acctIdentities.length <= 1) {
    showError('identitiesErr', t('You need at least one sign-in method.'));
    return;
  }

  const { error } = await db.auth.unlinkIdentity(identity);
  if (error) {
    showError('identitiesErr', error.message);
    return;
  }

  await _loadIdentities();
  _paintIdentities();
}

// ── BOOT ──────────────────────────────────────────────────────────────────────
init();

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around (ⓘ by the intro): every section of your account, top to
// bottom, as it is (tour.js); nothing changes.
function startAccountTour() {
  const withLabel = sel => () => { const el = document.querySelector(sel); return el ? [el.closest('.acct-section')?.querySelector('.section-label'), el] : []; };
  startTour([
    { el: withLabel('#boxPicker > :first-child'), text: t('Tick the <b>boxes</b> you own: <b>My boxes</b>, in the draw pool and in the filters, then picks only their villains.') },
    ...(IS_BETA ? [{ el: '#pushSection', text: t('<b>Notify me on this device</b>: a new invitation shows up here even with DiVilytics closed. Each phone or computer has its own.') }] : []),
    { el: '#onlineSection', text: t('<b>Online games</b>: each app has a page with a code to paste there, which brings your games to your page.') },
    { el: '#dataSection', text: t('<b>Your data</b>: download your games and your tournaments, or upload games from a CSV file.') },
    { el: '#signInSection', text: t('How you sign in: link both Discord and Google to use either. <b>Sign out</b> is here too.') },
    { el: '#betaSection', text: t('The <b>beta</b>: new features before everyone else, with the same account and games.') },
    { el: '.acct-danger', text: t('<b>Delete profile</b> removes your account for good: your games stay, without your nickname.') },
  ], { id: 'account' });
}
