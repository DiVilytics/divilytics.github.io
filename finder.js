// ── THE FINDER ────────────────────────────────────────────────────────────────
// Looks for words in villains, cards, rules and texts, on the device: the boxes of
// the Villains, the F.A.Q. and the Strategies (one search in three pages, a tab
// each: searchTabsHTML) and the help during a game (game-help.js).
// Depends on cards.js (the cards and their sheet) and entry-text.js.
//
// An entry ("doc"): { kind, title, alt?, whose?, text, villain?, card?, item? }.
// `alt` its English name, `whose` the villain or the section it belongs to.

const _findNorm  = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const _findWords = s => _findNorm(s || '').split(/[^a-z0-9]+/).filter(Boolean);

// Words too common to look for, unless they're all that was typed.
const FIND_SKIP = new Set(('a ad al allo alla ai agli alle da dal dallo dalla dai dagli dalle di del dello della dei degli delle in nel nello nella nei negli nelle con su sul sullo sulla sui sugli sulle per tra fra il lo la i gli le un uno una e ed o od se che chi cui come cosa quando quanto quanti quante quale quali dove perche l d si mi ti ci '
  + 'the an and or if that which who how what when where why is are be do does can may to of on at by for from with').split(' '));

// A word without its ending, so "rivelazioni" also finds "rivela".
const _findStem = w => w.length < 5 ? w
  : w.replace(/(azione|azioni|amento|amenti|ando|endo|ato|ata|ati|ate|uto|uta|uti|ute|are|ere|ire|ano|ono|iamo|ete|ing|ed|es)$/, m => w.length - m.length >= 4 ? '' : m).replace(/[aeious]+$/, '');

// The docs, ready to search: each word with the docs it's in and how much it
// counts there (the title most, then whose it is, then the text).
function makeFinder(docs) {
  const index = new Map();
  docs.forEach((d, i) => {
    const seen = new Map();
    const add  = (words, k) => { for (const w of words) if (!seen.has(w)) seen.set(w, k); };
    add(_findWords(`${d.title} ${d.alt || ''}`), 4);
    add(_findWords(d.text), 1);
    d.own = new Set(seen.keys());
    add(_findWords(d.whose), 1.5);
    d.size = _findWords(d.text).length;
    for (const [w, k] of seen) (index.get(w) || index.set(w, []).get(w)).push([i, k]);
  });
  return { docs, index };
}

// What matches every word, best first: as typed (a word, or its start) or, if
// nothing does, with the words' endings aside. A card needs a word of its own, not
// only its villain's name: "uncino" isn't every card of Capitan Uncino. A villain
// is found by its name only.
function find({ docs, index }, q) {
  let words = _findWords(q);
  if (words.some(w => !FIND_SKIP.has(w))) words = words.filter(w => !FIND_SKIP.has(w));
  for (const stems of [words, words.map(_findStem)]) {
    const score = new Map();
    for (const w of stems) {
      const best = new Map();
      for (const [v, posts] of index) {
        if (!v.startsWith(w)) continue;
        for (const [i, k] of posts) best.set(i, Math.max(best.get(i) || 0, v === w ? k * 1.15 : k));
      }
      const rare = Math.log(1 + docs.length / (1 + best.size));
      for (const [i, k] of best) {
        const s = score.get(i) || { s: 0, n: 0, own: false };
        s.s += k * rare;
        s.n++;
        if (docs[i].kind === 'villain' ? k >= 4 : docs[i].kind !== 'card' || [...docs[i].own].some(v => v.startsWith(w))) s.own = true;
        score.set(i, s);
      }
    }
    const found = [...score].filter(([, s]) => s.n === stems.length && s.own)
      .map(([i, s]) => ({ d: docs[i], s: s.s / (1 + Math.log(1 + docs[i].size / 60) * 0.35) }))
      .sort((a, b) => b.s - a.s).map(x => x.d);
    if (found.length) return { found, re: _findRegex(stems) };
  }
  return { found: [], re: null };
}

// The found words in a text, accents or not, whole ("rivel" marks "rivelare").
function _findRegex(words) {
  const any = { a: '[aàá]', e: '[eèé]', i: '[iìí]', o: '[oòó]', u: '[uùú]' };
  return new RegExp(`((?<![\\p{L}\\p{N}])(?:${words.map(w => w.replace(/[aeiou]/g, c => any[c])).join('|')})[\\p{L}\\p{N}]*)`, 'giu');
}

// ── THE DOCS ──────────────────────────────────────────────────────────────────

const cardDocs = (v, deck, names = {}, texts = {}) => _allCards(deck || {}).map(c => ({
  kind: 'card', villain: v, card: c.name, type: c.type, banner: c.banner, count: c.count,
  title: names[c.name] || c.name, alt: c.name, whose: villainName(v), text: texts[c.name] ?? c.text ?? '' }));

// The entries of titled groups (the F.A.Q.'s, the strategies').
const entryDocs = (kind, title, groups, villain = null) => groups.flatMap(g => g.items.map(item => ({
  kind, villain, item, title: item.term || g.title || title, whose: `${title} ${g.title || ''}`, from: [title, g.title].filter(Boolean).join(' | '),
  text: [item.text, item.meta, _entryVillains(item), ...(item.actions || []), ...(item.notes || [])].filter(Boolean).join('\n') })));

// The entries found, for a page that shows them in its own order.
function findItems(finder, q) {
  const { found, re } = find(finder, q);
  return { items: new Set(found.map(d => d.item)), re };
}

// ── THE THREE PAGES ───────────────────────────────────────────────────────────
// Each page's docs, loaded the first time they're needed. The solo variant's
// rules are only on its own page.

const FIND_PAGES = {
  villains: { name: t('Villains'), docs: async () => {
    const [chars, decks, names, texts, objectives] = await Promise.all([loadCharacters(), loadVillainDecks(), loadCardNames(), loadCardTexts(), loadObjectives()]);
    return chars.flatMap(({ name: v }) => [
      { kind: 'villain', villain: v, title: villainName(v), alt: v, text: objectives[v] || '' },
      ...cardDocs(v, decks[v], names[v], texts[v])]);
  } },
  faq: { name: 'F.A.Q.', docs: async () => {
    const faq = await loadFaq();
    return [...Object.values(faq.rulebooks || {}).flatMap(rb => entryDocs('rule', rb.title, rb.groups)), ...entryDocs('rule', t('General'), faq.general || []),
      ...Object.entries(faq.villains || {}).flatMap(([v, items]) => entryDocs('faq', villainName(v), [{ items }], v))];
  } },
  strategies: { name: t('Strategies'), docs: async () =>
    Object.entries(await loadStrategies()).flatMap(([v, s]) => entryDocs('strategy', villainName(v), s.groups, v)) },
};
const _finders = {}, _finderLoads = {};
const pageFinder = page => _finders[page];   // null until loaded
const loadPageFinder = page => _finderLoads[page] ||= FIND_PAGES[page].docs()
  .catch(err => { console.warn('finder:', page, err); return []; }).then(docs => _finders[page] = makeFinder(docs));

// The tabs over a search's results: the three pages with what each finds, this
// one lit, grayed where there's nothing; a tap takes the search there.
let _tabs = null;   // { here, q }, as drawn
function searchTabsHTML(here, q) {
  _tabs = { here, q };
  return `<nav class="seg find-tabs">${Object.entries(FIND_PAGES).map(([id, { name }]) => {
    if (!_finders[id]) loadPageFinder(id).then(_paintTabs);
    const n = _finders[id] && find(_finders[id], q).found.length, label = `${name}${n == null ? '' : ` (${n})`}`;
    if (id === here) return `<span class="seg-btn on" aria-current="page">${label}</span>`;
    return n === 0 ? `<span class="seg-btn" aria-disabled="true">${label}</span>` : `<a class="seg-btn" href="${id}.html?q=${encodeURIComponent(q.trim())}">${label}</a>`;
  }).join('')}</nav>`;
}
function _paintTabs() {
  const el = document.querySelector('.find-tabs');
  if (el) el.outerHTML = searchTabsHTML(_tabs.here, _tabs.q);
}

// ── THE RESULTS ───────────────────────────────────────────────────────────────

// The text around the first found word, for a result's short line.
function _findSnippet(text, re) {
  const at = re ? text.search(re) : 0, from = Math.max(0, at - 60), cut = from ? text.indexOf(' ', from) + 1 : 0;
  return (cut ? '…' : '') + text.slice(cut, cut + 150).replace(/\n- |\n/g, ' ') + (cut + 150 < text.length ? '…' : '');
}

// A result: a villain (its page), a card (its sheet), a text (opens there).
// `sub` in place of a card's villain.
function findRowHTML(d, re = null, sub = '') {
  const pic = d.villain ? `<img class="char-portrait find-pic" src="${charImgSrc(d.villain)}" alt="">` : '<span class="find-pic" aria-hidden="true">📖</span>';
  if (d.kind === 'villain') return `
    <a class="find-row" href="villains.html?vil=${encodeURIComponent(d.villain)}">${pic}
      <span class="find-txt"><strong>${_hl(d.title, re)}</strong><span>${_esc(d.text)}</span></span></a>`;
  if (d.kind === 'card') return `
    <button class="find-row find-card" type="button" data-villain="${_esc(d.villain)}" data-card="${_esc(d.card)}">
      <img class="find-art" src="${cardImgSrc(d.villain, d.card)}" loading="lazy" onerror="this.style.visibility='hidden'" alt="">
      <span class="find-txt"><strong class="${_deckTypeClass(d.type, d.banner)} cs-deck-type">${_hl(d.title, re)}</strong><span class="find-from">${_esc(sub || d.whose)} | ${_esc(_typeLabel(d.type, 1))}</span><span>${_hl(_findSnippet(d.text, re), re)}</span></span></button>`;
  return `
    <details class="find-entry"><summary class="find-row">${pic}
      <span class="find-txt"><strong>${_hl(d.title, re)}</strong><span class="find-from">${_esc(d.from)}</span><span class="find-snip">${_hl(_findSnippet(d.text, re), re)}</span></span></summary>
      <div class="find-full">${_entryBodyHTML(d.item, re)}</div></details>`;
}

const _findMore = new Map();   // kind: how many times its Load more was tapped
let _findDraw = null;          // draws the results again

// The results by kind, each with its count and a few at a time (`first`, then
// `step` more). kinds: { id: label }, in order.
function findResultsHTML(finder, q, kinds, { first, step, none }) {
  const { found, re } = find(finder, q);
  if (!found.length) return emptyStateHTML('🔍', t('No results'), none);
  return Object.entries(kinds).map(([kind, label]) => {
    const list = found.filter(d => d.kind === kind), shown = first + (_findMore.get(kind) || 0) * step;
    return list.length ? `
      <div class="section-label find-label"><span>${label}</span><span class="find-count">${list.length}</span></div>
      <div class="find-list">${list.slice(0, shown).map(d => findRowHTML(d, re)).join('')}</div>
      ${list.length > shown ? `<button class="btn-load-more" type="button" data-find-more="${kind}">${t('Load more')}</button>` : ''}` : '';
  }).join('');
}

// The box: `draw` at every letter, from the first results again.
function attachFinderBox(input, draw) {
  _findDraw = draw;
  input.addEventListener('input', () => { _findMore.clear(); draw(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') input.blur();   // a phone's keyboard out of the way
    if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); input.value = ''; _findMore.clear(); draw(); }
  });
}

document.addEventListener('click', e => {
  const more = e.target.closest('[data-find-more]')?.dataset.findMore;
  if (more) { _findMore.set(more, (_findMore.get(more) || 0) + 1); _findDraw?.(); return; }
  const card = e.target.closest('.find-card');
  if (card) openVillainCard(card.dataset.villain, card.dataset.card);
});
