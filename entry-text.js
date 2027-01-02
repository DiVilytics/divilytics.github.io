// ── AN ENTRY'S TEXT ───────────────────────────────────────────────────────────
// Shared by the Rules (faq.js), a villain's page (villains.js) and the help
// during a game (game-help.js): the search's words highlighted, a text's
// paragraphs and bullets, an entry as it looks everywhere.

// Escape `str` and wrap the parts matching `re` in <mark>.
function _hl(str, re) {
  if (!re) return _esc(str);
  return str.split(re).map((part, i) => i % 2 ? `<mark>${_esc(part)}</mark>` : _esc(part)).join('');
}

// An entry's text: one line per paragraph (split by \n), a "- " line a bullet,
// a "---" line the rule above a Fortune Ability.
// `re` marks the search's words, or a function makes each line's HTML.
function _textHTML(text, re) {
  const html = typeof re === 'function' ? re : s => _hl(s, re);
  return text.split('\n').map(p => p === '---' ? '<hr class="faq-rule">'
    : `<span class="faq-para${p.startsWith('- ') ? ' faq-bullet' : ''}">${html(p.replace(/^- /, ''))}</span>`).join('');
}

// ── AN ENTRY ──────────────────────────────────────────────────────────────────

// An entry's villain field, shown in the current language. It can list several
// villains ("Prince John, Evil Queen"), each translated on its own.
function _entryVillains(item) {
  return item.villain ? item.villain.split(', ').map(villainName).join(', ') : '';
}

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

// All of it but its name: a card's deck line, the text, its notes, links and source.
const _entryBodyHTML = (item, re) => `
    ${item.meta ? `<span class="faq-meta">${_hl(item.meta, re)}</span>` : ''}
    <span class="faq-text">${_textHTML(item.text, re)}</span>
    ${(item.notes || []).map(n => `<span class="faq-note">${_hl(t('Note: {note}', { note: n }), re)}</span>`).join('')}
    ${(item.links || []).length ? `<span class="faq-src">${item.links.map(l => `<a href="${_esc(l.url)}" target="_blank" rel="noopener">${_esc(l.text.replace(/[.,;:]$/, ''))} ↗</a>`).join(' · ')}</span>` : ''}
    ${item.source ? `<span class="faq-src">${_esc(t('Source: {source}', { source: item.source }))}</span>` : ''}`;

function _entryHTML(item, re, solo = false) {
  const marks = (item.marks || []).filter(m => ERRATA_MARKS[m]);
  const head = item.term || item.villain || marks.length;
  return `
    <div class="home-faq-item faq-item${solo ? ' faq-solo' : ''}">
      ${head ? `<strong>${_hl(item.term || '', re)}${item.villain ? `<span class="faq-vil"> | ${_hl(_entryVillains(item), re)}</span>` : ''}${marks.map(m => ` <span class="faq-mark" title="${_esc(`${m} ${t(ERRATA_MARK_TIPS[m])}`)}">${_esc(t(ERRATA_MARKS[m]))}</span>`).join('')}</strong>` : ''}
      ${_entryBodyHTML(item, re)}
    </div>`;
}

function entryListHTML(items, re, solo = false) {
  return `<div class="home-faq-list">${items.map(it => _entryHTML(it, re, solo)).join('')}</div>`;
}

// A strategy's entry: a card, a place of the realm (with its actions) or a plain text.
// `links` (cardLinker, cards.js) links its card names, each once; a search marks
// its words instead.
function strategyEntryHTML(item, re, links) {
  const linked = new Set(), html = s => links ? links(s, linked) : _hl(s, re);
  return `
    <div class="home-faq-item faq-item">
      ${item.term ? `<strong>${html(item.term)}</strong>` : ''}
      ${(item.actions || []).map(a => `<span class="faq-meta">${_hl(a, re)}</span>`).join('')}
      <span class="faq-text">${_textHTML(item.text, html)}</span>
    </div>`;
}

// A text from the community wiki names it, with its license, as CC BY-SA asks;
// Villainous Italia's guides are credited on the home page.
function strategyCreditHTML(url) {
  return url ? `<p class="faq-credit">${t('Text by the contributors of the {wiki}, under {license}; its layout, links and images were adapted.', {
    wiki: `<a href="${_esc(url)}" target="_blank" rel="noopener">Disney Villainous Wiki</a>`,
    license: '<a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a>' })}</p>` : '';
}

// ── A VILLAIN'S TEXTS ─────────────────────────────────────────────────────────
// In a sheet on its page (villains.js) and in the help during a game.

// A part that folds, with how many entries it has.
const foldHTML = (title, html, n = 0, open = false) => html ? `
  <details class="fold"${open ? ' open' : ''}><summary>${title}${n ? ` (${n})` : ''}<span class="chevron">▼</span></summary><div>${html}</div></details>` : '';

// Its strategies, a part per title, the first open (just one: no part); what
// comes before any title is about its objective. Its `cards` are links (cards.js).
function strategiesHTML({ groups, names, url }, cards) {
  const links = cardLinker(cards, names), list = g => `<div class="home-faq-list">${g.items.map(it => strategyEntryHTML(it, null, links)).join('')}</div>`;
  return (groups.length > 1 ? groups.map((g, i) => foldHTML(_esc(g.title || t('Objective')), list(g), 0, !i)).join('') : groups.map(list).join('')) + strategyCreditHTML(url);
}

// Its F.A.Q.: the errata's in their groups (setup, decks…), a part each, or one list.
function villainFaqHTML(items, faq) {
  const groups = [];
  for (const it of items) {
    if (!groups.length || groups.at(-1).group !== it.group) groups.push({ group: it.group, items: [] });
    groups.at(-1).items.push(it);
  }
  return (groups.length > 1 ? groups.map((g, i) => foldHTML(_esc(t(g.group)), entryListHTML(g.items), g.items.length, !i)).join('') : entryListHTML(items)) + faqCreditHTML(faq);
}

// Where the F.A.Q. come from: MetaCross's errata in English, Villainous Italia's in Italian.
const faqCreditHTML = ({ errata }) => errata
  ? `<p class="faq-credit">${t('General and villains: from {title} by {author} (version {version}), an unofficial compilation from designer statements, updated cards, the community wiki and community consensus. Every card is shown with its full text; its labels say whether it was clarified, updated or reworded. The document doesn\'t name a source card by card: a card updated in a later printing says so.', { title: `<a href="${_esc(errata.url)}" target="_blank" rel="noopener"><em>${_esc(errata.title)}</em></a>`, author: _esc(errata.author), version: _esc(errata.version) })}</p>`
  : `<p class="faq-credit">${t('Translated from the F.A.Q. by {link} (version 6.1, October 2026). Each entry names its source: the rulebook, the card text, the Villain Guide, a designer or a playtester.', { link: '<a href="https://www.instagram.com/villainousitalia/" target="_blank" rel="noopener">Villainous Italia</a>' })}</p>`;
