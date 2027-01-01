// ── TOURNAMENTS: TOUR ────────────────────────────────────────────────────────
// Split from tournaments.js: Show me around, over a demo (tnTouring). Loaded
// before tournament-form.js, which reads tnTouring.

// ── TOUR (organizers) ─────────────────────────────────────────────────────────
// Show me around (ⓘ by the intro, or a ?tour link): the list, New
// tournament's form, then a tournament's page, over a demo (tour.js). Nothing is saved or
// loaded while it runs (tnTouring: no draft, no refresh, no database call),
// and the page reloads at the end, as it was. Signed out, a stand-in organizer.
let tnTouring = false;
const TN_TOUR_NAMES = ['Ada', 'Bea', 'Cleo', 'Dario', 'Elio', 'Fede', 'Gaia', 'Leo'];
const TN_TOUR_ORGANIZER = 'Morgana';   // signed out: a made-up nickname (signed in: yours)
let _tnTourDrawn = null;   // stage 1's demo tables, drawn once: the same at every step

async function startTournamentTour() {
  if (tnTouring) return;
  const back = location.pathname + location.search.replace(/[?&]tour\b/, '').replace(/^&/, '?');
  tnTouring = true;
  clearTimeout(tnPollTimer);
  tnTour = null; tnPlayers = []; tnTables = [];
  if (!tnChars.length) [tnChars, tnBoxInfo] = await Promise.all([loadCharacters(), loadBoxInfo()]);
  await tnOpenForm(null);
  _tnTourForm();
  // Signed out: a stand-in organizer for the demo page, set only now (the
  // form's pool asks the database for your boxes); the page reloads at the end.
  if (!getCurrentUser()) window.getCurrentUser = () => ({ id: 'tn-tour-organizer' });
  const orgId = getCurrentUser().id;
  tnOrganizers = [orgId];
  tnProfiles = new Map([[orgId, { id: orgId, nickname: getCurrentProfile()?.nickname || TN_TOUR_ORGANIZER }]]);
  // The list: yours in progress, and one finished. Its buttons do nothing (inert).
  const root = document.getElementById('tnRoot');
  const backShown = !document.getElementById('tnBack').classList.contains('hidden');
  const list = () => {
    _tnTourPage(1);
    setVisible('tnBack', false);
    const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    const card = { tournament_organizers: [{ user_id: orgId, added_at: '' }], tournament_players: [{ count: TN_TOUR_NAMES.length }] };
    tnList = [{ ...tnTour, ...card }, { ...tnTour, ...card, id: 'tn-tour-old', name: t('Villains\' Night'), created_at: day(30), finished_at: day(30), tournament_tables: [{ games: { played_at: day(30) } }] }];
    tnWinners = new Map([['tn-tour-old', [{ name: TN_TOUR_NAMES[0], nick: null }]]]);
    tnRenderList();
    root.inert = true;
  };
  // A form step, with Advanced options folded or open.
  const form = (adv = false) => () => { root.inert = false; setVisible('tnBack', backShown); setVisible('tnRoot', false); setVisible('tnForm', true); setVisible('tnIntroHelp', true); tnAdvOpen = adv; _tnRenderAdvanced(); };
  const page = (stage, view = 'tables') => () => { root.inert = false; setVisible('tnBack', backShown); _tnTourPage(stage); tnView = view; tnRenderTournament(); };
  const field = id => () => document.querySelector(`#tnForm [data-help="${id}"]`);
  startTour([
    { el: () => [...document.querySelectorAll('#tnRoot .list-header, #tnRoot .tn-list')], prep: list, text: t('The <b>tournaments</b>, the last played first, with their winners once ended: each opens its page. Yours not over yet are in the menu too, under <b>Play</b>, with <b>New Tournament</b>.') },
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
    { el: '.tn-form-actions', prep: form(), text: t('<b>Create tournament</b>: its page opens. Everything can still change until the first game starts.') },
    { el: ['.tn-box-qr', '.tn-edit-opts'], prep: page(0, 'players'), text: t('<b>Edit options</b> changes it until the first game starts. The QR code\'s icon opens the <b>Sign-up QR</b>, for the players: they scan it and claim their name. Its <b>Organizers</b> switch, the <b>Organizer QR</b>, adds other organizers.') },
    { el: '#tnLobbyActions', prep: page(0, 'players'), text: t('<b>Start tournament</b> draws stage 1: the tables and a villain for everyone.') },
    { el: '.tn-view-seg', prep: page(1), text: t('Once started: <b>Players</b> (claims, and Withdraw for a player who leaves), <b>Tables</b> and <b>Standings</b>.') },
    { el: '#tnDrawRows', prep: page(1), text: t('Each table is played on one phone: <b>Start game</b> runs it with New Game\'s timer, <b>Enter result</b> types it in afterwards. Until its game starts, an organizer edits it right here: drag the players by ⠿, pick a villain, or 🎲 draws it again by the tournament\'s rules (a seat or a whole table). Each change is saved at once; one that breaks the draw\'s rules is undone.') },
    { el: '.tn-draw-tools', prep: page(1), text: t('<b>🎲 Villains</b> draws every open table\'s villains again, <b>🔀 Order</b> shuffles who plays first at each. <b>↩️ Undo</b> takes the draw back, <b>🔄 Redraw</b> draws the stage again from scratch: both until one of its games is saved. <b>Sort</b> lists the villain menus by box (📦) or by pace (🚦).') },
    { el: () => document.querySelector('#tnRoot .tn-table'), prep: page(1), text: t('A table started or saved shows as a card: a saved one has <b>Open</b> and <b>Edit result</b>.') },
    { el: '#tnLobbyActions', prep: page(1), text: t('Once every table is saved, <b>Draw stage 2</b>, or <b>End tournament</b> to stop after this stage.') },
    { el: '.tn-standings', prep: page(1, 'standings'), text: t('<b>Standings</b>: the points, ties broken by the tiebreaks in their order. In a knockout, this tab is the <b>Bracket</b>.') },
  ], { id: 'organizers', onEnd: () => location.replace(back) });
}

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

// The page's demo: the same tournament not started (stage 0), or with stage 1
// drawn, table 2 saved and table 1 to play.
function _tnTourPage(stage) {
  setVisible('tnForm', false);
  setVisible('tnRoot', true);
  setVisible('tnIntroHelp', false);   // New Tournament's own link
  const pool = tnChars.map(c => c.name);
  tnTour = { id: 'tn-tour', name: t('Forbidden Mountain Cup'), created_at: new Date().toISOString(),
    format: 'points', table_size: 4, stages: 3, pairing: 'swiss', scoring: 'borda', table_split: 'even', play_order: 'rotation',
    bye: 'half', final_table: false, villain_pool: pool, current_stage: 0, finished_at: null, ended_stage: null };
  tnPlayers = TN_TOUR_NAMES.map((name, i) => ({ id: `tn-tour-p${i}`, name, user_id: null, withdrawn_after: null, joined_stage: null }));
  tnTables = [];
  if (!stage) return;
  if (!_tnTourDrawn) {
    const drawn = tournamentDrawStage(tnTour, tnPlayers, []);
    _tnTourDrawn = { drawn, villains: tournamentStageVillains(tnTour, drawn, [], _tnPaceOf()) || [] };
  }
  const { drawn } = _tnTourDrawn;
  const vOf = new Map(_tnTourDrawn.villains.map(v => [v.player_id, v.character]));
  tnTables = drawn.map((ids, j) => ({ id: `tn-tour-t${j + 1}`, stage: 1, table_no: j + 1, recorder: null, started_at: null,
    saved_at: j ? new Date().toISOString() : null, game_id: j ? 'tn-tour-game' : null, games: j ? { played_at: new Date().toISOString() } : null,
    seats: ids.map((player_id, position) => ({ player_id, position, character: vOf.get(player_id), place: j ? position + 1 : null, minutes: null, round: null, dropped: false })) }));
  tnTour.current_stage = 1;
}
