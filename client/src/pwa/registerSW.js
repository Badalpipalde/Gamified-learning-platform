import { registerSW as registerVitePWA } from 'virtual:pwa-register';
import {
  isAppRunningStandalone,
  setPwaState,
  setUpdateExecutor,
} from './updateManager';

let pwaRegistered = false;
let checkIntervalId = null;

/**
 * Registers the single Workbox Service Worker and attaches update + install listeners.
 */
export function registerAppServiceWorker() {
  if (pwaRegistered || typeof window === 'undefined') return;
  pwaRegistered = true;

  // Hydrate if beforeinstallprompt or appinstalled fired before module evaluation completed
  if (window.__vqAppInstalled || isAppRunningStandalone()) {
    setPwaState({ isInstalled: true, installPromptEvent: null });
  } else if (window.__vqDeferredInstallPrompt) {
    setPwaState({
      installPromptEvent: window.__vqDeferredInstallPrompt,
      installDismissed: false,
    });
  }

  const syncDeferredPrompt = () => {
    if (window.__vqDeferredInstallPrompt) {
      setPwaState({
        installPromptEvent: window.__vqDeferredInstallPrompt,
        installDismissed: false,
      });
    }
  };

  window.addEventListener('vq:install-prompt-captured', syncDeferredPrompt);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__vqDeferredInstallPrompt = e;
    setPwaState({ installPromptEvent: e, installDismissed: false });
  });

  window.addEventListener('appinstalled', () => {
    window.__vqAppInstalled = true;
    window.__vqDeferredInstallPrompt = null;
    setPwaState({
      installPromptEvent: null,
      installGuideOpen: false,
      isInstalled: true,
    });
  });

  const displayMedia = window.matchMedia?.('(display-mode: standalone)');
  displayMedia?.addEventListener?.('change', (ev) => {
    if (ev.matches) {
      setPwaState({ isInstalled: true, installPromptEvent: null, installGuideOpen: false });
    }
  });

  if (!('serviceWorker' in navigator)) return;

  const updateSW = registerVitePWA({
    immediate: true,
    onNeedRefresh() {
      setPwaState({ needRefresh: true, updating: false });
    },
    onOfflineReady() {
      setPwaState({ offlineReady: true });
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      const safeCheckUpdate = () => {
        if (navigator.onLine) {
          registration.update().catch(() => {});
        }
      };

      // Check immediately on load so deployed updates apply promptly
      safeCheckUpdate();

      // Periodic hourly check + check on app resume
      checkIntervalId = window.setInterval(safeCheckUpdate, 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          safeCheckUpdate();
        }
      });
    },
    onRegisterError(error) {
      console.error('Service Worker registration failed:', error);
    },
  });

  setUpdateExecutor(updateSW);
}

export function stopUpdatePolling() {
  if (checkIntervalId) {
    clearInterval(checkIntervalId);
    checkIntervalId = null;
  }
}
