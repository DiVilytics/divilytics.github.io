// The community's tournaments (tournament-community.js): their brackets hold together, and show on the release as on the beta.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

let browser, site;
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve()]); });
after(async () => { await browser.close(); await site.close?.(); });

const tours = JSON.parse(readFileSync(new URL('../../asset/data/community-tournaments.json', import.meta.url)));

test('each bracket: two losses and you are out, no game twice', () => {
  for (const [id, x] of Object.entries(tours)) {
    const losses = {}, games = new Set();
    for (const [n, [a, b, won, day, gs]] of Object.entries(x.matches)) {
      for (const v of [a, b].filter(Boolean)) {
        assert.ok((losses[v] ||= 0) < 2, `${id} ${n}: ${v} is already out`);
      }
      if (!b) continue;
      const wins = [0, 1].map(i => gs.filter(g => g[2] === i).length);
      assert.ok(wins[won] >= 2 && wins[1 - won] < 2, `${id} ${n}: wins ${wins}`);
      assert.ok(day >= x.first_day && day <= x.last_day);
      losses[won ? a : b]++;
      for (const [g] of gs) { assert.ok(!games.has(g), `${id}: ${g} twice`); games.add(g); }
    }
    assert.equal(Object.values(losses).filter(l => l < 2).length, 1, `${id}: one left`);
  }
});

for (const at of ['/', '/beta/']) test(`${at} shows a bracket, its matches and a path`, async () => {
  const p = await browser.newPage({ viewport: { width: 375, height: 780 } }), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`${site.url}${at}tournaments.html?b=battle-royale-2`);
  await p.waitForSelector('.ct-bracket .tn-bk-box');
  assert.equal(await p.locator('[data-ct="1"] .tn-bk-name.won').count(), 1);   // a free slot: the villain alone, in bold
  assert.equal(await p.locator('[data-ct="1"] .tn-bk-name').count(), 1);
  await p.click('[data-ct="2"]');
  assert.match(await p.getAttribute('.ct-game', 'href'), /^claim\.html\?game=[0-9a-f-]{36}$/);
  await p.click('.ct-next .btn');
  assert.ok(await p.locator('.tn-bk-box.self').count() >= 2);
  await p.click('.ct-path button');
  assert.equal(await p.locator('.ct-off').count(), 0);
  await p.click('.tn-view-seg [data-id="final"]');
  assert.equal(await p.locator('.ct-bracket .tn-bk-box').count(), 1);   // no decider: the unbeaten one won
  assert.deepEqual(errors, []);
  await p.close();
});

test('the list has them as any other, by their last day', async () => {
  const p = await browser.newPage();
  const row = (id, day) => ({ id, name: id, created_at: day, finished_at: null, current_stage: 1, tournament_tables: [{ games: { played_at: `${day}T12:00:00Z` } }], tournament_players: [{ count: 4 }], tournament_organizers: [] });
  await p.route('**/rest/v1/tournaments?*', r => r.fulfill({ json: [row('older', '2020-01-01'), row('newer', '2026-12-30')], headers: { 'access-control-allow-origin': '*' } }));
  await p.goto(`${site.url}/tournaments.html`);
  await p.waitForSelector('#tnRoot .tn-card');
  const names = Object.values(tours).sort((a, b) => b.last_day.localeCompare(a.last_day)).map(x => x.name);
  assert.deepEqual(await p.locator('.tn-list .tn-card-link').allInnerTexts(), ['newer', ...names, 'older']);
  assert.match(await p.innerText('#tnRoot .results-hint'), new RegExp(`^${names.length + 2} `));
  assert.equal(await p.locator('.tn-card-winner').count(), names.length);
  assert.equal(await p.locator('.tn-card-meta', { hasText: "Let's Get Wicked | " }).count(), names.length);
  await p.close();
});

test("a game of theirs in the log links to its match, and back", async () => {
  const [id, x] = Object.entries(tours)[0], [n, m] = Object.entries(x.matches).find(([k, v]) => +k > 32 && v[4]?.length);
  const game = { id: m[4][0][0], source: 'competitive-1v1', played_at: `${m[3]}T12:00:00Z`, created_at: `${m[3]}T12:00:00Z`, variant: null, created_by: null, rules: null };
  const other = { ...game, id: '00000000-0000-4000-8000-000000000001' };
  const seats = [game, other].flatMap(g => [0, 1].map(i => ({ id: g.id + i, game_id: g.id, character: m[i], position: i + 1, is_winner: i === 0 })));
  const p = await browser.newPage({ viewport: { width: 375, height: 780 } }), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.route('**/rest/v1/**', r => {
    const u = r.request().url(), one = r.request().headers().accept?.includes('pgrst.object');
    const json = /get_game_page/.test(u) ? [game, other] : /get_game_count/.test(u) ? 2 : /\/game_players\?/.test(u) ? (/game_id=eq/.test(u) ? seats.slice(0, 2) : seats)
      : /\/games\?/.test(u) ? (one ? game : [game]) : [];
    return r.fulfill({ json, headers: { 'access-control-allow-origin': '*' } });
  });
  await p.goto(`${site.url}/game-log.html`);
  await p.waitForSelector('.tn-mark');
  assert.equal(await p.locator('.tn-mark').count(), 1);   // the other one is in no tournament
  await p.click('.tn-mark');
  await p.waitForSelector('#tnTableSheet .ct-game');
  assert.match(p.url(), new RegExp(`\\?b=${id}&m=${n}$`));
  assert.ok(await p.locator(`[data-ct="${n}"]`).count());
  await p.click(`#tnTableSheet .ct-game[href$="${game.id}"]`);
  await p.waitForFunction(() => typeof claimGame !== 'undefined' && claimGame);
  await p.evaluate(() => { window.getCurrentUser = () => ({ id: 'me' }); window.getCurrentProfile = () => ({ nickname: 'Norrell' }); render(); });   // the page is for who's signed in
  await p.waitForSelector('.tn-game-link');
  assert.equal(await p.locator('#claimRoot .results-hint, #claimRoot .claim-row .btn').count(), 0);   // nothing to claim, nor to be told so
  assert.ok((await p.innerText('.tn-game-link')).includes(x.name));
  assert.equal(await p.innerText('#claimBack'), `← ${x.name}`);
  assert.deepEqual(errors, []);
  await p.close();
});
