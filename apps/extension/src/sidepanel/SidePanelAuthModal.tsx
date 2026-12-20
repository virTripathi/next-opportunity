import React, { useEffect, useId } from 'react';

interface SidePanelAuthModalProps {
  apiHostLabel: string;
  loginError: string | null;
  loginEmail: string;
  setLoginEmail: (val: string) => void;
  loginPassword: string;
  setLoginPassword: (val: string) => void;
  isLoggingIn: boolean;
  safeWebBaseUrl: string | null;
  onSubmit: (e?: React.FormEvent) => void;
  onCancel: () => void;
}

/**
 * Login form panel displayed inside the extension SidePanel.
 */
export const SidePanelAuthModal: React.FC<SidePanelAuthModalProps> = ({
  apiHostLabel,
  loginError,
  loginEmail,
  setLoginEmail,
  loginPassword,
  setLoginPassword,
  isLoggingIn,
  safeWebBaseUrl,
  onSubmit,
  onCancel,
}) => {
  const emailId = useId();
  const passwordId = useId();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  return (
    <div className="card" role="dialog" aria-label="Sign In to nextop">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: '13px', fontWeight: 700 }}>Sign In to nextop</h3>
        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{apiHostLabel}</span>
      </div>
      {loginError && (
        <div role="alert" className="error-message">
          {loginError}
        </div>
      )}
      <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div>
          <label className="input-label" htmlFor={emailId}>
            Email
          </label>
          <input
            id={emailId}
            className="text-input"
            type="email"
            placeholder="you@example.com"
            value={loginEmail}
            onChange={(e) => setLoginEmail(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="input-label" htmlFor={passwordId}>
            Password
          </label>
          <input
            id={passwordId}
            className="text-input"
            type="password"
            placeholder="••••••••"
            value={loginPassword}
            onChange={(e) => setLoginPassword(e.target.value)}
            required
          />
        </div>
        <div className="btn-group-row">
          <button className="btn-primary" type="submit" disabled={isLoggingIn}>
            {isLoggingIn ? 'Signing in...' : 'Sign In'}
          </button>
          <button className="btn-secondary" type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
        {safeWebBaseUrl && (
          <div style={{ textAlign: 'center', marginTop: 2 }}>
            <a
              href={`${safeWebBaseUrl}/?connect_extension=1`}
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: '11px', color: 'var(--accent-text)', textDecoration: 'none' }}
            >
              Connect or create account via Web App ↗
            </a>
          </div>
        )}
      </form>
    </div>
  );
};
