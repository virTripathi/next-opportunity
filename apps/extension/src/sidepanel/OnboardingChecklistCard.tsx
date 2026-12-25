import React from 'react';
import { CheckCircle, Circle, ExternalLink, KeyRound, LogIn } from 'lucide-react';
import {
  BYOK_PROVIDER_CATALOG,
  type ExtensionByokStatusSummary,
  type OnboardingReadiness,
} from '@runglane/shared-types';
import { isSafeHttpUrl } from '@runglane/shared-types/url';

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
    <div className="card">
      <div className="sp-row-between">
        <span className="sp-heading-xs">Setup Checklist</span>
        <span className="sp-meta-xs">
          {user && profileReady ? (byokUnlocked ? 'Ready' : 'Basic mode') : 'Action needed'}
        </span>
      </div>

      {/* 1. Account */}
      <div className="sp-checklist-row">
        <div className="sp-row-start">
          {user ? (
            <CheckCircle size={14} color="var(--status-green-text)" className="sp-icon-top" />
          ) : (
            <Circle size={14} color="var(--text-muted)" className="sp-icon-top" />
          )}
          <div>
            <div className="sp-item-title">1. Connect account</div>
            <div className="sp-note-xs">
              {user ? `Signed in as ${user.email}` : 'Sign in or link from your web session.'}
            </div>
          </div>
        </div>

        {!user && (
          <div className="sp-row-actions">
            {connectUrl && (
              <a
                href={connectUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary btn-compact"
              >
                <ExternalLink size={11} /> Web
              </a>
            )}
            <button type="button" className="btn-primary btn-compact" onClick={onRequireSignIn}>
              <LogIn size={11} /> Sign In
            </button>
          </div>
        )}
      </div>

      {/* 2. Profile & CV */}
      <div className="sp-checklist-row">
        <div className="sp-row-start">
          {user && profileReady ? (
            <CheckCircle size={14} color="var(--status-green-text)" className="sp-icon-top" />
          ) : (
            <Circle size={14} color="var(--text-muted)" className="sp-icon-top" />
          )}
          <div>
            <div className="sp-item-title">2. Profile &amp; resume</div>
            <div className="sp-note-xs">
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
            className="btn-secondary btn-compact"
          >
            <ExternalLink size={11} /> Set Up
          </a>
        )}
      </div>

      {/* 3. AI Key (Optional) */}
      <div className="sp-checklist-row-last">
        <div className="sp-row-start">
          {byokUnlocked ? (
            <CheckCircle size={14} color="var(--status-green-text)" className="sp-icon-top" />
          ) : (
            <Circle size={14} color="var(--text-muted)" className="sp-icon-top" />
          )}
          <div>
            <div className="sp-item-title">3. AI key (optional)</div>
            <div className="sp-note-xs">
              {byokUnlocked
                ? `${byokProviderLabel}${byokStatus?.model ? ` (${byokStatus.model})` : ''}`
                : byokStatus?.hasVault
                  ? 'Saved key is locked.'
                  : 'Optional. Copy Markdown, ChatGPT/Claude, and saved autofill work without a key.'}
            </div>
          </div>
        </div>

        {user && (
          <button type="button" className="btn-secondary btn-compact" onClick={onOpenByokModal}>
            <KeyRound size={11} />
            {byokUnlocked ? 'Manage' : byokStatus?.hasVault ? 'Unlock' : 'Add Key'}
          </button>
        )}
      </div>
    </div>
  );
};
