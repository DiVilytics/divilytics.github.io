// ── STATE ─────────────────────────────────────────────────────────────────────

let pfNick      = '';
let pfGames     = [];   // official games this nickname appeared in
let pfPlayers   = [];   // all players for those games
let pfSolo      = { games: [], players: [] };   // their solo games (solo.js), a world of their own
let pfCharBoxMap  = {};
let pfAllChars  = [];
let pfAch       = new Map();
let pfBoxInfo   = {};
let pfGlobal    = null;
let pfXp        = null;   // their XP, all time (the Leaderboard's), once the games are in
let pfProfile   = undefined;   // the profile the identity was last drawn with
let pfOnFire    = false;  // on their max win streak (render): the avatar's ring is gold
let pfCoAvatars = new Map();   // every co-player's nickname → avatar (Most played with, by the filters)
let pfTournaments = { list: [] };   // the tournaments they organized or played in, their medals (filter-independent)
let pfLoaded    = false;  // the filters show before the games: render() waits for them
// The online apps (ONLINE_APPS): on your own page, with your account
// linked (or a code made), a button per app in the filter panel: on, its
// matches only, those against the AI listed and counted too, unless Excluded
// there; off, All games (AI matches neither counted nor listed).
// No achievements, XP or co-players there.
let pfDv        = {};      // app id → { games, players }, the linked ones
let pfDvMode    = false;   // the app shown, or false: All games
// players.html?app=…, the link an online app gives its players: your own page
// (Sign in first, then back here) with that app's filter on, as soon as the
// data has it (the data kept on the device may be from before the link).
let pfDvWanted  = onlineAppInLink();
let pfNoAi      = false;   // in an app's view, its matches against the AI left out

let pfMode           = 'pct';   // 'chance' (Δ Wins, first) | 'pct' (the default) | 'count' | 'games'
let pfWinsOnly       = false;
let pfAchAll         = false;   // achievements: the earned ones, or (Show all) every one
let pfLocationFilter = null;   // a place tapped on a game they played: the stats and that list
let pfRecLocation    = null;   // one tapped on a game recorded, not played: only that list

// The table size, All / 2p…6p / Solo (size-filter.js), and the period, All
// time / Year / Month (period-filter.js), its menus starting from this player's
// first dated game. They filter the stats, the villain table and the games;
// achievements and Most played with stay all-time. Solo shows the solo games
// only, without achievements or Most played with (solo games have neither).
const size   = createSizeFilter('pfSize', { onChange: () => { if (size.isSolo() && pfDvMode) { pfDvMode = false; _renderApps(); } render(); } });
const period = createPeriodFilter('pfPeriod', { onChange: () => render() });
// The online apps' buttons (_renderApps), kept here: the panel is off the page
// until the stats are drawn.
const appsEl = document.getElementById('pfApps');
const aiEl   = document.getElementById('pfAi');
// All in the filter panel (filter-panel.js), its funnel on a line of its own
// at the top of the stats, saying the filters (render, _pfAttachFilters).
const filters = createFilterPanel({
  sections: [
    { label: t('Players'), el: document.getElementById('pfSize'),   active: () => fpSizeWords(size),     idle: t('All games') },
    { label: t('Period'),  el: document.getElementById('pfPeriod'), active: () => fpPeriodWords(period), idle: t('All time') },
    { label: t('Online games'), el: appsEl, active: () => pfDvMode ? [ONLINE_APPS[pfDvMode]] : [], lineOrder: -1 },
    { label: t('Games against the AI'), el: aiEl, active: () => pfDvMode && pfNoAi ? [t('Without AI')] : [], lineOrder: -1 },
  ],
  onReset: () => { size.set('all'); period.set(null); pfDvWanted = null; pfDvMode = pfNoAi = false; _renderApps(); render(); },
  inline: true,
});
const _FP_ANCHOR = '<div class="fp-anchor" data-fp-anchor></div>';
function _pfAttachFilters() { filters.attach(document.querySelector('#pfRoot [data-fp-anchor]')); }

let pfDisplayLimit   = PF_GAMES_FIRST;   // the games they played
let pfRecordedLimit  = PF_GAMES_FIRST;   // the games they recorded without playing

// ── INIT ──────────────────────────────────────────────────────────────────────

// profile.html: the same page, always your own: no search, no nickname in its
// address, and Sign in first.
const _PF_PENCIL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19z"/><path d="M14.5 6l3.5 3.5"/></svg>';
const MY_PAGE = document.querySelector('main').hasAttribute('data-own');
// players.html with no nickname: your own page on the release; on the beta, no
// player picked (profile.html is yours).
const OWN_FIRST = MY_PAGE || !IS_BETA;

async function init() {
  // The beta: an online app's link (?app=…) is for your own page.
  if (!OWN_FIRST && pfDvWanted) { location.replace(`profile.html${location.search}`); return; }
  setActiveNav('players.html');
  const authReady = initAuth();
  if (!MY_PAGE) _attachPlayerSearch();

  const params = new URLSearchParams(location.search);
  pfNick = MY_PAGE ? '' : (params.get('nick') || '').trim();

  // The nickname in the link is enough for the name, Share and the filters: they
  // show at once, the avatar as soon as the profile arrives, the stats last. Your
  // own page (no nickname in the link) waits for the sign-in, which brings your
  // profile along.
  let profileReady;
  if (pfNick) {
    profileReady = fetchProfile({ nickname: pfNick }, 'avatar_url, default_avatar, created_at');
  } else {
    await authReady;
    const loggedUser    = getCurrentUser();
    const loggedProfile = getCurrentProfile();
    if (loggedUser && loggedProfile?.nickname && OWN_FIRST) {
      pfNick = loggedProfile.nickname;
      profileReady = Promise.resolve(loggedProfile);
      if (!MY_PAGE) history.replaceState(null, '', `players.html?nick=${encodeURIComponent(pfNick)}`);
    } else if (loggedUser && !loggedProfile) {
      document.title = `DiVilytics | ${t('Player')}`;
      document.getElementById('pfRoot').className = '';
      document.getElementById('pfRoot').innerHTML = emptyStateHTML('👤', t('Welcome!'), t('Choose a nickname before you can record games.'),
        `<button class="btn btn-primary btn-sm" onclick="_openNicknameModal(() => location.reload())">${t('Set nickname')}</button>`);
      return;
    } else {
      document.getElementById('pfRoot').className = '';
      document.getElementById('pfRoot').innerHTML = pfDvWanted
        ? emptyStateHTML('👤', t('Your player page'), t('Sign in to see your {app} games.', { app: ONLINE_APPS[pfDvWanted] }),
          `<button class="btn btn-primary btn-sm" type="button" onclick="goToSignIn()">${t('Sign in')}</button>`)
        : MY_PAGE ? emptyStateHTML('👤', t('Your player page'), t('Sign in to see your stats, achievements and games.'),
          `<button class="btn btn-primary btn-sm" type="button" onclick="goToSignIn()">${t('Sign in')}</button>`)
        : emptyStateHTML(IS_BETA ? '👥' : '👤', t('No player selected'), t('Search a nickname above, or tap one on the leaderboard or a game card.'));
      if (!MY_PAGE && !pfDvWanted) {   // the search has its own tour
        const btn = document.getElementById('pfTourBtn');
        btn.disabled = false;
        btn.dataset.tour = 'players';
        btn.classList.toggle('tour-new', !tourSeen('players'));
        if (params.has('tour')) startPlayerTour();
      }
      return;
    }
  }

  document.title = `DiVilytics | ${pfNick}`;
  document.getElementById('pfTourBtn').disabled = false;   // a player on the page: its tour
  _renderIdentity();
  setVisible('pfControls', true);
  profileReady.then(_renderIdentity);

  // A language switch brings back the filters and the games loaded (lang.js).
  const saved = takeViewState();
  if (saved) {
    pfMode = saved.mode; pfWinsOnly = saved.winsOnly; pfLocationFilter = saved.location; pfRecLocation = saved.recLocation || null; pfAchAll = !!saved.achAll;
    size.set(saved.filter);
    size.setLevel(saved.level);
    period.set(saved.period);
    pfDvMode = saved.dv === true ? 'digital-villainous' : saved.dv || false;
    pfNoAi   = !!saved.noAi;
  }
  keepViewState(() => ({
    filter: size.value(), level: size.level(), mode: pfMode, winsOnly: pfWinsOnly, location: pfLocationFilter, recLocation: pfRecLocation, achAll: pfAchAll,
    period: period.get(), limit: pfDisplayLimit, dv: pfDvMode, noAi: pfNoAi,
  }));

  const [chars, boxInfo] = await Promise.all([loadCharacters(), loadBoxInfo(), authReady]);
  tournamentSetPaces(Object.fromEntries(chars.map(c => [c.name, c.pace || null])));   // a tournament's Wins by pace (its medals here)
  pfAllChars   = chars;
  pfBoxInfo    = boxInfo || {};
  pfCharBoxMap = Object.fromEntries(chars.map(c => [c.name, c.box]));

  await load();
  if (saved?.limit > pfDisplayLimit && document.getElementById('pfGamesList')) {
    pfDisplayLimit = saved.limit;
    _renderGamesList();
  }
  if (params.has('tour')) startPlayerTour({ fromLink: true });
}

// The avatar (bigger, as a villain's portrait: .identity-lg) beside three
// lines, the nickname, "Since" and their total XP; then Share. Called first
// without the profile: an empty circle holds the avatar's place and blank
// lines the others', so nothing moves when they arrive. A name without a
// profile gets the default avatar and a blank "Since".
function _renderIdentity(profile) {
  pfProfile = profile;
  const avatar = profile === undefined
    ? '<span class="player-avatar-lg pf-avatar-ph"></span>'
    : avatarHTML(resolveAvatar(profile), { cls: 'player-avatar-lg', extraClass: `zoomable${pfOnFire ? ' on-fire' : ''}`, id: 'pfAvatar', lightbox: true });
  const since = profile?.created_at ? t('Since {date}', { date: fmtDateShort(profile.created_at) }) : '&nbsp;';
  const xp    = pfXp ? `<span class="pf-xp">${t('{n} XP', { n: pfXp })}</span>` : '&nbsp;';
  // Drawn again only when it reads differently (the same avatar not loaded again).
  // Under it, as a villain's Guide · Decks · F.A.Q.: their achievements and
  // tournaments, all time, each in its sheet (the page below follows the filters).
  const ach = pfLoaded ? achievementsCount({ ach: pfAch, chars: pfAllChars, boxInfo: pfBoxInfo, global: pfGlobal }) : null;
  const links = [
    ach && `<span class="char-meta-item"><button class="char-guide-link" type="button" onclick="openPfAchievements()">${t('Achievements')} ${ach.earned} / ${ach.total} ›</button></span>`,
    // Always there, grayed with none: the same line on every player.
    pfLoaded && `<span class="char-meta-item"><button class="char-guide-link" type="button" onclick="openPfTournaments()"${pfTournaments.list?.length ? '' : ' disabled'}>${t('Tournaments')} ${pfTournaments.list?.length || 0} ›</button></span>`,
  ].filter(Boolean).join('');
  const html =
    `<div class="pf-identity-row">
      <span class="pf-identity identity-lg">${avatar}<span class="pf-name-block"><span class="pf-nick">${_esc(pfNick)}</span><span class="pf-since">${since}</span><span class="pf-since">${xp}</span></span></span>
      <span class="pf-btns">${MY_PAGE ? `<button class="btn btn-ghost qr-btn" type="button" onclick="openProfileEdit()" title="${t('Edit avatar and nickname')}" aria-label="${t('Edit avatar and nickname')}">${_PF_PENCIL}</button>` : ''}${qrBtnHTML('showProfileQR()', t('Share'))}</span>
    </div>${links ? `<p class="char-meta pf-links"><span class="char-meta-row">${links}</span></p>` : ''}`;
  if (html === _pfIdentityHTML) return;
  _pfIdentityHTML = html;
  document.getElementById('pfIdentity').innerHTML = html;
}
let _pfIdentityHTML = '';

// Your own page's pencil: your avatar and nickname, in a sheet (profile-edit.js).
function openProfileEdit() {
  if (!getCurrentProfile()) return;
  onAvatarSaved   = () => _renderIdentity({ ...pfProfile, avatar_url: getCurrentProfile().avatar_url });
  onNicknameSaved = () => location.reload();   // the whole page goes by it
  document.getElementById('pfEdit').innerHTML = profileEditHTML();
  startProfileEdit();
  openOverlay('pfEditOverlay');
}

// The page from the data kept on the device for this player (keptData,
// db.js): drawn at once, fully working; then fetched again behind, and drawn
// again only if it changed. The first time, it waits for it.
async function load() {
  const me   = getCurrentUser();
  const own  = !!(me && getCurrentProfile()?.nickname === pfNick);
  const key  = `pf:${pfNick}:${own ? 'own' : ''}:${LANG}`;   // the tournaments' organizers listed in the language
  const kept = await keptData(key);
  if (kept) _showPlayer(kept.value, own);
  let error = null;
  const fresh = freshData(key, async () => {
    const d = await _fetchPlayer(own);
    if (d?.error) { error = d.error; return null; }
    return d;
  }, kept).then(d => {
    if (d) _showPlayer(d, own);
    else if (!kept) {
      setVisible('pfControls', false);
      document.getElementById('pfRoot').className = '';
      document.getElementById('pfRoot').innerHTML = loadErrorHTML(t("Couldn't load the games"), error);
    }
  });
  if (!kept) await fresh;
}

// Everything the page shows of a player: their profile, the games they played
// and the games they recorded, also those without their villain claimed (no 👤
// in New Game, a claim released, a tournament's they organized: those go in a
// list of their own, render), with their players and tournament tags; their
// online apps' links (your own page), friends and tournaments. In a set
// order, so the same data reads the same. { error } if the games can't load.
async function _fetchPlayer(own) {
  const me        = getCurrentUser();
  const profile   = await fetchProfile({ nickname: pfNick }, 'id, avatar_url, default_avatar, created_at');
  const creatorId = own ? me.id : profile?.id;
  const [{ rows: myRows, error }, created] = await Promise.all([
    _fetchAllRows(() => db.from('game_players').select('game_id').eq('nickname', pfNick)),
    creatorId ? _fetchAllRows(() => db.from('games').select('id').eq('created_by', creatorId)) : null,
  ]);
  if (error) return { error };

  const gameIds = [...new Set(myRows.map(r => r.game_id).concat((created?.rows || []).map(r => r.id)))];
  const all = await fetchGamesWithPlayers(gameIds, { orderByPlayedAtDesc: true, variant: 'any' });
  await attachTournaments(all.games);   // their cards' tournament tag
  all.players.sort((a, b) => String(a.game_id).localeCompare(String(b.game_id)) || a.position - b.position);
  // The online apps with a filter of their own, in ONLINE_APPS' order: yours,
  // linked; anyone else's, with games of theirs from it (as in the Game Log).
  let dvLinked = [];
  if (own) {
    const [dv, code] = await Promise.all([
      IS_BETA ? db.from('pending_players').select('id').eq('origin', 'digital-villainous').eq('user_id', me.id).maybeSingle() : {},
      db.from('play_codes').select('code').is('revoked_at', null).maybeSingle(),
    ]);
    if (dv.data) dvLinked.push('digital-villainous');
    if (code.data) dvLinked.push('villainous-online');
  }
  if (!dvLinked.includes('villainous-online') && all.games.some(g => g.source === 'villainous-online')) dvLinked.push('villainous-online');
  const players = gamesOfVariant(all).players;
  const [friends, tournaments] = await Promise.all([_loadFriends(players), _loadTournaments(profile?.id)]);
  for (const x of tournaments.list) x.tour.tournament_organizers?.sort((a, b) => String(a.user_id).localeCompare(String(b.user_id)));
  return { profile, all, dvLinked, friends, tournaments };
}

// Draws the page from a player's data (_fetchPlayer).
function _showPlayer({ profile, all, dvLinked, friends, tournaments }, own) {
  pfProfile = profile;
  const { games, players } = gamesOfVariant(all);
  pfGames   = games;
  pfPlayers = players;
  pfSolo    = gamesOfVariant(all, 'solo');
  _loadDv(all, dvLinked);
  pfAch     = computeCharacterAchievements(players.filter(p => p.nickname === pfNick));
  pfGlobal  = computeGlobalAchievements(games, players, p => p.nickname === pfNick, pfAllChars);
  // Total XP, all time whatever the filters, as on the Leaderboard: every
  // official game with their villain claimed, plus their achievements.
  const claims = {};
  for (const p of players) if (p.nickname) claims[p.game_id] = (claims[p.game_id] || 0) + 1;
  pfXp = players.filter(p => p.nickname === pfNick).reduce((sum, p) => sum + gameXp(claims[p.game_id], p.is_winner), 0)
       + achievementXp(pfAch, pfAllChars, pfBoxInfo, pfGlobal);
  pfCoAvatars   = new Map(friends && !Array.isArray(friends) ? Object.entries(friends) : []);   // an array: kept before 2026-12-16
  pfTournaments = tournaments;
  pfLoaded  = true;
  _renderIdentity(pfProfile);
  // Oldest first: the games come newest first, undated ones last.
  period.setFirst(all.games.map(g => g.played_at).filter(Boolean).sort()[0] || null);

  document.getElementById('pfRoot').className = '';

  // If we just came back from opening a game, scroll that card into view once
  // the list has rendered.
  try {
    _pfScrollToId = sessionStorage.getItem('pfReturnGameId');
    if (_pfScrollToId) sessionStorage.removeItem('pfReturnGameId');
  } catch (_) { _pfScrollToId = null; }

  render();
}

// The online apps: the player's matches on each one (_fetchPlayer's dvLinked),
// AI included, and their buttons.
function _loadDv(all, linked) {
  if (!Array.isArray(linked)) linked = linked ? ['digital-villainous'] : [];   // true: kept before 2026-12-25
  pfDv = Object.fromEntries(linked.map(app => {
    const ids = new Set(all.games.filter(g => g.source === app).map(g => g.id));
    return [app, { games: all.games.filter(g => ids.has(g.id)), players: all.players.filter(p => ids.has(p.game_id)) }];
  }));
  if (pfDv[pfDvWanted]) { pfDvMode = pfDvWanted; pfDvWanted = null; }
  if (!pfDv[pfDvMode]) pfDvMode = false;
  _renderApps();
}

// The filter panel's Online games: a button per app, on or off (the section
// hidden with none linked); on, with matches against the AI, a row under it
// for them: Included | Excluded.
function _renderApps() {
  const apps = Object.keys(pfDv);
  appsEl.closest('.fp-sec').classList.toggle('hidden', !apps.length);
  appsEl.innerHTML = apps.map(id =>
    `<button class="pill pill-narrows${pfDvMode === id ? ' on' : ''}" type="button" aria-pressed="${pfDvMode === id}" onclick="pfSetDv(${pfDvMode === id ? false : `'${id}'`})">${ONLINE_APPS[id]}</button>`).join('');
  aiEl.closest('.fp-sec').classList.toggle('hidden', !(pfDvMode && pfDv[pfDvMode].games.some(g => g.variant === 'ai')));
  aiEl.innerHTML = fpAiPillsHTML(pfNoAi, 'pfPickNoAi');
}

function pfSetDv(on) {
  pfDvWanted = null;
  pfDvMode = on;
  pfNoAi   = false;
  if (on && size.isSolo()) size.set('all');
  _renderApps();
  render();
}

function pfPickNoAi(on) {
  if (on === pfNoAi) return;
  pfNoAi = on;
  _renderApps();
  render();
}

// The avatars of everyone this player sat with (Most played with picks its
// five by the filters, _topCoPlayers): nickname → avatar.
async function _loadFriends(players) {
  const myGameIds = new Set(players.filter(p => p.nickname === pfNick).map(p => p.game_id));
  const nicks = [...new Set(players.filter(p => p.nickname && p.nickname !== pfNick && myGameIds.has(p.game_id)).map(p => p.nickname))];
  if (!nicks.length) return {};
  const rows = await _fetchInChunks(nicks, ch => db.from('profiles').select('nickname, avatar_url, default_avatar').in('nickname', ch)).catch(() => []);
  return Object.fromEntries(rows.map(p => [p.nickname, resolveAvatar(p)]));   // plain, as the data kept on the device
}

// The five they played with most in these games (the filters'): [{ nick, games, avatar }].
function _topCoPlayers(players, gameIds) {
  const tally = new Map();   // co-player nickname → shared game count
  for (const p of players) {
    if (!p.nickname || p.nickname === pfNick || !gameIds.has(p.game_id)) continue;
    tally.set(p.nickname, (tally.get(p.nickname) || 0) + 1);
  }
  return [...tally.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([nick, games]) => ({ nick, games, avatar: pfCoAvatars.get(nick) || 'asset/players/default.svg' }));
}

// The tournaments this player organized or played in (a name they claimed),
// newest first, with their final place in the finished ones they played (by
// the tournament's own rules, tournament-rules.js): { list, medals: [gold,
// silver, bronze], played }. Nothing when there are none or they can't load.
async function _loadTournaments(profileId) {
  const none = { list: [], medals: [0, 0, 0], played: 0 };
  try {
    const prof = profileId ? { id: profileId } : null;
    if (!prof) return none;
    const [org, played] = await Promise.all([
      db.from('tournament_organizers').select('tournament_id').eq('user_id', prof.id),
      db.from('tournament_players').select('id, tournament_id').eq('user_id', prof.id),
    ]);
    const myPlayer  = new Map((played.data || []).map(r => [r.tournament_id, r.id]));
    const organized = new Set((org.data || []).map(r => r.tournament_id));
    const ids       = [...new Set([...organized, ...myPlayer.keys()])];
    const tours     = ids.length ? (await db.from('tournaments').select('*, tournament_players!tournament_players_tournament_id_fkey(count), tournament_organizers(user_id, added_at)').in('id', ids)).data || [] : [];
    // The organizers of the ones they only played, by nickname, the longest-standing first.
    const orgsOf = x => (x.tournament_organizers || []).slice().sort((a, b) => a.added_at.localeCompare(b.added_at)).map(o => o.user_id);
    const orgIds = [...new Set(tours.filter(x => !organized.has(x.id)).flatMap(orgsOf))];
    const nicks  = new Map();
    if (orgIds.length) {
      const { data } = await db.from('profiles').select('id, nickname').in('id', orgIds);
      for (const p of data || []) nicks.set(p.id, p.nickname);
    }
    const names = x => new Intl.ListFormat(LOCALE, { type: 'conjunction' }).format(orgsOf(x).map(id => nicks.get(id)).filter(Boolean));

    // Final places: the finished tournaments they played, ranked from their tables.
    const ranks    = new Map();
    const finished = tours.filter(x => x.finished_at && myPlayer.has(x.id));
    if (finished.length) {
      const rows = await _fetchInChunks(finished.map(x => x.id), chunk => db.from('tournament_tables')
        .select('tournament_id, stage, saved_at, tournament_seats(player_id, position, place, dropped, character)').in('tournament_id', chunk));
      for (const tour of finished) {
        const tables = rows.filter(r => r.tournament_id === tour.id).map(r => ({ ...r, seats: r.tournament_seats || [] }));
        const me = tournamentStandings(tour, tables).find(r => r.player_id === myPlayer.get(tour.id));
        if (me) ranks.set(tour.id, me.rank);
      }
    }
    const medals = [1, 2, 3].map(n => [...ranks.values()].filter(r => r === n).length);

    const list = tours.map(x => organized.has(x.id) ? { tour: x, isOrganizer: true } : { tour: x, organizer: names(x) })
     .map(x => ({ ...x, rank: ranks.get(x.tour.id) || null, played: myPlayer.has(x.tour.id) }))
     .sort((a, b) => b.tour.created_at.localeCompare(a.tour.created_at));
    return { list, medals, played: myPlayer.size };
  } catch (_) {
    return none;
  }
}

// The tournaments, as the games: those they played (organized or not), with
// the medals and tournaments played as stat boxes, then those they organized
// without playing; the cards of the tournaments page (game-card.js).
function _tournamentsSectionHTML() {
  const list = pfTournaments.list || [];
  const played = list.filter(x => x.played), organized = list.filter(x => !x.played);
  const [gold, silver, bronze] = pfTournaments.medals || [0, 0, 0];
  const cards = xs => `<div class="tn-list">${xs.map(x => tournamentCardHTML(x.tour, x)).join('')}</div>`;
  return `
    ${played.length ? `
      <div class="summary tn-summary">${statBoxesHTML([
        { val: gold,   lbl: `<span class="tn-medal">${TOURNAMENT_MEDALS[0]}</span>` },
        { val: silver, lbl: `<span class="tn-medal">${TOURNAMENT_MEDALS[1]}</span>` },
        { val: bronze, lbl: `<span class="tn-medal">${TOURNAMENT_MEDALS[2]}</span>` },
        { val: pfTournaments.played, lbl: t('Played') },
      ])}</div>
      ${cards(played)}` : ''}
    ${organized.length ? `
      <div class="pf-games-header"><span class="pf-games-title">${t('Organized, not played')}</span></div>
      ${cards(organized)}` : ''}`;
}

// The "Played with" section: a ranked list of the top co-players. Empty string
// when this player has no nicknamed co-players (solo / all-unclaimed opponents).
function _friendsSectionHTML(top) {
  if (!top.length) return '';
  const rows = top.map((f, i) => `
    <a class="pf-friend" href="players.html?nick=${encodeURIComponent(f.nick)}">
      <span class="pf-friend-rank">${i + 1}</span>
      ${playerAvatarHTML(f.avatar)}
      <span class="pf-friend-nick">${_esc(f.nick)}</span>
      <span class="pf-friend-count">${tn(f.games, '{n} game', '{n} games')}</span>
    </a>`).join('');
  return `
    <div class="pf-games-header"><span class="pf-games-title">${t('Most played with')}</span></div>
    <div class="pf-friends">${rows}</div>`;
}

// The achievements: the earned ones, or every one with Show all (the pill in
// their header, like Wins only on the games).
function _achievementsHTML() {
  return achievementsSectionHTML({
    ach: pfAch, chars: pfAllChars, boxInfo: pfBoxInfo, global: pfGlobal,
    onlyEarned: !pfAchAll,
    header: (earned, total) => `
      <div class="pf-games-header">
        <span class="pf-games-title">${earned} / ${total}</span>
        <button class="pill${pfAchAll ? ' on' : ''}" onclick="pfToggleAchAll()" type="button">${t('Show all')}</button>
      </div>`,
  });
}

function openPfAchievements() {
  document.getElementById('pfAchTitle').textContent = `${t('Achievements')} | ${pfNick}`;
  document.getElementById('pfAch').innerHTML = _achievementsHTML();
  openOverlay('pfAchOverlay');
}

function openPfTournaments() {
  document.getElementById('pfToursTitle').textContent = `${t('Tournaments')} | ${pfNick}`;
  document.getElementById('pfTours').innerHTML = _tournamentsSectionHTML();
  openOverlay('pfToursOverlay');
}

function pfToggleAchAll() {
  pfAchAll = !pfAchAll;
  const box = document.getElementById('pfAch');
  if (box) box.innerHTML = _achievementsHTML();
}

// ── CONTROLS ──────────────────────────────────────────────────────────────────

function pfSetMode(m) {
  pfMode = m;
  render();
}

function pfToggleWinsOnly() {
  pfWinsOnly = !pfWinsOnly;
  const btn = document.getElementById('pfWinsOnlyBtn');
  if (btn) btn.classList.toggle('on', pfWinsOnly);
  pfDisplayLimit = PF_GAMES_FIRST;
  _renderGamesList();
}

function pfJump(ev) {
  ev.preventDefault();
  const v = document.getElementById('pfJumpInput').value.trim();
  if (!v) return false;
  location.href = `players.html?nick=${encodeURIComponent(v)}`;
  return false;
}

function _attachPlayerSearch() {
  const goTo = nick => { location.href = `players.html?nick=${encodeURIComponent(nick)}`; };
  attachSearchBox({
    inputId:    'pfJumpInput',
    dropdownId: 'pfDropdown',
    debounceMs: 200,
    fetchOptions: dbSearchSource(q => db
      .from('profiles')
      .select('nickname, avatar_url, default_avatar')
      .ilike('nickname', `${q}%`)
      .not('nickname', 'is', null)
      .limit(8)),
    renderOption: p => `
      <div class="cs-option" data-nick="${_esc(p.nickname)}">
        ${playerAvatarHTML(resolveAvatar(p))}
        <span>${_esc(p.nickname)}</span>
      </div>`,
    onSelect:      opt => goTo(opt.dataset.nick),
    onDirectEnter: v   => goTo(v),
  });
}

// The games the page is showing: the official ones, or on Solo the solo ones
// of the level picked, or an online app's (its AI ones Excluded: those between people).
const _pfSolo = () => size.isSolo() && !pfDvMode;
const _pfData = () => pfDvMode ? (pfNoAi ? gamesOfVariant(pfDv[pfDvMode]) : pfDv[pfDvMode]) : _pfSolo() ? soloOfLevel(pfSolo, size.level()) : { games: pfGames, players: pfPlayers };

// The games the filters keep, with a place (the played games' by default;
// the recorded list passes its own).
function pfFilteredGameIds(data = _pfData(), location = pfLocationFilter) {
  let { games, players } = data;
  const n = size.value();
  if (typeof n === 'number') {
    const countMap = {};
    for (const p of players) countMap[p.game_id] = (countMap[p.game_id] || 0) + 1;
    games = games.filter(g => countMap[g.id] === n);
  }
  if (location) games = games.filter(g => g.location === location);
  if (!period.isAll()) {
    const { from_ts, to_ts } = period.range();
    const from = new Date(from_ts), to = new Date(to_ts);
    games = games.filter(g => g.played_at && new Date(g.played_at) >= from && new Date(g.played_at) < to);
  }
  return new Set(games.map(g => g.id));
}

function pfSetLocationFilter(loc) {
  pfLocationFilter = pfLocationFilter === loc ? null : loc;
  render();
}

function pfClearLocationFilter() {
  pfLocationFilter = null;
  render();
}

function pfSetRecLocation(loc) {
  pfRecLocation = pfRecLocation === loc ? null : loc;
  render();
}

function pfClearRecLocation() {
  pfRecLocation = null;
  render();
}

// ── RENDER ────────────────────────────────────────────────────────────────────

// No official games: those against the AI on an online app, which don't count
// here, one tap away (the filter panel's Online games).
function _noGamesHTML() {
  const apps = Object.keys(pfDv).filter(id => pfDv[id].games.length);
  return emptyStateHTML('⚔️', t('No games yet'), t("{nick} hasn't played any recorded games.", { nick: _esc(pfNick) }),
    apps.map(id => `<button class="btn btn-ghost btn-sm" type="button" onclick="pfSetDv('${id}')">${t('{app} games', { app: ONLINE_APPS[id] })}</button>`).join(' '));
}

function render() {
  if (!pfLoaded) return;
  pfDisplayLimit  = PF_GAMES_FIRST;
  pfRecordedLimit = PF_GAMES_FIRST;
  const root = document.getElementById('pfRoot');

  const solo    = _pfSolo();
  const data    = _pfData();
  const keepIds = pfFilteredGameIds();
  const games   = data.games.filter(g => keepIds.has(g.id));
  const mine    = data.players.filter(p => keepIds.has(p.game_id) && p.nickname === pfNick);

  const wins   = mine.filter(p => p.is_winner).length;
  const nGames = mine.length;
  const winPct = nGames ? Math.round((wins / nGames) * 100) : 0;

  // Longest run of consecutive wins, chronological, within the current filter.
  const atById = {};
  for (const g of data.games) atById[g.id] = g.played_at;
  let bestStreak = 0, streakRun = 0;
  for (const p of [...mine].sort((a, b) => new Date(atById[a.game_id]) - new Date(atById[b.game_id]))) {
    if (p.is_winner) { streakRun++; if (streakRun > bestStreak) bestStreak = streakRun; }
    else streakRun = 0;
  }
  // The loop ends on the latest game, so streakRun is the current streak. When it
  // equals the best one the player is on their record run right now: only said
  // for a period that reaches today (All time, this year, this month).
  const { to_ts } = period.range();
  const reachesToday = !to_ts || new Date(to_ts) > new Date();
  const onBestStreak = reachesToday && bestStreak > 0 && streakRun === bestStreak;
  // On fire: the avatar's ring turns gold with the Wins (streak) box.
  pfOnFire = onBestStreak;
  document.getElementById('pfAvatar')?.classList.toggle('on-fire', pfOnFire);

  // Δ Wins (chanceDelta, stats-table.js): each game by its number of players,
  // shown from the % Wins minimum, as on the Leaderboard. Not on Solo.
  const seatsIn = {};
  for (const p of data.players) seatsIn[p.game_id] = (seatsIn[p.game_id] || 0) + 1;
  const chance = { wins, exp: 0, vari: 0 };
  for (const p of mine) { const k = seatsIn[p.game_id]; if (k >= 2) { chance.exp += 1 / k; chance.vari += 1 / k * (1 - 1 / k); } }
  const chanceBox = nGames >= MIN_GAMES_FOR_PCT
    ? { chance: fmtChance(chanceDelta(chance)) }
    : { chanceTitle: t('Shown from {n} games.', { n: MIN_GAMES_FOR_PCT }) };

  const avgDur   = avg(games.map(g => g.duration_minutes));
  // Solo: the rounds of the games won (a lost one runs to its last round).
  const wonIds   = solo && soloWonIds(mine);
  const avgTurns = avg((solo ? games.filter(g => wonIds.has(g.id)) : games).map(g => g.num_turns));

  setAchievementsContext({
    ach: pfAch, chars: pfAllChars, boxInfo: pfBoxInfo, global: pfGlobal,
    title: pfNick ? `${t('Achievements')} | ${pfNick}` : t('Achievements'),
  });
  const own     = solo || pfDvMode;   // a world of its own: no Most played with

  const soloHint = solo ? soloHintHTML() : '';
  const friends  = own ? '' : _friendsSectionHTML(_topCoPlayers(data.players, new Set(mine.map(p => p.game_id))));

  // The games, under everything else, in two lists (_renderGamesList): those
  // they played, a villain claimed whoever recorded them, then those they
  // recorded without playing. Each list has its own place (its pill on top):
  // the played games' also filters the stats, the recorded ones' only them.
  const playedAll = new Set(data.players.filter(p => p.nickname === pfNick).map(p => p.game_id));
  const recKeep   = pfFilteredGameIds(data, null);   // the recorded list's games, but for its place
  const nRecorded = data.games.filter(g => recKeep.has(g.id) && !playedAll.has(g.id)).length;
  const locPill   = pfLocationFilter ? `<div class="pf-loc-pill">${locationFilterPillHTML(`📍 ${pfLocationFilter}`, 'pfClearLocationFilter')}</div>` : '';
  const recPill   = pfRecLocation ? `<div class="pf-loc-pill">${locationFilterPillHTML(`📍 ${pfRecLocation}`, 'pfClearRecLocation')}</div>` : '';
  const gamesSection = `
    ${mine.length ? `<div class="pf-games-header">
      <span class="pf-games-title">${t('Games')}</span>
      <button class="pill win${pfWinsOnly ? ' on' : ''}" id="pfWinsOnlyBtn" onclick="pfToggleWinsOnly()" type="button">👑 ${t('Wins only')}</button>
    </div>
    ${locPill}
    <div class="games-list" id="pfGamesList"></div>` : ''}
    ${nRecorded ? `<div class="pf-games-header">
      <span class="pf-games-title">${t('Recorded, not played')}</span>
    </div>
    ${recPill}
    <div class="games-list" id="pfRecordedList"></div>` : ''}`;

  // Only games recorded without playing: no stats, just those. (With a played
  // games' place on, its pill stays: the sentence below.)
  if (!nGames && !solo && nRecorded && !pfLocationFilter) {
    root.innerHTML = `${_FP_ANCHOR}${gamesSection}`;
    _pfAttachFilters();
    _renderGamesList(keepIds);
    return;
  }

  // No games: the sentence takes the place of the stats, the filters stay. A
  // player who never played has no achievements to show either.
  if (!nGames) {
    root.innerHTML = solo && !pfSolo.games.length
      ? _FP_ANCHOR + soloHint + emptyStateHTML('⚔️', t('No solo games yet'), t("{nick} hasn't recorded any solo games.", { nick: _esc(pfNick) }))
      : data.games.length || solo
      ? `${_FP_ANCHOR}${soloHint}${locPill}${emptyStateHTML('🔍', t('No games for this filter'), t('Try adjusting the filters.'))}`
      : _FP_ANCHOR + (pfDvMode ? emptyStateHTML('⚔️', t('No games yet'), t('No {app} games so far.', { app: ONLINE_APPS[pfDvMode] })) : _noGamesHTML());
    _pfAttachFilters();
    return;
  }

  // Character tally
  // Each villain's games and wins, and for Δ Wins its chances: 1/k a game at k
  // players (seatsIn, the summary's).
  const charMap = {};
  for (const p of mine) {
    if (!charMap[p.character]) charMap[p.character] = { character: p.character, games: 0, wins: 0, exp: 0, vari: 0 };
    const r = charMap[p.character], k = seatsIn[p.game_id];
    r.games++;
    if (p.is_winner) r.wins++;
    if (k >= 2) { r.exp += 1 / k; r.vari += 1 / k * (1 - 1 / k); }
  }
  const charRows = Object.values(charMap);
  // Δ Wins first (not on Solo), % Wins the default; Δ Wins ranks a villain
  // from the % Wins minimum (one win at a table of 5 is already +2.0), the
  // others under the divider.
  const mode = solo && pfMode === 'chance' ? 'pct' : pfMode;
  const minGames = mode === 'chance' ? MIN_GAMES_FOR_PCT : 0;

  root.innerHTML = `
    ${_FP_ANCHOR}
    ${soloHint}
    <div class="summary">
      ${summaryBoxesHTML({ games: nGames, wins, dur: avgDur, turns: avgTurns, solo, streak: bestStreak, hot: onBestStreak, ...chanceBox })}
    </div>

    ${statModeHintHTML(mode)}
    ${mode === 'chance' ? chanceHintHTML() : ''}
    ${mode === 'chance' && charRows.some(r => r.games < minGames) ? `<p class="results-hint">${t('Ranked only with at least {n} games.', { n: minGames })}</p>` : ''}

    ${renderStatTableHTML(charRows, {
      mode,
      minGames,
      headLabel:   t('Villain'),
      getKey:      r   => r.character,
      getName:     villainName,
      getNameHTML: villainNameInline,
      getHref:     key => `villains.html?vil=${encodeURIComponent(key)}`,
      getIdentity: key => charImgHTML(key),
      getSub:      key => pfCharBoxMap[key],
      getSubHref:  key => pfCharBoxMap[key] ? `villains.html?box=${boxAnchorId(pfCharBoxMap[key])}` : '',
      wrapClass:   'mb-1-25',
      modeSelect:  statModeSelectHTML(mode, 'pfSetMode', { chance: !solo }),
    })}

    ${friends}

    ${gamesSection}
  `;

  _pfAttachFilters();
  _renderGamesList(keepIds);
}

let _pfScrollToId = null;

// Both lists of games (render): played (Wins only applies) and recorded
// without playing, each PF_GAMES_FIRST, then PF_GAMES_MORE at a time.
function _renderGamesList(keepIds = pfFilteredGameIds()) {
  const data   = _pfData();
  const recIds = pfFilteredGameIds(data, pfRecLocation);   // the recorded list's own place
  const mine   = data.players.filter(p => p.nickname === pfNick);
  const played = new Set(mine.map(p => p.game_id));
  const won    = new Set(mine.filter(p => p.is_winner).map(p => p.game_id));
  // Pre-group players by game_id so each card is an O(1) lookup, not an O(n) scan.
  const byGame = {};
  for (const p of data.players) (byGame[p.game_id] ||= []).push(p);
  pfDisplayLimit  = _fillGamesList('pfGamesList', data.games.filter(g => keepIds.has(g.id) && played.has(g.id) && (!pfWinsOnly || won.has(g.id))), byGame, pfDisplayLimit, pfLoadMore, pfSetLocationFilter);
  pfRecordedLimit = _fillGamesList('pfRecordedList', data.games.filter(g => recIds.has(g.id) && !played.has(g.id)), byGame, pfRecordedLimit, pfLoadMoreRecorded, pfSetRecLocation);

  if (_pfScrollToId) {
    const target = _pfScrollToId;
    _pfScrollToId = null;
    requestAnimationFrame(() => {
      document.getElementById(`pf-game-${target}`)?.scrollIntoView({ block: 'center' });
    });
  }
}

// One list's cards, up to `limit`, then Load more (onMore); returns the
// limit, grown to reach the game being returned to (_pfScrollToId).
function _fillGamesList(id, games, byGame, limit, onMore, onLocation) {
  const list = document.getElementById(id);
  if (!list) return limit;
  if (_pfScrollToId) {
    const idx = games.findIndex(g => g.id === _pfScrollToId);
    if (idx >= limit) limit = PF_GAMES_FIRST + Math.ceil((idx + 1 - PF_GAMES_FIRST) / PF_GAMES_MORE) * PF_GAMES_MORE;
  }
  const visible = games.slice(0, limit);
  list.innerHTML = '';
  for (const g of visible) list.appendChild(buildProfileCard(g, sortGamePlayers(byGame[g.id] || []), onLocation));
  layoutGameCardMeta(list);
  if (games.length > visible.length) appendLoadMore(list, onMore);
  return limit;
}

function pfLoadMore() {
  pfDisplayLimit += PF_GAMES_MORE;
  _renderGamesList();
}
function pfLoadMoreRecorded() {
  pfRecordedLimit += PF_GAMES_MORE;
  _renderGamesList();
}
function buildProfileCard(g, gp, onLocationClick) {
  const actions = gameCardActionsHTML(g, gp, { onOpen: 'pfRememberReturn', onDeleted: 'load' });   // game-card.js
  const me = getCurrentUser();
  const card = buildGameCard(g, gp, { isSelf: p => me && p.user_id === me.id, actions, onLocationClick, layout: 'rows', soloLabel: !_pfSolo() });
  card.id = `pf-game-${g.id}`;   // so we can scroll back to it after opening a game
  return card;
}

// ── GAME ACTIONS ──────────────────────────────────────────────────────────────

// Remember which game we're opening so we can scroll back to it on return.
function pfRememberReturn(id) {
  try { sessionStorage.setItem('pfReturnGameId', id); } catch (_) {}
}

// ── SHARE PROFILE QR ─────────────────────────────────────────────────────────

function showProfileQR() {
  if (!pfNick) return;
  const title = document.getElementById('pfQrTitle');
  if (title) title.textContent = t('Share {nick}', { nick: pfNick });
  showQRModal(shareUrl(`players.html?nick=${encodeURIComponent(pfNick)}`), 'pfQrCode', 'pfQrOverlay');
}

function closeProfileQR() {
  closeOverlay('pfQrOverlay');
}

// The achievement detail overlay handlers (_showAchDetail / _showBoxDetail /
// _showGlobalDetail / _closeAchOverlay) are shared from achievements.js and read
// the context set via setAchievementsContext() in render().

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around (ⓘ by the intro, grayed while the page loads): the
// page shown, yours signed in or the one visited (tour.js), or with no player
// the search (tour id 'players'). ?tour starts it; at its end a player's such
// link goes back where it came from.
function startPlayerTour({ fromLink = false } = {}) {
  if (!pfNick) return MY_PAGE ? undefined : startTour([
    { el: '.page-header .cs-search', text: t('Search any player by nickname.') },
    { el: '#pfRoot', text: t('The player picked opens here: their stats, villains, achievements, tournaments and games, with a tour of its own. A nickname tapped on the leaderboard or a game card opens it too.') },
  ], { id: 'players' });
  const showFilters = open => () => filters.show(open);
  const withHeader = sel => () => { const el = document.querySelector(sel); return el ? [el.previousElementSibling, el] : []; };
  startTour([
    ...MY_PAGE ? [] : [{ el: '.page-header .cs-search', prep: showFilters(false), text: t('Search any player by nickname.') }],
    { el: '.pf-identity-row', prep: showFilters(false), text: t('The player: tap the avatar to enlarge it, since when they\'re on DiVilytics, their XP. The QR code\'s icon shares their page.') + (MY_PAGE ? ' ' + t('The pencil changes your <b>avatar</b> (an image, or one you build) and your <b>nickname</b>.') : '') },
    { el: '#pfIdentity .pf-links', prep: showFilters(false), text: t('Their <b>achievements</b>, each worth XP, and their <b>tournaments</b>, with their medals: all time, each in its own sheet.') },
    { el: ['#pfRoot .fp-row', '#pfRoot .fp-panel'], prep: showFilters(true), text: t('The <b>filters</b>: the number of players (or Solo), the year or the month. Everything below follows them.') + (Object.keys(pfDv).length ? ' ' + t('<b>Online games</b> shows only the games of an online app.') : '') },
    { el: '#pfRoot .summary', prep: showFilters(false), text: t('Their games: how many, how long, their wins (and their longest streak).') },
    { el: ['#pfRoot .lb-table .lb-head', '#pfRoot .lb-table .lb-row'], prep: showFilters(false), text: t('The villains they played, with their results; the column\'s menu picks the number shown. A villain opens its page.') },
    { el: withHeader('#pfRoot .pf-friends'), prep: showFilters(false), text: t('Who they played with most in these games. A name opens that player\'s page.') },
    { el: () => [document.getElementById('pfGamesList')?.previousElementSibling, document.querySelector('#pfGamesList > *')], prep: showFilters(false), text: t('Their games, newest first; <b>👑 Wins only</b> keeps the ones they won.') },
  ], { id: 'player', onEnd: () => {
    filters.show(false);
    if (fromLink) history.length > 1 ? history.back() : location.replace(MY_PAGE ? 'profile.html' : 'players.html');
  } });
}

// ── BOOT ──────────────────────────────────────────────────────────────────────
init();
