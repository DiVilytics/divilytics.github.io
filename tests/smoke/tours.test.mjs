// The tours go through every step (a step whose element is missing would be
// skipped), and each can be read: its bubble inside the window, not over what
// it's about. On the release, and on the beta with the menu at the bottom (the
// smallest phone, Safari's bars taken off, large text) and on top (a computer).
// Real data, signed out; analytics blocked (pages.test.mjs).
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

let server, browser;
before(async () => { server = await serve(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

const SCREENS = [
  { name: 'the release',         base: '',      width: 375,  height: 812 },
  { name: 'the beta, a phone',   base: '/beta', width: 375,  height: 553, text: 'large' },
  { name: 'the beta, a computer', base: '/beta', width: 1280, height: 800 },
];

// [page, its tour, what it waits for first (a tour over the page's own data), a role to take (a tournament's page)]
const TOURS = [
  ['tournaments.html', 'startTournamentTour', '#tnRoot .tn-card'], ['tournaments.html?new', 'startTournamentTour', '#tnForm:not(.hidden)'],
  ['tournaments.html?b=battle-royale-4', 'startTournamentTour', '.ct-bracket .tn-bk-box'],
  ...['viewer', 'player', 'organizer'].map(role => ['tournaments.html?t=00000000-0000-4000-8000-000000000000', 'startTournamentTour', '#tnRoot .empty', role]),
  ['index.html', 'startHomeTour'], ['new-game.html', 'startNewGameTour'], ['claim.html', 'startClaimTour'],
  ['game-log.html', 'startGameLogTour', '#root .game-card'], ['leaderboard.html', 'startLeaderboardTour', '#lb .lb-row'],
  ['villains.html', 'startVillainsTour', '.char-roster-item'], ['villains.html?vil=Maleficent', 'startVillainsTour', '#csRoot .cs-mu .mu-grid'],
  ['players.html', 'startPlayerTour', '#pfTourBtn:not(:disabled)'], ['players.html?nick=Norrell', 'startPlayerTour', '#pfGamesList .game-card'], ['charts.html', 'startChartsTour', '#chartStage svg'],
  ['faq.html', 'startFaqTour', '#faqRoster .char-roster-item'], ['faq.html?topic=Maleficent', 'startFaqTour', '#faqRoot .faq-item'],
  ['strategies.html', 'startStrategiesTour', '#stRoster .char-roster-item'], ['strategies.html?vil=Maleficent', 'startStrategiesTour', '#stRoot .faq-item'], ['notifications.html', 'startNotificationsTour'],
];

// The step shown: its number, and what's wrong with where it is.
const look = () => {
  if (!_tour) return null;
  const box = s => document.querySelector(s).getBoundingClientRect(), b = box('.tour-bubble'), s = box('.tour-spot'), bad = [];
  if (b.top < 0 || b.left < 0 || b.bottom > innerHeight + 1 || b.right > innerWidth + 1) bad.push('the bubble is cut');
  if (s.bottom < 20 || s.top > innerHeight - 20) bad.push('its element is out of sight');
  // An element with room for the bubble above or below it is never covered.
  const over = Math.min(b.bottom, s.bottom) - Math.max(b.top, s.top);
  if (over > 1 && s.height + b.height + 30 < innerHeight) bad.push(`the bubble covers ${Math.round(over)}px of it`);
  // The menu stays in sight, never over the lit element; a game in progress has none.
  const menu = document.getElementById('menu'), el = _tourEl(_tour.steps[_tour.i]);
  const shown = !!menu?.getClientRects().length && getComputedStyle(menu).visibility === 'visible', none = !!_tour.steps[_tour.i].noMenu;
  if (menu && shown === none) bad.push(none ? 'the menu is over a game in progress' : 'the menu is hidden');
  if (shown && !el.closest('#menu, .overlay, .tap-resume')) {
    const m = menu.getBoundingClientRect(), hid = Math.min(m.bottom, s.bottom) - Math.max(m.top, s.top);
    if (hid > 1) bad.push(`the menu covers ${Math.round(hid)}px of it`);
  }
  return { i: _tour.i, bad: bad.map(x => `step ${_tour.i + 1}: ${x}`) };
};

// Stepped from here, not inside the page: New Game's tour reloads the page at its end.
async function walkTour(page, start) {
  // The steps that must show: all but those marked optional.
  const must = await page.evaluate(async start => { await window[start](); return _tour.steps.flatMap((st, i) => st.optional ? [] : [i]); }, start);
  const seen = [], bad = [];
  for (let k = 0; k < 50; k++) {
    // The lit box slides to it (0.2s), the page with it: looked at once still.
    await page.waitForTimeout(300);
    await page.waitForFunction(() => !_tour || (!_tour.sliding && !document.getAnimations().some(a => a.playState === 'running' && a.effect?.target?.matches?.('#menuList'))), null, { timeout: 3000 }).catch(() => {});
    const step = await page.evaluate(look).catch(() => null);
    if (!step) break;
    seen.push(step.i);
    bad.push(...step.bad);
    await page.click('.tour-next', { timeout: 3000 }).catch(() => {});
  }
  return { must, seen: seen.filter(i => must.includes(i)), bad };
}

for (const { name, base, width, height, text } of SCREENS) {
  describe(name, { concurrency: 4 }, () => {
    for (const [file, start, ready, role] of TOURS) {
      test(`the ${file} tour shows every step${role ? `, as ${role}` : ''}`, async () => {
        const ctx = await browser.newContext({ viewport: { width, height }, isMobile: width < 760, hasTouch: width < 760 });
        await ctx.addInitScript(size => { try { localStorage.setItem('lang', 'en'); if (size) localStorage.setItem('textSize', size); } catch (_) {} }, text);
        const page = await ctx.newPage(), errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
        await page.goto(`${server.url}${base}/${file}`, { waitUntil: 'load' });
        await page.waitForTimeout(1500);   // the data loads after the page
        if (ready) await page.waitForSelector(ready, { timeout: 20000 });
        if (role) await page.evaluate(role => { window._tnRole = () => role; }, role);
        const { must, seen, bad } = await walkTour(page, start);
        assert.deepEqual(seen, must);
        assert.deepEqual(bad, []);
        assert.deepEqual(errors, []);
        await ctx.close();
      });
    }
  });
}
