// ── NOTIFICATIONS ON THIS DEVICE ──────────────────────────────────────────────
// The beta, signed in: a new invitation shows a notification here with the site
// closed too (Web Push). The browser gives an address (its subscription), kept
// in the database (save_push_device), which asks the Edge Function "push" to
// write to it; sw.js shows it. On by default wherever the browser allows it: it
// must ask first, from a tap, so Notifications offers it once (askPush); the
// switch is in Account. Under PUSH_KEY (shared.js), whose it is, or 'off' once
// turned off here. Signing out drops the address (dropPush, shared.js).
// Loaded on every page: signed in anew, it's on again wherever you land.
const _PUSH_DAY = 'divilytics_push_day', _PUSH_ASKED = 'divilytics_push_asked';
const _pushAble = () => IS_BETA && !!(navigator.serviceWorker && window.PushManager && window.Notification);
let _pushOn = false, _pushBusy = false, _pushErr = '';

// Its address to the database, as yours: what being on is.
async function _pushKeep() {
  const me = getCurrentUser().id, sw = await navigator.serviceWorker.ready;
  const sub = await sw.pushManager.getSubscription()
    || await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PUSH_PUBLIC_KEY });
  const { endpoint, keys } = sub.toJSON();
  const { error } = await db.rpc('save_push_device', { endpoint, p256dh: keys.p256dh, auth: keys.auth, lang: LANG === 'it' ? 'it' : 'en' });
  if (error) throw error;
  localStorage.setItem(PUSH_KEY, me);
  localStorage.setItem(_PUSH_DAY, new Date().toDateString());
  _pushOn = true;
}

// Signed in, on every page (initAuth, shared.js). The browser can change the
// address: it's saved again once a day.
async function loadPush() {
  const me = getCurrentUser(), key = localStorage.getItem(PUSH_KEY);
  _pushOn = !!me && _pushAble() && Notification.permission === 'granted' && key === me.id;
  paintPush();
  if (!me || _pushBusy || !_pushAble() || Notification.permission !== 'granted' || key === 'off') return;
  if (_pushOn && localStorage.getItem(_PUSH_DAY) === new Date().toDateString()) return;
  _pushBusy = true;
  try { await _pushKeep(); } catch (e) { console.warn('push:', e); }   // again at the next page
  _pushBusy = false;
  paintPush();
}

// The switch, or the offer accepted.
async function setPush(on) {
  if (_pushBusy || on === _pushOn) return;
  _pushBusy = true; _pushErr = '';
  try {
    if (!on) { await dropPush(true); _pushOn = false; }
    else {
      // Asked first of all: iPhones want it straight from the tap.
      const yes = await Notification.requestPermission() === 'granted';
      if (yes) { localStorage.removeItem(PUSH_KEY); await _pushKeep(); }
    }
  } catch (e) {
    console.warn('push:', e);
    _pushErr = t('Something went wrong. Try again.');
  }
  _pushBusy = false;
  paintPush();
}

// On Notifications: offered once per browser, if it was never asked.
function askPush() {
  if (!getCurrentUser() || !_pushAble() || Notification.permission !== 'default' || localStorage.getItem(PUSH_KEY) === 'off' || localStorage.getItem(_PUSH_ASKED)) return;
  localStorage.setItem(_PUSH_ASKED, '1');
  openConfirmSheet({
    id: 'pushSheet', title: t('Get notified of new invitations?'), confirmLabel: t('Notify me'),
    bodyHTML: `<p class="confirm-text">${t('On this device, even with DiVilytics closed. You can change it in Account.')}</p>`,
    onConfirm: () => setPush(true),
  });
}

// Account's switch.
function paintPush() {
  const el = document.getElementById('acctPush');
  if (!el) return;
  const able = _pushAble(), blocked = able && Notification.permission === 'denied';
  const hint = _pushErr ? _pushErr
    : !able ? (isIOS() && !isStandalone() ? t('On iPhone and iPad, <a href="index.html">add DiVilytics to your home screen</a> first, and turn them on from there.')
      : t("This browser can't show them."))
    : blocked ? t("They're blocked: allow DiVilytics' notifications in your browser's settings.")
    : t('For new invitations, even with DiVilytics closed.');
  el.innerHTML = `<div><span class="acct-push-title">${t('Notify me on this device')}</span><p class="acct-note" role="status">${hint}</p></div>`
    + (able && !blocked ? segHTML([{ id: 'off', label: t('Off') }, { id: 'on', label: t('On') }], _pushOn ? 'on' : 'off', id => `setPush(${id === 'on'})`) : '');
}
