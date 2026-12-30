// What a visit sends (visits.js): the page alone, no nickname, no code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

function visit(url, { referrer = '', visible = true, page, webdriver = false, cookie = '' } = {}) {
  const sent = [], cookies = [], on = {};
  const document = {
    referrer, visibilityState: visible ? 'visible' : 'hidden', currentScript: { dataset: page ? { page } : {} },
    get cookie() { return cookie; }, set cookie(v) { cookies.push(v); },
    addEventListener: (k, f) => { on[k] = f; }, removeEventListener: k => { delete on[k]; },
  };
  load(['visits.js'], { document, location: new URL(url), URL, URLSearchParams, screen: { width: 375 }, navigator: { webdriver, sendBeacon: u => { sent.push(new URL(u)); return true; } } });
  return { sent, cookies, show: () => { document.visibilityState = 'visible'; on.visibilitychange?.(); } };
}
const SITE = 'https://divilytics.github.io';

test('the page, never what follows it', () => {
  const { sent } = visit(`${SITE}/beta/players.html?nick=Norrell&code=SECRET#x`, { referrer: `${SITE}/claim.html?code=SECRET` });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].origin + sent[0].pathname, 'https://divilytics.goatcounter.com/count');
  assert.equal(sent[0].searchParams.get('p'), '/beta/players.html');
  assert.equal(sent[0].searchParams.get('r'), '');
  assert.doesNotMatch(sent[0].href, /Norrell|SECRET/);
});

test('the home is one page; another site is its name alone; a missing page is /404', () => {
  assert.equal(visit(`${SITE}/index.html`).sent[0].searchParams.get('p'), '/');
  assert.equal(visit(`${SITE}/`, { referrer: 'https://www.reddit.com/r/x?u=Norrell' }).sent[0].searchParams.get('r'), 'https://www.reddit.com');
  assert.equal(visit(`${SITE}/Norrell`, { page: '/404' }).sent[0].searchParams.get('p'), '/404');
});

test('not from a computer in development, nor from a robot; once it is seen', () => {
  assert.equal(visit('http://localhost:8000/').sent.length, 0);
  assert.equal(visit(`${SITE}/`, { webdriver: true }).sent.length, 0);
  const v = visit(`${SITE}/`, { visible: false });
  assert.equal(v.sent.length, 0);
  v.show(); v.show();
  assert.equal(v.sent.length, 1);
});

test('Google Analytics\' cookies go, the others stay', () => {
  const { cookies } = visit(`${SITE}/`, { cookie: '_ga=1; _ga_6MTR=2; other=3' });
  assert.deepEqual([...new Set(cookies.map(c => c.split('=')[0]))], ['_ga', '_ga_6MTR']);
  assert.ok(cookies.every(c => c.includes('max-age=0')));
});
