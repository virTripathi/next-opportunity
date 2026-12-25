import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FolderOpen, Link2, RefreshCw } from 'lucide-react';
import { normalizeNetworkFetchError } from '@runglane/shared-types';
import { api } from '../api/client';
import { byokVaultStore } from '../crypto/byok-vault.store';
import {
  connectExtensionWithCode,
  detectExtensionVariant,
  type ExtensionBuildVariant,
  type ExtensionMeta,
  PINNED_EXTENSION_ID,
  pingExtension,
  syncExtensionByok,
} from '../utils/extension-bridge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';

interface ExtensionDownloadViewProps {
  user: { id: string; email: string } | null;
  onRequestSignIn: () => void;
}

interface MetaLoadState {
  variant: ExtensionBuildVariant;
  meta: ExtensionMeta | null;
  error: string | null;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export const ExtensionDownloadView: React.FC<ExtensionDownloadViewProps> = ({
  user,
  onRequestSignIn,
}) => {
  const detectedVariant = detectExtensionVariant();
  const [variant, setVariant] = useState<ExtensionBuildVariant>(detectedVariant);
  const [metaState, setMetaState] = useState<MetaLoadState | null>(null);

  const [installedVersion, setInstalledVersion] = useState<string | null>(null);
  const [checkingInstall, setCheckingInstall] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectedEmail, setConnectedEmail] = useState<string | null>(null);
  const [byokSynced, setByokSynced] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const metaLoading = !metaState || metaState.variant !== variant;
  const meta = !metaLoading ? metaState.meta : null;
  const metaError = !metaLoading ? metaState.error : null;

  const archiveName = `runglane-extension-${variant}.zip`;
  const downloadHref = `/downloads/${archiveName}`;
  const metaHref = `/downloads/extension-meta-${variant}.json`;

  const checkInstalled = async () => {
    setCheckingInstall(true);
    try {
      const status = await pingExtension();
      setInstalledVersion(status.installed ? status.version || 'installed' : null);
    } finally {
      setCheckingInstall(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    fetch(metaHref, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Extension metadata unavailable for ${variant} (HTTP ${res.status})`);
        }
        const contentType = res.headers?.get?.('content-type');
        if (contentType && !contentType.toLowerCase().includes('application/json')) {
          throw new Error(
            `Extension metadata unavailable for ${variant} (received ${contentType} instead of JSON). Check the available versions in Build details.`,
          );
        }
        try {
          return (await res.json()) as ExtensionMeta;
        } catch {
          throw new Error(
            `Extension metadata unavailable for ${variant} (invalid JSON manifest). Check the available versions in Build details.`,
          );
        }
      })
      .then((data) => {
        if (!cancelled) {
          const configuredApi = import.meta.env.VITE_API_URL;
          if (
            (data.variant && data.variant !== variant) ||
            data.extensionId !== PINNED_EXTENSION_ID ||
            (data.fileName && data.fileName !== archiveName) ||
            (data.webOrigin && variant === 'cloud' && data.webOrigin !== window.location.origin) ||
            (data.apiOrigin &&
              configuredApi &&
              new URL(configuredApi, window.location.origin).origin !== data.apiOrigin)
          ) {
            throw new Error(
              `The ${variant} build doesn't match this installation. Check the extension ID and server addresses in Build details.`,
            );
          }
          setMetaState({ variant, meta: data, error: null });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const normalized = normalizeNetworkFetchError(err);
          setMetaState({
            variant,
            meta: null,
            error:
              normalized instanceof Error
                ? normalized.message
                : 'Unable to load extension release metadata.',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [metaHref, variant, archiveName]);

  useEffect(() => {
    let cancelled = false;
    void pingExtension().then((status) => {
      if (!cancelled) {
        setInstalledVersion(status.installed ? status.version || 'installed' : null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleConnectExtension = async () => {
    setConnectedEmail(null);
    setConnecting(true);
    setConnectError(null);
    setByokSynced(false);
    try {
      const { code } = await api.createExtensionHandoffCode();
      const connectedUser = await connectExtensionWithCode(code);
      setConnectedEmail(connectedUser.email);
      if (user?.id) {
        const syncPayload = await byokVaultStore.exportForExtension(user.id);
        if (syncPayload) {
          await syncExtensionByok(syncPayload);
          setByokSynced(true);
        }
      }
      setInstalledVersion((prev) => prev || meta?.version || 'installed');
    } catch (err) {
      setConnectError(
        err instanceof Error
          ? err.message
          : 'Failed to connect installed Chrome extension. Verify it is loaded in chrome://extensions.',
      );
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div
      style={{ maxWidth: 820, margin: '28px auto', padding: '0 20px', display: 'grid', gap: 20 }}
    >
      <Card>
        <CardHeader>
          <CardTitle as="h2">Chrome Extension</CardTitle>
          <CardDescription>
            Download the extension for this site, then install it in Chrome on your computer.
          </CardDescription>
        </CardHeader>

        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {metaError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: 'var(--status-red-text)',
                fontSize: '0.86rem',
              }}
            >
              {metaError}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              padding: '14px 16px',
              borderRadius: 10,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-card-subtle, rgba(148, 163, 184, 0.06))',
            }}
          >
            {meta && !metaError ? (
              <a
                href={downloadHref}
                download={archiveName}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 16px',
                  borderRadius: 8,
                  backgroundColor: 'var(--accent-button-bg, #4f46e5)',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: '0.88rem',
                  textDecoration: 'none',
                }}
              >
                <Download size={15} />
                <span>Download Extension (.zip)</span>
              </a>
            ) : (
              <Button type="button" disabled>
                <Download size={15} style={{ marginRight: 6 }} />
                {metaLoading ? 'Checking Build...' : 'Build Unavailable'}
              </Button>
            )}
          </div>
          <details>
            <summary style={{ cursor: 'pointer' }}>Build details and other versions</summary>
            <div
              role="group"
              aria-label="Extension build target"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <span style={{ fontSize: '0.84rem', color: 'var(--text-dim)' }}>
                Auto-selected for this host: <strong>{detectedVariant}</strong>
              </span>
              <div style={{ display: 'inline-flex', gap: 6 }}>
                {(['local', 'cloud'] as const).map((option) => (
                  <Button
                    key={option}
                    type="button"
                    size="sm"
                    variant={variant === option ? 'default' : 'outline'}
                    aria-pressed={variant === option}
                    onClick={() => setVariant(option)}
                  >
                    {option === 'local' ? 'Local' : 'Cloud'}
                  </Button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--text-main)' }}>
                {archiveName}
              </span>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                {metaLoading
                  ? 'Loading build details...'
                  : meta
                    ? `Version ${meta.version} · ${formatBytes(meta.sizeBytes)} · ID ${meta.extensionId || PINNED_EXTENSION_ID}${meta.apiOrigin ? ` · API ${meta.apiOrigin}` : ''}`
                    : 'Build metadata unavailable'}
              </span>
            </div>
          </details>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h3
              style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}
            >
              Installation Steps
            </h3>
            <ol
              style={{
                margin: 0,
                paddingLeft: 20,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                fontSize: '0.88rem',
                color: 'var(--text-main)',
                lineHeight: 1.5,
              }}
            >
              <li>
                Extract <code>{archiveName}</code> to a permanent folder on your computer (do not
                move or delete that folder afterward).
              </li>
              <li>
                Open <code>chrome://extensions</code> in Google Chrome.
              </li>
              <li>
                Turn on <strong>Developer mode</strong> in the top-right corner.
              </li>
              <li>
                Click <strong>Load unpacked</strong> and select the extracted folder containing{' '}
                <code>manifest.json</code>.
              </li>
            </ol>
            <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: 'var(--text-dim)' }}>
              Chrome blocks direct <code>.crx</code> installs outside the Chrome Web Store, so
              unpacked installation via Developer mode is required. To update later, download and
              extract the latest zip over the same folder and click Reload in{' '}
              <code>chrome://extensions</code>.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div>
              <CardTitle as="h3">Connect Installed Extension</CardTitle>
              <CardDescription>
                Link your signed-in web session to the Chrome extension in one click, or sign in
                directly inside the extension side panel.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={checkInstalled}
              disabled={checkingInstall}
            >
              <RefreshCw size={13} style={{ marginRight: 6 }} />
              {checkingInstall ? 'Checking...' : 'Check Status'}
            </Button>
          </div>
        </CardHeader>

        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}>
            <FolderOpen size={15} style={{ color: 'var(--text-dim)' }} />
            <span style={{ color: 'var(--text-main)' }}>
              {installedVersion
                ? `Extension detected in Chrome (v${installedVersion}).`
                : 'Extension not detected yet on this browser (install it above, then click Check Status).'}
            </span>
          </div>

          {connectedEmail && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 8,
                backgroundColor: 'rgba(16, 185, 129, 0.12)',
                border: '1px solid rgba(16, 185, 129, 0.3)',
                color: 'var(--status-green-text)',
                fontSize: '0.86rem',
                fontWeight: 600,
              }}
            >
              <CheckCircle2 size={15} />
              <span>
                Extension connected as {connectedEmail}
                {byokSynced ? ' (AI key synced).' : '.'}
              </span>
            </div>
          )}

          {connectError && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: 'var(--status-red-text)',
                fontSize: '0.86rem',
              }}
            >
              {connectError}
            </div>
          )}

          <div>
            {user ? (
              <Button type="button" onClick={handleConnectExtension} disabled={connecting}>
                <Link2 size={14} style={{ marginRight: 6 }} />
                {connecting ? 'Connecting...' : 'Connect Extension'}
              </Button>
            ) : (
              <Button type="button" onClick={onRequestSignIn}>
                Sign in to connect extension
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
