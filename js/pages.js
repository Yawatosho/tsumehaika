import { dateLabel, recentDailyPuzzles } from './daily.js?v=33';
import { chapterName, DIFFICULTIES, moveTitle, numberOf } from './problems.js?v=28';
import { isCleared, recordStatus } from './storage.js?v=16';
import { bookSpine, progress } from './ui.js?v=41';
import { dailyCalendar } from './calendar-ui.js?v=1';

const clearedCount = (data, puzzles) => puzzles.filter(puzzle => isCleared(data.records[puzzle.id])).length;
const crumb = (url, label, current) =>
  `<div class="breadcrumb"><a href="${url}">${label}</a><span aria-hidden="true">/</span><span>${current}</span></div>`;

export function catalogPage(catalog, data, moves, difficulty, unanswered = false) {
  if (moves) {
    const chapter = catalog.chapters.get(moves);
    const levels = Object.entries(DIFFICULTIES).map(([key, label]) => ({
      key, label, puzzles: chapter.filter(puzzle => puzzle.relative_difficulty === key),
    })).filter(level => level.puzzles.length);
    const active = levels.find(level => level.key === difficulty) ?? levels[0];
    const problems = active.puzzles.filter(puzzle => !unanswered || !isCleared(data.records[puzzle.id]));
    return `<div class="page contents-page">
      ${crumb('#/catalog', '問題集', chapterName(moves))}
      <div class="page-heading"><h1 id="page-title" tabindex="-1">${moveTitle(moves)}</h1><p>${clearedCount(data, chapter)} / ${chapter.length}問 クリア</p></div>
      <nav class="level-nav" aria-label="難易度">${levels.map(level =>
        `<a class="button" ${level === active ? 'aria-current="page"' : ''} href="#/catalog/${moves}/${level.key}">${level.label}<small>${clearedCount(data, level.puzzles)} / ${level.puzzles.length}</small></a>`).join('')}</nav>
      <div class="index-tools"><p>${active.label}　${problems.length}問</p>
        <label><input type="checkbox" id="unanswered" ${unanswered ? 'checked' : ''}> 未解答のみ</label></div>
      <ul class="puzzle-grid" aria-label="${moveTitle(moves)} ${active.label}">
      ${problems.map(puzzle => {
        const record = data.records[puzzle.id];
        const status = recordStatus(record, data.attempts[puzzle.id]);
        return `<li><a class="puzzle-cell ${status.key}" href="play/${puzzle.id}/" aria-label="第${numberOf(puzzle)}問 ${status.key === 'new' ? '未解答' : status.label}">
          ${numberOf(puzzle)}<span aria-hidden="true">${status.mark}</span></a></li>`;
      }).join('')}
      </ul>
      ${problems.length ? '<p class="legend">○ 正解　△ ヒント使用正解<br>？ ヒント閲覧　◇ 解答閲覧　・ プレイ途中</p>' : '<p class="empty">表示できる問題がありません。</p>'}
    </div>`;
  }

  return `<div class="page contents-page">
    ${crumb('#/', 'トップ', '問題集')}
    <div class="page-heading"><h1 id="page-title" tabindex="-1">問題集</h1><p>クリア ${clearedCount(data, catalog.puzzles)} / ${catalog.puzzles.length}問</p></div>
    <div class="chapter-list">${[...catalog.chapters].map(([chapter, puzzles]) => {
      const cleared = clearedCount(data, puzzles);
      return `<a class="chapter" href="#/catalog/${chapter}">
        <strong>${moveTitle(chapter)}</strong>
        <span class="chapter-count">${cleared} <small>/ ${puzzles.length}問</small>${progress(cleared, puzzles.length)}</span>
        <i class="chevron" aria-hidden="true"></i>
      </a>`;
    }).join('')}</div>
  </div>`;
}

function recordRow(label, puzzles, data) {
  const done = clearedCount(data, puzzles);
  return `<li><span>${label}</span>${progress(done, puzzles.length)}<span>${done} <small>/ ${puzzles.length}</small></span></li>`;
}

function normalRecords(catalog, data) {
  const cleared = clearedCount(data, catalog.puzzles);
  const solved = catalog.puzzles.filter(puzzle => data.records[puzzle.id]?.solved).length;
  const viewed = catalog.puzzles.filter(puzzle => data.records[puzzle.id]?.viewed).length;
  const hinted = catalog.puzzles.filter(puzzle => recordStatus(data.records[puzzle.id]).key === 'hinted').length;
  const assisted = catalog.puzzles.filter(puzzle => recordStatus(data.records[puzzle.id]).key === 'assisted').length;
  return `
    <section class="total-record" aria-label="通常問題集の進捗">
      <div><h2>通常問題集</h2><strong>${cleared}<small> / ${catalog.puzzles.length}問クリア</small></strong></div>
      ${progress(cleared, catalog.puzzles.length)}
      <p>自力正解 ${solved}問　／　ヒント使用正解 ${hinted}問<br>解答閲覧後に正解 ${assisted}問　／　解答閲覧 ${viewed}問</p>
    </section>
    <div class="record-columns">
      <section><h2>手数別</h2><ul class="record-list">${[...catalog.chapters].map(([moves, puzzles]) => recordRow(moveTitle(moves), puzzles, data)).join('')}</ul></section>
      <section><h2>難易度別</h2><ul class="record-list">${Object.entries(DIFFICULTIES).map(([level, label]) =>
        recordRow(label, catalog.puzzles.filter(puzzle => puzzle.relative_difficulty === level), data)).join('')}</ul></section>
    </div>`;
}

export function recordsPage(catalog, data, schedule, today, view, calendarView = {}) {
  const daily = view !== 'normal';
  return `<div class="page contents-page">
    ${crumb('#/', 'トップ', '解答記録')}
    <div class="page-heading"><h1 id="page-title" tabindex="-1">解答記録</h1></div>
    <nav class="level-nav records-nav" aria-label="解答記録の種類">
      <a class="button" href="#/records/daily"${daily ? ' aria-current="page"' : ''}>今日の一問</a>
      <a class="button" href="#/records/normal"${daily ? '' : ' aria-current="page"'}>通常問題集</a>
    </nav>
    ${daily ? dailyCalendar(data, schedule, today, calendarView) : normalRecords(catalog, data)}
  </div>`;
}

export function dailyUnavailablePage(date, schedule) {
  let message = '出題日を確認できません。';
  if (date && date < schedule.startDate) message = `${dateLabel(schedule.startDate)}から出題します。`;
  else if (date && date > schedule.endDate) message = `現在の配信分は${dateLabel(schedule.endDate)}までです。`;
  else if (date) message = `${dateLabel(date)}に公開します。`;
  return `<div class="page contents-page">
    ${crumb('#/', 'トップ', '今日の一問')}
    <div class="page-heading"><h1 id="page-title" tabindex="-1">今日の一問</h1></div>
    <p class="empty">${message}</p>
    <a class="button primary" href="#/catalog">問題集を開く</a> <a class="button" href="#/daily-archive">過去7日分</a>
  </div>`;
}

function exampleRow(numbers, lifted = []) {
  return `<span class="example-row">${numbers.map(number =>
    `<span class="${lifted.includes(number) ? 'lifted' : ''}">${number}</span>`).join('')}</span>`;
}

export function dailyArchivePage(schedule, today) {
  const days = recentDailyPuzzles(today, schedule);
  return `<div class="page contents-page">
    ${crumb('#/', 'トップ', '今日の一問')}
    <div class="page-heading"><h1 id="page-title" tabindex="-1">過去7日分</h1></div>
    <p class="archive-description">解答は出題日の翌日、日本時間の午前0時に公開します。</p>
    ${days.length ? `<ul class="daily-archive">${days.map(({ date, puzzle }) => `<li>
      <div><time datetime="${date}">${dateLabel(date)}</time><small>${moveTitle(puzzle.min_moves)}</small></div>
      <div class="archive-actions"><a class="button" href="daily/${date}/">問題</a><a class="button" href="daily/${date}/#/daily/${date}/solution">解答</a></div>
    </li>`).join('')}</ul>` : '<p class="empty">過去7日分の公開済み問題はありません。</p>'}
    <a class="button" href="#/daily">今日の一問へ</a>
  </div>`;
}

export function helpPage(catalog, data) {
  const practice = catalog.chapters.get(2)?.find(puzzle => puzzle.relative_difficulty === 'easy' && !isCleared(data.records[puzzle.id]));
  const practiceLink = practice ? `play/${practice.id}/` : '#/catalog/2/easy';
  return `<div class="page contents-page">
    ${crumb('#/', 'トップ', '遊び方')}
    <div class="page-heading"><h1 id="page-title" tabindex="-1">遊び方</h1></div>
    <a class="button primary help-start" href="${practiceLink}">二手詰め・初級を試す</a>
    <section class="help-section">
      <h2>上段の数字を、小さい順に</h2>
      <div class="label-example"><span class="example-spine" aria-hidden="true">${bookSpine({ code: '210', letter: 'N', color: 'blue', height: 100 })}</span>
        <p>上段の3桁の数字が並べ替えの基準です。中段のアルファベットと下段の空欄は、並べ替えに使いません。</p></div>
      <div class="example-order"><span>小さい順</span>${exampleRow(['007', '164', '210', '376'])}</div>
    </section>
    <section class="help-section">
      <h2>1冊か、隣り合う2冊を移動</h2>
      <p>本をタップして選びます。隣の本もタップすると、2冊をひと組にできます。選んだ本はもう一度タップすると選択を外せます。</p>
      <figure><figcaption>1冊を移動　210を右端へ</figcaption>
        <div class="example-flow">${exampleRow(['210', '007', '164'], ['210'])}<span aria-hidden="true">→</span>${exampleRow(['007', '164', '210'])}</div></figure>
      <figure><figcaption>2冊を移動　210・376を右端へ</figcaption>
        <div class="example-flow">${exampleRow(['210', '376', '007', '164'], ['210', '376'])}<span aria-hidden="true">→</span>${exampleRow(['007', '164', '210', '376'])}</div></figure>
      <p>書架の下に現れる <span class="inline-marker" aria-hidden="true">▴</span> をタップすると、その位置に差し込みます。残った本は自動で詰まり、選んだ2冊の順序は保たれます。</p>
    </section>
    <section class="help-section">
      <h2>抜き取りと差し込みで一手</h2>
      <p>指定手数以内に10冊すべてが昇順になれば正解です。手数を使い切ったら「戻す」か「やり直す」で再開できます。</p>
    </section>
    <section class="help-section">
      <h2>正解への道筋は、ただ一つ。</h2>
      <p>ツメハイカの問題は、すべて唯一解です。<br>指定された手数で本を正しく並べる手順は、たった一通りしかありません。</p>
      <p>どの本を、どこに、どの順番で動かすか。<br>一見遠回りに思える一手が、次の一手への布石になることもあります。</p>
      <p>一手一手のつながりを考えながら、唯一の解答を見つけてください。</p>
    </section>
    <section class="help-section">
      <h2>サポート</h2>
      <p>問題画面の「サポート」スイッチをオンにすると、背表紙は1〜10の数字だけの表示になります。正しくつながった本は、固まりごとに色分けします。つながりのない本は灰色で表示します。</p>
      <p>正しいつながりは、左端と1、1と2から9と10まで、10と右端の計11か所です。たとえば、4と5がこの順で隣り合っていれば、棚のどの位置でも色が付きます。移動後の並びに合わせて色が更新されるので、つながりの増減を確かめながら考えられます。</p>
      <p>途中でも切り替えられ、オフにすると元の番号・アルファベット・配色に戻ります。</p>
    </section>
    <aside class="analytics-note" aria-label="アクセス解析について">
      <h2>アクセス解析について</h2>
      <p>本ゲームでは、利用状況の把握と改善のためにGoogle Analyticsを使用しています。</p>
    </aside>
  </div>`;
}

export function settingsPage(store) {
  const sound = store.data.settings.sound;
  const soundRow = (id, name) => {
    const percent = Math.round(sound[`${id}Volume`] * 100);
    return `<div class="setting sound-setting">
      <div class="sound-setting-switch"><h2><label for="${id}-enabled">${name}</label></h2>
        <input id="${id}-enabled" type="checkbox" data-sound="enabled" data-bus="${id}" ${sound[`${id}Enabled`] ? 'checked' : ''}>
      </div>
      <div class="sound-setting-volume"><label for="${id}-volume">${name}の音量</label>
        <input id="${id}-volume" type="range" min="0" max="100" value="${percent}" data-sound="volume" data-bus="${id}">
        <output for="${id}-volume">${percent}%</output>
      </div>
    </div>`;
  };
  return `<div class="page contents-page">
    ${crumb('#/', 'トップ', '設定')}
    <div class="page-heading"><h1 id="page-title" tabindex="-1">設定</h1></div>
    <div class="setting"><div><h2><label for="animation">アニメーション</label></h2><p>本の移動、手数の変化、正解時の演出</p></div>
      <input id="animation" type="checkbox" ${store.data.settings.animation ? 'checked' : ''}></div>
    ${soundRow('bgm', 'BGM')}
    ${soundRow('se', '効果音')}
    <div class="setting"><div><h2>解答記録</h2><p>正解、解答閲覧、途中の挑戦を初期化します。</p></div>
      <button class="button" data-action="clear">初期化</button></div>
    <p id="settings-status" class="empty" role="status">${store.available ? '' : 'このブラウザでは記録を保存できません。'}</p>
  </div>`;
}
