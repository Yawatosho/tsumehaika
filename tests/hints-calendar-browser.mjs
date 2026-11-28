import assert from 'node:assert/strict';
import { join } from 'node:path';
import { booksFor } from '../js/books.js';
import { Game } from '../js/game.js';
import { attemptKey, createStore, SAVE_KEY } from '../js/storage.js';
import { dailyPuzzle } from '../js/daily.js';

export async function verifyHintsCalendar({ browser, base, screenshots, normal, schedule }) {
  const fixture = createStore(() => ({ getItem: () => null })).data;
  fixture.settings.animation = false;
  fixture.settings.sound.bgmEnabled = false;
  fixture.settings.sound.seEnabled = false;
  const legacyId = normal.at(-1).id;
  fixture.records[legacyId] = { solved: true, best: 5, attempts: 2 };
  function seed(date, state) {
    const { puzzle } = dailyPuzzle(date, schedule);
    const cleared = state === 'solved' || state === 'assisted';
    fixture.daily[date] = { id: puzzle.id, attempts: 2,
      ...(cleared ? { [state]: true, best: puzzle.min_moves } : {}),
      ...(state === 'viewed' || state === 'assisted' || date === '2026-11-26' ? { viewed: true } : {}),
    };
    if (cleared || state === 'playing') {
      const game = new Game(puzzle.books);
      for (const step of cleared ? puzzle.solution : puzzle.solution.slice(0, 1)) game.move(step.from_index, step.count, step.to_index);
      fixture.attempts[attemptKey(puzzle.id, date)] = { id: puzzle.id, date, snapshot: game.snapshot(), complete: game.complete,
        ...(cleared ? { result: state } : {}) };
    }
  }
  for (const [date, state] of [
    ['2026-11-25', 'solved'], ['2026-11-26', 'solved'], ['2026-11-27', 'assisted'],
    ['2026-11-28', 'playing'], ['2026-11-29', 'viewed'], ['2026-11-30', 'solved'],
    ['2026-12-01', 'solved'], ['2026-12-02', 'assisted'], ['2026-12-03', 'solved'], ['2026-12-04', 'playing'],
  ]) seed(date, state);
  const errors = [];
  const contexts = [];
  async function newPage(width, { animation = false, reducedMotion = 'reduce', date = '2026-12-03T15:30:00Z' } = {}) {
    const context = await browser.newContext({ viewport: { width, height: width === 1440 ? 1000 : 844 },
      timezoneId: 'Pacific/Honolulu', reducedMotion });
    contexts.push(context);
    await context.route('https://www.googletagmanager.com/**', route => route.fulfill({ body: '' }));
    const save = structuredClone(fixture);
    save.settings.animation = animation;
    await context.addInitScript(({ key, save }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(save)); }, { key: SAVE_KEY, save });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    await page.clock.setFixedTime(new Date(date));
    return page;
  }
  const saveOf = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), SAVE_KEY);
  const confirmHint = async page => {
    await page.getByRole('button', { name: 'ヒント', exact: true }).click();
    await page.getByRole('dialog', { name: '初手のヒントを表示しますか？', exact: true }).getByRole('button', { name: 'ヒントを見る', exact: true }).click();
    await page.getByRole('heading', { name: '初手のヒント', exact: true }).waitFor();
  };
  const fit = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  const capture = async (page, name) => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.screenshot({ path: join(screenshots, name + '.png'), fullPage: true, animations: 'disabled' });
  };
  async function move(page, step) {
    await page.locator(`[data-index="${step.from_index}"]`).click();
    if (step.count === 2) await page.locator(`[data-index="${step.from_index + 1}"]`).click();
    await page.locator(`[data-gap="${step.to_index}"]`).click();
  }
  const boardState = page => page.evaluate(() => ({
    ids: [...document.querySelectorAll('.book')].map(node => Number(node.dataset.bookId)),
    selected: [...document.querySelectorAll('.book[aria-pressed="true"]')].map(node => Number(node.dataset.bookId)),
    count: document.querySelector('#count b').textContent,
    history: document.querySelector('#history').textContent,
  }));
  try {
    const cases = [
      normal.find(p => p.solution[0].count === 1), normal.find(p => p.solution[0].count === 2),
      normal.find(p => p.solution[0].to_index === 0),
      normal.find(p => p.solution[0].to_index === 10 - p.solution[0].count), normal[0],
    ];
    for (const [index, width] of [320, 375, 390, 430, 1440].entries()) {
      const page = await newPage(width);
      const puzzle = cases[index];
      await page.goto(base + `play/${puzzle.id}/`);
      await page.locator('#board .book').first().waitFor();
      await move(page, puzzle.solution[0]);
      await page.locator('[data-index="0"]').click();
      const before = await boardState(page);
      const saved = await saveOf(page);
      await page.getByRole('button', { name: 'ヒント', exact: true }).click();
      const confirmation = page.getByRole('dialog', { name: '初手のヒントを表示しますか？', exact: true });
      await confirmation.waitFor();
      assert.equal(await page.locator('.hint-progress').count(), 0);
      assert.deepEqual(await saveOf(page), saved);
      if (width === 320) await capture(page, 'hint-confirmation-320');
      await confirmation.getByRole('button', { name: '戻る', exact: true }).click();
      assert.deepEqual(await boardState(page), before);
      assert.deepEqual(await saveOf(page), saved);
      await page.getByRole('button', { name: 'ヒント', exact: true }).click();
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('dialog').count(), 0);
      assert.deepEqual(await saveOf(page), saved);
      await confirmHint(page);
      const first = puzzle.solution[0];
      const designs = booksFor(puzzle);
      for (const level of [1, 2, 3]) {
        assert.deepEqual(await page.locator('.book').evaluateAll(nodes => nodes.map(node => Number(node.dataset.bookId))), puzzle.books);
        assert.equal(await page.locator('.book:disabled').count(), 10);
        assert.equal(await page.locator('.hint-progress').getAttribute('aria-label'), `ヒント ${level} / 3`);
        assert.equal(await page.locator('.book.selected').count(), level === 1 ? 0 : first.count);
        assert.equal(await page.locator('.gaps .indicated').count(), level === 3 ? 1 : 0);
        const text = await page.locator('#board-prompt').innerText();
        if (level === 1) assert.doesNotMatch(text, /\d{3}|左|右|端/);
        else for (const id of first.moved) assert.ok(text.includes(designs[id].code));
        if (level < 3) assert.doesNotMatch(text, /左|右|端/);
        else {
          const gap = first.to_index < first.from_index ? first.to_index : first.to_index + first.count;
          assert.equal(await page.locator('.gaps .indicated').evaluate(node => [...node.parentElement.children].indexOf(node)), gap);
          assert.equal(await page.getByRole('button', { name: 'もう少しヒントを見る' }).count(), 0);
        }
        assert.equal(await page.getByRole('button', { name: 'プレイに戻る' }).count(), 1);
        await fit(page);
        if (width === 320 || width === 390 || width === 1440) await capture(page, `hint-${level}-${width}`);
        if (level < 3) await page.getByRole('button', { name: 'もう少しヒントを見る' }).click();
      }
      await page.getByRole('button', { name: 'プレイに戻る' }).click();
      assert.deepEqual(await boardState(page), before);
      assert.deepEqual((await saveOf(page)).attempts, saved.attempts);
      assert.deepEqual((await saveOf(page)).settings, saved.settings);
      assert.equal((await saveOf(page)).records[puzzle.id].hintLevel, 3);
      await page.reload();
      await confirmHint(page);
      assert.match(await page.locator('.hint-note').innerText(), /ヒント3まで閲覧済み/);
      assert.equal(await page.locator('.book.selected').count(), 0);
      await page.getByRole('button', { name: 'プレイに戻る' }).click();
      await page.locator('#controls [data-action="restart"]').click();
      assert.equal((await saveOf(page)).records[puzzle.id].hintLevel, 3);
      for (const step of puzzle.solution) await move(page, step);
      await page.getByRole('heading', { name: '正解', exact: true }).waitFor();
      assert.equal(await page.getByText('ヒント使用正解', { exact: true }).count(), 1);
      assert.equal((await saveOf(page)).records[puzzle.id].hinted, true);
      assert.equal((await saveOf(page)).records[legacyId].solved, true);
      await page.goto(base + `#/catalog/${puzzle.min_moves}/${puzzle.relative_difficulty}`);
      await page.locator('.puzzle-grid').waitFor();
      assert.match(await page.locator(`a[href="play/${puzzle.id}/"]`).getAttribute('aria-label'), /ヒント使用正解/);
      await page.getByLabel('未解答のみ').check();
      assert.equal(await page.locator(`a[href="play/${puzzle.id}/"]`).count(), 0);
      await page.getByLabel('未解答のみ').uncheck();
      await page.goto(base + '#/records/normal');
      await page.locator('.total-record').waitFor();
      assert.match(await page.locator('.total-record').innerText(), /2\s*\/ 360問クリア/);
      assert.match(await page.locator('.total-record').innerText(), /ヒント使用正解 1問/);
      await page.goto(base + '#/records/daily');
      await page.locator('.calendar-days').waitFor();
      assert.equal(await page.locator('#calendar-title').innerText(), '2026年12月');
      assert.equal(await page.locator('[aria-current="date"]').getAttribute('data-calendar-date'), '2026-12-04');
      assert.deepEqual(await page.locator('.monthly-stats b').allTextContents(), ['3', '2', '4']);
      assert.deepEqual(await page.locator('.all-time-stats b').allTextContents(), ['7', '4', '4']);
      assert.equal(await page.locator('[data-calendar-date="2026-12-05"]').isDisabled(), true);
      assert.ok(await page.locator('.calendar-day:enabled').evaluateAll(nodes => nodes.every(node => {
        const box = node.getBoundingClientRect(); return box.height >= 44 && box.width >= 36;
      })));
      await page.locator('[data-calendar-date="2026-12-04"]').press('Enter');
      assert.equal(await page.locator('#calendar-detail').getByRole('link', { name: '解答を見る' }).count(), 0);
      await fit(page);
      await capture(page, `calendar-current-${width}`);
      await page.getByRole('button', { name: '前の月', exact: true }).click();
      assert.equal(await page.locator('#calendar-title').innerText(), '2026年11月');
      assert.equal(await page.locator('.calendar-day').count(), 30);
      assert.equal(await page.locator('.calendar-days > :nth-child(7)').getAttribute('data-calendar-date'), '2026-11-01');
      assert.deepEqual(await page.locator('.monthly-stats b').allTextContents(), ['4', '3', '6']);
      assert.deepEqual(await page.locator('.all-time-stats b').allTextContents(), ['7', '4', '4']);
      assert.equal(await page.locator('[data-calendar-date="2026-11-24"]').isDisabled(), true);
      await page.locator('[data-calendar-date="2026-11-25"]').click();
      assert.equal(await page.locator('#calendar-detail a').count(), 0);
      assert.match(await page.locator('#calendar-detail').innerText(), /自力正解/);
      await capture(page, `calendar-old-${width}`);
      await page.locator('[data-calendar-date="2026-11-26"]').click();
      assert.ok(await page.locator('[data-calendar-date="2026-11-26"]').evaluate(node => node.classList.contains('solved')));
      assert.match(await page.locator('#calendar-detail').innerText(), /解答閲覧\s*あり/);
      await page.locator('[data-calendar-date="2026-11-27"]').click();
      assert.equal(await page.locator('#calendar-detail a').count(), 2);
      await page.getByRole('button', { name: '次の月', exact: true }).press('Enter');
      await page.getByRole('button', { name: '次の月', exact: true }).press('Enter');
      assert.equal(await page.locator('#calendar-title').innerText(), '2027年1月');
      assert.deepEqual(await page.locator('.monthly-stats b').allTextContents(), ['0', '0', '0']);
      assert.deepEqual(await page.locator('.all-time-stats b').allTextContents(), ['7', '4', '4']);
      assert.equal(await page.locator('.calendar-day:enabled').count(), 0);
      await fit(page);
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    }
    const page = await newPage(390);
    const legacy = normal.at(-1);
    await page.goto(base + `play/${legacy.id}/`);
    await confirmHint(page);
    await page.getByRole('button', { name: 'プレイに戻る', exact: true }).click();
    await page.getByRole('button', { name: '解答を見る', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '解答を見る', exact: true }).click();
    await page.getByRole('button', { name: 'プレイに戻る', exact: true }).click();
    assert.equal((await saveOf(page)).records[legacyId].solved, true);
    assert.equal((await saveOf(page)).records[legacyId].hintLevel, 1);
    assert.equal((await saveOf(page)).records[legacyId].viewed, true);
    await page.goto(base + `#/catalog/${legacy.min_moves}/${legacy.relative_difficulty}`);
    await page.locator('.puzzle-grid').waitFor();
    assert.match(await page.locator(`a[href="play/${legacy.id}/"]`).getAttribute('aria-label'), /自力正解/);
    await page.goto(base + '#/records/daily');
    await page.getByRole('button', { name: '前の月', exact: true }).click();
    await page.locator('[data-calendar-date="2026-11-28"]').click();
    await page.getByRole('link', { name: '続きから', exact: true }).click();
    await page.locator('#count b').waitFor();
    assert.equal(await page.locator('#count b').textContent(), '1');
    assert.equal(await page.getByRole('button', { name: 'ヒント', exact: true }).count(), 0);
    await page.goto(base + '#/records/daily');
    await page.getByRole('button', { name: '前の月', exact: true }).click();
    await page.locator('[data-calendar-date="2026-11-27"]').click();
    await page.getByRole('link', { name: 'もう一度挑戦する', exact: true }).click();
    await page.locator('#count b').waitFor();
    assert.equal(await page.locator('#count b').textContent(), '0');
    assert.equal(page.url(), base + 'daily/2026-11-27/');
    const replayRecord = (await saveOf(page)).daily['2026-11-27'];
    assert.equal(replayRecord.assisted, true);
    assert.equal(replayRecord.attempts, 2);
    for (const step of dailyPuzzle('2026-11-27', schedule).puzzle.solution) await move(page, step);
    assert.equal((await saveOf(page)).daily['2026-11-27'].attempts, 3);
    assert.equal((await saveOf(page)).daily['2026-11-27'].best, replayRecord.best);
    const leap = await newPage(320, { date: '2028-02-28T15:30:00Z' });
    await leap.goto(base + '#/records/daily');
    await leap.locator('.calendar-days').waitFor();
    assert.equal(await leap.locator('.calendar-day').count(), 29);
    assert.equal(await leap.locator('[aria-current="date"]').getAttribute('data-calendar-date'), '2028-02-29');
    assert.equal(await leap.locator('.calendar-day:enabled').count(), 0);
    await fit(leap);
    for (const reducedMotion of ['reduce', 'no-preference']) {
      const motion = await newPage(375, { animation: true, reducedMotion });
      await motion.goto(base + '#/records/daily');
      await motion.locator('.calendar-panel').waitFor();
      assert.equal(await motion.locator('.calendar-panel').evaluate(node => getComputedStyle(node).animationName), reducedMotion === 'reduce' ? 'none' : 'calendar-fade');
      await motion.locator('[data-calendar-date="2026-12-01"]').click();
      if (reducedMotion === 'reduce') assert.equal(await motion.evaluate(() => document.getAnimations().length), 0);
    }
    assert.deepEqual(errors, []);
    console.log('Hints/calendar: staged disclosure, saved hints, classifications, selection/snapshot preservation, month navigation, UTC/JST, old records, 7-day actions, retry, leap day, keyboard, reduced motion and 320/375/390/430/1440 layouts passed.');
  } finally { await Promise.all(contexts.map(context => context.close())); }
}
