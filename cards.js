// ── CARDS ─────────────────────────────────────────────────────────────────────
// A villain's cards: their names and texts in the current language, their
// sheet (#cardOverlay) and the links to it in a text. Shared by a villain's
// page (villains.js), the search's results (finder.js) and the help during a game.

// Card types in display order; any other type (Titan, Curse, Witch, ...) follows.
const DECK_TYPES  = ['Ally', 'Hero', 'Effect', 'Item', 'Condition'];
// Each type's banner color on the physical cards (as the wiki colors them),
// a deck-<color> class. Unlisted types fall back to purple. An extra deck can
// override it with its `banner` (Merlin's Transformations are gold like Heroes,
// while Mim's own are red).
const DECK_TYPE_COLOR = {
  Ally: 'ally', 'Ally/Item': 'ally', Transformation: 'ally',
  Hero: 'hero', 'Hero/Effect': 'hero', Guardian: 'hero',
  Effect: 'effect', Maui: 'effect',
  Item: 'item', Omnidroid: 'item', Remote: 'item',
  Condition: 'condition', Prince: 'condition', Relic: 'condition',
  Curse: 'curse', Ingredient: 'ingredient', Titan: 'titan', Witch: 'witch',
  Cheat: 'gray', Prisoner: 'gray',
};
const DECK_PLURAL = { Ally: 'Allies', Hero: 'Heroes', Witch: 'Witches', 'Ally/Item': 'Ally/Item', 'Hero/Effect': 'Hero/Effect' };
// A card type's label for a count, in the current language: Ally / Allies.
const _typeLabel = (type, n) => t(n === 1 ? type : (DECK_PLURAL[type] || `${type}s`));

function _deckTypeClass(type, banner) {
  return `deck-${banner || DECK_TYPE_COLOR[type] || 'other'}`;
}

const _cardTotal = cards => cards.reduce((n, c) => n + c.count, 0);

// Cards of the rendered decks, indexed by the rows' openCardSheet(i).
let _deckCards = [];
let _cardVillain = '';   // whose they are

// A card's art (asset/cards, made by tools/card-images.py), the same in both
// languages and in Introduction to Evil (its "Neverland Map" was "Never Land Map").
const _cardSlug = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// A card whose versions differ in their art (its `arts` in the decks) has the others
// in …-2.webp, …-3.webp.
const cardImgSrc = (villain, card, n = 1) => `asset/cards/${_cardSlug(villain.replace(' [I2E]', ''))}/${_cardSlug(card).replace('neverland', 'never-land')}${n > 1 ? `-${n}` : ''}.webp`;

// The shown villain's card names in the current language (loadCardNames). A
// [TAG] rework is a separate villain with its own entries (shared cards are
// duplicated in the data), never borrowing from its base villain.
let _cardNameMap = {};
const _cardName = name => _cardNameMap[name] || name;
// Same for card texts: the Italian text when transcribed, else the wiki's English.
// "<name> (versions)", "(cost)" and "(strength)" translate a card's versions note
// and per-version values (Binding Contract, Card Guard's suits).
let _cardTextMap = {};

// Row summary of a cost/strength value: Card Guard's "1 (Club and Diamond) |
// 2 (Spade and Heart)" shortens to "1/2"; the sheet shows the full value.
function _shortStat(v) {
  return v.includes(' | ') ? v.split(' | ').map(p => p.split(' ')[0]).join('/') : v;
}

function _cardMetaHTML(c) {
  const parts = [];
  // Each part stays whole: a narrow column breaks the line at the "|".
  if (c.cost     != null) parts.push(`<span class="cs-deck-stat">${t('Cost')} ${_esc(_shortStat(c.cost))}</span>`);
  if (c.strength != null) parts.push(`<span class="cs-deck-stat">${t('Strength')} ${_esc(_shortStat(c.strength))}</span>`);
  return parts.length ? `<span class="cs-deck-meta">${parts.join(' | ')}</span>` : '';
}

// Card type keywords in card texts, singular and plural, English and Italian,
// colored like their card type (as on the printed cards). Capitalized only, the
// way the cards write them, so plain words stay as they are. The five base types
// are colored for every villain; a special type (Witch, Titan, Prince…) only for
// the villain whose deck has it. Ally/Item and Hero/Effect are covered by their
// parts. A keyword inside a mentioned card name ("Le Streghe di Morva", "Il
// Principe", "Omnidroide v.10") stays plain: it names a card, not a type.
const BASE_CARD_TYPES = ['Ally', 'Hero', 'Effect', 'Item', 'Condition'];
let _keywordRe    = null;
let _keywordClass = {};
let _cardNameRe   = null;   // the shown deck's card names that contain a keyword

const _reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The shown villain's keywords (each type's English and current-language forms)
// and the card names to leave plain (English and shown, with or without article).
function _setCardKeywords(deck) {
  const types = new Set(BASE_CARD_TYPES);
  const cards = [...(deck.villain || []), ...(deck.fate || []), ...(deck.extra || []).flatMap(e => e.cards)];
  // A special type with a single card ("Syndrome's Remote", "The Prince") names
  // that card even on its own ("…rispetto al Telecomando"), so it stays plain.
  const perType = {};
  for (const c of cards) perType[c.type] = (perType[c.type] || 0) + 1;
  for (const c of cards) if (!c.type.includes('/') && (BASE_CARD_TYPES.includes(c.type) || perType[c.type] > 1)) types.add(c.type);
  _keywordClass = {};
  for (const type of types) {
    const plural = DECK_PLURAL[type] || `${type}s`;
    for (const w of [type, plural, t(type), t(plural)]) _keywordClass[w] = DECK_TYPE_COLOR[type] || 'other';
  }
  const words = Object.keys(_keywordClass).sort((a, b) => b.length - a.length);
  _keywordRe = new RegExp(`(?<!\\p{L})(${words.join('|')})(?!\\p{L})`, 'gu');

  const anyCase = new RegExp(_keywordRe.source, 'giu');
  const names = new Set();
  for (const c of cards) for (const n of [c.name, _cardName(c.name)]) {
    if (!anyCase.test(n)) continue;
    anyCase.lastIndex = 0;
    names.add(_esc(n));
    const bare = n.replace(/^(the|il|lo|la|i|gli|le)\s+|^l'/i, '');
    if (bare !== n) names.add(_esc(bare));
  }
  _cardNameRe = names.size
    ? new RegExp(`(?<!\\p{L})(${[...names].sort((a, b) => b.length - a.length).map(_reEsc).join('|')})(?!\\p{L})`, 'giu')
    : null;
}

// Merlin's Transformations are Fate cards, so they take the Hero color, as
// printed: "Merlin Transformation", "Trasformazione di Merlino".
const _isMerlinForm = (w, at, str) => /^Trasformazion|^Transformation/.test(w)
  && (str.slice(Math.max(0, at - 7), at) === 'Merlin ' || str.startsWith(' di Merlino', at + w.length));

function _colorKeywords(html) {
  if (!_keywordRe) return html;
  const names = _cardNameRe ? [...html.matchAll(_cardNameRe)].map(m => [m.index, m.index + m[0].length]) : [];
  const inName = at => names.some(([a, b]) => at >= a && at < b);
  return html.replace(_keywordRe, (w, _, at, str) => inName(at) ? w
    : `<span class="cs-kw deck-${_isMerlinForm(w, at, str) ? 'hero' : _keywordClass[w]}">${w}</span>`);
}

const _cardTextHTML = text => text
  ? text.split('\n\n').map(p => `<p>${_colorKeywords(_esc(p)).replace(/\n/g, '<br>')}</p>`).join('')
  : `<p class="cs-card-empty">${t('No ability text.')}</p>`;

// A card's pictures, one at a time: the next at a tap or by itself every 5 seconds,
// the next or the one before at a swipe or with ← →.
let _artTimer = 0;

function _nextArt(box, by = 1) {
  const all = [...box.querySelectorAll('.cs-card-art')], next = (all.findIndex(a => a.classList.contains('on')) + by + all.length) % all.length;
  all.forEach((a, k) => a.classList.toggle('on', k === next));
  box.querySelectorAll('.cs-art-dots i').forEach((d, k) => d.classList.toggle('on', k === next));
}

// A picture that can't be loaded (offline): the sheet does without, and without
// the box too once none is left.
function _noArt(img) {
  const box = img.closest('.cs-card-arts');
  img.remove();
  if (!box) return;
  const left = box.querySelectorAll('.cs-card-art'), dots = box.querySelector('.cs-art-dots');
  if (!left.length) { box.remove(); return; }
  dots.lastElementChild?.remove();
  if (left.length === 1) dots.remove();
  if (!box.querySelector('.cs-card-art.on')) left[0].classList.add('on');
  dots.querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', left[k].classList.contains('on')));
}

function _playArts() {
  clearInterval(_artTimer);
  const box = document.querySelector('#cardBody .cs-card-arts');
  if (!box) return;
  let from = null, swiped = false;
  box.onpointerdown = e => { from = e.clientX; swiped = false; };
  box.onpointercancel = () => { from = null; };
  box.onpointerup = e => {
    const dx = from === null ? 0 : e.clientX - from;
    from = null;
    if (Math.abs(dx) < 30) return;
    swiped = true;   // the click some browsers send after it isn't a tap
    _nextArt(box, dx < 0 ? 1 : -1);
    _timeArts(box);
  };
  box.onclick = () => {
    if (!swiped) { _nextArt(box); _timeArts(box); }
    swiped = false;
  };
  _timeArts(box);
}

function _timeArts(box) {
  clearInterval(_artTimer);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  _artTimer = setInterval(() => {
    if (!box.isConnected || !box.closest('.overlay.open')) clearInterval(_artTimer);
    else if (!document.hidden) _nextArt(box);
  }, 5000);
}

document.addEventListener('keydown', e => {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const box = document.querySelector('#cardOverlay.open .cs-card-arts');
  if (!box) return;
  e.preventDefault();
  dropClickFocus();
  _nextArt(box, e.key === 'ArrowRight' ? 1 : -1);
  _timeArts(box);
});

function openCardSheet(i) {
  const c = _deckCards[i];
  if (!c) return;
  const stat = (lbl, v) => v != null ? `<div class="cs-card-stat"><span>${lbl}</span><strong>${_esc(v.replace(/ \| /g, ', '))}</strong></div>` : '';
  const img  = (side, n = 1) => `<img class="cs-card-art${n > 1 ? '' : ' on'}" src="${cardImgSrc(_cardVillain, side.name, n)}" onerror="_noArt(this)" alt="">`;
  const art  = side => !side.arts ? img(side)
    : `<button class="cs-card-arts" type="button" aria-label="${t('Next picture')}">
        ${Array.from({ length: side.arts }, (_, k) => img(side, k + 1)).join('')}
        <span class="cs-art-dots">${Array.from({ length: side.arts }, (_, k) => `<i${k ? '' : ' class="on"'}></i>`).join('')}</span>
      </button>`;
  document.getElementById('cardTitle').textContent = _cardName(c.name);
  document.getElementById('cardBody').innerHTML = `
    ${art(c)}
    <div class="cs-card-stats">
      <div class="cs-card-stat"><span>${t('Type')}</span><strong class="${_deckTypeClass(c.type, c.banner)} cs-deck-type">${_esc(_typeLabel(c.type, 1))}</strong></div>
      <div class="cs-card-stat"><span>${t('Copies')}</span><strong>${c.count}</strong></div>
      ${stat(t('Cost'), _cardTextMap[`${c.name} (cost)`] ?? c.cost)}
      ${stat(t('Strength'), _cardTextMap[`${c.name} (strength)`] ?? c.strength)}
    </div>
    <div class="cs-card-text">${_cardTextHTML(_cardTextMap[c.name] ?? c.text)}</div>
    ${c.back ? `<div class="cs-card-back"><div class="cs-card-sub">${t('Other side: {name}', { name: _esc(_cardName(c.back.name)) })}</div>${art(c.back)}<div class="cs-card-text">${_cardTextHTML(_cardTextMap[c.back.name] ?? c.back.text)}</div></div>` : ''}
    ${c.versions ? `<p class="cs-card-versions">${_esc(_cardTextMap[`${c.name} (versions)`] ?? c.versions)}</p>` : ''}`;
  openOverlay('cardOverlay');
  _playArts();
}

// The villain whose cards the sheet and the links show, with their names and texts.
function setDeck(villain, deck = {}, names = {}, texts = {}) {
  _cardVillain = villain;
  _cardNameMap = names;
  _cardTextMap = texts;
  _setCardKeywords(deck);
  _deckCards = _allCards(deck);
}

// Any villain's card in the sheet (finder.js).
async function openVillainCard(villain, card) {
  const [decks, names, texts] = await Promise.all([loadVillainDecks(), loadCardNames(), loadCardTexts()]);
  setDeck(villain, decks[villain], names[villain], texts[villain]);
  openCardSheet(_deckCards.findIndex(c => c.name === card));
}

// Every card of a villain's decks, the extra ones included.
const _allCards = deck => [...(deck.villain || []), ...(deck.fate || []), ...(deck.extra || []).flatMap(e => e.cards.map(c => ({ ...c, banner: e.banner })))];

// Card names in a text, linked to their sheet. Returns (text, linked) => HTML;
// `linked` the names already linked (a Set), so each is once. The shown name or the
// English one (an English guide in the Italian site), plurals included,
// possessives ("Sultan's Palace") not.
// `also`: names a text writes its own way, { name: card (in English) }.
function cardLinker(cards, also = {}) {
  const norm = n => n.toLowerCase().replace(/’/g, "'");
  const byShown = new Map();
  // Matched ignoring case, since guides capitalize names freely ("Dadi Truccati"
  // for "Dadi truccati"), but only mentions starting with a capital count, so
  // plain words ("greed") are never linked.
  // Names also match without an Italian article ("il Genio" for "Il genio").
  for (const c of cards) for (const n of [c.name, _cardName(c.name)]) {
    for (const k of [n, n.replace(/^(il|lo|la|i|gli|le) |^l['’]/i, '')]) {
      if (!byShown.has(norm(k))) byShown.set(norm(k), c);
    }
  }
  for (const [n, card] of Object.entries(also)) byShown.set(norm(n), cards.find(c => c.name === card));
  const names = [...byShown.keys()].sort((a, b) => b.length - a.length).map(n => _reEsc(n).replace(/'/g, "['’]"));
  // Not after "del/della…": that's a place ("Palazzo del Sultano"), like the
  // English possessive; not before "Transformation(s)" ("Merlin Transformations"
  // are Merlin's cards, not the Merlin card).
  const re = names.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?<!\\b(?:del|della|dello|dei|degli|delle) )(${names.join('|')})((?:e?s)?)(?![\\p{L}\\p{N}'’])(?!\\s+Transformations?\\b)`, 'giu') : null;
  return (text, linked = new Set()) => {
    let html = '', last = 0, hit;
    if (re) re.lastIndex = 0;
    while (re && (hit = re.exec(text))) {
      const c = byShown.get(norm(hit[1]));
      // A lowercase start ("il Genio") retries one letter later, to find "Genio".
      if (!/^[\p{Lu}\d]/u.test(hit[1])) { re.lastIndex = hit.index + 1; continue; }
      if (linked.has(c.name)) continue;
      linked.add(c.name);
      html += _esc(text.slice(last, hit.index))
        + `<button class="guide-card ${_deckTypeClass(c.type, c.banner)}" type="button" data-card="${_esc(c.name)}">${_esc(hit[0])}</button>`;
      last = hit.index + hit[0].length;
    }
    return html + _esc(text.slice(last));
  };
}

// A linked card name opens its sheet on top (once the decks are drawn).
document.addEventListener('click', e => {
  const b = e.target.closest('.guide-card');
  if (!b) return;
  const i = _deckCards.findIndex(c => c.name === b.dataset.card);
  if (i >= 0) openCardSheet(i);
});

// A Villain Guide (villain-guides.json): the objective's explanation under the
// objective itself (left out if shown already), then a heading per section. Each
// links its cards (links: cardLinker), the first mention.
function guideHTML(guide, objective, links) {
  const NOTE = /^(Note|Important|Beware|Example|Nota|Importante|Attenzione|Esempio):\s*/;

  // "• text" is a list item; "• Name: text" also puts the name in bold (Davy
  // Jones's treasures).
  const ITEM = /^• (?:([^:]+):\s*)?/;
  const paraHTML = (p, sectionLinked) => {
    const item = ITEM.exec(p);
    // List items link their own cards, even ones already linked in the section.
    const linked = item ? new Set() : sectionLinked;
    const m = item ? null : NOTE.exec(p);
    const body = item ? p.slice(item[0].length) : m ? p.slice(m[0].length) : p;
    const html = links(body, linked);
    if (item) return `<p class="guide-item">${item[1] ? `<strong>${_esc(item[1])}:</strong> ` : ''}${html}</p>`;
    return m ? `<p class="guide-note"><strong>${_esc(m[1])}:</strong> ${html}</p>` : `<p>${html}</p>`;
  };

  const sectionHTML = (title, text, lead = '') => {
    const linked = new Set();
    return `<h4 class="guide-title">${_esc(title)}</h4>${lead}${text ? text.split('\n\n').map(p => paraHTML(p, linked)).join('') : ''}`;
  };
  return (objective || guide.objective ? sectionHTML(t('Objective'), guide.objective, objective ? `<p class="guide-objective">${_esc(objective)}</p>` : '') : '')
    + (guide.sections || []).map(sec => sectionHTML(sec.title, sec.text)).join('');
}
