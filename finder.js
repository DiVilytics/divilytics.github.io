// ── THE FINDER ────────────────────────────────────────────────────────────────
// Looks for words in villains, cards, rules and texts, on the device: the boxes of
// the Villains and the Rules, all of it or, on a villain's page or in a rulebook,
// that one's only (attachSearch), and the help during a game (game-help.js).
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

// The entries of titled groups (the F.A.Q.'s, the strategies'). `more`: what each doc adds.
const entryDocs = (kind, title, groups, villain = null, more = {}) => groups.flatMap(g => g.items.map(item => ({
  kind, villain, item, title: item.term || g.title || title, whose: `${title} ${g.title || ''}`, from: [title, g.title].filter(Boolean).join(' | '),
  text: [item.text, item.meta, _entryVillains(item), ...(item.actions || []), ...(item.notes || [])].filter(Boolean).join('\n'), ...more })));

// All there is on a villain: its cards, its guide (among the rules), its F.A.Q., its strategies.
function villainDocs(v, { decks, names, texts, guides, faq, strategies }) {
  const guide = guides[v] || {}, strategy = strategies[v], name = villainName(v);
  const parts = [guide.objective && { title: t('Objective'), text: guide.objective }, ...(guide.sections || [])].filter(Boolean)
    .map(p => ({ term: p.title, text: p.text.replace(/\n{2,}/g, '\n') }));
  return [...cardDocs(v, decks[v], names[v], texts[v]),
    ...entryDocs('rule', name, [{ title: t('Villain guide'), items: parts }], v),
    ...entryDocs('faq', name, [{ items: faq.villains?.[v] || [] }], v),
    ...entryDocs('strategy', name, strategy?.groups || [], v, { url: strategy?.url })];
}

// What holds for every villain (the rulebooks, the general F.A.Q.), each with its topic on the Rules page (faq.js).
const ruleDocs = faq => [
  ...Object.entries(faq.rulebooks || {}).flatMap(([topic, rb]) => entryDocs('rule', rb.title, rb.groups, null, { topic })),
  ...entryDocs('faq', t('General F.A.Q.'), faq.general || [], null, { topic: 'general' }),
  ...(faq.solo ? entryDocs('rule', faq.solo.title, faq.solo.groups, null, { topic: 'solo' }) : [])];

async function loadFinderData() {
  const [decks, names, texts, faq, strategies, guides, objectives] = await Promise.all([loadVillainDecks(), loadCardNames(), loadCardTexts(),
    loadFaq(), loadStrategies(), loadVillainGuides(), loadObjectives()]);
  return { decks, names, texts, faq, strategies, guides, objectives };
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
      <div class="find-full">${_entryBodyHTML(d.item, re)}${strategyCreditHTML(d.url)}</div></details>`;
}

const FIND_KINDS = { card: t('Cards'), rule: t('Rules'), faq: 'F.A.Q.', strategy: t('Strategies') };
const FIND_FIRST = 5, FIND_ONE = 10, FIND_STEP = 20;   // a kind's results among the others, or on its own; then Load more

const _findMore = new Map();   // kind: how many times its Load more was tapped
let _findKind = null;          // the only kind shown (its tab tapped), or null
let _findDraw = null;          // draws the results again

const resetFinder = () => { _findMore.clear(); _findKind = null; };

// The results: a tab per kind with how many, grayed at none (a tap shows only
// that kind, another all of them again; no tabs where there's just one kind), then each kind's, a few at a time.
// `order`: the kinds in the order their lists come; `lead` the line over the
// tabs; `none` what to say with no results.
function findResultsHTML(finder, q, { order = Object.keys(FIND_KINDS), lead = '', none }) {
  const { found, re } = find(finder, q);
  const of = kind => found.filter(d => d.kind === kind);
  if (_findKind && !of(_findKind).length) _findKind = null;
  const tabs = new Set(finder.docs.map(d => d.kind)).size < 2 ? '' : `<div class="seg find-tabs">${Object.entries(FIND_KINDS).map(([kind, label]) => {
    const n = of(kind).length;
    return `<button class="seg-btn${kind === _findKind ? ' on' : ''}" type="button" data-find-kind="${kind}" aria-pressed="${kind === _findKind}"${n ? '' : ' disabled'}>${label} (${n})</button>`;
  }).join('')}</div>`;
  if (!found.length) return lead + tabs + emptyStateHTML('🔍', t('No results'), none);
  return lead + tabs + (_findKind ? [_findKind] : ['villain', ...order]).map(kind => {
    const list = of(kind), shown = (_findKind ? FIND_ONE : FIND_FIRST) + (_findMore.get(kind) || 0) * FIND_STEP;
    return list.length ? `
      <div class="section-label find-label"><span>${kind === 'villain' ? t('Villains') : FIND_KINDS[kind]}</span><span class="find-count">${list.length}</span></div>
      <div class="find-list">${list.slice(0, shown).map(d => findRowHTML(d, re)).join('')}</div>
      ${list.length > shown ? `<button class="btn-load-more" type="button" data-find-more="${kind}">${t('Load more')}</button>` : ''}` : '';
  }).join('');
}

// A box: `draw` at every letter, from the first results again (the tab stays).
function attachFinderBox(input, draw) {
  _findDraw = draw;
  input.addEventListener('input', () => { _findMore.clear(); if (!input.value.trim()) _findKind = null; draw(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') input.blur();   // a phone's keyboard out of the way
    if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); input.value = ''; resetFinder(); draw(); }
  });
}

document.addEventListener('click', e => {
  const more = e.target.closest('[data-find-more]')?.dataset.findMore, kind = e.target.closest('[data-find-kind]')?.dataset.findKind;
  if (more) { _findMore.set(more, (_findMore.get(more) || 0) + 1); _findDraw?.(); return; }
  if (kind) { _findMore.clear(); _findKind = kind === _findKind ? null : kind; _findDraw?.(); return; }
  const card = e.target.closest('.find-card');
  if (card) openVillainCard(card.dataset.villain, card.dataset.card);
});

// ── A PAGE'S SEARCH ───────────────────────────────────────────────────────────
// The box of the Villains and of the Rules: the results in `#finderOut`, in
// place of what follows it (body.finding). Everything, or with `scope`
// ({ name, has(doc) }: a villain, a topic of the Rules) only what's there, with
// a link to search everywhere (when that finds something). The data loads when it's first used. Starts with
// `query`; `onClear` once it's emptied.
function attachSearch({ input, page, order, query = '', scope = null, onClear }) {
  const out = document.getElementById('finderOut');
  let all = null, here = null, loading = null;
  const load = () => loading ||= Promise.all([loadCharacters(), loadFinderData()]).then(([chars, data]) => {
    const docs = [...chars.flatMap(({ name: v }) => [{ kind: 'villain', villain: v, title: villainName(v), alt: v, text: data.objectives[v] || '' }, ...villainDocs(v, data)]), ...ruleDocs(data.faq)];
    all  = makeFinder(docs.filter(d => d.topic !== 'solo'));   // the unofficial solo variant: only from its own topic
    here = scope ? makeFinder(docs.filter(d => d.kind !== 'villain' && scope.has(d))) : all;
    draw();
  }).catch(err => { console.warn('finder:', err); loading = null; out.innerHTML = loadErrorHTML(t("Couldn't load the search")); });
  const draw = () => {
    const q = input.value.trim(), was = document.body.classList.contains('finding');
    document.body.classList.toggle('finding', !!q);
    if (!q) { out.innerHTML = ''; if (was) onClear?.(); return; }
    if (!here) { out.innerHTML = `<div class="spinner">${t('Loading…')}</div>`; load(); return; }
    const n = scope && find(all, q).found.length;
    const lead = scope ? `<p class="find-scope">${t('Only in {topic}.', { topic: _esc(scope.name) })}${n ? ` <a href="${page}?q=${encodeURIComponent(q)}">${t('Search everywhere ({n})', { n })} ›</a>` : ''}</p>` : '';
    out.innerHTML = findResultsHTML(here, q, { order, lead, none: scope
      ? t('Nothing in {topic} matches “{query}”.', { topic: _esc(scope.name), query: _esc(q) }) : t('Nothing matches “{query}”.', { query: _esc(q) }) });
  };
  input.disabled = false;
  input.value = query;
  if (scope?.hint) input.placeholder = scope.hint;
  if (scope) input.setAttribute('aria-label', t('Search in {topic}', { topic: scope.name }));   // seen over the results
  attachFinderBox(input, draw);
  input.addEventListener('focus', load, { once: true });
  if (query) draw();
}
