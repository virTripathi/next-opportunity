import React, { useEffect, useId, useRef } from 'react';
import { useDialogFocus } from './useDialogFocus';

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
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogFocus(dialogRef);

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
    <div
      ref={dialogRef}
      className="card"
      role="dialog"
      aria-modal="true"
      aria-label="Sign In to runglane"
    >
      <div className="sp-row-between">
        <h3 className="sp-heading-sm">Sign In to runglane</h3>
        <span className="sp-meta-xs">{apiHostLabel}</span>
      </div>
      {loginError && (
        <div role="alert" className="error-message">
          {loginError}
        </div>
      )}
      <form onSubmit={onSubmit} className="sp-stack-md">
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
          <div className="sp-text-center">
            <a
              href={`${safeWebBaseUrl}/?connect_extension=1`}
              target="_blank"
              rel="noreferrer"
              className="sp-link-inline"
            >
              Connect or create account via Web App ↗
            </a>
          </div>
        )}
      </form>
    </div>
  );
};
