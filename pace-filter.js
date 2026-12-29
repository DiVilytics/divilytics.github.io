// ── PACE / EXCLUDE / MY-BOXES FILTER ───────────────────────────────────────────
// Shared character-filter controller used by both the New Game draw pool and the
// Game Log "included characters" filter. The two pages drive an identical model:
//
//   • a per-character `excluded` set (struck-through pills),
//   • a single-select pace color that RESETS the pool to that color's band
//     (Pace+ also covers the neighboring colors),
//   • a sticky "My boxes" toggle that further limits the pool to the user's boxes.
//
// createPaceFilter() owns that state and all the DOM sync (pills, pace swatches,
// the Pace/Pace+ toggle and the My-boxes button). The host page supplies the
// element ids (paceRow: where the Pace | Pace+ row is drawn) and two callbacks:
//   onChange(), run after the excluded set changes (refresh the page's own
//                badge / action buttons / etc.); pace UI is handled here.
//   onError(msg), surface a guard message (e.g. not signed in).
// `mineByDefault`: the pool starts limited to the user's boxes (New Game) rather
// than every villain (Game Log). It's the starting point Reset goes back to.
//
// Depends on getCurrentUser() (shared.js) and db (db.js).

const PACE_ORDER = ['green', 'yellow', 'orange', 'red'];

// The Pace | Pace+ switch and the four colors, the same in New Game's and a
// tournament's draw pool and in the Game Log's filter: drawn into `rowId` by
// createPaceFilter. `call`: the filter's global name for the buttons' onclick
// ('pace', 'tnPool'); `draw`: the titles say what the pool draws (New Game, a
// tournament), else what the filter selects (the Game Log).
const _PACE_TITLES = {
  draw: { mode: ['Draw only the selected color', 'Also include the neighboring colors'],
          green: 'Draw only green villains', yellow: 'Draw only yellow villains', orange: 'Draw only orange villains', red: 'Draw only red villains' },
  pick: { mode: ['Select only the chosen color', 'Also select the neighboring colors'],
          green: 'Only green villains', yellow: 'Only yellow villains', orange: 'Only orange villains', red: 'Only red villains' },
};
function paceRowHTML({ call, draw, modeId, colorsId }) {
  const T = _PACE_TITLES[draw ? 'draw' : 'pick'];
  return segHTML([{ id: false, label: t('Pace'), title: t(T.mode[0]) }, { id: true, label: t('Pace+'), title: t(T.mode[1]) }],
      false, plus => `${call}.setPaceMode(${plus})`, { sm: true, cls: 'pace-mode', attrs: `id="${modeId}"` }) +
    `<div class="pace-colors" id="${colorsId}">${PACE_ORDER.map(c =>
      `<button class="pace-color ${c}" data-pace="${c}" onclick="${call}.selectPace('${c}')" type="button" title="${_esc(t(T[c]))}"></button>`).join('')}</div>`;
}

function createPaceFilter({
  getChars,
  gridId,
  paceColorsId,
  paceModeId,
  mineBtnId,
  mineTitles,
  paceRow,      // { id, call, draw }: where paceRowHTML goes

  onChange = () => {},
  onError  = () => {},
  mineByDefault = false,
}) {
  const excluded     = new Set();
  let   ownedBoxes   = new Set();
  let   selectedPace = null;   // 'green' | 'yellow' | 'orange' | 'red' | null
  let   pacePlus     = false;
  let   mineOn       = false;

  if (paceRow) {
    const row = document.getElementById(paceRow.id);
    if (row) row.innerHTML = paceRowHTML({ call: paceRow.call, draw: paceRow.draw, modeId: paceModeId, colorsId: paceColorsId });
  }

  // The paces a color selection covers: just that color, or it plus its
  // immediate neighbors when Pace+ is on.
  function paceBand(color) {
    if (!pacePlus) return new Set([color]);
    const i = PACE_ORDER.indexOf(color);
    return new Set(PACE_ORDER.slice(Math.max(0, i - 1), i + 2));
  }

  async function loadOwnedBoxes() {
    const user = getCurrentUser();
    if (!user) { ownedBoxes = new Set(); return; }
    const { data, error } = await db.from('profile_boxes').select('box').eq('user_id', user.id);
    const key = `boxes:${user.id}`, boxes = error ? (await keptData(key))?.value : data.map(r => r.box);   // no connection: as last time
    if (!error) idbSet(KEPT_DATA_PREFIX + key, JSON.stringify(boxes));
    ownedBoxes = new Set(boxes || []);
  }

  // Re-sync every pill's class from the current excluded set.
  function syncExcludePills() {
    document.querySelectorAll(`#${gridId} .char-pill`).forEach(btn => {
      btn.classList.toggle('excluded', excluded.has(btn.dataset.name));
    });
  }

  // Reflect the current selection: swatches in the selected band, the Pace/Pace+
  // toggle, and the My-boxes button (active + enabled state + tooltip).
  function updatePaceUI() {
    const band = selectedPace ? paceBand(selectedPace) : null;
    for (const color of PACE_ORDER) {
      const el = document.querySelector(`#${paceColorsId} .pace-color[data-pace="${color}"]`);
      if (!el) continue;
      el.classList.remove('sel-primary', 'sel-neighbor', 'sel-out');
      if (!band) continue;
      el.classList.add(color === selectedPace ? 'sel-primary' : band.has(color) ? 'sel-neighbor' : 'sel-out');
    }
    const modeBtns = document.querySelectorAll(`#${paceModeId} .seg-btn`);
    modeBtns.forEach((b, i) => { b.classList.toggle('on', !!i === pacePlus); b.setAttribute('aria-pressed', !!i === pacePlus); });

    const mineBtn = document.getElementById(mineBtnId);
    if (!mineBtn) return;
    const enabled = !!getCurrentUser() && ownedBoxes.size > 0;
    mineBtn.classList.toggle('disabled', !enabled);
    mineBtn.classList.toggle('on', mineOn && enabled);
    mineBtn.title = !getCurrentUser()
      ? mineTitles.signIn
      : !ownedBoxes.size
        ? mineTitles.noBoxes
        : mineOn ? mineTitles.on : mineTitles.off;
  }

  // Rebuild the excluded set from the current pace + My-boxes selection.
  // Pace is a per-character trait (excluded if outside the band, same result
  // for every pill of that character); My-boxes is evaluated per PILL, via
  // its own data-box (ui.js), since a reprinted character can have one copy
  // in a box you own and another in a box you don't. A character only
  // actually leaves the pool once every one of its pills fails, mirroring how
  // a manual click in the grid behaves (buildCharPillGrid's applyPill).
  function applyPaceSelection() {
    const band    = selectedPace ? paceBand(selectedPace) : null;
    const useMine = mineOn && !!getCurrentUser() && ownedBoxes.size > 0;
    const off     = _excludedFor(band, useMine, true);
    excluded.clear();
    off.forEach(n => excluded.add(n));
    updatePaceUI();
    onChange();
  }

  // The characters a pace band and/or My boxes leave out (see above), optionally
  // painting the pills to match.
  function _excludedFor(band, useMine, paint = false) {
    const paceByName = new Map(getChars().map(c => [c.name, c.pace]));
    const onNames    = new Set();   // characters left included by at least one pill
    document.querySelectorAll(`#${gridId} .char-pill`).forEach(btn => {
      const name = btn.dataset.name;
      const off  = (band && !band.has(paceByName.get(name))) || (useMine && !ownedBoxes.has(btn.dataset.box));
      if (paint) btn.classList.toggle('excluded', off);
      if (!off) onNames.add(name);
    });
    return new Set(getChars().filter(c => !onNames.has(c.name)).map(c => c.name));
  }

  // True when the pool is what a fresh page starts with: every villain, or (with
  // mineByDefault) only the user's boxes when they've marked some. Pace / Pace+
  // alone doesn't count: it only sets what the next color tap covers.
  function isDefault() {
    const mineDefault = mineByDefault && !!getCurrentUser() && ownedBoxes.size > 0;
    if (selectedPace || mineOn !== mineDefault) return false;
    const want = _excludedFor(null, mineDefault);
    return want.size === excluded.size && [...want].every(n => excluded.has(n));
  }

  // Clicking a color resets the pool to that color's band (not additive).
  function selectPace(color) {
    selectedPace = color;
    applyPaceSelection();
  }

  // "Pace" vs "Pace+", whether a color selection also covers the neighbors.
  function setPaceMode(plus) {
    pacePlus = plus;
    if (selectedPace) applyPaceSelection();  // re-apply with the wider/narrower band
    else { updatePaceUI(); onChange(); }      // nothing to re-apply, but the state changed
  }

  function toggleMine() {
    if (!getCurrentUser()) { onError(t('Sign in to filter by owned boxes.')); return; }
    if (!ownedBoxes.size)  { onError(t('Mark which boxes you own on the account page first.')); return; }
    mineOn = !mineOn;
    applyPaceSelection();
  }

  // A fresh pool starts limited to the user's boxes when they've marked any on
  // the Account page. Only on an untouched pool: a restored draft keeps its own.
  function defaultToMine() {
    if (!mineByDefault || mineOn || selectedPace || excluded.size) return;
    if (!getCurrentUser() || !ownedBoxes.size) return;
    mineOn = true;
    applyPaceSelection();
  }

  // Include all: every villain in, whatever the pace or My boxes picked.
  function includeAll() {
    selectedPace = null;
    mineOn = false;
    excluded.clear();
    syncExcludePills();
    updatePaceUI();
    onChange();
  }

  function excludeAll() {
    selectedPace = null;
    mineOn = false;
    for (const c of getChars()) excluded.add(c.name);
    syncExcludePills();
    updatePaceUI();
    onChange();
  }

  // Full reset (pace, Pace+ and My boxes too), e.g. discarding a draft.
  function reset() {
    excluded.clear();
    selectedPace = null;
    pacePlus = false;
    mineOn = false;
    syncExcludePills();
    updatePaceUI();
    onChange();
  }

  // Reset: back to the pool the page starts with (see isDefault). Pace / Pace+
  // stays as chosen, for the next color tap.
  function resetToStart() {
    excluded.clear();
    selectedPace = null;
    mineOn = mineByDefault && !!getCurrentUser() && ownedBoxes.size > 0;
    applyPaceSelection();
  }

  // Re-seed the whole selection from a saved snapshot (the New Game draft).
  function restoreState(s = {}) {
    selectedPace = s.selectedPace || null;
    pacePlus     = !!s.pacePlus;
    mineOn       = !!s.mineOn;
    excluded.clear();
    (s.excluded || []).forEach(n => excluded.add(n));
    syncExcludePills();
    updatePaceUI();
    onChange();
  }

  return {
    excluded,
    get ownedBoxes()   { return ownedBoxes; },
    get selectedPace() { return selectedPace; },
    get pacePlus()     { return pacePlus; },
    get mineOn()       { return mineOn; },
    loadOwnedBoxes,
    syncExcludePills,
    updatePaceUI,
    applyPaceSelection,
    selectPace,
    setPaceMode,
    toggleMine,
    defaultToMine,
    isDefault,
    resetToStart,
    excludeAll,
    includeAll,
    reset,
    restoreState,
  };
}
