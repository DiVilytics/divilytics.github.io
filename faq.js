// The Rules page: the official rulebooks rewritten (asset/data/faq.json), the
// general F.A.Q. (Villainous Italia's in Italian, MetaCross's errata in English:
// loadFaq) and the unofficial solo variant (solo.js), dashed. faq.html shows
// the topic menu, ?topic=<rulebook id> a rulebook (e.g. ?topic=rules),
// ?topic=general the general F.A.Q., ?topic=solo the variant. A villain's own
// F.A.Q. are on its page (villains.js).
// The box searches everything from the menu, and in a topic only that one
// (attachSearch, finder.js). ?q= starts with a search.

const FAQ_GENERAL = 'general';
const FAQ_SOLO    = 'solo';

// Each rulebook's book in the topic menu: the official rules green, Introduction
// to Evil blue; the unofficial solo variant has the open book.
const RULEBOOK_ICONS = { rules: '📗', 'rules-i2e': '📘' };

let faqData  = null;
let faqTopic = null;   // null = menu | rulebook id | FAQ_GENERAL | FAQ_SOLO | undefined = unknown

function _faqHref(topic) {
  return `faq.html?topic=${encodeURIComponent(topic)}`;
}

// ?topic= is case-insensitive.
function _resolveTopic(raw) {
  if (!raw) return null;
  if (raw.toLowerCase() === FAQ_GENERAL) return FAQ_GENERAL;
  if (raw.toLowerCase() === FAQ_SOLO && faqData.solo) return FAQ_SOLO;
  return Object.keys(_rulebooks()).find(id => id === raw.toLowerCase());
}

// The official rulebooks, in our own words: { id: { title, desc, intro, groups } }.
function _rulebooks() {
  return faqData.rulebooks || {};
}

function _countItems(groups) {
  return groups.reduce((n, g) => n + g.items.length, 0);
}

// ── RENDER ────────────────────────────────────────────────────────────────────

function _menuHTML() {
  const generalCount = _countItems(faqData.general);
  return `
    ${Object.entries(_rulebooks()).map(([id, rb]) => `
      <a class="home-section-link faq-rulebook-link" href="${_faqHref(id)}">
        <span class="home-section-icon">${RULEBOOK_ICONS[id] || '📗'}</span>
        <div class="home-section-text">
          <span class="home-section-name">${_esc(rb.title)}</span>
          <span class="home-section-desc">${_esc(rb.desc)} (${tn(_countItems(rb.groups), '{n} entry', '{n} entries')})</span>
        </div>
      </a>`).join('')}
    <a class="home-section-link faq-general-link" href="${_faqHref(FAQ_GENERAL)}">
      <span class="home-section-icon">⚖️</span>
      <div class="home-section-text">
        <span class="home-section-name">${t('General F.A.Q.')}</span>
        <span class="home-section-desc">${faqData.errata
          ? t('Card wording, Strength, actions, game variants and notes ({n} entries)', { n: generalCount })
          : t('Core rules and cards that work the same way across villains ({n} entries)', { n: generalCount })}</span>
      </div>
    </a>
    ${faqData.solo ? `
    <a class="home-section-link faq-rulebook-link faq-solo-link" href="${_faqHref(FAQ_SOLO)}">
      <span class="home-section-icon">📖</span>
      <div class="home-section-text">
        <span class="home-section-name">${_esc(faqData.solo.title)}</span>
        <span class="home-section-desc">${_esc(faqData.solo.desc)} (${tn(_countItems(faqData.solo.groups), '{n} entry', '{n} entries')})</span>
      </div>
    </a>` : ''}
    ${faqCreditHTML(faqData)}`;
}

// A topic's ← link (ui.js): up to the Rules' menu.
const _backHTML = () => backLinkHTML({ parent: { href: 'faq.html', label: t('Rules and F.A.Q.'), is: (u, f) => f === 'faq.html' && !u.searchParams.has('topic') } });

// A topic's groups, a folding part each, the first open (as a villain's F.A.Q., entry-text.js).
function _groupsHTML(groups, solo = false) {
  return groups.map((g, i) => foldHTML(_esc(g.title),
    (g.intro ? `<p class="faq-group-intro">${_esc(g.intro)}</p>` : '') + entryListHTML(g.items, null, solo), g.items.length, !i)).join('');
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

// A topic's name, and the top of its page: ← and its title.
function _topicName(topic) {
  if (topic === FAQ_GENERAL) return t('General F.A.Q.');
  if (topic === FAQ_SOLO)    return faqData.solo.title;
  return _rulebooks()[topic].title;
}
const _topicHeadHTML = topic => `${_backHTML()}<h2 class="faq-rulebook-title">${_esc(_topicName(topic))}</h2>`;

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

function render() {
  const root = document.getElementById('faqRoot');
  root.className = '';
  root.innerHTML = faqTopic === null ? _menuHTML()
    : faqTopic === FAQ_GENERAL ? _generalHTML()
    : faqTopic === FAQ_SOLO ? _soloHTML()
    : faqTopic ? _rulebookHTML(faqTopic)
    : _backHTML() + emptyStateHTML('⚠️', t('Topic not found'), t('“{topic}” isn\'t a topic here.', { topic: _esc(new URLSearchParams(location.search).get('topic') || '') }));
}

// ── BOOT ──────────────────────────────────────────────────────────────────────

async function init() {
  initAuth();

  faqData = await loadFaq();
  if (!faqData.general || !faqData.rulebooks) {
    const root = document.getElementById('faqRoot');
    root.className = '';
    root.innerHTML = loadErrorHTML(t("Couldn't load the rules"));
    return;
  }

  const params = new URLSearchParams(location.search), input = document.getElementById('faqSearchInput');
  faqTopic = _resolveTopic((params.get('topic') || '').trim());
  if (faqTopic) document.title = `DiVilytics | ${t('Rules and F.A.Q.')} | ${_topicName(faqTopic)}`;
  const saved = takeViewState();   // a language switch brings back the search (lang.js)
  keepViewState(() => ({ search: input.value }));
  render();
  attachSearch({ input, page: 'faq.html', order: ['rule', 'faq', 'card', 'strategy'], query: saved?.search ?? params.get('q') ?? '',
    scope: faqTopic ? { name: _topicName(faqTopic), has: d => d.topic === faqTopic, hint: t('Rule…') } : null });
}

// ── TOUR ──────────────────────────────────────────────────────────────────────
// Show me around (ⓘ by the intro): the menu's, or a topic's (tour ids 'faq'
// and 'faq-topic'), over the page as it is (tour.js).
function startFaqTour() {
  if (!faqTopic) return startTour([
    { el: '.page-header .cs-search', text: t('Searches everything: rules, cards, F.A.Q., strategies. The tabs over the results say how many of each, and show only those.') },
    { el: () => [...document.querySelectorAll('.faq-rulebook-link:not(.faq-solo-link)')], text: t('The <b>rulebooks</b>, in short entries: the base game and what changes in Introduction to Evil.') },
    { el: '.faq-general-link', text: t('The <b>general F.A.Q.</b>: card wording, Strength, actions, the game variants: what holds for every villain. A villain\'s own are on its page.') },
    { el: '.faq-solo-link', text: t('The unofficial <b>solo variant</b>, dashed: one villain against a Phantom player.') },
  ], { id: 'faq' });
  startTour([
    { el: '#faqRoot .back-link', text: t('← goes back to all the topics.') },
    { el: '.page-header .cs-search', text: t('Searches only this topic; over the results, a link searches everywhere.') },
    { el: '#faqRoot .faq-item', text: t('An entry: the rule, and where it comes from.') },
  ], { id: 'faq-topic' });
}

init();
