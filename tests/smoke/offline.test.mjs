// The beta opens and records a game with no connection, and is never older
// than it could be (offline.js, sw.js). The account and its writes are made up:
// nothing reaches the database (the rest is read from it, signed out).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

const USER = '00000000-0000-4000-8000-000000000001';
const PAGES = fs.readFileSync(new URL('../../offline.js', import.meta.url), 'utf8').match(/OFFLINE_PAGES = \[([^\]]+)\]/)[1].match(/[\w-]+(?=')/g).map(p => `${p}.html`);
let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const session = seconds => {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), exp = Math.floor(Date.now() / 1000) + seconds;
  return { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: USER, exp })}.x`, refresh_token: 'x', token_type: 'bearer', expires_in: seconds, expires_at: exp,
    user: { id: USER, aud: 'authenticated', app_metadata: {}, user_metadata: {}, identities: [] } };
};

// A phone, on a server of its own; `signedIn`: as Norrell.
async function phone({ signedIn = false, version = 'v1' } = {}) {
  const server = await serve();
  server.version = version;
  const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
  const it = { server, ctx, errors: [], games: new Map(), seats: new Map(), renewed: 0 };
  await ctx.addInitScript(s => {
    if (localStorage.getItem('test')) return;
    localStorage.setItem('test', '1');
    localStorage.setItem('lang', 'en');
    if (s) localStorage.setItem('sb-qmeqdrzgsyiacwxjpdjk-auth-token', JSON.stringify(s));
  }, signedIn && session(86400));
  await ctx.route(/google-analytics|googletagmanager/, r => r.abort());
  await ctx.route(/supabase\.co/, r => {
    const q = r.request(), url = new URL(q.url()), table = url.pathname.split('/').pop(), method = q.method();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
    if (method === 'OPTIONS') return json(200);
    if (table === 'token') { it.renewed++; return json(200, session(86400)); }
    if (method === 'GET' && table === 'profiles' && url.search.includes(USER)) {
      const p = { id: USER, nickname: 'Norrell', avatar_url: null, default_avatar: null };
      return json(200, q.headers().accept?.includes('pgrst.object') ? p : [p]);
    }
    if (method === 'GET' && table === 'profile_boxes') return json(200, [{ box: 'Wicked to the Core' }]);
    if (method === 'POST' && ['games', 'game_players'].includes(table)) {
      for (const x of [q.postDataJSON()].flat()) (table === 'games' ? it.games : it.seats).set(x.id, x);
      return json(201);
    }
    if (method === 'GET' || method === 'HEAD' || url.pathname.includes('/rpc/')) return r.continue({ headers: { ...q.headers(), authorization: `Bearer ${q.headers().apikey}` } });
    return json(200, []);
  });
  it.page = await ctx.newPage();
  it.page.on('pageerror', e => it.errors.push(`${it.page.url()}: ${e.message}`));
  it.open = f => it.page.goto(`${server.url}/beta/${f}`, { timeout: 15000 });
  // The whole copies kept, by version.
  it.copies = () => it.page.evaluate(async () => {
    const whole = [];
    for (const n of await caches.keys()) if (await (await caches.open(n)).match('/beta/offline-ready')) whole.push(n.split(':')[2]);
    return whole;
  });
  it.copied = async v => {
    for (let i = 0; i < 100; i++) { if ((await it.copies()).join() === v) return; await it.page.waitForTimeout(200); }
    assert.fail(`no copy of ${v}: ${await it.copies()}`);
  };
  it.close = async () => { await ctx.close(); server.close(); assert.deepEqual(it.errors, []); };
  return it;
}

test('every page opens with no connection, the server gone', async () => {
  const p = await phone();
  await p.open('index.html');
  await p.copied('v1');
  await p.ctx.setOffline(true);
  p.server.close();
  for (const f of [...PAGES, '', 'villains.html?vil=Ursula', 'faq']) {
    await p.open(f);
    await p.page.waitForSelector('#offlineLine');
    assert.ok(await p.page.isVisible('#menuBar'), f);
    await p.page.waitForTimeout(400);
  }
  await p.close();
});

test('a game with no connection, the sign-in run out: recorded as yours, uploaded once back', async () => {
  const p = await phone({ signedIn: true });
  await p.open('new-game.html');
  await p.page.evaluate(() => _whenFormReady);
  await p.copied('v1');
  await p.ctx.setOffline(true);
  await p.page.evaluate(s => localStorage.setItem('sb-qmeqdrzgsyiacwxjpdjk-auth-token', JSON.stringify(s)), session(-60));
  const t = Date.now();
  await p.open('new-game.html');
  await p.page.evaluate(() => _whenFormReady);
  assert.ok(Date.now() - t < 5000, 'ready at once');
  assert.equal(await p.page.evaluate(() => getCurrentProfile()?.nickname), 'Norrell');
  assert.deepEqual(await p.page.evaluate(async () => (await keptData(`boxes:${getCurrentUser().id}`)).value), ['Wicked to the Core']);
  assert.ok(await p.page.evaluate(() => [...document.querySelectorAll('.order-slot-portrait')].every(i => i.complete && i.naturalWidth)), 'pictures');
  await p.page.evaluate(() => {
    setPastGame(true);
    ['Ursula', 'Jafar'].forEach((n, i) => Object.assign(orderSlots[i], { char: n, isMe: i === 0, isWinner: i === 1 }));
    renderOrderSlots();
  });
  await p.page.click('#submitBtn');
  await p.page.waitForSelector('#waitingLine:not(.hidden)');
  await p.page.click('#waitingLine');
  await p.page.waitForSelector('#ntWaiting');   // Notifications opens offline too
  await p.page.waitForTimeout(500);
  assert.equal(await p.page.evaluate(() => getCurrentProfile()?.nickname), 'Norrell');
  assert.equal(p.games.size, 0);
  await p.ctx.setOffline(false);
  await p.page.waitForFunction(() => _waitingAll().every(w => w.done), null, { timeout: 20000 });
  assert.deepEqual([p.games.size, p.seats.size, p.renewed > 0], [1, 2, true]);
  assert.equal([...p.games.values()][0].created_by, USER);
  await p.close();
});

test('a new version: seen at once online, kept whole for offline, the old one gone', async () => {
  const p = await phone();
  const version = () => p.page.evaluate(() => ASSET_VERSION);
  await p.open('index.html');
  await p.copied('v1');
  p.server.version = 'v2';
  p.server.broken = /asset\/data\/box-info/;   // its copy can't be finished yet
  await p.open('faq.html');
  assert.equal(await version(), 'v2', 'no older page online');
  await p.page.waitForTimeout(6000);
  assert.deepEqual(await p.copies(), ['v1'], 'the old copy stays until the new one is whole');
  await p.ctx.setOffline(true);
  await p.open('villains.html');
  assert.equal(await version(), 'v1');
  await p.ctx.setOffline(false);
  p.server.broken = null;
  await p.open('villains.html');
  assert.equal(await version(), 'v2');
  await p.copied('v2');
  await p.ctx.setOffline(true);
  await p.open('new-game.html');
  assert.equal(await version(), 'v2');
  await p.close();
});
