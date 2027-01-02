// Help during a game (its sheet and its search, kept to the table), the search of
// the Villains and the Rules (everything, or only the villain or topic it's in) and a
// villain's F.A.Q. and strategies, in both languages.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

let browser, site;
before(async () => { [browser, site] = await Promise.all([chromium.launch(), serve()]); });
after(async () => { await browser.close(); await site.close?.(); });
const shot = async (p, name) => { if (process.env.SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${process.env.SHOTS}help-${name}.png` }); } };
const open = async (path, lang, height = 667, more = {}) => {
  const p = await browser.newPage({ ...more, viewport: { width: 375, height }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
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
    for (const part of await p.locator('.fold > summary').all()) await part.click();
    assert.ok(await p.locator('.fold .find-card').count() > 15);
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

const TABS = '#finderOut .find-tabs .seg-btn';
const counts = async p => {
  await p.waitForSelector(TABS);
  return (await p.locator(TABS).allTextContents()).map(x => +x.match(/\((\d+)\)/)[1]);
};
const everywhere = async p => +(await p.textContent('.find-scope a')).match(/\((\d+)\)/)[1];

test("the Villains' search: everything, a few at a time, a kind alone from its tab", async () => {
  const p = await open('villains.html', 'it');
  await p.waitForSelector('.char-roster-item');
  await p.fill('#csSearchInput', 'uncino');
  await p.waitForSelector('#finderOut .find-row');
  assert.equal((await titles(p, '#finderOut'))[0], 'Capitan Uncino');
  assert.equal(await p.isVisible('#csRoot'), false);
  await shot(p, 'villains');
  await p.fill('#csSearchInput', 'rivelazioni');
  const cards = () => p.locator('#finderOut .find-card').count();
  assert.equal(await cards(), 5);
  const n = await counts(p);
  await p.click(`${TABS} >> nth=0`);
  assert.deepEqual([await cards(), await p.locator('#finderOut .find-label').count()], [10, 1]);
  await p.click('#finderOut .btn-load-more');
  assert.equal(await cards(), 30);
  await shot(p, 'one-kind');
  await p.click(`${TABS} >> nth=0`);
  assert.deepEqual([await cards(), await counts(p)], [5, n]);
  await p.fill('#csSearchInput', 'zzzz');
  assert.equal(await p.isVisible('#finderOut .empty'), true);
  assert.equal(await p.locator(`${TABS}:disabled`).count(), 4);
  await shot(p, 'none');
  await p.fill('#csSearchInput', '');
  assert.equal(await p.isVisible('.char-roster-item'), true);
  await done(p);
});

test('the same search in the Villains and in the Rules; a topic looks only in itself', async () => {
  for (const [lang, q] of [['it', 'lucchetto'], ['en', 'lock']]) {
    const p = await open(`villains.html?q=${q}`, lang);
    const n = await counts(p);
    await shot(p, `${lang}-all`);
    await p.goto(`${site.url}/beta/faq.html?q=${q}`);
    assert.deepEqual(await counts(p), n);
    await shot(p, `${lang}-rules-all`);
    await p.fill('#faqSearchInput', '');
    await p.waitForSelector('.faq-rulebook-link');
    assert.equal(await p.locator('#faqRoot .home-section-link').count(), 4);
    await shot(p, `${lang}-rules`);
    await done(p);
  }
  const p = await open('faq.html?topic=rules', 'it');
  await p.waitForSelector('#faqRoot .faq-item');
  assert.ok(await p.locator('#faqRoot .fold').count() > 3);
  assert.equal(await p.locator('#faqRoot .fold[open]').count(), 1);   // the first
  await p.fill('#faqSearchInput', 'fato');
  await p.waitForSelector('#finderOut .find-row');
  assert.equal(await p.locator(TABS).count(), 0);   // one kind only
  assert.equal(await p.locator('#finderOut .find-label').count(), 1);
  const all = await everywhere(p);
  assert.ok(all > +await p.textContent('#finderOut .find-count'));
  await shot(p, 'rulebook');
  await p.click('.find-scope a');
  await p.waitForURL(/faq\.html\?q=fato/);
  assert.ok((await counts(p)).reduce((a, b) => a + b) <= all);   // the villains found aren't in the tabs
  await done(p);
});

test("on a villain's page the search stays on it", async () => {
  const p = await open('villains.html?vil=Ursula&q=hook', 'en');
  await counts(p);
  assert.equal(await p.isVisible('#csIdentity'), false);
  assert.deepEqual([...new Set(await p.evaluate(() => [...document.querySelectorAll('#finderOut .find-card')].map(x => x.dataset.villain)))].filter(v => v !== 'Ursula'), []);
  assert.ok(await everywhere(p) > 0);
  await p.fill('#csSearchInput', 'trident');
  const n = await counts(p);
  assert.ok(n[0] > 0 && n[1] > 0, n.join());
  assert.ok(await everywhere(p) >= n.reduce((a, b) => a + b));
  assert.equal(await p.locator('#finderOut .find-pic:not([src*="Ursula"])').count(), 0);
  await shot(p, 'scope');
  await p.click('#finderOut .find-card >> nth=0');
  await p.waitForSelector('#cardOverlay.open');
  await p.click('#cardOverlay .sheet-close');
  await p.fill('#csSearchInput', '');
  assert.equal(await p.isVisible('#csIdentity'), true);
  await p.waitForFunction(() => _cardVillain === 'Ursula' && _deckCards.length > 10);
  await p.fill('#csSearchInput', 'zzzz');
  assert.deepEqual([await p.isVisible('.find-scope'), await p.locator('.find-scope a').count()], [true, 0]);   // nothing anywhere
  await shot(p, 'scope-none');
  await done(p);
});

for (const [lang, credit] of [['en', /CC BY-SA/], ['it', null]]) test(`a villain's guide, F.A.Q. and strategies in their sheet (${lang})`, async () => {
  const p = await open('villains.html?vil=Maleficent', lang);
  await p.waitForFunction(() => document.querySelectorAll('#csIdentity .char-guide-link').length === 5 && _deckCards.length > 10);
  const sheet = async (i, sel) => {
    await p.click(`#csIdentity .char-guide-link >> nth=${i}`);
    await p.waitForSelector(`#guideOverlay.open ${sel}`);
    await p.waitForTimeout(350);
  };
  const shut = () => p.click('#guideOverlay .sheet-close');
  await sheet(0, '.guide-objective');
  await shut();
  await sheet(3, '.faq-item');
  assert.match(await p.textContent('#guideBody .faq-credit'), lang === 'en' ? /MetaCross/ : /Villainous Italia/);
  await shot(p, `${lang}-vil-faq`);
  await shut();
  await sheet(4, '.faq-item');
  assert.equal(await p.locator('#guideBody .fold').count(), lang === 'it' ? 6 : 0);   // the wiki's are one text
  if (credit) assert.match(await p.textContent('#guideBody .faq-credit'), credit);
  await shot(p, `${lang}-vil-strategies`);
  await p.evaluate(() => document.querySelectorAll('#guideBody .fold').forEach(f => { f.open = true; }));
  const link = p.locator('#guideBody .guide-card').first(), name = await link.textContent();
  await link.click();
  await p.waitForSelector('#cardOverlay.open');
  assert.ok((await p.textContent('#cardTitle')).length > 1, name);
  await done(p);
});

test('a text to read is as big in the guide, the F.A.Q., the strategies and a card, at every text size', async () => {
  const p = await open('villains.html?vil=Maleficent', 'it');
  await p.waitForFunction(() => document.querySelectorAll('#csIdentity .char-guide-link').length === 5 && _deckCards.length > 10);
  for (const [size, px] of [['small', '14px'], ['medium', '15.75px'], ['large', '17.5px']]) {
    assert.deepEqual(await p.evaluate(async size => {
      setTextSize(size);
      const got = [], read = sel => got.push(getComputedStyle(document.querySelector(sel)).fontSize);
      await openGuide(); read('#guideBody p:not([class])');
      await openFaq(); read('#guideBody .faq-para');
      await openStrategies(); read('#guideBody .faq-para');
      openCardSheet(3); read('#cardBody .cs-card-text p');
      return got;
    }, size), Array(4).fill(px), size);
  }
  await done(p);
});

test("a villain's strategies that didn't arrive: said so, and asked again at the next tap", async () => {
  const p = await open('villains.html?vil=Maleficent', 'it', 667, { serviceWorkers: 'block' });   // not from the copy
  await p.waitForFunction(() => document.querySelectorAll('#csIdentity .char-guide-link').length === 5);
  await p.route(/strategies\.it\.json/, r => r.abort());
  await p.click('#csIdentity .char-guide-link >> nth=4');
  await p.waitForSelector('#guideOverlay.open .empty');
  await p.click('#guideOverlay .sheet-close');
  await p.unroute(/strategies\.it\.json/);
  await p.click('#csIdentity .char-guide-link >> nth=4');
  await p.waitForSelector('#guideOverlay.open .fold');
  await done(p);
});
