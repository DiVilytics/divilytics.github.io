// Upload games (games-csv.js): reading the CSV and checking a file, as the
// Account page does before anything is uploaded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const VILLAINS = ['Ursula', 'Jafar', 'Hades', 'Scar', 'Captain Hook [I2E]'];
const s = load(['ui.js', 'solo.js', 'game-card.js', 'games-csv.js'], {
  ONLINE_APPS: { 'villainous-online': 'Villainous Online' },
  getCurrentProfile: () => ({ nickname: 'Norrell' }),
  loadCharacters: async () => VILLAINS.map(name => ({ name })),
  document: { addEventListener() {}, querySelectorAll: () => [], getElementById: () => null },
  window: {}, localStorage: { getItem: () => null, setItem() {} }, navigator: {},
});

// Values from the sandbox are of another realm: compared as plain JSON.
const eq = (actual, expected, msg) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);

const HEAD = s.GAMES_CSV_HEADER.join(',');
// A file from rows of { id, date, villain, seat, winner, player, ... }.
const csv = rows => [HEAD, ...rows.map(r => [r.id ?? '1', r.date ?? '2026-11-02 20:30', r.zone ?? 'Europe/Rome', r.location ?? 'Home',
  r.dur ?? '', r.rounds ?? '', r.player ?? '', r.villain, r.seat ?? '', r.winner ?? 'no', r.solo ?? 'no', r.level ?? '', r.rules ?? ''].join(','))].join('\n');
const game = (id, extra = {}) => [
  { id, villain: 'Ursula', seat: '1', winner: 'yes', player: 'Norrell', ...extra },
  { id, villain: 'Jafar', seat: '2', ...extra },
];

test('parseCsv: quotes, line breaks inside, CRLF, a BOM and blank lines', () => {
  const rows = s.parseCsv('﻿a,"b, c","say ""hi"""\r\n\r\n1,"two\nlines",3\n');
  eq(rows.map(r => r.cells), [['a', 'b, c', 'say "hi"'], ['1', 'two\nlines', '3']]);
  eq(rows.map(r => r.line), [1, 3]);
});

test('csvField quotes only what needs it, and reads back the same', () => {
  assert.equal(s.csvField('Home'), 'Home');
  const tricky = 'Bar "Il Covo", Rome\nupstairs';
  eq(s.parseCsv(s.csvField(tricky))[0].cells, [tricky]);
});

test('dates: a day alone, a real time in its zone, no impossible ones', () => {
  eq(s._csvParseDate('2026-11-02'), { played_at: '2026-11-02T00:00:00.000Z', time_unknown: true, future: false });
  assert.equal(s._csvParseDate('2026-11-02 20:30', 'Europe/Rome').played_at, '2026-11-02T19:30:00.000Z');
  assert.equal(s._csvParseDate('2026-07-02 20:30', 'Europe/Rome').played_at, '2026-07-02T18:30:00.000Z');   // summer time
  assert.equal(s._csvParseDate('2026-02-30'), undefined);
  assert.equal(s._csvParseDate('2026-03-29 02:30', 'Europe/Rome'), undefined);   // the hour skipped
  assert.equal(s._csvParseDate('02/11/2026'), undefined);
  assert.equal(s._csvParseDate('2099-01-01').future, true);
});

test('a good file: two games, the play order, you on your villain', async () => {
  const r = await s.checkGamesCsv(csv([...game('1'), ...game('2', { seat: '' })]));
  eq(r.errors, []);
  assert.equal(r.games.length, 2);
  assert.equal(r.mine, 2);
  eq(r.games[0].seats.map(x => [x.character, x.position, x.is_winner, x.mine]),
    [['Ursula', 0, true, true], ['Jafar', 1, false, false]]);
  eq(r.games[1].seats.map(x => x.position), [null, null]);
  assert.equal(r.games[0].game.played_at, '2026-11-02T19:30:00.000Z');
});

test('a solo game: one row, its level, rounds within the level', async () => {
  const ok = await s.checkGamesCsv(csv([{ villain: 'Hades', winner: 'yes', solo: 'yes', level: 'Easy', rounds: '10' }]));
  eq(ok.errors, []);
  assert.equal(ok.games[0].game.variant, 'solo');
  const bad = await s.checkGamesCsv(csv([{ villain: 'Hades', solo: 'yes', level: 'Easy', rounds: '99' }]));
  assert.match(bad.errors[0][1], /Rounds must be a whole number from 1 to/);
});

test('the header must be exact', async () => {
  const r = await s.checkGamesCsv('Game ID,Date\n1,2026-11-02');
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0][1], /^The first row must be exactly/);
});

test('each mistake is reported on its line', async () => {
  const cases = [
    [[{ villain: 'Ursula', winner: 'yes' }, { villain: 'Ursula' }], /each player must use a different villain/],
    [[{ villain: 'Ursula', winner: 'yes' }, { villain: 'Jafar', winner: 'yes' }], /exactly one winner/],
    [[{ villain: 'Ursula', winner: 'yes' }], /a game has 2 to 6 players/],
    [[{ villain: 'Mickey', winner: 'yes' }, { villain: 'Jafar' }], /Mickey is not a DiVilytics villain/],
    [[{ villain: 'Ursula', winner: 'maybe' }, { villain: 'Jafar' }], /Winner must be yes or no/],
    [game('1', { date: '2026-02-30' }), /is not a date/],
    [game('1', { zone: 'Mars/Olympus' }), /is not a time zone/],
    [[{ villain: 'Ursula', seat: '1', winner: 'yes' }, { villain: 'Jafar', seat: '1' }], /Seat is the play order/],
    [[{ villain: 'Ursula', winner: 'yes', location: 'A' }, { villain: 'Jafar', location: 'B' }], /different values in Location/],
    [game('1', { rules: 'chess' }), /is not a rule set/],
    [[{ villain: 'Ursula', winner: 'yes', rules: 'competitive' }, { villain: 'Jafar', rules: 'competitive' }, { villain: 'Hades', rules: 'competitive' }], /competitive is for 2 players/],
  ];
  for (const [rows, re] of cases) {
    const r = await s.checkGamesCsv(csv(rows));
    assert.ok(r.errors.some(([, m]) => re.test(m)), `${re}: got ${JSON.stringify(r.errors)}`);
  }
});

test('the Game Log\'s file: nobody named, no place, time or id; oldest first; Upload games refuses it', async () => {
  const seat = (character, position, is_winner, user_id = 'user-1') => ({ character, position, is_winner, user_id });
  const rows = s.gameLogCsvRows([
    { id: 'game-id-2', played_at: '2026-11-02T23:30:00.000Z', time_zone: 'Europe/Rome', location: 'Home', source: 'divilytics', duration_minutes: 60, num_turns: null, rules: { preset: 'wtia' }, tournament: true, seats: [{ ...seat('Jafar', 1, false), is_ai: true }, seat('Ursula', 0, true)] },
    { id: 'game-id-3', played_at: null, source: 'bgg-dentyne', rules: null, tournament: false, seats: [seat('Hades', null, true), seat('Scar', null, false)] },
    { id: 'game-id-1', played_at: '2026-11-01T00:00:00.000Z', time_unknown: true, source: 'villainous-italia', rules: null, tournament: false, seats: [seat('Scar', 0, false), seat('Hades', 1, true)] },
  ]);
  eq(rows.slice(1).map(r => r.join(',')), [
    '1,2026-11-01,,,Scar,1,no,no,,no,Villainous Italia', '1,2026-11-01,,,Hades,2,yes,no,,no,Villainous Italia',
    '2,2026-11-03,60,,Ursula,1,yes,no,wtia,yes,DiVilytics', '2,2026-11-03,60,,Jafar,2,no,yes,wtia,yes,DiVilytics',
    '3,,,,Hades,,yes,no,,no,BoardGameGeek', '3,,,,Scar,,no,no,,no,BoardGameGeek',
  ]);
  const text = rows.map(r => r.map(s.csvField).join(',')).join('\n');
  assert.doesNotMatch(text, /user-1|game-id|Home|\d:\d/);
  assert.equal((await s.checkGamesCsv(text)).errors.length, 1);
});
