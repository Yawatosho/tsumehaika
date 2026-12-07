const CLEAR_SHEET_NAME = 'daily_clears';
const CLEAR_SHEET_ID = 'DAILY_CLEAR_SHEET_ID';
const CLEAR_COLUMNS = ['日付', 'ブラウザ識別子のハッシュ'];

function initializeDailyClears() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('集計用スプレッドシートから Apps Script を開いてください。');
  const sheet = spreadsheet.getSheetByName(CLEAR_SHEET_NAME) || spreadsheet.insertSheet(CLEAR_SHEET_NAME);
  if (!sheet.getLastRow()) {
    sheet.appendRow(CLEAR_COLUMNS);
    sheet.setFrozenRows(1);
  } else {
    const [dateLabel, hashLabel] = sheet.getRange(1, 1, 1, 2).getValues()[0];
    if ((dateLabel !== CLEAR_COLUMNS[0] && dateLabel !== '問題キー') || hashLabel !== CLEAR_COLUMNS[1]) {
      throw new Error('daily_clears の見出しが集計用の形式と一致しません。');
    }
  }
  sheet.getRange('A:A').setNumberFormat('@');
  PropertiesService.getScriptProperties().setProperty(CLEAR_SHEET_ID, spreadsheet.getId());
}

function doGet(e) {
  return respond_(function () {
    const query = e?.parameter || {};
    const date = today_();
    if (query.date !== undefined && query.date !== date) return { ok: false, error: 'not_today' };
    return { ok: true, date, count: clearRows_(clearSheet_(), date).length };
  });
}

function doPost(e) {
  return respond_(function () {
    const body = e?.postData?.contents;
    if (!body || body.length > 1024) return { ok: false, error: 'invalid_request' };
    let submission;
    try { submission = JSON.parse(body); } catch { return { ok: false, error: 'invalid_request' }; }
    const { date, browserId } = submission || {};
    if (date !== today_()) return { ok: false, error: 'not_today' };
    if (typeof browserId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(browserId)) {
      return { ok: false, error: 'invalid_request' };
    }

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) return { ok: false, error: 'busy' };
    try {
      const acceptedDate = today_();
      if (date !== acceptedDate) return { ok: false, error: 'not_today' };
      const sheet = clearSheet_();
      const rows = clearRows_(sheet, acceptedDate);
      const hashes = new Map([[acceptedDate, browserHash_(acceptedDate, browserId)]]);
      const previousIndex = rows.findIndex(([key, hash]) => {
        // Existing rows used the date and puzzle ID together as the hash prefix.
        if (!hashes.has(key)) hashes.set(key, browserHash_(key, browserId));
        return hashes.get(key) === hash;
      });
      if (previousIndex >= 0) return { ok: true, count: rows.length, rank: previousIndex + 1 };
      const rank = rows.length + 1;
      sheet.appendRow([acceptedDate, hashes.get(acceptedDate)]);
      SpreadsheetApp.flush();
      return { ok: true, count: rank, rank };
    } finally {
      lock.releaseLock();
    }
  });
}

function today_() {
  return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
}

function browserHash_(key, browserId) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, `${key}/${browserId}`));
}

function clearSheet_() {
  const id = PropertiesService.getScriptProperties().getProperty(CLEAR_SHEET_ID);
  const sheet = id && SpreadsheetApp.openById(id).getSheetByName(CLEAR_SHEET_NAME);
  if (!sheet) throw new Error('initializeDailyClears を実行してください。');
  return sheet;
}

function clearRows_(sheet, date) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const timeZone = sheet.getParent().getSpreadsheetTimeZone();
  const rows = sheet.getRange(2, 1, last - 1, 2).getValues();
  const matches = [];
  for (const [value, hash] of rows) {
    if (!hash) continue;
    // Sheets can store an ISO date as a date cell and render it in a different format.
    const key = value instanceof Date ? Utilities.formatDate(value, timeZone, 'yyyy-MM-dd') : value;
    if (key === date || (typeof key === 'string' && key.startsWith(`${date}/DAILY-`))) matches.push([key, hash]);
  }
  return matches;
}

function respond_(action) {
  let result;
  try {
    result = action();
  } catch (error) {
    console.error(error);
    result = { ok: false, error: 'unavailable' };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
