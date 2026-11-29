import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Smartphone, Share2, MoreVertical, ShieldAlert, X } from 'lucide-react';
import {
  closeInstallGuide,
  dismissInstallPopup,
  getInstallEnvironment,
  getPwaSnapshot,
  subscribePwaState,
  triggerInstallPrompt,
} from '../../pwa/updateManager';

/**
 * Compact header/auth trigger button to launch native install or the guided install popup anytime.
 */
export function InstallAppButton({ compact = false, className = '' }) {
  const pwa = useSyncExternalStore(subscribePwaState, getPwaSnapshot, getPwaSnapshot);

  if (pwa.isInstalled) {
    return null;
  }

  return (
    <button
      type="button"
      className={compact ? `pwa-net-pill ${className}`.trim() : `btn btn-outline btn-sm ${className}`.trim()}
      onClick={() => void triggerInstallPrompt()}
      aria-label="Install VidyaQuest app"
      title="Install VidyaQuest App"
    >
      <Download size={15} style={{ color: 'var(--color-primary)' }} />
      <span className={compact ? 'pwa-install-btn-label' : ''}>
        {compact ? 'Install' : 'Install App'}
      </span>
    </button>
  );
}

/**
 * Global floating PWA install popup + browser-tailored fallback modal.
 */
function InstallPrompt() {
  const pwa = useSyncExternalStore(subscribePwaState, getPwaSnapshot, getPwaSnapshot);
  const [fallbackReady, setFallbackReady] = useState(false);

  useEffect(() => {
    if (pwa.isInstalled || pwa.installPromptEvent || pwa.installDismissed) {
      return undefined;
    }
    const timer = window.setTimeout(() => setFallbackReady(true), 1200);
    return () => clearTimeout(timer);
  }, [pwa.isInstalled, pwa.installPromptEvent, pwa.installDismissed]);

  if (pwa.isInstalled) {
    return null;
  }

  const env = getInstallEnvironment();
  const hasNativePrompt = Boolean(pwa.installPromptEvent);
  const showFloatingPopup =
    !pwa.installGuideOpen &&
    !pwa.installDismissed &&
    (hasNativePrompt || fallbackReady);

  const stackOffsetStyle =
    pwa.needRefresh || pwa.offlineReady ? { bottom: '84px' } : undefined;

  return (
    <>
      {showFloatingPopup && (
        <div
          className="pwa-install-popup"
          style={stackOffsetStyle}
          role="dialog"
          aria-label="Install VidyaQuest app"
        >
          <div className="pwa-install-card">
            <img
              src="/pwa-192x192.png"
              alt="VidyaQuest"
              className="pwa-install-icon"
              width="42"
              height="42"
              decoding="async"
            />
            <div className="pwa-install-copy">
              <div className="pwa-install-title">Install VidyaQuest</div>
              <div className="pwa-install-desc">
                {hasNativePrompt
                  ? 'Add to home screen for fast offline quizzes & games.'
                  : 'Use like a native Android app even offline.'}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void triggerInstallPrompt()}
              >
                <Download size={14} />
                <span>Install</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => dismissInstallPopup(true)}
                aria-label="Dismiss install popup"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {pwa.installGuideOpen && (
        <div className="modal-backdrop" onClick={closeInstallGuide}>
          <div
            className="modal"
            style={{ maxWidth: '460px' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="How to install VidyaQuest"
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <Smartphone size={18} style={{ color: 'var(--color-primary)' }} />
                <h2>Install VidyaQuest App</h2>
              </div>
              <button type="button" className="modal-close" onClick={closeInstallGuide} aria-label="Close">
                <X size={18} />
              </button>
            </div>

            {!env.isSecureContext && (
              <div className="pwa-banner pwa-banner--warning" style={{ marginBottom: 'var(--space-3)' }}>
                <div className="pwa-banner-row">
                  <ShieldAlert size={16} style={{ color: 'var(--color-warning)', flexShrink: 0 }} />
                  <span>
                    Browsers block one-tap PWA install on non-HTTPS addresses. Open the{' '}
                    <strong>HTTPS</strong> deployed link (or <code>localhost</code> via USB debugging) to enable automatic install popups.
                  </span>
                </div>
              </div>
            )}

            {env.isInAppBrowser && (
              <div className="pwa-banner pwa-banner--info" style={{ marginBottom: 'var(--space-3)' }}>
                <span>
                  Open this link in <strong>Chrome</strong> or <strong>Safari</strong> (in-app browsers do not support app installation).
                </span>
              </div>
            )}

            {hasNativePrompt ? (
              <div className="pwa-install-steps">
                <p style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-text-secondary)', margin: 0 }}>
                  Your browser is ready to install VidyaQuest directly to your home screen.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void triggerInstallPrompt()}
                >
                  <Download size={16} />
                  <span>Install VidyaQuest Now</span>
                </button>
              </div>
            ) : env.isIOS ? (
              <div className="pwa-install-steps">
                <div className="pwa-install-step">
                  <span className="pwa-install-step-num">1</span>
                  <div>
                    Tap the <Share2 size={14} style={{ verticalAlign: 'middle' }} /> <strong>Share</strong> button in Safari&apos;s toolbar.
                  </div>
                </div>
                <div className="pwa-install-step">
                  <span className="pwa-install-step-num">2</span>
                  <div>
                    Scroll down and select <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                  </div>
                </div>
              </div>
            ) : (
              <div className="pwa-install-steps">
                <div className="pwa-install-step">
                  <span className="pwa-install-step-num">1</span>
                  <div>
                    {env.isAndroid ? (
                      <>
                        Open Chrome&apos;s menu (<MoreVertical size={14} style={{ verticalAlign: 'middle' }} /> at the top-right corner).
                      </>
                    ) : (
                      <>
                        Click the <strong>Install icon</strong> in the right side of Chrome/Edge&apos;s address bar (or open the browser menu <strong>⋮</strong>).
                      </>
                    )}
                  </div>
                </div>
                <div className="pwa-install-step">
                  <span className="pwa-install-step-num">2</span>
                  <div>
                    Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>) to launch VidyaQuest in standalone full-screen mode.
                  </div>
                </div>
                <p style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)', margin: 0 }}>
                  Note: Chrome hides the automatic one-tap popup if the prompt was recently dismissed or if VidyaQuest is already installed on this device.
                </p>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => dismissInstallPopup(true)}>
                Don&apos;t remind for 3 days
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={closeInstallGuide}>
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default InstallPrompt;
