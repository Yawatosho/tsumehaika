import { dateLabel } from './daily.js?v=33';
import { moveTitle } from './problems.js?v=28';
import { hasStartedAttempt, isCleared } from './storage.js?v=16';
import { calendarModel, dailyEntry, shiftMonth } from './calendar.js?v=1';

const weekdays = ['日', '月', '火', '水', '木', '金', '土'];
const weekday = date => weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()];
const count = value => Number.isInteger(value) && value >= 0 ? value : 0;

export function dailyCalendarDetail(entry) {
  if (!entry?.available) return '<p class="calendar-detail-prompt">日付を選ぶと、その日の記録を確認できます。</p>';
  const { date, day, record, attempt, status, canOpen } = entry;
  const pending = hasStartedAttempt(attempt) && !attempt.complete;
  const again = !pending && (isCleared(record) || attempt?.complete);
  const open = `daily/${date}/`;
  return `<h2><time datetime="${date}">${dateLabel(date)}（${weekday(date)}）</time></h2>
    <dl class="calendar-detail-values">
      <div><dt>指定手数</dt><dd>${moveTitle(day.puzzle.min_moves)}</dd></div>
      <div><dt>解答状況</dt><dd>${status.label}</dd></div>
      <div><dt>最少解答手数</dt><dd>${record?.best ? `${count(record.best)}手` : '—'}</dd></div>
      <div><dt>挑戦回数</dt><dd>${count(record?.attempts)}回</dd></div>
      <div><dt>解答閲覧</dt><dd>${record?.viewed ? 'あり' : 'なし'}</dd></div>
    </dl>
    ${canOpen ? `<div class="calendar-detail-actions">
      <a class="button primary" href="${open}${again ? `#/daily/${date}/retry` : ''}">${pending ? '続きから' : again ? 'もう一度挑戦する' : '問題に挑戦する'}</a>
      ${date < entry.today ? `<a class="button" href="${open}#/daily/${date}/solution">解答を見る</a>` : ''}
    </div>` : '<p class="calendar-range-note">この日は記録のみ確認できます。問題と解答は過去7日分から開けます。</p>'}`;
}

export function dailyCalendar(data, schedule, today, view = {}) {
  const model = calendarModel(data, schedule, today, view.month);
  const { month, cells, monthly, streaks } = model;
  const [year, number] = month.split('-').map(Number);
  const selected = cells.some(entry => entry?.available && entry.date === view.date) ? view.date : null;
  const nav = (direction, delta, label) => {
    const target = shiftMonth(month, delta);
    return `<button class="calendar-nav" type="button" data-calendar-month="${target ?? ''}" data-calendar-direction="${direction}" aria-label="${label}"${target ? '' : ' disabled'}><span class="calendar-chevron ${direction}" aria-hidden="true"></span></button>`;
  };
  return `<section class="daily-record" aria-label="今日の一問の解答記録">
    <section class="calendar-panel" aria-labelledby="calendar-title" data-month="${month}">
      <div class="calendar-heading">${nav('previous', -1, '前の月')}<h2 id="calendar-title" aria-live="polite">${year}年<span>${number}月</span></h2>${nav('next', 1, '次の月')}</div>
      <div class="calendar-weekdays" aria-hidden="true">${['月', '火', '水', '木', '金', '土', '日'].map(day => `<span>${day}</span>`).join('')}</div>
      <div class="calendar-days" role="group" aria-label="${year}年${number}月の日付と解答状況">${cells.map(entry => {
        if (!entry) return '<span class="calendar-blank" aria-hidden="true"></span>';
        const { date, available, status } = entry;
        const mark = status.key === 'solved' || status.key === 'assisted' ? '✓' : status.key === 'playing' ? '•' : status.mark;
        return `<button class="calendar-day ${status.key}" type="button" data-calendar-date="${date}" aria-label="${dateLabel(date)}（${weekday(date)}） ${status.label}${date === today ? ' 今日' : ''}" aria-pressed="${date === selected}"${date === today ? ' aria-current="date"' : ''}${available ? '' : ' disabled'}>
          <span class="calendar-number">${Number(date.slice(-2))}</span><span class="calendar-mark" aria-hidden="true">${mark || '&nbsp;'}</span></button>`;
      }).join('')}</div>
    </section>
    <ul class="calendar-legend" aria-label="カレンダーの凡例">
      <li><span class="legend-mark solved" aria-hidden="true">✓</span>自力正解</li>
      <li><span class="legend-mark assisted" aria-hidden="true">✓</span>解答閲覧後に正解</li>
      <li><span class="legend-mark playing" aria-hidden="true">•</span>途中</li>
      <li><span class="legend-mark viewed" aria-hidden="true">◇</span>解答閲覧済み</li>
    </ul>
    <section class="calendar-summary" aria-labelledby="month-summary-title"><h2 id="month-summary-title">表示月の記録</h2>
      <dl class="daily-stats monthly-stats"><div><dt>クリア</dt><dd><b>${monthly.cleared}</b>日</dd></div><div><dt>自力正解</dt><dd><b>${monthly.solved}</b>日</dd></div><div><dt>出題日数</dt><dd><b>${monthly.issued}</b>日</dd></div></dl>
      <h2>全期間の記録</h2><dl class="daily-stats all-time-stats"><div><dt>累計クリア</dt><dd><b>${streaks.total}</b>日</dd></div><div><dt>連続クリア</dt><dd><b>${streaks.current}</b>日</dd></div><div><dt>最長連続</dt><dd><b>${streaks.longest}</b>日</dd></div></dl>
    </section>
    <section id="calendar-detail" class="calendar-detail${selected ? ' has-selection' : ''}" aria-live="polite" aria-atomic="true">${dailyCalendarDetail(selected ? { ...dailyEntry(data, schedule, today, selected), today } : null)}</section>
  </section>`;
}
