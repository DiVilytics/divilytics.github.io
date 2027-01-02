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
  const it = { server, ctx, errors: [], games: new Map(), seats: new Map(), renewed: 0, rows: {} };   // rows: what a table answers, made up
  await ctx.addInitScript(s => {
    if (localStorage.getItem('test')) return;
    localStorage.setItem('test', '1');
    localStorage.setItem('lang', 'en');
    if (s) localStorage.setItem('sb-qmeqdrzgsyiacwxjpdjk-auth-token', JSON.stringify(s));
  }, signedIn && session(86400));
  await ctx.route(/supabase\.co/, r => {
    const q = r.request(), url = new URL(q.url()), table = url.pathname.split('/').pop(), method = q.method();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
    if (method === 'OPTIONS') return json(200);
    if (table === 'token') { it.renewed++; return json(200, session(86400)); }
    if (method === 'GET' && table === 'profiles' && url.search.includes(USER)) {
      const p = { id: USER, nickname: 'Norrell', avatar_url: null, default_avatar: null };
      return json(200, q.headers().accept?.includes('pgrst.object') ? p : [p]);
    }
    if (method === 'GET' && it.rows[table]) return json(200, it.rows[table]);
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
    for (const n of await caches.keys()) if ((await (await caches.open(n)).match('/beta/offline-ready'))?.headers.get('x-whole')) whole.push(n.split(':')[2]);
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
  await p.open('leaderboard.html');
  await p.page.waitForFunction(() => dataShown.get('lb'), null, { timeout: 15000 });
  await p.copied('v1');
  await p.ctx.setOffline(true);
  p.server.close();
  // The tag says when what's shown is from; a page with nothing of the database, only that it's offline.
  await p.open('leaderboard.html');
  await p.page.waitForFunction(() => /^Data updated on \w+ \d+, \d{4}, \d/.test(document.querySelector('.offline-why')?.textContent));
  await p.open('faq.html');
  assert.equal(await p.page.textContent('.offline-why'), "You're offline.");
  // A villain's F.A.Q. and strategies, and the search, are in the copy too.
  await p.open('villains.html?vil=Ursula');
  await p.page.waitForFunction(() => document.querySelectorAll('#csIdentity .char-guide-link').length === 5);
  assert.deepEqual(await p.page.evaluate(async () => {
    const got = [];
    await openFaq(); got.push(!!document.querySelector('#guideBody .faq-item'));
    await openStrategies(); got.push(!!document.querySelector('#guideBody .faq-item'));
    closeOverlay('guideOverlay');
    return got;
  }), [true, true]);
  await p.page.fill('#csSearchInput', 'trident');
  await p.page.waitForSelector('#finderOut .find-row');
  assert.ok(await p.page.locator('#finderOut .find-tabs .seg-btn:not(:disabled)').count() >= 3);
  for (const f of [...PAGES, '', 'villains.html?vil=Ursula', 'faq']) {
    await p.open(f);
    await p.page.waitForSelector('#offlineTag', { state: 'attached' });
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
  // At the page's end the offline tag is clear of Save.
  await p.page.evaluate(() => window.scrollTo(0, 1e5));
  assert.ok(await p.page.evaluate(() => submitBtn.getBoundingClientRect().bottom <= offlineTag.getBoundingClientRect().top));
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

test('Account with no connection: your boxes, not changed; the tag closes with a tap outside', async () => {
  const p = await phone({ signedIn: true });
  p.rows.user = { ...session(9).user, identities: [{ id: '1', identity_id: '1', provider: 'discord', identity_data: { email: 'a@example.com' } }] };
  await p.open('account.html');
  await p.page.waitForSelector('.box-option.selected');
  const linked = () => p.page.$$eval('#identitiesList .identity-row', a => a.map(r => [r.querySelector('.identity-linked-badge') ? 'linked' : 'link', r.querySelector('.identity-meta')?.textContent || '', r.querySelector('button').disabled]));
  assert.deepEqual(await linked(), [['linked', 'a@example.com', true], ['link', '', false]]);
  await p.copied('v1');
  await p.ctx.setOffline(true);
  await p.page.waitForFunction(() => document.querySelectorAll('#identitiesList button:disabled').length === 2);
  await p.open('account.html');
  await p.page.waitForSelector('.box-option.selected');
  // The sign-ins as last seen, nothing to tap; a cover not there is a plain gray one.
  assert.deepEqual(await linked(), [['linked', 'a@example.com', true], ['link', '', true]]);
  assert.match(await p.page.innerText('#identitiesList'), /back online/);
  await p.page.waitForFunction(() => [...document.querySelectorAll('#boxPicker img')].every(i => i.src.startsWith('data:image/svg') && i.naturalWidth));
  const boxes = () => p.page.$$eval('.box-option.selected', a => a.map(b => b.dataset.box));
  assert.deepEqual(await boxes(), ['Wicked to the Core']);
  await p.page.click('.box-option:not(.selected)');
  await p.page.waitForSelector('#boxesErr.show');
  assert.deepEqual(await boxes(), ['Wicked to the Core']);
  await p.page.click('#offlineTag');
  assert.match(await p.page.innerText('#offlineTag[aria-expanded="true"] .offline-why'), /^Data updated on/);
  await p.page.click('h1, h2, .page-title');
  await p.page.waitForSelector('#offlineTag[aria-expanded="false"]');
  await p.close();
});

test('Home and Notifications with no connection: when the data is from, the invitations as last seen', async () => {
  const p = await phone({ signedIn: true }), T = '00000000-0000-4000-8000-0000000000', at = '2026-12-01T10:00:00Z';
  p.rows.pending_invites = [{ id: T + '10', created_at: at, invited_by: T + '02', invited_user: USER, pending_player_id: T + '11', pending_players: { name: 'Nor' } }];
  p.rows.tournament_invites = [{ id: T + '12', created_at: at, invited_by: T + '02', invited_user: USER, tournament_players: { name: 'Nor', tournaments: { id: T + '13', name: 'Cup' } } }];
  p.rows.games = [{ id: T + '14', created_at: at, played_at: at, created_by: T + '02' }];
  p.rows.game_players = [{ id: T + '15', game_id: T + '14', character: 'Ursula', position: 1, is_winner: true, pending_player_id: T + '11' }];
  await p.open('notifications.html?received');
  await p.page.waitForSelector('.nt-game');
  assert.equal(await p.page.locator('.nt-card button:disabled').count(), 0);
  await p.copied('v1');
  await p.ctx.setOffline(true);
  await p.open('notifications.html?received');
  await p.page.waitForSelector('.nt-game');
  assert.equal(await p.page.locator('.nt-card').count(), 2);
  assert.equal(await p.page.locator('.nt-actions button:not(:disabled)').count(), 0);
  const why = re => p.page.waitForFunction(re => new RegExp(re).test(document.querySelector('.offline-why')?.textContent), re);
  await why('^Data updated on .*answer invitations');
  if (process.env.SHOTS) { await p.page.click('#offlineTag'); await p.page.screenshot({ path: `${process.env.SHOTS}/nt-offline.png` }); }
  await p.page.evaluate(() => setNtMode('games'));
  await why('^Data updated on .*upload by themselves');
  await p.page.evaluate(() => setNtMode('sent'));   // never opened here
  await p.page.waitForFunction(() => /wasn't opened before/.test(ntRoot.textContent));
  await p.open('index.html');
  await why('^Data updated on .*Each page');
  if (process.env.SHOTS) { await p.page.click('#offlineTag'); await p.page.screenshot({ path: `${process.env.SHOTS}/home-offline.png` }); }
  await p.close();
});

test('the villains\' order: remembered, changed by a tap or a link to a group; a villain\'s way back follows it', async () => {
  const p = await phone(), on = () => p.page.getAttribute('.cs-roster-seg .on', 'data-id'), open = async f => { await p.open(f); await p.page.waitForSelector('.cs-roster-seg'); };
  await open('villains.html');
  assert.equal(await on(), 'box');
  await p.page.click('.cs-roster-seg [data-id="az"]');
  await open('villains.html');
  assert.equal(await on(), 'az');
  await open('villains.html?pace=green');
  await open('villains.html');
  assert.equal(await on(), 'pace');
  await p.open('villains.html?vil=Ursula');
  await p.page.waitForFunction(() => /\?pace=\w+/.test(document.querySelector('#csBack a, a#csBack')?.href));
  await open('villains.html?box=' + await p.page.evaluate(() => boxAnchorId('The Worst Takes It All')));
  await open('villains.html');
  assert.equal(await on(), 'box');
  await p.close();
});

test("your avatar's ring in the menu: 17px with it, gold on your best win streak, gone at sign-out", async () => {
  const p = await phone({ signedIn: true });
  await p.open('profile.html');
  await p.page.waitForFunction(() => pfLoaded && document.querySelector('.menu-sub .menu-avatar'), null, { timeout: 25000 });
  assert.deepEqual(await p.page.evaluate(() => ['', 'W', 'WLW', 'WWL', 'WWLW', 'LWW'].map(s => {
    const { best, now } = _winStreaks([...s].map((_, i) => ({ id: i, played_at: `2026-01-0${i + 1}` })).reverse(), [...s].map((w, i) => ({ game_id: i, is_winner: w === 'W' })).reverse());
    return best + (now ? '!' : '');
  })), ['0', '1!', '1!', '2', '2', '2!']);
  const ring = on => p.page.evaluate(on => { keepMenuFire(on); const a = document.querySelector('.menu-sub .menu-avatar'), c = getComputedStyle(a); return [a.getBoundingClientRect().width + 2 * (parseFloat(c.outlineWidth) + parseFloat(c.outlineOffset)), c.outlineColor]; }, on);
  assert.deepEqual([await ring(false), await ring(true)], [[17, 'rgb(124, 106, 247)'], [17, 'rgb(230, 162, 0)']]);   // the light theme's gold
  await p.page.evaluate(() => forgetMenu());
  assert.equal(await p.page.evaluate(() => localStorage.getItem('divilytics_menu_fire')), null);
  await p.close();
});

test("the menu's light: for data slow to come, not for the offline copy nor with no connection", async () => {
  const p = await phone(), lit = () => p.page.evaluate(() => document.documentElement.classList.contains('downloading'));
  let let_go, asked = false; const held = new Promise(r => { let_go = r; });
  await p.ctx.route(/empty-light\.mp3/, async r => { asked = true; await held; await r.continue(); });
  await p.open('faq.html');
  for (let i = 0; i < 75 && !asked; i++) await p.page.waitForTimeout(200);
  assert.ok(asked, 'the copy is being made');
  await p.page.waitForTimeout(1200);
  assert.equal(await lit(), false, 'in silence');
  let_go();
  await p.copied('v1');
  await p.page.evaluate(() => { whileDownloading(new Promise(r => setTimeout(r, 400))); });
  await p.page.waitForTimeout(1000);
  assert.equal(await lit(), false, 'quick: no light');
  await p.page.evaluate(() => { whileDownloading(new Promise(r => { window.came = r; })); });
  await p.page.waitForFunction(() => document.documentElement.classList.contains('downloading'));
  await p.page.evaluate(() => came());
  await p.page.waitForFunction(() => !document.documentElement.classList.contains('downloading'));
  await p.ctx.setOffline(true);
  await p.page.evaluate(() => { whileDownloading(new Promise(() => {})); });
  await p.page.waitForTimeout(1100);
  assert.equal(await lit(), false);
  await p.open('new-game.html');
  assert.equal(await p.page.textContent('.offline-why'), "You're offline: you can play and save, the game uploads later.");
  await p.close();
});

test('the release: nothing of offline (no copy, no tag, no tab, tournaments as ever)', async () => {
  const p = await phone({ signedIn: true }), open = f => p.page.goto(`${p.server.url}/${f}`, { timeout: 15000 });
  await open('notifications.html');
  await p.page.waitForSelector('#ntSwitch .seg');
  assert.deepEqual(await p.page.$$eval('#ntSwitch .seg-btn', b => b.map(x => x.textContent)), ['Received', 'Sent']);
  await open('tournaments.html?new');
  await p.page.waitForSelector('#tnFormSave');
  await p.page.waitForTimeout(3500);   // past when the copy would start
  assert.deepEqual(await p.page.evaluate(async () => [(await caches.keys()).length, (await navigator.serviceWorker.getRegistrations()).length]), [0, 0]);
  await p.ctx.setOffline(true);
  await p.page.waitForFunction(() => isOffline());
  assert.ok(!await p.page.$('#offlineTag') && !await p.page.isDisabled('#tnFormSave') && !await p.page.isVisible('#tnFormOffline'));
  await p.close();
});

test('a new version: every page opens at once from the copy, the next one is new once its copy is whole', async () => {
  const p = await phone();
  const version = () => p.page.evaluate(() => ASSET_VERSION);
  await p.open('index.html');
  await p.copied('v1');
  p.server.version = 'v2';
  p.server.changed = { 'asset/data/box-info.json': '\n' };
  p.server.broken = /asset\/data\/box-info/;   // its copy can't be finished yet
  p.server.delay = 3000;
  const t = Date.now();
  await p.page.goto(`${p.server.url}/beta/faq.html`, { waitUntil: 'domcontentloaded' });
  assert.ok(Date.now() - t < 2000, `no wait for a slow network: ${Date.now() - t} ms`);
  assert.equal(await version(), 'v1');
  p.server.delay = 0;
  await p.open('faq.html');
  await p.page.waitForTimeout(5000);
  assert.deepEqual(await p.copies(), ['v1'], 'the old copy stays until the new one is whole');
  await p.ctx.setOffline(true);
  await p.open('villains.html');
  assert.equal(await version(), 'v1');
  await p.ctx.setOffline(false);
  p.server.broken = null;
  await p.open('villains.html');
  await p.copied('v2');
  await p.open('faq.html');
  assert.equal(await version(), 'v2', 'new, by itself');
  // Its own pages complete the copy the older ones made.
  await p.page.waitForFunction(async () => (await (await caches.open((await caches.keys())[0])).match('/beta/offline-ready')).headers.get('x-by') === 'v2', null, { timeout: 15000 });
  await p.ctx.setOffline(true);
  await p.open('new-game.html');
  assert.equal(await version(), 'v2');
  await p.close();
});

test('a new version without a page this one had: copied all the same', async () => {
  const p = await phone();
  await p.open('index.html');
  await p.copied('v1');
  p.server.version = 'v2';
  p.server.gone = /^\/changelog\.html/;
  await p.open('index.html');
  await p.copied('v2');
  await p.open('villains.html');
  assert.equal(await p.page.evaluate(() => ASSET_VERSION), 'v2');
  await p.close();
});

test('a new version whose copy can\'t be made: after a day, from the network', async () => {
  const p = await phone();
  await p.open('index.html');
  await p.copied('v1');
  p.server.version = 'v2';
  p.server.changed = { 'faq.js': '\n' };
  p.server.broken = /faq\.js/;
  await p.open('index.html');
  const behind = () => p.page.evaluate(async () => { for (const n of await caches.keys()) { const r = await (await caches.open(n)).match('/beta/offline-behind'); if (r) return +await r.text(); } return 0; });
  for (let i = 0; i < 50 && !await behind(); i++) await p.page.waitForTimeout(200);
  assert.ok(await behind(), 'known to be behind');
  await p.open('villains.html');
  assert.equal(await p.page.evaluate(() => ASSET_VERSION), 'v1');
  await p.page.evaluate(async () => { for (const n of await caches.keys()) { const c = await caches.open(n); if (await c.match('/beta/offline-behind')) await c.put('/beta/offline-behind', new Response(String(Date.now() - 2 * 86400e3))); } });
  await p.open('villains.html');
  assert.equal(await p.page.evaluate(() => ASSET_VERSION), 'v2');
  await p.close();
});

test('the first copy: pages open from it once the code is there, the pictures after, taken up again if stopped', async () => {
  const p = await phone();
  p.server.broken = /asset\/movers\//;   // stops there
  await p.open('faq.html');
  const ready = () => p.page.evaluate(async () => { for (const n of await caches.keys()) { const r = await (await caches.open(n)).match('/beta/offline-ready'); if (r) return r.headers.get('x-whole') || 'code'; } return ''; });
  for (let i = 0; i < 75 && !await ready(); i++) await p.page.waitForTimeout(200);
  assert.equal(await ready(), 'code');
  for (let i = 0; i < 75 && !p.server.copied.some(f => f.startsWith('asset/movers/')); i++) await p.page.waitForTimeout(200);
  const at = re => p.server.copied.findIndex(f => re.test(f)), last = re => p.server.copied.findLastIndex(f => re.test(f));
  assert.ok(last(/\.(js|css)$/) < at(/^asset\/logos/), 'the code, then the logo');
  assert.ok(at(/^asset\/logos/) < at(/^asset\/audio/) && at(/^asset\/audio/) < at(/^asset\/villains/) && last(/^asset\/villains/) < last(/^asset\/movers/), 'the sound, the portraits, the movers');
  p.server.delay = 3000;
  const t = Date.now();
  await p.page.goto(`${p.server.url}/beta/villains.html`, { waitUntil: 'domcontentloaded' });
  assert.ok(Date.now() - t < 2000, `at once: ${Date.now() - t} ms`);
  p.server.delay = 0; p.server.broken = null; p.server.copied.length = 0;
  await p.open('faq.html');
  await p.copied('v1');
  assert.ok(!p.server.copied.some(f => /\.(js|css)$/.test(f)), 'the code not again');
  await p.close();
});

test('a new version downloads only what changed; a file kept wrong is downloaded again', async () => {
  const p = await phone();
  await p.open('changelog.html');
  await p.copied('v1');
  assert.ok(p.server.copied.length > 100, 'the first time, everything');
  await p.page.evaluate(async () => {   // not what its version had
    const c = await caches.open((await caches.keys())[0]), [q] = await c.keys('charts.js', { ignoreSearch: true });
    await c.put(q, new Response('wrong'));
  });
  p.server.copied.length = 0;
  p.server.changed = { 'faq.js': '\n// v2', 'asset/data/box-info.json': '\n' };
  p.server.version = 'v2';
  await p.open('changelog.html');
  await p.copied('v2');
  const got = p.server.copied.filter(f => !f.endsWith('.html')).sort();
  assert.deepEqual(got, ['asset/data/box-info.json', 'charts.js', 'config.js', 'faq.js', 'offline-files.json']);
  await p.ctx.setOffline(true);
  await p.open('faq.html');
  assert.equal(await p.page.evaluate(() => ASSET_VERSION), 'v2');
  await p.page.waitForSelector('main');
  assert.deepEqual(await p.page.evaluate(async () => [(await (await fetch('faq.js?v=v2')).text()).endsWith('// v2'), (await (await fetch('charts.js?v=v2')).text()) !== 'wrong']), [true, true]);
  await p.close();
});

test('the lock-screen sound plays with no connection, in parts as a browser asks', async () => {
  const p = await phone();
  await p.open('index.html');
  await p.copied('v1');
  await p.ctx.setOffline(true);
  await p.open('new-game.html');
  const r = await p.page.evaluate(async () => {
    const x = await fetch('asset/audio/empty-light.mp3', { headers: { range: 'bytes=100-199' } });
    const a = new Audio('asset/audio/empty-light.mp3');
    a.muted = true;
    await a.play();
    return [x.status, (await x.arrayBuffer()).byteLength, x.headers.get('content-range').startsWith('bytes 100-199/'), a.duration > 50];
  });
  assert.deepEqual(r, [206, 100, true, true]);
  await p.close();
});

test('a tournament with no connection is only looked at; New Tournament opens, not saved', async () => {
  const p = await phone({ signedIn: true });
  const id = '00000000-0000-4000-8000-0000000000aa';
  await p.open('tournaments.html?new');
  await p.page.waitForSelector('#tnForm:not(.hidden)');
  // A tournament of yours as kept: you organize it and play in it.
  await p.page.evaluate(async ([id, me]) => {
    const tour = { id, name: 'Forbidden Mountain Cup', event_date: '2026-12-29', current_stage: 1, table_size: 2, stages: 2, format: 'points', scoring: 'official', villain_pool: ['Ursula', 'Jafar'], organizer: me };
    const seats = [['p1', 'Ursula'], ['p2', 'Jafar']].map(([player_id, character], position) => ({ player_id, character, position }));
    await idbSet(`${KEPT_DATA_PREFIX}tn:${id}:${me}`, JSON.stringify({ tour, players: [{ id: 'p1', name: 'Norrell', user_id: me, withdrawn_after: null }, { id: 'p2', name: 'Bea', user_id: null, withdrawn_after: null }],
      tables: [{ id: 'tb', tournament_id: id, stage: 1, table_no: 1, seats }], organizers: [me], invites: [], profiles: [{ id: me, nickname: 'Norrell' }] }));
  }, [id, USER]);
  await p.copied('v1');
  await p.ctx.setOffline(true);
  await p.page.waitForFunction(() => document.getElementById('tnFormSave').disabled);
  assert.ok(await p.page.isVisible('#tnFormOffline'));
  await p.open(`tournaments.html?t=${id}`);
  await p.page.waitForSelector('.tn-you');
  await p.page.waitForTimeout(500);
  const does = () => p.page.evaluate(() => [...document.querySelectorAll('#tnRoot [onclick]')].map(b => b.getAttribute('onclick').split('(')[0])
    .filter(f => !['tnToggleOptions', 'tnHelp', 'tnShare', 'tnSetView', 'startTournamentTour'].includes(f)));
  assert.deepEqual(await does(), []);
  if (process.env.SHOTS) await p.page.screenshot({ path: `${process.env.SHOTS}/tn-offline.png` });
  await p.close();
});

test('Don\'t lock the screen: held only while a game runs, remembered', async () => {
  const p = await phone();
  await p.ctx.addInitScript(() => {
    window.held = 0;
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
      held++;
      const l = new EventTarget();
      l.release = async () => { held--; l.dispatchEvent(new Event('release')); };
      return l;
    } } });
  });
  await p.open('new-game.html');
  await p.page.evaluate(() => _whenFormReady);
  const held = n => p.page.waitForFunction(n => held === n, n);
  const start = () => p.page.evaluate(() => {
    ['Ursula', 'Jafar'].forEach((n, i) => { orderSlots[i].char = n; });
    renderOrderSlots();
    startLive();
  });
  await start();
  await p.page.waitForSelector('#wakeBtn:not(.on)');
  assert.match(await p.page.textContent('#wakeBtn'), /locks by itself/);
  await held(0);
  await p.page.click('#wakeBtn');
  await held(1);
  assert.match(await p.page.textContent('#wakeBtn'), /stays on/);
  if (process.env.SHOTS) await p.page.screenshot({ path: `${process.env.SHOTS}/wake.png` });
  await p.page.evaluate(() => stopLive());
  await held(0);
  await p.page.evaluate(() => startLive());
  await held(1);
  await p.open('new-game.html');   // reloaded: still on, the game still running
  await p.page.waitForSelector('#wakeBtn.on');
  await held(1);
  await p.page.click('#tapResume', { timeout: 1500 }).catch(() => {});
  await p.page.click('#wakeBtn');
  await held(0);
  await p.close();
});

test("a tournament table's game with no connection: opened from the menu, played on, saved once back", async () => {
  const p = await phone({ signedIn: true });
  const saves = [];
  await p.ctx.route(/rpc\/save_tournament_table/, r => {
    if (r.request().method() !== 'OPTIONS') saves.push(r.request().postDataJSON());
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: 'null' });
  });
  await p.open('faq.html');
  await p.page.evaluate(() => {
    const seats = ['Ursula', 'Jafar'].map((character, position) => ({ position, player_id: `p${position}`, character, name: character }));
    liveGame.markStarted(Date.now() - 600000);
    liveGame.setTurns(3);
    liveGame.persist({ slots: seats, tournament: { tourId: 'tour', tableId: 'tb', stage: 1, tableNo: 1, tourName: 'Cup', startedAt: Date.now() - 600000, seats, actions: [] } });
  });
  await p.copied('v1');
  await p.ctx.setOffline(true);
  await p.open('faq.html');
  await p.page.evaluate(() => openMenu('play'));
  await p.page.click('#menuList a');   // Game in progress
  await p.page.waitForSelector('#tnLive:not(.hidden)');
  await p.page.waitForFunction(() => { const m = [...document.querySelectorAll('#liveMovers img')]; return m.length === 2 && m.every(i => i.naturalWidth); });
  await p.page.evaluate(() => { document.getElementById('tapResume').classList.add('hidden'); tnTapPlaying(0); });
  await p.page.click('#tnPlaceWon');
  assert.ok(await p.page.isVisible('#tgOffline'));
  assert.ok(await p.page.isDisabled('#tnSaveBtn') && await p.page.isDisabled('#tnDiscardBtn'));
  if (process.env.SHOTS) await p.page.screenshot({ path: `${process.env.SHOTS}/tg-offline.png` });
  await p.open('tournament-game.html?table=tb');   // closed and opened again: as it was
  await p.page.waitForSelector('#tnRanking .winner');
  assert.ok(await p.page.isDisabled('#tnSaveBtn'));
  await p.ctx.setOffline(false);
  await p.page.waitForFunction(() => !document.getElementById('tnSaveBtn').disabled);
  await p.page.evaluate(() => tnSaveGame());
  await p.page.waitForURL(/tournaments\.html\?t=tour/);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].results.length, 2);
  await p.close();
});
