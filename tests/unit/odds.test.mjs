// New Game's chances to win (strength.js: oddsFit, oddsAt), on made-up games
// whose answer is known.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../load.mjs';

const s = load(['strength.js']);
const sum = xs => xs.reduce((a, b) => a + b, 0);

// n games of these villains in this order, the winner by index (a function of
// the game's number), from a source.
const games = (n, villains, winner, source = 'divilytics') => Array.from({ length: n }, (_, g) => ({
  source, seats: villains.map((character, i) => ({ character, position: i, is_winner: i === winner(g) })),
}));

test('the chances add up to 1, in any order and at any size', () => {
  const odds = s.oddsFit([...games(40, ['Ursula', 'Jafar', 'Hades'], g => g % 3), ...games(30, ['Scar', 'Yzma'], g => g % 2)]);
  for (const table of [['Ursula', 'Jafar'], ['Jafar', 'Ursula', 'Hades'], ['Scar', 'Yzma', 'Ursula', 'Hades', 'Jafar', 'Gaston']]) {
    const p = s.oddsAt(odds, table);
    assert.equal(p.length, table.length);
    assert.ok(Math.abs(sum(p) - 1) < 1e-9);
    assert.ok(p.every(x => x > 0 && x < 1));
  }
});

test('a villain that wins more gets the better chance, whatever the seat', () => {
  // Ursula wins two games out of three against Jafar, half of them from each seat.
  const odds = s.oddsFit([
    ...games(30, ['Ursula', 'Jafar'], g => (g % 3 ? 0 : 1)),
    ...games(30, ['Jafar', 'Ursula'], g => (g % 3 ? 1 : 0)),
  ]);
  const [u, j] = s.oddsAt(odds, ['Ursula', 'Jafar']);
  assert.ok(u > 0.55 && u < 0.75, `Ursula ${u}`);
  assert.ok(Math.abs(s.oddsAt(odds, ['Jafar', 'Ursula'])[1] - u) < 0.05);   // the seats are even here
  assert.ok(u > j);
});

test('the first seat\'s edge comes from the play order', () => {
  // The same two villains, the first player winning 70% of the games.
  const odds = s.oddsFit([
    ...games(50, ['Ursula', 'Jafar'], g => (g % 10 < 7 ? 0 : 1)),
    ...games(50, ['Jafar', 'Ursula'], g => (g % 10 < 7 ? 0 : 1)),
  ]);
  const [first] = s.oddsAt(odds, ['Ursula', 'Jafar']);
  const [first2] = s.oddsAt(odds, ['Jafar', 'Ursula']);
  assert.ok(first > 0.6 && first2 > 0.6, `${first} ${first2}`);
});

test('Villainous Italia\'s play order isn\'t trusted: its games teach no seat edge', () => {
  const odds = s.oddsFit([
    ...games(50, ['Ursula', 'Jafar'], () => 0, 'villainous-italia'),
    ...games(50, ['Jafar', 'Ursula'], () => 0, 'villainous-italia'),
  ]);
  const [a] = s.oddsAt(odds, ['Ursula', 'Jafar']);
  assert.ok(Math.abs(a - 0.5) < 0.05, `${a}`);
});

test('a villain with no games counts as average', () => {
  const odds = s.oddsFit(games(20, ['Ursula', 'Jafar'], g => g % 2));
  const p = s.oddsAt(odds, ['Ursula', 'Mickey']);
  assert.ok(Math.abs(p[0] - p[1]) < 0.1, JSON.stringify(p));
});

test("the fit's fingerprint: the same for the same code, another for changed code", () => {
  const m = s.oddsModel();
  assert.match(m, /^[0-9a-z]+$/);
  assert.equal(load(['strength.js']).oddsModel(), m);
  // The night's chances come from the release's code: a change in the fit
  // (here one of its defaults) gives another fingerprint, so a page with it
  // fits its own instead.
  const other = load(['strength.js']);
  other.STRENGTH_DEFAULTS.__changed = 1;
  assert.notEqual(other.oddsModel(), m);
});
