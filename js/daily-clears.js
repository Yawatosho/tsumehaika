import { DAILY_CLEAR_URL } from './daily-clear-config.js';

export const dailyClearsEnabled = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(DAILY_CLEAR_URL);
const browserKey = 'tsume-haika:daily-clear-browser';
const progressKey = 'tsume-haika:daily-clear-progress';

export function dailyClearProgress(date) {
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey));
    if (saved?.date === date) {
      if (Number.isSafeInteger(saved.rank) && saved.rank > 0 && Number.isSafeInteger(saved.count) && saved.count >= saved.rank) return saved;
      if (saved.pending || Array.isArray(saved.moves)) return { pending: true };
    }
  } catch { /* Play remains available when browser storage is blocked. */ }
  return {};
}

function saveProgress(date, progress) {
  try {
    const previous = JSON.parse(localStorage.getItem(progressKey));
    if (previous?.date > date || (previous?.date === date && previous.rank && !progress.rank)) return;
    localStorage.setItem(progressKey, JSON.stringify({ date, ...progress }));
  } catch { /* The current session can still show an acknowledged result. */ }
}

async function getBrowserId() {
  function readOrCreate() {
    const id = localStorage.getItem(browserKey);
    if (id) return id;
    const created = crypto.randomUUID();
    localStorage.setItem(browserKey, created);
    return created;
  }
  return navigator.locks ? navigator.locks.request(browserKey, readOrCreate) : readOrCreate();
}

async function request(date, browserId) {
  const url = new URL(DAILY_CLEAR_URL);
  const options = { credentials: 'omit', signal: AbortSignal.timeout(15000) };
  if (browserId) {
    // A string body uses text/plain and avoids a cross-origin preflight.
    Object.assign(options, { method: 'POST', body: JSON.stringify({ date, browserId }), keepalive: true });
  } else {
    url.search = new URLSearchParams({ date, _: String(Date.now()) });
  }
  const response = await fetch(url, options);
  if (!response.ok) throw new Error('Daily clear request failed');
  const result = await response.json();
  if (result.ok !== true || !Number.isSafeInteger(result.count) || result.count < 0
    || (browserId && (!Number.isSafeInteger(result.rank) || result.rank < 1 || result.rank > result.count))) {
    throw new Error('Invalid daily clear response');
  }
  return result;
}

export async function loadDailyClearCount(date) {
  return (await request(date)).count;
}

export async function submitDailyClear(date) {
  const saved = dailyClearProgress(date);
  if (saved.rank) return saved;
  saveProgress(date, { pending: true });
  const browserId = await getBrowserId();
  const { count, rank } = await request(date, browserId);
  saveProgress(date, { count, rank });
  return { count, rank };
}
