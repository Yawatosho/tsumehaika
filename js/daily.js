const dayMs = 86_400_000;
const tokyoOffsetMs = 9 * 3_600_000;
const tokyo = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function tokyoDate(date = new Date()) {
  const parts = Object.fromEntries(tokyo.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// UTC day numbers are used only as coordinates for calendar dates, not elapsed local time.
function dayNumber(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const instant = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(instant) && new Date(instant).toISOString().slice(0, 10) === date
    ? instant / dayMs
    : NaN;
}

export const isCalendarDate = date => Number.isInteger(dayNumber(date));
export const dateLabel = date => date.replaceAll('-', '.');

export function makeDailySchedule(puzzles, { startDate }) {
  const startDay = dayNumber(startDate);
  if (!Number.isInteger(startDay)) throw new Error('日替わりの公開開始日が不正です。');
  const endDate = new Date((startDay + puzzles.length - 1) * dayMs).toISOString().slice(0, 10);
  return { puzzles, startDate, startDay, endDate };
}

export function dailyPuzzle(date, schedule) {
  const offset = dayNumber(date) - schedule.startDay;
  const puzzle = schedule.puzzles[offset];
  return puzzle ? { date, number: offset + 1, puzzle } : null;
}

export function recentDailyPuzzles(today, schedule) {
  const todayNumber = dayNumber(today);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date((todayNumber - index - 1) * dayMs).toISOString().slice(0, 10);
    return dailyPuzzle(date, schedule);
  }).filter(Boolean);
}

export function millisecondsUntilTokyoMidnight(now = new Date()) {
  return (dayNumber(tokyoDate(now)) + 1) * dayMs - tokyoOffsetMs - now.getTime();
}

export function dailyStreaks(clearedDates, today) {
  const lastDay = dayNumber(today);
  const days = [...new Set(clearedDates.map(dayNumber).filter(day => day <= lastDay))].sort((a, b) => a - b);
  let previous = -Infinity;
  let run = 0;
  let longest = 0;
  for (const day of days) {
    run = day === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  return { total: days.length, current: previous >= lastDay - 1 ? run : 0, longest };
}

export function shareText(puzzleTitle, status, date, moves, limit) {
  return `ツメハイカ　今日の一問\n${dateLabel(date)}\n\n${puzzleTitle}　${status}\n${moves} / ${limit}手\n\n#ツメハイカ`;
}
