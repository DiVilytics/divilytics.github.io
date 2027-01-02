// ── TOURNAMENTS: TOUR ────────────────────────────────────────────────────────
// Split from tournaments.js: Show me around, over a demo (tnTouring). Loaded
// before tournament-form.js, which reads tnTouring.

// Show me around (ⓘ by the intro, or ?tour in the address), what the page is for:
//   tournaments.html   the list, then inside a tournament, for who follows one
//   ?new               New Tournament's form, up to Create tournament
//   ?t=<id>            a tournament's page, by who you are in it: an organizer,
//                      a player, or neither
//   ?b=<id>            the community's brackets (startCommunityTour)
// The list and the form are the page's own; a tournament's page is a demo, so
// every step shows wherever yours stands. Nothing is saved or loaded while it
// runs (tnTouring: no draft, no refresh, no database call), and the page
// reloads at the end, as it was. Signed out, a stand-in plays your part.
let tnTouring = false;
let _tnTourRole = null;   // 'organizer' | 'player' | 'viewer', in the demo page
const TN_TOUR_NAMES = ['Ada', 'Bea', 'Cleo', 'Dario', 'Elio', 'Fede', 'Gaia', 'Leo'];
const TN_TOUR_ORGANIZER = 'Morgana';   // a made-up nickname, when it isn't you
let _tnTourDrawn = {};   // the demo's tables by format, drawn once: the same at every step

// Who you are in the open tournament. With its claim code and no name yet: a player.
function _tnRole() {
  const user = getCurrentUser();
  if (_tnIsOrg(user)) return 'organizer';
  return (user && tnPlayers.some(p => p.user_id === user.id)) || _tnCode() ? 'player' : 'viewer';
}

// The page's intro and its ⓘ's tour id: each tour glows on its own until opened.
// A tournament's waits for its role (drawn by then).
function _tnSyncIntro() {
  if (tnTouring) return;
  const params = new URLSearchParams(location.search);
  const page = params.has('t') || params.has('b');
  setVisible('tnIntro', params.has('new'));
  setVisible('tnIntroPage', page);
  setVisible('tnIntroList', !params.has('new') && !page);
  const id = params.has('new') ? 'organizers' : params.has('b') ? 'tournament-community'
    : !params.has('t') ? 'tournaments' : tnTour ? `tournament-${_tnRole()}` : null;
  if (!id) return;
  document.getElementById('tnTourBtn').dataset.tour = id;
  _tourGlow();
}

async function startTournamentTour() {
  if (tnTouring) return;
  const params = new URLSearchParams(location.search);
  if (params.has('b')) return startCommunityTour();
  const onForm = params.has('new'), onPage = params.has('t'), role = onPage ? _tnRole() : 'viewer';
  // An organizer who plays too: their game is in the tour.
  const user = getCurrentUser(), plays = role === 'player' || (!!user && tnPlayers.some(p => p.user_id === user.id));
  tnTouring = true;
  clearTimeout(tnPollTimer);
  if (!tnChars.length) [tnChars, tnBoxInfo] = await Promise.all([loadCharacters(), loadBoxInfo()]);
  const end = id => ({ id, onEnd: () => location.reload() });
  if (onForm) {
    await tnOpenForm(null);
    _tnTourForm();
    return startTour(_tnFormSteps(), end('organizers'));
  }
  _tnTourRole = role;
  if (role !== 'viewer') {
    const me = user || { id: 'tn-tour-me' }, nick = getCurrentProfile()?.nickname || (role === 'organizer' ? TN_TOUR_ORGANIZER : TN_TOUR_NAMES[0]);
    if (!user) window.getCurrentUser = () => me;
    tnProfiles.set(me.id, { ...getCurrentProfile(), id: me.id, nickname: nick });
  }
  if (role !== 'organizer') tnProfiles.set('tn-tour-organizer', { id: 'tn-tour-organizer', nickname: TN_TOUR_ORGANIZER });
  const page = (stage, view = 'tables', opts = {}) => () => {
    _tnTourPage(stage, { plays, ...opts });
    tnView = view;
    tnRenderTournament();
  };
  if (role === 'organizer') return startTour(_tnOrganizerSteps(page, plays), end('tournament-organizer'));
  if (role === 'player')    return startTour(_tnPlayerSteps(page), end('tournament-player'));
  if (onPage)               return startTour(_tnViewerSteps(page), end('tournament-viewer'));
  startTour([..._tnListSteps(), ..._tnViewerSteps(page)], end('tournaments'));
}

// The form, for who organizes one.
function _tnFormSteps() {
  const form = (adv = false) => () => { tnAdvOpen = adv; _tnRenderAdvanced(); };   // Advanced options folded or open
  const field = id => () => document.querySelector(`#tnForm [data-help="${id}"]`);
  return [
    { el: () => document.getElementById('tnName').closest('.form-row'), prep: form(), text: t('<b>New Tournament</b>: its name. Its dates come by themselves, from the first game to the last.') },
    { el: field('format'), prep: form(), text: t('<b>Points</b>: every stage everyone plays and scores by their place. <b>Knockout</b>: a bracket, the top of each table go on to the final. Each shows its own options.') },
    { el: () => document.getElementById('tnSize').closest('.form-row'), prep: form(), text: t('<b>Table size</b> is the largest table; <b>Stages</b> how many rounds of tables, or <b>Open-ended</b>: you end them when you like. With tables of 2, a match can be best of 3 or 5.') },
    { el: field('final'), prep: form(), text: t('<b>Final table</b>: after the last stage, the top of the standings play one last table, which decides the top places.') },
    { el: ['#tnAdvToggle', '#tnAdvSummary'], prep: form(), text: t('<b>Advanced options</b>: the rest of the rules, folded, with what\'s set on the line under it. A new tournament starts with Swiss pairing, Rotation and Buchholz.') },
    { el: field('rules'), prep: form(true), text: t('<b>Game rules</b>, first: every table\'s game takes them. A new tournament plays The Worst Takes It All; Competitive needs tables of 2.') },
    { el: ['#tnForm [data-help="tables"]', '#tnForm [data-help="order"]'], prep: form(true), text: t('How the tables are made (<b>Tables</b>, <b>Pairing</b>) and who plays first at each (<b>Play order</b>). Every ⓘ explains the choices, with examples.') },
    { el: ['#tnForm [data-help="scoring"]', '#tnForm [data-help="ranking"]'], prep: form(true), text: t('The points for each place (<b>Scoring</b>), for a stage sat out (<b>Bye</b>), and the <b>Tiebreaks</b> for equal points, in the order you choose.') },
    { el: ['#tnForm [data-help="match"]', '#tnForm [data-help="repeats"]'], prep: form(true), text: t('<b>Villains at a table</b>: any, or of one pace. <b>Villain repeats</b>: avoid giving a player a villain they already played, allow it, or keep everyone on the same one.') },
    { el: '#tnPoolRow', prep: form(), text: t('The <b>draw pool</b>: the villains drawn every stage, never twice at a table. <b>Copies</b> lets more players than villains play.') },
    { el: '#tnFormRows', prep: form(), text: t('The players\' names (👤 marks you, if you play too). They claim their names later, with the tournament\'s QR code.') },
    { el: '.tn-form-actions', prep: form(), text: t('<b>Create tournament</b> opens its page, where the players claim their names and you start it. Everything can still change until the first game starts. The ⓘ on its page shows how to run it.') },
  ];
}

// The list, as it is (none loaded: two made-up ones).
function _tnListSteps() {
  const list = () => {
    if (!tnList?.length) {
      _tnTourPage(1);
      const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      const card = { tournament_organizers: [{ user_id: 'tn-tour-organizer', added_at: '' }], tournament_players: [{ count: TN_TOUR_NAMES.length }] };
      tnList = [{ ...tnTour, ...card }, { ...tnTour, ...card, id: 'tn-tour-old', name: t('Villains\' Night'), created_at: day(30), finished_at: day(30), tournament_tables: [{ games: { played_at: day(30) } }] }];
      tnWinners = new Map([['tn-tour-old', [{ name: TN_TOUR_NAMES[0], nick: null }]]]);
    }
    tnRenderList();
  };
  return [
    { el: () => [...document.querySelectorAll('#tnRoot .list-header, #tnRoot .tn-list')], prep: list, text: t('Every <b>tournament</b>, the last played first: the ones organized here and the competitive community\'s. Tap one to open its page.') },
    { el: () => document.querySelector('#tnRoot .tn-card.finished') || document.querySelector('#tnRoot .tn-card'), prep: list, text: t('Each says who organizes it, how many play and when. One in progress shows its stage; one that\'s over, 🏁 and its winner 🥇.') },
  ];
}

// The steps the roles share.
const _tnSavedTable = () => [...document.querySelectorAll('#tnRoot .tn-table')].find(x => x.querySelector('.win-star'));
const _tnStepTabs = page => ({ el: '.tn-view-seg', prep: page(1), text: t('<b>Players</b>: who plays. <b>Tables</b>: the games, stage by stage. <b>Standings</b>: the points so far. While it\'s on, the page updates by itself.') });
const _tnStepBracket = page => ({ el: '.tn-bracket-wrap', prep: page(2, 'standings', { knockout: true }), text: t('In a knockout, the <b>Bracket</b> takes the standings\' place: who goes on, table by table, down to the final. Tap a table to see it whole.') });

// A tournament's page, for who only follows it.
const _tnViewerSteps = page => [
  { el: '#tnRoot .tn-state', prep: page(1), text: t('A tournament\'s page: its dates, its organizers and where it stands. <b>Options</b> unfolds its rules; the QR code\'s icon shares it.') },
  _tnStepTabs(page),
  { el: _tnSavedTable, prep: page(1), text: t('A table: who plays which villain. Once its game is saved, each one\'s place and points; <b>Open</b> shows the game.') },
  { el: '.tn-standings', prep: page(1, 'standings'), text: t('The <b>Standings</b>: the points of every stage, with the ties broken by the tiebreaks in its Options.') },
  _tnStepBracket(page),
  { el: '.tn-player-rows', prep: page(1, 'players'), text: t('Do you play in it? Ask an organizer for the <b>Sign-up QR</b>: scan it, sign in and claim your name.') },
];

// For a player: their name, their game, the results.
const _tnPlayerSteps = page => [
  { el: '.tn-player-rows .tn-player-row', prep: page(0, 'players', { plays: false }), text: t('From the organizers\' <b>Sign-up QR</b>, signed in, tap <b>That\'s me</b> on your name: your games of this tournament go on your profile. Until it\'s over, it\'s in the menu too, under <b>Play</b>.') },
  { el: '#tnRoot .tn-you', prep: page(1), text: t('At every stage, <b>your game</b> is on top: your table, your villain and when you play.') },
  { el: ['.tn-you-actions', '.tn-you-how'], prep: page(1), text: t('One phone at the table taps <b>Start game</b> and records it for everyone. The ⓘ shows how.') },
  _tnStepTabs(page),
  { el: '.tn-standings', prep: page(1, 'standings'), text: t('The <b>Standings</b>, with your row lit: the points of every stage, with the ties broken by the tiebreaks in the Options.') },
  _tnStepBracket(page),
  { el: '#tnRoot .tn-state', prep: page(2, 'standings', { knockout: true }), text: t('Once it\'s over: who won and the place you finished in. It stays on your profile, under <b>Tournaments</b>.') },
];

// For an organizer: from the sign-ups to the end.
const _tnOrganizerSteps = (page, plays) => [
  { el: '.tn-edit-opts', prep: page(0, 'players'), text: t('<b>Edit options</b> changes the tournament, players included, until the first game starts.') },
  { el: '.tn-box-qr', prep: page(0, 'players'), text: t('The <b>Sign-up QR</b>, for the players: they scan it and claim their name. Its <b>Organizers</b> switch shows the <b>Organizer QR</b>: whoever scans that one organizes with you.') },
  { el: '.tn-player-rows .tn-player-row', prep: page(0, 'players', { plays: false }), text: t('Or you <b>Invite</b> someone by nickname: they find it in their notifications. Playing too? <b>That\'s me</b> on your name.') },
  { el: '#tnLobbyActions', prep: page(0, 'players'), text: t('<b>Start tournament</b> draws stage 1: the tables and a villain for everyone.') },
  _tnStepTabs(page),
  ...plays ? [{ el: '#tnRoot .tn-you', prep: page(1), text: t('You play too: at every stage, <b>your game</b> is on top, with your table, your villain and when you play.') }] : [],
  { el: '#tnDrawRows .tn-draw-foot', prep: page(1), text: t('Each table is played on one phone: <b>Start game</b> runs it with New Game\'s timer, <b>Enter result</b> types it in afterwards.') },
  { el: '#tnDrawRows', prep: page(1), text: t('Until its game starts, a table can change right here: drag the players by ⠿, pick a villain, or 🎲 draws it again. Each change is saved at once; one that breaks the draw\'s rules is undone.') },
  { el: '.tn-draw-tools', prep: page(1), text: t('<b>🎲 Villains</b> draws every open table\'s villains again, <b>🔀 Order</b> shuffles who plays first at each. <b>↩️ Undo</b> takes the draw back, <b>🔄 Redraw</b> draws the stage again from scratch: both until one of its games is saved. <b>Sort</b> lists the villain menus by box (📦) or by pace (🚦).') },
  { el: _tnSavedTable, prep: page(1), text: t('A table started or saved shows as a card: a saved one has <b>Open</b> and <b>Edit result</b>.') },
  { el: () => [[...document.querySelectorAll('.tn-player-row')].filter(x => x.querySelector('[onclick^="tnWithdraw"]')).at(-1), document.querySelector('.tn-late-btn')], prep: page(1, 'players'), text: t('Someone leaves? <b>Withdraw</b> keeps them out of the next stages (<b>Bring back</b> undoes it). Someone arrives late? <b>+ Add player</b>: they play from the next stage.') },
  { el: '.tn-standings', prep: page(1, 'standings'), text: t('<b>Standings</b>: the points, ties broken by the tiebreaks in their order. In a knockout, this tab is the <b>Bracket</b>.') },
  { el: '#tnLobbyActions', prep: page(1), text: t('Once every table is saved, <b>Draw stage 2</b>, or <b>End tournament</b> to stop after this stage.') },
];

// The form's demo: a name, 8 players, Swiss pairing and Rotation (not saved).
function _tnTourForm() {
  document.getElementById('tnName').value = t('Forbidden Mountain Cup');
  document.getElementById('tnStages').value = '3';
  tnRule.pairing = 'swiss';
  tnRule.play_order = 'rotation';
  tnFormPlayers = TN_TOUR_NAMES.map(name => ({ name, isMe: false }));
  _tnRenderRules();
  _tnSyncFormat();
  _tnPoolChanged();
}

// The page's demo: a tournament not started (stage 0), or with stage 1 drawn,
// table 2 saved and table 1 to play. knockout: one played to its final (stage 2),
// over. plays: you're in it, at table 1 (and win the knockout).
function _tnTourPage(stage, { knockout = false, plays = false } = {}) {
  setVisible('tnForm', false);
  setVisible('tnRoot', true);
  const now = new Date().toISOString(), me = getCurrentUser()?.id;
  tnDraw = null;
  tnOrganizers = [_tnTourRole === 'organizer' ? me : 'tn-tour-organizer'];
  tnTour = { id: 'tn-tour', name: t('Forbidden Mountain Cup'), created_at: now,
    format: knockout ? 'knockout' : 'points', advance: knockout ? 2 : null, table_size: 4, stages: knockout ? 2 : 3, pairing: 'swiss', scoring: 'borda', table_split: 'even', play_order: 'rotation',
    bye: 'half', final_table: false, villain_pool: tnChars.map(c => c.name), current_stage: stage, finished_at: knockout ? now : null, ended_stage: null };
  tnPlayers = TN_TOUR_NAMES.map((name, i) => ({ id: `tn-tour-p${i}`, name, user_id: null, withdrawn_after: null, joined_stage: null }));
  tnTables = [];
  if (!stage) return;
  // Drawn and played by the tournament's own rules; a saved table ends in its play order.
  tnTables = _tnTourDrawn[tnTour.format] ||= Array.from({ length: stage }).reduce(tables => {
    const st = Math.max(0, ...tables.map(tb => tb.stage)) + 1;
    const drawn = tournamentDrawStage(tnTour, tnPlayers, tables);
    const vOf = new Map((tournamentStageVillains(tnTour, drawn, tables, _tnPaceOf()) || []).map(v => [v.player_id, v.character]));
    return [...tables, ...drawn.map((ids, j) => {
      const saved = knockout || j > 0;
      return { id: `tn-tour-${st}-${j + 1}`, stage: st, table_no: j + 1, recorder: null, started_at: null,
        saved_at: saved ? now : null, game_id: saved ? 'tn-tour-game' : null, games: saved ? { played_at: now } : null,
        seats: ids.map((player_id, position) => ({ player_id, position, character: vOf.get(player_id), place: saved ? position + 1 : null, minutes: null, round: null, dropped: false })) };
    })];
  }, []);
  const mine = tnTables.find(tb => knockout ? tb.stage === stage : !tb.saved_at).seats[0].player_id;
  if (!plays) return;
  const you = tnPlayers.find(p => p.id === mine);
  you.user_id = me;
  if (me === 'tn-tour-me' && _tnTourRole === 'player') tnProfiles.get(me).nickname = you.name;   // the stand-in: whoever sits there
}
