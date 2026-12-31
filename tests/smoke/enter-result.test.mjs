// Enter result (tournament-standings.js): the game's date is optional, empty is now. The table and the save are made up.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

let browser, site;
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve()]); });
after(async () => { await browser.close(); await site.close?.(); });

test("a result's date: empty is now, a past one is kept, a future one refused", async () => {
  const p = await browser.newPage({ viewport: { width: 375, height: 780 } });
  await p.goto(`${site.url}/beta/tournaments.html`);
  await p.waitForFunction(() => typeof tnEditTable === 'function' && !document.querySelector('#tnRoot')?.innerText.includes('Loading'));
  const save = async value => {
    await p.evaluate(() => {
      window.sent = null;
      tnTour = { id: 't', name: 'Cup', stages: 1, current_stage: 1 };
      tnPlayers = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
      tnTables = [{ id: 'x', table_no: 1, stage: 1, seats: [{ player_id: 'a', position: 0, character: 'Ursula' }, { player_id: 'b', position: 1, character: 'Jafar' }] }];
      db.rpc = async (name, args) => { window.sent = { name, ...args }; return { error: null }; };
      window.tnLoad = async () => {};
      tnEditTable('x');
    });
    await p.waitForSelector('#tnEditDate', { state: 'visible' });
    if (process.env.SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.SHOTS}enter-result.png` }); }
    if (value) await p.fill('#tnEditDate', value);
    await p.getByRole('button', { name: 'Save result' }).click();
    await p.waitForTimeout(300);
    return p.evaluate(() => ({ sent: window.sent, err: document.getElementById('tnEditErr')?.innerText }));
  };
  const now = await save('');
  assert.equal(now.sent.name, 'save_tournament_table');
  assert.ok(Math.abs(Date.now() - Date.parse(now.sent.played_at)) < 20000);
  const past = await save('2024-05-15T21:30');
  assert.equal(past.sent.played_at, await p.evaluate(() => new Date('2024-05-15T21:30').toISOString()));
  const future = await save('2099-01-01T10:00');
  assert.equal(future.sent, null);
  assert.match(future.err, /future/);
  await p.close();
});
