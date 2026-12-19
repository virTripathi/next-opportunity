import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import {
  formatDimensionScore,
  getDimensionScoreTier,
  type JobReportData,
} from '@nextop/shared-types';

interface JobReportCardProps {
  reportData: JobReportData;
}

export const JobReportCard: React.FC<JobReportCardProps> = ({ reportData }) => {
  const [showPrep, setShowPrep] = useState(false);

  const blockers = reportData.blockers ?? [];
  const dimensions = reportData.dimensions ?? [];
  const strongestMatches = reportData.strongestMatches ?? [];
  const gapsAndRisks = reportData.gapsAndRisks ?? [];
  const talkingPoints = reportData.talkingPoints ?? [];
  const nextSteps = reportData.nextSteps ?? [];
  const hasPrepSection = talkingPoints.length > 0 || nextSteps.length > 0;

  return (
    <div className="structured-report">
      {blockers.length > 0 && (
        <div className="report-blockers">
          {blockers.map((blocker, idx) => (
            <div
              key={idx}
              className={`report-blocker-item ${blocker.severity === 'high' ? 'severity-high' : 'severity-medium'}`}
            >
              <AlertTriangle size={13} className="report-blocker-icon" />
              <div>
                <div className="report-blocker-label">{blocker.label}</div>
                <div className="report-blocker-detail">{blocker.detail}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {reportData.headline && <div className="report-headline">{reportData.headline}</div>}

      {reportData.roleOverview && (
        <div className="report-section">
          <div className="skills-label">Role Snapshot</div>
          {reportData.roleOverview.summary && (
            <div className="report-body-text">{reportData.roleOverview.summary}</div>
          )}
          <div className="report-meta-pills">
            {reportData.roleOverview.location && (
              <span className="report-meta-pill">{reportData.roleOverview.location}</span>
            )}
            {reportData.roleOverview.workArrangement && (
              <span className="report-meta-pill">{reportData.roleOverview.workArrangement}</span>
            )}
            {reportData.roleOverview.compensation && (
              <span className="report-meta-pill">{reportData.roleOverview.compensation}</span>
            )}
          </div>
        </div>
      )}

      {dimensions.length > 0 && (
        <div className="report-section">
          <div className="skills-label">Fit Breakdown</div>
          <div className="report-dimensions">
            {dimensions.map((dim, idx) => {
              const clamped = Math.max(0, Math.min(10, dim.score));
              const tier = getDimensionScoreTier(clamped);
              const fillColor =
                tier === 'high'
                  ? 'var(--status-green-text)'
                  : tier === 'medium'
                    ? 'var(--accent-primary)'
                    : 'var(--status-red-text)';
              return (
                <div key={idx} className="report-dimension-row">
                  <div className="report-dimension-header">
                    <span className="report-dimension-name">{dim.name}</span>
                    <span className="report-dimension-score" style={{ color: fillColor }}>
                      {formatDimensionScore(clamped)}
                    </span>
                  </div>
                  <div className="report-dimension-bar">
                    <div
                      className="report-dimension-fill"
                      style={{ width: `${clamped * 10}%`, backgroundColor: fillColor }}
                    />
                  </div>
                  <div className="report-dimension-summary">{dim.summary}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {strongestMatches.length > 0 && (
        <div className="report-section">
          <div className="skills-label">Strongest Matches</div>
          <ul className="report-bullet-list">
            {strongestMatches.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {gapsAndRisks.length > 0 && (
        <div className="report-section">
          <div className="skills-label">Gaps &amp; Risks</div>
          <ul className="report-bullet-list">
            {gapsAndRisks.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {reportData.compensationTakeaway && (
        <div className="report-section">
          <div className="skills-label">Compensation Takeaway</div>
          <div className="report-body-text">{reportData.compensationTakeaway}</div>
        </div>
      )}

      {hasPrepSection && (
        <div className="report-section">
          <button
            type="button"
            className="report-toggle-btn"
            onClick={() => setShowPrep((prev) => !prev)}
          >
            <span>Talking Points &amp; Next Steps</span>
            {showPrep ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          {showPrep && (
            <div className="report-prep-body">
              {talkingPoints.length > 0 && (
                <div>
                  <div className="skills-label" style={{ marginBottom: 4 }}>
                    Talking Points
                  </div>
                  <ul className="report-bullet-list">
                    {talkingPoints.map((pt, idx) => (
                      <li key={idx}>{pt}</li>
                    ))}
                  </ul>
                </div>
              )}
              {nextSteps.length > 0 && (
                <div>
                  <div className="skills-label" style={{ marginBottom: 4 }}>
                    Next Steps
                  </div>
                  <ul className="report-bullet-list">
                    {nextSteps.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
