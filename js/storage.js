import { SOUND_DEFAULTS, soundSettings } from './sound-design.js?v=1';

export const SAVE_KEY = 'tsume-haika:v2';
const LEGACY_KEY = 'tsume-haika:v1';

function emptySave() {
  return {
    version: 2, settings: { animation: true, unansweredOnly: false, supportMode: false, sound: { ...SOUND_DEFAULTS } },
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
  data.settings.supportMode = data.settings.supportMode === true;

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
export const isCleared = record => Boolean(record?.solved || record?.hinted || record?.assisted);
export const hintLevelOf = record => Number.isInteger(record?.hintLevel) ? Math.max(0, Math.min(3, record.hintLevel)) : 0;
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

export function recordHint(data, id, level) {
  if (!/^SP-[1-9]\d{3,}$/.test(id) || !Number.isInteger(level) || level < 1 || level > 3) return;
  const record = recordFor(data, id);
  record.hintLevel = Math.max(hintLevelOf(record), level);
}

export function recordStatus(record, attempt) {
  if (record?.solved) return { key: 'solved', label: '自力正解', mark: '○' };
  if (record?.hinted) return { key: 'hinted', label: 'ヒント使用正解', mark: '△' };
  if (record?.assisted) return { key: 'assisted', label: '解答閲覧後に正解', mark: '○' };
  if (record?.viewed) return { key: 'viewed', label: '解答閲覧済み', mark: '◇' };
  if (hintLevelOf(record)) return { key: 'hint-seen', label: `ヒント${hintLevelOf(record)}まで閲覧済み`, mark: '？' };
  if (hasStartedAttempt(attempt)) return { key: 'playing', label: attempt.complete ? '配架完了・指定手数超過' : 'プレイ途中', mark: '・' };
  if (record?.best) return { key: 'playing', label: '配架完了・指定手数超過', mark: '・' };
  if (Number(record?.attempts) > 0) return { key: 'playing', label: '挑戦済み・未正解', mark: '・' };
  return { key: 'new', label: '未挑戦', mark: '' };
}

export function recordFinish(data, id, date, moves, limit) {
  const record = recordFor(data, id, date);
  const result = moves > limit ? 'over' : record.viewed ? 'assisted' : !date && hintLevelOf(record) ? 'hinted' : 'solved';
  record.best = Math.min(moves, record.best ?? Infinity);
  if (result !== 'over') record[result] = true;
  return result;
}
