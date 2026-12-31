// ── AN ENTRY'S TEXT ───────────────────────────────────────────────────────────
// Shared by the F.A.Q. (faq.js) and the Strategies (strategies.js): the search's
// words, their highlight, and a text's paragraphs and bullets.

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
