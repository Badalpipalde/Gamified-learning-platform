import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './components/common/ErrorBoundary.jsx';
import { registerAppServiceWorker } from './pwa/registerSW.js';
import { initSyncManager } from './offline/syncManager.js';

registerAppServiceWorker();
initSyncManager();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
