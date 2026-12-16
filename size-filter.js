// ── TABLE SIZE FILTER ─────────────────────────────────────────────────────────
// The table size filter of the Leaderboard, the Game Log and a player page,
// drawn like the period filter under it (period-filter.js): All (every official
// game) and a Players menu (Solo, then 2P…6P; it reads "Players" until one is
// picked, then it). Solo is the unofficial solo variant (solo.js), whose games
// are never counted with the others: picked, the menu reads Solo, dashed, and
// a Difficulty menu shows beside it, dashed too, as Month beside a Year: it
// reads "Difficulty" (every level) until a level is picked (Easy, Medium or
// Hard), then the level in its color, and only that level's solo games count;
// picking Difficulty again widens back to every level. The row never wraps: on
// a screen too narrow for it, the Difficulty menu gives way, its label cut
// short (style.css .size-row). Depends on t (lang.js), _esc (db.js),
// SOLO_LEVELS, SOLO_LEVEL_IDS and soloLevelName (solo.js).
//
// createSizeFilter(rootId, { onChange, solo }) builds the controls into
// #rootId (without Solo when `solo` is false),
// calls onChange() on every change, and returns:
//   value()      : 'all' | 2…6 | 'solo'
//   set(v)       : picks v without calling onChange (a language switch)
//   isSolo()     : true on Solo, any level
//   level()      : the solo level, 'all' | 'easy' | 'medium' | 'hard' ('all' off Solo)
//   setLevel(l)  : picks it without calling onChange (after set('solo'))
//   setDisabled(d): grays the row out, for a view the table size doesn't apply
//                   to (the pick stays, ready for the next view)
//   setSolo(on)  : Solo offered or not (a chart that can't read solo games):
//                  off while picked, the filter reads All; on again, Solo
//                  comes back if nothing else was picked meanwhile

const TABLE_SIZES = [2, 3, 4, 5, 6];

function createSizeFilter(rootId, { onChange, solo = true }) {
  let value = 'all';
  let level = 'all';
  let soloOn = solo;
  let parked = null;   // Solo's level while Solo isn't offered (setSolo)

  const root = document.getElementById(rootId);
  root.classList.add('pill-group', 'period-row', 'size-row');
  root.innerHTML = `
    <button class="pill" type="button" data-size="all">${t('All')}</button>
    <span class="period-pill-wrap">
      <select class="period-pill" data-menu="size" aria-label="${t('Players')}"></select>
      <span class="chevron" aria-hidden="true">▼</span>
    </span>${solo ? `
    <span class="period-pill-wrap" data-wrap="level" hidden>
      <select class="period-pill pill-solo" data-menu="level" aria-label="${t('Difficulty')}"></select>
      <span class="chevron" aria-hidden="true">▼</span>
    </span>` : ''}`;
  const allBtn  = root.querySelector('[data-size="all"]');
  const sel     = root.querySelector('[data-menu="size"]');
  const lvlSel  = root.querySelector('[data-menu="level"]');

  function render() {
    const sized   = value !== 'all';
    const isSolo  = value === 'solo';
    const leveled = isSolo && level !== 'all';
    allBtn.classList.toggle('on', value === 'all');
    sel.classList.toggle('on', sized);
    sel.classList.toggle('pill-solo', isSolo);
    sel.innerHTML =
      `<option value="" hidden${sized ? '' : ' selected'}>${_esc(t('Players'))}</option>` +
      (soloOn ? `<option value="solo"${isSolo ? ' selected' : ''}>${_esc(t('Solo'))}</option>` : '') +
      TABLE_SIZES.map(n => `<option value="${n}"${n === value ? ' selected' : ''}>${n}P</option>`).join('');
    if (!solo) return;
    lvlSel.parentElement.hidden = !isSolo;
    lvlSel.classList.toggle('on', leveled);
    // The picked level in its color, as wherever a level is the one in effect.
    for (const id of SOLO_LEVEL_IDS) lvlSel.classList.toggle(`lvl-${id}`, leveled && id === level);
    lvlSel.innerHTML =
      `<option value=""${leveled ? '' : ' selected'}>${_esc(t('Difficulty'))}</option>` +
      SOLO_LEVEL_IDS.map(id => `<option value="${id}"${leveled && id === level ? ' selected' : ''}>${_esc(soloLevelName(id))}</option>`).join('');
  }

  // v: 'all' | 2…6 | 'solo'; l: the solo level ('all': every one).
  const pick = (v, l = 'all') => {
    if (v === value && l === level) return;
    parked = null;
    value = v;
    level = v === 'solo' ? l : 'all';
    render();
    onChange();
  };
  allBtn.addEventListener('click', () => pick('all'));
  sel.addEventListener('change', () => pick(sel.value === 'solo' ? 'solo' : sel.value ? +sel.value : 'all'));
  lvlSel?.addEventListener('change', () => pick('solo', lvlSel.value || 'all'));

  // Picked with a tap or a click, a menu lets go of the focus (no ring left on
  // it); with the keyboard it keeps it. As in the period filter.
  for (const menu of [sel, lvlSel].filter(Boolean)) {
    let pointer = false;
    menu.addEventListener('pointerdown', () => { pointer = true; });
    menu.addEventListener('keydown',     () => { pointer = false; });
    menu.addEventListener('change',      () => { if (pointer) menu.blur(); });
  }

  render();

  return {
    value: () => value,
    set(v) {
      parked = null;
      value = (soloOn && v === 'solo') || TABLE_SIZES.includes(v) ? v : 'all';
      if (value !== 'solo') level = 'all';
      render();
    },
    isSolo: () => value === 'solo',
    level:  () => value === 'solo' ? level : 'all',
    setLevel(l) {
      level = value === 'solo' && SOLO_LEVELS[l] ? l : 'all';
      render();
    },
    setSolo(on) {
      if (!solo || on === soloOn) return;
      soloOn = on;
      if (!on && value === 'solo') { parked = level; value = 'all'; level = 'all'; }
      else if (on && parked !== null && value === 'all') { value = 'solo'; level = parked; parked = null; }
      render();
    },
    setDisabled(d) {
      root.classList.toggle('disabled', d);
      root.querySelectorAll('button, select').forEach(el => { el.disabled = d; });
    },
  };
}
