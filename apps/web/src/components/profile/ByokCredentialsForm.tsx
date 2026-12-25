import React, { useState } from 'react';
import { ExternalLink, PlayCircle, AlertCircle } from 'lucide-react';
import {
  BYOK_PROVIDER_CATALOG,
  BYOK_PROVIDERS,
  DEFAULT_BYOK_MODELS,
  type ByokCredentials,
  type ByokProvider,
} from '@runglane/shared-types';
import { api } from '../../api/client';
import { byokVaultStore } from '../../crypto/byok-vault.store';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

interface ByokCredentialsFormProps {
  allowOllama?: boolean;
  submitLabel?: string;
  cancelLabel?: string;
  onSaved: (credentials: ByokCredentials) => void | Promise<void>;
  onCancel?: () => void;
  verifyBeforeSave?: boolean;
}

const CUSTOM_MODEL_SENTINEL = '__custom__';

/**
 * Shared client-side BYOK setup form with provider console links, curated model selection,
 * live key verification, and zero-passphrase WebCrypto device encryption by default.
 */
export const ByokCredentialsForm: React.FC<ByokCredentialsFormProps> = ({
  allowOllama = true,
  submitLabel = 'Verify & Save Key',
  cancelLabel = 'Cancel',
  onSaved,
  onCancel,
  verifyBeforeSave = true,
}) => {
  const visibleProviders = allowOllama
    ? BYOK_PROVIDERS
    : BYOK_PROVIDERS.filter((p) => p !== 'ollama');

  const [provider, setProvider] = useState<ByokProvider>('gemini');
  const [selectedModelOption, setSelectedModelOption] = useState<string>(
    DEFAULT_BYOK_MODELS.gemini,
  );
  const [customModel, setCustomModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [usePassphrase, setUsePassphrase] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyStage, setBusyStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const info = BYOK_PROVIDER_CATALOG[provider];
  const resolvedModel =
    selectedModelOption === CUSTOM_MODEL_SENTINEL
      ? customModel.trim() || DEFAULT_BYOK_MODELS[provider]
      : selectedModelOption;

  const handleProviderChange = (next: ByokProvider) => {
    setProvider(next);
    setSelectedModelOption(DEFAULT_BYOK_MODELS[next]);
    setCustomModel('');
    setError(null);
    if (next !== 'ollama') {
      setBaseUrl('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const credentials: ByokCredentials = {
      provider,
      apiKey: apiKey.trim(),
      model: resolvedModel || undefined,
      baseUrl: provider === 'ollama' && baseUrl.trim() ? baseUrl.trim() : undefined,
    };

    if (info.requiresApiKey && !credentials.apiKey) {
      setError(`Please paste your ${info.label} API key.`);
      return;
    }
    if (usePassphrase && passphrase.length < 4) {
      setError('Passphrase must be at least 4 characters.');
      return;
    }

    setBusy(true);
    try {
      if (verifyBeforeSave && typeof api.verifyByokKey === 'function') {
        setBusyStage('Verifying key...');
        await api.verifyByokKey(credentials);
      }

      setBusyStage('Encrypting locally...');
      if (usePassphrase) {
        await byokVaultStore.saveAndUnlock(credentials, passphrase);
      } else {
        await byokVaultStore.saveDeviceBoundAndUnlock(credentials);
      }

      setApiKey('');
      setPassphrase('');
      await onSaved(credentials);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to verify or save API key.');
    } finally {
      setBusy(false);
      setBusyStage(null);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {error && (
        <div
          role="alert"
          style={{
            padding: '9px 12px',
            borderRadius: 8,
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            color: 'var(--status-red-text)',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      <div>
        <div
          style={{
            fontSize: '0.8rem',
            fontWeight: 600,
            color: 'var(--text-main)',
            marginBottom: 8,
          }}
        >
          Choose AI provider
        </div>
        <div
          role="radiogroup"
          aria-label="AI Provider"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
            gap: 8,
          }}
        >
          {visibleProviders.map((p) => {
            const item = BYOK_PROVIDER_CATALOG[p];
            const selected = provider === p;
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => handleProviderChange(p)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: selected
                    ? '1.5px solid var(--accent-primary)'
                    : '1px solid var(--border-subtle)',
                  backgroundColor: selected ? 'rgba(79, 70, 229, 0.08)' : 'var(--bg-card-subtle)',
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                  fontSize: '0.84rem',
                  fontWeight: selected ? 700 : 500,
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          padding: '9px 12px',
          borderRadius: 8,
          border: '1px solid var(--border-subtle)',
          backgroundColor: 'var(--bg-card-subtle)',
          fontSize: '0.81rem',
        }}
      >
        <a
          href={info.keyConsoleUrl}
          target="_blank"
          rel="noreferrer"
          style={{
            color: 'var(--accent-primary)',
            fontWeight: 600,
            textDecoration: 'none',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
          }}
        >
          <span>
            {info.requiresApiKey ? `Get ${info.label} API key` : `Download ${info.label}`}
          </span>
          <ExternalLink size={13} />
        </a>

        {info.guideVideoUrl && (
          <a
            href={info.guideVideoUrl}
            target="_blank"
            rel="noreferrer"
            style={{
              color: 'var(--text-dim)',
              fontWeight: 500,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <PlayCircle size={13} />
            <span>Watch setup guide</span>
          </a>
        )}
      </div>

      {info.requiresApiKey ? (
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
          <span style={{ fontWeight: 600 }}>API Key</span>
          <Input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={`Paste your ${info.label} API key`}
            aria-label="API Key"
            required
          />
        </label>
      ) : (
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
          <span style={{ fontWeight: 600 }}>Ollama Base URL (optional)</span>
          <Input
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="http://127.0.0.1:11434"
            aria-label="Ollama Base URL"
          />
        </label>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
          <span style={{ fontWeight: 600 }}>Model</span>
          <select
            aria-label="Model"
            value={selectedModelOption}
            onChange={(e) => setSelectedModelOption(e.target.value)}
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
            {info.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.recommended ? `${m.label} (Recommended)` : m.label}
              </option>
            ))}
            <option value={CUSTOM_MODEL_SENTINEL}>Custom model ID...</option>
          </select>
        </label>

        {selectedModelOption === CUSTOM_MODEL_SENTINEL && (
          <Input
            type="text"
            value={customModel}
            onChange={(e) => setCustomModel(e.target.value)}
            placeholder={DEFAULT_BYOK_MODELS[provider]}
            aria-label="Custom model ID"
          />
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: '0.8rem',
            color: 'var(--text-dim)',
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
          <span>Require a passphrase to unlock on reload (for shared computers)</span>
        </label>

        {usePassphrase && (
          <Input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Local passphrase (min 4 characters)"
            aria-label="Local Encryption Passphrase"
            minLength={4}
            required
          />
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
        {onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? busyStage || 'Saving...' : submitLabel}
        </Button>
      </div>
    </form>
  );
};
