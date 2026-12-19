import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const appsScript = await readFile(new URL('./Code.gs', import.meta.url), 'utf8');

function loadAppsScript(allowedEmails = '', adminEmails = '', activeEmail = 'admin@example.edu') {
  const context = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (name) => name === 'ADMIN_EMAILS' ? adminEmails : allowedEmails
      })
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => activeEmail })
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => ({
        setMimeType() {
          return JSON.parse(text);
        }
      })
    }
  };
  runInNewContext(appsScript, context);
  return context;
}

test('Apps Script allowlist matches approved emails case-insensitively and denies others', () => {
  const context = loadAppsScript('teacher@example.edu, admin@example.edu');
  assert.equal(context.emailDibenarkan_('TEACHER@example.edu'), true);
  assert.equal(context.emailDibenarkan_('unknown@example.edu'), false);
  assert.equal(loadAppsScript().emailDibenarkan_('teacher@example.edu'), false);
});

test('admin account provisioning rejects emails outside the allowlist', () => {
  const context = loadAppsScript('admin@example.edu', 'admin@example.edu');
  assert.throws(
    () => context.createApprovedAccount('attacker@example.edu', 'long-password-123'),
    /ALLOWED_EMAILS/
  );
});

test('account provisioning is limited to configured administrators', () => {
  const context = loadAppsScript('teacher@example.edu', 'admin@example.edu', 'teacher@example.edu');
  assert.throws(
    () => context.createApprovedAccount('teacher@example.edu', 'long-password-123'),
    /ADMIN_EMAILS/
  );
});

test('approved administrators create allowlisted accounts with a password hash', () => {
  const context = loadAppsScript('teacher@example.edu', 'admin@example.edu');
  const rows = [];
  context.cariAkaun_ = () => null;
  context.getAkaunSheet_ = () => ({ appendRow: (row) => rows.push(row) });
  context.Utilities = { getUuid: () => 'random-salt' };
  context.hashKataLaluan_ = () => 'pbkdf2-sha256$hash';

  context.createApprovedAccount('teacher@example.edu', 'long-password-123');
  assert.equal(rows.length, 1);
  assert.equal(rows[0][0], 'teacher@example.edu');
  assert.equal(rows[0][2], 'pbkdf2-sha256$hash');
  assert.equal(rows[0].includes('long-password-123'), false);
});

test('login rejects wrong password regardless of allowlist', () => {
  const context = loadAppsScript('admin@example.edu');
  const accountRows = [];
  context.cariAkaun_ = () => null;
  context.getAkaunSheet_ = () => ({ appendRow: (row) => accountRows.push(row) });
  context.Utilities = {
    getUuid: () => 'salt',
    computeDigest: () => new Uint8Array([1, 2, 3]),
    base64EncodeWebSafe: (bytes) => 'bW9jaw==',
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF-8' }
  };
  context.hashKataLaluan_ = () => 'pbkdf2-sha256$hash';
  context.CacheService = {
    getScriptCache: () => ({
      get: () => '0',
      put: () => {}
    })
  };
  assert.throws(
    () => context.logMasuk_('anyone@example.edu', 'wrong-password-123', false),
    /E-mel atau kata laluan tidak betul/
  );
});

test('public registration accepts any email and creates session', () => {
  const context = loadAppsScript();
  const accountRows = [];
  const sessionRows = [];
  let regCount = 0;
  context.cariAkaun_ = () => null;
  context.getAkaunSheet_ = () => ({
    appendRow: (row) => accountRows.push(row),
    getLastRow: () => accountRows.length + 1
  });
  context.getSesiLogMasukSheet_ = () => ({ appendRow: (row) => sessionRows.push(row) });
  context.CacheService = {
    getScriptCache: () => ({
      get: (k) => (k === 'register:hour' ? String(regCount) : null),
      put: (k, v) => { if (k === 'register:hour') regCount = Number(v); }
    })
  };
  context.Utilities = {
    getUuid: () => 'fixed-token-1234567890fixed-token-1234567890',
    computeDigest: () => new Uint8Array([1, 2, 3]),
    base64EncodeWebSafe: (bytes) => 'bW9jaw==',
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF-8' }
  };
  context.hashKataLaluan_ = () => 'pbkdf2-sha256$hash';
  const result = context.doPost({
    postData: { contents: JSON.stringify({ action: 'register', email: 'anyone@example.edu', password: 'long-password-123' }) }
  });
  assert.equal(result.ok, true);
  assert.equal(result.email, 'anyone@example.edu');
  assert.equal(typeof result.sessionToken, 'string');
  assert.equal(accountRows.length, 1);
  assert.equal(accountRows[0][0], 'anyone@example.edu');
  assert.equal(accountRows[0][5], 'admin');
  assert.equal(sessionRows.length, 1);
});

test('first registration is admin, subsequent are pengguna', () => {
  const context = loadAppsScript();
  const accountRows = [];
  let regCount = 0;
  context.cariAkaun_ = (email) => {
    const found = accountRows.find(r => r[0] === email);
    return found ? { row: accountRows.indexOf(found) + 2, data: found } : null;
  };
  context.getAkaunSheet_ = () => ({
    appendRow: (row) => accountRows.push(row),
    getLastRow: () => accountRows.length + 1
  });
  context.getSesiLogMasukSheet_ = () => ({ appendRow: () => {} });
  context.CacheService = {
    getScriptCache: () => ({
      get: (k) => (k === 'register:hour' ? String(regCount) : null),
      put: (k, v) => { if (k === 'register:hour') regCount = Number(v); }
    })
  };
  context.Utilities = {
    getUuid: () => 'token-' + Math.random().toString(36).slice(2),
    computeDigest: () => new Uint8Array([1, 2, 3]),
    base64EncodeWebSafe: (bytes) => 'bW9jaw==',
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF-8' }
  };
  context.hashKataLaluan_ = () => 'pbkdf2-sha256$hash';

  const r1 = context.doPost({ postData: { contents: JSON.stringify({ action: 'register', email: 'first@example.edu', password: 'long-password-123' }) } });
  assert.equal(r1.ok, true);
  assert.equal(accountRows[0][5], 'admin');

  const r2 = context.doPost({ postData: { contents: JSON.stringify({ action: 'register', email: 'second@example.edu', password: 'long-password-123' }) } });
  assert.equal(r2.ok, true);
  assert.equal(accountRows[1][5], 'pengguna');
});

test('adminDibenarkan_ checks account role not property', () => {
  const context = loadAppsScript();
  const accountRows = [['admin@example.edu', 'salt', 'hash', '10000', 'date', 'admin'], ['user@example.edu', 'salt', 'hash', '10000', 'date', 'pengguna']];
  context.cariAkaun_ = (email) => {
    const found = accountRows.find(r => r[0] === email);
    return found ? { row: accountRows.indexOf(found) + 2, data: found } : null;
  };
  assert.equal(context.adminDibenarkan_('admin@example.edu'), true);
  assert.equal(context.adminDibenarkan_('user@example.edu'), false);
  assert.equal(context.adminDibenarkan_('unknown@example.edu'), false);
});
