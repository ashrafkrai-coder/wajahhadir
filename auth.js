const DEFAULT_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyVrq1wK7V2npFU1zhYK6J4oXzzGiN9ZWHi36DZwBQLee4tUXGb8kE9CZpqjZB3mSN74w/exec';
const SESSION_KEY = 'hw.session';
const authScreen = document.getElementById('authScreen');
const app = document.querySelector('.app');
const authForm = document.getElementById('authForm');
const emailInput = document.getElementById('authEmailInput');
const passwordInput = document.getElementById('authPasswordInput');
const authMessage = document.getElementById('authMessage');
const submitButton = document.getElementById('authSubmit');
const scriptUrlInput = document.getElementById('authScriptUrl');
let mode = 'login';
let appStarted = false;

function getEndpoint() {
  try {
    const settings = JSON.parse(localStorage.getItem('hw.settings') || '{}');
    const url = String(settings.scriptUrl || DEFAULT_SCRIPT_URL).trim();
    if (!url) throw new Error('URL Apps Script belum ditetapkan.');
    const endpoint = new URL(url);
    endpoint.pathname = endpoint.pathname.replace(/\/dev\/?$/, '/exec');
    return endpoint.toString();
  } catch (error) {
    throw new Error(`URL Apps Script tidak sah: ${error.message}`);
  }
}

async function api(action, payload = {}, sessionToken = '') {
  const response = await fetch(getEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, action, sessionToken })
  });
  let result;
  try {
    result = JSON.parse(await response.text());
  } catch {
    throw new Error('Respons Apps Script tidak sah. Semak deployment Web App.');
  }
  if (!result.ok) throw new Error(result.error || 'Permintaan tidak berjaya.');
  return result;
}

function message(text, type = '') {
  authMessage.textContent = text;
  authMessage.className = `auth-message ${type}`;
  authMessage.hidden = !text;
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
  passwordInput.closest('label').querySelector('span').textContent = 'Kata laluan (minimum 10 aksara)';
  passwordInput.autocomplete = signup ? 'new-password' : 'current-password';
  passwordInput.required = true;
  passwordInput.minLength = 10;
  emailInput.required = true;
  authForm.hidden = false;
  message('');
}

async function showApp(sessionToken, email) {
  try {
    const result = await api('auth-check', {}, sessionToken);
    sessionStorage.setItem(SESSION_KEY, sessionToken);
    authScreen.hidden = true;
    app.hidden = false;
    document.getElementById('authUserEmail').textContent = result.email || email || '';
    passwordInput.value = '';
    if (!appStarted) {
      appStarted = true;
      import('./app.js?v=2.3.0').catch((error) => {
        console.error('[Auth] Aplikasi gagal dimuat:', error);
        appStarted = false;
        showAuth('Aplikasi tidak dapat dimuat. Muat semula halaman dan cuba lagi.');
      });
    }
  } catch (error) {
    sessionStorage.removeItem(SESSION_KEY);
    showAuth(error.message);
  }
}

function showAuth(text = '') {
  app.hidden = true;
  authScreen.hidden = false;
  setMode('login');
  passwordInput.value = '';
  message(text);
}

function friendlyError(error) {
  if (/e-mel atau kata laluan tidak betul/i.test(error.message)) return 'E-mel atau kata laluan tidak betul.';
  if (/sudah berdaftar/i.test(error.message)) return 'E-mel ini sudah berdaftar. Cuba log masuk.';
  if (/terlalu banyak/i.test(error.message)) return error.message;
  return error.message || 'Permintaan tidak berjaya. Cuba lagi.';
}

window.appAuth = {
  async getSessionToken() {
    const sessionToken = sessionStorage.getItem(SESSION_KEY);
    if (!sessionToken) throw new Error('Sesi log masuk tamat. Sila log masuk semula.');
    return sessionToken;
  },
  async signOut() {
    const sessionToken = sessionStorage.getItem(SESSION_KEY) || '';
    try { if (sessionToken) await api('logout', {}, sessionToken); } catch {}
    sessionStorage.removeItem(SESSION_KEY);
    showAuth('Anda telah log keluar.');
  },
  expire() {
    sessionStorage.removeItem(SESSION_KEY);
    showAuth('Sesi log masuk tamat. Sila log masuk semula.');
  }
};

authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!authForm.reportValidity()) return;
  submitButton.disabled = true;
  message('Sedang memproses…');
  try {
    const result = await api(mode === 'signup' ? 'register' : 'login', {
      email: emailInput.value.trim().toLowerCase(),
      password: passwordInput.value
    });
    await showApp(result.sessionToken, result.email);
  } catch (error) {
    message(friendlyError(error), 'error');
  } finally {
    submitButton.disabled = false;
  }
});

document.getElementById('authSwitch').addEventListener('click', () => setMode(mode === 'signup' ? 'login' : 'signup'));
document.getElementById('logoutBtn').addEventListener('click', () => window.appAuth.signOut());
document.getElementById('saveAuthScriptUrl').addEventListener('click', () => {
  try {
    const url = scriptUrlInput.value.trim();
    const endpoint = new URL(url);
    if (!/^https:\/\/script\.google\.com$/i.test(endpoint.origin)) throw new Error('Gunakan URL Web App Google Apps Script.');
    endpoint.pathname = endpoint.pathname.replace(/\/dev\/?$/, '/exec');
    const settings = JSON.parse(localStorage.getItem('hw.settings') || '{}');
    settings.scriptUrl = endpoint.toString();
    localStorage.setItem('hw.settings', JSON.stringify(settings));
    scriptUrlInput.value = endpoint.toString();
    message('URL sambungan berjaya disimpan.', 'success');
  } catch (error) {
    message(error.message || 'URL Web App tidak sah.', 'error');
  }
});

(async () => {
  scriptUrlInput.value = DEFAULT_SCRIPT_URL;
  try {
    const settings = JSON.parse(localStorage.getItem('hw.settings') || '{}');
    if (settings.scriptUrl) scriptUrlInput.value = settings.scriptUrl;
  } catch {}
  const sessionToken = sessionStorage.getItem(SESSION_KEY);
  if (!sessionToken) return showAuth();
  await showApp(sessionToken);
})();
