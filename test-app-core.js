import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, escapeHtml, faceScanStatus, isValidBackup, normalizeSessions, uniqueNames } from './app-core.js';

test('escapeHtml protects rendered student names', () => {
  assert.equal(escapeHtml('<Ali & "Siti">'), '&lt;Ali &amp; &quot;Siti&quot;&gt;');
});

test('csvCell protects formulas and quotes', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), '"\'=SUM(A1:A2)"');
  assert.equal(csvCell('Ali "Samad"'), '"Ali ""Samad"""');
});

test('uniqueNames strips list numbers and removes duplicates', () => {
  assert.deepEqual(uniqueNames('1. Ali\nAli\n2) Siti\nSiti', ['Ali']), ['Siti']);
});

test('face scan keeps matched names visible after the first recognition frame', () => {
  assert.equal(
    faceScanStatus({ review: ['Ali', 'Ali'], detectedCount: 1 }),
    'Padanan untuk disemak: Ali'
  );
});

test('face scan does not report a confident match as missing', () => {
  assert.equal(
    faceScanStatus({ alreadyPresent: ['Siti'], detectedCount: 1 }),
    'Padanan dikenal pasti, sudah ditandakan hadir: Siti'
  );
  assert.equal(
    faceScanStatus({ detectedCount: 1 }),
    '1 wajah dikesan tetapi tiada padanan yakin. Pastikan templat didaftarkan dan wajah jelas dengan pencahayaan cukup.'
  );
});

test('backup validator accepts supported backup shape', () => {
  assert.equal(isValidBackup({ app: 'Hadir Wajah', students: [], attendance: {} }), true);
  assert.equal(isValidBackup({ app: 'Other', students: [], attendance: {} }), false);
});

test('session normalization always returns 12 sessions and rejects invalid dates', () => {
  const sessions = normalizeSessions([{ tarikh: '2026-03-01' }, { date: '2026-02-30' }]);
  assert.equal(sessions.length, 12);
  assert.deepEqual(sessions[0], { sesi: 1, tarikh: '2026-03-01' });
  assert.deepEqual(sessions[1], { sesi: 2, tarikh: '' });
  assert.deepEqual(sessions[11], { sesi: 12, tarikh: '' });
});
