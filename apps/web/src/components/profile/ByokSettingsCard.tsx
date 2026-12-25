import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, Trash2, Unlock, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  BYOK_PROVIDER_CATALOG,
  DEFAULT_BYOK_MODELS,
  type ByokCredentials,
} from '@runglane/shared-types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ConfirmButton } from '../ui/confirm-button';
import { Input } from '../ui/input';
import { byokVaultStore, type ByokVaultMeta } from '../../crypto/byok-vault.store';
import { ByokCredentialsForm } from './ByokCredentialsForm';

interface ByokSettingsCardProps {
  allowOllama?: boolean;
}

export const ByokSettingsCard: React.FC<ByokSettingsCardProps> = ({ allowOllama = true }) => {
  const [vaultMeta, setVaultMeta] = useState<ByokVaultMeta | null>(null);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(byokVaultStore.isUnlocked());
  const [isEditing, setIsEditing] = useState<boolean>(false);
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

  const handleSaved = async (_credentials: ByokCredentials) => {
    setIsEditing(false);
    setError(null);
    setStatus('Encrypted key verified, saved locally in this browser, and unlocked.');
    await refreshState();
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

  const handleAutoUnlock = async () => {
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const ok = await byokVaultStore.hydrateAutoUnlock();
      if (!ok) {
        setError('Could not unlock saved device key. Please re-enter your API key.');
      } else {
        setStatus('API key unlocked for this session.');
      }
      await refreshState();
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
  const vaultModeLabel =
    vaultMeta?.mode === 'passphrase' ? 'Passphrase-locked' : 'Device-encrypted (auto-unlock)';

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
              Encrypted locally in your browser with WebCrypto and sent only with your authenticated
              requests. Never stored on the server.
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
                {BYOK_PROVIDER_CATALOG[activeCreds.provider].label}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: 2 }}>
                Model: {activeCreds.model || DEFAULT_BYOK_MODELS[activeCreds.provider]} ·{' '}
                {vaultModeLabel}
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
          <div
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
                {vaultMeta.providerHint
                  ? BYOK_PROVIDER_CATALOG[vaultMeta.providerHint].label
                  : 'Configured'}
              </strong>
              {vaultMeta.modelHint ? ` (${vaultMeta.modelHint})` : ''} · {vaultModeLabel}
            </div>
            {vaultMeta.mode === 'device' ? (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <Button type="button" size="sm" disabled={busy} onClick={handleAutoUnlock}>
                  <Unlock size={13} /> {busy ? 'Unlocking...' : 'Unlock Key'}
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
            ) : (
              <form
                onSubmit={handleUnlock}
                style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}
              >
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
              </form>
            )}
          </div>
        )}

        {showForm && (
          <div
            style={{
              padding: 14,
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-card-subtle)',
            }}
          >
            <ByokCredentialsForm
              allowOllama={allowOllama}
              submitLabel="Verify & Save Key"
              onSaved={handleSaved}
              onCancel={
                vaultMeta
                  ? () => {
                      setIsEditing(false);
                      setError(null);
                    }
                  : undefined
              }
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
};
