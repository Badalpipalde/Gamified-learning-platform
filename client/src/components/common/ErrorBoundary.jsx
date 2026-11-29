import React from 'react';
import OfflineFallback from '../pwa/OfflineFallback';

function isChunkLoadError(error) {
  const msg = String(error?.message || '');
  return (
    error?.name === 'ChunkLoadError' ||
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    !navigator.onLine
  );
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (isChunkLoadError(this.state.error)) {
        return (
          <OfflineFallback
            title="Page unavailable offline"
            message="This screen could not load while offline. Reconnect to fetch it or return to your cached home screen."
            onRetry={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
          />
        );
      }

      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '100dvh',
            padding: '20px',
            textAlign: 'center',
            background: 'var(--color-bg)',
            color: 'var(--color-text)',
          }}
        >
          <h1 style={{ fontSize: '2rem', color: 'var(--color-danger)', marginBottom: '16px' }}>
            Oops! Something went wrong.
          </h1>
          <p style={{ color: 'var(--color-text-muted)', marginBottom: '24px' }}>
            We&apos;re sorry, but the application encountered an unexpected error.
          </p>
          <button className="btn btn-primary" onClick={() => (window.location.href = '/')}>
            Return to Home
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
