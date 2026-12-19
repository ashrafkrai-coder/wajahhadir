/**
 * Kelab Kelas Kemahiran al-Quran - Google Apps Script (Web App)
 *
 * Tab yang diurus (dicipta automatik):
 *  - Kehadiran : senarai penuh, satu baris = satu murid pada satu tarikh+sesi (sumber data).
 *  - Jadual    : jadual kehadiran (murid di baris, tarikh di lajur) dengan jumlah dan peratus.
 *                Satu tab bagi setiap kelas, cth "Jadual 5 Anjal". Dibina semula setiap kali hantar.
 *  - Log       : rekod tambah-sahaja (tidak pernah ditimpa) bagi setiap hantaran dan setiap perubahan status.
 *  - Senarai   : Nama, Kelas dan ID Murid untuk aplikasi.
 *  - Tetapan   : 12 sesi dan tarikh perjumpaan.
 *
 * PENTING: skrip ini mesti dibuka dari Sheet anda (Extensions > Apps Script) supaya terikat dengan Sheet.
 * Jika skrip berdiri sendiri, tambah Script property SHEET_ID = ID Sheet (bahagian antara /d/ dan /edit dalam URL).
 */

const SHEET_REKOD = 'Kehadiran';
const SHEET_SENARAI = 'Senarai';
const SHEET_LOG = 'Log';
const SHEET_TETAPAN = 'Tetapan';
const SHEET_AKAUN = 'Akaun';
const SHEET_SESI_LOG_MASUK = 'SesiLogMasuk';
const PREFIX_JADUAL = 'Jadual';
const ITERASI_KATA_LALUAN = 10000;
const TEMPOH_SESI_MS = 24 * 60 * 60 * 1000;
const TEMPOH_SESI_INGAT_MS = 30 * TEMPOH_SESI_MS;
const PROPERTY_ALLOWED_EMAILS = 'ALLOWED_EMAILS';
const PROPERTY_ADMIN_EMAILS = 'ADMIN_EMAILS';

const HEADERS = ['Tarikh', 'Sesi', 'Kelas', 'Bil', 'Nama', 'Status', 'Masa', 'Kaedah', 'Dikemas kini', 'ID Murid'];
const LOG_HEADERS = ['Masa', 'Jenis', 'Tarikh', 'Sesi', 'Kelas', 'Nama', 'Sebelum', 'Selepas', 'Kaedah', 'Catatan'];
const HARI = ['Ahd', 'Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab'];
const HADIR = '✓';
const TIDAK = '✗';

/* ---------------- Asas ---------------- */
function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function selamatSheet_(value) {
  let text = String(value == null ? '' : value);
  if (/^[=+@-]/.test(text)) text = "'" + text;
  return text;
}

function getAkaunSheet_() {
  return ensureSheet_(SHEET_AKAUN, ['E-mel', 'Salt', 'Hash Kata Laluan', 'Iterasi', 'Dicipta', 'Peranan']);
}

function getSesiLogMasukSheet_() {
  return ensureSheet_(SHEET_SESI_LOG_MASUK, ['Hash Sesi', 'E-mel', 'Tamat']);
}

function emailSah_(email) {
  return /^[A-Z0-9][A-Z0-9._%+-]*@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(String(email || '')) && String(email).length <= 254;
}

function emailDalamProperty_(property, email) {
  const allowed = PropertiesService.getScriptProperties().getProperty(property) || '';
  return allowed.split(/[,\s;]+/)
    .map(function (value) { return value.trim().toLowerCase(); })
    .filter(emailSah_)
    .indexOf(String(email || '').trim().toLowerCase()) >= 0;
}

function emailDibenarkan_(email) {
  return emailDalamProperty_(PROPERTY_ALLOWED_EMAILS, email);
}

function adminDibenarkan_(email) {
  const account = cariAkaun_(email);
  return account ? String(account.data[5] || 'pengguna') === 'admin' : false;
}

function showAdminAccountDialog() {
  if (!adminDibenarkan_(Session.getActiveUser().getEmail())) {
    throw new Error('Hanya pentadbir yang disenaraikan dalam Script Property ADMIN_EMAILS boleh mencipta akaun.');
  }
  const html = HtmlService.createHtmlOutputFromFile('AdminAccountDialog')
    .setWidth(380)
    .setHeight(330);
  SpreadsheetApp.getUi().showModalDialog(html, 'Tambah akaun KKQ');
}

function createApprovedAccount(emailValue, passwordValue) {
  const operatorEmail = Session.getActiveUser().getEmail();
  if (!emailDalamProperty_(PROPERTY_ADMIN_EMAILS, operatorEmail)) {
    throw new Error('Hanya pentadbir yang disenaraikan dalam Script Property ADMIN_EMAILS boleh mencipta akaun.');
  }

  const email = String(emailValue || '').trim().toLowerCase();
  const password = String(passwordValue || '');
  if (!emailSah_(email) || !emailDibenarkan_(email)) {
    throw new Error('E-mel mesti tersenarai dalam Script Property ALLOWED_EMAILS.');
  }
  if (password.length < 10 || password.length > 128) {
    throw new Error('Kata laluan mesti antara 10 hingga 128 aksara.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (cariAkaun_(email)) throw new Error('Akaun ini sudah wujud.');
    const salt = Utilities.getUuid() + Utilities.getUuid();
    const hash = hashKataLaluan_(password, salt, ITERASI_KATA_LALUAN);
    getAkaunSheet_().appendRow([email, salt, hash, ITERASI_KATA_LALUAN, new Date().toISOString()]);
    return 'Akaun dibenarkan berjaya diwujudkan.';
  } finally {
    lock.releaseLock();
  }
}

function hashKataLaluan_(password, salt, iterations) {
  const key = Array.from(Utilities.newBlob(String(password), 'text/plain').getBytes());
  const saltBytes = Utilities.newBlob(String(salt), 'text/plain').getBytes();
  const block = Array.from(saltBytes);
  block.push(0, 0, 0, 1);
  let u = Array.from(Utilities.computeHmacSha256Signature(block, key));
  const derived = u.slice();
  for (let i = 1; i < iterations; i++) {
    u = Array.from(Utilities.computeHmacSha256Signature(u, key));
    for (let j = 0; j < derived.length; j++) {
      const value = derived[j] ^ u[j];
      derived[j] = value > 127 ? value - 256 : value;
    }
  }
  return 'pbkdf2-sha256$' + Utilities.base64EncodeWebSafe(derived);
}

function hashSesi_(token) {
  return 'sha256$' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token), Utilities.Charset.UTF_8)
  );
}

function samaHash_(left, right) {
  left = String(left); right = String(right);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

function cariAkaun_(email) {
  const sh = getAkaunSheet_();
  const last = sh.getLastRow();
  if (last < 2) return null;
  const match = sh.getRange(2, 1, last - 1, 1).createTextFinder(email).matchEntireCell(true).matchCase(false).findNext();
  if (!match) return null;
  const row = match.getRow();
  const data = sh.getRange(row, 1, 1, 6).getValues()[0];
  return { row: row, data: data };
}

function bersihkanSesiLuput_() {
  const sh = getSesiLogMasukSheet_();
  for (let row = sh.getLastRow(); row >= 2; row--) {
    const expiry = Date.parse(sh.getRange(row, 3).getValue());
    if (!Number.isFinite(expiry) || expiry <= Date.now()) sh.deleteRow(row);
  }
}

function daftarAkaun_(emailValue, passwordValue) {
  const email = String(emailValue || '').trim().toLowerCase();
  const password = String(passwordValue || '');
  if (!emailSah_(email)) throw new Error('Masukkan alamat e-mel yang sah.');
  if (password.length < 10 || password.length > 128) throw new Error('Kata laluan mesti antara 10 hingga 128 aksara.');
  if (cariAkaun_(email)) throw new Error('E-mel ini sudah berdaftar.');

  const cache = CacheService.getScriptCache();
  const registrations = Number(cache.get('register:hour') || 0);
  if (registrations >= 20) throw new Error('Pendaftaran sementara penuh. Cuba lagi kemudian.');

  const sh = getAkaunSheet_();
  const last = sh.getLastRow();
  const peranan = (last < 2) ? 'admin' : 'pengguna';

  const salt = Utilities.getUuid() + Utilities.getUuid();
  const hash = hashKataLaluan_(password, salt, ITERASI_KATA_LALUAN);
  sh.appendRow([email, salt, hash, ITERASI_KATA_LALUAN, new Date().toISOString(), peranan]);
  cache.put('register:hour', String(registrations + 1), 3600);
  return ciptaSesi_(email, false);
}

function padamSemuaAkaun_() {
  const sh = getAkaunSheet_();
  const last = sh.getLastRow();
  const deleted = Math.max(0, last - 1);
  if (deleted) sh.deleteRows(2, deleted);
  const sessions = getSesiLogMasukSheet_();
  const sessionLast = sessions.getLastRow();
  const deletedSessions = Math.max(0, sessionLast - 1);
  if (deletedSessions) sessions.deleteRows(2, deletedSessions);
  return deleted + ' akaun dan ' + deletedSessions + ' sesi log masuk telah dipadam.';
}

// Jalankan secara manual dalam editor Apps Script untuk mengosongkan semua akaun dan sesi.
// Tindakan ini tidak boleh dibatalkan; akaun perlu dicipta semula melalui menu pentadbir.
function padamSemuaAkaunDanSesi() {
  if (!adminDibenarkan_(Session.getActiveUser().getEmail())) {
    throw new Error('Hanya pentadbir dalam ADMIN_EMAILS boleh memadam akaun.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const result = padamSemuaAkaun_();
    try { getSS_().toast(result, 'Kelab al-Quran', 8); } catch (e) {}
    return result;
  } finally {
    lock.releaseLock();
  }
}

function ciptaSesi_(email, rememberMe) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const duration = rememberMe === true ? TEMPOH_SESI_INGAT_MS : TEMPOH_SESI_MS;
  const expires = new Date(Date.now() + duration).toISOString();
  getSesiLogMasukSheet_().appendRow([hashSesi_(token), email, expires]);
  return { ok: true, email: email, sessionToken: token, expires: expires };
}

function hadCubaanLogin_(email) {
  const cache = CacheService.getScriptCache();
  const key = 'login:' + hashSesi_(email);
  const attempts = Number(cache.get(key) || 0);
  if (attempts >= 5) throw new Error('Terlalu banyak cubaan. Cuba semula dalam 15 minit.');
  return { cache: cache, key: key, attempts: attempts };
}

function logMasuk_(emailValue, passwordValue, rememberMe) {
  const email = String(emailValue || '').trim().toLowerCase();
  const password = String(passwordValue || '');
  if (!emailSah_(email) || password.length > 128) throw new Error('E-mel atau kata laluan tidak betul.');
  const attempts = hadCubaanLogin_(email);
  const account = cariAkaun_(email);
  const salt = account ? String(account.data[1]) : 'akaun-tidak-wujud';
  const iterations = account ? Math.max(10000, Math.min(250000, Number(account.data[3]) || ITERASI_KATA_LALUAN)) : ITERASI_KATA_LALUAN;
  const actual = hashKataLaluan_(password, salt, iterations);
  const valid = account && samaHash_(actual, account.data[2]);
  if (!valid) {
    attempts.cache.put(attempts.key, String(attempts.attempts + 1), 900);
    throw new Error('E-mel atau kata laluan tidak betul.');
  }
  attempts.cache.remove(attempts.key);
  if (account && iterations > ITERASI_KATA_LALUAN) {
    const upgradedHash = hashKataLaluan_(password, salt, ITERASI_KATA_LALUAN);
    getAkaunSheet_().getRange(account.row, 3, 1, 2).setValues([[upgradedHash, ITERASI_KATA_LALUAN]]);
  }
  return ciptaSesi_(email, rememberMe);
}

function semakSesi_(tokenValue) {
  const token = String(tokenValue || '');
  if (!token || token.length > 256) throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  const sh = getSesiLogMasukSheet_();
  const last = sh.getLastRow();
  if (last < 2) throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  const hash = hashSesi_(token);
  const match = sh.getRange(2, 1, last - 1, 1).createTextFinder(hash).matchEntireCell(true).findNext();
  if (!match) throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  const row = match.getRow();
  const values = sh.getRange(row, 2, 1, 2).getValues()[0];
  const email = String(values[0] || '').trim().toLowerCase();
  if (Date.parse(values[1]) <= Date.now()) {
    sh.deleteRow(row);
    throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
  }
  return email;
}

function tamatkanSesi_(tokenValue) {
  const sh = getSesiLogMasukSheet_();
  const last = sh.getLastRow();
  if (last < 2) return;
  const match = sh.getRange(2, 1, last - 1, 1).createTextFinder(hashSesi_(tokenValue)).matchEntireCell(true).findNext();
  if (match) sh.deleteRow(match.getRow());
}

function getSS_() {
  let ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) {}
  if (!ss) {
    const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    if (id) ss = SpreadsheetApp.openById(id);
  }
  if (!ss) {
    throw new Error('Skrip tidak terikat dengan Sheet. Buka Sheet > Extensions > Apps Script, atau tetapkan Script property SHEET_ID.');
  }
  return ss;
}

function ensureSheet_(name, headers) {
  const ss = getSS_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e8eefc');
    sh.setFrozenRows(1);
  }
  return sh;
}

function getRekodSheet_() {
  const existed = !!getSS_().getSheetByName(SHEET_REKOD);
  const sh = ensureSheet_(SHEET_REKOD, HEADERS);
  if (!existed) {
    // Tarikh, Sesi, Kelas dan Masa sebagai teks supaya tidak ditukar format oleh Sheets
    sh.getRange('A:C').setNumberFormat('@');
    sh.getRange('G:G').setNumberFormat('@');
  } else if (sh.getLastColumn() < HEADERS.length) {
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }
  return sh;
}

function getLogSheet_() {
  const existed = !!getSS_().getSheetByName(SHEET_LOG);
  const sh = ensureSheet_(SHEET_LOG, LOG_HEADERS);
  if (!existed) {
    sh.getRange('A:A').setNumberFormat('@');
    sh.getRange('C:C').setNumberFormat('@');
  }
  return sh;
}

function getSenaraiSheet_() {
  const headers = ['Nama', 'Kelas', 'ID Murid', 'Templat Wajah'];
  const sh = ensureSheet_(SHEET_SENARAI, headers);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  return sh;
}

function tarikhSah_(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const p = text.split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

function tarikhObj_(iso) {
  const p = String(iso).split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}

function getTetapanSheet_() {
  const sh = ensureSheet_(SHEET_TETAPAN, ['Sesi', 'Tarikh']);
  const last = sh.getLastRow();
  const rows = last > 1 ? sh.getRange(2, 1, last - 1, 2).getValues() : [];
  const dates = {};
  rows.forEach(function (row) {
    const n = Number(String(row[0]).replace(/^Sesi\s*/i, ''));
    if (Number.isInteger(n) && n >= 1 && n <= 12) {
      const date = row[1] instanceof Date
        ? Utilities.formatDate(row[1], Session.getScriptTimeZone(), 'yyyy-MM-dd')
        : String(row[1] || '').trim();
      dates[n] = tarikhSah_(date) ? date : '';
    }
  });
  const canonical = Array.from({ length: 12 }, function (_, i) {
    const date = dates[i + 1] || '';
    return ['Sesi ' + (i + 1), date ? tarikhObj_(date) : ''];
  });
  sh.getRange(2, 1, 12, 1).setNumberFormat('@');
  const dateRange = sh.getRange(2, 2, 12, 1);
  dateRange.setNumberFormat('dd/MM/yyyy');
  dateRange.setDataValidation(
    SpreadsheetApp.newDataValidation()
      .requireDate()
      .setAllowInvalid(false)
      .setHelpText('Pilih tarikh perjumpaan daripada kalendar.')
      .build()
  );
  sh.getRange(2, 1, 12, 2).setValues(canonical);
  return sh;
}

function bacaTetapan_() {
  const sh = getTetapanSheet_();
  return sh.getRange(2, 1, 12, 2).getValues().map(function (row, i) {
    const date = row[1] instanceof Date
      ? Utilities.formatDate(row[1], Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : String(row[1] || '').trim();
    return { sesi: i + 1, tarikh: tarikhSah_(date) ? date : '' };
  });
}

function colLetter_(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function nowStr_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

/* ---------------- Sediakan tab (jalankan sekali) ---------------- */
function sediakan() {
  getRekodSheet_();
  getLogSheet_();
  getSenaraiSheet_();
  getTetapanSheet_();
  getAkaunSheet_();
  getSesiLogMasukSheet_();
  binaSemuaJadual();
  try { getSS_().toast('Tab Kehadiran, Jadual, Log, Senarai, Tetapan dan Akaun sedia.', 'Kelab al-Quran', 5); } catch (e) {}
}

function binaSemuaJadual() {
  const sh = getRekodSheet_();
  const last = sh.getLastRow();
  const kelasSet = {};
  if (last > 1) {
    sh.getRange(2, 3, last - 1, 1).getValues().forEach(function (r) { kelasSet[String(r[0])] = true; });
  }
  const senarai = Object.keys(kelasSet);
  if (!senarai.length) {
    // Belum ada data: sediakan tab Jadual kosong dengan panduan
    const ss = getSS_();
    let j = ss.getSheetByName(PREFIX_JADUAL);
    if (!j) {
      j = ss.insertSheet(PREFIX_JADUAL);
      j.getRange(1, 1).setValue('Jadual kehadiran akan muncul di sini selepas anda menghantar kehadiran pertama dari aplikasi.');
    }
    return;
  }
  senarai.forEach(binaJadual_);
}

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('Kelab al-Quran')
      .addItem('Sediakan tab', 'sediakan')
      .addItem('Bina semula Jadual', 'binaSemuaJadual')
      .addItem('Tambah akaun dibenarkan', 'showAdminAccountDialog')
      .addToUi();
  } catch (e) {}
}

/* ---------------- Jadual (murid x tarikh) ---------------- */
function namaJadual_(kelas) {
  const k = String(kelas || '').replace(/[\[\]\*\?:\/\\]/g, ' ').trim().slice(0, 60);
  return k ? PREFIX_JADUAL + ' ' + k : PREFIX_JADUAL;
}

function labelTarikh_(iso) {
  const p = iso.split('-');
  const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return HARI[d.getDay()] + ' ' + p[2] + '/' + p[1];
}

function binaJadual_(kelas) {
  kelas = String(kelas || '');
  const sumber = getRekodSheet_();
  const last = sumber.getLastRow();
  if (last < 2) return;
  const data = sumber
    .getRange(2, 1, last - 1, HEADERS.length)
    .getValues()
    .filter(function (r) { return String(r[2]) === kelas && r[0] !== ''; });
  if (!data.length) return;

  const kolMap = {};
  const kols = [];
  const bil = {};
  const nama = [];
  const sel = {};

  data.forEach(function (r) {
    const t = String(r[0]);
    const s = String(r[1]);
    const k = t + '|' + s;
    if (!kolMap[k]) { kolMap[k] = true; kols.push({ t: t, s: s, k: k }); }
    const n = String(r[4]);
    const b = Number(r[3]) || 9999;
    if (!(n in bil)) { bil[n] = b; nama.push(n); } else if (b < bil[n]) { bil[n] = b; }
    sel[n + '\u0001' + k] = String(r[5]) === 'Hadir' ? HADIR : TIDAK;
  });

  kols.sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : a.s < b.s ? -1 : a.s > b.s ? 1 : 0; });
  nama.sort(function (a, b) { return bil[a] - bil[b] || a.localeCompare(b); });

  const FIX = 4; // Bil, Nama, Hadir, %
  const N = nama.length;
  const lebar = FIX + kols.length;
  const awal = colLetter_(FIX + 1);

  const out = [];
  // Baris 1: tarikh, baris 2: sesi
  out.push(['Bil', 'Nama', 'Hadir', '%'].concat(kols.map(function (c) { return labelTarikh_(c.t); })));
  out.push(['', '', '', ''].concat(kols.map(function (c) { return c.s === '-' ? '' : c.s; })));

  const bg = [];
  nama.forEach(function (n, i) {
    const r = i + 3;
    const baris = [
      i + 1,
      n,
      '=COUNTIF(' + awal + r + ':' + r + ',"' + HADIR + '")',
      '=IFERROR(C' + r + '/(COUNTIF(' + awal + r + ':' + r + ',"' + HADIR + '")+COUNTIF(' + awal + r + ':' + r + ',"' + TIDAK + '")),"")'
    ];
    const warna = [];
    kols.forEach(function (c) {
      const v = sel[n + '\u0001' + c.k] || '';
      baris.push(v);
      warna.push(v === HADIR ? '#d9f2e3' : v === TIDAK ? '#fde2e2' : null);
    });
    out.push(baris);
    bg.push(warna);
  });

  const foot = ['', 'Jumlah hadir', '', ''];
  kols.forEach(function (c, i) {
    const L = colLetter_(FIX + 1 + i);
    foot.push('=COUNTIF(' + L + '3:' + L + (2 + N) + ',"' + HADIR + '")');
  });
  out.push(foot);

  const ss = getSS_();
  const nm = namaJadual_(kelas);
  let sh = ss.getSheetByName(nm);
  if (!sh) sh = ss.insertSheet(nm);
  sh.clear();

  sh.getRange(1, 1, 2, lebar).setNumberFormat('@');
  sh.getRange(1, 1, out.length, lebar).setValues(out);

  sh.getRange(1, 1, 2, lebar).setFontWeight('bold').setBackground('#e8eefc').setHorizontalAlignment('center');
  sh.getRange(1, 2, 2, 1).setHorizontalAlignment('left');
  sh.getRange(out.length, 1, 1, lebar).setFontWeight('bold').setBackground('#f1f3f4');
  sh.getRange(3, 4, N, 1).setNumberFormat('0%');
  sh.getRange(3, 3, N, 2).setHorizontalAlignment('center');
  if (kols.length) {
    const dt = sh.getRange(3, FIX + 1, N, kols.length);
    dt.setHorizontalAlignment('center').setBackgrounds(bg);
    sh.getRange(out.length, FIX + 1, 1, kols.length).setHorizontalAlignment('center');
  }
  sh.setFrozenRows(2);
  sh.setFrozenColumns(2);
  sh.setColumnWidth(1, 40);
  sh.setColumnWidth(2, 240);
  sh.setColumnWidth(3, 55);
  sh.setColumnWidth(4, 55);
  if (kols.length) sh.setColumnWidths(FIX + 1, kols.length, 78);

  // Buang tab "Jadual" panduan (kosong) yang dicipta oleh sediakan() sebelum ada data
  if (nm !== PREFIX_JADUAL) {
    const ph = ss.getSheetByName(PREFIX_JADUAL);
    if (ph && ph.getLastRow() <= 1 && String(ph.getRange(1, 1).getValue()).indexOf('akan muncul') > -1) {
      ss.deleteSheet(ph);
    }
  }
}

/* ---------------- Terima kehadiran ---------------- */
function doPost(e) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const contents = String(e && e.postData && e.postData.contents || '');
    if (!contents || contents.length > 100000) throw new Error('Permintaan tidak sah.');
    const d = JSON.parse(contents);

    if (d.action === 'register') {
      lock.waitLock(20000);
      locked = true;
      return jsonOut_(daftarAkaun_(d.email, d.password));
    }

    if (d.action === 'login') {
      lock.waitLock(20000);
      locked = true;
      return jsonOut_(logMasuk_(d.email, d.password, d.rememberMe === true));
    }

    if (d.action === 'padam-semua-akaun') {
      lock.waitLock(20000);
      locked = true;
      const email = semakSesi_(d.sessionToken);
      if (!adminDibenarkan_(email)) throw new Error('Hanya pentadbir boleh padam semua akaun.');
      return jsonOut_({ ok: true, message: padamSemuaAkaun_() });
    }

    const email = semakSesi_(d.sessionToken);
    if (d.action === 'auth-check') return jsonOut_({ ok: true, email: email });

    if (!['logout', 'murid', 'wajah', 'tetapan', 'rekod', 'kehadiran'].includes(d.action)) throw new Error('Aksi tidak dikenali.');
    const readOnly = d.action === 'rekod'
      || (d.action === 'murid' && !Array.isArray(d.murid))
      || (d.action === 'tetapan' && !Array.isArray(d.sesi));
    if (!readOnly) {
      lock.waitLock(20000);
      locked = true;
      semakSesi_(d.sessionToken);
    }
    if (d.action === 'logout') {
      tamatkanSesi_(d.sessionToken);
      return jsonOut_({ ok: true });
    }

    const requestId = String(d.requestId || '').slice(0, 80);
    if (requestId) {
      const cache = CacheService.getScriptCache();
      if (cache.get('req:' + requestId)) return jsonOut_({ ok: true, ditulis: 0, baharu: 0, dikemas: 0, perubahan: 0, duplikasi: true });
    }

    if (d.action === 'murid') {
      const sh = getSenaraiSheet_();
      if (Array.isArray(d.murid)) {
        if (d.murid.length > 5000) throw new Error('Senarai murid terlalu besar');
        const last = sh.getLastRow();
        const lama = last > 1 ? sh.getRange(2, 1, last - 1, 3).getValues() : [];
        const petaMurid = {};
        lama.forEach(function (row, i) {
          const key = String(row[0] || '').trim().toLocaleLowerCase() + '\u0001' + String(row[1] || '').trim().toLocaleLowerCase();
          if (key !== '\u0001') petaMurid[key] = i;
        });
        const baharu = [];
        let ditambah = 0;
        d.murid.forEach(function (murid) {
          if (!murid || typeof murid.nama !== 'string' || !murid.nama.trim()) throw new Error('Nama murid tidak sah');
          const nama = murid.nama.trim();
          const kelas = String(murid.kelas || '').trim();
          const id = String(murid.id || nama).trim();
          if (nama.length > 200 || kelas.length > 60 || id.length > 80) throw new Error('Maklumat murid terlalu panjang');
          const key = nama.toLocaleLowerCase() + '\u0001' + kelas.toLocaleLowerCase();
          const row = [selamatSheet_(nama), selamatSheet_(kelas), selamatSheet_(id)];
          if (key in petaMurid) {
            sh.getRange(petaMurid[key] + 2, 1, 1, 3).setValues([row]);
          } else {
            baharu.push(row);
            ditambah++;
          }
        });
        if (baharu.length) sh.getRange(sh.getLastRow() + 1, 1, baharu.length, 3).setValues(baharu);
        return jsonOut_({ ok: true, ditambah: ditambah, dikemas: d.murid.length - ditambah });
      }
      const last = sh.getLastRow();
        const murid = last < 2 ? [] : sh.getRange(2, 1, last - 1, 4).getValues()
        .filter(function (r) { return r[0]; })
          .map(function (r) {
            let wajah = [];
            try { wajah = JSON.parse(String(r[3] || '[]')); } catch (e) {}
            return { nama: String(r[0]), kelas: String(r[1] || ''), id: String(r[2] || ''), wajah: Array.isArray(wajah) ? wajah : [] };
          });
      return jsonOut_({ ok: true, murid: murid });
    }

    if (d.action === 'wajah') {
      const id = String(d.id || '').trim();
      if (!id || id.length > 80) throw new Error('ID murid tidak sah.');
      const sh = getSenaraiSheet_();
      const last = sh.getLastRow();
      if (last < 2) throw new Error('Murid belum disimpan dalam tab Senarai.');
      const rows = sh.getRange(2, 1, last - 1, 3).getDisplayValues();
      const index = rows.findIndex(function (row) { return String(row[2] || '').trim() === id; });
      if (index < 0) throw new Error('Murid tidak ditemui dalam tab Senarai. Simpan senarai murid dahulu.');
      if (d.mode === 'delete') {
        sh.getRange(index + 2, 4).clearContent();
        return jsonOut_({ ok: true });
      }
      if (d.mode !== 'save' || !Array.isArray(d.wajah) || d.wajah.length < 3 || d.wajah.length > 8) throw new Error('Sediakan antara 3 hingga 8 sampel wajah.');
      d.wajah.forEach(function (sample) {
        if (!Array.isArray(sample) || sample.length !== 128 || sample.some(function (value) { return typeof value !== 'number' || !isFinite(value) || value < -1 || value > 1; })) {
          throw new Error('Format sampel wajah tidak sah.');
        }
      });
      const encoded = JSON.stringify(d.wajah);
      if (encoded.length > 50000) throw new Error('Templat wajah terlalu besar.');
      sh.getRange(index + 2, 4).setNumberFormat('@').setValue(encoded);
      return jsonOut_({ ok: true, sampel: d.wajah.length });
    }

    if (d.action === 'tetapan') {
      if (!Array.isArray(d.sesi)) return jsonOut_({ ok: true, sesi: bacaTetapan_() });
      if (!Array.isArray(d.sesi) || d.sesi.length !== 12) throw new Error('Tetapan mesti mengandungi 12 sesi');
      const rows = d.sesi.map(function (item, i) {
        const n = Number(item && item.sesi);
        const date = String(item && item.tarikh || '').trim();
        if (n !== i + 1 || (date && !tarikhSah_(date))) throw new Error('Tetapan sesi atau tarikh tidak sah');
        return ['Sesi ' + (i + 1), date ? tarikhObj_(date) : ''];
      });
      const sh = getTetapanSheet_();
      sh.getRange(2, 1, 12, 2).setValues(rows);
      return jsonOut_({ ok: true, sesi: bacaTetapan_() });
    }

    if (d.action === 'rekod') {
      const sh = getRekodSheet_();
      const last = sh.getLastRow();
      const rekod = last < 2 ? [] : sh.getRange(2, 1, last - 1, HEADERS.length).getValues()
        .filter(function (row) { return row[0] && row[1] && row[4]; })
        .map(function (row) {
          return {
            tarikh: String(row[0] || ''), sesi: String(row[1] || ''), kelas: String(row[2] || ''),
            bil: Number(row[3]) || 0, nama: String(row[4] || ''), status: String(row[5] || ''),
            masa: String(row[6] || ''), kaedah: String(row[7] || ''), id: String(row[9] || '')
          };
        });
      return jsonOut_({ ok: true, rekod: rekod });
    }

    const tarikh = String(d.tarikh || '');
    const sesi = String(d.sesi || '');
    const rekod = d.rekod || [];
    if (!tarikhSah_(tarikh)) throw new Error('Tarikh tidak sah');
    if (!/^Sesi (?:[1-9]|1[0-2])$/.test(sesi)) throw new Error('Sesi tidak sah');
    if (sesi.length > 60) throw new Error('Sesi terlalu panjang');
    if (!Array.isArray(rekod) || rekod.length > 5000) throw new Error('Senarai rekod tidak sah');

    const sh = getRekodSheet_();
    const last = sh.getLastRow();
    const data = last > 1 ? sh.getRange(2, 1, last - 1, HEADERS.length).getValues() : [];

    const peta = {};
    data.forEach(function (r, i) {
      const sessionKey = String(r[1]);
      const classKey = String(r[2]);
      peta[JSON.stringify([sessionKey, classKey, String(r[9] || r[4])])] = i;
      peta[JSON.stringify([sessionKey, classKey, String(r[4])])] = i;
    });

    const sekarang = nowStr_();
    const baru = [];
    const logBaris = [];
    let kemas = 0;
    let hadir = 0;

    rekod.forEach(function (r) {
      if (!r || !['Hadir', 'Tidak Hadir'].includes(r.status) || typeof r.nama !== 'string' || !r.nama.trim()) throw new Error('Rekod murid tidak sah');
      if (String(r.nama).length > 200 || String(r.kelas || '').length > 60 || String(r.kaedah || '').length > 30) throw new Error('Data rekod terlalu panjang');
      const kelas = String(r.kelas || d.kelas || '').trim();
      const muridId = String(r.id || r.nama.trim()).slice(0, 80);
      if (r.status === 'Hadir') hadir++;
      const bil = Number(r.bil);
      if (!Number.isInteger(bil) || bil < 1 || bil > 5000) throw new Error('Nombor murid tidak sah');
      const baris = [tarikh, selamatSheet_(sesi), selamatSheet_(kelas), bil, selamatSheet_(r.nama.trim()), r.status, selamatSheet_(r.masa), selamatSheet_(r.kaedah), sekarang, selamatSheet_(muridId)];
      const kunci = JSON.stringify([sesi, kelas, muridId]);
      const kunciLama = JSON.stringify([sesi, kelas, String(r.nama.trim())]);
      if (kunci in peta || kunciLama in peta) {
        const idx = (kunci in peta) ? peta[kunci] : peta[kunciLama];
        const lama = String(data[idx][5]);
        sh.getRange(idx + 2, 1, 1, HEADERS.length).setValues([baris]);
        kemas++;
        if (lama !== r.status) {
          logBaris.push([sekarang, 'Perubahan', selamatSheet_(tarikh), selamatSheet_(sesi), selamatSheet_(kelas), selamatSheet_(r.nama.trim()), selamatSheet_(lama), r.status, selamatSheet_(r.kaedah), '']);
        }
      } else {
        baru.push(baris);
        if (r.status === 'Hadir') {
          logBaris.push([sekarang, 'Perubahan', selamatSheet_(tarikh), selamatSheet_(sesi), selamatSheet_(kelas), selamatSheet_(r.nama.trim()), '-', r.status, selamatSheet_(r.kaedah), '']);
        }
      }
    });

    if (baru.length) {
      sh.getRange(sh.getLastRow() + 1, 1, baru.length, HEADERS.length).setValues(baru);
    }

    // Ringkasan hantaran + perubahan dalam Log (tambah sahaja)
    const ringkas = [
      sekarang, 'Hantaran', tarikh, sesi, '', '', '', '', '',
      rekod.length + ' murid, ' + hadir + ' hadir, ' + logBaris.length + ' perubahan'
    ];
    const log = getLogSheet_();
    const semua = [ringkas].concat(logBaris);
    log.getRange(log.getLastRow() + 1, 1, semua.length, LOG_HEADERS.length).setValues(semua);

    const kelasSet = {};
    rekod.forEach(function (r) { if (r.kelas) kelasSet[String(r.kelas)] = true; });
    Object.keys(kelasSet).forEach(binaJadual_);

    if (requestId) CacheService.getScriptCache().put('req:' + requestId, '1', 21600);
    return jsonOut_({
      ok: true,
      ditulis: kemas + baru.length,
      baharu: baru.length,
      dikemas: kemas,
      perubahan: logBaris.length
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err.message || err) });
  } finally {
    if (locked) try { lock.releaseLock(); } catch (x) {}
  }
}

/* ---------------- Baca (semakan & senarai murid) ---------------- */
function doGet(e) {
  return jsonOut_({ ok: false, error: 'Gunakan aplikasi dan log masuk untuk mengakses data.' });
}
