import { booksFor } from './books.js?v=5';
import { dailyPuzzle, isCalendarDate, makeDailySchedule, millisecondsUntilTokyoMidnight, shareText, tokyoDate } from './daily.js?v=33';
import { Game, selectBook } from './game.js?v=20';
import { catalogFrom, dailyBankFrom, moveTitle, solutionStates, DIFFICULTIES } from './problems.js?v=28';
import { attemptKey, createStore, hasStartedAttempt, hintLevelOf, openAttempt, recordFinish, recordHint, recordViewed } from './storage.js?v=17';
import { catalogPage, dailyArchivePage, dailyUnavailablePage, helpPage, recordsPage, settingsPage } from './pages.js?v=42';
import { cover, moveDescription, playHeader, shelf, updateShelfAppearance, updateShelfOrder, updateShelfSelection } from './ui.js?v=42';
import { captureShelf, playResultReveal, playShelfMove, playShelfWave, VICTORY_MOTION } from './motion.js?v=17';
import { savePuzzleImage } from './puzzle-image.js?v=30';
import { bindAudioVisibility, createAudio } from './audio.js?v=34';
import { finishDelay } from './sound-design.js?v=3';
import { trackPageView } from './analytics.js?v=31';
import { APP_BASE, readRoute, routeURL } from './routes.js?v=1';
import { puzzleMetadata, updateMetadata } from './ogp.js?v=1';
import { xIntentURL } from './sharing.js?v=1';
import { hintPresentation } from './hints.js?v=1';
import { dailyEntry, validMonth } from './calendar.js?v=1';
import { dailyCalendarDetail } from './calendar-ui.js?v=1';
import { displayBooks, supportState } from './support.js?v=3';
import { dailyClearsEnabled, dailyClearProgress, loadDailyClearCount, submitDailyClear } from './daily-clears.js?v=2';

// Keep relative assets and hash links rooted at the app on every static entry page.
document.querySelector('base').href = APP_BASE.href;
const homeMetadata = {
  title: 'ツメハイカ｜図書館の思考型パズル',
  description: '10冊の本を指定手数以内に並べ替えるロジックパズル。通常問題集と今日の一問に挑戦。',
  url: APP_BASE.href, image: new URL('assets/og.png?v=32', APP_BASE).href,
  alt: 'ツメハイカ。請求記号ラベルの付いた4色の本。',
};

const main = document.querySelector('main');
const gameMenu = document.querySelector('.game-menu');
const dialog = document.querySelector('#confirmation');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const store = createStore();
const audio = createAudio(store.data.settings.sound);
bindAudioVisibility(audio);
audio.setTrack('menu');
let catalog;
let schedule;
let session;
let routedLocation;
let calendarView = {};
const motionEnabled = () => !reduced.matches && store.data.settings.animation;

async function readJSON(name) {
  const response = await fetch(new URL(`../data/${name}.json?v=4`, import.meta.url), { cache: 'no-cache' });
  if (!response.ok) throw new Error(`データを取得できませんでした (${response.status})。`);
  return response.json();
}

function confirm(title, description, action) {
  dialog.querySelector('h2').textContent = title;
  dialog.querySelector('p').textContent = description;
  dialog.querySelector('#dialog-confirm').textContent = action;
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
  });
}

function focusHeading() {
  document.querySelector('#page-title')?.focus({ preventScroll: true });
}

function resumeFor(data, today) {
  const recent = Object.values(data.attempts).sort((left, right) => (right.updated ?? 0) - (left.updated ?? 0));
  for (const attempt of [data.attempts[data.lastPlayed], ...recent]) {
    if (!hasStartedAttempt(attempt) || attempt.complete) continue;
    if (!attempt.date && catalog.byId.has(attempt.id)) return attempt;
    const day = dailyPuzzle(attempt.date, schedule);
    if (day?.puzzle.id === attempt.id && day.date <= today) return attempt;
  }
  return null;
}

function route() {
  const wasCalendar = Boolean(document.querySelector('.calendar-panel'));
  if (session) settleBoardMotion(session);
  session = null;
  gameMenu.open = false;
  if (dialog.open) dialog.close();
  const parts = readRoute(location.href);
  const [page, key, level] = parts;
  for (const link of document.querySelectorAll('.masthead nav a')) {
    if (link.hash === `#/${page === 'play' ? 'catalog' : page}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  const today = tokyoDate();
  const data = store.data;
  if (page === 'play' && catalog.byId.has(key)) {
    openPlay(catalog.byId.get(key), null);
  } else if (page === 'daily') {
    const date = key || today;
    const day = date <= today ? dailyPuzzle(date, schedule) : null;
    if (day) {
      openPlay(day.puzzle, day);
      if (level === 'retry') { restartPlay(session); mountPlay(); }
      if (level === 'solution' && date < today) void viewSolution(session, false);
    }
    else main.innerHTML = dailyUnavailablePage(isCalendarDate(date) ? date : null, schedule);
  } else if (page === 'daily-archive') {
    main.innerHTML = dailyArchivePage(schedule, today);
  } else if (page === 'catalog') {
    main.innerHTML = catalogPage(catalog, data, catalog.chapters.has(Number(key)) ? Number(key) : null, level, data.settings.unansweredOnly);
  } else if (page === 'help') {
    main.innerHTML = helpPage(catalog, data);
  } else if (page === 'records') {
    if (!wasCalendar || key === 'normal') calendarView = {};
    main.innerHTML = recordsPage(catalog, data, schedule, today, key, calendarView);
  } else if (page === 'settings') {
    main.innerHTML = settingsPage(store);
  } else {
    main.innerHTML = cover({ day: dailyPuzzle(today, schedule), today, startDate: schedule.startDate }, resumeFor(data, today));
  }
  const canonicalParts = session?.day ? ['daily', session.day.date, level]
    : session ? ['play', session.puzzle.id] : parts;
  const canonical = routeURL(canonicalParts);
  if (location.href !== canonical.href) history.replaceState(history.state, '', canonical);
  routedLocation = location.href;
  const requestedDay = page === 'daily' ? dailyPuzzle(key || today, schedule) : null;
  updateMetadata(session ? puzzleMetadata(session.puzzle, session.day?.date, APP_BASE)
    : requestedDay ? puzzleMetadata(requestedDay.puzzle, requestedDay.date, APP_BASE) : homeMetadata);
  audio.setTrack(session ? 'puzzle' : 'menu');
  window.scrollTo(0, 0);
  focusHeading();
  trackPageView();
}

function openPlay(puzzle, day) {
  const date = day?.date ?? null;
  const key = attemptKey(puzzle.id, date);
  const attempt = store.data.attempts[key];
  const game = new Game(puzzle.books, attempt?.snapshot, puzzle.min_moves);
  session = {
    puzzle, day, designs: booksFor(puzzle), game, attempt: game.moves.length ? attempt : null,
    selection: [], replay: null, boardMotion: [], victory: null, restartUndo: null,
    dailyClears: dailyClearsEnabled && date === tokyoDate() ? dailyClearProgress(date) : null,
  };
  persist(session);
  mountPlay();
  if (session.dailyClears) refreshDailyClears(session);
  if (game.complete && game.cursor > puzzle.min_moves) audio.play('over');
}

function mountPlay() {
  const { puzzle, day, replay } = session;
  main.innerHTML = playHeader(puzzle, day, replay, store.data.settings.supportMode, Boolean(session.dailyClears));
  updatePlay();
  if (day) updateDailyNotice(tokyoDate());
}

function updateDailyNotice(today) {
  if (session.day.date !== today) {
    session.dailyClears = null;
    renderDailyClears(session);
  }
  if (!session.replay && session.day.date < today && !main.querySelector('[data-action="solution"]')) {
    mountPlay();
    return;
  }
  const notice = document.querySelector('#daily-update');
  const available = session.day.date < today && Boolean(dailyPuzzle(today, schedule));
  if (available === Boolean(notice.firstElementChild)) return;
  notice.innerHTML = available
    ? '<p>新しい問題が公開されました</p><a class="button" href="#/daily">新しい問題へ</a>' : '';
}

const clearNumber = new Intl.NumberFormat('ja-JP');

function renderDailyClears(active) {
  if (session !== active || active.replay) return;
  const stats = active.dailyClears;
  const total = main.querySelector('#daily-clear-count');
  if (total) {
    total.hidden = stats?.count === undefined;
    const label = total.hidden ? '' : `クリア ${clearNumber.format(stats.count)}人`;
    if (total.textContent !== label) total.textContent = label;
  }
  const rank = main.querySelector('#daily-clear-rank');
  if (rank) {
    rank.hidden = !stats?.rank || Boolean(active.victory);
    const label = rank.hidden ? '' : `あなたは${clearNumber.format(stats.rank)}人目の正解者でした`;
    if (rank.textContent !== label) rank.textContent = label;
  }
}

function refreshDailyClears(active) {
  if (!active.dailyClears || active.day.date !== tokyoDate()) return;
  if (active.dailyClears.pending) void registerDailyClear(active);
  else void loadDailyClearCount(active.day.date).then(count => {
    if (!active.dailyClears) return;
    active.dailyClears.count = Math.max(active.dailyClears.count ?? 0, count);
    renderDailyClears(active);
  }).catch(() => {});
}

async function registerDailyClear(active) {
  const stats = active.dailyClears;
  if (!stats || stats.rank || stats.submitting || active.day.date !== tokyoDate()) return;
  stats.pending = true;
  stats.submitting = true;
  try {
    const { count, rank } = await submitDailyClear(active.day.date);
    stats.count = Math.max(stats.count ?? 0, count);
    stats.rank = rank;
    stats.pending = false;
    renderDailyClears(active);
  } catch {
    // Retry the notification on reopening the puzzle or reconnecting that day.
  } finally {
    stats.submitting = false;
  }
}

function upcomingPuzzle(puzzle) {
  const list = [...catalog.chapters.values()].flatMap(chapter => Object.keys(DIFFICULTIES)
    .flatMap(level => chapter.filter(item => item.relative_difficulty === level)));
  return list[list.indexOf(puzzle) + 1];
}

function resultHTML(active) {
  const { game, puzzle, day, attempt } = active;
  if (!game.complete) return '';
  const over = game.cursor > puzzle.min_moves;
  const assisted = attempt.result === 'assisted';
  const hinted = attempt.result === 'hinted';
  const next = !over && !day ? upcomingPuzzle(puzzle) : null;
  const countDetail = over ? `指定${puzzle.min_moves}手` : game.cursor === puzzle.min_moves ? '最短' : '';
  const intent = day ? xIntentURL(dailyShare(active)) : '';
  return `<section class="result ${over ? 'over-limit' : 'success'}" aria-labelledby="result-title">
    <div class="result-summary">
      <div>
        <h2 id="result-title">${over ? '配架完了' : '<span class="result-check" aria-hidden="true"></span>正解'}</h2>
        ${assisted ? '<p class="result-note">解答閲覧後</p>' : hinted ? '<p class="result-note">ヒント使用正解</p>' : ''}
        ${!over && !assisted && active.dailyClears ? '<p id="daily-clear-rank" class="result-note" role="status" hidden></p>' : ''}
      </div>
      <p class="result-count"><span class="result-moves"><b>${game.cursor}</b>手</span>${countDetail ? `<span class="result-note">${countDetail}</span>` : ''}</p>
    </div>
    <div class="result-actions">
      ${next ? `<a class="button primary" href="play/${next.id}/">次の問題へ</a>` : ''}
      ${over ? '<button class="button primary" data-action="restart">やり直す</button>' : ''}
      ${day ? `<div class="result-share">
        <button class="button" type="button" data-action="share">結果を共有</button>
        <a class="button${over ? '' : ' primary'}" href="${intent.replaceAll('&', '&amp;')}" target="_blank" rel="noopener noreferrer">Xで共有</a>
      </div>` : ''}
    </div>
    ${day ? '<div id="share-status" class="share-status" aria-live="polite"></div>' : ''}
  </section>`;
}

function updateCounter(cursor, puzzle, game, replay) {
  const counter = document.querySelector('.counter');
  const remaining = puzzle.min_moves - cursor;
  const state = replay ? 'replay' : remaining < 0 ? 'over' : game.complete ? 'success'
    : remaining === 0 ? 'limit' : remaining === 1 ? 'low' : 'normal';
  const labels = {
    replay: '再生手数', over: '手数超過', success: '使用手数',
    limit: '残り0手', low: '残り1手', normal: '手数',
  };
  counter.dataset.state = state;
  const label = counter.querySelector('.counter-label');
  if (label.textContent !== labels[state]) label.textContent = labels[state];
  const steps = counter.querySelectorAll('.counter-steps i');
  steps.forEach((step, index) => step.classList.toggle('used', index < cursor));
  const number = counter.querySelector('#count b');
  const previousCursor = Number(number.textContent);
  if (previousCursor === cursor) return;
  number.textContent = cursor;
  if (!motionEnabled()) return;
  const step = steps[cursor - 1];
  if (cursor > previousCursor && step) {
    for (const animation of step.getAnimations()) {
      if (animation.effect?.getKeyframes().some(frame => frame.transform)) animation.cancel();
    }
    step.animate([
      { transform: 'scale(1)' },
      { transform: 'scale(1.13)', offset: 0.42 },
      { transform: 'scale(1)' },
    ], { duration: 150, easing: 'ease-out' });
  }
  for (const animation of number.getAnimations()) animation.cancel();
  number.animate([
    { transform: 'scale(.96)' },
    { transform: 'scale(1)' },
  ], { duration: 145, easing: 'ease-out' });
}

function updatePlay({ restoreBook, keepShelf = false } = {}) {
  const { replay, game, puzzle } = session;
  const selection = replay ? [] : session.selection;
  const cursor = replay?.cursor ?? game.cursor;
  const books = replay ? replay.states[cursor] : game.books;
  const support = store.data.settings.supportMode ? supportState(books) : null;
  const designs = displayBooks(books, session.designs, Boolean(support));
  const step = replay ? puzzle.solution[cursor] : null;
  const hint = replay?.firstMoveOnly ? hintPresentation(puzzle, designs, replay.hintLevel) : null;
  const preview = hint ? hint.preview : step ? { from_index: step.from_index, count: step.count, to_index: step.to_index } : null;
  const board = document.querySelector('#board');
  const completed = !replay && game.complete;
  board.classList.toggle('animate-selection', keepShelf);
  if (!keepShelf) {
    board.classList.toggle('finished', completed && cursor <= puzzle.min_moves && !session.victory);
    if (!board.firstElementChild) board.innerHTML = shelf(books, designs);
    updateShelfOrder(board, books, !replay && game.canMove);
    if (!replay?.firstMoveOnly) updateCounter(cursor, puzzle, game, replay);
  }
  updateShelfAppearance(board, books, designs, support);
  updateShelfSelection(board, books, designs, { selection, preview });
  const prompt = document.querySelector('#board-prompt');
  prompt.hidden = completed;
  let message = '移動する本を選択';
  if (replay) {
    message = hint ? hint.text : step
      ? `第${cursor + 1}手　${moveDescription(books, [step.from_index, step.count, step.to_index], designs)}`
      : '解答手順の再生が完了しました。';
  } else if (selection.length === 2) message = '2冊を選択中。棚下の三角で挿入';
  else if (selection.length === 1) message = '隣の本を追加するか、棚下の三角で挿入';
  else if (!game.canMove) message = '「戻す」か「やり直す」で再開';
  if (prompt.textContent !== message) prompt.textContent = message;
  if (replay?.firstMoveOnly) return;

  const controls = document.querySelector('#controls');
  controls.querySelector('[data-action="back"]').disabled = cursor === 0;
  controls.querySelector('[data-action="forward"]').disabled = replay ? cursor === puzzle.solution.length : !game.canRedo;
  controls.querySelector('[data-action="restart"]').disabled = replay ? cursor === 0 : !game.moves.length && !selection.length;
  if (!replay && !keepShelf) {
    const feedback = document.querySelector('#restart-feedback');
    if (Boolean(session.restartUndo) !== Boolean(feedback.firstElementChild)) {
      feedback.innerHTML = session.restartUndo
        ? '<p>初期配置に戻しました</p><button class="button" type="button" data-action="undo-restart">元に戻す</button>' : '';
    }
    const result = document.querySelector('#result');
    if (game.complete !== Boolean(result.firstElementChild)) result.innerHTML = resultHTML(session);
    const staged = Boolean(session.victory);
    for (const name of ['victory-motion', 'awaiting-result', 'awaiting-details']) result.classList.toggle(name, staged);
    result.inert = staged;
    if (!completed) document.querySelector('#result-announcement').textContent = '';
    renderDailyClears(session);
  }
  if (!replay) {
    document.querySelector('#history-count').textContent = game.cursor ? `${game.cursor}手` : '';
    const moves = game.moves.slice(0, cursor);
    document.querySelector('#history').innerHTML = moves.length
      ? `<ol>${moves.map((move, index) =>
        `<li><span>第${index + 1}手</span><span>${moveDescription(game.states[index], move, designs)}</span></li>`).join('')}</ol>`
      : '<p>移動はまだありません。</p>';
  }
  if (restoreBook) board.querySelector(`button[data-book-id="${restoreBook}"]`)?.focus({ preventScroll: true });
}

function persist(active) {
  const { game, puzzle, day } = active;
  if (!game.moves.length) return;
  const date = day?.date ?? null;
  const key = attemptKey(puzzle.id, date);
  const snapshot = game.snapshot();
  const attempt = active.attempt ??= openAttempt(store.data, puzzle.id, date, snapshot);
  attempt.snapshot = snapshot;
  attempt.complete = game.complete;
  attempt.updated = Date.now();
  if (game.complete && !attempt.result) {
    attempt.result = recordFinish(store.data, puzzle.id, date, game.cursor, puzzle.min_moves);
  }
  store.data.attempts[key] = attempt;
  store.data.lastPlayed = key;
  store.save();
}

function restartPlay(active) {
  if (!active.game.moves.length) return;
  const { game, attempt, puzzle, day } = active;
  active.restartUndo = { game, attempt };
  active.game = new Game(puzzle.books, undefined, puzzle.min_moves);
  active.attempt = null;
  const key = attemptKey(puzzle.id, day?.date ?? null);
  delete store.data.attempts[key];
  if (store.data.lastPlayed === key) store.data.lastPlayed = null;
  store.save();
}

function boardPositions() {
  return motionEnabled() ? captureShelf(document.querySelector('#board')) : null;
}

function focusResult() {
  const heading = document.querySelector('#result h2');
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

function announceResult(keyboard, message) {
  if (keyboard && document.activeElement === document.body) focusResult();
  else document.querySelector('#result-announcement').textContent = message;
}

function revealVictoryDetails(active, animate = false) {
  const result = document.querySelector('#result');
  result.classList.remove('awaiting-details');
  active.victory = null;
  renderDailyClears(active);
  if (animate) {
    const details = result.querySelectorAll('.result-count, .result-actions');
    active.boardMotion.push(...playResultReveal(details, VICTORY_MOTION.detailsDuration));
  }
}

function revealVictory(active, animate = false, announce = animate) {
  const victory = active.victory;
  if (!victory || session !== active) return;
  document.querySelector('#board').classList.add('finished');
  const result = document.querySelector('#result');
  const titleWasHidden = result.classList.contains('awaiting-result');
  result.classList.remove('awaiting-result');
  result.inert = false;
  if (announce && titleWasHidden) announceResult(victory.keyboard, '正解');
  if (!animate) {
    revealVictoryDetails(active);
    return;
  }
  active.boardMotion.push(...playResultReveal([result.firstElementChild], VICTORY_MOTION.titleDuration));
  victory.timer = setTimeout(() => revealVictoryDetails(active, true), VICTORY_MOTION.detailsDelay);
}

function settleBoardMotion(active, { keepAudio = false } = {}) {
  if (!keepAudio) audio.cancelSuccess();
  for (const animation of active.boardMotion) animation.cancel();
  active.boardMotion = [];
  clearTimeout(active.victory?.timer);
  revealVictory(active, false, keepAudio);
}

function animateMove(active, before, moved, history = false) {
  if (!before) return [];
  const animations = playShelfMove(document.querySelector('#board'), before, moved, history);
  active.boardMotion.push(...animations);
  return animations;
}

function onLanding(active, movement, finish) {
  function landed() {
    if (session !== active) return;
    audio.play('insert');
    if (!finish) return;
    const delay = finishDelay(finish);
    audio.play(finish, delay);
    if (!active.victory) return;
    const board = document.querySelector('#board');
    board.classList.add('finished');
    const wave = playShelfWave(board, delay * 1000);
    active.boardMotion.push(...wave);
    const waveEnd = wave.at(-1).effect.getComputedTiming().endTime;
    active.victory.timer = setTimeout(() => revealVictory(active, true), waveEnd - VICTORY_MOTION.titleLead);
  }
  if (movement.length) Promise.all(movement.map(animation => animation.finished)).then(landed, () => {});
  else landed();
}

function select(active, node) {
  if (active.replay || !active.game.canMove) return;
  const index = Number(node.dataset.index);
  const removing = active.selection.includes(index);
  active.selection = selectBook(active.selection, index);
  updatePlay({ restoreBook: Number(node.dataset.bookId), keepShelf: true });
  audio.play(removing ? 'deselect' : active.selection.length === 2 ? 'selectMore' : 'select');
}

function insert(active, to, keyboard = false) {
  const { selection, game } = active;
  if (active.replay || !selection.length || !game.canMove) return;
  const before = boardPositions();
  const moved = game.books.slice(selection[0], selection[0] + selection.length);
  if (!game.move(selection[0], selection.length, to)) return;
  settleBoardMotion(active);
  active.selection = [];
  active.restartUndo = null;
  if (active.attempt) delete active.attempt.result;
  persist(active);
  const finish = !game.complete ? null : game.cursor <= active.puzzle.min_moves ? 'success' : 'over';
  if (finish === 'success' && active.attempt.result === 'solved' && active.dailyClears) {
    void registerDailyClear(active);
  }
  if (before && finish === 'success') active.victory = { keyboard };
  updatePlay({ restoreBook: keyboard && game.canMove ? moved[0] : undefined });
  const movement = animateMove(active, before, moved);
  if (!active.victory) {
    if (finish) announceResult(keyboard, finish === 'success' ? '正解' : '配架完了');
    else if (keyboard && !game.canMove) document.querySelector('#controls [data-action="back"]').focus({ preventScroll: true });
  }
  onLanding(active, movement, finish);
}

async function viewSolution(active, firstMoveOnly) {
  if (active.day && (firstMoveOnly || active.day.date >= tokyoDate())) return;
  const confirmed = firstMoveOnly
    ? await confirm('初手のヒントを表示しますか？', '初期配置の最初の一手を、3段階で確認できます。表示すると、ヒント閲覧済みとして記録されます。', 'ヒントを見る')
    : await confirm('解答手順を表示しますか？', '解答を閲覧したことが記録されます。', '解答を見る');
  if (!confirmed || session !== active) return;
  settleBoardMotion(active);
  const states = firstMoveOnly ? [active.puzzle.books] : solutionStates(active.puzzle);
  if (!firstMoveOnly) {
    recordViewed(store.data, active.puzzle.id, active.day?.date);
    store.save();
    active.selection = [];
  } else {
    recordHint(store.data, active.puzzle.id, 1);
    store.save();
  }
  active.replay = { cursor: 0, states, firstMoveOnly,
    hintLevel: firstMoveOnly ? 1 : 0, maxHintLevel: hintLevelOf(store.data.records[active.puzzle.id]) };
  mountPlay();
  focusHeading();
}

function dailyShare({ day, puzzle, game, attempt }) {
  const status = attempt.result === 'over' ? '配架完了' : attempt.result === 'assisted' ? '解答閲覧後に正解' : '正解';
  return {
    text: shareText(moveTitle(puzzle.min_moves), status, day.date, game.cursor, puzzle.min_moves),
    url: routeURL(['daily', day.date]).href,
  };
}

async function share(active) {
  const { text, url } = dailyShare(active);
  const message = `${text}\n${url}`;
  const feedback = document.querySelector('#share-status');
  if (navigator.share) {
    try {
      await navigator.share({ text: message });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(message);
    feedback.textContent = '共有文をコピーしました。';
  } catch {
    const field = document.createElement('textarea');
    field.setAttribute('aria-label', '共有文');
    field.readOnly = true;
    field.value = message;
    feedback.replaceChildren(field);
    field.select();
  }
}

document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  main.focus();
});

document.addEventListener('click', event => {
  const control = event.target.closest?.('a[href], summary, button, input[type="checkbox"], input[type="range"]');
  if (!event.isTrusted || !control || control.disabled || control.closest('[inert]')) return;
  audio.activate();
  if (!control.matches('input, [data-index], [data-gap], [data-action="back"], [data-action="forward"], [data-action="restart"], [data-action="undo-restart"]')) {
    audio.play('menu');
  }
}, { capture: true });

document.addEventListener('click', event => {
  if (gameMenu.open && (!gameMenu.contains(event.target) || event.target.closest('.game-menu nav a'))) {
    gameMenu.open = false;
  }
  const link = event.target.closest?.('a[href]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey
    || event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return;
  const url = new URL(link.href);
  const [page, key] = readRoute(url.href);
  const internalHash = url.pathname === APP_BASE.pathname && url.hash.startsWith('#/');
  const internalPuzzle = ['play', 'daily'].includes(page) && key
    && url.pathname === new URL(`${page}/${key}/`, APP_BASE).pathname;
  if (url.origin !== APP_BASE.origin || !(internalHash || internalPuzzle)) return;
  event.preventDefault();
  history.pushState(null, '', url);
  route();
});

gameMenu.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !gameMenu.open) return;
  gameMenu.open = false;
  gameMenu.querySelector('summary').focus();
});

main.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const { action, index, gap } = button.dataset;
  if (button.dataset.calendarMonth && validMonth(button.dataset.calendarMonth)) {
    calendarView = { month: button.dataset.calendarMonth, date: null };
    const direction = button.dataset.calendarDirection;
    const scroll = window.scrollY;
    main.innerHTML = recordsPage(catalog, store.data, schedule, tokyoDate(), 'daily', calendarView);
    main.querySelector(`[data-calendar-direction="${direction}"]`)?.focus({ preventScroll: true });
    window.scrollTo(0, scroll);
    return;
  }
  if (button.dataset.calendarDate) {
    const today = tokyoDate();
    const entry = dailyEntry(store.data, schedule, today, button.dataset.calendarDate);
    if (!entry.available || !main.querySelector('.calendar-panel')) return;
    calendarView.date = entry.date;
    main.querySelectorAll('[data-calendar-date]').forEach(node => node.setAttribute('aria-pressed', String(node === button)));
    const detail = main.querySelector('#calendar-detail');
    detail.classList.add('has-selection');
    detail.innerHTML = dailyCalendarDetail({ ...entry, today });
    if (motionEnabled()) detail.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' });
    return;
  }
  if (action === 'clear') {
    if (await confirm('解答記録を初期化しますか？', '保存されているすべての解答記録と、途中の挑戦を削除します。', '初期化する')) {
      store.clearRecords();
      const status = document.querySelector('#settings-status');
      if (status) status.textContent = store.available ? '解答記録を初期化しました。' : 'この画面内の解答記録を初期化しました。';
    }
    return;
  }
  const active = session;
  if (!active) return;
  if (index !== undefined) return select(active, button);
  if (gap !== undefined) return insert(active, Number(gap), event.detail === 0);

  const { replay, game, puzzle } = active;
  if (action === 'next-hint' && replay?.firstMoveOnly && replay.hintLevel < 3) {
    replay.hintLevel++;
    recordHint(store.data, puzzle.id, replay.hintLevel);
    replay.maxHintLevel = hintLevelOf(store.data.records[puzzle.id]);
    store.save();
    mountPlay();
    main.querySelector(replay.hintLevel < 3 ? '[data-action="next-hint"]' : '[data-action="close-solution"]')?.focus({ preventScroll: true });
    return;
  }
  if ((action === 'solution' || action === 'hint') && !replay) return viewSolution(active, action === 'hint');
  if (action === 'share') return share(active);
  if (action === 'save-image' && !replay) {
    const status = main.querySelector('#image-status');
    status.textContent = '';
    try {
      savePuzzleImage({ ...active, designs: displayBooks(game.books, active.designs, store.data.settings.supportMode), supportMode: store.data.settings.supportMode });
    } catch {
      status.textContent = '問題画像を保存できませんでした。';
    }
    return;
  }
  if (action === 'undo-restart' && active.restartUndo) {
    settleBoardMotion(active);
    const { game, attempt } = active.restartUndo;
    Object.assign(active, { game, attempt, selection: [], restartUndo: null });
    persist(active);
    updatePlay();
    audio.play('redo');
    if (event.detail === 0) document.querySelector('#controls [data-action="restart"]').focus({ preventScroll: true });
    return;
  }
  if (action === 'close-solution') {
    settleBoardMotion(active);
    active.replay = null;
    mountPlay();
    const opener = replay?.firstMoveOnly ? 'hint' : 'solution';
    document.querySelector(`[data-action="${opener}"]`).focus({ preventScroll: true });
    return;
  }
  if (replay?.firstMoveOnly || !['back', 'forward', 'restart'].includes(action)) return;
  const before = action === 'restart' ? null : boardPositions();
  settleBoardMotion(active);
  active.selection = [];
  const delta = action === 'back' ? -1 : 1;
  if (replay) {
    const step = puzzle.solution[action === 'back' ? replay.cursor - 1 : replay.cursor];
    replay.cursor = action === 'restart' ? 0 : replay.cursor + delta;
    updatePlay();
    if (step && action !== 'restart') animateMove(active, before, step.moved, true);
  } else {
    const historyIndex = action === 'back' ? game.cursor - 1 : game.cursor;
    const move = action === 'restart' ? null : game.moves[historyIndex];
    if (action === 'restart') restartPlay(active);
    else game.step(delta);
    persist(active);
    updatePlay();
    if (move) {
      const [from, count] = move;
      animateMove(active, before, game.states[historyIndex].slice(from, from + count), true);
    }
  }
  audio.play({ back: 'undo', forward: 'redo', restart: 'restart' }[action]);
  if (event.detail === 0 && action === 'restart' && !replay && active.restartUndo) {
    document.querySelector('[data-action="undo-restart"]').focus({ preventScroll: true });
    return;
  }
  if (event.detail === 0 && (button.disabled || !button.isConnected)) {
    const focus = main.querySelector('#controls button:enabled, #board button:enabled, .secondary-actions button');
    focus?.focus({ preventScroll: true });
  }
});

main.addEventListener('keydown', event => {
  if (!session || session.replay || !session.selection.length || event.key !== 'Escape') return;
  if (event.isTrusted) audio.activate();
  const selected = session.game.books[session.selection[0]];
  session.selection = [];
  updatePlay({ restoreBook: selected, keepShelf: true });
  audio.play('deselect');
});

function updateSoundControl(control) {
  const sound = store.data.settings.sound;
  const { bus, sound: kind } = control.dataset;
  if (kind === 'enabled') {
    sound[`${bus}Enabled`] = control.checked;
  } else {
    sound[`${bus}Volume`] = control.valueAsNumber / 100;
    main.querySelector(`output[for="${control.id}"]`).value = `${control.value}%`;
  }
  audio.setSettings(sound);
}

main.addEventListener('input', event => {
  if (event.target.dataset.sound === 'volume') updateSoundControl(event.target);
});

main.addEventListener('change', event => {
  if (event.target.id === 'support-mode' && session && !session.replay) {
    settleBoardMotion(session);
    store.data.settings.supportMode = event.target.checked;
    store.save();
    updatePlay({ keepShelf: true });
    return;
  }
  if (event.target.dataset.sound) {
    updateSoundControl(event.target);
    if (event.isTrusted) audio.activate();
    store.save();
  }
  if (event.target.id === 'animation') {
    store.data.settings.animation = event.target.checked;
    store.save();
    document.documentElement.classList.toggle('no-animation', !event.target.checked);
  }
  if (event.target.id === 'unanswered') {
    const unanswered = event.target.checked;
    store.data.settings.unansweredOnly = unanswered;
    store.save();
    const [, moves, level] = readRoute(location.href);
    main.innerHTML = catalogPage(catalog, store.data, Number(moves), level, unanswered);
    main.querySelector('#unanswered').focus({ preventScroll: true });
  }
});

reduced.addEventListener('change', event => {
  if (event.matches && session) {
    for (const animation of session.boardMotion) if (animation.playState === 'running') animation.finish();
    settleBoardMotion(session, { keepAudio: true });
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && session) settleBoardMotion(session);
});
window.addEventListener('online', () => { if (session?.dailyClears) refreshDailyClears(session); });

function watchTokyoDate() {
  let lastDate = tokyoDate();
  function refresh() {
    const today = tokyoDate();
    if (today === lastDate) return;
    lastDate = today;
    const [page, key] = readRoute(location.href);
    if (page === 'daily' && session?.day) {
      // Pin the open puzzle so a refresh still returns to the player's board.
      if (!key) history.replaceState(history.state, '', routeURL(['daily', session.day.date]));
      updateDailyNotice(today);
    } else if (!page || page === 'records' || page === 'daily-archive' || (page === 'daily' && !key)) route();
  }
  function tick() {
    refresh();
    setTimeout(tick, millisecondsUntilTokyoMidnight());
  }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  tick();
}

try {
  const [bank, dailyBank, config] = await Promise.all([
    readJSON('shelf_puzzles'), readJSON('shelf_daily_puzzles'), readJSON('daily-schedule'),
  ]);
  catalog = catalogFrom(bank);
  schedule = makeDailySchedule(dailyBankFrom(dailyBank).puzzles, config);
  document.documentElement.classList.toggle('no-animation', !store.data.settings.animation);
  const onLocationChange = () => { if (location.href !== routedLocation) route(); };
  window.addEventListener('hashchange', onLocationChange);
  window.addEventListener('popstate', onLocationChange);
  route();
  watchTokyoDate();
} catch (error) {
  console.error(error);
  main.innerHTML = '<div class="page"><h1 id="page-title" tabindex="-1">問題集を読み込めませんでした</h1><p>ページを再読み込みしてください。</p></div>';
}
