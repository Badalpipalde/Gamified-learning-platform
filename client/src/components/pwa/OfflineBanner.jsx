import { WifiOff, RefreshCw, AlertTriangle, LogIn } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { useSyncStatus } from '../../hooks/useSyncStatus';
import { flushSyncQueue } from '../../offline/syncManager';
import { checkServerConnectivity } from '../../offline/networkStatus';

function formatLastSynced(ts) {
  if (!ts) return 'Not yet synced';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function OfflineBanner({ onOpenSync }) {
  const navigate = useNavigate();
  const net = useNetworkStatus();
  const sync = useSyncStatus();

  const isOffline = !net.browserOnline || !net.serverReachable;
  const hasProblems = sync.conflictCount > 0 || sync.failedCount > 0 || sync.authExpired;
  const hasPending = sync.pendingCount > 0 || sync.syncingCount > 0;

  if (!isOffline && !hasProblems && !hasPending) {
    return null;
  }

  const handleRetrySync = async () => {
    const ok = await checkServerConnectivity();
    if (ok) {
      await flushSyncQueue({ force: true });
    }
  };

  let variant = 'info';
  let Icon = RefreshCw;
  let message = '';

  if (sync.authExpired || sync.authRequiredCount > 0) {
    variant = 'warning';
    Icon = LogIn;
    message = `Session expired — your ${sync.totalActionableCount} pending change(s) are safely saved locally. Sign in to sync.`;
  } else if (sync.conflictCount > 0) {
    variant = 'warning';
    Icon = AlertTriangle;
    message = `${sync.conflictCount} conflict(s) detected. Local changes are preserved — review to resolve.`;
  } else if (sync.failedCount > 0) {
    variant = 'warning';
    Icon = AlertTriangle;
    message = `${sync.failedCount} queued operation(s) failed to sync (${sync.pendingCount} pending).`;
  } else if (isOffline) {
    variant = 'offline';
    Icon = WifiOff;
    message =
      sync.pendingCount > 0
        ? `Offline mode — ${sync.pendingCount} change(s) saved locally and waiting to sync.`
        : 'You are offline — showing saved data. New changes will be saved locally.';
  } else if (sync.syncingCount > 0) {
    variant = 'info';
    Icon = RefreshCw;
    message = `Synchronizing ${sync.pendingCount + sync.syncingCount} offline change(s)...`;
  } else if (hasPending) {
    variant = 'warning';
    Icon = RefreshCw;
    message = `${sync.pendingCount} pending change(s) waiting to sync · Last synced: ${formatLastSynced(sync.lastSyncedAt)}`;
  }

  return (
    <div className={`pwa-banner pwa-banner--${variant}`} role="status">
      <div className="pwa-banner-row">
        <Icon size={16} className={sync.syncingCount > 0 ? 'pwa-spin' : ''} />
        <span>{message}</span>
      </div>
      <div className="pwa-banner-actions">
        {(sync.authExpired || sync.authRequiredCount > 0) && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => navigate('/login')}
          >
            Sign In to Sync
          </button>
        )}
        {!sync.authExpired && !isOffline && (hasPending || sync.failedCount > 0) && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleRetrySync}
            disabled={sync.syncingCount > 0 || net.checking}
          >
            {sync.syncingCount > 0 ? 'Syncing...' : 'Sync Now'}
          </button>
        )}
        {isOffline && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={handleRetrySync}
            disabled={net.checking}
          >
            {net.checking ? 'Checking...' : 'Check Connection'}
          </button>
        )}
        {sync.totalActionableCount > 0 && (
          <button type="button" className="btn btn-outline btn-sm" onClick={onOpenSync}>
            Details ({sync.totalActionableCount})
          </button>
        )}
      </div>
    </div>
  );
}

export default OfflineBanner;
