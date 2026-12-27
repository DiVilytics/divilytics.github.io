// F.A.Q. page: rules clarifications, plus the official rulebooks summarized
// (asset/data/faq.json). General and villains are the Villainous Italia F.A.Q.
// in Italian, MetaCross's errata in English (errata.json, see loadFaq). faq.html shows
// the topic menu, ?topic=<rulebook id> a rulebook (e.g. ?topic=rules),
// ?topic=general the general rules and ?topic=<villain> one villain's entries.
// The search box searches where you are: from the menu every entry (but the
// solo variant's), from a topic only that topic's (a villain's, General, a
// rulebook, the solo variant), with a way to search them all when nothing
// there matches (faq.html?q=…). Clearing it goes back to that view.
// ?topic=solo is the unofficial solo variant (solo.js), dashed: apart from the
// rest, its entries are searched only from its own page.

const FAQ_GENERAL = 'general';
const FAQ_SOLO    = 'solo';

// Each rulebook's book in the topic menu: the official rules green, Introduction
// to Evil blue; the unofficial solo variant has the open book.
const RULEBOOK_ICONS = { rules: '📗', 'rules-i2e': '📘' };

let faqData  = null;
let faqBoxes = {};     // villain → its character (box, pace), and box → its year (loadCharacters, loadBoxInfo): a villain's identity
let faqTopic = null;   // null = menu | rulebook id | FAQ_GENERAL | FAQ_SOLO | villain name | undefined = unknown

function _faqHref(topic) {
  return `faq.html?topic=${encodeURIComponent(topic)}`;
}

// ?topic= is case-insensitive. [TAG] reworks (e.g. "Ursula [I2E]") are separate
// villains and only match entries filed under their own full name.
function _resolveTopic(raw) {
  if (!raw) return null;
  if (raw.toLowerCase() === FAQ_GENERAL) return FAQ_GENERAL;
  if (raw.toLowerCase() === FAQ_SOLO && faqData.solo) return FAQ_SOLO;
  const base  = raw.toLowerCase();
  return Object.keys(_rulebooks()).find(id => id === base)
    || Object.keys(faqData.villains).find(v => v.toLowerCase() === base);
}

// The official rulebooks, summarized: { id: { title, desc, intro, groups } }.
function _rulebooks() {
  return faqData.rulebooks || {};
}

function _countItems(groups) {
  return groups.reduce((n, g) => n + g.items.length, 0);
}

// ── HIGHLIGHT / MATCH ─────────────────────────────────────────────────────────

function _searchTerms(q) {
  return q.toLowerCase().split(/\s+/).filter(Boolean);
}

function _termsRegex(terms) {
  if (!terms.length) return null;
  return new RegExp(`(${terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
}

// Escape `str` and wrap the parts matching `re` in <mark>.
function _hl(str, re) {
  if (!re) return _esc(str);
  return str.split(re).map((part, i) => i % 2 ? `<mark>${_esc(part)}</mark>` : _esc(part)).join('');
}

// An entry's villain field, shown in the current language. It can list several
// villains ("Prince John, Evil Queen"), each translated on its own.
function _entryVillains(item) {
  return item.villain ? item.villain.split(', ').map(villainName).join(', ') : '';
}

// Every term must appear somewhere in the entry or its section's name, as shown
// in the current language (so "bau bau" only finds Oogie Boogie in Italian).
function _matches(item, section, terms) {
  const hay = [item.term, _entryVillains(item), item.text, item.meta, ...(item.notes || []), section]
    .filter(Boolean).join(' ').toLowerCase();
  return terms.every(t => hay.includes(t));
}

// ── RENDER ────────────────────────────────────────────────────────────────────

// The errata's card marks (errata.json, English only), each a small label.
const ERRATA_MARKS = {
  '*': 'Clarified', '**': 'Updated', '***': 'Updated and clarified', '+': 'Reworded',
  '!': 'Differs in Introduction to Evil', '(?)': 'Unconfirmed: see the note',
};
// The document's Symbology, as each label's tooltip (General no longer lists it).
const ERRATA_MARK_TIPS = {
  '*': 'The card has some clarifications or errata.',
  '**': 'The card has been updated.',
  '***': 'The card has been updated and has some clarifications or errata.',
  '+': "The card's text has been edited to fit the wording of other cards, with no clarifications.",
  '!': 'This Introduction to Evil card differs from its The Worst Takes It All counterpart.',
  '(?)': 'The clarifications are unconfirmed or there are relevant notes.',
};

// An entry's text: one line per paragraph (split by \n), a "- " line a bullet,
// a "---" line the rule above a Fortune Ability.
function _textHTML(text, re) {
  return text.split('\n').map(p => p === '---' ? '<hr class="faq-rule">'
    : `<span class="faq-para${p.startsWith('- ') ? ' faq-bullet' : ''}">${_hl(p.replace(/^- /, ''), re)}</span>`).join('');
}

function _entryHTML(item, re, solo = false) {
  const marks = (item.marks || []).filter(m => ERRATA_MARKS[m]);
  const head = item.term || item.villain || marks.length;
  return `
    <div class="home-faq-item faq-item${solo ? ' faq-solo' : ''}">
      ${head ? `<strong>${_hl(item.term || '', re)}${item.villain ? `<span class="faq-vil"> | ${_hl(_entryVillains(item), re)}</span>` : ''}${marks.map(m => ` <span class="faq-mark" title="${_esc(`${m} ${t(ERRATA_MARK_TIPS[m])}`)}">${_esc(t(ERRATA_MARKS[m]))}</span>`).join('')}</strong>` : ''}
      ${item.meta ? `<span class="faq-meta">${_hl(item.meta, re)}</span>` : ''}
      <span class="faq-text">${_textHTML(item.text, re)}</span>
      ${(item.notes || []).map(n => `<span class="faq-note">${_hl(t('Note: {note}', { note: n }), re)}</span>`).join('')}
      ${(item.links || []).length ? `<span class="faq-src">${item.links.map(l => `<a href="${_esc(l.url)}" target="_blank" rel="noopener">${_esc(l.text.replace(/[.,;:]$/, ''))} ↗</a>`).join(' · ')}</span>` : ''}
      ${item.source ? `<span class="faq-src">${_esc(t('Source: {source}', { source: item.source }))}</span>` : ''}
    </div>`;
}

function _listHTML(items, re, solo = false) {
  return `<div class="home-faq-list">${items.map(it => _entryHTML(it, re, solo)).join('')}</div>`;
}

// The villains with entries in the F.A.Q.'s Groups (by box, pace or name: the
// villain menus', ui.js villainGroups), remembered on this browser; each with
// its count of cards or entries.
function _rosterHTML() {
  const chars = Object.keys(faqData.villains).map(v => faqBoxes.chars?.[v] || { name: v });
  return villainRosterHTML(villainGroups(chars, faqBoxes.info, menuOrder('faq')), c => _faqHref(c.name),
    c => faqData.errata
      ? tn(faqData.villains[c.name].filter(it => it.card).length, '{n} card', '{n} cards')
      : tn(faqData.villains[c.name].length, '{n} entry', '{n} entries'));
}
function faqRosterOrder(order) {
  setMenuOrder('faq', order);
  document.getElementById('faqRoster').innerHTML = _rosterHTML();
  document.querySelectorAll('.cs-roster-seg .seg-btn')
    .forEach(b => { b.classList.toggle('on', b.dataset.id === order); b.setAttribute('aria-pressed', b.dataset.id === order); });
}

// The villains with entries, sorted by their name in the current language.
function _villainNames() {
  return Object.keys(faqData.villains).sort((a, b) => villainName(a).localeCompare(villainName(b), LOCALE));
}

function _menuHTML() {
  const generalCount = _countItems(faqData.general);
  return `
    <a class="home-section-link faq-general-link" href="${_faqHref(FAQ_GENERAL)}">
      <span class="home-section-icon">⚖️</span>
      <div class="home-section-text">
        <span class="home-section-name">${t('General')}</span>
        <span class="home-section-desc">${faqData.errata
          ? t('Card wording, Strength, actions, game variants and notes ({n} entries)', { n: generalCount })
          : t('Core rules and cards that work the same way across villains ({n} entries)', { n: generalCount })}</span>
      </div>
    </a>
    ${Object.entries(_rulebooks()).map(([id, rb]) => `
      <a class="home-section-link faq-rulebook-link" href="${_faqHref(id)}">
        <span class="home-section-icon">${RULEBOOK_ICONS[id] || '📗'}</span>
        <div class="home-section-text">
          <span class="home-section-name">${_esc(rb.title)}</span>
          <span class="home-section-desc">${_esc(rb.desc)} (${tn(_countItems(rb.groups), '{n} entry', '{n} entries')})</span>
        </div>
      </a>`).join('')}
    ${faqData.solo ? `
    <a class="home-section-link faq-rulebook-link faq-solo-link" href="${_faqHref(FAQ_SOLO)}">
      <span class="home-section-icon">📖</span>
      <div class="home-section-text">
        <span class="home-section-name">${_esc(faqData.solo.title)}</span>
        <span class="home-section-desc">${_esc(faqData.solo.desc)} (${tn(_countItems(faqData.solo.groups), '{n} entry', '{n} entries')})</span>
      </div>
    </a>` : ''}
    <h2 class="home-faq-title">${t('Villains')}</h2>
    <div class="cs-roster-controls">
      <span class="cs-roster-controls-lbl">${t('Groups:')}</span>
      ${segHTML(menuOrderOpts(), menuOrder('faq'), id => `faqRosterOrder('${id}')`, { sm: true, cls: 'cs-roster-seg' })}
    </div>
    <div id="faqRoster">${_rosterHTML()}</div>
    ${faqData.errata
      ? `<p class="faq-credit">${t('General and villains: from {title} by {author} (version {version}), an unofficial compilation from designer statements, updated cards, the community wiki and community consensus. Every card is shown with its full text; its labels say whether it was clarified, updated or reworded. The document doesn\'t name a source card by card: a card updated in a later printing says so.', { title: `<a href="${_esc(faqData.errata.url)}" target="_blank" rel="noopener"><em>${_esc(faqData.errata.title)}</em></a>`, author: _esc(faqData.errata.author), version: _esc(faqData.errata.version) })}</p>`
      : `<p class="faq-credit">${t('Translated from the F.A.Q. by {link} (version 6.1, October 2026). Each entry names its source: the rulebook, the card text, the Villain Guide, a designer or a playtester.', { link: '<a href="https://www.instagram.com/villainousitalia/" target="_blank" rel="noopener">Villainous Italia</a>' })}</p>`}`;
}

// A topic's ← link (ui.js): up to the F.A.Q.'s menu.
// The menu lives under the Villains (its card on top of their roster): its ← goes there.
// On the beta it's a page beside them, in the menu: no ←.
const _menuBackHTML = () => IS_BETA ? '' : backLinkHTML({ parent: { href: 'villains.html', label: t('Villains'), is: (u, f) => f === 'villains.html' && !u.searchParams.has('vil') } });
const _backHTML = () => backLinkHTML({ parent: { href: 'faq.html', label: 'F.A.Q.', is: (u, f) => f === 'faq.html' && !u.searchParams.has('topic') } });

function _groupsHTML(groups, solo = false) {
  return groups.map(g => `
    <div class="faq-group">
      ${g.title ? `<h2 class="home-faq-title">${_esc(g.title)}</h2>` : ''}
      ${g.intro ? `<p class="faq-group-intro">${_esc(g.intro)}</p>` : ''}
      ${_listHTML(g.items, null, solo)}
    </div>`).join('');
}

function _generalHTML() {
  return _topicHeadHTML(FAQ_GENERAL) + _groupsHTML(faqData.general);
}

function _rulebookHTML(id) {
  const rb = _rulebooks()[id];
  return `${_topicHeadHTML(id)}
    ${rb.intro ? `<p class="faq-rulebook-intro">${_esc(rb.intro)}</p>` : ''}
    ${_groupsHTML(rb.groups)}`;
}

// ── A TOPIC ──
// Its name (the search box's "Search in …"), the top of its page (← and its
// title, a villain's identity) and its entries in their groups (a villain's
// errata by their group, else one group with no title).
function _topicName(topic) {
  if (topic === FAQ_GENERAL) return t('General');
  if (topic === FAQ_SOLO)    return faqData.solo.title;
  return _rulebooks()[topic]?.title ?? villainName(topic);
}
function _topicHeadHTML(topic) {
  if (topic === FAQ_GENERAL) return _backHTML();
  if (topic === FAQ_SOLO || _rulebooks()[topic]) return `${_backHTML()}<h2 class="faq-rulebook-title">${_esc(_topicName(topic))}</h2>`;
  // A villain: ← to the F.A.Q. (its own page is its name, right under it),
  // then its identity as on its page (ui.js), the name a link there.
  return `${_backHTML()}
    <div class="faq-identity">${villainIdentityHTML(faqBoxes.chars?.[topic] || { name: topic }, faqBoxes.info, { nameHref: `villains.html?vil=${encodeURIComponent(topic)}` })}</div>`;
}
function _topicGroups(topic) {
  if (topic === FAQ_GENERAL) return faqData.general;
  if (topic === FAQ_SOLO)    return faqData.solo.groups;
  if (_rulebooks()[topic])   return _rulebooks()[topic].groups;
  const items = faqData.villains[topic];
  if (!items.some(it => it.group)) return [{ title: '', items }];
  const groups = [];
  for (const it of items) {
    if (!groups.length || groups.at(-1).title !== it.group) groups.push({ title: t(it.group), items: [] });
    groups.at(-1).items.push(it);
  }
  return groups;
}

// Searching from a topic: its entries only, under its head; when none match,
// a way to search the whole F.A.Q. (the solo variant's stay apart).
function _topicResultsHTML(q) {
  const terms = _searchTerms(q);
  const re    = _termsRegex(terms);
  const solo  = faqTopic === FAQ_SOLO;
  const name  = _topicName(faqTopic);
  const groups = _topicGroups(faqTopic)
    .map(g => ({ title: g.title, items: g.items.filter(it => _matches(it, `${name} ${g.title}`, terms)) }))
    .filter(g => g.items.length);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const head  = _topicHeadHTML(faqTopic);
  if (!total) return head + emptyStateHTML('🔍', t('No results'), t('Nothing in {topic} matches “{query}”.', { topic: _esc(name), query: _esc(q.trim()) }),
    solo ? '' : `<a class="btn btn-primary" href="faq.html?q=${encodeURIComponent(q.trim())}">${t('Search the whole F.A.Q.')}</a>`);
  return `${head}<p class="faq-count">${tn(total, '{n} result', '{n} results')}</p>` + groups.map(g => `
    <div class="faq-group">
      ${g.title ? `<h2 class="home-faq-title">${_esc(g.title)}</h2>` : ''}
      ${_listHTML(g.items, re, solo)}
    </div>`).join('');
}

// The solo variant: its entries dashed, then who made it and for which site, linked.
function _soloCreditHTML() {
  const sv = faqData.solo;
  return `<p class="faq-credit">${t('A variant by {author}, from {link}.', { author: _esc(sv.author), link: `<a href="${_esc(sv.url)}" target="_blank" rel="noopener">${_esc(sv.site)}</a>` })}</p>`;
}

function _soloHTML() {
  const sv = faqData.solo;
  return `${_topicHeadHTML(FAQ_SOLO)}
    <p class="faq-rulebook-intro">${_esc(sv.intro)}</p>
    ${_groupsHTML(sv.groups, true)}
    ${_soloCreditHTML()}`;
}

// A villain's topic: its head (← and its identity), then its entries.
function _villainHTML(v) {
  return _topicHeadHTML(v) + _groupsHTML(_topicGroups(v));
}

function _resultsHTML(q) {
  const terms = _searchTerms(q);
  const re    = _termsRegex(terms);
  const groups = [];
  for (const [id, rb] of Object.entries(_rulebooks())) {
    for (const g of rb.groups) {
      const items = g.items.filter(it => _matches(it, `${rb.title} ${g.title}`, terms));
      if (items.length) groups.push({ title: `<a class="faq-title-link" href="${_faqHref(id)}">${_esc(rb.title)}</a> <span>${_esc(g.title)}</span>`, items });
    }
  }
  for (const g of faqData.general) {
    const items = g.items.filter(it => _matches(it, `${t('General')} ${g.title}`, terms));
    if (items.length) groups.push({ title: `<a class="faq-title-link" href="${_faqHref(FAQ_GENERAL)}">${t('General')}</a> <span>${_esc(g.title)}</span>`, items });
  }
  for (const v of _villainNames()) {
    const items = faqData.villains[v].filter(it => _matches(it, villainName(v), terms));
    if (items.length) groups.push({ title: `<a class="faq-title-link" href="${_faqHref(v)}">${_hl(villainName(v), re)}</a>`, items });
  }
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  if (!total) return emptyStateHTML('🔍', t('No results'), t('Nothing in the FAQ matches “{query}”.', { query: _esc(q.trim()) }));
  return `<p class="faq-count">${tn(total, '{n} result', '{n} results')}</p>` + groups.map(g => `
    <div class="faq-group">
      <h2 class="home-faq-title">${g.title}</h2>
      ${_listHTML(g.items, re)}
    </div>`).join('');
}

function render() {
  const root = document.getElementById('faqRoot');
  root.className = '';
  const q = document.getElementById('faqSearchInput').value;
  if (q.trim())                   root.innerHTML = faqTopic ? _topicResultsHTML(q) : _resultsHTML(q);
  else if (faqTopic === null)     root.innerHTML = _menuBackHTML() + _menuHTML();
  else if (faqTopic === FAQ_GENERAL) root.innerHTML = _generalHTML();
  else if (faqTopic === FAQ_SOLO)    root.innerHTML = _soloHTML();
  else if (_rulebooks()[faqTopic])   root.innerHTML = _rulebookHTML(faqTopic);
  else if (faqTopic)              root.innerHTML = _villainHTML(faqTopic);
  else root.innerHTML = _backHTML() + emptyStateHTML('⚠️', t('Topic not found'), t('“{topic}” isn\'t a topic of the F.A.Q.', { topic: _esc(new URLSearchParams(location.search).get('topic') || '') }));
}

// ── BOOT ──────────────────────────────────────────────────────────────────────

async function init() {
  setActiveNav('villains.html');   // the F.A.Q. is part of the Villains
  initAuth();

  let chars, info;
  [faqData, chars, info] = await Promise.all([loadFaq(), loadCharacters().catch(() => []), loadBoxInfo().catch(() => ({}))]);
  faqBoxes = { chars: Object.fromEntries((chars || []).map(c => [c.name, c])), info: info || {} };
  if (!faqData.general || !faqData.villains) {
    const root = document.getElementById('faqRoot');
    root.className = '';
    root.innerHTML = loadErrorHTML(t("Couldn't load the FAQ"));
    return;
  }

  faqTopic = _resolveTopic((new URLSearchParams(location.search).get('topic') || '').trim());
  if (faqTopic === FAQ_GENERAL) document.title = `DiVilytics | F.A.Q. | ${t('General')}`;
  else if (faqTopic === FAQ_SOLO) document.title = `DiVilytics | F.A.Q. | ${faqData.solo.title}`;
  else if (_rulebooks()[faqTopic]) document.title = `DiVilytics | F.A.Q. | ${_rulebooks()[faqTopic].title}`;
  else if (faqTopic)            document.title = `DiVilytics | F.A.Q. | ${villainName(faqTopic)}`;

  const input = document.getElementById('faqSearchInput');
  input.disabled = false;
  if (faqTopic) input.placeholder = t('Search in {topic}…', { topic: _topicName(faqTopic) });
  // A language switch brings back the search (lang.js); ?q= from a topic's
  // "Search the whole F.A.Q.".
  input.value = takeViewState()?.search || (faqTopic ? '' : new URLSearchParams(location.search).get('q') || '');
  keepViewState(() => ({ search: input.value }));
  input.addEventListener('input', render);
  input.addEventListener('keydown', e => {
    // A first Escape clears the search, a second one leaves the box (shared.js).
    if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; render(); }
  });
  render();
}

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around (ⓘ by the intro): the menu's, or a topic's (tour ids 'faq'
// and 'faq-topic'), over the page as it is (tour.js).
function startFaqTour() {
  if (!faqTopic) return startTour([
    { el: '#faqRoot .back-link', text: t('The F.A.Q. are part of the <b>Villains</b>: ← goes back to them.') },
    { el: '.page-header .cs-search', text: t('Search every entry: rules, cards, villains.') },
    { el: '.faq-general-link', text: t('<b>General</b>: card wording, Strength, actions, the game variants: what holds for every villain.') },
    { el: () => [...document.querySelectorAll('.faq-rulebook-link')], text: t('The <b>rulebooks</b>, summarized: the base game, what changes in Introduction to Evil, and the unofficial solo variant (dashed).') },
    { el: ['#faqRoot .home-faq-title', '#faqRoot .cs-roster-controls'], text: t('The <b>villains</b>, grouped by box, by pace or from A to Z.') },
    { el: '#faqRoster .char-roster-item', text: t('A villain opens its entries: its setup, its cards one by one, the notes.') },
  ], { id: 'faq' });
  startTour([
    { el: '#faqRoot .back-link', text: t('← goes back to the F.A.Q. menu.') },
    { el: '.page-header .cs-search', text: t('The search looks only in this topic; from there you can search the whole F.A.Q.') },
    { el: '#faqRoot .faq-identity', text: t('The villain, as on its page: its name opens it, with its guide and its decks.') },
    { el: '#faqRoot .faq-item', text: t('An entry: its card or rule, the text, the notes. A mark beside the name (Clarified, Updated, Reworded…) says what changed.') },
  ], { id: 'faq-topic' });
}

init();
