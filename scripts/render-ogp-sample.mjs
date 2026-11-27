import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { booksFor } from '../js/books.js';
import { dailyPuzzle, dateLabel, makeDailySchedule } from '../js/daily.js';
import { moveTitle, numberOf } from '../js/problems.js';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const path = resolve(root, pathname.slice(1));
    if (!path.startsWith(root + sep) || !mime[extname(path)]) throw new Error('Unknown path');
    response.writeHead(200, { 'Content-Type': mime[extname(path)] });
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

let browser;
try {
  const date = process.argv[2];
  const { puzzles } = JSON.parse(await readFile(resolve(root, date ? 'data/shelf_daily_puzzles.json' : 'data/shelf_puzzles.json')));
  const schedule = date ? makeDailySchedule(puzzles, JSON.parse(await readFile(resolve(root, 'data/daily-schedule.json')))) : null;
  const puzzle = date ? dailyPuzzle(date, schedule)?.puzzle : puzzles[0];
  assert.ok(puzzle, 'A puzzle must exist for the requested date');
  await new Promise((ready, reject) => server.once('error', reject).listen(0, '127.0.0.1', ready));
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/preview/ogp-sample.html${date ? `?date=${encodeURIComponent(date)}` : ''}`);
  await page.waitForFunction(() => window.ogpReady, null, { timeout: 15000 });
  const designs = booksFor(puzzle);
  assert.equal(await page.locator('#problem-number').textContent(), date ? `今日の一問　${dateLabel(date)}` : `第${numberOf(puzzle)}問`);
  assert.equal(await page.locator('#problem-title').textContent(), moveTitle(puzzle.min_moves));
  const actual = await page.locator('.sample-book').evaluateAll(nodes => nodes.map(node => ({
    id: Number(node.dataset.bookId), code: node.querySelector('.book-label b').textContent,
    letter: node.querySelector('.book-label > span').textContent,
    color: getComputedStyle(node.querySelector('.spine')).backgroundColor,
  })));
  const palette = await page.evaluate(() => Object.fromEntries(['coral', 'blue', 'yellow', 'mint'].map(color => {
    const probe = document.createElement('span');
    probe.style.color = `var(--color-${color})`;
    document.body.append(probe);
    const rgb = getComputedStyle(probe).color;
    probe.remove();
    return [color, rgb];
  })));
  assert.deepEqual(actual, puzzle.books.map(id => ({ id, code: designs[id].code, letter: designs[id].letter, color: palette[designs[id].color] })));
  assert.deepEqual(errors, []);
  const overflow = await page.locator('.ogp *').evaluateAll(nodes => nodes.filter(node => {
    const box = node.getBoundingClientRect();
    return box.left < 0 || box.top < 0 || box.right > 1200 || box.bottom > 630
      || node.scrollWidth > node.clientWidth + 1;
  }).map(node => node.className));
  assert.deepEqual(overflow, [], 'All content must fit inside the image');
  const output = resolve(root, `preview/ogp-sample-${date ? `daily-${date}` : puzzle.id}.png`);
  await page.screenshot({ path: output, animations: 'disabled' });
  console.log(JSON.stringify({ output, size: '1200×630', puzzle: puzzle.id, labels: actual.map(book => book.code) }));
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
