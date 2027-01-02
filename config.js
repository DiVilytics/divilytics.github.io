// Centralized constants. Loaded before db.js so the Supabase client can pick
// up the credentials, and before any page script that needs paging or live-
// game persistence keys.

// ── SUPABASE ─────────────────────────────────────────────────────────────────
const SUPABASE_URL      = 'https://qmeqdrzgsyiacwxjpdjk.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFtZXFkcnpnc3lpYWN3eGpwZGprIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4NzY3MDIsImV4cCI6MjA5MjQ1MjcwMn0.600_RzDrvlimAXLxNZrnzR1ieymPPwxavdkdM4h3wpU';

// Notifications on a device (push.js): the public half of the key the Edge
// Function "push" signs with.
const PUSH_PUBLIC_KEY = 'BEewk8A0xZeiItLVoEZsoGc-vb-EmG_Oi24D1yN3YrvpbHQfeukzKjnaAkogjZtarN13BWXZNgdg75mYEFAxRcw';

// ── VERSION ──────────────────────────────────────────────────────────────────
// The deploy's version, stamped by the Pages workflow (.github/stamp.py) on the
// published copy, as it stamps every page's scripts and stylesheet: the data
// files carry it too (db.js), so a browser never mixes two releases.
const ASSET_VERSION = 'dev';

// ── PAGINATION ───────────────────────────────────────────────────────────────
// Lists of game cards: the first ones, then Load more adds more at a time.
// The Game Log, where you scroll to look for a game: 20, then 40. A player's
// page, whose lists close it: 10, then 20 (each list on its own).
const GAMES_FIRST = 20, GAMES_MORE = 40;
const PF_GAMES_FIRST = 10, PF_GAMES_MORE = 20;

// ── BETA ─────────────────────────────────────────────────────────────────────
// The beta (IS_BETA, lang.js) shares the browser's storage with the site: its
// game in progress and its New Game draft are kept under keys of their own.
const STORAGE_SCOPE = IS_BETA ? '_beta' : '';

// ── ONLINE APPS ──────────────────────────────────────────────────────────────
// The online games whose players can link to DiVilytics, each with its page
// (connect.html?app=<id>, connect.js); the id is its games' source.
const ONLINE_APPS = {
  'digital-villainous': 'Digital Villainous',
  'villainous-online':  'Villainous Online',
};
// Its name in a link, as its players know it.
const ONLINE_APP_ALIAS = { 'villainous-on-render': 'villainous-online' };
// The ones to link to: Digital Villainous on the beta only, for now.
const openOnlineApps = () => Object.keys(ONLINE_APPS).filter(id => IS_BETA || id !== 'digital-villainous');
// The one a link names (?app=…), undefined when none or not open here.
const onlineAppInLink = () => {
  const id = new URLSearchParams(location.search).get('app');
  return openOnlineApps().find(a => a === (ONLINE_APP_ALIAS[id] || id));
};

// ── LIVE GAME PERSISTENCE ────────────────────────────────────────────────────
// Key under which an in-progress recorded game is parked in localStorage,
// and how long a snapshot stays valid before we discard it as stale.
const LIVE_GAME_KEY        = 'divilytics_live_game' + STORAGE_SCOPE;
const LIVE_GAME_MAX_AGE_MS = 48 * 60 * 60 * 1000;   // 48h: a paused game since its last save, a running one since it started

// ── STATIC DATA ──────────────────────────────────────────────────────────────
const DATA_OBJECTIVES_URL    = 'asset/data/objectives.json';
const DATA_FAQ_URL           = 'asset/data/faq.json';
// English F.A.Q.: MetaCross's All Cards' Unofficial Errata and Clarifications,
// generated from its PDF by parse_errata.py (DiVilytics-Sync). Never edit by hand.
const DATA_STRATEGIES_URL    = 'asset/data/strategies.json';   // a villain's page
const DATA_ERRATA_URL        = 'asset/data/errata.json';
const DATA_TOURNAMENT_HELP_URL = 'asset/data/tournament-help.json';   // Tournament options (the ⓘ sheet)
// What's new: one for both; a week marked "beta": true shows on the beta only (loadChangelog).
const DATA_CHANGELOG_URL     = 'asset/data/changelog.json';
const DATA_GUIDES_URL        = 'asset/data/villain-guides.json';
const DATA_DECKS_URL         = 'asset/data/villain-decks.json';
const DATA_COMMUNITY_TOURS_URL = 'asset/data/community-tournaments.json';
// Card names per language; English has no file (the deck data is English).
const DATA_CARD_NAMES_URL    = 'asset/data/card-names.{lang}.json';
const DATA_CARD_TEXTS_URL    = 'asset/data/card-texts.{lang}.json';
const DATA_BOX_INFO_URL      = 'asset/data/box-info.json';
// A character reprinted into another box (identical rules, not a [TAG]
// rework) without fragmenting its stats: name -> array of additional box
// names it also physically appears in, alongside its primary `characters.box`.
const DATA_CHARACTER_EXTRA_BOXES_URL = 'asset/data/character-extra-boxes.json';
