// ── AN ONLINE APP WITHOUT ACCOUNTS: YOUR CODE (connect.html, beta) ────────────────
// Villainous on Render has no accounts to link (as dv-link.js does), so your
// code is a lasting one: you paste it there where you enter your name, that
// browser keeps it, and the app's feed reports it on your seat in every game.
// create_play_code makes it; New code replaces it, and the old one stops.

const PLAY_CODE_APP = ONLINE_APPS['villainous-on-render'];
let _playCode = null;   // the code in force, or null

async function renderPlayCode() {
  const box = document.getElementById('playCodeBlock');
  const me  = getCurrentUser()?.id;
  if (!box || !me) return;
  const { data, error } = await db.from('play_codes').select('code').eq('source', 'villainous-on-render').is('revoked_at', null).maybeSingle();
  if (error) { box.innerHTML = loadErrorHTML(t('Your code couldn\'t load'), error); return; }
  _playCode = data?.code || null;
  _drawPlayCode(box);
}

function _drawPlayCode(box) {
  box.innerHTML = '<div class="err" id="playCodeErr"></div>' + onlineAppRowHTML(PLAY_CODE_APP,
    _esc(_playCode ? t('Your code') : t('No code yet')),
    _playCode ? `<button class="btn btn-ghost btn-sm" type="button" onclick="replacePlayCode()">${t('New code')}</button>`
              : `<button class="btn btn-primary btn-sm" type="button" onclick="makePlayCode().catch(() => {})">${t('Get a code')}</button>`)
    + (_playCode ? linkCodeHTML(_playCode) : '')
    + `<p class="acct-note dv-note">${t('Keep it to yourself. If someone else plays on your browser, clear it there first, or their games become yours. Games played before you pasted it can\'t be added.')}</p>`;
}

async function makePlayCode() {
  clearError('playCodeErr');
  if (!getCurrentProfile()) return _openNicknameModal();   // signed in, no nickname yet
  const { error } = await db.rpc('create_play_code');
  if (error) { showError('playCodeErr', t('Something went wrong. Try again.')); throw error; }
  await renderPlayCode();
}

function replacePlayCode() {
  openConfirmSheet({
    id: 'playCodeSheet',
    title: t('Get a new code?'),
    bodyHTML: `<p class="confirm-text">${t('The old one stops working: paste the new one in {app}, on every browser you play from. Your games so far stay yours.', { app: PLAY_CODE_APP })}</p>`,
    confirmLabel: t('New code'),
    danger: true,
    onConfirm: makePlayCode,
  });
}
