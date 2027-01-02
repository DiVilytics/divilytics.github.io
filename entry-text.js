// ── AN ENTRY'S TEXT ───────────────────────────────────────────────────────────
// Shared by the F.A.Q. (faq.js), the Strategies (strategies.js) and the help
// during a game (game-help.js): the search's words, their highlight, a text's
// paragraphs and bullets, an entry as it looks everywhere.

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

// ── SEARCH ────────────────────────────────────────────────────────────────────
// The search box of the F.A.Q. and of the strategies: `query` (?q=) to start
// with, unless a language switch brings back the search (lang.js). A first
// Escape clears it, a second one leaves the box (shared.js).
function attachEntrySearch(input, query, render) {
  input.value = takeViewState()?.search || query;
  keepViewState(() => ({ search: input.value }));
  input.addEventListener('input', render);
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; render(); }
  });
}
