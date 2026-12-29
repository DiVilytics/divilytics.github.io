// ── AUDIO / MEDIA SESSION ──────────────────────────────────────────────────────
// Depends on: shared.js (liveGame), new-game.js (startLive, stopLive, bumpTurn)

const _bgAudio = document.getElementById('bgAudio');
let _audioCtx, _gainNode, _mediaReady = false;

function _initGain() {
  if (_audioCtx) return;
  _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const source = _audioCtx.createMediaElementSource(_bgAudio);
  _gainNode = _audioCtx.createGain();
  _gainNode.gain.value = 0.001; // near-silent; keeps iOS session alive without audible output
  source.connect(_gainNode);
  _gainNode.connect(_audioCtx.destination);
}

function _audioPlay() {
  _initGain();
  if (_audioCtx.state === 'suspended') _audioCtx.resume();
  _bgAudio.play()
    .then(() => {
      if (!_mediaReady) _setupMediaSession();
      navigator.mediaSession && (navigator.mediaSession.playbackState = 'playing');
    })
    .catch(() => {
      // Blocked without a tap (a running game shown on page load): ask for one,
      // full screen, so nobody locks the phone without the controls.
      if (liveGame.isRunning) document.getElementById('tapResume')?.classList.remove('hidden');
    });
}

// The tap the browser needs: hide the prompt and start the lock-screen controls.
function resumeLockScreen() {
  document.getElementById('tapResume')?.classList.add('hidden');
  if (liveGame.isRunning) _audioPlay();
}

function _audioPause() {
  _bgAudio.pause();
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
}

function _audioStop() {
  clearInterval(_metaInterval); _metaInterval = null;
  _bgAudio.pause();
  _bgAudio.currentTime = 0;
  _mediaReady = false;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = 'none';
    navigator.mediaSession.setActionHandler('previoustrack', null);
    navigator.mediaSession.setActionHandler('nexttrack', null);
  }
}

function _updateMediaMetadata() {
  if (!_mediaReady || !('mediaSession' in navigator)) return;
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const icon = dark ? 'asset/logos/logo-b.png' : 'asset/logos/logo-w.png';
  // const icon = new URL(dark ? 'asset/logos/logo-b.png' : 'asset/logos/logo-w.png', location.href).href;  // not working for some reason!
  const lines = liveMediaLines();   // the round; the location: the villains (Solo: the last roll; new-game-live.js)
  // After the round, the minutes played rounded up (0:10 is 1m, 42:10 is 43m;
  // paused, the time it stopped at). Set again only when a line changes, so
  // once a minute at most.
  const ms = liveGame.isRunning ? liveGame.elapsedMs : liveGame.exactDurMs || 0;
  const title = `${lines.title} | ${fmtDuration(Math.max(1, Math.ceil(ms / 60000)))}`;
  const album = `DiVilytics | ${t('New Game')}`;
  const key = [title, lines.artist, album, icon].join('\n');
  if (key !== _metaKey) {
    _metaKey = key;
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist: lines.artist,
      album,
      artwork: [
        { src: icon, sizes: '96x96',  type: 'image/png' },
        { src: icon, sizes: '512x512', type: 'image/png' },
      ]
    });
  }
  _updatePositionState();
}

function _updatePositionState() {
  if (!_mediaReady || !('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  if (!liveGame.isRunning) return;
  const position = liveGame.elapsedMs / 1000;
  navigator.mediaSession.setPositionState({
    duration: position,  // duration = position does not seem to be a problem! (the bar full, -0:00 left)
    playbackRate: 1,
    position,
  });
}

function _setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  _mediaReady = true;
  _metaKey = null;
  _updateMediaMetadata();
  _registerMediaHandlers();
}

function _registerMediaHandlers() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.setActionHandler('play', () => {
    startLive(); // resumes game timer + plays audio via wrapped startLive
    // safety net: if game is active but audio died (e.g. iOS killed session), restart it
    if (liveGame.isRunning && _bgAudio.paused) _audioPlay();
  });
  navigator.mediaSession.setActionHandler('pause', () => {
    stopLive(); // pauses game timer + pauses audio via wrapped stopLive
  });
  _syncBackHandlers();
}

// "Back" on the lock screen (−) only when there's a round to go back to: at
// round 1 the handlers are removed, which disables or hides the button.
function _syncBackHandlers() {
  if (!_mediaReady || !('mediaSession' in navigator)) return;
  const back = liveGame.turns > 1 ? () => bumpTurn(-1) : null;
  for (const action of ['previoustrack', 'seekbackward']) {
    try { navigator.mediaSession.setActionHandler(action, back); } catch (_) {}
  }
  // + stops at a solo game's last round (the page's liveNextAllowed): only the
  // app's + ends it, so a game is never lost by accident from the lock screen.
  const nextOk = typeof liveNextAllowed !== 'function' || liveNextAllowed();
  const next = nextOk ? () => bumpTurn(1) : null;
  for (const action of ['nexttrack', 'seekforward']) {
    try { navigator.mediaSession.setActionHandler(action, next); } catch (_) {}
  }
}

// ── GAME EVENT HOOKS ──────────────────────────────────────────────────────────

let _metaInterval = null;   // every second while running: the bar, and the title's minutes
let _metaKey = null;        // the lines last set (_updateMediaMetadata)

liveGame.on('start', () => {
  _syncBackHandlers();
  if (liveGame.isRunning) {
    _audioPlay();
    if (!_metaInterval) _metaInterval = setInterval(_updateMediaMetadata, 1000);
  }
});

liveGame.on('stop', () => {
  _audioPause();
  clearInterval(_metaInterval); _metaInterval = null;
  _updateMediaMetadata();
});

liveGame.on('turnBump', () => {
  _updateMediaMetadata();
  _syncBackHandlers();
});

liveGame.on('close', () => {
  document.getElementById('tapResume')?.classList.add('hidden');
  _audioStop();
});

window.addEventListener('pagehide', _audioStop);

// ── THE SCREEN KEPT ON ────────────────────────────────────────────────────────
// A button over the live game's timer: while it's running and on
// screen, the phone doesn't lock by itself. Remembered on this device. Hidden
// where the browser can't.

const KEEP_AWAKE_KEY = 'divilytics_keep_awake';
let _wakeLock = null, _wakeAsked = false;
const _keepAwake = () => { try { return localStorage.getItem(KEEP_AWAKE_KEY) === '1'; } catch (_) { return false; } };

// A padlock, its shackle closed or swung open beside it (the two emoji look the
// same this small).
const _lockSVG = (shackle, x) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${shackle}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><rect x="${x}" y="11" width="14" height="10" rx="2.5" fill="currentColor"/></svg>`;
// It says what the screen does now, not what a tap would do.
function _paintWakeBtn(text) {
  const btn = document.getElementById('wakeBtn'), on = _keepAwake();
  btn.classList.toggle('on', on);
  btn.innerHTML = text || (on ? `${_lockSVG('M13 11V7a4 4 0 0 1 8 0v3', 3)} ${t('The screen stays on')}` : `${_lockSVG('M8 11V7a4 4 0 0 1 8 0v4', 5)} ${t('The screen locks by itself')}`);
}

// The lock as it should be now (the browser drops it whenever the page is
// hidden). False if it was refused: a phone saving its battery does.
async function _syncWakeLock() {
  const wanted = () => _keepAwake() && liveGame.isRunning && document.visibilityState === 'visible';
  if (!navigator.wakeLock || _wakeAsked) return true;
  if (!wanted()) { _wakeLock?.release().catch(() => {}); _wakeLock = null; return true; }
  if (_wakeLock) return true;
  _wakeAsked = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    _wakeLock = lock;
    lock.addEventListener('release', () => { if (_wakeLock === lock) _wakeLock = null; });
  } catch (_) { return false; } finally { _wakeAsked = false; }
  if (!wanted()) return _syncWakeLock();   // paused or turned off meanwhile
  return true;
}

async function toggleKeepAwake() {
  const set = on => { try { localStorage.setItem(KEEP_AWAKE_KEY, on ? '1' : '0'); } catch (_) {} _paintWakeBtn(); };
  set(!_keepAwake());
  if (await _syncWakeLock()) return;
  set(false);
  _paintWakeBtn(t('Not available now'));
  setTimeout(_paintWakeBtn, 4000);
}

if (navigator.wakeLock) {
  _paintWakeBtn();
  setVisible('wakeBtn', true);
  for (const e of ['start', 'stop', 'close']) liveGame.on(e, _syncWakeLock);
  document.addEventListener('visibilitychange', _syncWakeLock);
  document.addEventListener('pointerdown', _syncWakeLock);   // refused without a tap: at the first one
}
