// Notifications on this device (push.js, sw.js, the beta): the switch keeps the
// browser's address in the database, signing out drops it, and a message shows a
// notification. The account, its writes and the push service are made up.
//   SHOTS=<folder>/ saves what the page shows.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

const USER = '00000000-0000-4000-8000-000000000001', LANG = process.env.SHOT_LANG || 'en';
let server, browser;
before(async () => { server = await serve(); browser = await chromium.launch({ channel: 'chromium' }); });   // the whole browser: the headless shell can't show notifications
after(async () => { await browser?.close(); server?.close(); });

async function phone({ answer = 'granted', able = true, signedIn = true, iphone = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true,
    ...iphone && { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } });
  if (answer === 'granted') await ctx.grantPermissions(['notifications']);
  const it = { ctx, calls: [], fail: false, errors: [] };
  await ctx.addInitScript(([id, lang, answer, able, signedIn]) => {
    if (!able) delete window.PushManager;
    else {
      let state = localStorage.getItem('t-perm') || 'default';
      Object.defineProperty(Notification, 'permission', { get: () => state });
      Notification.requestPermission = async () => { localStorage.setItem('t-perm', state = answer); return state; };
      const sub = () => localStorage.getItem('t-sub') && { endpoint: 'https://web.push.apple.com/me', toJSON: () => ({ endpoint: 'https://web.push.apple.com/me', keys: { p256dh: 'K', auth: 'A' } }), unsubscribe: async () => { localStorage.removeItem('t-sub'); return true; } };
      PushManager.prototype.getSubscription = async () => sub() || null;
      PushManager.prototype.subscribe = async o => { if (!o.userVisibleOnly || o.applicationServerKey.length !== 87) throw new Error('options'); localStorage.setItem('t-sub', '1'); return sub(); };
    }
    if (localStorage.getItem('test')) return;
    localStorage.setItem('test', '1');
    localStorage.setItem('lang', lang);
    if (!signedIn) return;
    const b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, ''), exp = Math.floor(Date.now() / 1000) + 86400;
    localStorage.setItem('sb-qmeqdrzgsyiacwxjpdjk-auth-token', JSON.stringify({ access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: id, exp })}.x`, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id, aud: 'authenticated', app_metadata: {}, user_metadata: {}, identities: [] } }));
  }, [USER, LANG, answer, able, signedIn]);
  await ctx.route(/supabase\.co/, r => {   // nothing reaches the database
    const q = r.request(), url = new URL(q.url()), name = url.pathname.split('/').pop();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });
    if (q.method() === 'OPTIONS') return json(200, {});
    if (name.endsWith('_push_device')) { it.calls.push([name, q.postDataJSON()]); return it.fail ? json(500, { message: 'no' }) : json(200, null); }
    if (name === 'profiles') { const p = { id: USER, nickname: 'Norrell', avatar_url: null, default_avatar: null }; return json(200, q.headers().accept?.includes('pgrst.object') ? p : [p]); }
    return json(200, []);
  });
  it.page = await ctx.newPage();
  it.page.on('pageerror', e => it.errors.push(e.message));
  it.open = async (f = '/beta/account.html') => { await it.page.goto(server.url + f); await it.page.waitForFunction(s => typeof getCurrentProfile === 'function' && (!s || getCurrentProfile()), signedIn); await it.page.waitForTimeout(500); };
  it.pick = async i => { await it.page.locator('#acctPush .seg-btn').nth(i).click(); await it.page.waitForFunction(() => !_pushBusy); };
  it.on = () => it.page.evaluate(() => _pushOn);
  it.text = () => it.page.locator('#acctPush').innerText();
  it.shot = async n => { if (process.env.SHOTS) await it.page.screenshot({ path: `${process.env.SHOTS}${n}.png` }); };
  it.close = () => { assert.deepEqual(it.errors, []); return ctx.close(); };
  return it;
}

test('offered once in Notifications; on, it stays on; turned off, it stays off', async () => {
  const p = await phone();
  await p.open('/beta/notifications.html'); await p.shot('ask');
  await p.page.click('#pushSheet .confirm-sheet-ok');
  await p.page.waitForFunction(() => _pushOn);
  assert.deepEqual(p.calls, [['save_push_device', { endpoint: 'https://web.push.apple.com/me', p256dh: 'K', auth: 'A', lang: LANG }]]);
  await p.open(); await p.shot('on');
  assert.equal(await p.on(), true, 'on in Account');
  assert.equal(p.calls.length, 1, 'saved once a day');
  await p.page.evaluate(() => localStorage.setItem('divilytics_push_day', 'yesterday'));
  await p.open('/beta/faq.html');
  assert.equal(p.calls.length, 2, 'the next day again, from any page');
  await p.open(); await p.pick(0); await p.shot('off');
  assert.equal(p.calls.at(-1)[0], 'remove_push_device');
  await p.open(); await p.page.evaluate(() => dropPush()); await p.open('/beta/notifications.html');
  assert.equal(await p.on(), false, 'off, signed out and in again: still off');
  assert.equal(p.calls.length, 3);
  await p.close();
});

test('the offer declined: never again, the switch still works', async () => {
  const p = await phone();
  await p.open('/beta/notifications.html');
  await p.page.click('#pushSheet .confirm-sheet-cancel');
  await p.open('/beta/notifications.html');
  assert.equal(await p.page.locator('#pushSheet').count(), 0);
  assert.equal(p.calls.length, 0);
  await p.open(); await p.pick(1);
  assert.equal(await p.on(), true);
  await p.close();
});

test('signing out, from the release too, drops the address; signed in again, it\'s on by itself', async () => {
  const p = await phone();
  await p.open(); await p.pick(1);
  for (const site of ['/beta/', '/']) {
    await p.open(`${site}account.html`);
    await p.page.evaluate(() => dropPush());   // what signing out does first
    assert.equal(p.calls.at(-1)[0], 'remove_push_device', site);
    assert.equal(await p.page.evaluate(() => localStorage.getItem('t-sub')), null, site);
    await p.open('/beta/villains.html');
    assert.equal(await p.on(), true, site);
    assert.equal(p.calls.at(-1)[0], 'save_push_device', site);
  }
  await p.close();
});

test('refused, failed, or a browser that can\'t: off, and it says why', async () => {
  const no = await phone({ answer: 'denied' });
  await no.open(); await no.pick(1); await no.shot('blocked');
  assert.equal(await no.on(), false);
  assert.equal(no.calls.length, 0);
  assert.equal(await no.page.locator('#acctPush .seg').count(), 0);
  await no.close();
  const bad = await phone(); bad.fail = true;
  await bad.open(); await bad.pick(1);
  assert.equal(await bad.on(), false, 'not saved: off');
  await bad.close();
  const ios = await phone({ able: false, iphone: true });
  await ios.open(); await ios.shot('iphone');
  assert.equal(await ios.page.locator('#acctPush a[href="index.html"]').count(), 1);
  await ios.close();
});

test('signed out, or on the release: nothing', async () => {
  const out = await phone({ signedIn: false });
  await out.open('/beta/notifications.html');
  assert.equal(await out.page.locator('#pushSheet').count(), 0);
  await out.close();
  const p = await phone();
  await p.open('/notifications.html');
  assert.equal(await p.page.locator('#pushSheet').count(), 0);
  await p.open('/account.html');
  assert.equal(await p.page.locator('#acctPush').count(), 0);
  await p.close();
});

test('a message shows one notification; tapped, the invitations open', async () => {
  const p = await phone();
  await p.open('/beta/notifications.html');
  await p.page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await p.ctx.newCDPSession(p.page), regs = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated', e => regs.push(...e.registrations));
  await cdp.send('ServiceWorker.enable');
  while (!regs.length) await p.page.waitForTimeout(50);
  const push = body => cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(server.url).origin, registrationId: regs[0].registrationId, data: JSON.stringify({ title: 'DiVilytics', body }) });
  const shown = () => p.page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => n.body));
  for (const m of ['one', 'two']) {
    await push(m);
    for (let i = 0; i < 60 && !(await shown()).includes(m); i++) await p.page.waitForTimeout(50);
  }
  assert.deepEqual(await shown(), ['two'], 'the new one takes the last one\'s place');
  const sw = p.ctx.serviceWorkers()[0];
  await sw.evaluate(async () => { const [n] = await registration.getNotifications(); clients.openWindow = async u => { self.opened = u; }; dispatchEvent(new NotificationEvent('notificationclick', { notification: n })); });
  await p.page.waitForTimeout(500);
  assert.deepEqual(await shown(), []);
  const opened = await sw.evaluate(() => self.opened);
  assert.ok(opened === '/beta/notifications.html?received' || p.page.url().endsWith('?received'), `${opened} ${p.page.url()}`);
  await p.close();
});
