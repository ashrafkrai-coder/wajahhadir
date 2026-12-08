import { escapeHtml, normalizeSessions, uniqueNames } from './app-core.js';
import { initFaceAttendance } from './face.js';

const $ = (id) => document.getElementById(id);
const STORAGE = { settings: 'hw.settings', students: 'hw.students', data: 'hw.localData', outbox: 'hw.outbox', syncMeta: 'hw.syncMeta' };
const DEFAULTS = {
  scriptUrl: 'https://script.google.com/macros/s/AKfycbyVrq1wK7V2npFU1zhYK6J4oXzzGiN9ZWHi36DZwBQLee4tUXGb8kE9CZpqjZB3mSN74w/exec'
};
const PREVIOUS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyE0KJ2Wkp3iDpT7kJ4cztabUUc125GntD90N7u2SuPWsQJBtyue3CUdhGdlXkhx34K1g/exec';

// Penambahbaikan 1: Kunci keadaan untuk mengelakkan pertindihan permintaan rangkaian (Race Condition)
let isSyncing = false;
let isSaving = false;
let hasCompletedInitialSync = false;

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error('[Storage] Gagal menyimpan:', error);
    showToast('Ruang storan peranti penuh atau tidak dibenarkan.', 'error');
    return false;
  }
}

let settings = { ...DEFAULTS, ...load(STORAGE.settings, {}) };
// Bersihkan token lama jika tersalah simpan di settings
if (Object.hasOwn(settings, 'token')) {
  delete settings.token;
  store(STORAGE.settings, settings);
}
if (!settings.scriptUrl || settings.scriptUrl === PREVIOUS_SCRIPT_URL) {
  settings.scriptUrl = DEFAULTS.scriptUrl;
}

function makeId() {
  // Penambahbaikan 2: Gunakan UUID pelayar jika tersedia, lebih unik dan selamat
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return `murid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function loadStudentCache() {
  const cached = load(STORAGE.students, []);
  if (!Array.isArray(cached)) return [];
  return cached
    .filter((student) => student && typeof student.nama === 'string' && student.nama.trim())
    .map((student) => ({
      id: String(student.id || makeId()),
      nama: student.nama.trim(),
      kelas: String(student.kelas || '').trim(),
      // NOTA: 'wajah' sengaja tidak dimuat dari cache untuk privasi & jimat ruang localStorage.
      // Ia akan dimuat semula dari Google Sheets semasa sync.
      wajah: [] 
    }));
}

const localData = load(STORAGE.data, {});
let students = loadStudentCache();
let attendance = localData && typeof localData.attendance === 'object' ? localData.attendance : {};
let sessions = normalizeSessions(localData && localData.sessions);
let selectedSession = 0;
let attendanceClass = '';
let attendanceQuery = '';
let studentClass = '';
let dashboardSessionQuery = '';
let toastTimer = 0;
let pendingSyncTimer = 0;

function persistLocalData() {
  if (store(STORAGE.data, { attendance, sessions, savedAt: new Date().toISOString() })) markLocalSave();
  renderLocalSyncStatus();
}

function markLocalSave() {
  store(STORAGE.syncMeta, { savedAt: new Date().toISOString() });
}

function renderLocalSyncStatus() {
  const queued = pendingOperations().length;
  const savedAt = load(STORAGE.syncMeta, {}).savedAt;
  const time = savedAt ? new Date(savedAt).toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit' }) : '';
  const message = !navigator.onLine
    ? `Luar talian · ${queued ? `${queued} perubahan menunggu sync` : 'perubahan baharu akan disimpan pada peranti'}`
    : queued ? `Menyegerakkan ${queued} perubahan…` : `Disegerakkan · ${time ? `simpanan peranti ${time}` : 'tiada perubahan menunggu'}`;
  ['localSyncStatus', 'attendanceSyncStatus'].forEach((id) => {
    const target = $(id);
    if (!target) return;
    target.textContent = message;
    target.classList.toggle('has-pending', queued > 0);
    target.classList.toggle('is-offline', !navigator.onLine);
  });
  ['syncRetryBtn', 'attendanceSyncRetryBtn'].forEach((id) => {
    const button = $(id);
    if (button) button.hidden = !queued || !navigator.onLine || isSyncing;
  });
}

function pendingOperations() {
  const queue = load(STORAGE.outbox, []);
  return Array.isArray(queue) ? queue : [];
}

function queueOperation(action, payload, key) {
  const queue = pendingOperations();
  const operation = { id: makeId(), action, key, payload, queuedAt: Date.now() };
  const index = key ? queue.findIndex((item) => item.key === key) : -1;
  if (index >= 0) queue[index] = operation;
  else queue.push(operation);
  if (!store(STORAGE.outbox, queue)) return false;
  markLocalSave();
  setSheetStatus(`${queue.length} perubahan disimpan pada peranti dan menunggu sync.`, '');
  renderLocalSyncStatus();
  if (navigator.onLine) schedulePendingSync();
  return true;
}

function schedulePendingSync() {
  window.clearTimeout(pendingSyncTimer);
  pendingSyncTimer = window.setTimeout(() => flushPendingOperations(), 700);
}

async function flushPendingOperations() {
  if (isSyncing || isSaving || !navigator.onLine) return false;
  isSyncing = true;
  try {
    while (navigator.onLine) {
      const queue = pendingOperations();
      if (!queue.length) break;
      const operation = queue[0];
      await sheetRequest(operation.action, { ...operation.payload, requestId: operation.id });
      const latestQueue = pendingOperations();
      const completedIndex = latestQueue.findIndex((item) => item.id === operation.id);
      if (completedIndex >= 0) {
        latestQueue.splice(completedIndex, 1);
        store(STORAGE.outbox, latestQueue);
        renderLocalSyncStatus();
      }
    }
    if (!pendingOperations().length) setSheetStatus('Semua perubahan setempat telah disegerakkan.', 'success');
    return true;
  } catch (error) {
    setSheetStatus(`Belum dapat sync. Perubahan kekal tersimpan pada peranti: ${error.message}`, 'error');
    return false;
  } finally {
    isSyncing = false;
    renderLocalSyncStatus();
  }
}

function sessionName(index) {
  return `Sesi ${index + 1}`;
}

function normalizeSessionName(value) {
  const match = String(value || '').trim().match(/^sesi\s*(\d{1,2})$/i);
  return match && Number(match[1]) >= 1 && Number(match[1]) <= 12
    ? `Sesi ${Number(match[1])}`
    : '';
}

function showToast(message, type = '') {
  const toast = $('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.className = `toast ${type}`;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3500);
}

function setSheetStatus(message, type = '') {
  const status = $('sheetStatus');
  if (!status) return;
  status.textContent = message;
  status.className = `sync-inline ${type}`.trim();
  status.classList.toggle('is-syncing', type !== 'error' && /menyegerakkan|menyambung/i.test(message));
  
  const badge = $('sheetBadge');
  if (badge) {
    badge.textContent = type === 'success' ? 'Disambungkan' : type === 'error' ? 'Perlu semakan' : 'Belum disahkan';
    badge.classList.toggle('connected', type === 'success');
  }
  renderLocalSyncStatus();
}

function getEndpoint() {
  const value = String(settings.scriptUrl || '').trim();
  if (!value) throw new Error('Masukkan URL Web App di Tetapan dahulu.');
  const endpoint = new URL(value);
  endpoint.pathname = endpoint.pathname.replace(/\/dev\/?$/, '/exec');
  return endpoint;
}

async function sheetRequest(action, payload) {
  if (!navigator.onLine) throw new Error('Tiada sambungan internet.');
  
  const endpoint = getEndpoint();
  const sessionToken = await window.appAuth.getSessionToken();
  
  const response = await fetch(endpoint.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...(payload || {}), action, sessionToken })
  });
  
  // Penambahbaikan 3: Semak status HTTP sebelum parse JSON
  if (!response.ok) {
    throw new Error(`Ralat pelayan (${response.status}). Sila cuba lagi.`);
  }

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Respons Google Sheets tidak dapat dibaca. Semak URL Web App.');
  }
  
  if (!data.ok) {
    if (/sesi log masuk tamat|sesi log masuk tidak sah/i.test(data.error || '')) {
      window.appAuth.expire();
    }
    throw new Error(data.error || 'Google Sheets menolak permintaan.');
  }
  return data;
}

function classes() {
  return [...new Set(students.map((student) => student.kelas).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ms'));
}

function refreshClassOptions() {
  const options = classes();
  const classOptions = options.map((name) => `<option value="${escapeHtml(name)}"></option>`).join('');
  $('studentClassOptions').innerHTML = classOptions;
  
  const selectOptions = '<option value="">Semua kelas</option>' + options
    .map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    
  $('attendanceClassFilter').innerHTML = selectOptions;
  $('studentClassFilter').innerHTML = selectOptions;
  
  // Kekalkan pilihan tapisan jika ia masih wujud dalam senarai kelas baharu
  attendanceClass = options.includes(attendanceClass) ? attendanceClass : '';
  studentClass = options.includes(studentClass) ? studentClass : '';
  
  $('attendanceClassFilter').value = attendanceClass;
  $('studentClassFilter').value = studentClass;
}

function currentSessionRecords(index = selectedSession) {
  const key = sessionName(index);
  if (!attendance[key] || typeof attendance[key] !== 'object' || Array.isArray(attendance[key])) {
    attendance[key] = {};
  }
  return attendance[key];
}

function filteredAttendanceStudents() {
  const query = attendanceQuery.trim().toLocaleLowerCase();
  return students.filter((student) =>
    (!attendanceClass || student.kelas === attendanceClass)
    && (!query || student.nama.toLocaleLowerCase().includes(query))
  );
}

function initials(name) {
  const words = name.trim().split(/\s+/);
  return `${(words[0] || '?')[0]}${(words[1] || '')[0] || ''}`.toLocaleUpperCase();
}

function formatDate(value) {
  if (!value) return 'Tarikh belum ditetapkan';
  // Penambahbaikan 4: Pengendalian tarikh yang lebih selamat mengelakkan anjakan zon masa
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return 'Format tarikh tidak sah';
  
  return new Intl.DateTimeFormat('ms-MY', { day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(year, month - 1, day));
}

function renderSessionSelector() {
  $('attendanceSession').innerHTML = sessions.map((session, index) =>
    `<option value="${index}">${sessionName(index)}${session.tarikh ? ` · ${formatDate(session.tarikh)}` : ''}</option>`
  ).join('');
  $('attendanceSession').value = String(selectedSession);
}

function renderSessionDates() {
  $('sessionDates').innerHTML = sessions.map((session, index) => `
    <div class="date-item">
      <label for="session-date-${index}">Sesi ${index + 1}</label>
      <input id="session-date-${index}" data-session-date="${index}" type="date" value="${escapeHtml(session.tarikh || '')}" aria-label="Tarikh Sesi ${index + 1}" />
    </div>`).join('');
}

function renderAttendance() {
  const records = currentSessionRecords();
  const visible = filteredAttendanceStudents();
  const list = $('attendanceList');
  
  list.innerHTML = visible.map((student) => {
    const status = records[student.id]?.status;
    return `<article class="student-row">
      <span class="student-avatar" aria-hidden="true">${escapeHtml(initials(student.nama))}</span>
      <span class="student-info"><strong>${escapeHtml(student.nama)}</strong><small>${escapeHtml(student.kelas || 'Kelas belum ditetapkan')}</small></span>
      <span class="status-actions">
        <button class="status-button present" type="button" data-status="Hadir" data-id="${escapeHtml(student.id)}" aria-pressed="${status === 'Hadir'}">Hadir</button>
        <button class="status-button absent" type="button" data-status="Tidak Hadir" data-id="${escapeHtml(student.id)}" aria-pressed="${status === 'Tidak Hadir'}">Tidak hadir</button>
      </span>
    </article>`;
  }).join('');
  
  $('attendanceEmpty').hidden = visible.length > 0;

  const recorded = visible.filter((student) => records[student.id] && ['Hadir', 'Tidak Hadir'].includes(records[student.id].status)).length;
  const complete = visible.length > 0 && recorded === visible.length;
  const present = visible.filter((student) => records[student.id]?.status === 'Hadir').length;
  const absent = visible.filter((student) => records[student.id]?.status === 'Tidak Hadir').length;
  const dateIsSet = Boolean(sessions[selectedSession].tarikh);
  
  $('attendanceProgress').textContent = `${recorded} / ${visible.length}`;
  $('attendancePresentCount').textContent = String(present);
  $('attendanceAbsentCount').textContent = String(absent);
  $('attendanceUnmarkedCount').textContent = String(visible.length - recorded);
  $('attendanceProgressBar').style.width = `${visible.length ? Math.round((recorded / visible.length) * 100) : 0}%`;
  
  const saveBtn = $('saveAttendanceBtn');
  saveBtn.disabled = !complete || !dateIsSet || isSaving;
  
  $('saveHint').textContent = !dateIsSet
    ? 'Tetapkan tarikh perjumpaan dalam Tetapan dahulu.'
    : complete
      ? `Sedia untuk simpan: ${sessionName(selectedSession)} · ${formatDate(sessions[selectedSession].tarikh)}`
      : 'Tandakan semua murid dalam tapisan sebelum menyimpan.';
      
  $('markAllPresentBtn').disabled = visible.length === 0;
}

function sessionSummary(index) {
  const value = attendance[sessionName(index)];
  const records = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const currentIds = new Set(students.map((student) => student.id));
  
  const present = Object.entries(records).filter(([id, record]) => currentIds.has(id) && record.status === 'Hadir').length;
  const absent = Object.entries(records).filter(([id, record]) => currentIds.has(id) && record.status === 'Tidak Hadir').length;
  const recorded = present + absent;
  const total = students.length;
  const percent = recorded ? Math.round((present / recorded) * 100) : 0;
  
  return { present, absent, recorded, total, percent };
}

function renderDashboard() {
  const dated = sessions.filter((session) => session.tarikh).length;
  let allPresent = 0;
  let allRecorded = 0;
  
  const sessionRows = sessions.map((session, index) => {
    const summary = sessionSummary(index);
    allPresent += summary.present;
    allRecorded += summary.recorded;
    
    const progress = summary.total ? Math.round((summary.recorded / summary.total) * 100) : 0;
    const detail = summary.recorded
      ? `${summary.present} hadir · ${summary.absent} tidak hadir · ${summary.total - summary.recorded} belum`
      : 'Belum ada rekod kehadiran';
    const isComplete = summary.total > 0 && summary.recorded >= summary.total;
    const statusLabel = isComplete ? 'Selesai' : summary.recorded ? 'Dalam proses' : 'Tiada Rekod';
    const statusClass = isComplete ? 'complete' : summary.recorded ? 'in-progress' : 'no-record';
    const dateLabel = session.tarikh ? formatDate(session.tarikh) : 'Tarikh belum ditetapkan';

    return `<article class="session-row ${session.tarikh ? 'has-date' : ''}">
      <span class="session-number">${String(index + 1).padStart(2, '0')}</span>
      <span class="session-info"><strong class="session-name">${sessionName(index)}</strong><small class="session-date">${escapeHtml(dateLabel)}</small><span class="session-detail">${escapeHtml(detail)}</span><span class="session-progress"><span style="width:${progress}%"></span></span></span>
      <span class="session-actions"><span class="session-status-pill ${statusClass}">${statusLabel}</span>${session.tarikh ? '' : `<button class="session-date-action" type="button" data-set-session-date="${index}">Tetapkan tarikh</button>`}</span>
    </article>`;
  });
  const visibleRows = sessionRows.filter((row) => !dashboardSessionQuery || row.toLocaleLowerCase().includes(dashboardSessionQuery));
  $('dashboardSessions').innerHTML = visibleRows.join('');
  
  $('metricStudents').textContent = String(students.length);
  $('metricDated').innerHTML = `${dated} <small>/ 12</small>`;
  $('metricRecorded').textContent = String(allRecorded);
  $('metricRate').textContent = allRecorded ? `${Math.round((allPresent / allRecorded) * 100)}%` : '—';
  $('dashboardEmpty').hidden = dashboardSessionQuery
    ? visibleRows.length > 0
    : students.length > 0 && dated > 0;
  $('dashboardEmpty').textContent = dashboardSessionQuery
    ? 'Tiada sesi atau tarikh yang sepadan dengan carian.'
    : 'Tambah murid dan tetapkan tarikh sesi untuk bermula.';
}

function setDashboardLoading(loading) {
  const skeleton = $('dashboardSkeleton');
  const metrics = $('dashboardMetrics');
  if (!skeleton || !metrics) return;
  skeleton.hidden = !loading;
  metrics.hidden = loading;
}

function renderStudents() {
  const filtered = studentClass ? students.filter((student) => student.kelas === studentClass) : students;
  $('studentCount').textContent = String(students.length);
  
  $('studentList').innerHTML = filtered.map((student) => {
    const hasFace = student.wajah?.length >= 3;
    return `<article class="student-row">
      <span class="student-avatar" aria-hidden="true">${escapeHtml(initials(student.nama))}</span>
      <span class="student-info">
        <strong>${escapeHtml(student.nama)}</strong>
        <small>${escapeHtml(student.kelas || 'Kelas belum ditetapkan')} · ${escapeHtml(hasFace ? `${student.wajah.length} sampel wajah` : 'Belum daftar wajah')}</small>
      </span>
      <span class="student-face-actions">
        <button class="text-button" type="button" data-face-action="enrol" data-id="${escapeHtml(student.id)}">${hasFace ? 'Daftar semula' : 'Daftar wajah'}</button>
        ${hasFace ? `<button class="text-button danger-text" type="button" data-face-action="delete" data-id="${escapeHtml(student.id)}">Padam</button>` : ''}
      </span>
    </article>`;
  }).join('');
  
  $('studentsEmpty').hidden = filtered.length > 0;
}

function renderAll() {
  refreshClassOptions();
  renderSessionSelector();
  renderSessionDates();
  renderAttendance();
  renderDashboard();
  renderStudents();
}

function cacheStudents() {
  try {
    // NOTA: 'wajah' sengaja dikecualikan untuk mengelakkan kuota localStorage (5MB) penuh 
    // dan sebagai langkah privasi tambahan. Data wajah hanya selamat di Google Sheets.
    const safeStudents = students.map(({ id, nama, kelas }) => ({ id, nama, kelas }));
    localStorage.setItem(STORAGE.students, JSON.stringify(safeStudents));
    markLocalSave();
    renderLocalSyncStatus();
  } catch (error) {
    console.warn('[Cache] Senarai murid tidak dapat disimpan pada peranti ini:', error);
  }
}

function normalizeRoster(data) {
  return (Array.isArray(data.murid) ? data.murid : [])
    .map((item) => typeof item === 'string'
      ? { nama: item.trim(), kelas: '' }
      : { nama: String(item.nama || '').trim(), kelas: String(item.kelas || '').trim(), id: String(item.id || ''), wajah: Array.isArray(item.wajah) ? item.wajah : [] })
    .filter((item) => item.nama);
}

function mergeRoster(rows) {
  let added = 0;
  rows.forEach((row) => {
    const existing = students.find((student) => row.id && student.id === row.id)
      || students.find((student) => student.nama.toLocaleLowerCase() === row.nama.toLocaleLowerCase()
        && student.kelas.toLocaleLowerCase() === row.kelas.toLocaleLowerCase());
        
    if (existing) {
      existing.kelas = row.kelas || existing.kelas;
      if (Array.isArray(row.wajah)) existing.wajah = row.wajah;
      
      // Jika ID bertukar, pindahkan rekod kehadiran lama ke ID baharu
      if (row.id && row.id !== existing.id) {
        Object.values(attendance).forEach((records) => {
          if (records && records[existing.id] && !records[row.id]) {
            records[row.id] = records[existing.id];
          }
          if (records && records[existing.id]) {
            delete records[existing.id];
          }
        });
        existing.id = row.id;
      }
    } else {
      students.push({ id: row.id || makeId(), nama: row.nama, kelas: row.kelas, wajah: Array.isArray(row.wajah) ? row.wajah : [] });
      added++;
    }
  });
  return added;
}

function mergeSheetAttendance(rows) {
  rows.forEach((row) => {
    const session = normalizeSessionName(row.sesi);
    if (!session || !['Hadir', 'Tidak Hadir'].includes(String(row.status))) return;
    
    const student = students.find((item) => item.id === String(row.id || ''))
      || students.find((item) => item.nama.toLocaleLowerCase() === String(row.nama || '').trim().toLocaleLowerCase()
        && (!row.kelas || item.kelas.toLocaleLowerCase() === String(row.kelas).trim().toLocaleLowerCase()))
      || students.find((item) => item.nama.toLocaleLowerCase() === String(row.nama || '').trim().toLocaleLowerCase());
      
    if (!student) return;
    
    attendance[session] = attendance[session] || {};
    attendance[session][student.id] = {
      status: String(row.status),
      masa: String(row.masa || ''),
      kaedah: String(row.kaedah || 'manual')
    };
  });
}

async function syncFromSheet(silent = false) {
  if (isSyncing) return; // Cegah pertindihan permintaan
  
  if (!navigator.onLine) {
    const queued = pendingOperations().length;
    setSheetStatus(queued
      ? `${queued} perubahan disimpan pada peranti dan akan dihantar apabila internet tersedia.`
      : 'Tiada internet. Data tersimpan pada peranti masih boleh digunakan.', 'error');
    return false;
  }

  if (pendingOperations().length) {
    const flushed = await flushPendingOperations();
    if (!flushed || pendingOperations().length) return false;
  }
  
  const showSkeleton = !hasCompletedInitialSync && students.length === 0 && Object.keys(attendance).length === 0;
  if (showSkeleton) setDashboardLoading(true);
  isSyncing = true;
  setSheetStatus('Menyegerakkan data Google Sheets…');
  
  try {
    const [settingsData, rosterData, attendanceData] = await Promise.all([
      sheetRequest('tetapan').catch(() => ({ sesi: [] })), // Fallback jika endpoint belum dikemas kini
      sheetRequest('murid').catch(() => ({ murid: [] })),
      sheetRequest('rekod').catch(() => ({ rekod: [] }))
    ]);
    
    if (!Array.isArray(settingsData.sesi) || settingsData.sesi.length !== 12) {
      throw new Error('Apps Script belum menyokong tetapan sesi. Kemaskini Code.gs dan deploy versi baharu.');
    }
    
    sessions = normalizeSessions(settingsData.sesi);
    mergeRoster(normalizeRoster(rosterData));
    cacheStudents();
    mergeSheetAttendance(attendanceData.rekod);
    persistLocalData();
    
    store(STORAGE.settings, settings);
    renderAll();
    
    const syncTime = new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit' });
    setSheetStatus(`Disegerakkan · ${syncTime}`, 'success');
    if (!silent) showToast('Data Google Sheets berjaya dimuat.', 'success');
    return true;
  } catch (error) {
    setSheetStatus(`Gagal menyegerakkan: ${error.message}`, 'error');
    if (!silent) showToast(`Gagal menyegerakkan: ${error.message}`, 'error');
    return false;
  } finally {
    hasCompletedInitialSync = true;
    setDashboardLoading(false);
    isSyncing = false;
    renderLocalSyncStatus();
  }
}

function addStudents() {
  const className = $('addStudentClass').value.trim();
  const names = uniqueNames(
    $('namesInput').value,
    students.filter((student) => student.kelas.toLocaleLowerCase() === className.toLocaleLowerCase()).map((student) => student.nama)
  );
  
  if (!names.length) {
    showToast('Masukkan nama murid baharu dahulu.', 'error');
    return;
  }
  
  names.forEach((nama) => students.push({ id: makeId(), nama, kelas: className }));
  $('namesInput').value = '';
  cacheStudents();
  queueOperation('murid', { murid: students.map(({ id, nama, kelas }) => ({ id, nama, kelas })) }, 'murid');
  renderAll();
  showToast(`${names.length} murid disimpan pada peranti dan akan disegerakkan.`, 'success');
}

async function saveStudentsToSheet() {
  if (!students.length) return showToast('Senarai murid masih kosong.', 'error');
  cacheStudents();
  queueOperation('murid', { murid: students.map(({ id, nama, kelas }) => ({ id, nama, kelas })) }, 'murid');
  showToast(navigator.onLine ? 'Senarai murid sedang disegerakkan.' : 'Senarai murid disimpan pada peranti dan akan disegerakkan apabila internet tersedia.', 'success');
}

async function loadStudentsFromSheet() {
  if (isSyncing) return;
  const button = $('btnLoadSheet');
  button.disabled = true;
  
  try {
    const result = await sheetRequest('murid');
    const rows = normalizeRoster(result);
    const added = mergeRoster(rows);
    cacheStudents();
    renderAll();
    showToast(rows.length ? `${rows.length} murid dimuat (${added} baharu).` : 'Tiada murid dalam tab Senarai.', 'success');
  } catch (error) {
    showToast(`Gagal memuat senarai: ${error.message}`, 'error');
  } finally {
    button.disabled = false;
  }
}

async function saveDatesToSheet() {
  persistLocalData();
  queueOperation('tetapan', { sesi: sessions }, 'tetapan');
  showToast(navigator.onLine ? 'Tarikh perjumpaan sedang disegerakkan.' : 'Tarikh disimpan pada peranti dan akan disegerakkan apabila internet tersedia.', 'success');
}

function queueAttendanceSync(sessionIndex = selectedSession) {
  const session = sessions[sessionIndex];
  if (!session || !session.tarikh) return false;
  const records = attendance[sessionName(sessionIndex)] || {};
  const marked = students.filter((student) => records[student.id] && records[student.id].status);
  if (!marked.length) return false;
  return queueOperation('kehadiran', {
    tarikh: session.tarikh,
    sesi: sessionName(sessionIndex),
    rekod: marked.map((student) => ({
      id: student.id,
      bil: students.indexOf(student) + 1,
      nama: student.nama,
      kelas: student.kelas,
      status: records[student.id].status,
      masa: records[student.id].masa || '',
      kaedah: records[student.id].kaedah || 'manual'
    }))
  }, 'kehadiran:' + sessionName(sessionIndex));
}

function setStudentStatus(studentId, status, redraw = true, sync = true) {
  const records = currentSessionRecords();
  const previous = records[studentId] || {};
  records[studentId] = {
    ...previous,
    status,
    masa: new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit', hour12: false }),
    kaedah: 'manual'
  };
  if (redraw || sync) persistLocalData();
  if (sync) queueAttendanceSync();
  if (redraw) {
    renderAttendance();
    renderDashboard();
  }
}

async function saveAttendanceToSheet() {
  const visible = filteredAttendanceStudents();
  const records = currentSessionRecords();
  if (!visible.length || visible.some((student) => !records[student.id] || !records[student.id].status)) {
    return showToast('Tandakan status setiap murid dalam tapisan dahulu.', 'error');
  }
  if (!sessions[selectedSession].tarikh) return showToast('Tetapkan tarikh sesi ini dahulu dalam Tetapan.', 'error');
  queueOperation('kehadiran', {
    tarikh: sessions[selectedSession].tarikh,
    sesi: sessionName(selectedSession),
    rekod: visible.map((student) => ({
      id: student.id, bil: students.indexOf(student) + 1, nama: student.nama, kelas: student.kelas,
      status: records[student.id].status, masa: records[student.id].masa || '', kaedah: records[student.id].kaedah || 'manual'
    }))
  }, 'kehadiran:' + sessionName(selectedSession));
  showToast(navigator.onLine ? 'Kehadiran disimpan dan sedang disegerakkan.' : 'Kehadiran disimpan pada peranti dan akan disegerakkan apabila internet tersedia.', 'success');
  renderDashboard();
}

function exportAttendanceCsv() {
  if (!students.length) return showToast('Tiada senarai murid untuk dieksport.', 'error');
  const rows = [['Nama murid', 'Kelas', 'Sesi', 'Tarikh', 'Status', 'Masa', 'Kaedah']];
  sessions.forEach((session, index) => {
    const records = attendance[sessionName(index)] || {};
    students.forEach((student) => {
      const record = records[student.id];
      if (!record?.status) return;
      rows.push([student.nama, student.kelas || '', sessionName(index), session.tarikh || '', record.status, record.masa || '', record.kaedah || 'manual']);
    });
  });
  const csv = rows.map((row) => row.map((value) => {
    let cell = String(value ?? '');
    if (/^[=+@\-\t\r]/.test(cell)) cell = `'${cell}`;
    return `"${cell.replaceAll('"', '""')}"`;
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `rekod-kehadiran-kkq-${new Date().toLocaleDateString('sv-SE')}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`${rows.length - 1} rekod dieksport dalam CSV.`, 'success');
}

async function saveStudentFace(studentId, wajah) {
  await sheetRequest('wajah', { mode: 'save', id: studentId, wajah });
  const student = students.find((item) => item.id === studentId);
  if (student) {
    student.wajah = wajah;
    // Amaran: Data wajah hanya disimpan di memori sementara. Muat semula halaman akan memadamnya jika belum disegerak.
  }
  renderStudents();
}

async function deleteStudentFace(studentId) {
  await sheetRequest('wajah', { mode: 'delete', id: studentId });
  const student = students.find((item) => item.id === studentId);
  if (student) student.wajah = [];
  renderStudents();
}

// Inisialisasi modul pengecaman wajah
initFaceAttendance({
  students: () => students,
  selectedStudent: (id) => students.find((student) => student.id === id),
  isPresent: (id) => currentSessionRecords()[id]?.status === 'Hadir',
  confirmPresent: (confirmedStudents) => {
    const records = currentSessionRecords();
    const now = new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit', hour12: false });
    const newlyPresent = confirmedStudents.filter((student) => records[student.id]?.status !== 'Hadir');
    newlyPresent.forEach((student) => {
      records[student.id] = { ...(records[student.id] || {}), status: 'Hadir', masa: now, kaedah: 'wajah' };
    });
    if (!newlyPresent.length) return showToast('Semua nama yang disahkan sudah ditandakan hadir.', 'success');
    persistLocalData();
    queueAttendanceSync();
    renderAttendance();
    renderDashboard();
    showToast(`${newlyPresent.length} murid disahkan hadir melalui imbasan.`, 'success');
  },
  saveFace: saveStudentFace,
  deleteFace: deleteStudentFace,
  notify: (message, type = 'success') => showToast(message, type)
});

// Penambahbaikan 5: Pengurusan Tab yang mematuhi aksesibiliti (inert)
function switchTab(name) {
  document.querySelectorAll('.tabbar-tabs .tab-btn').forEach((button) => {
    const selected = button.dataset.tab === name;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    const selected = panel.id === `tab-${name}`;
    panel.classList.toggle('active', selected);
    panel.setAttribute('aria-hidden', String(!selected));
    
    // Urus atribut 'inert' untuk menghalang interaksi pada tab yang tidak aktif
    if (selected) {
      panel.removeAttribute('inert');
    } else {
      panel.setAttribute('inert', '');
    }
  });
  
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Event Listeners
document.querySelectorAll('.tabbar-tabs .tab-btn').forEach((button) => {
  button.addEventListener('click', () => switchTab(button.dataset.tab));
  button.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...document.querySelectorAll('.tabbar-tabs .tab-btn')];
    const currentIndex = tabs.indexOf(button);
    const nextIndex = (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[nextIndex].focus();
    tabs[nextIndex].click();
  });
});

$('attendanceSession').addEventListener('change', (event) => {
  selectedSession = Number(event.target.value) || 0;
  renderSessionSelector();
  renderAttendance();
});

$('attendanceClassFilter').addEventListener('change', (event) => {
  attendanceClass = event.target.value;
  renderAttendance();
});

$('studentSearch').addEventListener('input', (event) => {
  attendanceQuery = event.target.value;
  renderAttendance();
});

$('dashboardSessionSearch').addEventListener('input', (event) => {
  dashboardSessionQuery = event.target.value.trim().toLocaleLowerCase();
  renderDashboard();
});

$('studentClassFilter').addEventListener('change', (event) => {
  studentClass = event.target.value;
  renderStudents();
});

$('attendanceList').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-status][data-id]');
  if (button) setStudentStatus(button.dataset.id, button.dataset.status);
});

$('markAllPresentBtn').addEventListener('click', () => {
  filteredAttendanceStudents().forEach((student) => setStudentStatus(student.id, 'Hadir', false, false));
  persistLocalData();
  queueAttendanceSync();
  renderAttendance();
  renderDashboard();
  showToast('Semua murid dalam tapisan ditandakan hadir.', 'success');
});

$('sessionDates').addEventListener('change', (event) => {
  const input = event.target.closest('input[data-session-date]');
  if (!input) return;
  const index = Number(input.dataset.sessionDate);
  sessions = normalizeSessions(sessions.map((session, i) => i === index ? input.value : session.tarikh));
  persistLocalData();
  queueOperation('tetapan', { sesi: sessions }, 'tetapan');
  queueAttendanceSync(index);
  renderSessionSelector();
  renderAttendance();
  renderDashboard();
});

$('btnAddNames').addEventListener('click', addStudents);
$('toggleStudentForm').addEventListener('click', (event) => {
  const button = event.currentTarget;
  const panel = $('addStudentPanel');
  const expanded = panel.hidden;
  panel.hidden = !expanded;
  button.setAttribute('aria-expanded', String(expanded));
  $('studentFormToggleIcon').textContent = expanded ? '−' : '+';
  $('studentFormToggleLabel').textContent = expanded ? 'Tutup' : 'Tambah Murid';
  if (expanded) $('addStudentClass').focus();
});
$('dashboardSessions').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-set-session-date]');
  if (!button) return;
  const sessionIndex = Number(button.dataset.setSessionDate);
  if (!Number.isInteger(sessionIndex) || sessionIndex < 0 || sessionIndex >= sessions.length) return;
  switchTab('settings');
  requestAnimationFrame(() => $('session-date-' + sessionIndex)?.focus());
});
$('saveStudentsBtn').addEventListener('click', saveStudentsToSheet);
$('btnLoadSheet').addEventListener('click', loadStudentsFromSheet);
$('saveDatesBtn').addEventListener('click', saveDatesToSheet);
$('loadDatesBtn').addEventListener('click', () => syncFromSheet(false));
$('saveAttendanceBtn').addEventListener('click', saveAttendanceToSheet);
$('exportCsvBtn').addEventListener('click', exportAttendanceCsv);
$('refreshBtn').addEventListener('click', () => syncFromSheet(false));
$('notificationBtn').addEventListener('click', () => showToast('Tiada pemberitahuan baharu.', 'success'));
$('syncRetryBtn').addEventListener('click', () => syncFromSheet(false));
$('attendanceSyncRetryBtn').addEventListener('click', () => syncFromSheet(false));

$('saveConnectionBtn').addEventListener('click', () => {
  try {
    const url = $('scriptUrl').value.trim();
    if (url) new URL(url); // Validasi URL
    settings.scriptUrl = url;
    store(STORAGE.settings, settings);
    showToast('Tetapan sambungan disimpan.', 'success');
    syncFromSheet(false);
  } catch (error) {
    showToast(`URL tidak sah: ${error.message}`, 'error');
  }
});

window.addEventListener('online', () => {
  $('netBadge').classList.remove('offline');
  $('netText').textContent = 'Dalam talian';
  setSheetStatus('Sambungan internet pulih. Menyegerakkan data…', 'success');
  renderLocalSyncStatus();
  syncFromSheet(true);
});

window.addEventListener('offline', () => {
  $('netBadge').classList.add('offline');
  $('netText').textContent = 'Luar talian';
  const queued = pendingOperations().length;
  setSheetStatus(queued
    ? `${queued} perubahan disimpan pada peranti dan menunggu internet untuk sync.`
    : 'Luar talian. Perubahan setempat akan disegerakkan apabila internet tersedia.', 'error');
  renderLocalSyncStatus();
});

// Inisialisasi Aplikasi
$('scriptUrl').value = settings.scriptUrl || '';
if (students.length) {
  setSheetStatus(`Senarai setempat dimuat (${students.length} murid). Menyegerakkan Google Sheets…`);
}

if (!navigator.onLine) {
  $('netBadge').classList.add('offline');
  $('netText').textContent = 'Luar talian';
}

renderAll();
renderLocalSyncStatus();
syncFromSheet(true);
