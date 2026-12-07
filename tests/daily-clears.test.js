import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('GAS assigns a daily rank from date and anonymous ID and preserves legacy rows', () => {
  const source = readFileSync(new URL('../gas/daily-clears.gs', import.meta.url), 'utf8');
  const startDate = '2028-02-29';
  const [firstId, secondId] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  const rows = [];
  let locked = false;
  let flushed = false;
  let busy = false;
  let today = startDate;
  let dateFormat;
  let sheetId;
  const sheet = {
    getLastRow: () => rows.length,
    getParent: () => ({ getSpreadsheetTimeZone: () => 'America/Los_Angeles' }),
    getRange(start, column, count, width) {
      if (start === 'A:A') return { setNumberFormat: format => { dateFormat = format; } };
      const selected = rows.slice(start - 1, start - 1 + count).map(row => row.slice(column - 1, column - 1 + width));
      return { getValues: () => selected };
    },
    appendRow(row) { if (rows.length) assert.equal(locked, true); rows.push([...row]); },
    setFrozenRows: count => assert.equal(count, 1),
  };
  const context = {
    Date, console, Utilities: {
      formatDate: (value, zone) => {
        if (zone === 'Asia/Tokyo') return today;
        assert.equal(zone, 'America/Los_Angeles');
        return new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(value);
      },
      DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (alg, value) => createHash(alg).update(value).digest(),
      base64EncodeWebSafe: bytes => bytes.toString('base64url'),
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getId: () => 'sheet-id', getSheetByName: () => sheet }),
      openById: () => ({ getSheetByName: () => sheet }),
      flush() { assert.equal(locked, true); flushed = true; },
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: () => sheetId, setProperty: (_, id) => { sheetId = id; },
    }) },
    LockService: { getScriptLock: () => ({
      tryLock() { assert.equal(locked, false); if (busy) return false; flushed = false; return locked = true; },
      releaseLock() { assert.equal(locked, true); locked = false; },
    }) },
    ContentService: { createTextOutput: body => ({ setMimeType: () => body }), MimeType: { JSON: 'json' } },
  };
  runInNewContext(source, context);
  const get = (parameter = {}) => JSON.parse(context.doGet({ parameter }));
  const post = (browserId, overrides) => JSON.parse(context.doPost({ postData: {
    contents: JSON.stringify({ date: today, browserId, ...overrides }),
  } }));

  context.initializeDailyClears();
  assert.deepEqual(rows[0], ['日付', 'ブラウザ識別子のハッシュ']);
  assert.equal(dateFormat, '@');
  assert.equal(get().count, 0);
  assert.equal(post('invalid').error, 'invalid_request');
  busy = true;
  assert.equal(post(firstId).error, 'busy');
  busy = false;
  assert.deepEqual(post(firstId), { ok: true, count: 1, rank: 1 });
  assert.equal(flushed, true);
  assert.deepEqual(post(secondId), { ok: true, count: 2, rank: 2 });
  assert.deepEqual(post(firstId), { ok: true, count: 2, rank: 1 });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.at(-1), [startDate, createHash('sha256').update(`${startDate}/${secondId}`).digest('base64url')]);
  assert.equal(get().count, 2);
  rows[2][0] = new Date('2028-02-29T08:00:00Z');
  assert.equal(get().count, 2);
  assert.deepEqual(post(secondId), { ok: true, count: 2, rank: 2 });
  assert.equal(rows.length, 3);

  today = '2028-03-01';
  assert.equal(post(firstId, { date: startDate }).error, 'not_today');
  assert.equal(get({ date: startDate }).error, 'not_today');
  assert.equal(get().count, 0);
  assert.deepEqual(post(firstId), { ok: true, count: 1, rank: 1 });

  today = '2026-12-07';
  const oldKey = `${today}/DAILY-0013`;
  rows[0] = ['問題キー', 'ブラウザ識別子のハッシュ', '正解順', '受付日時'];
  rows.splice(1, rows.length - 1, [oldKey, createHash('sha256').update(`${oldKey}/${firstId}`).digest('base64url'), 1]);
  context.initializeDailyClears();
  assert.equal(get().count, 1);
  assert.deepEqual(post(firstId), { ok: true, count: 1, rank: 1 });
  assert.deepEqual(post(secondId), { ok: true, count: 2, rank: 2 });
  assert.deepEqual(post(firstId), { ok: true, count: 2, rank: 1 });
});
