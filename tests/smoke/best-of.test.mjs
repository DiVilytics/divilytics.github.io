// Best of 3 or 5: the option (tables of 2 only), a match as one table with its
// games and score, its next game to start, the bracket.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

let browser, site;
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve()]); });
after(async () => { await browser.close(); await site.close?.(); });
const shot = async (p, name) => { if (process.env.SHOTS) { await p.waitForTimeout(300); await p.screenshot({ path: `${process.env.SHOTS}best-of-${name}.png`, fullPage: name !== 'form' }); } };
const open = async path => {
  const p = await browser.newPage({ viewport: { width: 375, height: 780 } });
  p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
  if (process.env.SHOT_LANG) await p.addInitScript(l => localStorage.setItem('lang', l), process.env.SHOT_LANG);
  await p.goto(`${site.url}/beta/${path}`);
  return p;
};
const narrow = p => p.evaluate(() => document.documentElement.scrollWidth <= 375);

test('the form: with tables of 2 only, written only when chosen', async () => {
  const p = await open('tournaments.html?new');
  await p.waitForFunction(() => tnPool && document.querySelectorAll('#tnFormRows > *').length >= 2);
  const row = () => p.evaluate(() => { document.getElementById('tnName').value = 'Cup'; return _tnReadForm().row; });
  const field = p.locator('#tnForm [data-help="bestof"]');
  assert.equal(await field.isVisible(), false);
  await p.selectOption('#tnSize', '2');
  assert.equal(await field.isVisible(), true);
  assert.equal('best_of' in await row(), false);
  await p.click('#tnBestOf [data-id="3"]');
  assert.equal((await row()).best_of, 3);
  await shot(p, 'form');
  await p.selectOption('#tnSize', '4');
  assert.equal(await field.isVisible(), false);
  assert.equal('best_of' in await row(), false);
  assert.deepEqual(p.errors, []);
  await p.close();
});

// Two matches of a knockout's stage 1, each a list of winners (by seat of its first game).
const show = (p, matches, { view = 'tables', format = 'knockout' } = {}) => p.evaluate(([matches, view, format]) => {
  window.getCurrentUser = () => ({ id: 'me' });
  window.getCurrentProfile = () => ({ id: 'me', nickname: 'Norrell' });
  db.rpc = async (name, args) => { (window.sent ||= []).push([name, args]); return { error: null }; };
  window.tnLoad = async () => {};
  tnOrganizers = ['me'];
  tnTour = { id: 't', name: 'Cup', format, advance: format === 'knockout' ? 1 : null, stages: 2, table_size: 2, best_of: 3, current_stage: 1, villain_repeats: 'avoid', villain_pool: ['Ursula', 'Jafar', 'Hades', 'Scar'], created_at: '2027-01-01T10:00:00Z', pairing: 'swiss', scoring: 'borda', play_order: 'random' };
  tnPlayers = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id === 'a' ? 'Norrell' : id.toUpperCase(), user_id: id === 'a' ? 'me' : null, withdrawn_after: null }));
  tnProfiles.set('me', { id: 'me', nickname: 'Norrell' });
  const vs = { a: 'Ursula', b: 'Jafar', c: 'Hades', d: 'Scar' };
  const rows = matches.flatMap((winners, j) => {
    let order = ['ab', 'cd'][j].split('');
    const out = [], game = won => out.push({ id: `${j}${out.length}`, tournament_id: 't', stage: 1, table_no: j + 1, game_no: out.length + 1, saved_at: won && '2027-01-01T12:00:00Z', game_id: won ? `g${j}${out.length}` : null, games: won ? { played_at: '2027-01-01T12:00:00Z' } : null,
      seats: order.map((id, position) => ({ player_id: id, position, character: vs[id], place: won ? (id === won ? 1 : 2) : null })) });
    for (const w of winners) { game(w); order = order.slice().sort((x, y) => (x === w) - (y === w)); }
    if (!Object.values(Object.groupBy(winners, x => x)).some(x => x.length === 2)) game(null);
    return out;
  });
  tnTables = tournamentMatches(rows);
  tnDraw = null; tnView = view;
  tnRenderTournament();
}, [matches, view, format]);

test('a match: one table, its score, the next game, its games to open and edit', async () => {
  const p = await open('tournaments.html');
  await p.waitForFunction(() => tnChars.length && tnList);
  await show(p, [['a'], []]);
  const card = p.locator('.tn-table').first();
  assert.equal(await p.locator('.tn-table').count(), 1);          // the match going on; the other is in the editor
  assert.equal(await card.locator('.tn-match-game').count(), 1);
  assert.equal(await p.locator('#tnDrawRows [data-foot="2"]').count(), 1);
  assert.match(await p.locator('.tn-you').innerText(), /1 - 0/);
  assert.match(await p.locator('.tn-you .btn-primary').innerText(), /2/);
  assert.equal(await p.locator('.tn-draw-tools-btns button[onclick^="tnUndoStage"]').isDisabled(), true);
  assert.ok(await narrow(p));
  await shot(p, 'going');
  // Editing game 1, not the open one.
  await card.locator('.tn-match-game button').click();
  assert.match(await p.locator('#tnEditSheet').innerText(), /1 \| \S+ 1/);
  assert.equal(await p.locator('#tnEditDate').count(), 0);
  await p.evaluate(() => _tnSaveTableResult(tnEdit.tableId, false));
  assert.deepEqual(await p.evaluate(() => [sent.at(-1)[0], sent.at(-1)[1].target_table]), ['edit_tournament_table', '00']);
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('a match over: its winner, counted once; the bracket with the scores', async () => {
  const p = await open('tournaments.html');
  await p.waitForFunction(() => tnChars.length && tnList);
  await show(p, [['a', 'b', 'a'], ['c', 'd']], { format: 'points' });
  const st = await p.evaluate(() => tournamentStandings(tnTour, tnTables, { players: tnPlayers }).map(r => [r.player_id, r.points, r.played]));
  assert.deepEqual(st.find(r => r[0] === 'a'), ['a', 1, 1]);
  assert.deepEqual(st.find(r => r[0] === 'c'), ['c', 0, 0]);       // 1-1: not counted yet
  assert.equal(await p.locator('.tn-table').first().locator('.tn-match-game').count(), 3);
  assert.equal(await p.locator('.tn-table').first().locator('.card-actions').count(), 0);
  assert.ok(await narrow(p));
  await shot(p, 'over');
  await show(p, [['a', 'b', 'a'], ['c']], { view: 'standings' });
  assert.deepEqual(await p.locator('.tn-bk-score').allInnerTexts(), ['2 - 1', '0', '1']);
  await p.waitForTimeout(100);
  await shot(p, 'bracket');
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('a withdrawal during a match: asked first, then the match is the other one\'s, without a game', async () => {
  const p = await open('tournaments.html');
  await p.waitForFunction(() => tnChars.length && tnList);
  await show(p, [['a'], []]);
  await p.evaluate(() => { window.sent = []; tnWithdraw('a', true); });
  await p.locator('#tnWithdrawSheet').waitFor();
  assert.match(await p.locator('#tnWithdrawSheet').innerText(), /Norrell[\s\S]*B/);
  await p.waitForTimeout(300);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}best-of-withdraw.png` });
  assert.equal(await p.evaluate(() => sent.length), 0);
  await p.locator('#tnWithdrawSheet .btn-danger, #tnWithdrawSheet .danger').first().click();
  await p.waitForFunction(() => sent.length);
  assert.equal(await p.evaluate(() => sent[0][0]), 'withdraw_tournament_player');
  await p.close();
  // As the database leaves it: game 2 saved without a game.
  const q = await open('tournaments.html');
  await q.waitForFunction(() => tnChars.length && tnList);
  await show(q, [['a'], []], { format: 'points' });
  const st = await q.evaluate(() => {
    const g = tnTables[0].match[1]; g.saved_at = '2027-01-01T13:00:00Z';
    for (const s of g.seats) { s.dropped = s.player_id === 'a'; s.place = s.dropped ? 2 : 1; }
    tnPlayers[0].withdrawn_after = 1;
    tnTables = tournamentMatches([...tnTables[0].match, tnTables[1]]);
    tnDraw = null; tnRenderTournament();
    return tournamentStandings(tnTour, tnTables, { players: tnPlayers }).map(r => [r.player_id, r.points]);
  });
  assert.deepEqual(st[0], ['b', 1]);
  assert.equal(await q.locator('.tn-match-game').count(), 1);
  // The rotation counts the seats drawn for a match's first game.
  assert.deepEqual(await q.evaluate(() => [..._tnHistory([tnTables[0]]).seats]), [['a', [0]], ['b', [1]]]);
  await shot(q, 'withdrawn');
  assert.deepEqual(q.errors, []);
  await q.close();
});
