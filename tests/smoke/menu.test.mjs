// The menu's Play and Log (menu.js): your tournaments not over yet under Play, all of them under Log. Yours are made up.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

let browser, site;
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve()]); });
after(async () => { await browser.close(); await site.close?.(); });

test('your tournaments in Play, the history in Log, the page you are on lit', async () => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 780 }, locale: process.env.SHOT_LANG || 'en' });
  const p = await ctx.newPage();
  const rows = () => p.$$eval('#menuList a', as => as.map(a => [a.getAttribute('href'), a.querySelector('small')?.textContent || '', a.querySelector('i').hasAttribute('data-dot'), a.hasAttribute('aria-current')]));
  const lit = () => p.$eval('#menuBar [aria-current]', b => b.dataset.tab);
  const open = async (path, tab) => {
    await p.goto(`${site.url}/beta/${path}`);
    await p.waitForTimeout(800);
    await p.evaluate(tab => {
      _menuTours = () => [{ id: 'a', name: 'A tournament with quite a long name of its own', org: true, live: true }, { id: 'b', name: 'March', org: false, live: true }, { id: 'c', name: 'April', org: true, live: false }];
      openMenu(tab);
    }, tab);
    if (process.env.SHOTS) { await p.waitForTimeout(300); await p.screenshot({ path: `${process.env.SHOTS}menu-${tab}.png` }); }
  };
  await open('tournaments.html?new', 'play');
  assert.deepEqual(await rows(), [
    ['new-game.html', '', false, false], ['tournaments.html?new', '', false, true],
    ['tournaments.html?t=a', 'organizer', true, false], ['tournaments.html?t=b', '', true, false], ['tournaments.html?t=c', 'organizer | to start', false, false]]);
  assert.equal(await lit(), 'play');
  assert.equal(await p.locator('#tnBack').isVisible(), false);
  assert.equal(await p.locator('#tnDate').count(), 0);
  assert.equal(await p.locator('#tnTitle').innerText(), 'New Tournament');
  await open('tournaments.html', 'games');
  assert.deepEqual(await rows(), [['game-log.html', '', false, false], ['tournaments.html', '', false, true]]);
  assert.equal(await lit(), 'games');
  await ctx.close();
});

test("a tournament's dates: created, one day, from the first game to the last", async () => {
  const p = await browser.newPage();
  await p.goto(`${site.url}/beta/tournaments.html`);
  const at = days => p.evaluate(days => fmtTournamentDate({ created_at: '2026-01-05T12:00:00Z' }, days.map(d => ({ games: d && { played_at: d } }))), days);
  assert.match(await at([null]), /^Created /);
  assert.equal(await at(['2026-11-29T12:00:00Z', '2026-11-29T15:00:00Z']), await p.evaluate(() => fmtDayLong('2026-11-29')));
  assert.equal(await at(['2026-10-11T12:00:00Z', null, '2026-07-30T12:00:00Z']), 'Jul 30 - Oct 11, 2026');
  await p.close();
});

test('the entries never move from page to page', async () => {
  for (const width of [375, 1280]) {
    const at = [];
    for (const path of ['game-log.html', 'tournaments.html', 'players.html', 'faq.html', 'tournaments.html?new']) {
      const p = await browser.newPage({ viewport: { width, height: 700 } });
      await p.goto(`${site.url}/beta/${path}`, { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('#menuBar [data-tab]');
      await p.evaluate(() => document.fonts.ready);
      at.push(await p.evaluate(() => [...document.querySelectorAll('#menuBar :is(i, span)')].map(e => Math.round(e.getBoundingClientRect().left * 2))));
      await p.close();
    }
    for (const x of at) assert.deepEqual(x, at[0]);
  }
});

test('the shortcuts over a pop-up: all on one to read, only the looks on one to fill in', async () => {
  const p = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await p.goto(`${site.url}/beta/villains.html?vil=Maleficent`);
  await p.waitForFunction(() => document.querySelectorAll('#csIdentity .char-guide-link').length === 5);
  const look = () => p.evaluate(() => [document.documentElement.dataset.text || 'medium', document.querySelectorAll('.overlay.open').length]);
  await p.evaluate(() => openGuide());
  await p.waitForSelector('#guideOverlay.open');
  await p.keyboard.press('=');
  assert.deepEqual(await look(), ['large', 1]);
  await p.keyboard.press('-');
  assert.deepEqual(await look(), ['small', 1]);
  await p.keyboard.press('?');
  assert.equal(await p.isVisible('#kbdHelp'), true);
  await p.keyboard.press('Escape');
  assert.deepEqual(await look(), ['small', 1]);   // the list closed, the guide still there
  await p.keyboard.press('/');
  assert.deepEqual(await look(), ['small', 0]);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'csSearchInput');
  await p.keyboard.press('Escape');
  await p.evaluate(() => { openGuide().then(() => document.querySelector('#guideBody').insertAdjacentHTML('beforeend', '<input>')); });
  await p.waitForSelector('#guideBody input');
  await p.keyboard.press('0');
  await p.keyboard.press('l');
  await p.waitForTimeout(300);
  assert.deepEqual(await look(), ['medium', 1]);
  assert.match(p.url(), /villains/);
  await p.evaluate(() => document.querySelector('#guideBody input').remove());
  await p.keyboard.press('l');
  await p.waitForURL(/leaderboard/);
  await p.close();
});
