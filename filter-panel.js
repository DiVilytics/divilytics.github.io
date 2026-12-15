// ── FILTER PANEL ──────────────────────────────────────────────────────────────
// The filters of the Leaderboard, the Charts, a player page and the Game Log in
// one place: a small funnel at the right end of the row right above the page's
// data (the Leaderboard's and a player's summary boxes, the Charts' picker, the
// Game Log's results line). Tapping it unfolds a panel under that row, the
// Draw pool's look (.exclude-body): the first section's label with Reset and
// Done on its right, then each section (the page's own filter controls, moved
// in). With filters on, the funnel takes the accent with their count (.badge,
// as Draw pool's) and a line under the row says which ("3 players | 2025").
// Depends on t (lang.js).
//
//   const fp = createFilterPanel({ sections, onReset, inline })
//     sections: [{ label?, el, active, idle? }]: el the filter's element (moved
//               into the panel), active() the words for what it filters, []
//               when off; idle the words when off, for an inline line
//     onReset(): set every filter back to none and redraw the page once
//     inline:   the line and the funnel make a row of their own above the
//               anchor, the line always shown, every section in it ("3
//               players | All time"): the Leaderboard's summary
//   fp.attach(anchor)  puts the funnel at the right of `anchor` (an element of
//                      the page), the line and the panel under it; again after
//                      a render that drew a new anchor (a player page)
//   fp.refresh()       repaints the count and the line (after a filter was set
//                      from code, as a language switch does)
//
// Done (and a tap on the funnel to fold it) closes the sections' own open
// panels first through their Done (.filter-apply-btn), so what was picked in
// them applies (Sources and Rules, the Game Log's Villains).

const _FUNNEL_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8.5V19l-4 2v-8.5L3 4z"/></svg>';

function createFilterPanel({ sections, onReset, inline = false }) {
  const row = document.createElement('div');
  row.className = 'fp-row';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'fp-btn';
  btn.title = t('Filters');
  btn.setAttribute('aria-label', t('Filters'));
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = `${_FUNNEL_SVG}<span class="badge"></span>`;
  const line = document.createElement('p');
  line.className = 'modal-hint fp-line hidden';
  const panel = document.createElement('div');
  panel.className = 'exclude-body fp-panel';
  panel.innerHTML = `<div class="fp-head"><span class="fp-lbl"></span><span class="fp-acts">
      <button class="btn btn-ghost btn-sm" type="button" data-fp="reset">${t('Reset')}</button>
      <button class="btn btn-primary btn-sm filter-apply-btn" type="button" data-fp="done">${t('Done')}</button>
    </span></div>`;
  sections.forEach((s, i) => {
    const sec = document.createElement('div');
    sec.className = 'fp-sec';
    if (i === 0) panel.querySelector('.fp-lbl').textContent = s.label || '';
    else if (s.label) sec.insertAdjacentHTML('beforeend', `<span class="fp-lbl">${_esc(s.label)}</span>`);
    s.el.remove();
    sec.appendChild(s.el);
    panel.appendChild(sec);
  });
  const badge = btn.querySelector('.badge');
  const reset = panel.querySelector('[data-fp="reset"]');

  const isOpen = () => panel.classList.contains('open');
  function refresh() {
    const words = sections.flatMap(s => s.active() || []);
    badge.textContent = words.length;
    badge.classList.toggle('visible', words.length > 0);
    btn.classList.toggle('on', words.length > 0);
    btn.classList.toggle('open', isOpen());
    // Inline: each section's words, or its `idle` ones when it's off.
    line.textContent = (inline ? sections.flatMap(s => { const w = s.active() || []; return w.length ? w : s.idle ? [s.idle] : []; }) : words).join(' | ');
    line.classList.toggle('hidden', !inline && (!words.length || isOpen()));
    reset.disabled = !words.length;
  }
  function setOpen(open) {
    if (!open) panel.querySelectorAll('.filter-char-panel.open .filter-apply-btn').forEach(b => b.click());
    panel.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    refresh();
  }
  btn.addEventListener('click', () => setOpen(!isOpen()));
  panel.addEventListener('click', e => {
    const a = e.target.closest('[data-fp]')?.dataset.fp;
    if (a === 'done') setOpen(false);
    else if (a === 'reset') { onReset(); refresh(); }
  });
  // A pick inside: repaint once the filter has taken it.
  for (const ev of ['click', 'change']) panel.addEventListener(ev, () => setTimeout(refresh, 0));

  // Beside boxes, the funnel is as tall as their first row (a player's two
  // rows of boxes: the first), whenever they change.
  let boxes = null;
  const fit = () => { btn.style.height = boxes?.firstElementChild ? `${boxes.firstElementChild.offsetHeight}px` : ''; };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;

  return {
    attach(anchor) {
      if (!anchor) return;
      // Inline: a row of its own above the anchor, the line on its left, the
      // panel under it.
      if (inline) {
        anchor.before(row);
        row.classList.add('fp-row-line');
        row.replaceChildren(line, btn);
        row.after(panel);
        refresh();
        return;
      }
      anchor.before(row);
      row.replaceChildren(anchor, btn);
      row.after(line, panel);
      ro?.disconnect();
      boxes = anchor.classList.contains('summary') ? anchor : null;
      if (boxes) ro?.observe(boxes);
      fit();
      refresh();
    },
    refresh,
  };
}

// What a page's table size and period filter (size-filter.js,
// period-filter.js), in words for the panel's line.
function fpSizeWords(size) {
  const v = size.value();
  if (v === 'all') return [];
  if (v !== 'solo') return [tn(v, '{n} player', '{n} players')];
  const l = size.level();
  return [l === 'all' ? t('Solo') : `${t('Solo')} ${soloLevelName(l)}`];
}
function fpPeriodWords(period) {
  const { year, month } = period.get();
  if (year == null) return [];
  return [month == null ? String(year) : new Date(year, month, 1).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' })];
}
// Sources and Rules (source-rules-filter.js).
function fpSrfWords(srf) {
  const v = srf.get();
  if (!v) return [];
  return [...v.sources.map(_srfSourceName), ...(v.tour ? [t('Tournaments')] : []), ...v.rules.map(_srfRulesName)];
}
