import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { booksFor } from '../js/books.js';
import { dailyPuzzle, makeDailySchedule } from '../js/daily.js';
import { puzzleMetadata, SITE_URL } from '../js/ogp.js';
import { readRoute, routeURL } from '../js/routes.js';

const root = new URL('../', import.meta.url);
const load = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const normal = load('data/shelf_puzzles.json').puzzles;
const daily = load('data/shelf_daily_puzzles.json').puzzles;
const schedule = makeDailySchedule(daily, load('data/daily-schedule.json'));

test('canonical routes preserve legacy links, subpath hosting and dated solution links', () => {
  const base = 'https://example.com/subpath/';
  for (const [href, expected] of [
    ['#/play/SP-1001', ['play', 'SP-1001']],
    ['play/SP-1001/', ['play', 'SP-1001']],
    ['play/SP-1001/index.html', ['play', 'SP-1001']],
    ['daily/2026-11-28/', ['daily', '2026-11-28']],
    ['daily/2026-11-28/#/help', ['help']],
    ['#/daily/2026-11-28/solution', ['daily', '2026-11-28', 'solution']],
    ['index.html', ['']],
  ]) assert.deepEqual(readRoute(new URL(href, base), base), expected);
  assert.equal(routeURL(['play', 'SP-1001'], base).href, base + 'play/SP-1001/');
  assert.equal(routeURL(['daily', '2026-11-28'], base).href, base + 'daily/2026-11-28/');
  assert.equal(routeURL(['daily', '2026-11-28', 'solution'], base).href,
    base + 'daily/2026-11-28/#/daily/2026-11-28/solution');
  assert.equal(routeURL(['catalog', '2', 'easy'], base).href, base + '#/catalog/2/easy');
  assert.equal(routeURL([], base).href, base);
});

test('all 725 static pages provide the matching image without JavaScript', () => {
  const manifest = load('assets/ogp/manifest.json');
  assert.deepEqual([manifest.normal, manifest.daily, manifest.puzzles.length], [360, 365, 725]);
  assert.equal(new Set(manifest.puzzles.map(entry => entry.url)).size, 725);
  assert.equal(manifest.startDate, schedule.startDate);
  assert.equal(manifest.endDate, schedule.endDate);
  const byId = new Map(normal.map(puzzle => [puzzle.id, puzzle]));
  for (const entry of manifest.puzzles) {
    const puzzle = entry.date ? dailyPuzzle(entry.date, schedule).puzzle : byId.get(entry.id);
    assert.equal(entry.id, puzzle.id);
    assert.equal(entry.moves, puzzle.min_moves);
    assert.deepEqual(entry.books, puzzle.books);
    const designs = booksFor(puzzle);
    assert.deepEqual(entry.codes, puzzle.books.map(id => designs[id].code));
    const png = readFileSync(new URL(entry.image, root));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
    assert.equal(createHash('sha256').update(png).digest('hex'), entry.sha256);
    const html = readFileSync(new URL(entry.path, root), 'utf8');
    const head = html.split('</head>')[0];
    const meta = puzzleMetadata(puzzle, entry.date);
    const content = (attribute, key) => head.match(new RegExp(`<meta ${attribute}="${key}" content="([^"]*)">`, 'g'));
    for (const [attribute, key, value] of [
      ['property', 'og:title', meta.title], ['property', 'og:url', meta.url],
      ['property', 'og:image', meta.image], ['property', 'og:image:width', '1200'],
      ['property', 'og:image:height', '630'], ['name', 'twitter:card', 'summary_large_image'],
      ['name', 'twitter:image', meta.image],
    ]) assert.deepEqual(content(attribute, key), [`<meta ${attribute}="${key}" content="${value}">`], entry.path);
    assert.ok(head.includes('<base href="../../">'));
    assert.ok(head.includes(`<link rel="canonical" href="${entry.url}">`));
    assert.equal(meta.url, entry.url);
    assert.equal(new URL(meta.image).pathname, new URL(entry.image, SITE_URL).pathname);
  }
});
