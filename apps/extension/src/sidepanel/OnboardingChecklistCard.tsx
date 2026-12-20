import React from 'react';
import { CheckCircle, Circle, ExternalLink, KeyRound, LogIn } from 'lucide-react';
import {
  BYOK_PROVIDER_CATALOG,
  type ExtensionByokStatusSummary,
  type OnboardingReadiness,
} from '@nextop/shared-types';
import { isSafeHttpUrl } from '@nextop/shared-types/url';

interface OnboardingChecklistCardProps {
  user: { id: string; email: string } | null;
  readiness: OnboardingReadiness | null;
  byokStatus: ExtensionByokStatusSummary | null;
  safeWebBaseUrl: string | null;
  onRequireSignIn: () => void;
  onOpenByokModal: () => void;
}

/**
 * Compact 3-step extension readiness checklist rendered on first run or incomplete setup.
 */
export const OnboardingChecklistCard: React.FC<OnboardingChecklistCardProps> = ({
  user,
  readiness,
  byokStatus,
  safeWebBaseUrl,
  onRequireSignIn,
  onOpenByokModal,
}) => {
  const connectUrl =
    safeWebBaseUrl && isSafeHttpUrl(`${safeWebBaseUrl}/?connect_extension=1`)
      ? `${safeWebBaseUrl}/?connect_extension=1`
      : null;
  const setupUrl =
    safeWebBaseUrl && isSafeHttpUrl(`${safeWebBaseUrl}/setup`) ? `${safeWebBaseUrl}/setup` : null;
  const resumeUrl =
    safeWebBaseUrl && isSafeHttpUrl(`${safeWebBaseUrl}/profile?tab=resume`)
      ? `${safeWebBaseUrl}/profile?tab=resume`
      : null;

  const profileReady = Boolean(readiness?.hasProfileCriteria && readiness?.hasCvDocument);
  const byokUnlocked = Boolean(byokStatus?.unlocked);
  const byokProviderLabel = byokStatus?.provider
    ? BYOK_PROVIDER_CATALOG[byokStatus.provider].label
    : 'AI';

  return (
    <div className="card" style={{ gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-main)' }}>
          Setup Checklist
        </span>
        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
          {user && profileReady ? (byokUnlocked ? 'Ready' : 'Basic mode') : 'Action needed'}
        </span>
      </div>

      {/* 1. Account */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
          paddingBottom: 8,
          borderBottom: '1px solid var(--border-subtle-row)',
        }}
      >
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          {user ? (
            <CheckCircle size={14} color="var(--status-green-text)" style={{ marginTop: 2 }} />
          ) : (
            <Circle size={14} color="var(--text-muted)" style={{ marginTop: 2 }} />
          )}
          <div>
            <div style={{ fontSize: '12px', fontWeight: 600 }}>1. Connect account</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {user ? `Signed in as ${user.email}` : 'Sign in or link from your web session.'}
            </div>
          </div>
        </div>

        {!user && (
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            {connectUrl && (
              <a
                href={connectUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary"
                style={{
                  width: 'auto',
                  padding: '4px 8px',
                  fontSize: '11px',
                  textDecoration: 'none',
                }}
              >
                <ExternalLink size={11} /> Web
              </a>
            )}
            <button
              type="button"
              className="btn-primary"
              style={{ width: 'auto', padding: '4px 9px', fontSize: '11px' }}
              onClick={onRequireSignIn}
            >
              <LogIn size={11} /> Sign In
            </button>
          </div>
        )}
      </div>

      {/* 2. Profile & CV */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
          paddingBottom: 8,
          borderBottom: '1px solid var(--border-subtle-row)',
        }}
      >
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          {user && profileReady ? (
            <CheckCircle size={14} color="var(--status-green-text)" style={{ marginTop: 2 }} />
          ) : (
            <Circle size={14} color="var(--text-muted)" style={{ marginTop: 2 }} />
          )}
          <div>
            <div style={{ fontSize: '12px', fontWeight: 600 }}>2. Profile &amp; resume</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {!user
                ? 'Sign in first to load your resume and roles.'
                : profileReady
                  ? `${readiness?.skillsCount ?? 0} skills · Resume ready`
                  : !readiness?.hasProfileCriteria
                    ? 'Add target roles or upload a resume.'
                    : 'Upload a resume for match scoring and autofill.'}
            </div>
          </div>
        </div>

        {user && !profileReady && (setupUrl || resumeUrl) && (
          <a
            href={!readiness?.hasProfileCriteria ? setupUrl || resumeUrl! : resumeUrl || setupUrl!}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary"
            style={{
              width: 'auto',
              padding: '4px 8px',
              fontSize: '11px',
              textDecoration: 'none',
              flexShrink: 0,
            }}
          >
            <ExternalLink size={11} /> Set Up
          </a>
        )}
      </div>

      {/* 3. AI Key (Optional) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          {byokUnlocked ? (
            <CheckCircle size={14} color="var(--status-green-text)" style={{ marginTop: 2 }} />
          ) : (
            <Circle size={14} color="var(--text-muted)" style={{ marginTop: 2 }} />
          )}
          <div>
            <div style={{ fontSize: '12px', fontWeight: 600 }}>3. AI key (optional)</div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {byokUnlocked
                ? `${byokProviderLabel}${byokStatus?.model ? ` (${byokStatus.model})` : ''}`
                : byokStatus?.hasVault
                  ? 'Saved key is locked.'
                  : 'Optional. Copy Markdown, ChatGPT/Claude, and saved autofill work without a key.'}
            </div>
          </div>
        </div>

        {user && (
          <button
            type="button"
            className="btn-secondary"
            style={{ width: 'auto', padding: '4px 8px', fontSize: '11px', flexShrink: 0 }}
            onClick={onOpenByokModal}
          >
            <KeyRound size={11} />
            {byokUnlocked ? 'Manage' : byokStatus?.hasVault ? 'Unlock' : 'Add Key'}
          </button>
        )}
      </div>
    </div>
  );
};
