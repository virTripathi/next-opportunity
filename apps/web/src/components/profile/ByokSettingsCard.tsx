import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, Trash2, Unlock, AlertCircle, CheckCircle2 } from 'lucide-react';
import { BYOK_PROVIDERS, DEFAULT_BYOK_MODELS, type ByokProvider } from '@nextop/shared-types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ConfirmButton } from '../ui/confirm-button';
import { Input } from '../ui/input';
import { byokVaultStore, type ByokVaultMeta } from '../../crypto/byok-vault.store';

const PROVIDER_LABELS: Record<ByokProvider, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  ollama: 'Ollama (Local)',
};

export const ByokSettingsCard: React.FC = () => {
  const [vaultMeta, setVaultMeta] = useState<ByokVaultMeta | null>(null);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(byokVaultStore.isUnlocked());
  const [isEditing, setIsEditing] = useState<boolean>(false);

  const [provider, setProvider] = useState<ByokProvider>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(DEFAULT_BYOK_MODELS.gemini);
  const [baseUrl, setBaseUrl] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [unlockPassphrase, setUnlockPassphrase] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const refreshState = async () => {
    setIsUnlocked(byokVaultStore.isUnlocked());
    const meta = await byokVaultStore.getVaultMeta().catch(() => null);
    setVaultMeta(meta);
  };

  useEffect(() => {
    void refreshState();
    return byokVaultStore.subscribe(() => {
      void refreshState();
    });
  }, []);

  const handleProviderChange = (next: ByokProvider) => {
    setProvider(next);
    setModel(DEFAULT_BYOK_MODELS[next]);
    if (next !== 'ollama') {
      setBaseUrl('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      await byokVaultStore.saveAndUnlock(
        {
          provider,
          apiKey: apiKey.trim(),
          model: model.trim() || undefined,
          baseUrl: baseUrl.trim() || undefined,
        },
        passphrase,
      );
      setApiKey('');
      setPassphrase('');
      setIsEditing(false);
      setStatus('Encrypted key saved in browser storage and unlocked for this session.');
      await refreshState();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to encrypt API key.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      await byokVaultStore.unlock(unlockPassphrase);
      setUnlockPassphrase('');
      setStatus('API key unlocked in memory for this browser session.');
      await refreshState();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Incorrect passphrase.');
    } finally {
      setBusy(false);
    }
  };

  const handleLock = () => {
    byokVaultStore.lockVault();
    setStatus('API key locked and cleared from memory.');
    setError(null);
  };

  const handleRemove = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await byokVaultStore.removeVault();
      setIsEditing(false);
      setStatus('Encrypted key removed from this browser.');
      await refreshState();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to remove key.');
    } finally {
      setBusy(false);
    }
  };

  const activeCreds = byokVaultStore.getUnlockedCredentials();
  const showForm = !vaultMeta || isEditing;

  return (
    <Card>
      <CardHeader>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <CardTitle as="h2" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <KeyRound size={17} color="var(--accent-primary)" />
              <span>Browser AI Key (BYOK)</span>
            </CardTitle>
            <CardDescription>
              Encrypted in your browser using PBKDF2 + AES-256-GCM and sent only with your
              authenticated requests. Never stored on the server.
            </CardDescription>
          </div>
          <Badge variant={isUnlocked ? 'green' : vaultMeta ? 'outline' : 'subtle'}>
            {isUnlocked ? 'Unlocked' : vaultMeta ? 'Locked' : 'Not configured'}
          </Badge>
        </div>
      </CardHeader>

      <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {status && (
          <div
            role="status"
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              backgroundColor: 'rgba(16, 185, 129, 0.1)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              color: 'var(--status-green-text)',
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <CheckCircle2 size={15} />
            <span>{status}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            style={{
              padding: '8px 12px',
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

        {vaultMeta && !showForm && isUnlocked && activeCreds && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              padding: 14,
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-card-subtle)',
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                {PROVIDER_LABELS[activeCreds.provider]}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: 2 }}>
                Model: {activeCreds.model || DEFAULT_BYOK_MODELS[activeCreds.provider]}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button type="button" variant="outline" size="sm" onClick={handleLock}>
                <Lock size={13} /> Lock
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsEditing(true)}
              >
                Replace Key
              </Button>
              <ConfirmButton
                variant="button"
                triggerLabel="Remove saved API key"
                confirmLabel="Confirm Delete"
                disabled={busy}
                onConfirm={handleRemove}
              >
                <Trash2 size={13} /> Remove
              </ConfirmButton>
            </div>
          </div>
        )}

        {vaultMeta && !showForm && !isUnlocked && (
          <form
            onSubmit={handleUnlock}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: 14,
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-card-subtle)',
            }}
          >
            <div style={{ fontSize: '0.84rem', color: 'var(--text-dim)' }}>
              Saved provider:{' '}
              <strong>
                {vaultMeta.providerHint ? PROVIDER_LABELS[vaultMeta.providerHint] : 'Configured'}
              </strong>
              {vaultMeta.modelHint ? ` (${vaultMeta.modelHint})` : ''}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Input
                type="password"
                value={unlockPassphrase}
                onChange={(e) => setUnlockPassphrase(e.target.value)}
                placeholder="Enter vault passphrase to unlock"
                aria-label="Vault passphrase"
                style={{ flex: 1, minWidth: 220 }}
                required
              />
              <Button type="submit" size="sm" disabled={busy}>
                <Unlock size={13} /> {busy ? 'Unlocking...' : 'Unlock'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsEditing(true)}
              >
                Replace
              </Button>
              <ConfirmButton
                variant="button"
                triggerLabel="Remove saved API key"
                confirmLabel="Confirm Delete"
                disabled={busy}
                onConfirm={handleRemove}
              >
                <Trash2 size={13} /> Remove
              </ConfirmButton>
            </div>
          </form>
        )}

        {showForm && (
          <form
            onSubmit={handleSave}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              padding: 14,
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-card-subtle)',
            }}
          >
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: 10,
              }}
            >
              <label
                style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}
              >
                <span style={{ fontWeight: 600 }}>Provider</span>
                <select
                  value={provider}
                  onChange={(e) => handleProviderChange(e.target.value as ByokProvider)}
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
              </label>

              <label
                style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}
              >
                <span style={{ fontWeight: 600 }}>Model</span>
                <Input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={DEFAULT_BYOK_MODELS[provider]}
                  aria-label="Model"
                />
              </label>
            </div>

            {provider !== 'ollama' ? (
              <label
                style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}
              >
                <span style={{ fontWeight: 600 }}>API Key</span>
                <Input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Paste your provider API key"
                  aria-label="API Key"
                  required
                />
              </label>
            ) : (
              <label
                style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}
              >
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

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
              <span style={{ fontWeight: 600 }}>Local Encryption Passphrase</span>
              <Input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Min 4 characters to encrypt key in browser"
                aria-label="Local Encryption Passphrase"
                minLength={4}
                required
              />
            </label>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              {vaultMeta && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsEditing(false);
                    setError(null);
                  }}
                >
                  Cancel
                </Button>
              )}
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? 'Encrypting...' : 'Encrypt & Unlock'}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
};
