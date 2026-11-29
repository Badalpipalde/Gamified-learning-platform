import { X, RefreshCw, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { useSyncStatus } from '../../hooks/useSyncStatus';
import { checkServerConnectivity } from '../../offline/networkStatus';
import {
  flushSyncQueue,
  forceOverwriteAndSync,
  retryOperationNow,
} from '../../offline/syncManager';
import {
  resolveDiscardOperation,
  resolveKeepServer,
} from '../../offline/conflictResolver';

function SyncIndicator({ isOpen, onClose }) {
  const net = useNetworkStatus();
  const sync = useSyncStatus();

  if (!isOpen) return null;

  const isConnected = net.browserOnline && net.serverReachable;

  const handleSyncAll = async () => {
    const ok = await checkServerConnectivity();
    if (ok) {
      await flushSyncQueue({ force: true });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        style={{ maxWidth: '540px' }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Sync and Offline Status"
      >
        <div className="modal-header">
          <h2>Offline &amp; Sync Center</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="pwa-sync-summary">
          <div className="pwa-sync-metric">
            <div className="pwa-sync-metric-label">Server Connection</div>
            <div
              className="pwa-sync-metric-val"
              style={{ color: isConnected ? 'var(--color-success)' : 'var(--color-danger)' }}
            >
              {isConnected ? 'Connected' : net.browserOnline ? 'Server Unreachable' : 'Offline'}
            </div>
          </div>
          <div className="pwa-sync-metric">
            <div className="pwa-sync-metric-label">Last Synchronized</div>
            <div className="pwa-sync-metric-val">
              {sync.lastSyncedAt
                ? new Date(sync.lastSyncedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Not yet'}
            </div>
          </div>
          <div className="pwa-sync-metric">
            <div className="pwa-sync-metric-label">Pending Queue</div>
            <div className="pwa-sync-metric-val">{sync.pendingCount + sync.syncingCount}</div>
          </div>
          <div className="pwa-sync-metric">
            <div className="pwa-sync-metric-label">Attention Needed</div>
            <div
              className="pwa-sync-metric-val"
              style={{
                color:
                  sync.failedCount + sync.conflictCount + sync.authRequiredCount > 0
                    ? 'var(--color-danger)'
                    : 'var(--color-success)',
              }}
            >
              {sync.failedCount + sync.conflictCount + sync.authRequiredCount}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-4)', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleSyncAll}
            disabled={net.checking || sync.syncingCount > 0}
          >
            <RefreshCw size={14} className={net.checking || sync.syncingCount > 0 ? 'pwa-spin' : ''} />
            <span>{net.checking ? 'Checking...' : 'Check & Sync Now'}</span>
          </button>
        </div>

        {sync.items.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--color-text-muted)' }}>
            <CheckCircle2 size={32} style={{ color: 'var(--color-success)', margin: '0 auto 8px' }} />
            <p>All changes are synchronized with the server.</p>
          </div>
        ) : (
          <div className="pwa-queue-list">
            {sync.items.map((item) => {
              const canOverwrite =
                item.status === 'conflict' &&
                item.conflictData?.serverRecord &&
                item.errorCode !== 'CONFLICT_CLOSED' &&
                item.errorCode !== 'DELETED_CONFLICT';

              return (
                <div className="pwa-queue-item" key={item.seq}>
                  <div className="pwa-queue-head">
                    <span className="pwa-queue-title">{item.actionLabel}</span>
                    <span
                      className={`badge ${
                        item.status === 'conflict' || item.status === 'failed'
                          ? 'badge-danger'
                          : 'badge-warning'
                      }`}
                    >
                      {item.status.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="pwa-queue-meta">
                    {new Date(item.createdAt).toLocaleString()} · Retries: {item.retryCount || 0}
                  </div>

                  {item.lastError && (
                    <div className="pwa-queue-err">
                      <AlertTriangle size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                      {item.lastError}
                    </div>
                  )}

                  {item.status === 'conflict' && item.conflictData?.serverRecord && (
                    <div className="pwa-queue-meta" style={{ color: 'var(--color-text-secondary)' }}>
                      Server updated:{' '}
                      {item.conflictData.serverRecord.updatedAt
                        ? new Date(item.conflictData.serverRecord.updatedAt).toLocaleString()
                        : 'Modified remotely'}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                    {item.status === 'conflict' ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => void resolveKeepServer(item)}
                        >
                          Use Server Version
                        </button>
                        {canOverwrite && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => void forceOverwriteAndSync(item)}
                          >
                            Keep My Local Edit
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => void retryOperationNow(item.seq)}
                        disabled={item.status === 'syncing'}
                      >
                        <RefreshCw size={12} />
                        <span>Retry</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--color-danger)' }}
                      onClick={() => void resolveDiscardOperation(item)}
                    >
                      <Trash2 size={12} />
                      <span>Discard</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default SyncIndicator;
