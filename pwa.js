let deferredInstallPrompt = null;

const installBanner = document.getElementById('installBanner');
const installButton = document.getElementById('installButton');
const installDismiss = document.getElementById('installDismiss');
const installMessage = document.getElementById('installMessage');

const isInstalled = window.matchMedia('(display-mode: standalone)').matches
  || window.navigator.standalone === true;

if (isInstalled) document.body.classList.add('pwa-installed');

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then((registration) => console.log('[PWA] Service Worker berjaya didaftar:', registration.scope))
      .catch((error) => console.warn('[PWA] Pendaftaran Service Worker gagal:', error));
  });
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installButton.disabled = false;
  installMessage.textContent = 'Akses lebih pantas terus dari skrin utama.';
  installBanner.hidden = isInstalled;
});

installButton.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;

  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;
  installButton.disabled = true;

  try {
    await promptEvent.prompt();
    await promptEvent.userChoice;
    installBanner.hidden = true;
  } catch (error) {
    console.error('[PWA] Prompt pemasangan gagal:', error);
    installMessage.textContent = 'Pemasangan gagal dimulakan. Cuba melalui menu pelayar.';
  }
});

installDismiss.addEventListener('click', () => {
  deferredInstallPrompt = null;
  installBanner.hidden = true;
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  installBanner.hidden = true;
});
