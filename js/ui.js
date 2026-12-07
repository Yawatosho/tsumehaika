import { insertionGaps } from './game.js';
import { dateLabel, tokyoDate } from './daily.js?v=33';
import { DIFFICULTIES, moveTitle, numberOf } from './problems.js?v=28';
import { problemShare, xIntentURL } from './sharing.js?v=1';

export const progress = (done, total) =>
  `<progress value="${done}" max="${total}" aria-label="クリア ${done} / ${total}問"></progress>`;

function bookLabel(book) {
  return `<span class="book-label" aria-hidden="true"><b>${book.code}</b><span>${book.letter}</span><span></span></span>`;
}

export function bookSpine(book) {
  return `<span class="spine" style="--book-color:var(--color-${book.color});--book-height:${book.height}%">${bookLabel(book)}</span>`;
}

export function updateShelfSelection(board, books, designs, { selection, preview }) {
  const highlighted = preview ? Array.from({ length: preview.count }, (_, index) => preview.from_index + index) : selection;
  const gaps = selection.length ? insertionGaps(books.length, selection[0], selection.length) : new Map();
  const marker = Number.isInteger(preview?.to_index)
    ? (preview.to_index < preview.from_index ? preview.to_index : preview.to_index + preview.count) : null;
  const rail = board.querySelector('.gaps');
  rail.setAttribute('aria-hidden', String(!gaps.size && marker === null));
  rail.innerHTML = Array.from({ length: books.length + 1 }, (_, gap) => {
    if (marker !== null && gap === marker) return '<span class="gap-marker indicated" aria-hidden="true"><i></i></span>';
    if (!gaps.has(gap)) return '<span aria-hidden="true"></span>';
    const next = books[gap];
    const label = gap === 0 ? '左端に挿入' : gap === books.length ? '右端に挿入' : `${designs[next].code}の左に挿入`;
    return `<button class="gap-marker" data-gap="${gaps.get(gap)}" type="button" aria-label="${label}"><i></i></button>`;
  }).join('');
  board.querySelectorAll('.book').forEach((node, index) => {
    const selected = highlighted.includes(index);
    node.classList.toggle('selected', selected);
    if (node.matches('button')) node.setAttribute('aria-pressed', String(selected));
  });
}

export function shelf(books, designs) {
  return `<div class="shelf" aria-label="書架">
    <div class="shelf-track">
      <div class="books">${books.map((id, index) => {
        const book = designs[id];
        const label = `請求記号 ${book.code} ${book.letter}`;
        return `<button class="book" type="button" data-book-id="${id}" data-index="${index}" aria-label="${label}" aria-pressed="false">${bookSpine(book)}</button>`;
      }).join('')}</div>
      <div class="shelf-plank" aria-hidden="true"></div>
      <div class="gaps" role="group" aria-label="挿入位置" aria-hidden="true"></div>
    </div>
  </div>`;
}

export function updateShelfOrder(board, books, interactive) {
  const row = board.querySelector('.books');
  const nodes = new Map([...row.children].map(node => [Number(node.dataset.bookId), node]));
  books.forEach((id, index) => {
    const node = nodes.get(id);
    if (node !== row.children[index]) row.insertBefore(node, row.children[index]);
    node.dataset.index = index;
    node.disabled = !interactive;
  });
}

export function updateShelfAppearance(board, books, designs, support) {
  board.classList.toggle('support-mode', Boolean(support));
  for (const id of books) {
    const node = board.querySelector(`[data-book-id="${id}"]`);
    const book = designs[id];
    node.querySelector('.book-label b').textContent = book.code;
    node.querySelector('.book-label > span').textContent = book.letter;
    node.querySelector('.spine').style.setProperty('--book-color', `var(--color-${book.color})`);
    node.dataset.supportLinked = support ? String(support.linkedBooks.has(id)) : '';
    const groupIndex = support ? support.groups.findIndex(group => group.includes(id)) : -1;
    node.dataset.supportGroup = groupIndex >= 0 ? String(groupIndex + 1) : '';
    node.setAttribute('aria-label', support
      ? `本 ${book.code} ${groupIndex >= 0 ? `正しいつながりあり・固まり${groupIndex + 1}` : '正しいつながりなし'}`
      : `請求記号 ${book.code} ${book.letter}`);
  }
}

export function moveDescription(before, [from, count, to], designs) {
  const moved = before.slice(from, from + count).map(id => designs[id].code);
  const remaining = before.filter((_, index) => index < from || index >= from + count);
  const destination = to === 0 ? '左端' : to === remaining.length ? '右端' : `${designs[remaining[to]].code}の左`;
  return `${moved.join('・')} → ${destination}`;
}

const actionPaths = {
  back: 'M9 6 4 11l5 5M4 11h10a5 5 0 0 1 5 5v2',
  forward: 'm15 6 5 5-5 5m5-5H10a5 5 0 0 0-5 5v2',
  restart: 'M4 6v5h5M4.7 10a7.5 7.5 0 1 1 1.5 7.1',
  hint: 'M9 18h6m-5 4h4M9 15.5c0-1-.5-1.7-1.2-2.5A6 6 0 1 1 18 9c0 1.6-.6 2.9-1.8 4-.7.8-1.2 1.5-1.2 2.5',
  solution: 'M12 6.5C9.5 4.2 6.4 4 3 5v13c3.4-1 6.5-.8 9 1.5 2.5-2.3 5.6-2.5 9-1.5V5c-3.4-1-6.5-.8-9 1.5zM12 6.5v13',
  'save-image': 'M12 3v12m-4-4 4 4 4-4M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4',
  'share-problem': 'M12 16V3m-4 4 4-4 4 4M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7',
  'close-solution': 'm11 5-7 7 7 7m-7-7h16',
};

function actionIcon(action, size) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${actionPaths[action]}"/></svg>`;
}

function control(action, label, description) {
  return `<button class="control" type="button" data-action="${action}" aria-label="${description}">
    ${actionIcon(action, 22)}
    <span>${label}</span></button>`;
}

function auxiliaryButton(action, label) {
  return `<button class="button" type="button" data-action="${action}">${actionIcon(action, 16)}<span>${label}</span></button>`;
}

export function playHeader(puzzle, day, replay, supportMode = false, dailyClears = false) {
  const firstMoveOnly = replay?.firstMoveOnly;
  const solutionAvailable = !day || day.date < tokyoDate();
  const level = [replay && moveTitle(puzzle.min_moves), !day && DIFFICULTIES[puzzle.relative_difficulty]].filter(Boolean).join(' ／ ');
  return `<div class="page play-page">
    <div class="problem-head">
      <div>
        <p class="problem-meta">${day ? `<span class="daily-kicker">今日の一問</span> <time datetime="${day.date}">${dateLabel(day.date)}</time>` : `第${numberOf(puzzle)}問`}</p>
        <h1 id="page-title" tabindex="-1">${firstMoveOnly ? '初手のヒント' : replay ? '解答手順' : moveTitle(puzzle.min_moves)}</h1>
        ${level ? `<p class="problem-level">${level}</p>` : ''}
        ${dailyClears && !replay ? '<p id="daily-clear-count" class="problem-meta" hidden></p>' : ''}
      </div>
      ${firstMoveOnly ? '' : `<div class="counter">
        <div class="counter-readout" aria-live="polite" aria-atomic="true"><span class="counter-label">${replay ? '再生手数' : '手数'}</span>
          <div id="count"><b>0</b><span class="counter-divider"> / </span><span class="counter-max">${puzzle.min_moves}</span></div></div>
        <div class="counter-steps" aria-hidden="true">${'<i></i>'.repeat(puzzle.min_moves)}</div>
      </div>`}
    </div>
    ${firstMoveOnly ? `<div class="hint-meta"><div class="hint-progress" role="img" aria-label="ヒント ${replay.hintLevel} / 3">${[1, 2, 3].map(level => `<i class="${level <= replay.hintLevel ? 'shown' : ''}"></i>`).join('')}</div><span>ヒント ${replay.hintLevel} / 3</span></div><p class="hint-note">初期配置における最初の一手のヒントです。${replay.maxHintLevel > replay.hintLevel ? `（ヒント${replay.maxHintLevel}まで閲覧済み）` : ''}</p>` : ''}
    <div class="play-surface">
      <div id="board" class="board"></div>
    </div>
    <p class="board-prompt" id="board-prompt" aria-live="polite"></p>
    ${replay ? '' : '<div id="result"></div><p id="result-announcement" class="result-announcement" role="status"></p>'}
    ${replay ? '' : '<div id="restart-feedback" class="play-notice" aria-live="polite"></div>'}
    ${firstMoveOnly ? '' : `<div class="controls" id="controls" role="group" aria-label="履歴操作">
      ${control('back', '戻す', '一手戻す')}
      ${control('forward', '進める', '一手進める')}
      ${control('restart', replay ? '最初から' : 'やり直す', replay ? '最初から見る' : '初手からやり直す')}
    </div>`}
    ${day ? '<div id="daily-update" class="play-notice" aria-live="polite"></div>' : ''}
    ${replay ? '' : `<div class="support-controls"><label class="support-toggle"><span>サポート</span><input type="checkbox" role="switch" id="support-mode"${supportMode ? ' checked' : ''}></label></div>`}
    <div class="secondary-actions${firstMoveOnly ? ' hint-actions' : !day && !replay ? ' puzzle-actions' : ''}" role="group" aria-label="補助操作">
      ${replay ? `${firstMoveOnly && replay.hintLevel < 3 ? '<button class="button primary" type="button" data-action="next-hint">もう少しヒントを見る</button>' : ''}${auxiliaryButton('close-solution', 'プレイに戻る')}` : `
        ${day ? '' : `<div class="secondary-actions-start">${auxiliaryButton('hint', 'ヒント')}
          ${auxiliaryButton('solution', '解答を見る')}</div>`}
        ${day && solutionAvailable ? `<div class="secondary-actions-start">${auxiliaryButton('solution', '解答を見る')}</div>` : ''}
        <div class="secondary-actions-end">${auxiliaryButton('save-image', '問題画像を保存')}
          <a class="button" data-share-problem href="${xIntentURL(problemShare(puzzle, day)).replaceAll('&', '&amp;')}" target="_blank" rel="noopener noreferrer">${actionIcon('share-problem', 16)}<span>問題をXで共有</span></a></div>`}
    </div>
    ${replay ? '' : '<p id="image-status" class="image-status" role="status"></p>'}
    ${replay ? '' : `<details class="move-log">
        <summary>移動履歴 <span id="history-count"></span></summary>
        <div id="history"></div>
      </details>`}
  </div>`;
}

const coverBooks = [
  { code: '291', letter: 'S', color: 'coral', height: 84 },
  { code: '793', letter: 'O', color: 'blue', height: 97 },
  { code: '417', letter: 'H', color: 'yellow', height: 89 },
  { code: '584', letter: 'M', color: 'mint', height: 100 },
  { code: '110', letter: 'E', color: 'coral', height: 82 },
];

export function cover({ day, today, startDate }, resume) {
  const dailyInfo = day ? moveTitle(day.puzzle.min_moves) : today < startDate ? '公開前' : '配信終了';
  return `<div class="page cover-page">
    <section class="cover">
      <div class="cover-lockup">
        <img src="./assets/favicon.svg?v=3" width="52" height="52" alt="">
        <h1 id="page-title" tabindex="-1">ツメハイカ</h1>
      </div>
      <div class="cover-illustration" aria-hidden="true">
        <div class="cover-books">${coverBooks.map(book => `<span class="cover-book">${bookSpine(book)}</span>`).join('')}</div>
        <div class="cover-plank"></div>
      </div>
    </section>
    <section class="cover-menu" aria-label="メニュー">
      <a class="menu-row daily-entry" href="${day ? `daily/${day.date}/` : '#/daily'}"><div class="daily-menu-title">
        <time datetime="${today}">${dateLabel(today)}</time><strong>今日の一問</strong></div>
        <span class="menu-detail">${dailyInfo}</span><i aria-hidden="true"></i></a>
      <a class="daily-archive-link" href="#/daily-archive">過去7日分の問題と解答</a>
      ${resume ? `<a class="menu-row resume-entry" href="${resume.date ? `daily/${resume.date}/` : `play/${resume.id}/`}"><strong>続きから</strong><span>${resume.date ? `今日の一問 ${dateLabel(resume.date)}` : `第${numberOf(resume)}問`}</span></a>` : ''}
      <a class="menu-row" href="#/catalog"><strong>問題集</strong><i aria-hidden="true"></i></a>
      <a class="menu-row" href="#/help"><strong>遊び方</strong><i aria-hidden="true"></i></a>
      <a class="menu-row" href="#/records"><strong>解答記録</strong><i aria-hidden="true"></i></a>
      <a class="menu-row" href="#/settings"><strong>設定</strong><i aria-hidden="true"></i></a>
    </section>
    <footer class="cover-credit"><span>作成：やわらか図書館学</span><a href="https://yawatosho.github.io/" target="_blank" rel="noopener noreferrer">YAWATOSHO GAMES</a></footer>
  </div>`;
}
