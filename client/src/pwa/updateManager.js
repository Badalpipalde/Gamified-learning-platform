const DISMISS_STORAGE_KEY = 'vq_install_dismissed_until';
const DISMISS_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

const pwaListeners = new Set();

function isInstallDismissedRecently() {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    return Number(raw) > Date.now();
  } catch {
    return false;
  }
}

export function isAppRunningStandalone() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.matchMedia?.('(display-mode: fullscreen)')?.matches ||
      window.navigator?.standalone === true
  );
}

export function getInstallEnvironment() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isIOS: false,
      isAndroid: false,
      isMobile: false,
      isSecureContext: true,
      isInAppBrowser: false,
      isStandalone: false,
    };
  }
  const ua = navigator.userAgent || '';
  const isIOS =
    /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);
  const isInAppBrowser = /(FBAN|FBAV|Instagram|Line|MicroMessenger|wv\))/i.test(ua);
  const hostname = window.location?.hostname || '';
  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  const isSecureContext = Boolean(window.isSecureContext || isLocalhost);

  return {
    isIOS,
    isAndroid,
    isMobile: isIOS || isAndroid,
    isSecureContext,
    isInAppBrowser,
    isStandalone: isAppRunningStandalone(),
  };
}

let updateHandler = null;
let pwaState = {
  needRefresh: false,
  offlineReady: false,
  updating: false,
  installPromptEvent: null,
  isInstalled: isAppRunningStandalone(),
  installGuideOpen: false,
  installDismissed: isInstallDismissedRecently(),
};

function notifyPwa() {
  for (const listener of pwaListeners) {
    listener(pwaState);
  }
}

export function setPwaState(patch) {
  pwaState = { ...pwaState, ...patch };
  notifyPwa();
}

export function getPwaSnapshot() {
  return pwaState;
}

export function subscribePwaState(listener) {
  pwaListeners.add(listener);
  return () => pwaListeners.delete(listener);
}

export function setUpdateExecutor(fn) {
  updateHandler = fn;
}

export async function applyAppUpdate() {
  if (!updateHandler) return;
  setPwaState({ updating: true });
  try {
    await updateHandler(true);
  } catch (err) {
    console.error('Failed to apply PWA update:', err);
    setPwaState({ updating: false });
  }
}

export function dismissUpdatePrompt() {
  setPwaState({ needRefresh: false });
}

export function dismissOfflineReady() {
  setPwaState({ offlineReady: false });
}

export function openInstallGuide() {
  setPwaState({ installGuideOpen: true });
}

export function closeInstallGuide() {
  setPwaState({ installGuideOpen: false });
}

export function dismissInstallPopup(persist = true) {
  if (persist) {
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now() + DISMISS_COOLDOWN_MS));
    } catch {
      // ignore storage errors
    }
  }
  setPwaState({ installDismissed: true, installGuideOpen: false });
}

export async function triggerInstallPrompt() {
  const promptEvent =
    pwaState.installPromptEvent ||
    (typeof window !== 'undefined' ? window.__vqDeferredInstallPrompt : null);

  if (!promptEvent) {
    setPwaState({ installGuideOpen: true });
    return { outcome: 'guide_opened' };
  }

  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (typeof window !== 'undefined') {
      window.__vqDeferredInstallPrompt = null;
    }
    const accepted = choice?.outcome === 'accepted';
    setPwaState({
      installPromptEvent: null,
      installGuideOpen: false,
      isInstalled: accepted ? true : pwaState.isInstalled,
      installDismissed: !accepted,
    });
    if (!accepted) {
      try {
        localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now() + DISMISS_COOLDOWN_MS));
      } catch {
        // ignore storage errors
      }
    }
    return choice;
  } catch {
    setPwaState({ installPromptEvent: null, installGuideOpen: true });
    return { outcome: 'guide_opened' };
  }
}
