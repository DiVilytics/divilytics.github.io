// Always the same (Villain repeats): the form without copies, and the draw
// editor: a villain someone has swaps, and none changes after the first stage.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

let browser, site;
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve()]); });
after(async () => { await browser.close(); await site.close?.(); });
const shot = async (p, name) => { if (process.env.SHOTS) { await p.waitForTimeout(300); await p.screenshot({ path: `${process.env.SHOTS}fixed-${name}.png` }); } };
const open = async path => {
  const p = await browser.newPage({ viewport: { width: 375, height: 780 } });
  p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
  if (process.env.SHOT_LANG) await p.addInitScript(l => localStorage.setItem('lang', l), process.env.SHOT_LANG);
  await p.goto(`${site.url}/beta/${path}`);
  return p;
};

test("the form: copies don't count, and come back with the other choices", async () => {
  const p = await open('tournaments.html?new');
  await p.waitForFunction(() => tnPool && document.querySelectorAll('#tnFormRows .order-slot, #tnFormRows > *').length >= 2);
  const size = () => p.evaluate(() => _tnFormPool().length);
  const one = await size();
  await p.evaluate(() => { tnCopies = { Ursula: 3 }; _tnPoolChanged(); tnToggleAdvanced(); });
  assert.equal(await size(), one + 2);
  await p.click('#tnRepeats [data-id="fixed"]');
  assert.equal(await size(), one);
  assert.equal(await p.locator('[data-help="match"]').isVisible(), false);
  assert.equal(await p.locator('.tn-copies-bar button').isDisabled(), true);
  await p.locator('#tnRepeats').scrollIntoViewIfNeeded();
  await shot(p, 'form');
  const row = await p.evaluate(() => { document.getElementById('tnName').value = 'Cup'; return _tnReadForm().row; });
  assert.equal(row.villain_repeats, 'fixed');
  assert.equal(new Set(row.villain_pool).size, row.villain_pool.length);
  const short = await p.evaluate(() => { tnFormPlayers = Array.from({ length: tnChars.length + 1 }, (_, i) => ({ name: `P${i}`, isMe: false })); return _tnReadForm().error; });
  assert.ok(short && /\d/.test(short), 'more players than villains');
  await p.click('#tnRepeats [data-id="avoid"]');
  assert.equal(await size(), one + 2);
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('the tables: picking a villain of someone else swaps the two; fixed after the first stage', async () => {
  const p = await open('tournaments.html');
  await p.waitForFunction(() => tnChars.length && tnList);
  const draw = stage => p.evaluate(stage => {
    window.getCurrentUser = () => ({ id: 'me' });
    db.rpc = async (name, args) => { window.sent = args; return { error: null }; };
    window.tnLoad = async () => {};
    tnOrganizers = ['me'];
    tnTour = { id: 't', name: 'Cup', format: 'points', stages: 3, table_size: 2, current_stage: stage, villain_repeats: 'fixed', villain_pool: ['Ursula', 'Jafar', 'Hades', 'Scar', 'Yzma'], created_at: '2027-01-01T10:00:00Z', pairing: 'swiss', scoring: 'borda', play_order: 'random' };
    tnPlayers = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id.toUpperCase(), user_id: null, withdrawn_after: null }));
    const at = (st, saved) => [['Ursula', 'Jafar'], ['Hades', 'Scar']].map((vs, j) => ({ id: `${st}${j}`, stage: st, table_no: j + 1, saved_at: saved, game_id: saved ? `g${j}` : null, seats: vs.map((character, i) => ({ player_id: 'abcd'[j * 2 + i], position: i, character, place: saved ? i + 1 : null })) }));
    tnTables = stage === 1 ? at(1, null) : [...at(1, '2027-01-01T12:00:00Z'), ...at(2, null)];
    tnDraw = null; tnView = 'tables';
    tnRenderTournament();
  }, stage);
  await draw(1);
  assert.equal(await p.locator('#tnDrawRows select').first().locator('option[value="Yzma"], option[value="Scar"]').count(), 2);
  await shot(p, 'stage1');
  await p.locator('#tnDrawRows select').first().selectOption('Hades', { force: true });
  await p.waitForFunction(() => window.sent);
  assert.deepEqual(await p.evaluate(() => sent.tables.map(tb => tb.seats.map(s => s.character))), [['Hades', 'Jafar'], ['Ursula', 'Scar']]);
  await draw(2);
  assert.equal(await p.locator('#tnDrawRows select').count(), 0);
  assert.equal(await p.locator('#tnDrawRows [onclick^="tnDrawRedraw"]').count(), 0);
  await p.locator('#tnDrawRows').scrollIntoViewIfNeeded();
  await shot(p, 'stage2');
  assert.deepEqual(p.errors, []);
  await p.close();
});
