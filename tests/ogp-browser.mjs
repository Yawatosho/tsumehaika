import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { booksFor } from '../js/books.js';
import { puzzleMetadata, SITE_URL } from '../js/ogp.js';
import { serveSite } from '../scripts/site-server.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const manifest = JSON.parse(await readFile(resolve(root, 'assets/ogp/manifest.json')));
const normal = JSON.parse(await readFile(resolve(root, 'data/shelf_puzzles.json'))).puzzles;
const daily = JSON.parse(await readFile(resolve(root, 'data/shelf_daily_puzzles.json'))).puzzles;
const puzzles = new Map([...normal, ...daily].map(puzzle => [puzzle.id, puzzle]));
const site = process.argv.includes('--live')
  ? { base: SITE_URL, close: async () => {} }
  : await serveSite(root, '/ogp-qa/');
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route('https://www.googletagmanager.com/**', route => route.fulfill({ body: '' }));
  await context.route('https://twitter.com/intent/tweet?**', route => route.fulfill({ body: 'X composer preview' }));
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-11-28T03:00:00Z'));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  // Request the real static response as a crawler, before any browser JavaScript runs.
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < manifest.puzzles.length) {
      const entry = manifest.puzzles[next++];
      const response = await context.request.get(new URL(entry.path.replace('index.html', ''), site.base).href,
        { headers: { 'User-Agent': 'Twitterbot/1.0' } });
      assert.equal(response.status(), 200, entry.path);
      const html = await response.text();
      assert.equal(html, await readFile(resolve(root, entry.path), 'utf8'), entry.path);
      const meta = puzzleMetadata(puzzles.get(entry.id), entry.date);
      assert.ok(html.includes(`<meta property="og:image" content="${meta.image}">`), entry.path);
      const image = await context.request.get(new URL(entry.image, site.base).href);
      assert.equal(image.status(), 200);
      assert.equal(image.headers()['content-type'], 'image/png');
      assert.equal(createHash('sha256').update(await image.body()).digest('hex'), entry.sha256, entry.image);
    }
  }));
  console.log('HTTP crawler checks passed for all 725 pages and PNGs.');

  async function checkEntry(entry) {
    await page.goto(site.base + entry.path.replace('index.html', ''));
    await page.locator('#board .book').first().waitFor();
    const puzzle = puzzles.get(entry.id);
    const designs = booksFor(puzzle);
    assert.deepEqual(await page.locator('#board .book-label b').allTextContents(), puzzle.books.map(id => designs[id].code));
    assert.equal(page.url(), new URL(entry.path.replace('index.html', ''), site.base).href);
    const meta = puzzleMetadata(puzzle, entry.date, site.base);
    assert.equal(await page.title(), meta.title);
    assert.equal(await page.locator('meta[property="og:image"]').getAttribute('content'), meta.image);
    await page.reload();
    await page.locator('#board .book').first().waitFor();
    assert.equal(await page.locator('#count b').textContent(), '0');
    const share = page.getByRole('link', { name: '問題をXで共有', exact: true });
    assert.equal(await share.count(), 1);
    assert.equal(await page.locator('main').getByRole('link', { name: /^(問題集に戻る|過去7日分)$/ }).count(), 0);
    assert.ok(await page.locator('.secondary-actions-end').evaluate(row => {
      const [save, share] = [...row.children].map(node => node.getBoundingClientRect());
      return save.top === share.top && save.right < share.left && share.right <= innerWidth
        && (innerWidth > 440 || Math.abs((save.left + share.right) / 2 - innerWidth / 2) < 1);
    }));
    assert.equal(await share.getAttribute('target'), '_blank');
    const intent = new URL(await share.getAttribute('href'));
    assert.equal(intent.origin + intent.pathname, 'https://twitter.com/intent/tweet');
    assert.equal(intent.searchParams.get('url'), page.url());
    assert.ok(intent.searchParams.get('text').includes(`この配置、${puzzle.min_moves}手で並べられますか？`));
    assert.ok(!/正解|挑戦中|解答閲覧|\d \/ \d手/.test(intent.searchParams.get('text')));
    const label = entry.date ? `今日の一問\n${entry.date.replaceAll('-', '.')}` : `第${String(Number(puzzle.id.slice(3)) - 1000).padStart(3, '0')}問`;
    assert.ok(intent.searchParams.get('text').includes(label));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  }
  for (const moves of [2, 3, 4, 5]) await checkEntry(manifest.puzzles.find(entry => !entry.date && entry.moves === moves));
  const today = manifest.puzzles.find(entry => entry.date === '2026-11-28');
  await checkEntry(today);
  for (const width of [320, 375, 390, 430, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.locator('.secondary-actions-end').evaluate(row => {
      const [save, share] = [...row.children].map(node => node.getBoundingClientRect());
      return save.top === share.top && save.right < share.left && share.right <= innerWidth
        && (innerWidth > 440 || Math.abs((save.left + share.right) / 2 - innerWidth / 2) < 1)
        && document.documentElement.scrollWidth === innerWidth;
    }));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator('.masthead').count(), 1);
  await mkdir('/private/tmp/tsume-ogp-qa', { recursive: true });
  await page.screenshot({ path: '/private/tmp/tsume-ogp-qa/daily-mobile.png' });
  const shareBefore = await page.locator('[data-share-problem]').getAttribute('href');
  const popupReady = page.waitForEvent('popup');
  await page.getByRole('link', { name: '問題をXで共有', exact: true }).click();
  const popup = await popupReady;
  await popup.waitForLoadState();
  assert.equal(popup.url(), shareBefore);
  assert.equal(new URL(popup.url()).searchParams.get('text'),
    `ツメハイカ　今日の一問\n2026.11.28\n\nこの配置、${today.moves}手で並べられますか？\n\n#ツメハイカ`);
  await popup.close();
  await page.locator('#board [data-index="0"]').click();
  await page.locator('[data-gap]').first().click();
  assert.equal(await page.locator('#count b').textContent(), '1');
  assert.equal(await page.locator('[data-share-problem]').getAttribute('href'), shareBefore);
  await page.getByRole('button', { name: '一手戻す', exact: true }).click();
  assert.equal(await page.locator('#count b').textContent(), '0');
  // Follow root-based hash links, then traverse between path-only puzzle URLs.
  await page.locator('.wordmark').click();
  await page.getByRole('link', { name: '問題集', exact: true }).last().click();
  await page.locator('.chapter[href="#/catalog/2"]').click();
  await page.locator('a[href="play/SP-1001/"]').click();
  await page.waitForURL(site.base + 'play/SP-1001/');
  await page.goBack();
  await page.waitForURL(site.base + '#/catalog/2');
  await page.locator('.puzzle-grid').waitFor();
  assert.equal(await page.locator('#board').count(), 0);
  assert.equal(await page.locator('[data-share-problem]').count(), 0);
  await page.goForward();
  await page.locator('#board .book').first().waitFor();
  await page.goto(site.base + '#/play/SP-1002');
  await page.waitForURL(site.base + 'play/SP-1002/');
  await page.goBack();
  await page.waitForURL(site.base + 'play/SP-1001/');
  await page.locator('.problem-meta').filter({ hasText: '第001問' }).waitFor();
  assert.equal(await page.locator('.problem-meta').textContent(), '第001問');
  await page.goForward();
  await page.waitForURL(site.base + 'play/SP-1002/');
  await page.locator('.problem-meta').filter({ hasText: '第002問' }).waitFor();
  assert.equal(await page.locator('.problem-meta').textContent(), '第002問');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: '/private/tmp/tsume-ogp-qa/normal-desktop.png' });
  // Future entry pages retain the game's release-date gate.
  await page.goto(site.base + 'daily/' + manifest.endDate + '/');
  await page.getByRole('heading', { name: '今日の一問', exact: true }).waitFor();
  assert.equal(await page.locator('#board').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Direct URLs, reload, legacy links, metadata, navigation history, pre-solve X sharing and release-date gating passed.');
} finally {
  await browser?.close();
  await site.close();
}
