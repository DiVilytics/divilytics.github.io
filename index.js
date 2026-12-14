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
// The card under the F.A.Q. says when the last update was, and shows a dot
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
// Show me around (ⓘ by Share): the menu's pages one by one, then the account
// and the tutorial (tour.js). It starts on its own on the first visit; signed
// in for the first time after that, only the account step does ('home-account').
// Never over the nickname sheet of a new account (next visit, then).
const _navStep = (href, text) => ({ el: `.nav-links a[href="${href}"]`, text });
const _accountStep = signedIn => ({ el: '#navAuth', text: signedIn
  ? t('Your <b>account</b>: your page, your boxes, the language and the theme.')
  : t('<b>Sign in</b> to save your games and see your own stats. The language and the theme are here too.') });

function startHomeTour() {
  const signedIn = !!getCurrentUser();
  if (signedIn) { try { localStorage.setItem('divilytics_tour_seen_home-account', '1'); } catch (_) {} }
  startTour([
    _navStep('new-game.html',    t('<b>New Game</b>: draw the villains, time the game and save it.')),
    _navStep('tournaments.html', t('<b>Tournaments</b>: tables drawn for you, results and standings.')),
    _navStep('game-log.html',    t('<b>Game Log</b>: every recorded game. Search a player or a place.')),
    _navStep('leaderboard.html', t('<b>Leaderboard</b>: villains and players ranked by wins.')),
    _navStep('villains.html',    t('<b>Villains</b>: how each one does, with its guide and cards.')),
    _navStep('players.html',     t('<b>Player</b>: anyone\'s stats and achievements.')),
    _navStep('charts.html',      t('<b>Charts</b>: game length, speed to win, matchups and more.')),
    _accountStep(signedIn),
    { el: '.home-tutorial-link', text: t('The <b>tutorial</b> goes step by step. ⓘ shows this tour again.') },
  ], { id: 'home' });
}

function _autoHomeTour(user) {
  if (document.getElementById('nicknameOverlay')?.classList.contains('open')) return;
  if (!tourSeen('home')) return startHomeTour();
  if (user && !tourSeen('home-account')) startTour([_accountStep(true)], { id: 'home-account' });
}

initAuth(user => { if (user && getCurrentProfile()) _autoHomeTour(user); })
  .then(({ user, profile }) => { if (!user || profile) _autoHomeTour(user); });

