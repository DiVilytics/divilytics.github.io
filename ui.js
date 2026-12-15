// Theme (light/dark/auto, favicon + address-bar color) lives in theme.js,
// loaded before this file.

// ── CHARACTER HELPERS ─────────────────────────────────────────────────────────

function charImgSrc(name) {
  return `asset/characters/${name.replace(/ /g, '_')}.webp`;
}

function charImgHTML(name) {
  return `<img class="char-portrait" src="${charImgSrc(name)}" onerror="this.src='asset/players/default.svg'" alt="">`;
}

// A villain's Villain Mover (asset/movers), cut out of one photo of them all, so
// their sizes compare: the game in progress shows them at a common scale, as
// they stand on the table. A villain without one shows nothing.
function moverImgSrc(name) {
  return `asset/movers/${name.replace(/ /g, '_')}.png`;
}

function moverImgHTML(name, cls = '') {
  return `<img class="mover${cls ? ` ${cls}` : ''}" src="${moverImgSrc(name)}" alt="${_esc(villainName(name))}" title="${_esc(villainName(name))}" onerror="this.remove()">`;
}

// A villain's identity, the same on its page and its F.A.Q. topic: the
// portrait (bigger, tap to zoom) beside three lines, its name (`nameHref`: a
// link to its page), its box (to the box's villains, with its year) and
// Pace: ● (to the villains of that pace); its mover on the right. `c` a
// character ({ name, box, pace }), `boxInfo` loadBoxInfo()'s.
function villainIdentityHTML(c, boxInfo = {}, { nameHref = null } = {}) {
  const name = villainNameInline(c.name);
  const year = c.box && boxInfo[c.box]?.year;
  const box  = c.box
    ? `<a class="pf-since pf-since-link" href="villains.html?box=${boxAnchorId(c.box)}" title="${_esc(t('View {box} villains', { box: c.box }))}">${_esc(c.box)}${year ? ` <span class="cs-box-year">(${year})</span>` : ''}</a>`
    : '<span class="pf-since">&nbsp;</span>';
  const dot  = c.pace
    ? `<a class="pace-dot ${c.pace}" href="villains.html?pace=${c.pace}" title="${_esc(t('View {pace} pace villains', { pace: t(c.pace[0].toUpperCase() + c.pace.slice(1)) }))}"></a>`
    : `<a class="pace-dot gray" href="villains.html?pace=gray" title="${t('Pace not yet set')}"></a>`;
  return `<div class="pf-identity identity-lg">`
    + `<img class="char-portrait identity-portrait zoomable" src="${_esc(charImgSrc(c.name))}" alt="" onerror="this.src='asset/players/default.svg'" onclick="showAvatarLightbox(this.src, 'asset/players/default.svg')">`
    + `<span class="pf-name-block">${nameHref ? `<a class="pf-nick pf-since-link" href="${_esc(nameHref)}">${name}</a>` : `<span class="pf-nick">${name}</span>`}${box}`
    + `<span class="pf-since cs-pace">${t('Pace')}: ${dot}</span></span>`
    + `${moverImgHTML(c.name, 'cs-mover')}</div>`;
}

// Avatar helpers (resolveAvatar, the builder recipe model, avatarHTML,
// playerAvatarHTML and the lightbox) live in avatar.js.

// ── CHARACTER GRIDS ───────────────────────────────────────────────────────────

// `boxInfo` (loadBoxInfo(), db.js) is optional: when given, box groups are
// ordered by its `order` field (matching the box-completion achievement tiles
// in achievements.js/account.js); when omitted, groups fall back to whatever
// order `chars` arrived in (i.e. `sort_order`), same as before this existed.
//
// `includeExtra`, when true, also lists a character under each of its
// `extraBoxes` (loadCharacters() decorates every character with this from
// character-extra-boxes.json: a reprint into another box with identical
// rules, not a [TAG] rework). Defaults to false so existing callers (the
// draw-pool grid, the new-game character picker, achievements' box
// completion) keep counting a character toward its one primary box only;
// opt in per-caller where showing every box a character appears in makes
// sense (the villains.html roster).
function groupByBox(chars, boxInfo, includeExtra = false) {
  const map = {};
  for (const c of chars) {
    if (!map[c.box]) map[c.box] = [];
    map[c.box].push(c);
    if (!includeExtra) continue;
    for (const box of c.extraBoxes || []) {
      if (!map[box]) map[box] = [];
      map[box].push(c);
    }
  }
  if (!boxInfo) return map;
  const sorted = {};
  for (const box of Object.keys(map).sort((a, b) =>
    (boxInfo[a]?.order ?? 999) - (boxInfo[b]?.order ?? 999) || a.localeCompare(b))) {
    sorted[box] = map[box];
  }
  return sorted;
}

// Villains in groups, the same wherever they're listed (the menus, the
// Villains roster, the F.A.Q.'s), by `order`: 'box' (the boxes' order, its
// year), 'pace' (green, yellow, orange, red, then gray: those without one; by
// name in each) or 'az' (one group with no name, by name, in the current
// language). Each group: { id (an anchor), label (text, for a menu), header
// (HTML, for a roster), chars }; no empty ones.
const MENU_PACES = [['green', '🟢', 'Green'], ['yellow', '🟡', 'Yellow'], ['orange', '🟠', 'Orange'], ['red', '🔴', 'Red']];
const byVillainName = cs => cs.slice().sort((a, b) => villainName(a.name).localeCompare(villainName(b.name), LOCALE));
function villainGroups(chars, boxInfo = {}, order = 'box') {
  if (order === 'az') return [{ id: 'az', label: '', header: '', chars: byVillainName(chars) }];
  if (order === 'pace') {
    return [...MENU_PACES, ['gray', '⚪', 'Gray']].map(([id, dot, name]) => ({
      id: `pace-${id}`, label: `${dot} ${t(name)}`, header: `<span class="pace-dot ${id}"></span>${t(name)}`,
      chars: byVillainName(chars.filter(c => id === 'gray' ? !MENU_PACES.some(([p]) => p === c.pace) : c.pace === id)),
    })).filter(g => g.chars.length);
  }
  return Object.entries(groupByBox(chars, boxInfo)).map(([box, cs]) => {
    const year = boxInfo[box]?.year;
    return { id: boxAnchorId(box), label: box, header: `${_esc(box)}${year ? ` <span class="cs-box-year">(${year})</span>` : ''}`, chars: cs };
  });
}

// Villain portraits in their groups (villainGroups), each a link (href(c)),
// `sub(c)` an optional line under the name: the Villains roster, the F.A.Q.'s.
function villainRosterHTML(groups, href, sub = null) {
  return groups.map(g => `
    <div class="char-roster-group" id="${g.id}">
      ${g.header ? `<div class="char-roster-group-name">${g.header}</div>` : ''}
      <div class="char-roster">${g.chars.map(c => `
        <a class="char-roster-item" href="${_esc(href(c))}">
          <img class="char-roster-portrait" src="${_esc(charImgSrc(c.name))}" alt="" onerror="this.src='asset/players/default.svg'">
          <div class="char-roster-name">${villainNameInline(c.name)}</div>${sub ? `
          <div class="faq-roster-sub">${sub(c)}</div>` : ''}
        </a>`).join('')}</div>
    </div>`).join('');
}

// A villain menu's options, in the groups of `order` (villainGroups).
function charSelectHTML(chars, selected = '', boxInfo, order = 'box') {
  const option = c => `<option value="${c.name}"${c.name === selected ? ' selected' : ''}>${_esc(villainName(c.name))}</option>`;
  let html = `<option value="">${t('Pick villain')}</option>`;
  for (const g of villainGroups(chars, boxInfo, order)) {
    html += g.label ? `<optgroup label="${_esc(g.label)}">${g.chars.map(option).join('')}</optgroup>` : g.chars.map(option).join('');
  }
  return html;
}

// The villain menus' order of one place (New Game, Edit draw, the F.A.Q.):
// 'box', 'pace' or 'az', remembered on this browser; menuOrderSegHTML draws
// its Box | Pace | A-Z switch, fn(order) the page's handler.
const MENU_ORDERS = ['box', 'pace', 'az'];
const menuOrder = place => { try { const o = localStorage.getItem(`divilytics_menu_order_${place}`); return MENU_ORDERS.includes(o) ? o : 'box'; } catch (_) { return 'box'; } };
function setMenuOrder(place, order) { try { localStorage.setItem(`divilytics_menu_order_${place}`, order); } catch (_) {} }
// 📦 by box, 🚦 by pace (its green-to-red colors), 🔤 by name (not a group:
// all in one list); the words in the tooltip. Also the Villains page's roster
// (villains.js).
const menuOrderOpts = () => [['box', '📦', 'Box'], ['pace', '🚦', 'Pace'], ['az', '🔤', 'A-Z']].map(([id, label, name]) => ({ id, label, title: t(name) }));
function menuOrderSegHTML(place, fn) {
  return `<div class="menu-order"><span class="menu-order-label">${t('Groups:')}</span>${segHTML(menuOrderOpts(), menuOrder(place), id => `${fn}('${id}')`, { sm: true })}</div>`;
}

// ── SWITCHES ──
// A switch (.seg): a button per option, the picked one on, built the same way
// everywhere. opts: [{ id, label (HTML, escaped already), title?, cls?,
// disabled? }]; on: the id picked; pick: id → the button's onclick code
// (id => `setMode('${id}')`). Each button carries data-id, for a page that
// flips the picked one without drawing the switch again.
// segButtonsHTML: the buttons only, for a .seg already in the page.
// segHTML: inside a .seg. `sm`: the small size (--h-chip, beside text: Groups,
// difficulty, a rule's options); otherwise a box's (--h-ctl). `cls`, `attrs`:
// more classes and attributes on the .seg.
function segButtonsHTML(opts, on, pick) {
  return opts.map(o => `<button class="seg-btn${o.cls ? ' ' + o.cls : ''}${o.id === on ? ' on' : ''}" type="button" data-id="${_esc(o.id)}" aria-pressed="${o.id === on}"` +
    `${o.title ? ` title="${_esc(o.title)}" aria-label="${_esc(o.title)}"` : ''} onclick="${_esc(pick(o.id))}"${o.disabled ? ' disabled' : ''}>${o.label}</button>`).join('');
}
function segHTML(opts, on, pick, { sm = false, cls = '', attrs = '' } = {}) {
  return `<div class="seg${sm ? ' seg-sm' : ''}${cls ? ' ' + cls : ''}"${attrs ? ' ' + attrs : ''}>${segButtonsHTML(opts, on, pick)}</div>`;
}

// Shared pill-grid builder. Pass `activeClass` to control which CSS class
// represents membership in `set` ("on" for filter selection, "excluded" for
// the new-game character filter). The `onToggle(name, nowActive)` callback
// fires after the set + DOM are updated.
//
// `includeExtra` (see groupByBox) lists a reprinted character under every box
// it appears in, one pill per box. Those pills toggle INDEPENDENTLY, not in
// sync: turning the character off in one box (or via that box's header)
// shouldn't pull it out of a box you're still including it from (e.g. owning
// both "Wicked to the Core" and "Darkness Brewing" should let you drop
// Darkness Brewing from today's pool without also losing Evil Queen, since
// she's still available via the other box). `set` only gains the name once
// every one of its pills is off, and loses it again the moment any single
// copy is switched back on.
function buildCharPillGrid(container, chars, set, { activeClass = 'on', onToggle, boxInfo, includeExtra = false } = {}) {
  const byBox = groupByBox(chars, boxInfo, includeExtra);
  container.innerHTML = '';

  // The pill's own class is the source of truth for "is this active": some
  // callers (new-game) reassign their backing set on every recompute, so a
  // captured set reference can go stale, the DOM class never does. We still
  // mutate `set` and fire `onToggle` so the caller's real state stays in sync.
  const pillsByName = new Map();   // name -> every pill button rendered for it (1, or more if reprinted)
  const isActive = btn => btn.classList.contains(activeClass);
  const applyPill = (btn, active) => {
    btn.classList.toggle(activeClass, active);
    const name  = btn.dataset.name;
    const pills = pillsByName.get(name);
    const allOn = pills.every(isActive);
    const wasIn = set.has(name);
    if (allOn === wasIn) return;
    if (allOn) set.add(name); else set.delete(name);
    onToggle?.(name, allOn);
  };

  for (const [box, cs] of Object.entries(byBox)) {
    const group = document.createElement('div');
    group.className = 'box-group';
    group.innerHTML = `<button type="button" class="box-name" title="${_esc(t('Toggle all {box} villains', { box }))}">${_esc(box)}</button><div class="box-pills"></div>`;
    container.appendChild(group);
    const pillsEl = group.querySelector('.box-pills');

    const boxBtns = [];
    for (const c of cs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'char-pill' + (set.has(c.name) ? ` ${activeClass}` : '');
      btn.innerHTML = charImgHTML(c.name) + villainNameInline(c.name);
      btn.dataset.name = c.name;
      btn.dataset.box  = box;   // which box THIS pill represents, for per-box ownership checks (pace-filter.js)
      btn.onclick = () => applyPill(btn, !isActive(btn));
      if (!pillsByName.has(c.name)) pillsByName.set(c.name, []);
      pillsByName.get(c.name).push(btn);
      boxBtns.push(btn);
      pillsEl.appendChild(btn);
    }

    // Box header toggles every character in this box at once: if all are
    // already active, clear them; otherwise activate them all. Only touches
    // this box's own pills; a reprinted character's pill in another box
    // (and the pool membership rule above) decides independently.
    group.querySelector('.box-name').onclick = () => {
      const allOn = boxBtns.every(isActive);
      boxBtns.forEach(btn => applyPill(btn, !allOn));
    };
  }
}

function buildExcludeGrid(container, chars, excludedSet, onChange, boxInfo) {
  buildCharPillGrid(container, chars, excludedSet, { activeClass: 'excluded', onToggle: onChange, boxInfo, includeExtra: true });
}

// ── FORMATTING ────────────────────────────────────────────────────────────────

// A game can have no date (historical imports): show that instead of 1970.
function fmtDateTime(iso) {
  if (!iso) return t('Date unknown');
  const d = new Date(iso);
  return (
    d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }) +
    ', ' +
    d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })
  );
}

// A game whose day is known but not its time (games.time_unknown: New Game's
// Unknown time, an upload's YYYY-MM-DD, the date-only imports): its played_at is
// that day at 00:00 UTC, so the date is shown alone and read in UTC (local
// time would move it to the day before west of UTC). The source too, for a
// query that doesn't fetch the column.
const DATE_ONLY_SOURCES = new Set(['villainous-italia', 'competitive-1v1', 'wicked-league']);
function isDateOnly(g) { return !!g && (g.time_unknown === true || DATE_ONLY_SOURCES.has(g.source)); }

// ── A GAME'S DATE FIELD ──────────────────────────────────────────────────────
// New Game's and Edit details' Date & time: one field, and a link beside its
// label that steps through three: the date and time (the current ones to start)
// → Unknown time (the day alone: the same field as a date) → Unknown date (empty) →
// Today (the current date and time again). dateFieldValue reads it for saving.
function _localDateTimeValue(d = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
// 'full' (date and time), 'day' (the day alone) or 'none'.
function dateFieldMode(el) { return !el.value ? 'none' : el.type === 'date' ? 'day' : 'full'; }
// The field set to a mode; value: its 'YYYY-MM-DDTHH:MM' (full) or 'YYYY-MM-DD' (day).
// No date: the field empty and off (gray, not tappable), until a date is set.
// Date fields show no calendar icon (style.css): a click on one opens the
// system picker instead.
document.addEventListener('click', e => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || !['date', 'datetime-local'].includes(el.type) || el.disabled) return;
  try { el.showPicker(); } catch (_) {}
});

function setDateField(el, mode, value = '') {
  el.type  = mode === 'day' ? 'date' : 'datetime-local';
  el.value = mode === 'none' ? '' : value;
  el.disabled = mode === 'none';
}
function setDateFieldNow(el) { setDateField(el, 'full', _localDateTimeValue()); }
// The link's next step, then its label (the step after that).
function cycleDateField(el) {
  const mode = dateFieldMode(el);
  if (mode === 'full')     setDateField(el, 'day', el.value.slice(0, 10));
  else if (mode === 'day') setDateField(el, 'none');
  else                     setDateFieldNow(el);
}
function dateFieldLinkLabel(el) {
  return { full: t('Unknown time'), day: t('Unknown date'), none: t('Set date') }[dateFieldMode(el)];   // Set date: today, now, to change
}
// New Game's switch: Set date ('full': the date and time), No time ('day':
// the day alone) or No date ('none'). Switching keeps what it can: the day
// (at the current time), or today when there was no date.
function setDateFieldMode(el, mode) {
  const cur = dateFieldMode(el), now = _localDateTimeValue();
  if (mode === cur) return;
  if (mode === 'none') setDateField(el, 'none');
  else if (mode === 'day') setDateField(el, 'day', (el.value || now).slice(0, 10));
  else setDateField(el, 'full', cur === 'day' ? `${el.value}T${now.slice(11)}` : now);
}
// A saved game's date into the field.
function fillDateField(el, g) {
  if (!g?.played_at) setDateField(el, 'none');
  else if (isDateOnly(g)) setDateField(el, 'day', g.played_at.slice(0, 10));
  else setDateField(el, 'full', _localDateTimeValue(new Date(g.played_at)));
}
// The browser's time zone (Europe/Rome), saved with a dated game
// (games.time_zone) so Charts reads it at the local time where it was played;
// null when the browser doesn't say.
function browserTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (_) { return null; }
}

// What to save: { played_at, time_unknown, time_zone }, or { error } for a date
// in the future. A day alone is that day at 00:00 UTC.
function dateFieldValue(el) {
  const mode = dateFieldMode(el);
  if (mode === 'none') return { played_at: null, time_unknown: false, time_zone: null };
  if (mode === 'day') {
    if (el.value > _localDateTimeValue().slice(0, 10)) return { error: t('Date cannot be in the future.') };
    return { played_at: `${el.value}T00:00:00.000Z`, time_unknown: true, time_zone: browserTimeZone() };
  }
  const d = new Date(el.value);
  if (d > new Date()) return { error: t('Date cannot be in the future.') };
  return { played_at: d.toISOString(), time_unknown: false, time_zone: browserTimeZone() };
}

// A game's date as cards show it: date and time, the date alone for sources
// without times, or "Date unknown".
function fmtGameDate(g) {
  if (!g.played_at) return t('Date unknown');
  if (isDateOnly(g)) {
    return new Date(g.played_at).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  return fmtDateTime(g.played_at);
}

function fmtDuration(min) {
  if (!min) return null;
  if (min < 60) return min + 'm';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

// A calendar day ('2026-10-07') in words: "October 7, 2026" / "7 ottobre 2026".
function fmtDayLong(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
}

function fmtDateShort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function avg(arr) {
  const valid = arr.filter(x => x != null);
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

// ── DOM HELPERS ───────────────────────────────────────────────────────────────

function _resolveEl(target) {
  return typeof target === 'string' ? document.getElementById(target) : target;
}

// Toggle the .hidden utility class. Call as setVisible(id, true|false).
function setVisible(target, visible) {
  const el = _resolveEl(target);
  if (!el) return;
  el.classList.toggle('hidden', !visible);
}

// Show an error banner (.err element), everywhere the same way: the shake
// animation always re-plays so repeated submits with the same error are still
// noticeable, and a banner out of sight (off screen, under the top bar, or
// scrolled away inside a pop-up) is scrolled into view; one already in view
// stays put.
function showError(target, msg) {
  const el = _resolveEl(target);
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  // Restart the animation by toggling the trigger class through one reflow.
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
  // A jump, not a smooth scroll: the banner appearing shifts the page, and the
  // browser's scroll anchoring can stop a smooth scroll halfway.
  if (!_isInView(el)) el.scrollIntoView({ block: 'center' });
  _clearOnEdit(el);
}

// A banner goes at the next edit around it (typing, a pick, a tap on a
// control in its pop-up, form or section), so a mistake fixed doesn't keep its
// message. Caught before the control's own handler: a Save that fails again
// shows the error again.
function _clearOnEdit(el) {
  if (el._offEdit) return;
  const scope = el.closest('.sheet') || el.parentElement;
  if (!scope) return;
  const evs = ['input', 'change', 'click'];
  const clear = e => {
    if (e.type === 'click' && !e.target.closest('button, select, input, label, a, [onclick]')) return;
    clearError(el);
  };
  el._offEdit = () => { evs.forEach(ev => scope.removeEventListener(ev, clear, true)); el._offEdit = null; };
  // Armed after the tap that showed it has finished.
  setTimeout(() => { if (el._offEdit) evs.forEach(ev => scope.addEventListener(ev, clear, true)); });
}

// Whole in sight: inside the window below the sticky top bar, and inside every
// scrolling box around it (a pop-up's body).
function _isInView(el) {
  const r = el.getBoundingClientRect();
  let top = Math.max(0, document.querySelector('nav')?.getBoundingClientRect().bottom || 0);
  let bottom = window.innerHeight;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (!/(auto|scroll)/.test(getComputedStyle(p).overflowY)) continue;
    const pr = p.getBoundingClientRect();
    top = Math.max(top, pr.top);
    bottom = Math.min(bottom, pr.bottom);
  }
  return r.top >= top && r.bottom <= bottom;
}

function clearError(target) {
  const el = _resolveEl(target);
  el?.classList.remove('show');
  el?._offEdit?.();
}

// An empty page, or one that went wrong: the card with an icon, a title, a line
// of text and an optional action (a button's HTML). One icon per meaning,
// everywhere: ⚔️ no games yet, 🔍 nothing found, 👤 players and nicknames,
// 🔑 sign in, ⚠️ something went wrong. Title and text come translated, and
// escaped where they hold what someone typed.
function emptyStateHTML(icon, title, text = '', action = '') {
  return `<div class="empty"><div class="empty-icon">${icon}</div><h3>${title}</h3>${text ? `<p>${text}</p>` : ''}${action}</div>`;
}

// What couldn't load: ⚠️, its title and to try again. The error itself goes to
// the console (it means nothing to players).
function loadErrorHTML(title, error) {
  if (error) console.warn(title, error);
  return emptyStateHTML('⚠️', title, t('Try reloading the page.'));
}

// ── OVERLAYS ──────────────────────────────────────────────────────────────────

// ── SEPARATED ROWS ────────────────────────────────────────────────────────────

// Lays `items` out in `host` as lines of "a | b | c", never letting a "|" end or
// start a line: if they don't all fit in `maxW` (default: the host's width),
// the list is halved, recursively, until each part fits on its own line.
// Items are HTML strings or elements; elements are moved, not copied, so their
// event listeners survive. Returns false (markup untouched) when the host has
// no width yet, e.g. while hidden. Used by the New Game legend and the game
// cards' details line.
function layoutSeparatedRows(host, items, maxW = host.getBoundingClientRect().width) {
  if (!maxW || !items.length) return false;
  const html = it => typeof it === 'string' ? it : it.outerHTML;
  // Measure inside the host itself (out of the flow), with the same markup as a
  // real row, so the font, emoji and spacing are exactly the ones shown: a probe
  // elsewhere in the page can come out narrower on some browsers (Safari), and
  // the browser then wraps the "fitting" row by itself, unevenly (3 + 1).
  const meas = document.createElement('span');
  meas.className = 'sep-row';
  meas.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;left:0;top:0;';
  host.appendChild(meas);
  const rowHTML = arr => arr.map(it => `<span class="sep-item">${html(it)}</span>`).join('<span class="sep-sep"> | </span>');
  // Sub-pixel widths, with 1px to spare: rounded ones can call a row that's a
  // fraction too wide a fit.
  const fits = arr => { meas.innerHTML = rowHTML(arr); return meas.getBoundingClientRect().width + 1 <= maxW; };
  const split = arr => {
    if (arr.length <= 1 || fits(arr)) return [arr];
    const mid = Math.ceil(arr.length / 2);
    return [...split(arr.slice(0, mid)), ...split(arr.slice(mid))];
  };
  const rows = split(items);
  meas.remove();

  host.textContent = '';
  for (const r of rows) {
    const row = document.createElement('span');
    row.className = 'sep-row';
    r.forEach((it, i) => {
      if (i) row.insertAdjacentHTML('beforeend', '<span class="sep-sep"> | </span>');
      const item = document.createElement('span');
      item.className = 'sep-item';
      if (typeof it === 'string') item.innerHTML = it; else item.appendChild(it);
      row.appendChild(item);
    });
    host.appendChild(row);
  }
  return true;
}

// ── BACK LINKS ────────────────────────────────────────────────────────────────
// A page's ← link names where it goes. Back to the page you came from when
// that page lists this one (`from`: its file names; null, any page of ours),
// with the browser's back, so its scroll and filters come back; otherwise up
// to the page's `parent` ({ href, label }): opened from a QR code, another
// site, or a page of its own (a villain's guide), never round in a loop.

// The name a page of ours goes by in a back link; null for one with none (a form).
function _pageName(url) {
  const p = url.searchParams;
  switch (url.pathname.split('/').pop() || 'index.html') {
    case 'index.html':       return t('Home');
    case 'new-game.html':    return t('New Game');
    case 'game-log.html':    return t('Game Log');
    case 'leaderboard.html': return t('Leaderboard');
    case 'charts.html':      return t('Charts');
    case 'villains.html':    return p.get('vil') ? villainName(p.get('vil')) : t('Villains');
    case 'players.html':     return p.get('nick') || getCurrentProfile()?.nickname || t('Player');
    case 'claim.html':       return t('Game');
    case 'faq.html':         return 'F.A.Q.';
    case 'tournaments.html': return p.get('t') ? t('Tournament') : p.has('new') ? null : t('Tournaments');
    default:                 return null;
  }
}

// Where the link goes: { href, label, back } (back: the browser's back).
function backLinkTarget({ parent, from = null }) {
  let ref = null;
  try { if (document.referrer) ref = new URL(document.referrer); } catch (_) {}
  const dir  = u => u.pathname.replace(/[^/]*$/, '');   // the release and the beta apart
  const file = u => u.pathname.split('/').pop() || 'index.html';
  if (ref && ref.origin === location.origin && dir(ref) === dir(location) && history.length > 1
      && (file(ref) !== file(location) || ref.search !== location.search)) {
    // The parent itself (the same query): its own name.
    const up = new URL(parent.href, location.href);
    if (file(ref) === file(up) && ref.search === up.search) return { href: ref.href, label: parent.label, back: true };
    const name = !from || from.includes(file(ref)) ? _pageName(ref) : null;
    if (name) return { href: ref.href, label: name, back: true };
  }
  return { href: parent.href, label: parent.label, back: false };
}

// Points a page's ← link (an element, or its id) where it goes, and shows it.
function setBackLink(target, opts) {
  const el = _resolveEl(target);
  if (!el) return;
  const { href, label, back } = backLinkTarget(opts);
  el.href = href;
  el.textContent = `← ${label}`;
  el.onclick = back ? e => { e.preventDefault(); history.back(); } : null;
  setVisible(el, true);
}

// The same link as HTML, for a page drawn as a string (the F.A.Q.).
function backLinkHTML(opts) {
  const { href, label, back } = backLinkTarget(opts);
  return `<a class="back-link" href="${_esc(href)}"${back ? ' onclick="history.back(); return false;"' : ''}>← ${_esc(label)}</a>`;
}

// ── BUTTON LINES ──────────────────────────────────────────────────────────────
// A row of buttons sharing its width (New Game's Random order + Draw and
// Discard + Start + Save, a tournament game's Discard + Pause + Save) is either
// all on one line or all on two: when any label doesn't fit on one line, every
// button in the row breaks its label in two, at the space nearest the middle.
// Re-run on resize (screen or Text size) and whenever a label changes
// (_setBtnLabel).
let _lineRows = [];

function _splitLabel(label) {
  const words = label.split(' ');
  if (words.length < 2) return _esc(label);
  let best = 1, bestLen = Infinity;
  for (let i = 1; i < words.length; i++) {
    const len = Math.max(words.slice(0, i).join(' ').length, words.slice(i).join(' ').length);
    if (len < bestLen) { best = i; bestLen = len; }
  }
  return `${_esc(words.slice(0, best).join(' '))}<br>${_esc(words.slice(best).join(' '))}`;
}

// The label a button shows: the one we last wrote, unless other code has since
// set its text directly (e.g. Start game → Resume game).
function _btnLabel(b) {
  return b.innerHTML === b.dataset.html ? b.dataset.label : b.textContent.trim();
}

function _setBtnLabel(b, label) {
  if (_btnLabel(b) === label) return;
  b.textContent = label;
  _balanceButtonLines();
}

function _balanceButtonLines() {
  // Not before DOMContentLoaded: the static labels are only translated then
  // (applyI18n), and splitting them first would hide them from the dictionary.
  if (document.readyState === 'loading') return;
  for (const sel of _lineRows) {
    const row = document.querySelector(sel);
    if (!row || !row.offsetParent) continue;   // hidden (live game): next time
    const btns = [...row.querySelectorAll('.btn')].filter(b => b.offsetParent);
    const labels = btns.map(_btnLabel);
    btns.forEach((b, i) => { b.textContent = labels[i]; });
    const two = btns.some(b => b.scrollWidth > b.clientWidth + 1);
    btns.forEach((b, i) => {
      if (two) b.innerHTML = _splitLabel(labels[i]);
      b.dataset.label = labels[i];
      b.dataset.html  = b.innerHTML;
    });
  }
}

function _initButtonLines(rows) {
  _lineRows = rows;
  const run = () => _balanceButtonLines();
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(run);
    rows.forEach(sel => { const el = document.querySelector(sel); if (el) ro.observe(el); });
  }
  window.addEventListener('resize', run);   // the Text size setting fires one too
  document.fonts?.ready.then(run);
  run();
}

// ── DRAG TO CLOSE ─────────────────────────────────────────────────────────────
// Every bottom sheet can be dragged down by its handle or header: let go far
// enough down (or flick it) and it closes the same way its × does, running that
// sheet's own close logic. A sheet with no × (the required "Choose your
// nickname") snaps back, unless its overlay provides `_dragClose()` returning
// true once it has closed.
const SHEET_DRAG_CLOSE_PX = 90;    // or a third of the sheet, whichever is smaller
const SHEET_FLICK_PX_MS   = 0.6;   // a fast downward flick closes too

function _closeSheetByDrag(overlay) {
  const x = overlay.querySelector('.sheet-close');
  if (x) { x.click(); return true; }
  return typeof overlay._dragClose === 'function' && overlay._dragClose() === true;
}

document.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  const grip = e.target.closest('.sheet-handle, .sheet-header');
  if (!grip || e.target.closest('button, a, input, select, textarea')) return;
  const sheet   = grip.closest('.sheet');
  const overlay = sheet?.closest('.overlay');
  if (!overlay || !overlay.classList.contains('open') || overlay.classList.contains('no-drag')) return;

  const startY = e.clientY, startT = performance.now();
  let dy = 0, lastY = startY, lastT = startT, v = 0;
  sheet.style.transition = 'none';
  try { grip.setPointerCapture(e.pointerId); } catch (_) {}

  const move = ev => {
    dy = Math.max(0, ev.clientY - startY);
    const now = performance.now();
    if (now > lastT) v = (ev.clientY - lastY) / (now - lastT);
    lastY = ev.clientY; lastT = now;
    sheet.style.transform = `translateY(${dy}px)`;
  };
  const end = () => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', end);
    grip.removeEventListener('pointercancel', end);
    const far = dy > Math.min(SHEET_DRAG_CLOSE_PX, sheet.offsetHeight / 3);
    sheet.style.transition = 'transform 0.2s ease';
    if (dy > 0 && (far || v > SHEET_FLICK_PX_MS)) {
      sheet.style.transform = 'translateY(100%)';
      setTimeout(() => {
        const closed = _closeSheetByDrag(overlay);
        sheet.style.transition = '';
        sheet.style.transform = closed ? '' : 'translateY(0)';
      }, 180);
    } else {
      sheet.style.transform = 'translateY(0)';
      setTimeout(() => { sheet.style.transition = ''; sheet.style.transform = ''; }, 200);
    }
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
});

// Escape closes the topmost sheet the same way dragging it down does: see the
// keyboard section in shared.js, which handles every key.

function closeOverlay(id) {
  document.getElementById(id).classList.remove('open');
  // Another sheet may still be open underneath (a card opened from the guide).
  if (!document.querySelector('.overlay.open')) document.body.style.overflow = '';
}

function openOverlay(id) {
  document.getElementById(id).classList.add('open');
  document.body.style.overflow = 'hidden';
}

// The avatar zoom lightbox (showAvatarFromEl / showAvatarLightbox /
// closeAvatarLightbox) lives in avatar.js.

// A page's link to share (a QR code): from the site's root, never /beta/: a
// browser that joined the beta goes there by itself (lang.js), anyone else
// stays on the release.
function shareUrl(path) {
  return new URL(path, location.origin + '/').href;
}

// Sharing anywhere is this one button, a QR code's icon (its words in the
// title), as big as the filters' funnel, at the top right of what it shares
// (the home's title, a player, a game, a tournament): it opens the QR sheet.
const QR_ICON = '<svg class="qr-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M5.5 5.5h2v2h-2zM16.5 5.5h2v2h-2zM5.5 16.5h2v2h-2zM14 14h3v3h-3zM18 18h3v3h-3zM18 14h3v2h-3zM14 18h2v3h-2z" fill="currentColor"/></svg>';
function qrBtnHTML(onclick, title, cls = 'btn-ghost') {
  return `<button class="btn ${cls} qr-btn" type="button" onclick="${onclick}" title="${_esc(title)}" aria-label="${_esc(title)}">${QR_ICON}</button>`;
}

function showQRModal(url, codeElId, overlayId) {
  document.getElementById('qrUrlText').textContent = url;
  const el = document.getElementById(codeElId);
  el.innerHTML = '';
  new QRCode(el, { text: url, width: 200, height: 200, colorDark: '#000000', colorLight: '#ffffff' });
  openOverlay(overlayId);
}

// A reusable bottom-sheet confirmation dialog, injected once per `id` and reused
// on later calls. Replaces the per-feature "inject overlay + wire the confirm
// button + manage its loading state" boilerplate (claim, release, delete game…).
//   title        – sheet heading
//   bodyHTML     – inner HTML for the sheet body (already escaped by the caller)
//   confirmLabel – confirm button text (default "Confirm")
//   danger       – style the confirm button as destructive (btn-danger)
//   onConfirm()  – sync/async; the sheet closes when it resolves. The button
//                  is disabled meanwhile, keeping its text; if onConfirm throws, the sheet stays
//                  open with the button reset so the user can retry.
function openConfirmSheet({ id, title, bodyHTML = '', confirmLabel = t('Confirm'), danger = false, onConfirm }) {
  let overlay = document.getElementById(id);
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.id = id;
    overlay.innerHTML = `
      <div class="sheet">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h3 class="confirm-sheet-title"></h3>
          <button class="sheet-close" type="button" aria-label="${t('Close')}">×</button>
        </div>
        <div class="sheet-body confirm-sheet-body"></div>
        <div class="sheet-footer sheet-footer-row">
          <button class="btn btn-ghost confirm-sheet-cancel" type="button">${t('Cancel')}</button>
          <button class="btn confirm-sheet-ok" type="button"></button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => closeOverlay(id);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.querySelector('.sheet-close').addEventListener('click', close);
    overlay.querySelector('.confirm-sheet-cancel').addEventListener('click', close);
  }

  overlay.querySelector('.confirm-sheet-title').textContent = title;
  overlay.querySelector('.confirm-sheet-body').innerHTML = bodyHTML;

  const okBtn = overlay.querySelector('.confirm-sheet-ok');
  okBtn.className = `btn confirm-sheet-ok ${danger ? 'btn-danger' : 'btn-primary'}`;
  okBtn.textContent = confirmLabel;
  okBtn.disabled = false;
  okBtn.onclick = async () => {
    okBtn.disabled = true;
    try {
      await onConfirm?.();
    } catch (_) {
      okBtn.disabled = false;
      return;
    }
    closeOverlay(id);
  };

  openOverlay(id);
}

// ── DRAG TO REORDER ───────────────────────────────────────────────────────────
// Rows reordered by their ⠿ handle (.drag-handle): the grabbed row follows the
// finger, the rows it passes slide out of its way, and on release it settles
// into its slot before onDrop(from, to) reorders the caller's data and redraws
// (same feel as dragging a sheet to close). New Game's play order, a
// tournament table's ranking. canStart(): true to drag, false to ignore the
// touch, 'block' to swallow it (rows busy).
// Swipe a row left to remove it: the row follows the finger (or the mouse, or
// two fingers on a trackpad), past 120px (or a third of a narrower row) it's onSwipe(row),
// short of that it slides back. Vertical moves stay the page's scroll (rows:
// touch-action pan-y) and the ⠿ handle stays attachRowDrag's. With the mouse
// a press on a menu (the villain's, covering the name) holds it: a click opens
// it (showPicker), a drag is a swipe. Browsers without showPicker open it on
// the press, as before, so there a swipe starts off the menu.
function attachRowSwipe(container, { rowSelector, canStart = () => true, onSwipe }) {
  let row = null, x0 = 0, y0 = 0, dx = 0, live = false, quietUntil = 0, wheelTimer = null;
  const reset = r => {
    r.style.transition = 'transform 0.15s ease, opacity 0.15s ease';
    r.style.transform = ''; r.style.opacity = '';
    setTimeout(() => { r.style.transition = ''; }, 160);
  };
  const far = r => Math.min(120, r.offsetWidth / 3);   // a wide row: no long drag on a desktop
  // Short of the mark the row fades as it goes; past it, it turns red (.swipe-armed): letting go removes it.
  const follow = () => {
    const armed = -dx > far(row);
    row.style.transform = `translateX(${dx}px)`;
    row.style.opacity = armed ? '' : String(Math.max(0.5, 1 + 0.5 * dx / far(row)));
    row.classList.toggle('swipe-armed', armed);
  };
  const canPick = typeof HTMLSelectElement !== 'undefined' && 'showPicker' in HTMLSelectElement.prototype;
  let heldSelect = null;
  container.addEventListener('mousedown', e => {
    const sel = e.target.closest('select');
    if (!sel || e.button > 0 || !canPick || !e.target.closest(rowSelector)) return;
    e.preventDefault();   // not open yet: a click opens it, a drag is a swipe
    heldSelect = sel;
  }, true);
  container.addEventListener('pointerdown', e => {
    if (row || e.button > 0 || e.target.closest('.drag-handle')) return;
    if (e.pointerType === 'mouse' && e.target.closest('select') && !canPick) return;
    const r = e.target.closest(rowSelector);
    if (!r || !canStart()) return;
    row = r; x0 = e.clientX; y0 = e.clientY; dx = 0; live = false;
  });
  container.addEventListener('pointermove', e => {
    if (!row || wheelTimer) return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!live) {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { row = null; return; }   // a scroll
      if (mx > -10 || Math.abs(mx) < Math.abs(my)) return;
      live = true;
      try { row.setPointerCapture(e.pointerId); } catch (_) {}
      row.style.transition = 'none';
    }
    e.preventDefault();   // no text selection with the mouse
    dx = Math.min(0, mx);
    follow();
  });
  const end = (cancel = false) => {
    if (!row) return;
    const r = row, gone = !cancel && live && -dx > far(r);
    row = null;
    r.classList.remove('swipe-armed');
    if (!live) return;
    live = false;
    heldSelect = null;
    quietUntil = performance.now() + 400;   // the click a swipe may end with, a trackpad's glide
    reset(r);
    if (gone) onSwipe(r);
  };
  container.addEventListener('pointerup', () => { if (!wheelTimer) end(); });
  container.addEventListener('pointercancel', () => { if (!wheelTimer) end(true); });   // the browser took it: no removal
  // A swipe ends without a click on the button it started on.
  container.addEventListener('click', e => {
    const sel = heldSelect; heldSelect = null;
    if (performance.now() < quietUntil) { e.stopPropagation(); e.preventDefault(); return; }
    if (sel && e.target.closest('select') === sel) { sel.focus(); try { sel.showPicker(); } catch (_) {} }
  }, true);
  // Two fingers sideways on a trackpad: ends when they lift (no wheel for 150ms).
  container.addEventListener('wheel', e => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();   // not the browser's Back
    if (performance.now() < quietUntil) return;
    if (!wheelTimer) {
      const r = e.target.closest(rowSelector);
      if (row || !r || !canStart()) return;
      row = r; dx = 0; live = true; r.style.transition = 'none';
    }
    dx = Math.min(0, dx - e.deltaX);
    follow();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { wheelTimer = null; end(); }, 150);
  }, { passive: false });
}

function attachRowDrag(container, { rowSelector, canStart = () => true, onDrop }) {
  let src = null, rows = [], rects = [], si = 0, target = 0, startY = 0, gap = 4, dragH = 0;

  const offsetTo = idx => {
    let off = 0;
    if (idx > si) for (let i = si + 1; i <= idx; i++) off += rects[i].height + gap;
    if (idx < si) for (let i = idx; i < si; i++) off -= rects[i].height + gap;
    return off;
  };

  container.addEventListener('pointerdown', e => {
    const handle = e.target.closest('.drag-handle');
    if (!handle || src) return;
    const ok = canStart(e);
    if (ok === false) return;
    e.preventDefault();
    if (ok === 'block') return;
    src    = handle.closest(rowSelector);
    rows   = [...container.querySelectorAll(rowSelector)];
    rects  = rows.map(r => r.getBoundingClientRect());
    si     = target = rows.indexOf(src);
    gap    = rows.length > 1 ? rects[1].top - rects[0].bottom : 4;
    dragH  = rects[si].height + gap;
    startY = e.clientY;
    rows.forEach(r => { r.style.transition = r === src ? 'none' : 'transform 0.18s ease'; });
    src.classList.add('dragging');
    document.body.style.touchAction = 'none';
    try { container.setPointerCapture(e.pointerId); } catch (_) {}
  });

  container.addEventListener('pointermove', e => {
    if (!src) return;
    const minDy = rects[0].top - rects[si].top;
    const maxDy = rects[rects.length - 1].bottom - rects[si].bottom;
    const dy = Math.max(minDy, Math.min(maxDy, e.clientY - startY));
    src.style.transform = `translateY(${dy}px)`;
    const center = rects[si].top + rects[si].height / 2 + dy;
    target = si;
    for (let i = si + 1; i < rows.length; i++) if (center >= rects[i].top + rects[i].height / 2) target = i;
    for (let i = si - 1; i >= 0; i--)          if (center <= rects[i].top + rects[i].height / 2) target = i;
    rows.forEach((r, i) => {
      if (r === src) return;
      const shift = (i > si && i <= target) ? -dragH : (i < si && i >= target) ? dragH : 0;
      r.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  });

  function end() {
    if (!src) return;
    const moved = src;
    src = null;
    document.body.style.touchAction = '';
    moved.style.transition = 'transform 0.15s ease';
    moved.style.transform  = `translateY(${offsetTo(target)}px)`;
    setTimeout(() => {
      rows.forEach(r => { r.style.transition = ''; r.style.transform = ''; });
      moved.classList.remove('dragging');
      onDrop(si, target);
    }, 160);
  }
  container.addEventListener('pointerup',     end);
  container.addEventListener('pointercancel', end);
}

// ── FILTER HELPERS ────────────────────────────────────────────────────────────

function updateFilterPills(selector, value) {
  document.querySelectorAll(selector).forEach((btn, i) => {
    btn.classList.toggle('on', (i === 0 ? 'all' : i + 1) === value);
  });
}

// The active location-filter pill ("<loc> | Clear"), shared by the game log and
// the player profile. `onClear` is the global handler name the button calls.
function locationFilterPillHTML(loc, onClear) {
  return filterPillHTML(loc, `${onClear}()`);
}
// An active filter as a pill: its label, and tapping it clears it (onclick: a call).
function filterPillHTML(label, onclick) {
  return `<button class="pill on" type="button" onclick="${onclick}">${_esc(label)} | ${t('Clear')}</button>`;
}

// The stat table (renderStatTableHTML + statBoxesHTML + sort/rank/bar helpers)
// lives in stats-table.js. The search box (attachSearchBox + autocomplete)
// lives in search.js. The achievements system lives in achievements.js.

// ── QR URL COPY ───────────────────────────────────────────────────────────────

function copyQrUrl() {
  const url = document.getElementById('qrUrlText')?.textContent?.trim();
  if (!url) return;
  navigator.clipboard.writeText(url).then(() => {
    const btn = document.querySelector('.qr-url-row .pf-btn');
    if (!btn) return;
    const prev = btn.textContent;
    btn.textContent = '✓';
    btn.classList.add('copy-success');
    setTimeout(() => { btn.textContent = prev; btn.classList.remove('copy-success'); }, 1500);
  });
}

// The game card (buildGameCard / buildGameCardHTML) and the gameUserRole helper
// live in game-card.js.

// ── THE LAST VIEW, AT ONCE ────────────────────────────────────────────────────
// A page's main parts as they were drawn the last time it opened (their HTML,
// kept in IndexedDB by address and language), painted while the page loads,
// then drawn over by the page itself. Each part only while the page hasn't
// drawn it yet. The Leaderboard, the Game Log, a player and a villain.
// Dropped on sign-out (shared.js).
//
// Tapping the copy: its links work at once (a villain's name, Open: another
// page, which loads its own); anything else (a button acting on this page,
// whose data isn't in yet) waits, until the page draws into that part or its
// first full drawing is in (keep()), whichever comes first.
//
// No flash when nothing changed: an image the page draws again just as it was
// (the same tag) is swapped back for the copy's own, already loaded and shown,
// so it doesn't blink while the new one loads (an iPhone's would).
//   const view = keptView(['lb']);   at the start of init
//   view.showing()                   true while the first part shows the copy
//   view.keep()                      after the first full drawing: stores it
const KEPT_VIEW_PREFIX = 'view:';
const _KEPT_MS         = 30000;   // a page that never calls keep(): all as always after this

// A tap on a copy's part: through on a link, held anywhere else.
function _keptTap(e) {
  if (e.target.closest?.('a[href]')) return;
  e.preventDefault();
  e.stopPropagation();
}

function keptView(ids) {
  const key   = `${KEPT_VIEW_PREFIX}${location.pathname}${location.search}:${LANG}`;
  const els   = ids.map(id => document.getElementById(id)).filter(Boolean);
  const first = els.map(el => el.innerHTML);
  const held  = new Set();   // the parts showing the copy, taps held
  const imgs  = new Map();   // an image's tag → the copy's images with it
  const old   = new Set();   // all of them: never swapped again once back
  let watch = null;
  const free = el => {
    if (!held.delete(el)) return;
    el.removeEventListener('click', _keptTap, true);
    el.classList.remove('kept-view');
  };
  const release = () => {
    for (const el of [...held]) free(el);
    watch?.disconnect(); watch = null;
    imgs.clear(); old.clear();
  };
  // The page's new images: each one the copy had, the copy's own instead.
  const reuse = records => {
    for (const r of records) for (const n of r.addedNodes) {
      if (n.nodeType !== 1 || old.has(n)) continue;
      for (const img of n.tagName === 'IMG' ? [n] : n.querySelectorAll('img')) {
        if (old.has(img)) continue;
        const was = imgs.get(img.outerHTML)?.find(o => !o.isConnected);
        if (was) img.replaceWith(was);
      }
    }
  };
  const ready = idbGet(key).then(kept => {
    if (!Array.isArray(kept)) return;
    els.forEach((el, i) => {
      if (!kept[i] || el.innerHTML !== first[i]) return;   // drawn already
      el.removeAttribute('data-i18n');   // its "Loading…", else translated over the copy (applyI18n, lang.js)
      el.className = kept[i].cls;
      el.innerHTML = kept[i].html;
      el.classList.add('kept-view');
      el.addEventListener('click', _keptTap, true);
      held.add(el);
      for (const img of el.querySelectorAll('img')) {
        const tag = img.outerHTML;
        imgs.set(tag, [...(imgs.get(tag) || []), img]);
        old.add(img);
      }
    });
    if (!held.size) return;
    watch = new MutationObserver(records => {
      reuse(records);
      // Drawn into by the page (not one of our own swaps): its own now.
      for (const r of records) {
        if ([...r.addedNodes, ...r.removedNodes].every(n => old.has(n))) continue;
        for (const el of held) if (el.contains(r.target) || el === r.target) free(el);
      }
    });
    for (const el of held) watch.observe(el, { childList: true, subtree: true });
    setTimeout(release, _KEPT_MS);
  });
  return {
    showing: () => held.has(els[0]),
    async keep() {
      await ready;
      if (watch) reuse(watch.takeRecords());
      release();
      idbSet(key, els.map(el => ({ cls: el.className.replace(/\s*\bkept-view\b/g, ''), html: el.innerHTML })));
    },
  };
}
