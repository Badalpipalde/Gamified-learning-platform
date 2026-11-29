import { WifiOff, RefreshCw, Home } from 'lucide-react';

function OfflineFallback({ title, message, onRetry }) {
  return (
    <div
      className="page-container"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '60dvh',
      }}
    >
      <div className="card" style={{ maxWidth: '420px', width: '100%', textAlign: 'center' }}>
        <div
          style={{
            width: '56px',
            height: '56px',
            borderRadius: '50%',
            background: 'var(--color-warning-bg)',
            color: 'var(--color-warning)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto var(--space-4)',
          }}
        >
          <WifiOff size={26} />
        </div>
        <h2 style={{ marginBottom: 'var(--space-2)' }}>{title || 'You are offline'}</h2>
        <p style={{ color: 'var(--color-text-secondary)', marginBottom: 'var(--space-5)' }}>
          {message ||
            'This screen has not been downloaded for offline use yet. Reconnect to open it or return to cached sections.'}
        </p>
        <div style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onRetry || (() => window.location.reload())}
          >
            <RefreshCw size={16} />
            <span>Retry</span>
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              window.location.href = '/';
            }}
          >
            <Home size={16} />
            <span>Home</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default OfflineFallback;
