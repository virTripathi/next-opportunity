import React, { useEffect, useId, useRef, useState } from 'react';
import {
  BYOK_PROVIDER_CATALOG,
  BYOK_PROVIDERS,
  DEFAULT_BYOK_MODELS,
  type ByokCredentials,
  type ByokProvider,
} from '@nextop/shared-types';
import type { ExtensionByokStatus } from '../background/byok-vault.service';

interface SidePanelByokModalProps {
  onUnlocked: () => void;
  onCancel: () => void;
  onStatusChange?: (status: ExtensionByokStatus) => void;
}

const CUSTOM_MODEL_SENTINEL = '__custom__';
const TRANSIENT_CHANNEL_ERR_RE =
  /message channel closed|receiving end does not exist|could not establish connection/i;

function sendByokMessage<T>(payload: Record<string, unknown>, attempt = 0): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      reject(new Error('Extension messaging is unavailable'));
      return;
    }
    try {
      chrome.runtime.sendMessage(payload, (res) => {
        const runtimeErr = chrome.runtime?.lastError?.message;
        if (runtimeErr) {
          if (attempt === 0 && TRANSIENT_CHANNEL_ERR_RE.test(runtimeErr)) {
            setTimeout(() => {
              sendByokMessage<T>(payload, 1).then(resolve, reject);
            }, 150);
            return;
          }
          const displayError = /message channel closed/i.test(runtimeErr)
            ? 'Extension background worker restarted during request. Please try again.'
            : runtimeErr;
          reject(new Error(displayError));
          return;
        }
        if (!res?.success) {
          reject(new Error(res?.error || 'Request failed'));
          return;
        }
        resolve(res.data as T);
      });
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Extension messaging failed'));
    }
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
  const [selectedModelOption, setSelectedModelOption] = useState(DEFAULT_BYOK_MODELS.gemini);
  const [customModel, setCustomModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [usePassphrase, setUsePassphrase] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyStage, setBusyStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unlockPassphraseId = useId();
  const providerId = useId();
  const modelId = useId();
  const customModelId = useId();
  const apiKeyId = useId();
  const baseUrlId = useId();
  const savePassphraseId = useId();
  const onCancelRef = useRef(onCancel);
  const onStatusChangeRef = useRef(onStatusChange);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (confirmRemove) {
          setConfirmRemove(false);
        } else {
          onCancelRef.current();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [confirmRemove]);

  useEffect(() => {
    let cancelled = false;
    sendByokMessage<ExtensionByokStatus>({ type: 'BYOK_GET_STATUS' })
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        onStatusChangeRef.current?.(next);
        if (!next.hasVault) {
          setEditing(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEditing(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const info = BYOK_PROVIDER_CATALOG[provider];
  const resolvedModel =
    selectedModelOption === CUSTOM_MODEL_SENTINEL
      ? customModel.trim() || DEFAULT_BYOK_MODELS[provider]
      : selectedModelOption;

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

    const credentials: ByokCredentials = {
      provider,
      apiKey: apiKey.trim(),
      model: resolvedModel || undefined,
      baseUrl: provider === 'ollama' && baseUrl.trim() ? baseUrl.trim() : undefined,
    };

    try {
      setBusyStage('Verifying key...');
      await sendByokMessage({
        type: 'BYOK_VERIFY_KEY',
        credentials,
      });

      setBusyStage('Saving locally...');
      const next = usePassphrase
        ? await sendByokMessage<ExtensionByokStatus>({
            type: 'BYOK_SAVE_AND_UNLOCK',
            credentials,
            passphrase,
          })
        : await sendByokMessage<ExtensionByokStatus>({
            type: 'BYOK_SAVE_DEVICE_AND_UNLOCK',
            credentials,
          });
      setStatus(next);
      onStatusChange?.(next);
      setApiKey('');
      setPassphrase('');
      setEditing(false);
      onUnlocked();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to verify or save API key.');
    } finally {
      setBusy(false);
      setBusyStage(null);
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
        Encrypted locally in Chrome with WebCrypto. Never stored on the server.
      </p>

      {error && (
        <div role="alert" className="error-message">
          {error}
        </div>
      )}

      {status?.unlocked && !editing ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: '12px', color: 'var(--text-main)' }}>
            Active:{' '}
            <strong>{status.provider ? BYOK_PROVIDER_CATALOG[status.provider].label : 'AI'}</strong>
            {status.model ? ` (${status.model})` : ''}
            {status.mode === 'passphrase' ? ' · Passphrase-locked' : ' · Device-encrypted'}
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
                setSelectedModelOption(DEFAULT_BYOK_MODELS[next]);
                setCustomModel('');
                if (next !== 'ollama') setBaseUrl('');
              }}
            >
              {BYOK_PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {BYOK_PROVIDER_CATALOG[p].label}
                </option>
              ))}
            </select>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '11px',
              gap: 8,
            }}
          >
            <a
              href={info.keyConsoleUrl}
              target="_blank"
              rel="noreferrer"
              style={{ color: 'var(--accent-text)', textDecoration: 'none', fontWeight: 600 }}
            >
              {info.requiresApiKey ? `Get ${info.label} API key ↗` : `Download ${info.label} ↗`}
            </a>
            {info.guideVideoUrl && (
              <a
                href={info.guideVideoUrl}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--text-muted)', textDecoration: 'none' }}
              >
                Watch guide ↗
              </a>
            )}
          </div>

          <div>
            <label className="input-label" htmlFor={modelId}>
              Model
            </label>
            <select
              id={modelId}
              className="text-input"
              value={selectedModelOption}
              onChange={(e) => setSelectedModelOption(e.target.value)}
            >
              {info.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.recommended ? `${m.label} (Recommended)` : m.label}
                </option>
              ))}
              <option value={CUSTOM_MODEL_SENTINEL}>Custom model ID...</option>
            </select>
          </div>

          {selectedModelOption === CUSTOM_MODEL_SENTINEL && (
            <div>
              <label className="input-label" htmlFor={customModelId}>
                Custom Model ID
              </label>
              <input
                id={customModelId}
                className="text-input"
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder={DEFAULT_BYOK_MODELS[provider]}
              />
            </div>
          )}

          {info.requiresApiKey ? (
            <div>
              <label className="input-label" htmlFor={apiKeyId}>
                API Key
              </label>
              <input
                id={apiKeyId}
                className="text-input"
                type="password"
                placeholder={`Paste ${info.label} API key`}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                required
              />
            </div>
          ) : (
            <div>
              <label className="input-label" htmlFor={baseUrlId}>
                Ollama Base URL (optional)
              </label>
              <input
                id={baseUrlId}
                className="text-input"
                type="url"
                placeholder="http://127.0.0.1:11434"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </div>
          )}

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '11px',
              color: 'var(--text-muted)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={usePassphrase}
              onChange={(e) => {
                setUsePassphrase(e.target.checked);
                if (!e.target.checked) setPassphrase('');
              }}
            />
            <span>Require passphrase on restart</span>
          </label>

          {usePassphrase && (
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
          )}

          <div className="btn-group-row">
            <button className="btn-primary" type="submit" disabled={busy}>
              {busy ? busyStage || 'Saving...' : 'Verify & Save'}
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
