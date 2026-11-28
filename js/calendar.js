import { dailyPuzzle, dailyStreaks, isCalendarDate } from './daily.js?v=33';
import { attemptKey, isCleared, recordStatus } from './storage.js?v=16';

const DAY_MS = 86400000;
export const monthOf = date => date.slice(0, 7);

export function validMonth(month) {
  return typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    && month.slice(0, 4) !== '0000' && isCalendarDate(`${month}-01`);
}

export function shiftMonth(month, delta) {
  if (!validMonth(month) || !Number.isInteger(delta)) return null;
  const [year, number] = month.split('-').map(Number);
  const coordinate = year * 12 + number - 1 + delta;
  const nextYear = Math.floor(coordinate / 12);
  if (nextYear < 1 || nextYear > 9999) return null;
  return `${String(nextYear).padStart(4, '0')}-${String(coordinate % 12 + 1).padStart(2, '0')}`;
}

export function monthDates(month) {
  if (!validMonth(month)) return [];
  const first = new Date(`${month}-01T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const length = (end - first) / DAY_MS;
  const cells = Array.from({ length: offset }, () => null);
  for (let number = 1; number <= length; number++) cells.push(`${month}-${String(number).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function dailyEntry(data, schedule, today, date) {
  const day = dailyPuzzle(date, schedule);
  const available = Boolean(day && date <= today);
  const record = available && data.daily[date]?.id === day.puzzle.id ? data.daily[date] : undefined;
  const attempt = available ? data.attempts[attemptKey(day.puzzle.id, date)] : undefined;
  const status = available ? recordStatus(record, attempt)
    : { key: 'unavailable', label: date > today && day ? '公開前' : '配信対象外', mark: '' };
  const age = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / DAY_MS;
  return { date, today, day, record, attempt, status, available, canOpen: available && age >= 0 && age <= 7 };
}

export function calendarModel(data, schedule, today, requestedMonth) {
  const month = validMonth(requestedMonth) ? requestedMonth : monthOf(today);
  const cells = monthDates(month).map(date => date ? dailyEntry(data, schedule, today, date) : null);
  const issued = cells.filter(entry => entry?.available);
  const cleared = Object.keys(data.daily).filter(date => {
    const entry = dailyEntry(data, schedule, today, date);
    return entry.available && isCleared(entry.record);
  });
  return { month, cells,
    monthly: { issued: issued.length, cleared: issued.filter(entry => isCleared(entry.record)).length,
      solved: issued.filter(entry => entry.record?.solved).length },
    streaks: dailyStreaks(cleared, today),
  };
}
