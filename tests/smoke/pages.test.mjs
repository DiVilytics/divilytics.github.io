// Every page opens without an error, in English and in Italian, on a phone's
// screen, on the release (/) and on the beta (/beta/); and the tours go
// through every step (a step whose element is missing would be skipped).
// Real data: the pages read the database as a signed-out visitor does.
// Analytics is blocked, so test runs never count as visits.
//
//   cd tests && npm ci && npx playwright install chromium   # once
//   npm run smoke
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Stubs that only forward elsewhere (characters, join, player) aren't pages.
const FORWARDS = new Set(['characters.html', 'join.html', 'player.html']);
const PAGES = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !FORWARDS.has(f)).sort();
// A page opened with what it needs in its address, else its empty state.
const QUERY = { 'villains.html': '?vil=Ursula', 'players.html': '?player=Norrell', 'faq.html': '?topic=Ursula' };

let server, browser;
before(async () => { server = await serve(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); server?.close(); });

// A phone-sized page in a language, analytics blocked; errors collected.
async function open(url, lang) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(l => { try { localStorage.setItem('lang', l); } catch (_) {} }, lang);
  await ctx.route(/google-analytics|googletagmanager/, r => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(1500);   // the data loads after the page
  return { page, errors, close: () => ctx.close() };
}

for (const base of ['', '/beta']) {
  for (const lang of ['en', 'it']) {
    test(`every page opens without errors: ${base || '/'} in ${lang}`, async () => {
      const failed = [];
      for (const f of PAGES) {
        if (f === 'strength.html' && !base) continue;   // the release sends it home
        const { errors, close } = await open(`${server.url}${base}/${f}${QUERY[f] || ''}`, lang);
        if (errors.length) failed.push(`${f}: ${errors.join(' | ')}`);
        await close();
      }
      assert.deepEqual(failed, []);
    });
  }
}

// A tour from its start: every step shown, none skipped (but an optional one). Stepped from here,
// not inside the page: New Game's tour reloads the page at its end.
async function walkTour(page, start) {
  // The steps that must show: all but those marked optional (Install, hidden
  // where it can't help).
  const must = await page.evaluate(async start => { await window[start](); return _tour.steps.flatMap((st, i) => st.optional ? [] : [i]); }, start);
  const seen = [];
  for (let k = 0; k < 50; k++) {
    const i = await page.evaluate(() => (_tour ? _tour.i : null)).catch(() => null);
    if (i === null) break;
    seen.push(i);
    await page.waitForTimeout(150);
    await page.click('.tour-next', { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(150);
  }
  return { must, seen: seen.filter(i => must.includes(i)) };
}

// [page, its tour, what it waits for first (a tour over the page's own data)]
for (const [file, start, ready] of [['index.html', 'startHomeTour'], ['new-game.html', 'startNewGameTour'], ['tournaments.html', 'startTournamentTour'], ['claim.html', 'startClaimTour'],
                                    ['game-log.html', 'startGameLogTour', '#root .game-card'], ['leaderboard.html', 'startLeaderboardTour', '#lb .lb-row'],
                                    ['villains.html', 'startVillainsTour', '.char-roster-item'], ['villains.html?vil=Maleficent', 'startVillainsTour', '#csRoot .cs-mu .mu-grid'],
                                    ['players.html?nick=Norrell', 'startPlayerTour', '#pfGamesList .game-card'], ['charts.html', 'startChartsTour', '#chartStage svg'],
                                    ['faq.html', 'startFaqTour', '#faqRoster .char-roster-item'], ['faq.html?topic=Maleficent', 'startFaqTour', '#faqRoot .faq-item']]) {
  test(`the ${file} tour shows every step`, async () => {
    const { page, errors, close } = await open(`${server.url}/${file}`, 'en');
    if (ready) await page.waitForSelector(ready, { timeout: 20000 });
    const { must, seen } = await walkTour(page, start);
    assert.deepEqual(seen, must);
    assert.deepEqual(errors, []);
    await close();
  });
}
