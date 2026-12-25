import React, { useId, useState } from 'react';
import {
  Building,
  CheckCircle,
  Copy,
  Send,
  Sparkles,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import {
  ExtensionProfileDetectionResult,
  ExtractedProfileData,
  OutreachTargetStatus,
  ResolveProfileResponse,
} from '@runglane/shared-types';

interface OutreachProfileCardProps {
  tabId: number | null;
  user: { id: string; email: string } | null;
  profileDetection: ExtensionProfileDetectionResult;
  resolved: ResolveProfileResponse | null;
  outreachError: string | null;
  onSyncTabState: (tabId: number) => void;
  onRequireSignIn: () => void;
  onShowToast: (msg: string, variant?: 'success' | 'error') => void;
}

const STATUS_LABELS: Record<OutreachTargetStatus, string> = {
  APPLIED: 'Ready to Connect',
  CONNECT_SENT: 'Connect Sent',
  CONNECTED: 'Connected (Ready for Referral)',
  REFERRAL_SENT: 'Referral Sent',
  REPLIED: 'Replied',
  SKIPPED: 'Skipped',
};

interface OutreachDraftBodyProps {
  tabId: number | null;
  profile: ExtractedProfileData;
  resolved: ResolveProfileResponse | null;
  onSyncTabState: (tabId: number) => void;
  onShowToast: (msg: string, variant?: 'success' | 'error') => void;
}

const OutreachDraftBody: React.FC<OutreachDraftBodyProps> = ({
  tabId,
  profile,
  resolved,
  onSyncTabState,
  onShowToast,
}) => {
  const roleSelectId = useId();
  const draftTextareaId = useId();
  const statusSelectId = useId();
  const [draftText, setDraftText] = useState(() => resolved?.suggestedDraft || '');
  const [selectedAppId, setSelectedAppId] = useState(
    () =>
      resolved?.target?.jobApplicationId ||
      (resolved?.matchedApplications?.length === 1
        ? resolved.matchedApplications[0].jobApplicationId
        : resolved?.recentApplications?.[0]?.jobApplicationId || ''),
  );
  const [isBusy, setIsBusy] = useState(false);

  const isConnectMode = resolved?.suggestedAction === 'connect_note';
  const charCount = draftText.length;
  const overConnectLimit = isConnectMode && charCount > 300;
  const allApps =
    resolved?.matchedApplications && resolved.matchedApplications.length > 0
      ? resolved.matchedApplications
      : resolved?.recentApplications || [];
  const activeApp = allApps.find((a) => a.jobApplicationId === selectedAppId);

  const handleCopy = async () => {
    if (!draftText.trim()) return;
    await navigator.clipboard.writeText(draftText);
    onShowToast('Draft copied to clipboard');
  };

  const handleInsertIntoPage = () => {
    if (!tabId || !draftText.trim()) return;
    chrome.tabs.sendMessage(
      tabId,
      { type: 'INJECT_OUTREACH_DRAFT', text: draftText },
      async (res) => {
        if (chrome.runtime.lastError || !res?.success) {
          await navigator.clipboard.writeText(draftText);
          onShowToast(
            res?.error || 'Composer box not open yet — copied draft to clipboard instead.',
          );
        } else {
          onShowToast('Inserted draft into composer. Review and click Send.');
        }
      },
    );
  };

  const handleBindAndDraft = () => {
    if (!tabId || !selectedAppId) return;
    setIsBusy(true);
    chrome.runtime.sendMessage(
      {
        type: 'BIND_OUTREACH_TARGET',
        tabId,
        payload: {
          profileUrl: profile.profileUrl,
          platform: profile.platform,
          fullName: profile.fullName,
          headline: profile.headline,
          company: profile.company,
          externalHandle: profile.externalHandle,
          jobApplicationId: selectedAppId,
          connectionDegree: profile.connectionDegree,
          generateDraft: true,
        },
      },
      (res) => {
        setIsBusy(false);
        if (res?.success) {
          onShowToast('Linked to application & generated draft');
          onSyncTabState(tabId);
        } else {
          onShowToast(res?.error || 'Failed to bind profile', 'error');
        }
      },
    );
  };

  const handleStatusOverride = (nextStatus: OutreachTargetStatus) => {
    if (!tabId || isBusy || nextStatus === resolved?.target?.status) return;
    setIsBusy(true);
    if (resolved?.target) {
      chrome.runtime.sendMessage(
        {
          type: 'UPDATE_OUTREACH_TARGET',
          tabId,
          targetId: resolved.target.id,
          payload: {
            status: nextStatus,
            ...(isConnectMode
              ? { connectNoteDraft: draftText.slice(0, 300) }
              : profile.platform === 'x'
                ? { xOutreachDraft: draftText }
                : { referralDraft: draftText }),
          },
        },
        (res) => {
          setIsBusy(false);
          if (res?.success) {
            onShowToast(`Status updated: ${STATUS_LABELS[nextStatus]}`);
            onSyncTabState(tabId);
          } else {
            onShowToast(res?.error || 'Failed to update status', 'error');
          }
        },
      );
    } else {
      chrome.runtime.sendMessage(
        {
          type: 'BIND_OUTREACH_TARGET',
          tabId,
          payload: {
            profileUrl: profile.profileUrl,
            platform: profile.platform,
            fullName: profile.fullName,
            headline: profile.headline,
            company: profile.company,
            externalHandle: profile.externalHandle,
            jobApplicationId: selectedAppId || null,
            status: nextStatus,
            connectionDegree: profile.connectionDegree,
          },
        },
        (res) => {
          setIsBusy(false);
          if (res?.success) {
            onShowToast(`Recorded: ${STATUS_LABELS[nextStatus]}`);
            onSyncTabState(tabId);
          } else {
            onShowToast(res?.error || 'Failed to record status', 'error');
          }
        },
      );
    }
  };

  return (
    <>
      <div className="sp-stack-sm">
        <label className="skills-label" htmlFor={roleSelectId}>
          {resolved?.target?.jobApplication
            ? `Linked Role: ${resolved.target.jobApplication.job.company} — ${resolved.target.jobApplication.job.title}`
            : activeApp && resolved?.matchedApplications?.length === 1
              ? `Matched Role: ${activeApp.company} — ${activeApp.title}`
              : 'Select Applied Role'}
        </label>

        {(!resolved?.target?.jobApplication || resolved.needsDisambiguation) &&
          allApps.length > 0 && (
            <div className="sp-row-center">
              <select
                id={roleSelectId}
                aria-label="Select applied role"
                className="text-input sp-select-flex"
                value={selectedAppId}
                onChange={(e) => setSelectedAppId(e.target.value)}
              >
                {allApps.map((app) => (
                  <option key={app.jobApplicationId} value={app.jobApplicationId}>
                    {app.company} — {app.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn-secondary btn-auto sp-nowrap"
                onClick={handleBindAndDraft}
                disabled={isBusy || !selectedAppId}
              >
                <Sparkles size={12} /> {isBusy ? '...' : 'Draft'}
              </button>
            </div>
          )}

        {!resolved?.target?.jobApplication && allApps.length === 0 && (
          <p className="sp-note-xs">No APPLIED roles found in tracker yet.</p>
        )}
      </div>

      {(draftText || resolved?.target || resolved?.matchedApplications?.length === 1) && (
        <div className="sp-stack-sm">
          <div className="sp-row-between">
            <label className="skills-label" htmlFor={draftTextareaId}>
              {isConnectMode
                ? 'Connection Note'
                : resolved?.suggestedAction === 'x_dm'
                  ? 'X Outreach Draft'
                  : 'Tailored Referral Draft'}
            </label>
            {isConnectMode && (
              <span className={`sp-note-xs ${overConnectLimit ? 'sp-text-danger' : ''}`}>
                {charCount} / 300
              </span>
            )}
          </div>

          <textarea
            id={draftTextareaId}
            className="text-input sp-textarea-draft"
            rows={isConnectMode ? 4 : 6}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Click Draft above to generate a personalized note..."
          />

          <div className="btn-group-row">
            <button
              type="button"
              className="btn-primary"
              onClick={handleInsertIntoPage}
              disabled={!draftText.trim() || overConnectLimit}
            >
              <Send size={13} /> Insert into Box
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={handleCopy}
              disabled={!draftText.trim()}
            >
              <Copy size={13} /> Copy
            </button>
          </div>

          <p className="sp-meta-xs">
            After sending, confirm the recipient is {profile.fullName} and select the sent status
            below.
          </p>

          <div className="sp-row-between sp-divider-top">
            <label className="sp-meta-xs" htmlFor={statusSelectId}>
              Confirm status
            </label>
            <select
              id={statusSelectId}
              aria-label="Confirm outreach status"
              className="text-input sp-select-compact"
              value={resolved?.target?.status || 'APPLIED'}
              disabled={isBusy}
              onChange={(e) => handleStatusOverride(e.target.value as OutreachTargetStatus)}
            >
              <option value="APPLIED">Ready to Connect</option>
              <option value="CONNECT_SENT">Connect Sent</option>
              <option value="CONNECTED">Connected</option>
              <option value="REFERRAL_SENT">Referral Sent</option>
              <option value="REPLIED">Replied</option>
              <option value="SKIPPED">Skipped</option>
            </select>
          </div>
        </div>
      )}
    </>
  );
};

export const OutreachProfileCard: React.FC<OutreachProfileCardProps> = ({
  tabId,
  user,
  profileDetection,
  resolved,
  outreachError,
  onSyncTabState,
  onRequireSignIn,
  onShowToast,
}) => {
  const profile = profileDetection.profile;
  if (!profile) return null;

  const formKey = `${profile.profileUrl}:${resolved?.target?.id ?? ''}:${resolved?.suggestedDraft ?? ''}:${resolved?.matchedApplications?.length ?? 0}`;

  return (
    <div className="card">
      <div className="sp-row-between">
        <div className="status-badge status-detected">
          <UserCheck size={12} />
          <span>
            {profile.platform === 'linkedin' ? 'LinkedIn' : 'X'} Profile
            {profile.connectionDegree && profile.connectionDegree !== 'unknown'
              ? ` · ${profile.connectionDegree}`
              : ''}
          </span>
        </div>
        {resolved?.target && (
          <div className="status-badge status-db">
            <CheckCircle size={11} />
            <span>{STATUS_LABELS[resolved.target.status]}</span>
          </div>
        )}
      </div>

      <div className="job-title">{profile.fullName}</div>
      {(profile.headline || profile.company) && (
        <div className="job-meta-row">
          {profile.company && (
            <div className="job-meta-item">
              <Building size={13} />
              <span className="sp-text-strong">{profile.company}</span>
            </div>
          )}
          {profile.headline && (
            <div className="job-meta-item">
              <span>{profile.headline}</span>
            </div>
          )}
        </div>
      )}

      {!user ? (
        <div className="sp-stack-sm">
          <p className="sp-note-sm">
            Sign in to link this contact with an applied role and draft a message.
          </p>
          <button type="button" className="btn-primary" onClick={onRequireSignIn}>
            Sign In for Outreach
          </button>
        </div>
      ) : (
        <>
          {resolved?.autoPromotedFromFirstDegree && (
            <div className="sp-notice-green">
              1st-degree connection detected — auto-promoted to Connected with referral draft.
            </div>
          )}

          {resolved?.savedAsConnection && !resolved?.autoPromotedFromFirstDegree && (
            <div className="sp-notice-accent">
              Saved to your 1st-degree network cache{profile.company ? ` (${profile.company})` : ''}
              .
            </div>
          )}

          {outreachError && (
            <div role="alert" className="error-message">
              <AlertTriangle size={13} className="sp-inline-icon" />
              {outreachError}
            </div>
          )}

          <OutreachDraftBody
            key={formKey}
            tabId={tabId}
            profile={profile}
            resolved={resolved}
            onSyncTabState={onSyncTabState}
            onShowToast={onShowToast}
          />
        </>
      )}
    </div>
  );
};
