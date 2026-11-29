import { Wifi, WifiOff, RefreshCw, AlertTriangle, Clock } from 'lucide-react';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { useSyncStatus } from '../../hooks/useSyncStatus';

function NetworkIndicator({ onOpenSync }) {
  const net = useNetworkStatus();
  const sync = useSyncStatus();

  const isOnline = net.browserOnline && net.serverReachable;

  let variant = 'online';
  let label = 'Synced';
  let Icon = Wifi;

  if (sync.syncingCount > 0) {
    variant = 'syncing';
    label = 'Syncing';
    Icon = RefreshCw;
  } else if (sync.conflictCount > 0) {
    variant = 'conflict';
    label = `Conflict (${sync.conflictCount})`;
    Icon = AlertTriangle;
  } else if (sync.failedCount > 0 || sync.authRequiredCount > 0) {
    variant = 'failed';
    label = `Sync (${sync.failedCount + sync.authRequiredCount})`;
    Icon = AlertTriangle;
  } else if (!isOnline) {
    variant = 'offline';
    label = sync.pendingCount > 0 ? `Offline (${sync.pendingCount})` : 'Offline';
    Icon = WifiOff;
  } else if (sync.pendingCount > 0) {
    variant = 'pending';
    label = `Pending (${sync.pendingCount})`;
    Icon = Clock;
  }

  return (
    <button
      type="button"
      className={`pwa-net-pill pwa-net-pill--${variant}`}
      onClick={onOpenSync}
      title="View network and synchronization status"
      aria-label={`Sync status: ${label}`}
    >
      <Icon size={14} className={variant === 'syncing' ? 'pwa-spin' : ''} />
      <span>{label}</span>
    </button>
  );
}

export default NetworkIndicator;
