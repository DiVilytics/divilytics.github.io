// Show a QR (and copyable link) pointing at the app's home page, so someone at
// the table can scan to open DiVilytics, or you can copy the link to share remotely.
function shareApp() {
  showQRModal(location.origin + '/', 'shareAppQrCode', 'shareAppOverlay');
}

// ── INSTALL ──────────────────────────────────────────────────────────────────
// "📲 Install" next to Share, shown only where it can help:
// • Chrome / Edge / Samsung Internet (Android and desktop): the browser offers
//   installation (beforeinstallprompt), so the button opens its own install prompt.
// • iPhone / iPad (any browser) and Mac Safari: no website can install itself
//   there, so the button opens a sheet with the steps.
// • Already installed (opened from the icon), or Firefox and the like: hidden.
let _installPrompt = null;

const _isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const _isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);   // iPadOS reports a Mac
const _isMacSafari = () => /Macintosh/.test(navigator.userAgent) && /Safari\//.test(navigator.userAgent)
  && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(navigator.userAgent) && navigator.maxTouchPoints <= 1;

function _installMode() {
  if (_isStandalone()) return null;
  if (_installPrompt)  return 'prompt';
  if (_isIOS())        return 'ios';
  if (_isMacSafari())  return 'mac';
  return null;
}

function _updateInstallBtn() {
  document.getElementById('installBtn')?.classList.toggle('hidden', !_installMode());
}

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();   // our button shows it instead of the browser's own banner
  _installPrompt = e;
  _updateInstallBtn();
});
window.addEventListener('appinstalled', () => { _installPrompt = null; _updateInstallBtn(); });

async function installApp(mode = _installMode()) {
  if (mode === 'prompt' && _installPrompt) {
    _installPrompt.prompt();
    await _installPrompt.userChoice;
    _installPrompt = null;   // a prompt can be shown only once
    _updateInstallBtn();
    return;
  }
  if (mode !== 'ios' && mode !== 'mac') return;
  const steps = mode === 'ios'
    ? [t('Tap the Share button <svg class="install-ico" viewBox="0 0 16 20" width="13" height="16" aria-hidden="true"><path d="M8 1v11M4.5 4.5 8 1l3.5 3.5M5 8H2.5v10.5h11V8H11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg> (in Safari it\'s in the bottom bar; in other browsers, in the address bar or the menu).'),
       t('Scroll down and tap <strong>Add to Home Screen</strong>.'),
       t('Tap <strong>Add</strong>. DiVilytics is now on your home screen.')]
    : [t('In the menu bar, open <strong>File</strong>.'),
       t('Choose <strong>Add to Dock</strong>.'),
       t('Click <strong>Add</strong>. DiVilytics is now in your Dock and Launchpad.')];
  document.getElementById('installTitle').textContent = mode === 'ios' ? t('Add to Home Screen') : t('Add to Dock');
  document.getElementById('installHint').textContent  = mode === 'ios'
    ? t('It opens full screen, like an app, straight from its icon.')
    : t('It opens in its own window, like an app, straight from its icon.');
  document.getElementById('installSteps').innerHTML = steps.map(s => `<li>${s}</li>`).join('');
  openOverlay('installOverlay');
}

_updateInstallBtn();

// ── WHAT'S NEW ───────────────────────────────────────────────────────────────
// The card under Updates says when the last update was, and shows a dot
// until the page has been opened, then again whenever the newest entry is
// unseen (a new day, or new items on the day seen last).
async function _initChangelogCard() {
  const log    = await loadChangelog();
  const latest = Object.keys(log).sort().pop();
  if (!latest) return;
  document.getElementById('changelogDesc').textContent = t('Last update: week of {date}', { date: fmtDayLong(latest) });
  const seen = changelogSeen();
  document.getElementById('changelogDot').classList.toggle('hidden', !!seen && !changelogUnseen(latest, log[latest], seen));
}
_initChangelogCard();

// ── TOUR ─────────────────────────────────────────────────────────────────────
// Show me around (ⓘ by the tagline): Install and Share (made for the
// table), the menu's icons one by one, each with its section card's line,
// then signing in or your account (avatar, boxes) (tour.js). The ⓘ
// glows until the tour is opened, as every tour's; signed in for the first
// time after that, it glows again (tour id 'home-account': the account step
// says something else signed in).
const _HOME_SECTIONS = ['new-game.html', 'tournaments.html', 'game-log.html', 'leaderboard.html', 'villains.html', 'players.html', 'charts.html'];

// The beta: its menu, entry by entry in the bar's order, each with its list open
// and its pages' lines from the cards. Menu's list goes in parts: your pages,
// your account (or signing in), then the settings.
function _homeMenuSteps(account) {
  const line  = a => `<b>${a.querySelector('.home-section-name').innerHTML}</b>: ${_lowerFirst(a.querySelector('.home-section-desc').innerHTML)}`;
  const lines = (id, hrefs) => [...document.querySelectorAll(`.home-menu [data-group="${id}"] .home-section-link`)]
    .filter(a => a.offsetParent && (!hrefs || hrefs.includes(a.getAttribute('href')))).map(line).join('<br>');
  const row  = href => `#menuList a[href="${href}"]`;
  const mine = ['notifications.html', 'profile.html'];
  const you  = (hrefs, text) => ({ el: hrefs.map(row), prep: () => openMenu('you'), text });
  return [
    { el: '#menuBar', prep: closeMenu, text: t('The <b>menu</b>: tap an entry to see its pages, then the one you want. A tap outside closes it.') },
    ..._MENU_TABS.filter(x => x.id !== 'you').map(x => x.pages().length > 1
      ? { el: '#menuList', prep: () => openMenu(x.id), text: lines(x.id) }
      : { el: `#menuBar [data-tab="${x.id}"]`, prep: closeMenu, text: lines(x.id) }),
    ...getCurrentUser() ? [you(['account.html'], account), you(mine, lines('you', mine))] : [you(['sign-in.html'], account)],
    { el: '#menuList .menu-settings', prep: () => openMenu('you'), text: t('The <b>theme</b>, the <b>text size</b> and the <b>language</b>: the list stays open while you try them. <b>Home</b>, on top of it, is this page.') },
  ];
}
const _lowerFirst = s => s[0].toLowerCase() + s.slice(1);

function startHomeTour() {
  const signedIn = !!getCurrentUser();
  const account = signedIn
    ? IS_BETA ? t('Your <b>account</b>: tick the boxes you own, and <b>My boxes</b> in the draw pool then draws only villains you have. Your online games and how you sign in are here too.') : t('Your <b>account</b>: pick an avatar (one of the images, or build your own) and tick the boxes you own: <b>My boxes</b> in the draw pool then draws only villains you have.')
    : t('<b>Sign in</b> with Discord or Google and pick a nickname: the name the others see, on the Leaderboard too. You can browse everything without an account; you need one to record or claim a game.');
  // A section's step: "<b>Villains</b>: how each villain does…", its card's text.
  const step = href => {
    const card = document.querySelector(`.home-start.release-only a[href="${href}"]`);
    const desc = card.querySelector('.home-section-desc').textContent;
    return { el: `.nav-links a[href="${href}"]`,
             text: `<b>${_esc(card.querySelector('.home-section-name').textContent)}</b>: ${_esc(_lowerFirst(desc))}` };
  };
  startTour([
    { el: ['.home-actions .qr-btn', '#installBtn'], prep: closeMenu, text: t('DiVilytics is made for the table: it works in any phone\'s browser. <b>📲 Install</b>, when your browser offers it, puts it on your home screen, full screen like an app; the QR code\'s icon shares it with the others.') },
    ...IS_BETA ? _homeMenuSteps(account) : [..._HOME_SECTIONS.map(step), { el: '#navAuth', text: account }],
  ], { id: 'home', onEnd: closeMenu });
  if (signedIn) markTourSeen('home-account');
  _homeTourBtn();
}

// The ⓘ's tour id, so that it glows: 'home-account' once signed in, if the tour
// was seen signed out only.
function _homeTourBtn() {
  const btn = document.getElementById('homeTourBtn');
  btn.dataset.tour = getCurrentUser() && tourSeen('home') && !tourSeen('home-account') ? 'home-account' : 'home';
  btn.classList.toggle('tour-new', !tourSeen(btn.dataset.tour));
}

initAuth(() => _homeTourBtn()).then(() => _homeTourBtn());

