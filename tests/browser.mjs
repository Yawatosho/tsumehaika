import assert from 'node:assert/strict';
import { readFile, mkdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { booksFor } from '../js/books.js';
import { dateLabel, makeDailySchedule } from '../js/daily.js';
import { GOAL } from '../js/game.js';
import { VICTORY_MOTION } from '../js/motion.js';
import { finishDelay } from '../js/sound-design.js';
import { verifySound } from './sound-browser.mjs';
import { verifyHintsCalendar } from './hints-calendar-browser.mjs';
import { verifySupport } from './support-browser.mjs';
import { SITE_URL } from '../js/ogp.js';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const prefix = '/shelf-puzzle/';
const screenshots = process.env.SCREENSHOT_DIR || join(tmpdir(), 'tsume-haika-qa');
const contents = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg' };

const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!pathname.startsWith(prefix)) throw new Error('Unknown path');
    let path = resolve(root, pathname.slice(prefix.length) || 'index.html');
    if (!path.startsWith(resolve(root) + sep)) throw new Error('Unknown file');
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
    if (!contents[extname(path)]) throw new Error('Unknown file');
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': contents[extname(path)] });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
let browser;
try {
  await new Promise((ready, reject) => server.once('error', reject).listen(0, '127.0.0.1', ready));
  const base = process.argv.includes('--live-features') || process.argv.includes('--live-support') ? SITE_URL : `http://127.0.0.1:${server.address().port}${prefix}`;
  await mkdir(screenshots, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const bank = JSON.parse(await readFile(join(root, 'data/shelf_puzzles.json'))).puzzles;
  const dailyBank = JSON.parse(await readFile(join(root, 'data/shelf_daily_puzzles.json'))).puzzles;
  const config = JSON.parse(await readFile(join(root, 'data/daily-schedule.json')));
  const schedule = makeDailySchedule(dailyBank, config);
  const [normal] = bank;
  const [daily] = dailyBank;
  const launchInstant = Date.parse(`${config.startDate}T00:00:00Z`) - 9 * 3_600_000;
  const errors = [];

  async function createPage(viewport, extra, fixedClock = true) {
    const context = await browser.newContext({ viewport, ...extra });
    await context.route('https://www.googletagmanager.com/gtag/js?**', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
    const page = await context.newPage();
    page.on('pageerror', error => { errors.push(String(error)); console.error(error); });
    page.on('response', response => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    if (fixedClock) await page.clock.setFixedTime(new Date(launchInstant + 3_600_000));
    return page;
  }

  async function navigate(page, hash, heading) {
    await page.goto(base + hash);
    await page.locator('#page-title').filter({ hasText: heading }).waitFor();
  }

  const capture = (page, name) => page.screenshot({ path: join(screenshots, `${name}.png`), animations: 'disabled' });
  const book = (page, index) => page.locator(`[data-index="${index}"]`);
  const layout = page => page.locator('#board').evaluate(board => ({
    ids: [...board.querySelectorAll('[data-book-id]')].map(node => Number(node.dataset.bookId)),
    labels: [...board.querySelectorAll('.book-label')].map(node => [...node.children].map(cell => cell.textContent)),
    colors: [...board.querySelectorAll('.spine')].map(node => getComputedStyle(node).backgroundColor),
  }));
  const counter = async page => Number(await page.locator('#count b').textContent());
  const action = (page, name) => page.locator(`#controls [data-action="${name}"]`);
  const insert = (page, to) => page.locator(`[data-gap="${to}"]`);
  const positionsBelowShelf = page => page.evaluate(() =>
    ['#board-prompt', '#controls', '.secondary-actions', '.move-log'].map(selector =>
      document.querySelector(selector).getBoundingClientRect().top + scrollY));
  async function playStep(page, { from_index: from, count, to_index: to }, input = 'click') {
    await book(page, from)[input]();
    if (count === 2) await book(page, from + 1)[input]();
    await insert(page, to)[input]();
  }
  async function downloadPuzzleImage(page, filename) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: '問題画像を保存', exact: true }).click();
    const download = await pending;
    assert.equal(download.suggestedFilename(), filename);
    const path = join(screenshots, filename);
    await download.saveAs(path);
    const png = await readFile(path);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 760]);
  }

  if (process.argv.includes('--support-only') || process.argv.includes('--live-support')) {
    await verifySupport({ browser, base, screenshots, bank, schedule });
  } else if (process.argv.includes('--features-only') || process.argv.includes('--live-features')) {
    await verifyHintsCalendar({ browser, base, screenshots, normal: bank, schedule });
  } else {
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) {
    const page = await createPage({ width, height }, { hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    await navigate(page, '#/', 'ツメハイカ');
    assert.deepEqual(await page.evaluate(() => dataLayer.filter(entry => entry[0] === 'config').map(entry => [entry[1], entry[2]])),
      [['G-J6NS8CCNWN', { send_page_view: false }]]);
    assert.equal(await page.evaluate(() => dataLayer.filter(entry => entry[1] === 'page_view').length), 1);
    assert.equal(await page.getByRole('link', { name: /続きから/ }).count(), 0);
    assert.equal(await page.locator('.daily-entry .menu-detail').innerText(), '三手詰め');
    assert.equal(await page.locator('.daily-menu-title time').innerText(), dateLabel(config.startDate));
    if (width === 390) await capture(page, 'cover-390');
    await page.locator('.cover-menu').getByRole('link', { name: '問題集', exact: true }).tap();
    await page.locator('.chapter[href="#/catalog/2"]').tap();
    await page.locator('a[href="play/SP-1001/"]').tap();
    await page.getByRole('heading', { name: '二手詰め' }).waitFor();
    await book(page, 0).waitFor();
    const views = await page.evaluate(() => dataLayer.filter(entry => entry[1] === 'page_view').map(entry => entry[2]));
    assert.equal(views.length, 4);
    assert.equal(views.at(-1).send_to, 'G-J6NS8CCNWN');
    assert.equal(views.at(-1).page_location, `${base}play/SP-1001/`);
    assert.equal(views.at(-1).page_referrer, `${base}#/catalog/2`);
    const auxiliary = page.getByRole('group', { name: '補助操作' });
    assert.deepEqual(await auxiliary.locator('.button').allTextContents(), ['ヒント', '解答を見る', '問題画像を保存', '問題をXで共有']);
    assert.ok(await auxiliary.locator('.secondary-actions-end').evaluate(row => {
      const [save, share] = [...row.children].map(node => node.getBoundingClientRect());
      const upper = row.parentElement.querySelector('.secondary-actions-start').getBoundingClientRect();
      return save.top === share.top && save.right < share.left && share.right <= innerWidth
        && upper.bottom < save.top && Math.abs((save.left + share.right) / 2 - innerWidth / 2) < 1
        && Math.abs((upper.left + upper.right) / 2 - innerWidth / 2) < 1;
    }));
    assert.equal(await auxiliary.locator('.button svg[aria-hidden="true"]').count(), 4);
    if (width === 320) {
      const hint = await auxiliary.getByRole('button', { name: 'ヒント', exact: true }).boundingBox();
      const solution = await auxiliary.getByRole('button', { name: '解答を見る', exact: true }).boundingBox();
      assert.ok(hint.x < solution.x && hint.y === solution.y && hint.height >= 44);
      assert.ok(await auxiliary.locator('.button').evaluateAll(buttons => buttons.every(button => {
        const bounds = button.getBoundingClientRect();
        const icon = button.querySelector('svg').getBoundingClientRect();
        const label = button.querySelector('span').getBoundingClientRect();
        return icon.width === 16 && icon.right < label.left && label.right <= bounds.right;
      })));
      await auxiliary.getByRole('button', { name: 'ヒント', exact: true }).tap();
      await page.getByRole('dialog').getByRole('button', { name: 'ヒントを見る', exact: true }).tap();
      await page.getByRole('heading', { name: '初手のヒント' }).waitFor();
      await capture(page, 'hint-320');
      await page.getByRole('button', { name: 'プレイに戻る' }).tap();
      await page.getByRole('heading', { name: '二手詰め' }).waitFor();
    }
    assert.doesNotMatch(await page.locator('main').innerText(), /上段の数字を小さい順に|1手で1冊または隣り合う2冊を移動。/);
    if (width === 390) await downloadPuzzleImage(page, 'tsume-haika-SP-1001-0.png');
    const original = await layout(page);
    assert.equal(original.labels.length, 10);
    assert.equal(new Set(original.colors).size, 4);
    for (const [index, [code, letter, empty]] of original.labels.entries()) {
      const expected = booksFor(normal)[original.ids[index]];
      assert.deepEqual([code, letter, empty], [expected.code, expected.letter, '']);
    }
    const metrics = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      viewport: innerWidth,
      hudHeight: document.querySelector('.counter').getBoundingClientRect().height,
      controlsBottom: document.querySelector('#controls').getBoundingClientRect().bottom,
      controlsHeight: document.querySelector('.control').getBoundingClientRect().height,
      iconSize: document.querySelector('.control svg').getBoundingClientRect().width,
      labelsFit: [...document.querySelectorAll('.book-label')].every(label => {
        const number = label.firstChild;
        const range = document.createRange();
        range.selectNodeContents(number);
        const text = range.getBoundingClientRect();
        const box = label.getBoundingClientRect();
        return text.left >= box.left && text.right <= box.right && label.children[2].getBoundingClientRect().height > 0;
      }),
    }));
    assert.ok(metrics.width <= metrics.viewport, JSON.stringify(metrics));
    assert.ok(metrics.controlsBottom < height, JSON.stringify(metrics));
    assert.ok(metrics.controlsHeight >= 44, JSON.stringify(metrics));
    if (width === 320) assert.ok(metrics.hudHeight < 80, JSON.stringify(metrics));
    assert.ok(metrics.labelsFit, JSON.stringify(metrics));
    assert.equal(metrics.iconSize, 22);
    const initialPositions = await positionsBelowShelf(page);
    assert.equal(await page.locator('[data-gap]').count(), 0);
    await book(page, 8).tap();
    assert.deepEqual(await positionsBelowShelf(page), initialPositions);
    await book(page, 9).tap();
    assert.deepEqual(await positionsBelowShelf(page), initialPositions);
    const selectedBooks = page.locator('.book[aria-pressed="true"]');
    assert.equal(await selectedBooks.count(), 2);
    await page.waitForFunction(() => [...document.querySelectorAll('.book[aria-pressed="true"] .spine')]
      .every(spine => new DOMMatrixReadOnly(getComputedStyle(spine).transform).m42 === -8));
    assert.ok(await selectedBooks.evaluateAll(books => books.every(node => {
      const outline = getComputedStyle(node.firstElementChild);
      return outline.outlineWidth === '1px' && outline.outlineOffset === '-1px'
        && getComputedStyle(node, '::after').content === 'none';
    })));
    assert.equal(await page.locator('[data-gap]').count(), 8);
    assert.equal(await counter(page), 0);
    assert.ok((await insert(page, 0).boundingBox()).height >= 44);
    assert.ok(await insert(page, 0).evaluate(marker => marker.querySelector('i').offsetWidth >= 14
      && getComputedStyle(marker, '::before').content === 'none'));
    if (width === 320 || width === 390) await capture(page, `selection-${width}`);
    await book(page, 8).tap();
    assert.equal(await page.locator('.book[aria-pressed="true"]').count(), 1);
    await book(page, 9).tap();
    assert.equal(await page.locator('[data-gap]').count(), 0);
    assert.deepEqual(await positionsBelowShelf(page), initialPositions);
    for (const step of normal.solution) {
      await playStep(page, step, 'tap');
      assert.deepEqual((await layout(page)).ids, step.state, `Width ${width}, move from ${step.from_index} to ${step.to_index}`);
    }
    await page.getByRole('heading', { name: '正解', exact: true }).waitFor();
    const result = await layout(page);
    assert.deepEqual(result.ids, GOAL);
    assert.deepEqual(result.colors, GOAL.map(id => original.colors[original.ids.indexOf(id)]));
    assert.equal(await counter(page), 2);
    assert.equal(await page.locator('.counter').getAttribute('data-state'), 'success');
    assert.equal(await page.locator('#board.finished').count(), 1);
    if (width === 390) {
      await page.getByRole('link', { name: '次の問題へ' }).waitFor();
      await capture(page, 'solved-390');
    }
    await page.close();
  }

  const desktop = await createPage({ width: 1440, height: 900 }, {});
  await navigate(desktop, '#/', 'ツメハイカ');
  const appleIcon = await desktop.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  const manifestHref = await desktop.locator('link[rel="manifest"]').getAttribute('href');
  const manifestUrl = new URL(manifestHref, base);
  const manifestResponse = await desktop.request.get(manifestUrl.href);
  assert.ok(manifestResponse.ok());
  const manifest = await manifestResponse.json();
  assert.equal(manifest.name, 'ツメハイカ');
  assert.equal(new URL(manifest.start_url, manifestUrl).href, base);
  for (const [url, size] of [[new URL(appleIcon, base), 180], ...manifest.icons.map(icon => [new URL(icon.src, manifestUrl), Number(icon.sizes.split('x')[0])])]) {
    const response = await desktop.request.get(url.href);
    assert.ok(response.ok());
    const png = await response.body();
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size]);
  }
  const og = await desktop.locator('meta[property="og:image"]').getAttribute('content');
  const ogPath = new URL(og, base).pathname.split('/assets/')[1];
  assert.ok((await desktop.request.get(new URL(`assets/${ogPath}`, base).href)).ok());
  await capture(desktop, 'cover-1440');
  await navigate(desktop, '#/catalog', '問題集');
  assert.equal(await desktop.locator('.chapter').count(), 4);
  assert.match(await desktop.locator('.chapter').first().innerText(), /^二手詰め/);
  await capture(desktop, 'catalog-1440');
  const menu = desktop.getByLabel('メニュー', { exact: true }).first();
  await menu.focus();
  await desktop.keyboard.press('Enter');
  await desktop.getByRole('navigation').getByRole('link', { name: '遊び方' }).waitFor();
  await desktop.keyboard.press('Escape');
  assert.equal(await desktop.locator('.game-menu[open]').count(), 0);
  await menu.click();
  await desktop.getByRole('navigation').getByRole('link', { name: '遊び方' }).click();
  await desktop.getByRole('heading', { name: '遊び方', exact: true }).waitFor();
  assert.equal(await desktop.locator('.help-section').count(), 5);
  await capture(desktop, 'help-1440');
  await desktop.getByRole('link', { name: '二手詰め・初級を試す', exact: true }).click();
  await desktop.waitForURL('**/play/SP-1001/');
  await desktop.getByRole('heading', { name: '二手詰め', exact: true }).waitFor();
  const initial = await layout(desktop);
  assert.equal((await desktop.locator('.play-surface').boundingBox()).width, 640);
  assert.equal(await desktop.getByRole('link', { name: '問題集に戻る' }).count(), 0);
  await capture(desktop, 'play-1440');
  const initialDesktopPositions = await positionsBelowShelf(desktop);
  await book(desktop, 0).click();
  assert.deepEqual(await positionsBelowShelf(desktop), initialDesktopPositions);
  // The next book can be selected during an animation without creating another move.
  const shortMove = await desktop.evaluate(() => {
    const book = document.querySelector('[data-index="0"]');
    document.querySelector('[data-gap="1"]').click();
    const [animation] = book.getAnimations();
    const { duration } = animation.effect.getTiming();
    animation.pause();
    const position = fraction => {
      animation.currentTime = duration * fraction;
      const styles = getComputedStyle(book);
      return { x: Math.abs(parseFloat(styles.translate)), y: new DOMMatrixReadOnly(styles.transform).m42 };
    };
    const start = position(0);
    const lifting = position(0.24);
    const lifted = position(0.52);
    const landing = position(0.78);
    const end = position(0.99);
    position(0.5);
    const leftBeforeSelection = book.getBoundingClientRect().left;
    document.querySelector('[data-index="1"]').click();
    const continues = animation.playState !== 'idle' && book.getBoundingClientRect().left === leftBeforeSelection;
    animation.play();
    return {
      duration,
      overlapsLift: lifting.x < start.x && lifting.y > lifted.y,
      overlapsLanding: landing.x > 0 && landing.y > lifted.y,
      settles: end.x === 0 && Math.abs(end.y) < 1,
      continues,
      preserved: book === document.querySelector('[data-index="1"]'),
    };
  });
  assert.deepEqual(shortMove, { duration: 250, overlapsLift: true, overlapsLanding: true, settles: true, continues: true, preserved: true });
  assert.equal(await desktop.locator('.book[aria-pressed="true"]').count(), 1);
  assert.equal(await counter(desktop), 1);
  assert.equal(await desktop.locator('.counter').getAttribute('data-state'), 'low');
  await desktop.waitForFunction(() => document.getAnimations().length === 0);
  const beforeHint = await layout(desktop);
  const beforeHintSave = await desktop.evaluate(() => localStorage.getItem('tsume-haika:v2'));
  const hint = desktop.getByRole('button', { name: 'ヒント', exact: true });
  await hint.click();
  await desktop.getByRole('dialog').getByRole('button', { name: '戻る', exact: true }).click();
  assert.deepEqual(await layout(desktop), beforeHint);
  assert.equal(await desktop.evaluate(() => localStorage.getItem('tsume-haika:v2')), beforeHintSave);
  await hint.click();
  await desktop.getByRole('dialog').getByRole('button', { name: 'ヒントを見る', exact: true }).click();
  await desktop.getByRole('heading', { name: '初手のヒント' }).waitFor();
  assert.deepEqual((await layout(desktop)).ids, normal.books);
  assert.equal(await desktop.locator('.book:disabled').count(), 10);
  const firstStep = normal.solution[0];
  assert.equal(await desktop.locator('.book.selected').count(), 0);
  assert.equal(await desktop.locator('.gaps .indicated').count(), 0);
  assert.match(await desktop.locator('#board-prompt').innerText(), /最初の一手では/);
  await desktop.getByRole('button', { name: 'もう少しヒントを見る' }).click();
  assert.equal(await desktop.locator('.gaps .indicated').count(), 0);
  await desktop.getByRole('button', { name: 'もう少しヒントを見る' }).click();
  assert.deepEqual(await desktop.locator('.book.selected').evaluateAll(nodes => nodes.map(node => Number(node.dataset.bookId))), firstStep.moved);
  const firstGap = firstStep.to_index < firstStep.from_index ? firstStep.to_index : firstStep.to_index + firstStep.count;
  assert.equal(await desktop.locator('.gaps .indicated').evaluate(marker => [...marker.parentElement.children].indexOf(marker)), firstGap);
  assert.match(await desktop.locator('#board-prompt').innerText(), /に移動します。$/);
  assert.equal(await desktop.getByRole('button', { name: '一手進める' }).count(), 0);
  await desktop.getByRole('button', { name: 'プレイに戻る' }).click();
  assert.deepEqual(await layout(desktop), beforeHint);
  assert.equal(await counter(desktop), 1);
  assert.equal(await desktop.locator('.book[aria-pressed="true"]').count(), 1);
  const afterHintSave = await desktop.evaluate(() => JSON.parse(localStorage.getItem('tsume-haika:v2')));
  assert.deepEqual(afterHintSave.attempts, JSON.parse(beforeHintSave).attempts);
  assert.deepEqual(afterHintSave.settings, JSON.parse(beforeHintSave).settings);
  assert.equal(afterHintSave.records[normal.id].hintLevel, 3);
  assert.equal(afterHintSave.records[normal.id].viewed, undefined);
  assert.ok(await hint.evaluate(button => document.activeElement === button));
  await action(desktop, 'back').click();
  assert.equal(await counter(desktop), 0);
  await desktop.reload();
  await desktop.getByRole('heading', { name: '二手詰め' }).waitFor();
  await action(desktop, 'forward').click();
  assert.equal(await counter(desktop), 1);
  await desktop.locator('.move-log summary').click();
  assert.match(await desktop.locator('#history').innerText(), /第1手/);
  await book(desktop, 0).click();
  await insert(desktop, 1).click();
  assert.equal(await desktop.locator('.counter').getAttribute('data-state'), 'limit');
  assert.equal(await desktop.locator('.counter-label').innerText(), '残り0手');
  assert.match(await desktop.locator('#board-prompt').innerText(), /「戻す」か「やり直す」で再開/);
  const atLimit = await layout(desktop);
  assert.equal(await desktop.locator('.book:disabled').count(), 10);
  await book(desktop, 0).dispatchEvent('click');
  assert.equal(await desktop.locator('[data-gap]').count(), 0);
  await action(desktop, 'back').click();
  assert.equal(await counter(desktop), 1);
  assert.equal(await desktop.locator('.book:enabled').count(), 10);
  await action(desktop, 'forward').click();
  assert.equal(await counter(desktop), 2);
  assert.deepEqual(await layout(desktop), atLimit);
  assert.equal(await desktop.locator('.book:disabled').count(), 10);
  await desktop.reload();
  await desktop.locator('.book:disabled').first().waitFor();
  assert.equal(await counter(desktop), 2);
  await action(desktop, 'restart').click();
  assert.deepEqual(await layout(desktop), initial);
  await desktop.getByRole('button', { name: '元に戻す', exact: true }).click();
  assert.equal(await counter(desktop), 2);
  assert.deepEqual(await layout(desktop), atLimit);
  assert.equal(await desktop.locator('.book:disabled').count(), 10);
  assert.equal(await desktop.getByRole('button', { name: '元に戻す', exact: true }).count(), 0);
  await action(desktop, 'restart').click();
  await book(desktop, 0).click();
  const longMove = await desktop.evaluate(() => {
    const book = document.querySelector('[data-index="0"]');
    document.querySelector('[data-gap="9"]').click();
    const animation = book.getAnimations()[0];
    animation.pause();
    animation.currentTime = 150;
    const position = () => ({ left: book.getBoundingClientRect().left, bottom: book.firstElementChild.getBoundingClientRect().bottom });
    document.querySelector('[data-index="0"]').click();
    const midway = position();
    document.querySelector('[data-gap="1"]').click();
    const continued = position();
    const continuous = Math.abs(continued.left - midway.left) < 1 && Math.abs(continued.bottom - midway.bottom) < 1;
    const replacement = book.getAnimations()[0];
    document.querySelector('#controls [data-action="restart"]').click();
    return { duration: animation.effect.getTiming().duration, continuous, canceled: replacement.playState === 'idle' };
  });
  assert.deepEqual(longMove, { duration: 350, continuous: true, canceled: true });
  assert.equal(await counter(desktop), 0);
  assert.deepEqual(await layout(desktop), initial);
  const [firstNormal, secondNormal] = normal.solution;
  const source = book(desktop, firstNormal.from_index);
  await source.focus();
  await desktop.keyboard.press('Enter');
  assert.equal(await source.getAttribute('aria-pressed'), 'true');
  await desktop.keyboard.press('Escape');
  assert.equal(await source.getAttribute('aria-pressed'), 'false');
  await source.click();
  await desktop.keyboard.press('Tab');
  await insert(desktop, firstNormal.to_index).focus();
  await desktop.waitForFunction(to => {
    const marker = document.querySelector(`[data-gap="${to}"]`);
    return getComputedStyle(marker.querySelector('i')).clipPath.startsWith('polygon')
      && Number(getComputedStyle(marker.querySelector('i')).scale) > 1
      && getComputedStyle(marker, '::before').content === 'none';
  }, firstNormal.to_index);
  await desktop.keyboard.press('Enter');
  await desktop.waitForFunction(() => document.getAnimations().length === 0);
  await book(desktop, secondNormal.from_index).click();
  await book(desktop, secondNormal.from_index + 1).click();
  const finishMotion = await desktop.evaluate(async to => {
    const board = document.querySelector('#board');
    const result = document.querySelector('#result');
    document.querySelector(`[data-gap="${to}"]`).click();
    const awaiting = result.inert;
    const boardFinishedBeforeLanding = board.classList.contains('finished');
    const movement = board.getAnimations({ subtree: true });
    const slideDuration = Math.max(...movement.map(animation => animation.effect.getTiming().duration));
    const revealed = new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (!result.inert) { observer.disconnect(); resolve(); }
      });
      observer.observe(result, { attributes: true, attributeFilter: ['inert'] });
    });
    movement.forEach(animation => animation.finish());
    await new Promise(requestAnimationFrame);
    const wave = [...board.querySelectorAll('.spine')].map(spine => {
      const animation = spine.getAnimations().find(candidate => candidate.effect.getKeyframes().some(frame => frame.offset === 0.81));
      return { delay: animation?.effect.getTiming().delay, frames: animation?.effect.getKeyframes().map(frame => frame.transform) };
    });
    const resultHiddenDuringWave = result.inert;
    await revealed;
    return {
      awaiting, boardFinishedBeforeLanding, slideDuration, resultHiddenDuringWave, wave,
      detailsHiddenAtTitle: getComputedStyle(result.querySelector('.result-actions')).visibility === 'hidden',
    };
  }, secondNormal.to_index);
  assert.equal(finishMotion.awaiting, true);
  assert.equal(finishMotion.boardFinishedBeforeLanding, false);
  assert.equal(finishMotion.slideDuration, 290);
  assert.equal(finishMotion.resultHiddenDuringWave, true);
  assert.equal(finishMotion.detailsHiddenAtTitle, true);
  assert.deepEqual(finishMotion.wave, Array.from({ length: 10 }, (_, index) => ({
    delay: finishDelay('success') * 1000 + index * VICTORY_MOTION.bookStagger,
    frames: ['translateY(0px)', `translateY(-${VICTORY_MOTION.lift}px)`, 'translateY(0px)',
      `translateY(-${VICTORY_MOTION.rebound}px)`, 'translateY(0px)'],
  })));
  await desktop.getByRole('heading', { name: '正解', exact: true }).waitFor();
  assert.equal(await desktop.locator('#board.finished').count(), 1);
  await desktop.getByRole('link', { name: '次の問題へ' }).waitFor();
  await desktop.waitForFunction(() => document.getAnimations().length === 0);
  await capture(desktop, 'solved-1440');
  await desktop.getByRole('button', { name: '解答を見る' }).click();
  await desktop.getByRole('dialog').getByRole('button', { name: '戻る' }).click();
  assert.equal(await desktop.getByRole('heading', { name: '解答手順' }).count(), 0);
  await desktop.getByRole('button', { name: '解答を見る' }).click();
  await desktop.getByRole('dialog').getByRole('button', { name: '解答を見る' }).click();
  await desktop.getByRole('heading', { name: '解答手順' }).waitFor();
  for (const step of normal.solution) {
    await action(desktop, 'forward').click();
    assert.deepEqual((await layout(desktop)).ids, step.state);
    await desktop.waitForFunction(() => document.getAnimations().length === 0);
  }
  await desktop.waitForFunction(() => document.getAnimations().length === 0);
  await desktop.getByRole('button', { name: 'プレイに戻る' }).click();
  assert.equal(await counter(desktop), 2);
  await navigate(desktop, '#/catalog/2/easy', '二手詰め');
  assert.equal(await desktop.locator('.puzzle-cell').count(), 30);
  assert.match(await desktop.locator('.level-nav [aria-current]').innerText(), /初級.*1 \/ 30/s);
  assert.match(await desktop.locator('[href="play/SP-1001/"]').getAttribute('aria-label'), /ヒント使用正解/);
  await capture(desktop, 'puzzles-1440');
  await desktop.getByLabel('未解答のみ').check();
  assert.equal(await desktop.locator('[href="play/SP-1001/"]').count(), 0);
  await desktop.locator('.level-nav a[href="#/catalog/2/normal"]').click();
  await desktop.locator('.level-nav [aria-current][href="#/catalog/2/normal"]').waitFor();
  assert.equal(await desktop.getByLabel('未解答のみ').isChecked(), true);
  await desktop.locator('.puzzle-cell').first().click();
  await desktop.goBack();
  await desktop.locator('.level-nav [aria-current][href="#/catalog/2/normal"]').waitFor();
  assert.equal(await desktop.getByLabel('未解答のみ').isChecked(), true);
  await desktop.reload();
  await desktop.getByLabel('未解答のみ').waitFor();
  assert.equal(await desktop.getByLabel('未解答のみ').isChecked(), true);
  await navigate(desktop, '#/', 'ツメハイカ');
  assert.equal(await desktop.getByRole('link', { name: /続きから/ }).count(), 0);

  const page = await createPage({ width: 390, height: 844 }, { reducedMotion: 'reduce' });
  await navigate(page, '#/daily', '三手詰め');
  assert.doesNotMatch(await page.locator('main').innerText(), /上段の数字を小さい順に|1手で1冊または隣り合う2冊を移動。/);
  assert.equal(await page.locator('.problem-meta').innerText(), `今日の一問 ${config.startDate.replaceAll('-', '.')}`);
  assert.equal(await page.locator('.problem-meta time').getAttribute('datetime'), config.startDate);
  assert.equal(await page.locator('.problem-level').count(), 0);
  const dailyInitial = await layout(page);
  assert.deepEqual(dailyInitial.ids, daily.books);
  assert.equal(await page.locator('main a[href="#/records"]').count(), 0);
  assert.equal(await page.getByRole('button', { name: '解答を見る' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'ヒント', exact: true }).count(), 0);
  await capture(page, 'daily-390');
  await navigate(page, '#/records', '解答記録');
  assert.equal(await page.locator('.daily-list li').count(), 0);
  await navigate(page, '#/', 'ツメハイカ');
  assert.equal(await page.getByRole('link', { name: /続きから/ }).count(), 0);
  await page.locator('.daily-entry').click();
  await page.getByRole('heading', { name: '三手詰め', exact: true }).waitFor();
  for (let turn = 0; turn < daily.min_moves; turn++) {
    await book(page, 0).click();
    await insert(page, 1).click();
  }
  assert.equal(await counter(page), daily.min_moves);
  assert.equal(await page.locator('.book:disabled').count(), 10);
  assert.equal(await page.locator('[data-gap]').count(), 0);
  await action(page, 'restart').click();
  const first = daily.solution[0];
  await playStep(page, first);
  await playStep(page, daily.solution[1]);
  await action(page, 'back').click();
  const undoRestart = page.getByRole('button', { name: '元に戻す', exact: true });
  await page.setViewportSize({ width: 320, height: 568 });
  await action(page, 'restart').focus();
  await page.keyboard.press('Enter');
  assert.deepEqual(await layout(page), dailyInitial);
  assert.ok(await undoRestart.evaluate(button => document.activeElement === button));
  await capture(page, 'restart-320');
  await page.keyboard.press('Enter');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual((await layout(page)).ids, first.state);
  assert.equal(await action(page, 'forward').isEnabled(), true);
  await action(page, 'forward').click();
  assert.deepEqual((await layout(page)).ids, daily.solution[1].state);
  await action(page, 'restart').click();
  await playStep(page, first);
  assert.equal(await undoRestart.count(), 0);
  const midway = await layout(page);
  assert.deepEqual(midway.ids, first.state);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  assert.equal(await counter(page), 1);
  await page.evaluate(() => {
    const prototype = CanvasRenderingContext2D.prototype;
    const fillText = prototype.fillText;
    window.imageText = [];
    prototype.fillText = function (...args) {
      window.imageText.push(args[0]);
      return fillText.apply(this, args);
    };
  });
  await downloadPuzzleImage(page, `tsume-haika-${config.startDate}-1.png`);
  const imageText = await page.evaluate(() => window.imageText);
  assert.ok(imageText.includes('上段の数字を小さい順に'));
  assert.ok(imageText.includes('1手で1冊または隣り合う2冊を移動。'));
  assert.ok(imageText.includes('1 / 3'));
  assert.deepEqual(imageText.filter(value => /^\d{3}$/.test(value)), midway.labels.map(([code]) => code));
  assert.deepEqual(await layout(page), midway);
  await page.locator('a[href="#/"]').first().click();
  const resume = page.getByRole('link', { name: /続きから/ });
  assert.equal(await resume.locator('span').innerText(), `今日の一問 ${dateLabel(config.startDate)}`);
  assert.equal(await resume.getAttribute('href'), `daily/${config.startDate}/`);
  await resume.click();
  assert.deepEqual(await layout(page), midway);
  for (const step of daily.solution.slice(1)) await playStep(page, step);
  await page.getByRole('heading', { name: '正解', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  assert.equal(await page.locator('main a[href="#/records"]').count(), 0);
  assert.equal(await page.getByRole('button', { name: '解答を見る' }).count(), 0);
  for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    const resultMetrics = await page.locator('.result').evaluate(result => {
      const bounds = selector => result.querySelector(selector).getBoundingClientRect();
      const panel = result.getBoundingClientRect();
      const summary = bounds('.result-summary');
      const share = bounds('[data-action="share"]');
      const xShare = bounds('.result-share a');
      return {
        fits: panel.right <= innerWidth && document.documentElement.scrollWidth === innerWidth,
        summaryAbove: summary.bottom < share.top,
        alignedButtons: share.top === xShare.top && share.height === xShare.height,
        touchTargets: share.height >= 44 && xShare.height >= 44,
      };
    });
    assert.deepEqual(resultMetrics, { fits: true, summaryAbove: true, alignedButtons: true, touchTargets: true });
    await capture(page, `daily-result-${width}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const dailyLink = `${base}daily/${config.startDate}/`;
  await page.context().route('https://twitter.com/intent/tweet?**', route => route.fulfill({ body: 'X Web Intent' }));
  const popupReady = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Xで共有', exact: true }).click();
  const popup = await popupReady;
  const intent = new URL(popup.url());
  assert.equal(intent.origin + intent.pathname, 'https://twitter.com/intent/tweet');
  assert.equal(intent.searchParams.get('url'), dailyLink);
  const intentText = intent.searchParams.get('text');
  assert.match(intentText, /^ツメハイカ　今日の一問\n[^\n]+\n\n三手詰め　正解\n3 \/ 3手\n\n#ツメハイカ$/);
  assert.equal(intentText.split('\n')[1], dateLabel(config.startDate));
  await popup.close();
  await page.evaluate(() => Object.defineProperty(navigator, 'share', {
    configurable: true, value: async ({ text }) => { window.sharedResult = text; },
  }));
  await page.getByRole('button', { name: '結果を共有' }).click();
  assert.equal(await page.evaluate(() => window.sharedResult), `${intentText}\n${dailyLink}`);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('denied'); } } });
  });
  await page.getByRole('button', { name: '結果を共有' }).click();
  assert.equal(await page.getByRole('textbox', { name: '共有文' }).inputValue(), `${intentText}\n${dailyLink}`);
  await page.getByLabel('メニュー', { exact: true }).click();
  await page.getByRole('navigation').getByRole('link', { name: '解答記録', exact: true }).click();
  await page.getByRole('heading', { name: '解答記録', exact: true }).waitFor();
  await page.locator(`[data-calendar-date="${config.startDate}"]`).click();
  const record = page.locator('#calendar-detail');
  assert.equal(await record.getByRole('link', { name: 'もう一度挑戦する' }).getAttribute('href'), `daily/${config.startDate}/#/daily/${config.startDate}/retry`);
  assert.equal(await record.locator('time').getAttribute('datetime'), config.startDate);
  assert.match(await record.innerText(), /三手詰め/);
  assert.match(await record.innerText(), /最少解答手数\s*3手/);
  assert.equal(await record.getByText('自力正解', { exact: true }).count(), 1);
  assert.doesNotMatch(await record.innerText(), /No\.\d+/);
  assert.deepEqual(await page.locator('.all-time-stats dd b').allTextContents(), ['1', '1', '1']);
  await capture(page, 'records-390');
  await page.locator('.records-nav').getByRole('link', { name: '通常問題集' }).click();
  await page.locator('.total-record').waitFor();
  assert.match(await page.locator('.total-record').innerText(), /解答閲覧 0問/);
  assert.equal(await page.locator('.daily-list').count(), 0);
  await navigate(page, '#/settings', '設定');
  await capture(page, 'settings-390');
  await page.getByLabel('アニメーション').uncheck();
  await page.getByRole('button', { name: '初期化', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '初期化する' }).click();
  await page.getByRole('status').filter({ hasText: '解答記録を初期化しました。' }).waitFor();
  await page.reload();
  assert.equal(await page.getByLabel('アニメーション').isChecked(), false);
  await navigate(page, '#/records', '解答記録');
  assert.equal(await page.locator('.daily-list').count(), 0);
  assert.deepEqual(await page.locator('.all-time-stats dd b').allTextContents(), ['0', '0', '0']);

  const denied = await createPage({ width: 375, height: 667 }, {});
  await denied.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('denied', 'SecurityError'); },
  }));
  await navigate(denied, '#/play/SP-1001', '二手詰め');
  for (const step of normal.solution) await playStep(denied, step);
  await denied.getByRole('heading', { name: '正解' }).waitFor();
  const rollover = await createPage({ width: 320, height: 568 }, { timezoneId: 'Pacific/Honolulu' }, false);
  const justBeforeLaunch = new Date(launchInstant - 15_000);
  await rollover.clock.install({ time: justBeforeLaunch });
  await rollover.clock.pauseAt(new Date(launchInstant - 10_000));
  await navigate(rollover, '#/daily', '今日の一問');
  assert.match(await rollover.locator('main').innerText(), /から出題します/);
  assert.equal(await rollover.locator('main a[href="#/records"]').count(), 0);
  await rollover.clock.fastForward(10_000);
  await rollover.locator(`.problem-meta time[datetime="${config.startDate}"]`).waitFor();
  assert.deepEqual((await layout(rollover)).ids, daily.books);
  assert.equal(await rollover.getByRole('button', { name: '解答を見る', exact: true }).count(), 0);
  assert.ok(await rollover.locator('.problem-meta').evaluate(meta => {
    const label = meta.querySelector('.daily-kicker').getBoundingClientRect();
    const date = meta.querySelector('time').getBoundingClientRect();
    return date.top === label.top && date.left > label.right;
  }));
  assert.ok(await rollover.locator('#controls').evaluate(node => node.getBoundingClientRect().bottom < innerHeight));
  assert.ok(await rollover.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  await playStep(rollover, daily.solution[0]);
  await rollover.clock.fastForward(86_400_000);
  const nextDaily = rollover.getByRole('link', { name: '新しい問題へ', exact: true });
  await nextDaily.waitFor();
  assert.equal(await rollover.getByRole('button', { name: '解答を見る', exact: true }).count(), 1);
  assert.equal(rollover.url(), `${base}daily/${config.startDate}/`);
  assert.deepEqual((await layout(rollover)).ids, daily.solution[0].state);
  assert.equal(await counter(rollover), 1);
  await rollover.reload();
  await nextDaily.waitFor();
  assert.equal(await counter(rollover), 1);
  await nextDaily.click();
  const nextDate = new Date(Date.parse(config.startDate) + 86_400_000).toISOString().slice(0, 10);
  await rollover.locator(`.problem-meta time[datetime="${nextDate}"]`).waitFor();
  assert.deepEqual((await layout(rollover)).ids, dailyBank[1].books);
  const lastDay = await createPage({ width: 390, height: 844 }, {});
  await lastDay.clock.setFixedTime(new Date(launchInstant + 364 * 86_400_000));
  await navigate(lastDay, '#/daily', '三手詰め');
  assert.equal(await lastDay.locator('.problem-meta time').getAttribute('datetime'), schedule.endDate);
  await lastDay.clock.setFixedTime(new Date(launchInstant + 365 * 86_400_000));
  await lastDay.reload();
  await lastDay.locator(`.problem-meta time[datetime="${schedule.endDate}"]`).waitFor();
  await navigate(lastDay, '#/daily', '今日の一問');
  await lastDay.getByText(/現在の配信分は/).waitFor();
  assert.equal(await lastDay.locator('#board').count(), 0);
  await navigate(lastDay, `#/daily/${schedule.endDate}`, '三手詰め');
  assert.equal(await lastDay.locator('.problem-meta time').getAttribute('datetime'), schedule.endDate);
  assert.deepEqual((await layout(lastDay)).ids, dailyBank.at(-1).books);

  const archive = await createPage({ width: 390, height: 844 }, { reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' });
  await navigate(archive, '#/daily-archive', '過去7日分');
  assert.equal(await archive.locator('.daily-archive li').count(), 0);
  await archive.clock.setFixedTime(new Date(launchInstant + 8 * 86_400_000 + 3_600_000));
  await archive.reload();
  await archive.locator('.daily-archive li').first().waitFor();
  const archiveDates = await archive.locator('.daily-archive time').evaluateAll(nodes => nodes.map(node => node.dateTime));
  const expectedDates = Array.from({ length: 7 }, (_, index) => new Date(Date.parse(config.startDate) + (7 - index) * 86_400_000).toISOString().slice(0, 10));
  assert.deepEqual(archiveDates, expectedDates);
  await capture(archive, 'daily-archive-390');
  await archive.setViewportSize({ width: 320, height: 568 });
  assert.ok(await archive.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  await capture(archive, 'daily-archive-320');
  const past = dailyBank[7];
  await archive.locator('.daily-archive li').first().getByRole('link', { name: '問題', exact: true }).click();
  await archive.locator('#board').waitFor();
  await playStep(archive, past.solution[0]);
  await archive.getByRole('button', { name: '解答を見る', exact: true }).click();
  await archive.getByRole('dialog').getByRole('button', { name: '戻る', exact: true }).click();
  assert.equal(await counter(archive), 1);
  await archive.getByLabel('メニュー', { exact: true }).click();
  await archive.getByRole('navigation').getByRole('link', { name: '過去7日分', exact: true }).click();
  await archive.locator('.daily-archive li').first().getByRole('link', { name: '解答', exact: true }).click();
  await archive.getByRole('dialog').getByRole('button', { name: '解答を見る', exact: true }).click();
  await archive.getByRole('heading', { name: '解答手順', exact: true }).waitFor();
  assert.equal(await archive.locator('.problem-level').innerText(), ['', '一', '二', '三', '四', '五'][past.min_moves] + '手詰め');
  for (const step of past.solution) {
    await action(archive, 'forward').click();
    assert.deepEqual((await layout(archive)).ids, step.state);
  }
  await archive.getByRole('button', { name: 'プレイに戻る', exact: true }).click();
  assert.equal(await counter(archive), 1);
  assert.deepEqual((await layout(archive)).ids, past.solution[0].state);
  const archiveSave = await archive.evaluate(() => JSON.parse(localStorage.getItem('tsume-haika:v2')));
  assert.equal(archiveSave.daily[expectedDates[0]].viewed, true);
  assert.deepEqual(archiveSave.records, {});
  const todayDate = new Date(Date.parse(config.startDate) + 8 * 86_400_000).toISOString().slice(0, 10);
  await archive.goto(`${base}#/daily/${todayDate}/solution`);
  await archive.locator('#board').waitFor();
  assert.equal(await archive.getByRole('dialog').count(), 0);
  assert.equal(await archive.getByRole('button', { name: '解答を見る', exact: true }).count(), 0);
  assert.deepEqual((await layout(archive)).ids, dailyBank[8].books);
  await verifyHintsCalendar({ browser, base, screenshots, normal: bank, schedule });
  await verifySupport({ browser, base, screenshots, bank, schedule });
  await verifySound(browser, base, screenshots, normal, errors);
  assert.deepEqual(errors, []);
  console.log(`Chrome ${browser.version()}: mobile 320/375/390/430, desktop 1440, saves, replay, keyboard, daily, and relative URL checks passed.`);
  console.log(`Screenshots: ${screenshots}`);
  }
} finally {
  await browser?.close();
  server.close();
}
