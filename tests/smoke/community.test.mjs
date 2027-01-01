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

test('the release lists them', async () => {
  const p = await browser.newPage();
  await p.goto(`${site.url}/tournaments.html`);
  await p.waitForSelector('#ctList .tn-card');
  assert.equal(await p.locator('#ctList .tn-card').count(), Object.keys(tours).length);
  await p.close();
});
