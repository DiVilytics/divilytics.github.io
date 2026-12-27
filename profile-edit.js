// ── YOUR AVATAR AND NICKNAME ──────────────────────────────────────────────────
// Changing them: a section of the account page on the release (account.js), a
// sheet opened by the pencil on your profile on the beta (players.js,
// openProfileEdit). The host draws profileEditHTML(), then startProfileEdit().

let _acctAvatar     = null;   // the saved avatar (in the DB)
let _pendingAvatar  = null;   // the currently-previewed selection, saved on "Apply"
let _acctNick       = null;
let _acctFallback   = 'asset/players/default.svg';
let onAvatarSaved   = () => {};   // the host's: a new avatar saved
let onNicknameSaved = nick => {   // the host's: a new nickname saved
  _acctNick = nick;
  const el = document.querySelector('.acct-nick');
  if (el) el.textContent = nick;
};

function profileEditHTML() {
  const profile = getCurrentProfile();
  _acctNick      = profile?.nickname   || null;
  _acctAvatar    = profile?.avatar_url || null;
  _pendingAvatar = _acctAvatar;
  _acctFallback  = profile?.default_avatar || 'asset/players/default.svg';
  const metaLn = profile?.created_at ? t('Since {date}', { date: fmtDateShort(profile.created_at) }) : null;
  return `
    <div class="err" id="avatarErr"></div>
    <div class="acct-identity">
      <span id="acctAvatarPreviewWrap"></span>
      <div class="acct-identity-info">
        <div class="acct-nick">${_acctNick && !IS_BETA
          ? `<a class="acct-nick-link" href="players.html?nick=${encodeURIComponent(_acctNick)}" title="${t('View my player page')}">${_esc(_acctNick)}</a>`
          : _esc(_acctNick || '-')}</div>
        ${metaLn ? `<div class="pf-since">${_esc(metaLn)}</div>` : ''}
        <button class="btn btn-ghost btn-sm acct-change-nick" onclick="changeNickname()">${t('Change nickname')}</button>
      </div>
    </div>
    <div class="avatar-tab-row">
      <div class="seg seg-sm" role="tablist">
        <button class="seg-btn on" id="avatarTabPhotos"  type="button" onclick="_showAvatarTab('photos')">${t('Images')}</button>
        <button class="seg-btn"    id="avatarTabBuilder" type="button" onclick="_showAvatarTab('builder')">${t('Build')}</button>
      </div>
      <div class="avatar-actions">
        <button class="btn btn-ghost btn-sm" id="removeAvatarBtn" onclick="removeAvatar()" ${(_pendingAvatar || _acctAvatar) ? '' : 'disabled'}>${t('Default')}</button>
        <button class="btn btn-ghost btn-sm" type="button" onclick="randomizeAvatar()">${t('Random')}</button>
        <button class="btn btn-primary btn-sm" id="commitAvatarBtn" onclick="commitAvatar()" disabled>${t('Apply')}</button>
      </div>
    </div>
    <div class="avatar-pane" id="avatarPanePhotos">
      <div class="avatar-picker" id="avatarPicker"></div>
    </div>
    <div class="avatar-pane" id="avatarPaneBuilder" hidden></div>`;
}

function startProfileEdit() {
  _buildAvatarPicker();
  avatarBuilder.configure({ getSavedAvatar: () => _acctAvatar, onPreview: _previewBuild });
  avatarBuilder.build('avatarPaneBuilder');
}

function _showAvatarTab(name) {
  const isBuilder = name === 'builder';
  document.getElementById('avatarTabPhotos') ?.classList.toggle('on', !isBuilder);
  document.getElementById('avatarTabBuilder')?.classList.toggle('on',  isBuilder);
  const photos  = document.getElementById('avatarPanePhotos');
  const builder = document.getElementById('avatarPaneBuilder');
  if (photos)  photos.hidden  = isBuilder;
  if (builder) builder.hidden = !isBuilder;
  // The identity avatar previews the active tab: the saved icon (or a clicked
  // preset) on Presets, the in-progress composition on Build.
  if (isBuilder) {
    _previewBuild();
  } else {
    _pendingAvatar = _acctAvatar;
    document.querySelectorAll('#avatarPicker .avatar-option').forEach(el =>
      el.classList.toggle('selected', el.dataset.value === _acctAvatar));
    _renderPreview();
    _syncCommitBtn();
  }
}

function _buildAvatarPicker() {
  const picker = document.getElementById('avatarPicker');
  if (!picker) return;
  picker.innerHTML = '';
  for (let i = 1; i <= AVATAR_PRESET_COUNT; i++) {
    const value = presetAvatarSrc(i);
    const img   = document.createElement('img');
    img.className = 'avatar-option' + (value === _acctAvatar ? ' selected' : '');
    img.src   = value;
    img.alt   = t('Player {n}', { n: i });
    img.dataset.value = value;
    img.onerror = () => { img.src = 'asset/players/default.svg'; };
    img.onclick = () => _previewAvatar(value);
    picker.appendChild(img);
  }
  _renderPreview();
}

// The large identity avatar (left of the nickname) is the live preview of the
// pending selection, a clicked preset or the in-progress build. It's only
// written to the profile when the user presses "Use this icon".
function _renderPreview() {
  const host = document.getElementById('acctAvatarPreviewWrap');
  if (host) host.innerHTML = avatarHTML(_pendingAvatar || _acctFallback, { cls: 'acct-identity-avatar', extraClass: 'zoomable', fallback: _acctFallback, lightbox: true });
}

// Clicking a preset previews it (highlights it + shows it large) but does not
// save, saving happens on "Use this icon".
function _previewAvatar(value) {
  _pendingAvatar = value;
  document.querySelectorAll('#avatarPicker .avatar-option').forEach(el =>
    el.classList.toggle('selected', el.dataset.value === value));
  _renderPreview();
  _syncCommitBtn();
  clearError('avatarErr');
}

// Preview the in-progress build (clears any preset highlight, since it's a build).
function _previewBuild() {
  _pendingAvatar = avatarBuilder.recipe();
  document.querySelectorAll('#avatarPicker .avatar-option').forEach(el => el.classList.remove('selected'));
  _renderPreview();
  _syncCommitBtn();
}

// "Use this icon" lights up only when the preview differs from what's saved.
function _syncCommitBtn() {
  const btn = document.getElementById('commitAvatarBtn');
  if (btn) btn.disabled = (_pendingAvatar === _acctAvatar);
  _syncRemoveBtn();   // the Default button also depends on the pending preview
}

// 🎲, random preset on the Presets tab, random composition on the Build tab.
function randomizeAvatar() {
  const builderPane = document.getElementById('avatarPaneBuilder');
  if (builderPane && !builderPane.hidden) {
    avatarBuilder.randomize();
  } else {
    _previewAvatar(presetAvatarSrc(1 + Math.floor(Math.random() * AVATAR_PRESET_COUNT)));
  }
}

// The avatar builder UI (compose an icon from body parts over a background) lives
// in avatar-builder.js as the `avatarBuilder` module. It's wired to this page via
// avatarBuilder.configure({ getSavedAvatar, onPreview }) in startProfileEdit().

// ── AVATAR ACTIONS ───────────────────────────────────────────────────────────

// "Use this icon": persist the previewed selection (preset or build). Optimistic,
// reverts on error.
async function commitAvatar() {
  const user = getCurrentUser();
  if (!user || _pendingAvatar === _acctAvatar) return;

  const value = _pendingAvatar;
  const btn   = document.getElementById('commitAvatarBtn');
  if (btn) btn.disabled = true;
  clearError('avatarErr');

  const previous = _acctAvatar;
  _acctAvatar = value;
  const profile = getCurrentProfile();
  if (profile) profile.avatar_url = value;
  _updateAuthUI();
  _syncRemoveBtn();

  const { error } = await db.from('profiles').update({ avatar_url: value }).eq('id', user.id);
  if (error) {
    _acctAvatar = previous;
    if (profile) profile.avatar_url = previous;
    _updateAuthUI();
    _syncRemoveBtn();
    showError('avatarErr', error.message);
    if (btn) { btn.textContent = t('Apply'); btn.disabled = false; }
    return;
  }
  onAvatarSaved(value);
  if (btn) {
    btn.textContent = t('Saved ✓');
    setTimeout(() => { btn.textContent = t('Apply'); _syncCommitBtn(); }, 1500);
  }
}

// "Default" stages the default icon as a pending selection (like clicking a
// preset); Apply commits it. Disabled once the preview is already the default,
// i.e. there's nothing left to clear.
function _syncRemoveBtn() {
  const btn = document.getElementById('removeAvatarBtn');
  if (btn) btn.disabled = !_pendingAvatar;
}

// Preview the default icon. No DB write, Apply persists it, matching every
// other control in the editor (presets, build, random).
function removeAvatar() {
  _pendingAvatar = null;
  document.querySelectorAll('#avatarPicker .avatar-option').forEach(el => el.classList.remove('selected'));
  _renderPreview();
  _syncCommitBtn();   // re-enables Apply (now differs from saved) + re-syncs Default
  clearError('avatarErr');
}

// ── CHANGE NICKNAME ───────────────────────────────────────────────────────────

function changeNickname() {
  openChangeNicknameModal(nick => onNicknameSaved(nick));
}
