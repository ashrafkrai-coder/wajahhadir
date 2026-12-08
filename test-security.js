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

test('login rejects an email outside the allowlist before looking up an account', () => {
  const context = loadAppsScript('admin@example.edu');
  assert.throws(
    () => context.logMasuk_('attacker@example.edu', 'long-password-123', false),
    /E-mel atau kata laluan tidak betul/
  );
});

test('public registration endpoint is rejected without creating an account', () => {
  const context = loadAppsScript();
  const result = context.doPost({
    postData: { contents: JSON.stringify({ action: 'register', email: 'attacker@example.edu', password: 'long-password-123' }) }
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /Pendaftaran awam ditutup/);
});
