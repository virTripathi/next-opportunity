import React from 'react';
import { Briefcase, ExternalLink, LogIn, Send } from 'lucide-react';
import type { ExtensionByokStatusSummary, OnboardingReadiness } from '@runglane/shared-types';
import { OnboardingChecklistCard } from './OnboardingChecklistCard';

interface MissedJobFeedbackSectionProps {
  user?: { id: string; email: string } | null;
  readiness?: OnboardingReadiness | null;
  byokStatus?: ExtensionByokStatusSummary | null;
  safeWebBaseUrl: string | null;
  feedbackEnabled: boolean;
  showMissedJobNote: boolean;
  setShowMissedJobNote: (val: boolean) => void;
  missedJobNote: string;
  setMissedJobNote: (val: string) => void;
  includeDomForMissed: boolean;
  setIncludeDomForMissed: (val: boolean) => void;
  isReportingMissed: boolean;
  onReportMissedJob: () => void;
  onRequireSignIn?: () => void;
  onOpenByokModal?: () => void;
}

/**
 * Idle empty-state card with setup readiness checklist and optional missed-job reporting.
 */
export const MissedJobFeedbackSection: React.FC<MissedJobFeedbackSectionProps> = ({
  user = null,
  readiness = null,
  byokStatus = null,
  safeWebBaseUrl,
  feedbackEnabled,
  showMissedJobNote,
  setShowMissedJobNote,
  missedJobNote,
  setMissedJobNote,
  includeDomForMissed,
  setIncludeDomForMissed,
  isReportingMissed,
  onReportMissedJob,
  onRequireSignIn,
  onOpenByokModal,
}) => {
  const showSetupChecklist =
    !user || !readiness?.hasProfileCriteria || !readiness?.hasCvDocument || !byokStatus?.unlocked;

  return (
    <>
      {showSetupChecklist && onRequireSignIn && onOpenByokModal && (
        <OnboardingChecklistCard
          user={user}
          readiness={readiness}
          byokStatus={byokStatus}
          safeWebBaseUrl={safeWebBaseUrl}
          onRequireSignIn={onRequireSignIn}
          onOpenByokModal={onOpenByokModal}
        />
      )}

      <div className="card sp-card-centered">
        <div className="status-badge status-db sp-badge-center">
          <Briefcase size={13} />
          <span>Ready</span>
        </div>
        <p className="sp-note-sm sp-note-center">
          Open a job posting, application form, or LinkedIn/X profile to analyze fit, autofill
          fields, or draft outreach.
        </p>
        {safeWebBaseUrl && (
          <a
            href={safeWebBaseUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary sp-link-btn"
          >
            <ExternalLink size={13} /> Open Web Dashboard
          </a>
        )}

        {feedbackEnabled && (
          <div className="sp-missed-box">
            <p className="sp-item-title">Is this actually a job posting?</p>
            {user ? (
              <>
                {showMissedJobNote && (
                  <textarea
                    className="text-input sp-textarea-sm"
                    rows={2}
                    aria-label="Optional missed job note"
                    placeholder="Optional note (e.g. description layout, iframe)..."
                    value={missedJobNote}
                    onChange={(e) => setMissedJobNote(e.target.value)}
                  />
                )}
                <label className="sp-checkbox-row sp-checkbox-centered">
                  <input
                    type="checkbox"
                    checked={includeDomForMissed}
                    onChange={(e) => setIncludeDomForMissed(e.target.checked)}
                  />
                  <span>Include page HTML snapshot for troubleshooting (optional).</span>
                </label>
                <div className="btn-group-row sp-row-actions-center">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={onReportMissedJob}
                    disabled={isReportingMissed}
                  >
                    <Send size={13} />
                    {isReportingMissed ? 'Reporting...' : 'Report Missed Job'}
                  </button>
                  {!showMissedJobNote && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setShowMissedJobNote(true)}
                    >
                      Add Note
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <p className="sp-note-xs sp-note-center">
                  Sign in to report a missed job posting to engineering.
                </p>
                {onRequireSignIn && (
                  <div className="btn-group-row sp-row-actions-center">
                    <button type="button" className="btn-secondary" onClick={onRequireSignIn}>
                      <LogIn size={13} />
                      Sign In to Report Missed Job
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
};
