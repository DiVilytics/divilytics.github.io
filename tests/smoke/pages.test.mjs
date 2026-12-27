// Every page opens without an error, in English and in Italian, on a phone's
// screen, on the release (/) and on the beta (/beta/). The tours: tours.test.mjs.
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
// The pages, and an address that isn't one (the 404 page, in a folder too).
const PAGES = [...fs.readdirSync(ROOT).filter(f => f.endsWith('.html')).sort(), 'nowhere', 'no/such/page.html'];
// A page opened with what it needs in its address, else its empty state.
const QUERY = { 'villains.html': '?vil=Ursula', 'players.html': '?player=Norrell', 'faq.html': '?topic=Ursula', 'strategies.html': '?vil=Ursula', 'connect.html': '?app=villainous-on-render' };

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
        if (['strength.html', 'profile.html'].includes(f) && !base) continue;   // the release sends it home
        const { page, errors, close } = await open(`${server.url}${base}/${f}${QUERY[f] || ''}`, lang);
        // The release's nav, or the beta's menu in its place (menu.js).
        const bars = await page.evaluate(() => ['nav', '#menuBar'].map(s => !!document.querySelector(s)?.getClientRects().length));
        if (bars.join() !== (base ? 'false,true' : 'true,false')) errors.push(`nav, menu shown: ${bars}`);
        if (errors.length) failed.push(`${f}: ${errors.join(' | ')}`);
        await close();
      }
      assert.deepEqual(failed, []);
    });
  }
}
