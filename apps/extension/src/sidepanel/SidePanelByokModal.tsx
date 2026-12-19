import React, { useEffect, useId, useState } from 'react';
import { BYOK_PROVIDERS, DEFAULT_BYOK_MODELS, type ByokProvider } from '@nextop/shared-types';
import type { ExtensionByokStatus } from '../background/byok-vault.service';

interface SidePanelByokModalProps {
  onUnlocked: () => void;
  onCancel: () => void;
  onStatusChange?: (status: ExtensionByokStatus) => void;
}

const PROVIDER_LABELS: Record<ByokProvider, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  ollama: 'Ollama (Local)',
};

function sendByokMessage<T>(payload: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      reject(new Error('Extension messaging is unavailable'));
      return;
    }
    chrome.runtime.sendMessage(payload, (res) => {
      const runtimeErr = chrome.runtime.lastError?.message;
      if (runtimeErr) {
        reject(new Error(runtimeErr));
        return;
      }
      if (!res?.success) {
        reject(new Error(res?.error || 'Request failed'));
        return;
      }
      resolve(res.data as T);
    });
  });
}

export const SidePanelByokModal: React.FC<SidePanelByokModalProps> = ({
  onUnlocked,
  onCancel,
  onStatusChange,
}) => {
  const [status, setStatus] = useState<ExtensionByokStatus | null>(null);
  const [editing, setEditing] = useState(false);
  const [provider, setProvider] = useState<ByokProvider>('gemini');
  const [model, setModel] = useState(DEFAULT_BYOK_MODELS.gemini);
  const [apiKey, setApiKey] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unlockPassphraseId = useId();
  const providerId = useId();
  const modelId = useId();
  const apiKeyId = useId();
  const savePassphraseId = useId();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (confirmRemove) {
          setConfirmRemove(false);
        } else {
          onCancel();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [confirmRemove, onCancel]);

  useEffect(() => {
    sendByokMessage<ExtensionByokStatus>({ type: 'BYOK_GET_STATUS' })
      .then((next) => {
        setStatus(next);
        onStatusChange?.(next);
        if (!next.hasVault) {
          setEditing(true);
        }
      })
      .catch(() => {
        setEditing(true);
      });
  }, [onStatusChange]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const next = await sendByokMessage<ExtensionByokStatus>({
        type: 'BYOK_UNLOCK',
        passphrase,
      });
      setStatus(next);
      onStatusChange?.(next);
      setPassphrase('');
      onUnlocked();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Incorrect passphrase.');
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const next = await sendByokMessage<ExtensionByokStatus>({
        type: 'BYOK_SAVE_AND_UNLOCK',
        credentials: {
          provider,
          apiKey: apiKey.trim(),
          model: model.trim() || undefined,
        },
        passphrase,
      });
      setStatus(next);
      onStatusChange?.(next);
      setApiKey('');
      setPassphrase('');
      setEditing(false);
      onUnlocked();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save encrypted key.');
    } finally {
      setBusy(false);
    }
  };

  const handleLock = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await sendByokMessage<ExtensionByokStatus>({ type: 'BYOK_LOCK' });
      setStatus(next);
      onStatusChange?.(next);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to lock key.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await sendByokMessage<ExtensionByokStatus>({ type: 'BYOK_DELETE' });
      setStatus(next);
      onStatusChange?.(next);
      setConfirmRemove(false);
      setEditing(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to remove key.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" role="dialog" aria-label="Browser AI Key">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: '13px', fontWeight: 700 }}>Browser AI Key (BYOK)</h3>
        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
          {status?.unlocked ? 'Unlocked' : status?.hasVault ? 'Locked' : 'Not set'}
        </span>
      </div>

      <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: '6px 0 10px' }}>
        Encrypted locally in Chrome storage with your passphrase. Cleared from session memory on
        lock or sign out.
      </p>

      {error && (
        <div role="alert" className="error-message">
          {error}
        </div>
      )}

      {status?.unlocked && !editing ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: '12px', color: 'var(--text-main)' }}>
            Active: <strong>{status.provider ? PROVIDER_LABELS[status.provider] : 'AI'}</strong>
            {status.model ? ` (${status.model})` : ''}
          </div>
          {confirmRemove ? (
            <div className="btn-group-row" role="group" aria-label="Confirm key removal">
              <button className="btn-danger" type="button" disabled={busy} onClick={handleDelete}>
                {busy ? 'Removing...' : 'Confirm Remove'}
              </button>
              <button
                className="btn-secondary"
                type="button"
                disabled={busy}
                onClick={() => setConfirmRemove(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="btn-group-row">
              <button className="btn-secondary" type="button" disabled={busy} onClick={handleLock}>
                Lock
              </button>
              <button className="btn-secondary" type="button" onClick={() => setEditing(true)}>
                Replace
              </button>
              <button
                className="btn-secondary"
                type="button"
                disabled={busy}
                onClick={() => setConfirmRemove(true)}
              >
                Remove
              </button>
              <button className="btn-primary" type="button" onClick={onCancel}>
                Done
              </button>
            </div>
          )}
        </div>
      ) : status?.hasVault && !editing ? (
        <form onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <label className="input-label" htmlFor={unlockPassphraseId}>
              Passphrase
            </label>
            <input
              id={unlockPassphraseId}
              className="text-input"
              type="password"
              placeholder="Enter passphrase to unlock key"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              required
            />
          </div>
          <div className="btn-group-row">
            <button className="btn-primary" type="submit" disabled={busy}>
              {busy ? 'Unlocking...' : 'Unlock'}
            </button>
            <button className="btn-secondary" type="button" onClick={() => setEditing(true)}>
              Replace
            </button>
            <button className="btn-secondary" type="button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <label className="input-label" htmlFor={providerId}>
              Provider
            </label>
            <select
              id={providerId}
              className="text-input"
              value={provider}
              onChange={(e) => {
                const next = e.target.value as ByokProvider;
                setProvider(next);
                setModel(DEFAULT_BYOK_MODELS[next]);
              }}
            >
              {BYOK_PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABELS[p]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="input-label" htmlFor={modelId}>
              Model
            </label>
            <input
              id={modelId}
              className="text-input"
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={DEFAULT_BYOK_MODELS[provider]}
            />
          </div>
          {provider !== 'ollama' && (
            <div>
              <label className="input-label" htmlFor={apiKeyId}>
                API Key
              </label>
              <input
                id={apiKeyId}
                className="text-input"
                type="password"
                placeholder="Paste provider API key"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                required
              />
            </div>
          )}
          <div>
            <label className="input-label" htmlFor={savePassphraseId}>
              Local Passphrase (min 4 chars)
            </label>
            <input
              id={savePassphraseId}
              className="text-input"
              type="password"
              placeholder="Encrypts key in browser storage"
              minLength={4}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              required
            />
          </div>
          <div className="btn-group-row">
            <button className="btn-primary" type="submit" disabled={busy}>
              {busy ? 'Encrypting...' : 'Encrypt & Unlock'}
            </button>
            <button className="btn-secondary" type="button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
