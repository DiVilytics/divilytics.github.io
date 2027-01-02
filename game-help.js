// ── HELP DURING A GAME ────────────────────────────────────────────────────────
// 📖 Help under the movers (New Game, a tournament's table): a sheet on the
// villains at the table, each with its objective, guide, strategies, decks and
// F.A.Q., and a box that looks in them and in the general rules, nothing else
// (finder.js). Its data loads when it's first opened; the game goes on under it.

let _help = null;   // { key, villains, shown, data, finder }

document.body.insertAdjacentHTML('beforeend', `
  <div class="overlay" id="helpSheet" onclick="if(event.target===this) closeOverlay('helpSheet')">
    <div class="sheet">
      <div class="sheet-handle"></div>
      <div class="sheet-header"><h3>${t('Help')}</h3><button class="sheet-close" onclick="closeOverlay('helpSheet')">×</button></div>
      <div class="sheet-body">
        <div class="cs-search help-search"><input type="text" id="helpInput" placeholder="${t('Cards and rules…')}" aria-label="${t('Cards and rules…')}" autocomplete="off"></div>
        <div id="helpBody"></div>
      </div>
    </div>
  </div>
  <div class="overlay" id="cardOverlay" onclick="if(event.target===this) closeOverlay('cardOverlay')">
    <div class="sheet">
      <div class="sheet-handle"></div>
      <div class="sheet-header"><h3 id="cardTitle"></h3><button class="sheet-close" onclick="closeOverlay('cardOverlay')">×</button></div>
      <div class="sheet-body" id="cardBody"></div>
    </div>
  </div>`);

// `villains` in play order; `mine` the one to open on (yours), if known.
async function openGameHelp(villains, { solo = false, mine = null } = {}) {
  villains = [...new Set(villains.filter(Boolean))];
  const key = `${villains}|${solo}`;
  document.getElementById('helpInput').value = '';
  resetFinder();
  if (_help?.key !== key || !_help.finder) {
    const help = _help = { key, villains, shown: mine || villains[0], finder: null };
    _drawHelp();
    openOverlay('helpSheet');
    help.data = await loadFinderData();
    help.finder = makeFinder(_helpDocs(help, solo));
    if (_help === help) _drawHelp();
    return;
  }
  _drawHelp();
  openOverlay('helpSheet');
  _helpToTop();
}

// What the box looks in: the table's cards, F.A.Q. and strategies, and the
// rules: Introduction to Evil's only with one of its villains, the solo
// variant's only in Solo, never an entry about other villains' cards.
function _helpDocs({ villains, data }, solo) {
  const { decks, names, faq } = data;
  const cardNames = list => new Set(list.flatMap(v => _allCards(decks[v] || {}).flatMap(c => [c.name, names[v]?.[c.name] || c.name]).map(_findNorm)));
  const here = cardNames(villains), all = cardNames(Object.keys(decks));
  const elsewhere = item => {
    const about = _findNorm(item.term || '').split(/, | & | e | and /);
    return about.every(n => all.has(n)) && !about.some(n => here.has(n));
  };
  const rules = ruleDocs(faq).filter(d => d.topic === 'rules-i2e' ? villains.some(v => v.includes('[I2E]')) : d.topic === 'solo' ? solo : d.topic !== 'general' || !elsewhere(d.item));
  return [...rules, ...villains.flatMap(v => villainDocs(v, data))];
}

// ── RENDER ────────────────────────────────────────────────────────────────────

function _drawHelp() {
  const body = document.getElementById('helpBody'), q = document.getElementById('helpInput').value;
  const { finder, villains, shown, data } = _help;
  if (!finder) { body.innerHTML = `<div class="spinner">${t('Loading…')}</div>`; return; }
  if (!Object.keys(data.decks || {}).length) { body.innerHTML = loadErrorHTML(t("Couldn't load the help")); return; }
  if (q.trim()) {
    body.innerHTML = findResultsHTML(finder, q, { none: t('Nothing in the rules and the villains at the table matches “{query}”.', { query: _esc(q.trim()) }) });
    return;
  }
  body.innerHTML = (villains.length > 1 ? `<div class="help-tabs">${villains.map((v, i) => `
      <button class="help-tab${v === shown ? ' on' : ''}" type="button" aria-pressed="${v === shown}" title="${_esc(villainName(v))}" onclick="helpShow(${i})"><img class="char-portrait find-pic" src="${charImgSrc(v)}" alt=""><span>${villainNameInline(v)}</span></button>`).join('')}</div>` : '')
    + _helpVillainHTML(shown, data);
}

const _helpToTop = () => { document.querySelector('#helpSheet .sheet-body').scrollTop = 0; };

function helpShow(i) {
  _help.shown = _help.villains[i];
  _drawHelp();
  _helpToTop();
}

function _helpVillainHTML(v, { decks, names, texts, faq, strategies, guides, objectives }) {
  const deck = decks[v] || {}, guide = guides[v] || {}, strategy = strategies[v], faqs = faq.villains?.[v] || [];
  setDeck(v, deck, names[v], texts[v]);
  const byName = new Map(cardDocs(v, deck, names[v], texts[v]).map(d => [d.card, d]));
  const cards = list => list?.length ? `<div class="find-list">${list.map(c => findRowHTML(byName.get(c.name), null, tn(c.count, '{n} copy', '{n} copies'))).join('')}</div>` : '';
  const links = cardLinker(_deckCards);
  return (objectives[v] ? `<div class="guide-body"><p class="guide-objective">${_esc(objectives[v])}</p></div>` : '')
    + foldHTML(t('Villain guide'), guide.sections || guide.objective ? `<div class="guide-body">${guideHTML(guide, '', links)}</div>` : '')
    + foldHTML(t('Strategies'), strategy ? strategiesHTML(strategy, _deckCards) : '')
    + foldHTML(t('Villain deck'), cards(deck.villain), _cardTotal(deck.villain || []))
    + foldHTML(t('Fate deck'), cards(deck.fate), _cardTotal(deck.fate || []))
    + (deck.extra || []).map(e => foldHTML(_esc(t(e.title)), cards(e.cards), _cardTotal(e.cards))).join('')
    + foldHTML('F.A.Q.', faqs.length ? villainFaqHTML(faqs, faq) : '', faqs.length);
}

attachFinderBox(document.getElementById('helpInput'), _drawHelp);
document.getElementById('helpInput').addEventListener('input', _helpToTop);
