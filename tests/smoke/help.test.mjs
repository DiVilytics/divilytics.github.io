// Help during a game (its sheet and its search, kept to the table) and the
// Villains' search (villains and cards, a few at a time), in both languages.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

let browser, site;
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve()]); });
after(async () => { await browser.close(); await site.close?.(); });
const shot = async (p, name) => { if (process.env.SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${process.env.SHOTS}help-${name}.png` }); } };
const open = async (path, lang, height = 667) => {
  const p = await browser.newPage({ viewport: { width: 375, height }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  p.errors = []; p.on('pageerror', e => p.errors.push(e.message));
  await p.addInitScript(l => localStorage.setItem('lang', l), lang);
  await p.goto(`${site.url}/beta/${path}`);
  return p;
};
const done = async p => {
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 375));
  assert.deepEqual(p.errors, []);
  await p.close();
};
const titles = (p, root) => p.locator(`${root} .find-txt > strong`).allTextContents();

for (const [lang, w] of Object.entries({
  en: { card: 'Trident', word: 'trident', other: 'maui', rule: 'hand limit', ruleTitle: /hand/i, close: 'Pause game' },
  it: { card: 'Tridente', word: 'tridente', other: 'maui', rule: 'limite carte', ruleTitle: /Limite di carte/, close: 'Pausa partita' },
})) {
  test(`New Game's help, kept to the table (${lang})`, async () => {
    const p = await open('new-game.html', lang);
    await p.evaluate(() => _whenFormReady);
    await p.evaluate(() => {
      ['Ursula', 'Ratigan', 'Captain Hook', 'Evil Queen'].forEach((c, i) => { orderSlots[i] ||= { id: 90 + i, isMe: false, isWinner: false }; orderSlots[i].char = c; });
      renderOrderSlots(); startLive(); scrollTo(0, 0);
    });
    await p.waitForSelector('#helpBtn');
    // All of it on an iPhone SE's screen, the screen's button between the timer and the rounds.
    const box = sel => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }, sel);
    const [time, wake, turns] = [await box('#liveTime'), await box('#wakeBtn'), await box('.live-turns')];
    if (wake.bottom) assert.ok(wake.top > time.bottom - 1 && wake.bottom < turns.top, 'the screen button between timer and rounds');
    await p.evaluate(() => setVisible('liveSignIn', false));   // as signed in
    assert.ok((await box('#footerLive')).bottom <= 667, 'the whole game on the screen');
    await shot(p, `${lang}-live`);
    await p.click('#helpBtn');
    await p.waitForSelector('#helpBody .guide-objective');
    assert.equal(await p.locator('.help-tab').count(), 4);
    await shot(p, `${lang}-sheet`);
    await p.click('.help-tab >> nth=1');
    assert.equal(await p.locator('.help-tab.on').getAttribute('title'), lang === 'it' ? 'Rattigan' : 'Ratigan');
    await p.click('.help-tab >> nth=0');
    for (const part of await p.locator('.help-part > summary').all()) await part.click();
    assert.ok(await p.locator('.help-part .find-card').count() > 15);
    await shot(p, `${lang}-open`);
    if (lang === 'en') assert.match(await p.textContent('#helpBody .faq-credit'), /CC BY-SA/);   // the wiki's text, credited

    await p.fill('#helpInput', w.word);
    assert.equal((await titles(p, '#helpBody'))[0], w.card);
    assert.equal(await p.evaluate(() => document.querySelector('#helpSheet .sheet-body').scrollTop), 0);
    await shot(p, `${lang}-search`);
    await p.click('#helpBody .find-card >> nth=0');
    await p.waitForSelector('#cardOverlay.open');
    assert.equal(await p.textContent('#cardTitle'), w.card);
    await p.click('#cardOverlay .sheet-close');
    await p.fill('#helpInput', w.rule);
    assert.ok((await titles(p, '#helpBody')).some(x => w.ruleTitle.test(x)));
    // A card of a villain who isn't at the table: no card, no F.A.Q. of its own.
    await p.fill('#helpInput', w.other);
    assert.equal(await p.locator('#helpBody .find-card, #helpBody [src*="Tamatoa"]').count(), 0);
    await p.click('#helpSheet .sheet-close');
    assert.equal(await p.evaluate(() => liveGame.isRunning), true);
    await done(p);
  });
}

test("a tournament table's help; the solo variant's rules only in Solo", async () => {
  const p = await open('tournament-game.html', 'en');
  await p.evaluate(() => startTableTour());
  await p.waitForSelector('.tour-bubble');
  await p.evaluate(() => openGameHelp(tnGame.seats.map(s => s.character)));
  await p.waitForSelector('#helpBody .guide-objective');
  assert.equal(await p.locator('.help-tab').count(), 4);
  const solo = on => p.evaluate(async on => { await openGameHelp(['Ursula'], { solo: on }); return [document.querySelectorAll('.help-tab').length, _help.finder.docs.some(d => d.from?.startsWith(_help.data.faq.solo.title))]; }, on);
  assert.deepEqual(await solo(true), [0, true]);
  assert.deepEqual(await solo(false), [0, false]);
  await done(p);
});

test("the Villains' search: villains and cards, ten then twenty more", async () => {
  const p = await open('villains.html', 'it');
  await p.waitForSelector('.char-roster-item');
  await p.fill('#csSearchInput', 'uncino');
  await p.waitForSelector('#csFound .find-row');
  assert.equal((await titles(p, '#csFound'))[0], 'Capitan Uncino');
  assert.equal(await p.isVisible('#csRoot'), false);
  await shot(p, 'villains');
  await p.fill('#csSearchInput', 'rivelazioni');
  const cards = () => p.locator('#csFound .find-card').count();
  assert.equal(await cards(), 10);
  await p.click('#csFound .btn-load-more');
  assert.equal(await cards(), 30);
  await p.fill('#csSearchInput', 'zzzz');
  assert.equal(await p.isVisible('#csFound .empty'), true);
  await shot(p, 'none');
  await p.fill('#csSearchInput', '');
  assert.equal(await p.isVisible('.char-roster-item'), true);
  await done(p);
});

test('one search in three pages: each tab finds what it says', async () => {
  for (const [lang, q] of [['it', 'lucchetto'], ['en', 'lock']]) {
    const p = await open(`villains.html?q=${encodeURIComponent(q)}`, lang);
    const tabs = async () => {
      await p.waitForFunction(() => document.querySelectorAll('.find-tabs .seg-btn').length === 3 && [...document.querySelectorAll('.find-tabs .seg-btn')].every(x => /\(\d+\)/.test(x.textContent)));
      return (await p.locator('.find-tabs .seg-btn').allTextContents()).map(x => +x.match(/\((\d+)\)/)[1]);
    };
    const n = await tabs();
    assert.ok(n.every(x => x > 0), n.join());
    await shot(p, `${lang}-tab1`);
    for (const [i, root] of [[1, '#faqRoot'], [2, '#stRoot']]) {
      await p.click(`.find-tabs .seg-btn >> nth=${i}`);
      await p.waitForSelector(`${root} .faq-item`);
      assert.deepEqual(await tabs(), n);
      assert.equal(await p.locator(`${root} .faq-item`).count(), n[i]);
      assert.equal(await p.locator('.find-tabs .on').count(), 1);
      await shot(p, `${lang}-tab${i + 1}`);
    }
    await done(p);
  }
  const p = await open('faq.html?q=zzzz', 'it');
  await p.waitForFunction(() => document.querySelectorAll('.find-tabs [aria-disabled]').length === 2);
  await shot(p, 'zero');
  await done(p);
});

test("the search on a villain's page, then its own decks again", async () => {
  const p = await open('villains.html?vil=Ursula&q=hook', 'en');
  await p.waitForSelector('#csFound .find-card');
  assert.equal(await p.isVisible('#csIdentity'), false);
  await p.click('#csFound .find-card >> nth=0');
  await p.waitForSelector('#cardOverlay.open');
  assert.match(await p.textContent('#cardTitle'), /Hook/);
  await p.click('#cardOverlay .sheet-close');
  await p.fill('#csSearchInput', '');
  assert.equal(await p.isVisible('#csIdentity'), true);
  await p.waitForFunction(() => _cardVillain === 'Ursula' && _deckCards.length > 10);
  await p.evaluate(() => openGuide());
  await p.waitForSelector('#guideOverlay.open .guide-objective');
  await done(p);
});
