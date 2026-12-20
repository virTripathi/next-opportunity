import React, { useState, useEffect } from 'react';
import { Cloud, Mail, CheckCircle2, AlertCircle, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { isSafeHttpUrl } from '@nextop/shared-types';
import { api } from '../../api/client';
import { ByokSettingsCard } from './ByokSettingsCard';

interface ProfileConnectionsTabProps {
  onNavigateOutreach?: () => void;
  allowOllama?: boolean;
}

/**
 * Centralized integration settings for Google Drive storage and Gmail outreach sync.
 */
export const ProfileConnectionsTab: React.FC<ProfileConnectionsTabProps> = ({
  onNavigateOutreach,
  allowOllama = true,
}) => {
  const [storageAccounts, setStorageAccounts] = useState<any[]>([]);
  const [gmailState, setGmailState] = useState<{ connected: boolean; email: string | null }>({
    connected: false,
    email: null,
  });
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [isDisconnectingDrive, setIsDisconnectingDrive] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    api
      .getStorageAccounts()
      .then(setStorageAccounts)
      .catch((err: any) => setErrorMessage(err?.message || 'Failed to load storage connections.'));

    if (typeof api.getOutreachQueue === 'function') {
      api
        .getOutreachQueue()
        .then((queue) => {
          setGmailState({
            connected: Boolean(queue?.gmailConnected),
            email: queue?.gmailEmail || null,
          });
        })
        .catch((err: any) =>
          setErrorMessage(err?.message || 'Failed to load Gmail connection status.'),
        );
    }

    const urlParams = new URLSearchParams(window.location.search);
    const driveConnected = urlParams.get('drive_connected');

    if (driveConnected === 'true') {
      window.history.replaceState({}, document.title, '/profile?tab=connections');
      setStatusMessage('Google Drive connected.');
      api
        .getStorageAccounts()
        .then(setStorageAccounts)
        .catch(() => {});
    }
  }, []);

  const handleDisconnectDrive = async () => {
    setIsDisconnectingDrive(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await api.disconnectStorageAccount('google_drive');
      const accounts = await api.getStorageAccounts().catch(() => []);
      setStorageAccounts(accounts);
      setStatusMessage('Google Drive disconnected.');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to disconnect Google Drive.');
    } finally {
      setIsDisconnectingDrive(false);
    }
  };

  const handleConnectDrive = async () => {
    setIsConnectingDrive(true);
    setErrorMessage(null);
    try {
      const returnUrl = `${window.location.origin}/profile?tab=connections`;
      const res = await api.getGoogleAuthUrl(returnUrl);
      if (res?.url && isSafeHttpUrl(res.url)) {
        window.location.href = res.url;
      } else {
        throw new Error(
          res?.url
            ? 'Received unsafe OAuth redirect URL from server.'
            : 'Did not receive OAuth URL from server.',
        );
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not start Google Drive connection.');
      setIsConnectingDrive(false);
    }
  };

  const driveAccount = storageAccounts.find((a) => a.provider === 'google_drive');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {statusMessage && (
        <div
          role="status"
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.25)',
            color: 'var(--status-green-text)',
            fontSize: '0.84rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <CheckCircle2 size={16} />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            color: 'var(--status-red-text)',
            fontSize: '0.84rem',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertCircle size={16} />
          <span>{errorMessage}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle as="h2">Connected Services</CardTitle>
          <CardDescription>
            Optional integrations for document storage and outreach email sync.
          </CardDescription>
        </CardHeader>
        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Cloud size={18} color="var(--accent-primary)" />
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>Google Drive</span>
                  <Badge variant={driveAccount ? 'green' : 'subtle'}>
                    {driveAccount ? 'Connected' : 'Optional'}
                  </Badge>
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-dim)', margin: '2px 0 0' }}>
                  {driveAccount
                    ? `Storing uploaded resumes in ${driveAccount.accountIdentifier || 'Google Drive'}`
                    : 'Store resumes and job dossiers in your personal Google Drive.'}
                </p>
              </div>
            </div>

            {!driveAccount ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleConnectDrive}
                disabled={isConnectingDrive}
              >
                {isConnectingDrive ? 'Connecting...' : 'Connect Drive'}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDisconnectDrive}
                disabled={isDisconnectingDrive}
              >
                {isDisconnectingDrive ? 'Disconnecting...' : 'Disconnect'}
              </Button>
            )}
          </div>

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
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Mail size={18} color="var(--accent-primary)" />
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>Gmail</span>
                  <Badge variant={gmailState.connected ? 'green' : 'subtle'}>
                    {gmailState.connected
                      ? 'Connected'
                      : gmailState.email
                        ? 'Reconnect required'
                        : 'Not connected'}
                  </Badge>
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-dim)', margin: '2px 0 0' }}>
                  {gmailState.connected && gmailState.email
                    ? `Syncing read-only outreach intake from ${gmailState.email}`
                    : 'Manage read-only Gmail sync inside Outreach.'}
                </p>
              </div>
            </div>

            {onNavigateOutreach && (
              <Button type="button" variant="outline" size="sm" onClick={onNavigateOutreach}>
                Open Outreach <ArrowRight size={13} />
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <ByokSettingsCard allowOllama={allowOllama} />
    </div>
  );
};
