// A game saved with no connection waits on the phone and uploads once back
// online, once (waiting-games.js, the beta). A made-up account on a made-up
// database: everything sent to Supabase is answered here, nothing reaches it.
//   SHOTS=<folder>/ saves what the page shows at each step.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

const USER = '00000000-0000-4000-8000-000000000001';
const LANG = process.env.SHOT_LANG || 'en';
let server, browser;
before(async () => { server = await serve(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

// A phone signed in; `net` is the connection: 'on', 'off', or 'lost' (it
// arrives, the answer doesn't); `rows` is what the database holds.
async function phone() {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
  const it = { net: 'on', nickname: 'Norrell', games: new Map(), seats: new Map(), errors: [], refuse: null };
  await ctx.addInitScript(([id, lang]) => {
    if (localStorage.getItem('test')) return;
    const b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, ''), exp = Math.floor(Date.now() / 1000) + 86400;
    localStorage.setItem('test', '1');
    localStorage.setItem('lang', lang);
    localStorage.setItem('sb-qmeqdrzgsyiacwxjpdjk-auth-token', JSON.stringify({ access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: id, exp })}.x`, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id, aud: 'authenticated', app_metadata: {}, user_metadata: {}, identities: [] } }));
  }, [USER, LANG]);
  await ctx.route(/supabase\.co/, async r => {
    const q = r.request(), url = new URL(q.url()), table = url.pathname.split('/').pop(), method = q.method();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
    if (method === 'OPTIONS') return json(200);
    if (it.net === 'off' || (it.net === 'off-writes' && method !== 'GET')) return r.abort('internetdisconnected');
    if (method === 'GET' && table === 'profiles' && url.search.includes(USER)) {
      const p = { id: USER, nickname: it.nickname, avatar_url: null, default_avatar: null };
      return json(200, q.headers().accept?.includes('pgrst.object') ? p : [p]);
    }
    if (['games', 'game_players'].includes(table) && method === 'POST') {
      const rows = [q.postDataJSON()].flat(), store = table === 'games' ? it.games : it.seats;
      if (it.refuse === table) return json(400, { code: '23514', message: 'refused' });
      if (rows.some(x => store.has(x.id))) return json(409, { code: '23505', message: 'duplicate key' });
      rows.forEach(x => store.set(x.id, x));
      return it.net === 'lost' ? r.abort('connectionreset') : json(201);
    }
    if (table === 'games' && method === 'DELETE') { it.games.delete(url.searchParams.get('id').slice(3)); return json(204); }
    if (method === 'GET' || method === 'HEAD') return r.continue({ headers: { ...q.headers(), authorization: `Bearer ${q.headers().apikey}` } });   // the villains and the rest: real, read only, signed out
    return json(200, []);
  });
  it.page = await ctx.newPage();
  it.page.on('pageerror', e => it.errors.push(e.message));
  it.shot = async name => { if (process.env.SHOTS) { await it.page.waitForTimeout(400); await it.page.screenshot({ path: `${process.env.SHOTS}${name}.png` }); } };
  it.at = '/beta/';
  it.open = async f => { await it.page.goto(`${server.url}${it.at}${f}`); await it.page.waitForFunction(() => getCurrentProfile()); };
  it.form = async () => { await it.open('new-game.html'); await it.page.evaluate(() => _whenFormReady); };
  it.fill = names => it.page.evaluate(names => {
    setPastGame(true);
    while (orderSlots.length < names.length) addOrderSlot();
    names.forEach((n, i) => Object.assign(orderSlots[i], { char: n, isMe: i === 0, isWinner: i === 1 }));
    document.getElementById('fDur').value = 65; document.getElementById('fTurns').value = 9;
    renderOrderSlots();
  }, names);
  it.save = () => it.page.click('#submitBtn');
  it.waiting = () => it.page.evaluate(() => _waitingAll());
  it.back = async () => { it.net = 'on'; await it.page.evaluate(async () => { await _uploading; await uploadWaitingGames(); }); };   // a round begun offline ends first
  it.close = () => { assert.deepEqual(it.errors, []); return ctx.close(); };
  return it;
}

test('no connection: the game waits, the page is ready for another, both upload once back online', async () => {
  const p = await phone();
  await p.form();
  p.net = 'off';
  await p.fill(['Ursula', 'Jafar', 'Hades']);
  await p.shot('1-form');
  await p.save();
  await p.page.waitForSelector('#waitingLine:not(.hidden)');
  await p.shot('2-saved');
  assert.equal(await p.page.evaluate(() => orderSlots.some(s => s.char)), false, 'the form is empty again');
  assert.ok(await p.page.$('#menuBar [data-tab="you"] [data-dot="1"]'), 'counted in the notifications');
  await p.fill(['Maleficent', 'Prince John']);
  await p.save();
  await p.page.waitForFunction(() => waitingGames().length === 2);
  assert.equal(p.games.size, 0);
  await p.page.click('#waitingLine');   // to Notifications, Offline
  await p.page.waitForSelector('#ntWaiting');
  await p.shot('3-offline');
  p.nickname = 'Renamed';   // changed on another device meanwhile
  p.net = 'on';
  await p.open('villains.html');   // any page
  await p.page.waitForSelector('#uploadedNote');
  await p.shot('4-uploaded');
  assert.equal(p.games.size, 2);
  assert.equal(p.seats.size, 5);
  // Uploaded, they stay in Notifications until opened or closed.
  await p.page.click('#uploadedNote a');
  await p.page.waitForURL(/notifications\.html/);
  await p.page.waitForFunction(() => document.querySelectorAll('#ntRoot .nt-uploaded').length === 2);
  await p.shot('9-notifications-uploaded');
  await p.page.click('#ntRoot .sheet-close');
  assert.equal((await p.waiting()).length, 1);
  await p.page.click('#ntRoot .nt-uploaded .nt-actions a');
  await p.page.waitForURL(/claim\.html/);
  await p.page.waitForFunction(() => !_waitingAll().length);
  await p.close();
});

test('the answer lost: sent again, it is still one game; one game links to its page', async () => {
  const p = await phone();
  await p.form();
  p.net = 'lost';
  await p.fill(['Ursula', 'Jafar']);
  await p.save();
  await p.page.waitForSelector('#waitingLine:not(.hidden)');
  assert.deepEqual([p.games.size, p.seats.size], [1, 0], 'the game arrived, its players not yet');
  await p.back();
  assert.deepEqual([p.games.size, p.seats.size, (await p.waiting()).filter(w => !w.done).length], [1, 2, 0]);
  assert.match(await p.page.getAttribute('#uploadedNote a', 'href'), new RegExp([...p.games.keys()][0]));
  await p.shot('5-one');
  await p.close();
});

test('the release: nothing waits, and Save again after a lost answer is still one game', async () => {
  const p = await phone();
  p.at = '/';
  await p.form();
  p.net = 'lost';
  await p.fill(['Ursula', 'Jafar']);
  await p.save();
  await p.page.waitForFunction(() => /No connection|Nessuna connessione|connessione/i.test(document.getElementById('err').textContent));
  assert.deepEqual([(await p.waiting()).length, p.games.size], [0, 1]);
  p.net = 'on';
  await p.save();
  await p.page.waitForURL(/claim\.html/);
  assert.deepEqual([p.games.size, p.seats.size], [1, 2]);
  await p.close();
});

test('deleted while waiting: gone from the database too, if it had arrived', async () => {
  const p = await phone();
  await p.form();
  p.net = 'lost';
  await p.fill(['Ursula', 'Jafar']);
  await p.save();
  p.net = 'off-writes';
  await p.page.click('#waitingLine');
  await p.page.click('.waiting-card .btn-danger');
  await p.shot('6-delete');
  await p.page.click('#waitingDeleteOverlay .confirm-sheet-ok');
  await p.page.waitForFunction(() => !waitingGames().length);
  await p.back();
  assert.deepEqual([p.games.size, (await p.waiting()).length], [0, 0]);
  await p.close();
});

test('refused by the database: nothing waits when saving; one that waits stays, and says why', async () => {
  const p = await phone();
  await p.form();
  p.refuse = 'game_players';
  await p.fill(['Ursula', 'Jafar']);
  await p.save();
  await p.page.waitForSelector('#err.show');
  assert.deepEqual([p.games.size, (await p.waiting()).length], [0, 0], 'no game without its players');
  p.net = 'off';
  await p.save();
  await p.page.waitForSelector('#waitingLine:not(.hidden)');
  await p.back();
  assert.deepEqual([p.games.size, (await p.waiting())[0].error], [0, 'refused']);
  await p.close();
});

test('signing out asks first; another account sees and uploads none of them', async () => {
  const p = await phone();
  await p.form();
  p.net = 'off';
  await p.fill(['Ursula', 'Jafar']);
  await p.save();
  await p.page.waitForSelector('#waitingLine:not(.hidden)');
  await p.page.evaluate(() => { signOut(); });
  await p.page.waitForSelector('#signOutOverlay.open');
  await p.shot('8-signout');
  await p.page.evaluate(() => { closeOverlay('signOutOverlay'); _currentUser = { id: 'someone-else' }; waitingGamesAuth(); });
  p.net = 'on';
  await p.page.evaluate(() => uploadWaitingGames());
  assert.equal(p.games.size, 0);
  assert.equal(await p.page.isVisible('#waitingLine'), false);
  assert.equal((await p.waiting()).length, 1);
  await p.close();
});

test('online: straight to its page, as ever, nothing waiting', async () => {
  const p = await phone();
  await p.form();
  await p.fill(['Ursula', 'Jafar']);
  await p.save();
  await p.page.waitForURL(/claim\.html\?game=.*saved=1/);
  assert.deepEqual([p.games.size, p.seats.size, (await p.waiting()).length], [1, 2, 0]);
  await p.close();
});

test('waiting, in Notifications: listed and counted, uploaded from there', async () => {
  const p = await phone();
  await p.form();
  p.net = 'off';
  await p.fill(['Ursula', 'Jafar']);
  await p.save();
  await p.page.waitForSelector('#waitingLine:not(.hidden)');
  p.refuse = 'games';   // online, but not taken yet
  p.net = 'on';
  await p.page.click('#waitingLine');   // to Notifications, Offline
  await p.page.waitForFunction(() => location.pathname.endsWith('notifications.html') && typeof getCurrentProfile === 'function' && getCurrentProfile());
  await p.page.waitForSelector('#ntRoot .waiting-why');
  await p.shot('10-notifications-waiting');
  assert.ok(await p.page.$('#menuBar [data-tab="you"] [data-dot="1"]'));
  // Opened by itself with nothing in Received; Sent has its own list.
  await p.open('notifications.html');
  await p.page.waitForSelector('#ntWaiting');
  await p.page.click('#ntSwitch .seg-btn:nth-child(2)');
  await p.page.waitForSelector('#ntRoot .empty');
  await p.page.click('#ntSwitch .seg-btn:nth-child(3)');
  p.refuse = null;
  await p.page.click('#waitingBtn');
  await p.page.waitForSelector('#ntRoot .nt-uploaded .nt-actions a');
  assert.deepEqual([p.games.size, p.seats.size], [1, 2]);
  await p.close();
});
