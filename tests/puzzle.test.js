import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { booksFor } from '../js/books.js';
import { dailyPuzzle, dailyStreaks, dateLabel, makeDailySchedule, millisecondsUntilTokyoMidnight, recentDailyPuzzles, shareText, tokyoDate } from '../js/daily.js';
import { applyMove, Game, GOAL, insertionGaps, selectBook } from '../js/game.js';
import { catalogFrom, dailyBankFrom, solutionStates } from '../js/problems.js';
import { createStore, openAttempt, recordFinish, recordViewed, SAVE_KEY } from '../js/storage.js';
import { SOUND_DEFAULTS } from '../js/sound-design.js';

const load = name => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const catalog = catalogFrom(load('shelf_puzzles'));
const dailyBank = dailyBankFrom(load('shelf_daily_puzzles'));
const config = load('daily-schedule');
const schedule = makeDailySchedule(dailyBank.puzzles, config);
const allPuzzles = [...catalog.puzzles, ...dailyBank.puzzles];

test('725 unique-path puzzles have the required distribution and valid, distinct arrangements', () => {
  assert.equal(catalog.puzzles.length, 360);
  assert.equal(dailyBank.puzzles.length, 365);
  assert.deepEqual([...catalog.chapters.keys()], [2, 3, 4, 5]);
  for (const [moves, chapter] of catalog.chapters) {
    for (const level of ['easy', 'normal', 'hard']) {
      const group = chapter.filter(puzzle => puzzle.relative_difficulty === level);
      assert.equal(group.length, 30);
      assert.deepEqual(group, catalog.puzzles.filter(puzzle => puzzle.min_moves === moves && puzzle.relative_difficulty === level));
    }
  }
  assert.deepEqual([3, 4, 5].map(moves => dailyBank.puzzles.filter(puzzle => puzzle.min_moves === moves).length), [180, 150, 35]);
  assert.equal(new Set(allPuzzles.map(puzzle => puzzle.id)).size, 725);
  const arrangements = new Set();
  for (const puzzle of allPuzzles) {
    assert.deepEqual([...puzzle.books].sort((a, b) => a - b), GOAL, puzzle.id);
    assert.equal(puzzle.optimal_paths, 1, puzzle.id);
    assert.equal(puzzle.optimal_first_states, 1, puzzle.id);
    assert.equal(solutionStates(puzzle).length - 1, puzzle.min_moves, puzzle.id);
    const initial = puzzle.books.join(',');
    const reverseComplement = [...puzzle.books].reverse().map(rank => GOAL.length + 1 - rank).join(',');
    const canonical = initial < reverseComplement ? initial : reverseComplement;
    assert.ok(!arrangements.has(canonical), `Duplicate or reverse-complement position: ${puzzle.id}`);
    arrangements.add(canonical);
  }
});

test('valid moves produce 130 distinct neighbors and preserve each book', () => {
  for (const books of [GOAL, [6, 10, 2, 9, 4, 7, 1, 3, 5, 8]]) {
    const neighbors = new Set();
    for (const count of [1, 2]) {
      for (let from = 0; from <= books.length - count; from++) {
        const gaps = insertionGaps(books.length, from, count);
        assert.equal(gaps.size, books.length - count);
        for (const to of gaps.values()) {
          const next = applyMove(books, from, count, to);
          assert.ok(next);
          assert.deepEqual(next.slice(to, to + count), books.slice(from, from + count));
          assert.deepEqual([...next].sort((a, b) => a - b), GOAL);
          neighbors.add(next.join());
        }
      }
    }
    assert.equal(neighbors.size, 130);
  }
});

test('moves to both ends, invalid inputs, and one or two contiguous selected books', () => {
  assert.deepEqual(applyMove(GOAL, 0, 2, 8), [3, 4, 5, 6, 7, 8, 9, 10, 1, 2]);
  assert.deepEqual(applyMove(GOAL, 9, 1, 0), [10, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const [from, count, to] of [[2, 1, 2], [-1, 1, 2], [2, 1, -1], [2, 0, 0],
    [2, 3, 3], [9, 2, 0], [1, 2, 9], [1, 2, 1.5]]) {
    assert.equal(applyMove(GOAL, from, count, to), null);
  }
  assert.deepEqual(selectBook([5], 3), [3]);
  assert.deepEqual(selectBook([5], 4), [4, 5]);
  assert.deepEqual(selectBook([4, 5], 6), [6]);
  assert.deepEqual(selectBook([4, 5], 4), [5]);
  assert.deepEqual(selectBook([5], 5), []);
});

test('undo, redo, branching, restoration and a different valid solution', () => {
  const puzzle = catalog.byId.get('SP-1003');
  const game = new Game(puzzle.books);
  assert.equal(game.move(8, 2, 8), false);
  assert.equal(game.cursor, 0);
  assert.ok(game.move(8, 2, 6)); // Moves 4 and 8 instead of 9 and 10 to reach the same state.
  assert.deepEqual(game.books, puzzle.solution[0].state);
  const [first, second] = puzzle.solution;
  assert.ok(game.move(second.from_index, second.count, second.to_index));
  assert.equal(game.complete, true);
  assert.equal(game.cursor, puzzle.min_moves);
  assert.equal(game.move(0, 1, 1), false);
  assert.ok(game.step(-1));
  assert.deepEqual(game.books, first.state);
  const resumed = new Game(puzzle.books, game.snapshot());
  assert.ok(resumed.step(1));
  assert.deepEqual(resumed.books, GOAL);
  assert.ok(resumed.step(-1));
  assert.ok(resumed.move(0, 1, 1));
  assert.equal(resumed.complete, false);
  assert.equal(resumed.step(1), false);
  assert.equal(resumed.moves.length, 2);
  resumed.reset();
  assert.equal(resumed.cursor, 0);
  assert.deepEqual(resumed.books, puzzle.books);
});

test('the move limit stops new moves and redo while preserving older attempts', () => {
  const puzzle = catalog.byId.get('SP-1001');
  const limit = puzzle.min_moves;
  const game = new Game(puzzle.books, undefined, limit);
  for (let turn = 0; turn < limit; turn++) assert.ok(game.move(0, 1, 1));
  assert.equal(game.complete, false);
  assert.equal(game.canMove, false);
  const capped = game.snapshot();
  assert.equal(game.move(0, 1, 1), false);
  assert.deepEqual(game.snapshot(), capped);

  const oldGame = new Game(puzzle.books, capped);
  assert.ok(oldGame.move(0, 1, 1));
  const restored = new Game(puzzle.books, oldGame.snapshot(), limit);
  assert.deepEqual(restored.snapshot(), oldGame.snapshot());
  assert.equal(restored.canMove, false);
  assert.ok(restored.step(-1));
  assert.equal(restored.cursor, limit);
  assert.equal(restored.step(1), false);
  assert.ok(restored.step(-1));
  assert.equal(restored.canMove, true);
  assert.ok(restored.step(1));
  assert.deepEqual(restored.books, game.books);
  assert.equal(restored.step(1), false);
});

test('stable, ascending three-digit codes and balanced, independently assigned colors across all problems', () => {
  const rankOneColors = new Set();
  for (const puzzle of allPuzzles) {
    const books = booksFor(puzzle).slice(1);
    assert.deepEqual(books, booksFor(puzzle).slice(1));
    const codes = books.map(book => book.code);
    assert.equal(new Set(codes).size, 10);
    const counts = ['coral', 'blue', 'yellow', 'mint'].map(color => books.filter(book => book.color === color).length);
    assert.deepEqual(counts.sort(), [2, 2, 3, 3]);
    const row = puzzle.books.map(rank => books[rank - 1].color);
    assert.ok(!row.some((color, index) => color === row[index + 1] && color === row[index + 2]), puzzle.id);
    for (let index = 0; index <= row.length - 8; index++) {
      assert.notDeepEqual(row.slice(index, index + 4), row.slice(index + 4, index + 8), puzzle.id);
    }
    assert.deepEqual([...codes].sort(), codes);
    assert.ok(books.every(book => /^\d{3}$/.test(book.code) && /^[A-Z]$/.test(book.letter)));
    rankOneColors.add(books[0].color);
  }
  assert.equal(rankOneColors.size, 4);
  assert.equal(booksFor({ id: 'SP-0001', books: GOAL })[1].code, '153');
});

test('localStorage restores cursor and redo history, and keeps independent date and assisted records', () => {
  const values = new Map();
  const storage = () => ({ getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) });
  const store = createStore(storage);
  const puzzle = dailyBank.puzzles[0];
  const normal = catalog.puzzles[0];
  const game = new Game(puzzle.books);
  const step = puzzle.solution[0];
  game.move(step.from_index, step.count, step.to_index);
  game.step(-1);
  const date = config.startDate;
  const attempt = openAttempt(store.data, puzzle.id, date, game.snapshot());
  assert.equal(recordFinish(store.data, normal.id, null, 3, 2), 'over');
  assert.equal(store.data.records[normal.id].solved, undefined);
  assert.equal(recordFinish(store.data, normal.id, null, 2, 2), 'solved');
  assert.equal(store.data.daily[date].solved, undefined);
  recordViewed(store.data, puzzle.id, date);
  assert.deepEqual(attempt.snapshot, game.snapshot());
  assert.equal(recordFinish(store.data, puzzle.id, date, 3, 3), 'assisted');
  store.save();
  const loaded = createStore(storage);
  const saved = loaded.data.attempts[loaded.data.lastPlayed];
  const resumed = new Game(puzzle.books, saved.snapshot);
  assert.equal(resumed.cursor, 0);
  assert.ok(resumed.step(1));
  assert.deepEqual(resumed.books, step.state);
  assert.deepEqual(Object.keys(loaded.data.records), [normal.id]);
  assert.equal(loaded.data.records[normal.id].solved, true);
  assert.equal(loaded.data.records[normal.id].viewed, undefined);
  assert.equal(loaded.data.records[normal.id].best, 2);
  assert.equal(loaded.data.daily[date].id, puzzle.id);
  assert.equal(loaded.data.daily[date].assisted, true);
  assert.equal(loaded.data.daily[date].solved, undefined);
  assert.equal(openAttempt(loaded.data, puzzle.id, date, {}).snapshot.cursor, 0);
  assert.equal(loaded.data.daily[date].attempts, 1);
  loaded.clearRecords();
  assert.deepEqual(createStore(storage).data.records, {});
  assert.deepEqual(createStore(storage).data.daily, {});
});

test('old saves retain settings without migrating either puzzle bank or pending attempts', () => {
  const legacy = JSON.stringify({
    version: 1, settings: { animation: false }, records: { 'SP-0001': { solved: true } },
    daily: { '2026-11-25': { id: 'SP-0121', solved: true } }, attempts: { 'SP-0001': {} }, lastPlayed: 'SP-0001',
  });
  const values = new Map([['tsume-haika:v1', legacy]]);
  const storage = () => ({ getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) });
  const store = createStore(storage);
  assert.deepEqual(store.data.settings, { animation: false, unansweredOnly: false, supportMode: false, sound: SOUND_DEFAULTS });
  assert.deepEqual(store.data.records, {});
  assert.deepEqual(store.data.daily, {});
  assert.deepEqual(store.data.attempts, {});
  assert.equal(store.data.lastPlayed, null);
  store.save();
  assert.equal(JSON.parse(values.get(SAVE_KEY)).version, 2);
  assert.equal(values.get('tsume-haika:v1'), legacy);
});

test('storage can be denied during load and save without ending the current session', () => {
  const store = createStore(() => { throw new Error('Access denied'); });
  recordViewed(store.data, 'SP-0001');
  store.save();
  assert.equal(store.available, false);
  assert.equal(store.data.records['SP-0001'].viewed, true);
});

test('the daily sequence advances at JST midnight, has valid boundaries and never loops', () => {
  const beforeMidnight = new Date('2026-11-24T14:59:59Z');
  assert.equal(tokyoDate(beforeMidnight), '2026-11-24');
  assert.equal(millisecondsUntilTokyoMidnight(beforeMidnight), 1000);
  assert.equal(tokyoDate(new Date('2026-11-24T15:00:00Z')), '2026-11-25');
  const firstDay = Date.parse(config.startDate);
  const dateAt = index => new Date(firstDay + index * 86_400_000).toISOString().slice(0, 10);
  assert.equal(dailyPuzzle(dateAt(-1), schedule), null);
  assert.equal(dailyPuzzle(dateAt(365), schedule), null);
  assert.equal(dailyPuzzle('2027-02-30', schedule), null);
  assert.equal(schedule.endDate, dateAt(364));
  for (const [index, puzzle] of dailyBank.puzzles.entries()) {
    assert.deepEqual(dailyPuzzle(dateAt(index), schedule), { date: dateAt(index), number: index + 1, puzzle });
  }
  const extended = makeDailySchedule([...dailyBank.puzzles, { id: 'DAILY-0366' }], config);
  assert.equal(dailyPuzzle(dateAt(365), extended).puzzle.id, 'DAILY-0366');
  assert.equal(dailyPuzzle(dateAt(366), extended), null);
  assert.match(shareText('三手詰め', '正解', config.startDate, 3, 3), /今日の一問\n[^\n]+\n\n三手詰め　正解\n3 \/ 3手/);
  assert.equal(dateLabel('2027-01-02'), '2027.01.02');
});

test('daily streaks span calendar boundaries and remain current until a full day is missed', () => {
  const dates = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-03', '2026-12-04'];
  assert.deepEqual(dailyStreaks([], '2026-12-04'), { total: 0, current: 0, longest: 0 });
  assert.deepEqual(dailyStreaks(dates, '2026-12-04'), { total: 5, current: 2, longest: 3 });
  assert.deepEqual(dailyStreaks(dates, '2026-12-05'), { total: 5, current: 2, longest: 3 });
  assert.deepEqual(dailyStreaks(dates, '2026-12-06'), { total: 5, current: 0, longest: 3 });
});

test('the daily archive contains the previous seven calendar days within the release range', () => {
  const puzzles = Array.from({ length: 10 }, (_, index) => ({ id: index }));
  const schedule = makeDailySchedule(puzzles, { startDate: '2028-02-25' });
  assert.deepEqual(recentDailyPuzzles('2028-02-25', schedule), []);
  assert.deepEqual(recentDailyPuzzles('2028-02-26', schedule).map(day => day.date), ['2028-02-25']);
  assert.deepEqual(recentDailyPuzzles('2028-03-03', schedule).map(day => day.date),
    ['2028-03-02', '2028-03-01', '2028-02-29', '2028-02-28', '2028-02-27', '2028-02-26', '2028-02-25']);
  assert.deepEqual(recentDailyPuzzles('2028-03-06', schedule).map(day => day.puzzle.id), [9, 8, 7, 6, 5, 4, 3]);
  assert.deepEqual(recentDailyPuzzles('2028-03-13', schedule), []);
});
