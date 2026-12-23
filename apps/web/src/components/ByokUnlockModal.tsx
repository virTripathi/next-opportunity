import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, Lock, X } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { byokVaultStore } from '../crypto/byok-vault.store';
import { ByokCredentialsForm } from './profile/ByokCredentialsForm';

interface ByokUnlockModalProps {
  open: boolean;
  allowOllama?: boolean;
  onUnlocked: () => void;
  onCancel: () => void;
}

export const ByokUnlockModal: React.FC<ByokUnlockModalProps> = ({
  open,
  allowOllama = true,
  onUnlocked,
  onCancel,
}) => {
  const [hasPassphraseVault, setHasPassphraseVault] = useState<boolean | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      if (previousFocusRef.current) {
        const prev = previousFocusRef.current;
        previousFocusRef.current = null;
        prev.focus();
      }
      return;
    }

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setError(null);
    setPassphrase('');
    setHasPassphraseVault(null);

    let cancelled = false;
    void (async () => {
      const autoUnlocked = await byokVaultStore.hydrateAutoUnlock();
      if (cancelled) return;
      if (autoUnlocked) {
        onUnlocked();
        return;
      }
      const meta = await byokVaultStore.getVaultMeta();
      if (cancelled) return;
      if (meta?.mode === 'device') {
        setError('Could not unlock the saved device key.');
        return;
      }
      setHasPassphraseVault(meta?.mode === 'passphrase');
    })().catch((err: unknown) => {
      if (!cancelled) setError(err instanceof Error ? err.message : String(err));
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelled = true;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onCancel, onUnlocked]);

  if (!open) return null;

  const handleUnlockExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await byokVaultStore.unlock(passphrase);
      setPassphrase('');
      onUnlocked();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Incorrect passphrase.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        ref={dialogRef}
        style={{
          width: '100%',
          maxWidth: 460,
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 12,
          padding: 20,
          boxShadow: '0 18px 40px rgba(0,0,0,0.28)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
          }}
        >
          <h2
            id="byok-modal-title"
            style={{
              margin: 0,
              fontSize: '1.05rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            {hasPassphraseVault ? <Lock size={16} /> : <KeyRound size={16} />}
            <span>
              {hasPassphraseVault === null
                ? 'Browser API Key'
                : hasPassphraseVault
                  ? 'Unlock Browser API Key'
                  : 'Connect AI Provider Key'}
            </span>
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onCancel}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-dim)',
              cursor: 'pointer',
              padding: 4,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {hasPassphraseVault !== null && (
          <p style={{ margin: '0 0 14px', fontSize: '0.84rem', color: 'var(--text-dim)' }}>
            {hasPassphraseVault
              ? 'Enter your passphrase to unlock your locally encrypted API key for live AI actions.'
              : 'Add your AI provider key. It is encrypted locally in your browser and never stored on the server.'}
          </p>
        )}

        {error && (
          <div
            role="alert"
            style={{
              marginBottom: 12,
              padding: '8px 10px',
              borderRadius: 6,
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: 'var(--status-red-text, #b91c1c)',
              fontSize: '0.82rem',
            }}
          >
            {error}
          </div>
        )}

        {hasPassphraseVault === null ? null : hasPassphraseVault ? (
          <form
            onSubmit={handleUnlockExisting}
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <Input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Vault passphrase"
              aria-label="Vault passphrase"
              autoFocus
              required
            />
            <div
              style={{
                display: 'flex',
                gap: 8,
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <button
                type="button"
                onClick={() => setHasPassphraseVault(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--accent-primary)',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                Use a different key
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button type="button" variant="outline" size="sm" onClick={onCancel}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? 'Unlocking...' : 'Unlock & Continue'}
                </Button>
              </div>
            </div>
          </form>
        ) : (
          <ByokCredentialsForm
            allowOllama={allowOllama}
            submitLabel="Verify & Continue"
            onSaved={() => onUnlocked()}
            onCancel={onCancel}
          />
        )}
      </div>
    </div>
  );
};
