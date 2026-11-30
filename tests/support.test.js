import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { booksFor } from '../js/books.js';
import { GOAL } from '../js/game.js';
import { solutionStates } from '../js/problems.js';
import { displayBooks, supportState, SUPPORT_COLORS } from '../js/support.js';
import { createStore, SAVE_KEY } from '../js/storage.js';

const load = name => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const puzzles = [...load('shelf_puzzles').puzzles, ...load('shelf_daily_puzzles').puzzles];

test('support checks all 11 ascending connections, including isolated correct end books', () => {
  assert.deepEqual(supportState(GOAL).links, Array(11).fill(true));
  assert.equal(supportState([...GOAL].reverse()).count, 0);
  assert.deepEqual(supportState([...GOAL].reverse()).linkedBooks, new Set());
  const books = [1, 3, 4, 5, 9, 2, 10, 6, 7, 8];
  const result = supportState(books);
  assert.deepEqual(result.links, [true, false, true, true, false, false, false, false, true, true, false]);
  assert.equal(result.count, 5);
  assert.deepEqual(result.linkedBooks, new Set([1, 3, 4, 5, 6, 7, 8]));
  assert.deepEqual(result.groups, [[1], [3, 4, 5], [6, 7, 8]]);
  const displayed = displayBooks(books, booksFor(puzzles[0]), true);
  assert.equal(displayed[1].color, 'mint');
  for (const rank of [3, 4, 5]) assert.equal(displayed[rank].color, 'blue');
  for (const rank of [6, 7, 8]) assert.equal(displayed[rank].color, 'yellow');
  const ends = supportState([1, 9, 7, 5, 3, 8, 6, 4, 2, 10]);
  assert.equal(ends.count, 2);
  assert.deepEqual(ends.linkedBooks, new Set([1, 10]));
});

test('correct adjacent pairs are recognized anywhere; full color does not imply completion', () => {
  const shifted = [6, 7, 8, 9, 10, 1, 2, 3, 4, 5];
  const result = supportState(shifted);
  assert.equal(result.count, 8);
  assert.equal(result.linkedBooks.size, 10);
  assert.notDeepEqual(shifted, GOAL);
});

test('all 725 puzzle paths retain fixed ranks and bindings without modifying the problem or original designs', () => {
  for (const puzzle of puzzles) {
    const designs = booksFor(puzzle);
    const original = structuredClone({ puzzle, designs });
    for (const books of solutionStates(puzzle)) {
      const supported = displayBooks(books, designs, true);
      const state = supportState(books);
      assert.equal(state.links.length, 11);
      for (const [index, rank] of books.entries()) {
        const linked = (index === 0 && rank === 1) || (index === 9 && rank === 10)
          || books[index - 1] === rank - 1 || books[index + 1] === rank + 1;
        assert.equal(supported[rank].code, String(rank));
        if (linked) assert.ok(SUPPORT_COLORS.includes(supported[rank].color));
        else assert.equal(supported[rank].color, 'book-muted');
        assert.equal(supported[rank].height, designs[rank].height);
        assert.equal(supported[rank].letter, '');
      }
      assert.deepEqual(new Set(state.groups.flat()), state.linkedBooks);
      const groupColors = state.groups.map(group => {
        const color = supported[group[0]].color;
        assert.ok(group.every(rank => supported[rank].color === color));
        return color;
      });
      assert.equal(new Set(groupColors).size, state.groups.length);
      assert.equal(displayBooks(books, designs, false), designs);
      if (state.count === 11) assert.deepEqual(books, GOAL);
    }
    assert.equal(supportState(solutionStates(puzzle).at(-1)).count, 11);
    assert.deepEqual({ puzzle, designs }, original);
  }
});

test('six distinct colors cover the maximum six supported groups, including both end singletons', () => {
  const books = [1, 4, 5, 8, 9, 2, 3, 6, 7, 10];
  const state = supportState(books);
  assert.deepEqual(state.groups, [[1], [4, 5], [8, 9], [2, 3], [6, 7], [10]]);
  const displayed = displayBooks(books, booksFor(puzzles[0]), true);
  assert.equal(new Set(state.groups.map(group => displayed[group[0]].color)).size, 6);
});

test('support preference defaults off in old saves and persists without changing records or attempts', () => {
  const old = { version: 2, settings: { animation: false }, records: { 'SP-1001': { solved: true, attempts: 2 } },
    daily: { '2026-11-25': { id: 'DAILY-0001', assisted: true } }, attempts: { 'SP-1001': { id: 'SP-1001', snapshot: { moves: [[0, 1, 1]], cursor: 1 } } }, lastPlayed: 'SP-1001' };
  const values = new Map([[SAVE_KEY, JSON.stringify(old)]]);
  const storage = () => ({ getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) });
  const store = createStore(storage);
  assert.equal(store.data.settings.supportMode, false);
  assert.equal(values.get(SAVE_KEY), JSON.stringify(old));
  store.data.settings.supportMode = true;
  store.save();
  const restored = createStore(storage);
  assert.equal(restored.data.settings.supportMode, true);
  assert.deepEqual(restored.data.records, old.records);
  assert.deepEqual(restored.data.daily, old.daily);
  assert.deepEqual(restored.data.attempts, old.attempts);
  assert.equal(restored.data.lastPlayed, old.lastPlayed);
  assert.equal(restored.data.settings.animation, false);
});
