// The numbers behind the rankings (stats-table.js): Δ Wins, the matchups
// between two villains, and the order and places of a ranking, on made-up
// records whose answer is known.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const s = load(['stats-table.js']);
const eq = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);   // across the sandbox's realm
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

// A record of n games at tables of k, w of them won: what the Leaderboard adds up.
const rec = (n, k, w) => ({ games: n, wins: w, exp: n / k, vari: n / k * (1 - 1 / k) });

test('Δ Wins: 0 as expected by chance, in standard deviations away from it', () => {
  near(s.chanceDelta(rec(10, 2, 5)), 0);
  near(s.chanceDelta(rec(10, 2, 8)), 3 / Math.sqrt(2.5));
  assert.ok(s.chanceDelta(rec(30, 3, 5)) < 0);
  assert.equal(s.chanceDelta({ games: 0, wins: 0, exp: 0, vari: 0 }), null);
  assert.equal(s.fmtChance(null), '-');
  assert.equal(s.fmtChance(1.25), '+1.3');
  assert.equal(s.fmtChance(0), '0.0');
});

// A game: its villains in seat order, the winner by name (null: none).
const game = (villains, winner) => ({ seats: villains.map(character => ({ character, is_winner: character === winner })) });

test('a pair counts its games together, the wins only when one of the two won', () => {
  const r = s.pairRecords([
    game(['Ursula', 'Jafar'], 'Ursula'),
    game(['Ursula', 'Jafar', 'Hades'], 'Hades'),   // won by a third: together, no win
    game(['Jafar', 'Ursula'], 'Jafar'),
    game(['Ursula', 'Ursula'], 'Ursula'),          // the same villain twice is no pair
  ]);
  eq(s.pairRecord(r, 'Ursula', 'Jafar'), { n: 3, w: 1, l: 1 });
  eq(s.pairRecord(r, 'Jafar', 'Ursula'), { n: 3, w: 1, l: 1 });
  eq(s.pairRecord(r, 'Hades', 'Ursula'), { n: 1, w: 1, l: 0 });
  eq(s.pairRecord(r, 'Ursula', 'Scar'), { n: 0, w: 0, l: 0 });
});

test('a matchup is winning or losing only past ±2, too few under 5 games won', () => {
  assert.equal(s.matchupClass({ n: 9, w: 3, l: 1 }), 'few');   // 4 games won by one of the two
  near(s.pairDelta(20, 5), 3);
  assert.equal(s.matchupClass({ n: 25, w: 20, l: 5 }), 'win');
  assert.equal(s.matchupClass({ n: 25, w: 5, l: 20 }), 'lose');
  assert.equal(s.matchupClass({ n: 25, w: 13, l: 12 }), 'even');
  // Δ exactly +2 is still even: "clearly" means past it.
  near(s.pairDelta(12, 4), 2);
  assert.equal(s.matchupClass({ n: 16, w: 12, l: 4 }), 'even');
});

test("a villain's matchups: every other villain once, in its group", () => {
  const games = [
    ...Array.from({ length: 10 }, () => game(['Ursula', 'Jafar'], 'Ursula')),   // 10-0: winning
    ...Array.from({ length: 10 }, () => game(['Ursula', 'Hades'], 'Hades')),    // 0-10: losing
    ...Array.from({ length: 6 }, (_, i) => game(['Ursula', 'Scar'], i % 2 ? 'Scar' : 'Ursula')),   // 3-3: even
    game(['Ursula', 'Yzma'], 'Yzma'),                                           // 0-1: too few
  ];
  const chars = ['Ursula', 'Jafar', 'Hades', 'Scar', 'Yzma', 'Gaston'].map(name => ({ name }));
  const m = s.matchupsOf(s.pairRecords(games), 'Ursula', chars);
  eq({ win: m.win.map(o => o.name), even: m.even.map(o => o.name), lose: m.lose.map(o => o.name), few: m.few.map(o => o.name) },
     { win: ['Jafar'], even: ['Scar'], lose: ['Hades'], few: ['Yzma', 'Gaston'] });
  eq(m.win[0], { name: 'Jafar', n: 10, w: 10, l: 0 });
});

const names = rows => rows.map(r => r.name);

test('% Wins: the same share puts more wins first, a loss weighs, no games last', () => {
  const rows = [
    { name: 'none',  games: 0, wins: 0 },
    { name: '0/5',   games: 5, wins: 0 },
    { name: '1/1',   games: 1, wins: 1 },
    { name: '0/1',   games: 1, wins: 0 },
    { name: '3/3',   games: 3, wins: 3 },
    { name: '5/10',  games: 10, wins: 5 },
  ];
  eq(names(s.sortStatRows(rows, 'pct')), ['3/3', '1/1', '5/10', '0/1', '0/5', 'none']);
});

test('Δ Wins ranks by Δ, a record without games last', () => {
  const rows = [
    { name: 'empty', ...rec(0, 2, 0) },
    { name: 'even',  ...rec(10, 2, 5) },
    { name: 'good',  ...rec(10, 2, 8) },
    { name: 'bad',   ...rec(10, 2, 1) },
  ];
  eq(names(s.sortStatRows(rows, 'chance')), ['good', 'even', 'bad', 'empty']);
});

test('Matchups ranks by winning minus losing, then even ones, their lean, the games', () => {
  const row = (name, win, even, lose, lean, games) => ({ name, games, mu: { win, even, lose, lean } });
  const rows = [
    row('a', 3, 5, 1, 0, 100),   // +2, 5 even
    row('b', 4, 2, 2, 0, 100),   // +2, 2 even
    row('c', 3, 5, 1, 2, 100),   // +2, 5 even, leaning to winning
    row('d', 3, 5, 1, 2, 200),   // the same as c, more games
    row('e', 0, 9, 0, 0, 100),   // 0
  ];
  const sorted = s.sortStatRows(rows, 'matchups');
  eq(names(sorted), ['d', 'c', 'a', 'b', 'e']);
  // A tie-break that orders two rows ranks them apart, but the games don't.
  eq(s.computeRanks(sorted, 'matchups'), [1, 1, 3, 4, 5]);
  assert.equal(s.statValueDisplay(rows[0], 'matchups'), '+2');
  assert.equal(s.statValueDisplay(row('f', 1, 0, 4, 0, 1), 'matchups'), '−3');
  assert.equal(s.statValueDisplay(rows[4], 'matchups'), '0');
});

test('equal values share a place, the next one skips', () => {
  const rows = s.sortStatRows([
    { name: 'a', games: 10, wins: 5 }, { name: 'b', games: 10, wins: 5 }, { name: 'c', games: 10, wins: 2 },
  ], 'count');
  eq(s.computeRanks(rows, 'count'), [1, 1, 3]);
});
