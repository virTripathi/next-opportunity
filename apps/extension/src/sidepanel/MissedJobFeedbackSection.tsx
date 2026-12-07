import React from 'react';
import { Briefcase, ExternalLink, Send } from 'lucide-react';

interface MissedJobFeedbackSectionProps {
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
}

/**
 * Idle empty-state card with optional missed-job feedback reporting for Slack-configured setups.
 */
export const MissedJobFeedbackSection: React.FC<MissedJobFeedbackSectionProps> = ({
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
}) => (
  <div className="card" style={{ textAlign: 'center', padding: '24px 16px' }}>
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
      Open a job posting, application form, or LinkedIn/X profile to analyze fit, autofill fields,
      or draft outreach.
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
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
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
          <button className="btn-primary" onClick={onReportMissedJob} disabled={isReportingMissed}>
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
);
