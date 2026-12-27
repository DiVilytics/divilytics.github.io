// ── GUIDED TOUR ───────────────────────────────────────────────────────────────
// A short tour of a page: one element at a time stays lit while the rest of
// the page dims, with a bubble next to it (its text, Back / Next, × to stop).
// The page builds its steps and any demo state; startTour only shows them.
//
//   startTour(steps, { id, onEnd })
//     steps: [{ el: selector, [selectors] (lit together) or () => element, text,
//     prep?: () => void, optional?: true }],
//     prep runs before its step is shown (a step whose element is missing or
//     hidden is skipped; `optional` says it may be, for the smoke tests); onEnd runs once, however the tour stops (Done, ×
//     or Esc; a tap on the dimmed page does nothing).
//
// id names the tour (new-game, organizers, table-game): once started, it's
// seen on this browser (localStorage, the beta and the release alike), and
// the ⓘ that open it (data-tour="id", or tourGlowClass(id) in built HTML) stop
// glowing (.tour-new, style.css). Seen means seen at its version (TOUR_VERSIONS,
// 1 if not listed): a tour whose steps change gets the next number, and its ⓘ
// glows again for whoever saw an older one.
//
// Keys: → / Enter next, ← back, Esc stops. Follows the page's scroll, size and
// text size; colors from the theme's tokens (style.css, .tour-*).

let _tour = null;   // { steps, i, onEnd, spot, bubble }

// A tour's version: raised by one when its steps change (a step added, gone or
// saying something new), so its ⓘ glows again. Not for a reworded typo.
const TOUR_VERSIONS = {
  home: IS_BETA ? 4 : 2, 'home-account': IS_BETA ? 3 : 2,   // 2026-12-15: Before you start in, the Tutorial out; the beta, 2026-12-27: its menu
  'new-game': 2,                // 2026-12-15: the game's QR code at the end
  villains: IS_BETA ? 3 : 2,    // 2026-12-16: the F.A.Q. on top; the beta, 2026-12-27: in the menu instead
  faq: IS_BETA ? 3 : 2,         // 2026-12-16: the F.A.Q. under the Villains (←); the beta, 2026-12-27: beside them
  organizers: 2,                // 2026-12-16: the tournaments' list first
  account: 3,                   // 2026-12-24: Online games; 2026-12-27: its new sections, on the beta avatar and nickname on Profile
  villain: IS_BETA ? 3 : 2,     // 2026-12-17: its realm; the beta, 2026-12-27: its strategies
  player: IS_BETA ? 3 : 2,             // 2026-12-16: achievements and tournaments in sheets; the beta, 2026-12-27: the pencil
};
const _tourVersion = id => TOUR_VERSIONS[id] || 1;
const _tourSeenKey = id => `divilytics_tour_seen_${id}`;
function tourSeen(id) {
  try { return (+localStorage.getItem(_tourSeenKey(id)) || 0) >= _tourVersion(id); } catch (_) { return true; }   // no storage: no glow
}
function markTourSeen(id) {
  try { localStorage.setItem(_tourSeenKey(id), String(_tourVersion(id))); } catch (_) {}
}
// ' tour-new' for a tour never started here (an ⓘ built in HTML), else ''.
const tourGlowClass = id => tourSeen(id) ? '' : ' tour-new';
function _tourGlow() {
  document.querySelectorAll('[data-tour]').forEach(el => el.classList.toggle('tour-new', !tourSeen(el.dataset.tour)));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _tourGlow, { once: true });
else _tourGlow();

function startTour(steps, { id, onEnd } = {}) {
  endTour(false);
  // A step with nothing to set up whose element isn't on the page (a button
  // only shown signed in) goes now, so the count (2 / 5) has no gaps.
  steps = steps.filter(st => st.prep || _tourShown(_tourEl(st)));
  if (id) {
    markTourSeen(id);
    _tourGlow();
    document.querySelectorAll('.tour-new').forEach(el => el.classList.remove('tour-new'));
  }
  const spot = document.createElement('div');
  spot.className = 'tour-spot';
  const bubble = document.createElement('div');
  bubble.className = 'tour-bubble';
  bubble.setAttribute('role', 'dialog');
  bubble.setAttribute('aria-live', 'polite');
  // The dimmed page takes the taps outside the bubble and ignores them: only ×
  // and Esc stop the tour (a stray tap shouldn't end it).
  const shade = document.createElement('div');
  shade.className = 'tour-shade';
  document.body.append(shade, spot, bubble);
  document.documentElement.classList.add('tour-on');
  // The page's layout can move without a scroll (a panel shown, an image
  // loaded): the lit box follows it too.
  const resize = new ResizeObserver(() => _tourPlace());
  resize.observe(document.body);
  _tour = { steps, i: -1, onEnd, spot, bubble, shade, resize };
  document.addEventListener('keydown', _tourKey, true);
  document.addEventListener('load', _tourPlace, true);   // an image above the step loaded: it moved
  for (const ev of ['transitionend', 'animationend']) document.addEventListener(ev, _tourSettled, true);   // a sheet slid in
  window.addEventListener('resize', _tourPlace);
  window.addEventListener('scroll', _tourPlace, true);
  _tourGo(1);
}

function endTour(callOnEnd = true) {
  if (!_tour) return;
  const { spot, bubble, shade, onEnd, resize } = _tour;
  _tourPutBack();
  _tour = null;
  resize.disconnect();
  spot.remove(); bubble.remove(); shade.remove();
  document.documentElement.classList.remove('tour-on', 'tour-menu');
  document.removeEventListener('keydown', _tourKey, true);
  document.removeEventListener('load', _tourPlace, true);
  for (const ev of ['transitionend', 'animationend']) document.removeEventListener(ev, _tourSettled, true);
  window.removeEventListener('resize', _tourPlace);
  window.removeEventListener('scroll', _tourPlace, true);
  if (callOnEnd) onEnd?.();
}

const _tourEls = step => (typeof step.el === 'function' ? [].concat(step.el()) : [].concat(step.el).map(sel => document.querySelector(sel))).filter(Boolean);
const _tourEl = step => _tourEls(step)[0];
const _tourShown = el => !!el && el.getClientRects().length > 0 && !el.closest('.hidden');

function _tourPutBack() {
  if (_tour.moved) _tour.moved.style.translate = '';
  _tour.moved = null;
}

// The next (or previous) step whose element is on the page.
function _tourGo(dir) {
  const t0 = _tour;
  _tourPutBack();
  let i = t0.i;
  for (;;) {
    i += dir;
    if (i < 0) return;
    if (i >= t0.steps.length) return endTour();
    t0.steps[i].prep?.();
    if (_tourShown(_tourEl(t0.steps[i]))) break;
  }
  t0.i = i;
  _tourRender();
}

function _tourRender() {
  const { steps, i, bubble } = _tour;
  const last = i === steps.length - 1;
  bubble.innerHTML = `
    <button class="tour-close" type="button" title="${_esc(t('Close'))}" aria-label="${_esc(t('Close'))}">×</button>
    <p class="tour-text">${steps[i].text}</p>
    <div class="tour-actions">
      <span class="tour-count">${i + 1} / ${steps.length}</span>
      ${i > 0 ? `<button class="btn btn-ghost btn-sm tour-back" type="button">${t('Back')}</button>` : ''}
      <button class="btn btn-primary btn-sm tour-next" type="button">${last ? t('Done') : t('Next')}</button>
    </div>`;
  bubble.querySelector('.tour-close').onclick = () => endTour();
  bubble.querySelector('.tour-back')?.addEventListener('click', () => _tourGo(-1));
  bubble.querySelector('.tour-next').onclick = () => _tourGo(1);
  const el = _tourEl(steps[i]);
  // The beta's menu floats over the page: out of the way, but for its own steps.
  document.documentElement.classList.toggle('tour-menu', !!el.closest('#menu'));
  const show = () => {
    if (!_tour || _tour.i !== i) return;
    const spot = _tour.spot, waited = spot.style.visibility === 'hidden';
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    _tourMakeRoom();
    if (waited) spot.style.transition = 'none';   // it appears in place, not sliding from the step before
    _tourPlace();
    if (waited) { void spot.offsetWidth; spot.style.transition = ''; }
    spot.style.visibility = _tour.bubble.style.visibility = '';
    bubble.querySelector('.tour-next').focus({ preventScroll: true });
  };
  // The step's element still moving (a sheet sliding in): the lit box and the
  // bubble wait for it, so they don't jump once it lands.
  const moving = document.getAnimations().filter(a => a.playState === 'running' && a.effect?.target instanceof Element
    && a.effect.target !== _tour.spot && !a.effect.target.closest('.tour-bubble') && a.effect.target.contains(el));
  if (moving.length) {
    _tour.spot.style.visibility = _tour.bubble.style.visibility = 'hidden';
    // At most 600 ms: an animation that never ends (a tab in the background) doesn't hide the step.
    Promise.race([Promise.all(moving.map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 600))]).then(show);
  } else {
    show();
    requestAnimationFrame(show);   // once the step's layout has settled
  }
}

// The step's box in the window: with several elements, around all of them.
function _tourRect() {
  const rs = _tourEls(_tour.steps[_tour.i]).filter(_tourShown).map(e => e.getBoundingClientRect());
  if (!rs.length) return null;
  const r = { left: Math.min(...rs.map(x => x.left)), top: Math.min(...rs.map(x => x.top)), right: Math.max(...rs.map(x => x.right)), bottom: Math.max(...rs.map(x => x.bottom)) };
  r.width = r.right - r.left; r.height = r.bottom - r.top;
  return r;
}
const _TOUR_PAD = 6, _TOUR_GAP = 10, _TOUR_EDGE = 8;   // around the lit box, to the bubble, to the window's edge

// In the middle of the window the element may leave no room for the bubble
// above or below it, though both would fit: the page scrolls it to the top, or
// (at the page's end) to the bottom. What doesn't scroll with the page (a
// sheet, Tap to continue) is moved up itself, until the next step.
function _tourMakeRoom() {
  const vh = window.innerHeight, need = _tour.bubble.offsetHeight + _TOUR_PAD + _TOUR_GAP + _TOUR_EDGE, edge = _TOUR_PAD + _TOUR_EDGE;
  const fits = r => !r || vh - r.bottom >= need || r.top >= need;
  let r = _tourRect();
  if (fits(r) || r.height + need + edge > vh) return;
  const fixed = _tourEl(_tour.steps[_tour.i]).closest('.sheet, .tap-resume-card');
  if (fixed) {
    fixed.style.translate = `0 ${Math.round(vh - need - r.bottom)}px`;
    _tour.moved = fixed;
    return;
  }
  window.scrollBy({ top: r.top - edge, behavior: 'instant' });
  r = _tourRect();
  if (!fits(r)) window.scrollBy({ top: r.bottom - (vh - edge), behavior: 'instant' });
}

// The lit box around the element, and the bubble under it (above it when
// there's no room below), kept inside the window.
function _tourPlace() {
  const r = _tour && _tourRect();
  if (!r) return;
  const pad = _TOUR_PAD, gap = _TOUR_GAP;
  Object.assign(_tour.spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
  const b = _tour.bubble, bw = b.offsetWidth, bh = b.offsetHeight;
  const vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const below = r.bottom + pad + gap, above = r.top - pad - gap - bh;
  // Room on neither side: over the element's end farther from the window's middle.
  const top = below + bh <= vh - 8 ? below : above >= 8 ? above : r.top > vh - r.bottom ? 8 : Math.min(below, vh - bh - 8);
  const left = Math.max(8, Math.min(r.left + r.width / 2 - bw / 2, vw - bw - 8));
  Object.assign(b.style, { left: `${left}px`, top: `${Math.max(8, top)}px` });
}

// The page's own movement ended (not the lit box's): place it again.
function _tourSettled(e) {
  if (_tour && !e.target.closest?.('.tour-spot, .tour-bubble')) _tourPlace();
}

function _tourKey(e) {
  if (!_tour) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTour(); }
  else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !e.target.closest('.tour-back, .tour-close'))) { e.preventDefault(); e.stopPropagation(); _tourGo(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); _tourGo(-1); }
}
