import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createStore, SAVE_KEY } from '../js/storage.js';
import { dailyPuzzle } from '../js/daily.js';

export async function verifySupport({ browser, base, screenshots, bank, schedule }) {
  const contexts = [];
  const errors = [];
  const puzzle = bank[0];
  const saveOf = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), SAVE_KEY);
  const idsOf = page => page.locator('#board .book').evaluateAll(nodes => nodes.map(node => Number(node.dataset.bookId)));
  const labelsOf = page => page.locator('#board .book-label b').allTextContents();
  const selectedOf = page => page.locator('#board .book[aria-pressed="true"]').evaluateAll(nodes => nodes.map(node => Number(node.dataset.bookId)));
  const capture = async (page, name) => page.screenshot({ path: join(screenshots, name + '.png'), fullPage: true, animations: 'disabled' });
  async function move(page, step) {
    await page.locator(`[data-index="${step.from_index}"]`).click();
    if (step.count === 2) await page.locator(`[data-index="${step.from_index + 1}"]`).click();
    await page.locator(`[data-gap="${step.to_index}"]`).click();
  }
  async function checkSupport(page, expected, originalColors) {
    assert.deepEqual(await idsOf(page), expected);
    assert.deepEqual(await labelsOf(page), expected.map(String));
    const rendered = await page.locator('#board .book').evaluateAll(nodes => nodes.map(node => ({
      linked: node.dataset.supportLinked, label: node.getAttribute('aria-label'),
      color: getComputedStyle(node.querySelector('.spine')).backgroundColor,
      token: node.querySelector('.spine').style.getPropertyValue('--book-color'),
      group: node.dataset.supportGroup,
      letter: node.querySelector('.book-label > span').textContent,
      letterVisible: getComputedStyle(node.querySelector('.book-label > span')).display !== 'none',
    })));
    for (const [index, rank] of expected.entries()) {
      const correct = index === 0 && rank === 1 || index === 9 && rank === 10
        || expected[index - 1] === rank - 1 || expected[index + 1] === rank + 1;
      assert.equal(rendered[index].linked, String(correct));
      assert.ok(rendered[index].label.includes(`本 ${rank} `));
      assert.equal(rendered[index].letter, '');
      assert.equal(rendered[index].letterVisible, false);
      if (correct) assert.notEqual(rendered[index].token, 'var(--color-book-muted)');
      if (!correct) assert.equal(rendered[index].token, 'var(--color-book-muted)');
    }
    const groupColors = new Map();
    for (const book of rendered.filter(book => book.linked === 'true')) {
      if (groupColors.has(book.group)) assert.equal(book.color, groupColors.get(book.group));
      groupColors.set(book.group, book.color);
    }
    assert.equal(new Set(groupColors.values()).size, groupColors.size);
    assert.equal(await page.locator('#support-count').count(), 0);
    assert.equal(await page.locator('#support-note').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  }
  try {
    for (const width of [320, 375, 390, 430, 1440]) {
      const data = createStore(() => ({ getItem: () => null })).data;
      data.settings.animation = false;
      data.settings.sound.bgmEnabled = data.settings.sound.seEnabled = false;
      const context = await browser.newContext({ viewport: { width, height: width === 320 ? 568 : 900 }, reducedMotion: 'reduce' });
      contexts.push(context);
      await context.route('https://www.googletagmanager.com/**', route => route.fulfill({ body: '' }));
      await context.addInitScript(({ key, data }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data)); }, { key: SAVE_KEY, data });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
      await page.clock.setFixedTime(new Date('2026-11-30T03:00:00Z'));
      await page.goto(base + `play/${puzzle.id}/`);
      await page.locator('#board .book').first().waitFor();
      const originalLabels = await labelsOf(page);
      const originalLetters = await page.locator('#board .book-label > span:first-of-type').allTextContents();
      const originalColors = await page.locator('#board .book').evaluateAll(nodes => Object.fromEntries(nodes.map(node =>
        [node.dataset.bookId, getComputedStyle(node.querySelector('.spine')).backgroundColor])));
      const toggle = page.getByRole('switch', { name: 'サポート', exact: true });
      assert.equal(await toggle.isChecked(), false);
      await page.locator('[data-index="0"]').click();
      await page.locator('[data-index="1"]').click();
      const beforeSelection = await selectedOf(page);
      const beforeSave = await saveOf(page);
      await toggle.check();
      await checkSupport(page, puzzle.books, originalColors);
      assert.deepEqual(await selectedOf(page), beforeSelection);
      const afterSave = await saveOf(page);
      assert.deepEqual(afterSave.records, beforeSave.records);
      assert.deepEqual(afterSave.daily, beforeSave.daily);
      assert.deepEqual(afterSave.attempts, beforeSave.attempts);
      assert.equal(afterSave.settings.supportMode, true);
      await toggle.focus();
      await page.keyboard.press('Space');
      assert.deepEqual(await labelsOf(page), originalLabels);
      assert.deepEqual(await page.locator('#board .book-label > span:first-of-type').allTextContents(), originalLetters);
      await page.keyboard.press('Space');
      await checkSupport(page, puzzle.books, originalColors);
      if ([320, 390, 1440].includes(width)) await capture(page, `support-initial-${width}`);
      if (width === 390) {
        const downloadReady = page.waitForEvent('download');
        await page.getByRole('button', { name: '問題画像を保存', exact: true }).click();
        const download = await downloadReady;
        assert.equal(download.suggestedFilename(), `tsume-haika-${puzzle.id}-0-support.png`);
        const path = join(screenshots, download.suggestedFilename());
        await download.saveAs(path);
        const png = await readFile(path);
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 760]);
        const grayIndex = await page.locator('.book').evaluateAll(nodes => nodes.findIndex(node => node.dataset.supportLinked === 'false'));
        const pixel = await page.evaluate(async ({ src, index }) => {
          const image = new Image(); image.src = src; await image.decode();
          const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
          const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
          return [...ctx.getImageData((42 + index * 52 + 24) * 2, 500, 1, 1).data];
        }, { src: `data:image/png;base64,${png.toString('base64')}`, index: grayIndex });
        assert.deepEqual(pixel, [203, 209, 215, 255]);
      }
      await page.keyboard.press('Escape');
      await move(page, puzzle.solution[0]);
      await checkSupport(page, puzzle.solution[0].state, originalColors);
      await page.locator('.move-log summary').click();
      assert.match(await page.locator('#history').innerText(), /第1手/);
      assert.doesNotMatch(await page.locator('#history').innerText(), /\d{3}/);
      await page.locator('#controls [data-action="back"]').click();
      await checkSupport(page, puzzle.books, originalColors);
      await page.locator('#controls [data-action="forward"]').click();
      await checkSupport(page, puzzle.solution[0].state, originalColors);
      const movedSave = await saveOf(page);
      await toggle.uncheck();
      assert.match(await page.locator('#history').innerText(), /\d{3}/);
      const restoredColors = await page.locator('#board .book').evaluateAll(nodes => Object.fromEntries(nodes.map(node =>
        [node.dataset.bookId, getComputedStyle(node.querySelector('.spine')).backgroundColor])));
      assert.deepEqual(restoredColors, originalColors);
      assert.deepEqual((await saveOf(page)).attempts, movedSave.attempts);
      await toggle.check();
      await page.reload();
      await page.locator('#board .book').first().waitFor();
      assert.equal(await toggle.isChecked(), true);
      assert.equal(await page.locator('#count b').textContent(), '1');
      await checkSupport(page, puzzle.solution[0].state, originalColors);
      if (width === 390) {
        for (const step of puzzle.solution.slice(1)) await move(page, step);
        await page.getByRole('heading', { name: '正解', exact: true }).waitFor();
        assert.equal((await saveOf(page)).records[puzzle.id].solved, true);
        assert.equal((await saveOf(page)).records[puzzle.id].hinted, undefined);
        assert.equal((await saveOf(page)).records[puzzle.id].viewed, undefined);
        assert.equal(await page.locator('#support-count').count(), 0);
        await checkSupport(page, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], originalColors);
        await page.getByRole('button', { name: 'ヒント', exact: true }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'ヒントを見る', exact: true }).click();
        await page.getByRole('heading', { name: '初手のヒント', exact: true }).waitFor();
        await checkSupport(page, puzzle.books, originalColors);
        await page.getByRole('button', { name: 'もう少しヒントを見る', exact: true }).click();
        assert.match(await page.locator('#board-prompt').innerText(), new RegExp(`^${puzzle.solution[0].moved.join('と')}の本`));
        await page.getByRole('button', { name: 'プレイに戻る', exact: true }).click();
        await page.getByRole('button', { name: '解答を見る', exact: true }).click();
        await page.getByRole('dialog').getByRole('button', { name: '解答を見る', exact: true }).click();
        await page.getByRole('heading', { name: '解答手順', exact: true }).waitFor();
        await checkSupport(page, puzzle.books, originalColors);
        for (const step of puzzle.solution) {
          await page.locator('#controls [data-action="forward"]').click();
          await checkSupport(page, step.state, originalColors);
        }
        await page.getByRole('button', { name: 'プレイに戻る', exact: true }).click();
        await page.locator('#controls [data-action="restart"]').click();
        await checkSupport(page, puzzle.books, originalColors);
        assert.equal((await saveOf(page)).records[puzzle.id].solved, true);
      }
      const day = dailyPuzzle('2026-11-30', schedule);
      await page.goto(base + `daily/${day.date}/`);
      await page.locator('#board .book').first().waitFor();
      await checkSupport(page, day.puzzle.books);
      assert.equal(await toggle.isChecked(), true);
      assert.equal(await page.getByRole('button', { name: 'ヒント', exact: true }).count(), 0);
      await move(page, day.puzzle.solution[0]);
      await checkSupport(page, day.puzzle.solution[0].state);
      await toggle.uncheck();
      assert.ok((await labelsOf(page)).every(code => /^\d{3}$/.test(code)));
      await page.goto(base + '#/help');
      await page.getByRole('heading', { name: '正解への道筋は、ただ一つ。', exact: true }).waitFor();
      assert.ok(await page.getByText('指定された手数で本を正しく並べる手順は、たった一通りしかありません。', { exact: false }).count());
      assert.ok(await page.getByText('固まりごとに色分けします。', { exact: false }).count());
      if (width === 390) await capture(page, 'support-help-390');
    }
    assert.deepEqual(errors, []);
    console.log('Support: 1–10 ranks, 11 links including ends, live colors, undo/redo, preference persistence, snapshots/selection, normal/daily, self-solve classification, hint/replay labels, PNG pixels and mobile/desktop layouts passed.');
  } finally { await Promise.all(contexts.map(context => context.close())); }
}
