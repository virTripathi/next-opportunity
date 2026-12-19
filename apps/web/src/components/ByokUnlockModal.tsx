import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, Lock, X } from 'lucide-react';
import { BYOK_PROVIDERS, DEFAULT_BYOK_MODELS, type ByokProvider } from '@nextop/shared-types';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { byokVaultStore } from '../crypto/byok-vault.store';

interface ByokUnlockModalProps {
  open: boolean;
  onUnlocked: () => void;
  onCancel: () => void;
}

const PROVIDER_LABELS: Record<ByokProvider, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  ollama: 'Ollama (Local)',
};

export const ByokUnlockModal: React.FC<ByokUnlockModalProps> = ({ open, onUnlocked, onCancel }) => {
  const [hasVault, setHasVault] = useState<boolean>(false);
  const [provider, setProvider] = useState<ByokProvider>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(DEFAULT_BYOK_MODELS.gemini);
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
    setApiKey('');
    void byokVaultStore
      .hasSavedVault()
      .then(setHasVault)
      .catch(() => setHasVault(false));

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
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel]);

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

  const handleCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await byokVaultStore.saveAndUnlock(
        {
          provider,
          apiKey: apiKey.trim(),
          model: model.trim() || undefined,
        },
        passphrase,
      );
      setPassphrase('');
      setApiKey('');
      onUnlocked();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save encrypted API key.');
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
          maxWidth: 440,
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
            {hasVault ? <Lock size={16} /> : <KeyRound size={16} />}
            <span>{hasVault ? 'Unlock Browser API Key' : 'Configure Browser API Key'}</span>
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

        <p style={{ margin: '0 0 14px', fontSize: '0.84rem', color: 'var(--text-dim)' }}>
          {hasVault
            ? 'Enter your passphrase to unlock your locally encrypted API key for live AI actions.'
            : 'Add your AI provider key. It is encrypted locally in your browser and never stored on the server.'}
        </p>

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

        {hasVault ? (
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
                onClick={() => setHasVault(false)}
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
          <form
            onSubmit={handleCreateVault}
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <select
              value={provider}
              onChange={(e) => {
                const next = e.target.value as ByokProvider;
                setProvider(next);
                setModel(DEFAULT_BYOK_MODELS[next]);
              }}
              aria-label="AI Provider"
              style={{
                height: 36,
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-main)',
                padding: '0 10px',
                fontSize: '0.85rem',
              }}
            >
              {BYOK_PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABELS[p]}
                </option>
              ))}
            </select>
            <Input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={DEFAULT_BYOK_MODELS[provider]}
              aria-label="Model"
            />
            {provider !== 'ollama' && (
              <Input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Provider API key"
                aria-label="Provider API key"
                required
              />
            )}
            <Input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Passphrase to encrypt key (min 4 chars)"
              aria-label="Encryption passphrase"
              minLength={4}
              required
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <Button type="button" variant="outline" size="sm" onClick={onCancel}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? 'Encrypting...' : 'Encrypt & Continue'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
