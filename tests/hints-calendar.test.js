import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { booksFor } from '../js/books.js';
import { hintPresentation } from '../js/hints.js';
import { applyMove, Game } from '../js/game.js';
import { createStore, hintLevelOf, isCleared, openAttempt, recordFinish, recordHint, recordStatus, recordViewed, SAVE_KEY } from '../js/storage.js';
import { dailyPuzzle, makeDailySchedule } from '../js/daily.js';
import { calendarModel, dailyEntry, monthDates, shiftMonth, validMonth } from '../js/calendar.js';
import { dailyCalendar, dailyCalendarDetail } from '../js/calendar-ui.js';

const load = name => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const normal = load('shelf_puzzles').puzzles;
const schedule = makeDailySchedule(load('shelf_daily_puzzles').puzzles, load('daily-schedule'));
const empty = () => createStore(() => ({ getItem: () => null })).data;

test('three hint stages match all 360 first moves, including both book counts and both ends', () => {
  const cases = new Set();
  for (const puzzle of normal) {
    const designs = booksFor(puzzle);
    const first = puzzle.solution[0];
    const one = hintPresentation(puzzle, designs, 1);
    const two = hintPresentation(puzzle, designs, 2);
    const three = hintPresentation(puzzle, designs, 3);
    assert.equal(one.preview, null);
    assert.match(one.text, new RegExp(`${first.count}冊`));
    assert.doesNotMatch(one.text, /\d{3}|左|右|端/);
    assert.equal(Object.hasOwn(two.preview, 'to_index'), false);
    assert.doesNotMatch(two.text, /左|右|端/);
    for (const id of first.moved) assert.ok(two.text.includes(designs[id].code));
    assert.deepEqual(three.preview, { from_index: first.from_index, count: first.count, to_index: first.to_index });
    assert.deepEqual(applyMove(puzzle.books, three.preview.from_index, three.preview.count, three.preview.to_index), first.state);
    const remaining = puzzle.books.filter((_, index) => index < first.from_index || index >= first.from_index + first.count);
    if (first.to_index === 0) { assert.match(three.text, /列の左端/); cases.add('left'); }
    else if (first.to_index === remaining.length) { assert.match(three.text, /列の右端/); cases.add('right'); }
    else assert.ok(three.text.includes(`${designs[remaining[first.to_index]].code}の本の左側`));
    cases.add(first.count);
  }
  assert.deepEqual(cases, new Set(['left', 'right', 1, 2]));
});

test('hint maximum persists across reload and retry without changing legacy achievements or snapshots', () => {
  const old = empty();
  const id = normal[0].id;
  old.records[id] = { solved: true, viewed: true, best: 2, attempts: 4 };
  const game = new Game(normal[0].books);
  const first = normal[0].solution[0];
  game.move(first.from_index, first.count, first.to_index);
  openAttempt(old, id, null, game.snapshot());
  const storage = new Map([[SAVE_KEY, JSON.stringify(old)]]);
  const backend = () => ({ getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) });
  const store = createStore(backend);
  assert.equal(hintLevelOf(store.data.records[id]), 0);
  assert.deepEqual(store.data.records[id], old.records[id]);
  const snapshot = structuredClone(store.data.attempts[id]);
  for (const level of [1, 2, 3, 1]) recordHint(store.data, id, level);
  assert.equal(store.data.records[id].hintLevel, 3);
  assert.equal(store.data.records[id].solved, true);
  assert.equal(recordStatus(store.data.records[id]).label, '自力正解');
  assert.deepEqual(store.data.attempts[id], snapshot);
  store.save();
  const restored = createStore(backend);
  assert.equal(restored.data.records[id].hintLevel, 3);
  delete restored.data.attempts[id];
  restored.save();
  assert.equal(createStore(backend).data.records[id].hintLevel, 3);
  assert.deepEqual(createStore(backend).data.settings, old.settings);
});

test('self, hinted, assisted and over-limit results stay distinct and clear counts include hints', () => {
  const data = empty();
  const [self, hinted, assisted, over] = normal;
  assert.equal(recordFinish(data, self.id, null, 2, 2), 'solved');
  recordHint(data, hinted.id, 1);
  assert.equal(recordFinish(data, hinted.id, null, 2, 2), 'hinted');
  assert.equal(isCleared(data.records[hinted.id]), true);
  recordHint(data, assisted.id, 3);
  recordViewed(data, assisted.id);
  assert.equal(recordFinish(data, assisted.id, null, 2, 2), 'assisted');
  recordHint(data, over.id, 1);
  assert.equal(recordFinish(data, over.id, null, 3, 2), 'over');
  assert.equal(isCleared(data.records[over.id]), false);
  assert.equal(recordStatus({ attempts: 2 }).label, '挑戦済み・未正解');
  recordHint(data, self.id, 3);
  recordViewed(data, self.id);
  assert.equal(recordFinish(data, self.id, null, 2, 2), 'assisted');
  assert.equal(recordStatus(data.records[self.id]).key, 'solved');
  const day = dailyPuzzle('2026-11-28', schedule);
  recordHint(data, day.puzzle.id, 3);
  assert.equal(data.records[day.puzzle.id], undefined);
  assert.equal(recordFinish(data, day.puzzle.id, day.date, day.puzzle.min_moves, day.puzzle.min_moves), 'solved');
});

test('month grids start on Monday and handle leap years, six weeks and year boundaries', () => {
  const november = monthDates('2026-11');
  assert.equal(november.indexOf('2026-11-01'), 6);
  assert.equal(november.length, 42);
  assert.equal(november.filter(Boolean).length, 30);
  assert.equal(monthDates('2028-02').filter(Boolean).length, 29);
  assert.equal(monthDates('2027-02').filter(Boolean).length, 28);
  assert.equal(monthDates('2000-02').filter(Boolean).length, 29);
  assert.equal(monthDates('1900-02').filter(Boolean).length, 28);
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.equal(shiftMonth('0001-01', -1), null);
  assert.equal(shiftMonth('9999-12', 1), null);
  for (const month of ['2026-00', '2026-13', 'invalid', '0000-01']) {
    assert.equal(validMonth(month), false);
    assert.deepEqual(monthDates(month), []);
  }
});

test('calendar uses existing daily records, keeps totals fixed across months and excludes future/mismatched data', () => {
  const data = empty();
  function record(date, extra) { data.daily[date] = { id: dailyPuzzle(date, schedule).puzzle.id, attempts: 1, ...extra }; }
  for (const date of ['2026-11-29', '2026-11-30', '2026-12-01']) record(date, { solved: true, best: 3 });
  record('2026-12-03', { assisted: true, viewed: true, best: 3 });
  record('2026-12-04', { viewed: true });
  record('2026-12-05', { solved: true }); // Future save data must not count.
  data.daily['2026-11-28'] = { id: 'OLD-ID', solved: true };
  const before = structuredClone(data);
  const november = calendarModel(data, schedule, '2026-12-04', '2026-11');
  const december = calendarModel(data, schedule, '2026-12-04', '2026-12');
  assert.deepEqual(november.monthly, { issued: 6, cleared: 2, solved: 2 });
  assert.deepEqual(december.monthly, { issued: 4, cleared: 2, solved: 1 });
  assert.deepEqual(november.streaks, { total: 4, current: 1, longest: 3 });
  assert.deepEqual(december.streaks, november.streaks);
  assert.deepEqual(data, before);
  assert.equal(dailyEntry(data, schedule, '2026-12-04', '2026-12-04').status.key, 'viewed');
  assert.equal(dailyEntry(data, schedule, '2026-12-04', '2026-12-05').available, false);
  assert.equal(dailyEntry(data, schedule, '2026-12-04', '2026-11-28').record, undefined);
});

test('calendar exposes only today and previous seven days as actions; older records remain readable', () => {
  const data = empty();
  const today = '2026-12-04';
  const old = dailyPuzzle('2026-11-26', schedule);
  data.daily[old.date] = { id: old.puzzle.id, solved: true, best: 3, attempts: 2 };
  const entry = dailyEntry(data, schedule, today, old.date);
  assert.equal(entry.available, true);
  assert.equal(entry.canOpen, false);
  const detail = dailyCalendarDetail({ ...entry, today });
  assert.match(detail, /自力正解|3手|2回/);
  assert.doesNotMatch(detail, /href=|<a /);
  assert.equal(dailyEntry(data, schedule, today, '2026-11-27').canOpen, true);
  assert.equal(dailyEntry(data, schedule, today, today).canOpen, true);
  const current = dailyCalendarDetail({ ...dailyEntry(data, schedule, today, today), today });
  assert.doesNotMatch(current, />解答を見る</);
  assert.match(current, /問題に挑戦する/);
  const past = dailyCalendarDetail({ ...dailyEntry(data, schedule, today, '2026-12-03'), today });
  assert.match(past, />解答を見る</);
  assert.equal(dailyEntry(data, schedule, today, '2026-11-24').available, false);
  assert.equal(dailyEntry(data, schedule, today, '2027-11-25').available, false);
  const html = dailyCalendar(data, schedule, today);
  assert.match(html, /data-month="2026-12"/);
  assert.match(html, /aria-current="date"/);
  assert.match(html, /2026.12.04（金）/);
});
