const DEFAULT_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyVrq1wK7V2npFU1zhYK6J4oXzzGiN9ZWHi36DZwBQLee4tUXGb8kE9CZpqjZB3mSN74w/exec';
const SESSION_KEY = 'hw.session';

// Pembolehubah DOM
let authScreen, app, authForm, emailInput, passwordInput, authMessage, submitButton;
let rememberLoginInput;

// State
let mode = 'login';
let appStarted = false;

// Penambahbaikan 1: Pastikan DOM sedia sebelum mengakses elemen (mengelakkan ralat jika skrip dimuat secara tidak dijangka)
document.addEventListener('DOMContentLoaded', () => {
  authScreen = document.getElementById('authScreen');
  app = document.querySelector('.app');
  authForm = document.getElementById('authForm');
  emailInput = document.getElementById('authEmailInput');
  passwordInput = document.getElementById('authPasswordInput');
  rememberLoginInput = document.getElementById('rememberLogin');
  authMessage = document.getElementById('authMessage');
  submitButton = document.getElementById('authSubmit');

  authForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!authForm.reportValidity()) return;
    submitButton.disabled = true;
    message('Sedang memproses...', '');
    try {
      const result = await api(mode === 'signup' ? 'register' : 'login', {
        email: emailInput.value.trim().toLowerCase(),
        password: passwordInput.value,
        rememberMe: rememberLoginInput.checked
      });
      await showApp(result.sessionToken, result.email, false);
    } catch (error) {
      message(friendlyError(error), 'error');
    } finally {
      submitButton.disabled = false;
    }
  });

  // Mulakan semakan sesi
  initAuth();
});

function getEndpoint() {
  try {
    const settings = JSON.parse(localStorage.getItem('hw.settings') || '{}');
    const url = String(settings.scriptUrl || DEFAULT_SCRIPT_URL).trim();
    if (!url || !url.startsWith('https://')) {
      throw new Error('URL Apps Script belum ditetapkan atau tidak sah.');
    }
    const endpoint = new URL(url);
    // Paksa laluan ke /exec untuk mengelakkan ralat deployment dev/prod
    endpoint.pathname = endpoint.pathname.replace(/\/dev\/?$/, '/exec');
    return endpoint.toString();
  } catch (error) {
    throw new Error(`URL Apps Script tidak sah: ${error.message}`);
  }
}

// Penambahbaikan 2: Fungsi fetch dengan 'timeout' untuk mengelakkan UI beku jika Apps Script lambat bertindak balas
async function fetchWithTimeout(url, options, timeout = 15000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return response;
  } catch (error) {
    clearTimeout(id);
    if (error.name === 'AbortError') {
      throw new Error('Sambungan tamat masa. Sila semak kelajuan internet atau cuba lagi.');
    }
    throw error;
  }
}

async function api(action, payload = {}, sessionToken = '') {
  const endpoint = getEndpoint();
  
  // Penambahbaikan 3: Tangani keadaan 'offline' dengan lebih baik
  if (!navigator.onLine) {
    throw new Error('Tiada sambungan internet. Sila sambungkan ke rangkaian dan cuba lagi.');
  }

  const requestTimeout = action === 'login' || action === 'register' ? 60000 : 30000;
  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, action, sessionToken })
  }, requestTimeout);

  let result;
  try {
    const text = await response.text();
    result = JSON.parse(text);
  } catch {
    throw new Error('Respons pelayan tidak sah. Sila semak deployment Web App Google Sheets.');
  }

  if (!result.ok) {
    throw new Error(result.error || 'Permintaan tidak berjaya.');
  }
  return result;
}

function message(text, type = '') {
  if (!authMessage) return;
  authMessage.textContent = text;
  authMessage.className = `auth-message ${type}`.trim();
  authMessage.hidden = !text;

  // Penambahbaikan 4: Kemas kini atribut aksesibiliti (A11y) berdasarkan keadaan ralat
  const isAuthError = type === 'error' && (authScreen && !authScreen.hidden);
  if (isAuthError) {
    emailInput.setAttribute('aria-invalid', 'true');
    passwordInput.setAttribute('aria-invalid', 'true');
  } else {
    emailInput.setAttribute('aria-invalid', 'false');
    passwordInput.setAttribute('aria-invalid', 'false');
  }
}

function setMode(nextMode) {
  mode = nextMode;
  const signup = mode === 'signup';
  
  document.getElementById('authTitle').textContent = signup ? 'Daftar akaun' : 'Selamat datang';
  document.getElementById('authIntro').textContent = signup
    ? 'Daftar e-mel dan kata laluan untuk mengakses rekod kehadiran.'
    : 'Log masuk untuk mengurus kehadiran.';
  submitButton.textContent = signup ? 'Daftar e-mel' : 'Log masuk';
  document.getElementById('authSwitchText').textContent = signup ? 'Sudah ada akaun?' : 'Belum ada akaun?';
  document.getElementById('authSwitch').textContent = signup ? 'Log masuk' : 'Daftar e-mel';
  
  const passwordLabel = passwordInput.closest('label').querySelector('span');
  passwordLabel.textContent = signup ? 'Kata laluan (minimum 10 aksara)' : 'Kata laluan';
  
  passwordInput.autocomplete = signup ? 'new-password' : 'current-password';
  passwordInput.required = true;
  passwordInput.minLength = 10;
  emailInput.required = true;
  
  authForm.hidden = false;
  authForm.reset(); // Penambahbaikan 5: Kosongkan borang dan validasi lama apabila tukar mod
  message('');
}

async function showApp(sessionToken, email, verifySession = true) {
  try {
    submitButton.disabled = true;
    submitButton.textContent = 'Memuatkan...';
    
    const result = verifySession ? await api('auth-check', {}, sessionToken) : { email };
    if (rememberLoginInput.checked) {
      localStorage.setItem(SESSION_KEY, sessionToken);
      sessionStorage.removeItem(SESSION_KEY);
    } else {
      sessionStorage.setItem(SESSION_KEY, sessionToken);
      localStorage.removeItem(SESSION_KEY);
    }
    
    authScreen.hidden = true;
    app.hidden = false;
    document.getElementById('authUserEmail').textContent = result.email || email || '';
    passwordInput.value = '';
    
    if (!appStarted) {
      appStarted = true;
      // Penambahbaikan 6: Tangani kegagalan pemuatan app.js dengan lebih kemas
      import('./app.js?v=2.5.5').catch((error) => {
        console.error('[Auth] Aplikasi gagal dimuat:', error);
        appStarted = false;
        showAuth('Fail aplikasi tidak dapat dimuat. Sila muat semula halaman (refresh).');
      });
    }
  } catch (error) {
    clearStoredSession();
    showAuth(error.message);
  } finally {
    submitButton.disabled = false;
    setMode('login'); // Reset butang ke keadaan asal
  }
}

function getStoredSession() {
  return localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || '';
}

function clearStoredSession() {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
}

function showAuth(text = '') {
  if (app) app.hidden = true;
  if (authScreen) authScreen.hidden = false;
  setMode('login');
  if (passwordInput) passwordInput.value = '';
  message(text, text ? 'error' : '');
}

function friendlyError(error) {
  const msg = error.message.toLowerCase();
  if (msg.includes('e-mel atau kata laluan tidak betul') || msg.includes('invalid credentials')) {
    return 'E-mel atau kata laluan tidak betul.';
  }
  if (msg.includes('sudah berdaftar') || msg.includes('already registered')) {
    return 'E-mel ini sudah berdaftar. Sila log masuk.';
  }
  if (msg.includes('terlalu banyak') || msg.includes('rate limit') || msg.includes('quota')) {
    return 'Terlalu banyak percubaan. Sila tunggu sebentar sebelum mencuba lagi.';
  }
  if (msg.includes('tamatt masa') || msg.includes('timeout')) {
    return 'Sambungan terlalu lambat. Sila semak internet anda dan cuba lagi.';
  }
  return error.message || 'Permintaan tidak berjaya. Cuba lagi.';
}

// Eksport API untuk digunakan oleh app.js
window.appAuth = {
  async getSessionToken() {
    const sessionToken = getStoredSession();
    if (!sessionToken) throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
    return sessionToken;
  },
  async signOut() {
    const sessionToken = getStoredSession();
    try { 
      if (sessionToken) await api('logout', {}, sessionToken); 
    } catch (e) {
      console.warn('[Auth] Ralat semasa log keluar di pelayan:', e);
    } finally {
      clearStoredSession();
      // Penambahbaikan 7: Muat semula halaman untuk memastikan keadaan 'app.js' dikosongkan sepenuhnya
      window.location.reload(); 
    }
  },
  expire() {
    clearStoredSession();
    showAuth('Sesi log masuk telah tamat. Sila log masuk semula.');
  }
};

const authSwitchBtn = document.getElementById('authSwitch');
if (authSwitchBtn) {
  authSwitchBtn.addEventListener('click', () => setMode(mode === 'signup' ? 'login' : 'signup'));
}

const logoutBtn = document.getElementById('logoutBtn');
if (logoutBtn) {
  logoutBtn.addEventListener('click', () => window.appAuth.signOut());
}

async function initAuth() {
  const persistentToken = localStorage.getItem(SESSION_KEY);
  const sessionToken = persistentToken || sessionStorage.getItem(SESSION_KEY);
  if (!sessionToken) {
    showAuth();
    return;
  }
  rememberLoginInput.checked = Boolean(persistentToken);
  // Gunakan sesi tab sedia ada ketika luar talian supaya data cache dan antrean masih boleh digunakan.
  await showApp(sessionToken, '', navigator.onLine);
}
