// ── AN ONLINE APP'S PAGE (connect.html?app=…, beta) ──────────────────────────
// One page per app of ONLINE_APPS (config.js), so the app can send its players
// straight to theirs: what linking does, step by step, and the code to paste
// there (or Sign in, which comes back here). Digital Villainous links an
// account with a one-time code (dv-link.js); Villainous on Render has none, so
// its code lasts (play-code.js). Without an app, or an unknown one: the list,
// as in Account.

const CONNECT_STEPS = {
  'digital-villainous': () => [
    t('Get a code here: it works once, for 30 minutes.'),
    t('Enter it in {app}: Settings, Link DiVilytics.', { app: 'Digital Villainous' }),
    t('Your games there become yours here too, past ones included.'),
  ],
  'villainous-on-render': () => [
    t('Get your code here: it doesn\'t expire.'),
    t('Paste it in {app}, where you enter your name. That browser remembers it.', { app: ONLINE_APPS['villainous-on-render'] }),
    t('The games you play from then on join your player page and your stats.'),
  ],
};
const CONNECT_BLOCKS = {
  'digital-villainous':   { id: 'dvSection',     render: () => renderDvLink() },
  'villainous-on-render': { id: 'playCodeBlock', render: () => renderPlayCode() },
};

const connectApp = Object.keys(ONLINE_APPS).find(id => id === new URLSearchParams(location.search).get('app'));

function renderConnect() {
  const root = document.getElementById('connectRoot');
  root.className = '';
  if (!connectApp) { root.innerHTML = onlineAppsHTML(); return; }
  const name = ONLINE_APPS[connectApp];
  document.getElementById('connectTitle').textContent = name;
  document.title = `DiVilytics | ${name}`;
  const block = CONNECT_BLOCKS[connectApp];
  root.innerHTML = `
    <ol class="connect-steps">${CONNECT_STEPS[connectApp]().map(s => `<li>${s}</li>`).join('')}</ol>
    ${getCurrentUser() ? `<div id="${block.id}"><div class="spinner">${t('Loading…')}</div></div>` : `
    <div class="connect-signin">
      <button class="btn btn-primary" type="button" onclick="goToSignIn()">${t('Sign in to get your code')}</button>
      <p class="acct-note">${t('Free, with Google or Discord.')}</p>
    </div>`}`;
  if (getCurrentUser()) block.render();
}

(async () => {
  await initAuth(() => renderConnect());
  renderConnect();
})();
