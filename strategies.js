// Strategies page: how to play each villain and how to stop it
// (asset/data/strategies.json, loadStrategies). In Italian the guides of
// Villainous Italia, as they wrote them, published with their permission; in
// English the community wiki's strategy sections (CC BY-SA). Each language
// stands on its own: a villain without a text in yours isn't in the list.
// strategies.html shows the villains, ?vil=<villain> one villain's. In the
// style of the F.A.Q. (faq.js): the search looks in the villain you're on, from
// the list in all of them.

let stData  = {};
let stBoxes = {};     // as faqBoxes (faq.js): a villain's box, pace and its box's year
let stVil   = null;   // null = the list | a villain | undefined = unknown

const _stHref = v => `strategies.html?vil=${encodeURIComponent(v)}`;

// ── RENDER ────────────────────────────────────────────────────────────────────

function _stGroupHTML(title, items, re, { id = '', links = null } = {}) {
  return `
    <div class="faq-group"${id ? ` id="${id}"` : ''}>
      ${title ? `<h2 class="home-faq-title">${title}</h2>` : ''}
      <div class="home-faq-list">${items.map(it => strategyEntryHTML(it, re, links)).join('')}</div>
    </div>`;
}

function _stRosterHTML() {
  const chars = Object.keys(stData).map(v => stBoxes.chars?.[v] || { name: v });
  return villainRosterHTML(villainGroups(chars, stBoxes.info, menuOrder('strategies')), c => _stHref(c.name));
}
function stRosterOrder(order) {
  setMenuOrder('strategies', order);
  document.getElementById('stRoster').innerHTML = _stRosterHTML();
  document.querySelectorAll('.cs-roster-seg .seg-btn')
    .forEach(b => { b.classList.toggle('on', b.dataset.id === order); b.setAttribute('aria-pressed', b.dataset.id === order); });
}

function _stListHTML() {
  return `
    <div class="cs-roster-controls">
      <span class="cs-roster-controls-lbl">${t('Sort:')}</span>
      ${segHTML(menuOrderOpts(), menuOrder('strategies'), id => `stRosterOrder('${id}')`, { sm: true, cls: 'cs-roster-seg' })}
    </div>
    <div id="stRoster">${_stRosterHTML()}</div>`;
}

// ← to the list, then the villain's identity, its name a link to its page.
const _stBackHTML = () => backLinkHTML({ parent: { href: 'strategies.html', label: t('Strategies'), is: (u, f) => f === 'strategies.html' && !u.searchParams.has('vil') } });
function _stHeadHTML(v) {
  return `${_stBackHTML()}
    <div class="faq-identity">${villainIdentityHTML(stBoxes.chars?.[v] || { name: v }, stBoxes.info, { nameHref: `villains.html?vil=${encodeURIComponent(v)}` })}</div>`;
}

// A villain's: its sections, with a link to each on top (two or more).
function _stVillainHTML(v) {
  const { groups } = stData[v];
  const links  = cardLinker(_deckCards, stData[v].names);
  const titled = groups.map((g, i) => [g, i]).filter(([g]) => g.title);
  return _stHeadHTML(v)
    + (titled.length > 1 ? `<p class="char-meta st-sections"><span class="char-meta-row">${titled.map(([g, i]) =>
        `<span class="char-meta-item"><button class="char-guide-link" type="button" onclick="document.getElementById('st-${i}').scrollIntoView({ block: 'start' })">${_esc(g.title)}</button></span>`).join('')}</span></p>` : '')
    + groups.map((g, i) => _stGroupHTML(_esc(g.title || ''), g.items, null, { id: `st-${i}`, links })).join('')
    + strategyCreditHTML(stData[v].url);
}

function _stResultsHTML(q) {
  // In one villain, or in all of them: then the tabs to the Villains and the F.A.Q. (finder.js).
  const tabs = stVil ? '' : searchTabsHTML('strategies', q), groups = [];
  if (!stVil && !pageFinder('strategies')) { loadPageFinder('strategies').then(render); return `${tabs}<div class="spinner">${t('Loading…')}</div>`; }
  const { items: hit, re } = findItems(stVil ? makeFinder(entryDocs('strategy', villainName(stVil), stData[stVil].groups)) : pageFinder('strategies'), q);
  const names = stVil ? [stVil] : Object.keys(stData).sort((a, b) => villainName(a).localeCompare(villainName(b), LOCALE));
  for (const v of names) for (const g of stData[v].groups) {
    const items = g.items.filter(it => hit.has(it));
    const link  = stVil ? '' : `<a class="faq-title-link" href="${_esc(_stHref(v))}">${_hl(villainName(v), re)}</a> `;
    if (items.length) groups.push({ title: `${link}${g.title ? stVil ? _esc(g.title) : `<span>${_esc(g.title)}</span>` : ''}`, items });
  }
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const head  = stVil ? _stHeadHTML(stVil) : '';
  if (!total) return head + (stVil
    ? emptyStateHTML('🔍', t('No results'), t('Nothing in {topic} matches “{query}”.', { topic: _esc(villainName(stVil)), query: _esc(q.trim()) }),
      `<a class="btn btn-primary" href="strategies.html?q=${encodeURIComponent(q.trim())}">${t('Search all the strategies')}</a>`)
    : tabs + emptyStateHTML('🔍', t('No results'), t('Nothing in the strategies matches “{query}”.', { query: _esc(q.trim()) })));
  return (stVil ? `${head}<p class="faq-count">${tn(total, '{n} result', '{n} results')}</p>` : tabs) + groups.map(g => _stGroupHTML(g.title, g.items, re)).join('');
}

function render() {
  const root = document.getElementById('stRoot');
  root.className = '';
  const q = document.getElementById('stSearchInput').value;
  if (stVil === undefined) root.innerHTML = _stBackHTML() + emptyStateHTML('⚠️', t('No strategies here'), t('There are none for “{villain}” yet.', { villain: _esc(villainName(new URLSearchParams(location.search).get('vil') || '')) }));
  else if (q.trim())       root.innerHTML = _stResultsHTML(q);
  else                     root.innerHTML = stVil ? _stVillainHTML(stVil) : _stListHTML();
}

// ── BOOT ──────────────────────────────────────────────────────────────────────

async function init() {
  initAuth();

  let chars, info;
  [stData, chars, info] = await Promise.all([loadStrategies(), loadCharacters().catch(() => []), loadBoxInfo().catch(() => ({}))]);
  stBoxes = { chars: Object.fromEntries((chars || []).map(c => [c.name, c])), info: info || {} };
  if (!Object.keys(stData).length) {
    const root = document.getElementById('stRoot');
    root.className = '';
    root.innerHTML = loadErrorHTML(t("Couldn't load the strategies"));
    return;
  }

  const params = new URLSearchParams(location.search);
  const raw = (params.get('vil') || '').trim().toLowerCase();
  stVil = raw ? Object.keys(stData).find(v => v.toLowerCase() === raw) : null;
  if (stVil) document.title = `DiVilytics | ${t('Strategies')} | ${villainName(stVil)}`;

  // Its cards, for the links in its text and their sheet (cards.js).
  if (stVil) {
    const [decks, names, texts] = await Promise.all([loadVillainDecks(), loadCardNames(), loadCardTexts()]);
    setDeck(stVil, decks[stVil], names[stVil], texts[stVil]);
  }

  const input = document.getElementById('stSearchInput');
  input.disabled = stVil === undefined;
  if (stVil) input.placeholder = t('Search in {topic}…', { topic: villainName(stVil) });
  attachEntrySearch(input, stVil ? '' : params.get('q') || '', render);
  render();
}

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around (ⓘ by the intro): the list's, or a villain's (tour ids
// 'strategies' and 'strategy'), over the page as it is (tour.js).
function startStrategiesTour() {
  if (!stVil) return startTour([
    { el: '.page-header .cs-search', text: t('Search every villain\'s strategies: a card, a place, a move. Over the results, how many there are in the Villains and in the F.A.Q. too.') },
    { el: '.cs-roster-seg', text: t('<b>Sort</b>: 📦 by box, in release order, 🚦 by pace, 🔤 from A to Z.') },
    { el: '#stRoster .char-roster-item', text: t('A villain opens its strategies.') },
  ], { id: 'strategies' });
  startTour([
    { el: '#stRoot .back-link', text: t('← goes back to all the villains.') },
    { el: '.page-header .cs-search', text: t('The search looks only in this villain; from there you can search all the strategies.') },
    { el: '#stRoot .st-sections', optional: true, text: t('The sections: tap one to go straight to it.') },
    { el: '#stRoot .faq-item', text: t('How to play the villain, and how to stop it. A card\'s name opens the card.') },
  ], { id: 'strategy' });
}

init();
