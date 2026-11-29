const API_BASE_URL =
  import.meta.env?.VITE_API_URL ||
  (typeof window !== 'undefined' && window.location.hostname === 'localhost'
    ? 'http://localhost:5000/api'
    : '/api');

const listeners = new Set();

let state = {
  browserOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  serverReachable: typeof navigator !== 'undefined' ? navigator.onLine : true,
  checking: false,
  lastCheckedAt: null,
};

let inflightProbe = null;
let initialized = false;

function notify() {
  for (const listener of listeners) {
    listener(state);
  }
}

function updateState(patch) {
  const next = { ...state, ...patch };
  if (
    next.browserOnline === state.browserOnline &&
    next.serverReachable === state.serverReachable &&
    next.checking === state.checking &&
    next.lastCheckedAt === state.lastCheckedAt
  ) {
    return;
  }
  state = next;
  notify();
}

export function getNetworkSnapshot() {
  return state;
}

export function subscribeNetworkStatus(listener) {
  initNetworkListeners();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Verifies real API server availability via /api/health instead of trusting navigator.onLine alone.
 */
export async function checkServerConnectivity() {
  const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  if (!browserOnline) {
    updateState({
      browserOnline: false,
      serverReachable: false,
      checking: false,
      lastCheckedAt: Date.now(),
    });
    return false;
  }

  if (inflightProbe) return inflightProbe;

  updateState({ browserOnline: true, checking: true });

  inflightProbe = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/health`, {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(4500),
      });
      const reachable = response.ok;
      updateState({
        browserOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
        serverReachable: reachable,
        checking: false,
        lastCheckedAt: Date.now(),
      });
      return reachable;
    } catch {
      updateState({
        browserOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
        serverReachable: false,
        checking: false,
        lastCheckedAt: Date.now(),
      });
      return false;
    } finally {
      inflightProbe = null;
    }
  })();

  return inflightProbe;
}

export function markServerUnreachable() {
  updateState({
    browserOnline: typeof navigator !== 'undefined' ? navigator.onLine : false,
    serverReachable: false,
    checking: false,
    lastCheckedAt: Date.now(),
  });
}

export function markServerReachable() {
  updateState({
    browserOnline: true,
    serverReachable: true,
    checking: false,
    lastCheckedAt: Date.now(),
  });
}

export function initNetworkListeners() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('online', () => {
    updateState({ browserOnline: true });
    void checkServerConnectivity();
  });

  window.addEventListener('offline', () => {
    updateState({
      browserOnline: false,
      serverReachable: false,
      checking: false,
      lastCheckedAt: Date.now(),
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) {
      void checkServerConnectivity();
    }
  });
}
