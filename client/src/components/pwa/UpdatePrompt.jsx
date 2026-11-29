import { useEffect, useSyncExternalStore } from 'react';
import { RefreshCw, CheckCircle2, X } from 'lucide-react';
import {
  applyAppUpdate,
  dismissOfflineReady,
  dismissUpdatePrompt,
  getPwaSnapshot,
  subscribePwaState,
} from '../../pwa/updateManager';

function UpdatePrompt() {
  const pwa = useSyncExternalStore(subscribePwaState, getPwaSnapshot, getPwaSnapshot);

  useEffect(() => {
    if (!pwa.offlineReady) return;
    const id = setTimeout(() => dismissOfflineReady(), 4500);
    return () => clearTimeout(id);
  }, [pwa.offlineReady]);

  if (!pwa.needRefresh && !pwa.offlineReady) {
    return null;
  }

  return (
    <div className="pwa-toast-stack" aria-live="polite">
      {pwa.needRefresh && (
        <div className="pwa-toast-card">
          <div style={{ fontSize: 'var(--font-size-sm)', fontWeight: 500 }}>
            A new version of VidyaQuest is available.
          </div>
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void applyAppUpdate()}
              disabled={pwa.updating}
            >
              <RefreshCw size={14} className={pwa.updating ? 'pwa-spin' : ''} />
              <span>{pwa.updating ? 'Updating...' : 'Update'}</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={dismissUpdatePrompt}
              aria-label="Dismiss update notification"
            >
              Later
            </button>
          </div>
        </div>
      )}

      {pwa.offlineReady && !pwa.needRefresh && (
        <div className="pwa-toast-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--font-size-sm)' }}>
            <CheckCircle2 size={16} style={{ color: 'var(--color-success)' }} />
            <span>VidyaQuest is ready to work offline.</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={dismissOfflineReady}
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

export default UpdatePrompt;
