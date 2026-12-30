// ── NOTIFICATIONS ON THIS DEVICE ──────────────────────────────────────────────
// The beta, on the Notifications page, signed in: an Off | On switch, this
// browser's alone. On, a new invitation shows a notification here with the site
// closed too (Web Push): the browser gives an address (its subscription), kept in
// the database (save_push_device), which asks the Edge Function "push" to
// write to it; sw.js shows it. Whose it is stays in PUSH_KEY (shared.js), so signing out
// turns it off (dropPush, shared.js).
const _pushAble = () => !!(navigator.serviceWorker && window.PushManager && window.Notification);
let _pushOn = false, _pushBusy = false, _pushErr = '', _pushKept = false;

async function _pushSave(sub) {
  const { endpoint, keys } = sub.toJSON();
  const { error } = await db.rpc('save_push_device', { endpoint, p256dh: keys.p256dh, auth: keys.auth, lang: LANG === 'it' ? 'it' : 'en' });
  if (error) throw error;
}
async function _pushSubscribe() {
  const sw = await navigator.serviceWorker.ready;
  return await sw.pushManager.getSubscription()
    || sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PUSH_PUBLIC_KEY });
}

async function setPush(on) {
  if (_pushBusy || on === _pushOn) return;
  _pushBusy = true; _pushErr = '';
  try {
    if (on) {
      // Asked first of all: iPhones want it straight from the tap.
      if (await Notification.requestPermission() === 'granted') {
        await _pushSave(await _pushSubscribe());
        localStorage.setItem(PUSH_KEY, getCurrentUser().id);
        _pushOn = true;
      }
    } else {
      await dropPush();
      _pushOn = false;
    }
  } catch (e) {
    console.warn('push:', e);
    if (on) await dropPush();   // half on is off
    _pushErr = t('Something went wrong. Try again.');
  }
  _pushBusy = false;
  paintPush();
}

// On opening the page: still on? The browser can change the address, so it's
// saved again, quietly, once a page.
async function loadPush() {
  _pushOn = false;
  const me = getCurrentUser();
  if (IS_BETA && me && _pushAble() && Notification.permission === 'granted' && localStorage.getItem(PUSH_KEY) === me.id) {
    _pushOn = true;
    if (!_pushKept) _pushSubscribe().then(_pushSave).catch(e => console.warn('push:', e));
    _pushKept = true;
  }
  paintPush();
}

function paintPush() {
  const demo = ntTouring;   // the tour's: whoever looks, on any browser (notifications.js)
  const el = document.getElementById('ntPush');
  const show = IS_BETA && (demo || !!getCurrentUser());
  el.classList.toggle('hidden', !show);
  if (!show) return;
  const able = demo || _pushAble(), blocked = able && !demo && Notification.permission === 'denied';
  const hint = _pushErr ? _pushErr
    : !able ? (isIOS() && !isStandalone() ? t('On iPhone and iPad, <a href="index.html">add DiVilytics to your home screen</a> first, and turn them on from there.')
      : t("This browser can't show them."))
    : blocked ? t("They're blocked: allow DiVilytics' notifications in your browser's settings.")
    : t('For new invitations, even with DiVilytics closed.');
  el.innerHTML = `<div><span class="nt-push-title">${t('Notify me on this device')}</span><p class="acct-note" role="status">${hint}</p></div>`
    + (able && !blocked ? segHTML([{ id: 'off', label: t('Off') }, { id: 'on', label: t('On') }], _pushOn ? 'on' : 'off', id => `setPush(${id === 'on'})`) : '');
}
