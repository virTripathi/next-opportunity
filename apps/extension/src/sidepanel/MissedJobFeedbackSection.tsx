import React from 'react';
import { Briefcase, ExternalLink, Send } from 'lucide-react';
import type { ExtensionByokStatusSummary, OnboardingReadiness } from '@nextop/shared-types';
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

      <div className="card" style={{ textAlign: 'center', padding: '20px 16px' }}>
        <div className="status-badge status-db" style={{ margin: '0 auto 10px auto' }}>
          <Briefcase size={13} />
          <span>Ready</span>
        </div>
        <p
          style={{
            color: 'var(--text-muted)',
            fontSize: '12px',
            marginBottom: safeWebBaseUrl || feedbackEnabled ? '12px' : '0',
          }}
        >
          Open a job posting, application form, or LinkedIn/X profile to analyze fit, autofill
          fields, or draft outreach.
        </p>
        {safeWebBaseUrl && (
          <a
            href={safeWebBaseUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary"
            style={{
              textDecoration: 'none',
              marginBottom: feedbackEnabled ? '12px' : '0',
            }}
          >
            <ExternalLink size={13} /> Open Web Dashboard
          </a>
        )}

        {feedbackEnabled && (
          <div
            style={{
              borderTop: '1px solid var(--border-color)',
              paddingTop: '14px',
            }}
          >
            <p style={{ fontSize: '12px', fontWeight: 600, marginBottom: '8px' }}>
              Is this actually a job posting?
            </p>
            {showMissedJobNote && (
              <textarea
                className="text-input"
                rows={2}
                placeholder="Optional note (e.g. description layout, iframe)..."
                value={missedJobNote}
                onChange={(e) => setMissedJobNote(e.target.value)}
                style={{ fontSize: '11px', resize: 'vertical', marginBottom: '8px' }}
              />
            )}
            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '6px',
                fontSize: '11px',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                margin: '8px auto 12px auto',
                maxWidth: '280px',
                textAlign: 'left',
              }}
            >
              <input
                type="checkbox"
                checked={includeDomForMissed}
                onChange={(e) => setIncludeDomForMissed(e.target.checked)}
                style={{ marginTop: '2px', cursor: 'pointer' }}
              />
              <span>Include page HTML snapshot for troubleshooting (optional).</span>
            </label>
            <div className="btn-group-row" style={{ justifyContent: 'center' }}>
              <button
                className="btn-primary"
                onClick={onReportMissedJob}
                disabled={isReportingMissed}
              >
                <Send size={13} />
                {isReportingMissed ? 'Reporting...' : 'Report Missed Job'}
              </button>
              {!showMissedJobNote && (
                <button className="btn-secondary" onClick={() => setShowMissedJobNote(true)}>
                  Add Note
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
};
