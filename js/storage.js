import { SOUND_DEFAULTS, soundSettings } from './sound-design.js?v=1';

export const SAVE_KEY = 'tsume-haika:v2';
const LEGACY_KEY = 'tsume-haika:v1';

function emptySave() {
  return {
    version: 2, settings: { animation: true, unansweredOnly: false, sound: { ...SOUND_DEFAULTS } },
    records: {}, daily: {}, attempts: {}, lastPlayed: null,
  };
}

export function createStore(getStorage = () => globalThis.localStorage) {
  let data = emptySave();
  let available = true;
  try {
    const storage = getStorage();
    const saved = JSON.parse(storage.getItem(SAVE_KEY));
    if (saved?.version === 2) {
      data = { ...data, ...saved, settings: { ...data.settings, ...saved.settings } };
    } else {
      const legacy = JSON.parse(storage.getItem(LEGACY_KEY));
      if (legacy?.version === 1) data.settings = { ...data.settings, ...legacy.settings };
    }
  } catch {
    available = false;
  }
  data.settings.sound = soundSettings(data.settings.sound);

  return {
    get data() { return data; },
    get available() { return available; },
    save() {
      try {
        getStorage().setItem(SAVE_KEY, JSON.stringify(data));
        available = true;
      } catch {
        available = false;
      }
    },
    clearRecords() {
      data = { ...emptySave(), settings: data.settings };
      this.save();
    },
  };
}

export const attemptKey = (id, date) => date ? `daily/${date}/${id}` : id;
export const isCleared = record => Boolean(record?.solved || record?.assisted);
export const hasStartedAttempt = attempt => Array.isArray(attempt?.snapshot?.moves) && attempt.snapshot.moves.length > 0;

function recordFor(data, id, date) {
  if (date) {
    if (data.daily[date]?.id !== id) data.daily[date] = { id, attempts: 0 };
    return data.daily[date];
  }
  return data.records[id] ??= { attempts: 0 };
}

export function openAttempt(data, id, date, snapshot, fresh = false) {
  const key = attemptKey(id, date);
  if (!data.attempts[key] || fresh) {
    recordFor(data, id, date).attempts++;
    data.attempts[key] = { id, date, snapshot, complete: false };
  }
  data.lastPlayed = key;
  return data.attempts[key];
}

export function recordViewed(data, id, date) {
  recordFor(data, id, date).viewed = true;
}

export function recordFinish(data, id, date, moves, limit) {
  const record = recordFor(data, id, date);
  const result = moves > limit ? 'over' : record.viewed ? 'assisted' : 'solved';
  record.best = Math.min(moves, record.best ?? Infinity);
  if (result !== 'over') record[result] = true;
  return result;
}
