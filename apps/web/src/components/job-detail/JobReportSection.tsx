import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { JobReportData } from '@runglane/shared-types';
import { formatDimensionScore } from '../../utils/score';
import { Badge } from '../ui/badge';
import { CollapsibleSectionCard } from './CollapsibleSectionCard';

interface JobReportSectionProps {
  reportData: JobReportData;
  isOpen: boolean;
  onToggle: () => void;
}

/**
 * Renders structured job fit analysis in plain-language cards inside a collapsible section.
 */
export const JobReportSection: React.FC<JobReportSectionProps> = ({
  reportData,
  isOpen,
  onToggle,
}) => {
  const blockers = reportData.blockers ?? [];
  const dimensions = reportData.dimensions ?? [];
  const strongestMatches = reportData.strongestMatches ?? [];
  const gapsAndRisks = reportData.gapsAndRisks ?? [];
  const talkingPoints = reportData.talkingPoints ?? [];
  const nextSteps = reportData.nextSteps ?? [];

  const headerBadge =
    blockers.length > 0 ? (
      <Badge variant="subtle">
        {blockers.length} {blockers.length === 1 ? 'blocker' : 'blockers'}
      </Badge>
    ) : undefined;

  return (
    <CollapsibleSectionCard
      title="Fit & Strategy Breakdown"
      isOpen={isOpen}
      onToggle={onToggle}
      headerBadge={headerBadge}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {blockers.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {blockers.map((blocker, idx) => {
              const isHigh = blocker.severity === 'high';
              return (
                <div
                  key={idx}
                  role="note"
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: isHigh
                      ? '1px solid rgba(239, 68, 68, 0.35)'
                      : '1px solid rgba(245, 158, 11, 0.35)',
                    backgroundColor: isHigh
                      ? 'rgba(239, 68, 68, 0.08)'
                      : 'rgba(245, 158, 11, 0.08)',
                  }}
                >
                  <AlertTriangle
                    size={16}
                    color={isHigh ? 'var(--status-red-text)' : 'var(--status-amber-text)'}
                    style={{ flexShrink: 0, marginTop: 2 }}
                  />
                  <div>
                    <div
                      style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-main)' }}
                    >
                      {blocker.label}
                    </div>
                    <div
                      style={{ fontSize: '0.84rem', color: 'var(--text-dim)', lineHeight: 1.45 }}
                    >
                      {blocker.detail}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {reportData.headline && (
          <p
            style={{
              margin: 0,
              fontSize: '0.95rem',
              fontWeight: 600,
              lineHeight: 1.5,
              color: 'var(--text-main)',
            }}
          >
            {reportData.headline}
          </p>
        )}

        {reportData.roleOverview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-dim)' }}>
              Role Snapshot
            </div>
            {reportData.roleOverview.summary && (
              <p
                style={{
                  margin: 0,
                  fontSize: '0.88rem',
                  lineHeight: 1.55,
                  color: 'var(--text-main)',
                }}
              >
                {reportData.roleOverview.summary}
              </p>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {reportData.roleOverview.location && (
                <Badge variant="subtle">{reportData.roleOverview.location}</Badge>
              )}
              {reportData.roleOverview.workArrangement && (
                <Badge variant="subtle">{reportData.roleOverview.workArrangement}</Badge>
              )}
              {reportData.roleOverview.compensation && (
                <Badge variant="subtle">{reportData.roleOverview.compensation}</Badge>
              )}
            </div>
          </div>
        )}

        {dimensions.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-dim)' }}>
              Dimension Scores
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 10,
              }}
            >
              {dimensions.map((dim, idx) => {
                return (
                  <div
                    key={idx}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-card-subtle)',
                    }}
                  >
                    <div
                      style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}
                    >
                      <span style={{ fontWeight: 600, fontSize: '0.84rem' }}>{dim.name}</span>
                      <span style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                        {formatDimensionScore(dim.score)}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', lineHeight: 1.45 }}>
                      {dim.summary}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {(strongestMatches.length > 0 || gapsAndRisks.length > 0) && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 14,
            }}
          >
            {strongestMatches.length > 0 && (
              <div>
                <div
                  style={{
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: 'var(--text-dim)',
                    marginBottom: 6,
                  }}
                >
                  Strongest Matches
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.86rem', lineHeight: 1.55 }}>
                  {strongestMatches.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            {gapsAndRisks.length > 0 && (
              <div>
                <div
                  style={{
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: 'var(--text-dim)',
                    marginBottom: 6,
                  }}
                >
                  Gaps &amp; Risks
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.86rem', lineHeight: 1.55 }}>
                  {gapsAndRisks.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {reportData.compensationTakeaway && (
          <div>
            <div
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                color: 'var(--text-dim)',
                marginBottom: 4,
              }}
            >
              Compensation Takeaway
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '0.88rem',
                lineHeight: 1.55,
                color: 'var(--text-main)',
              }}
            >
              {reportData.compensationTakeaway}
            </p>
          </div>
        )}

        {talkingPoints.length > 0 && (
          <div>
            <div
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                color: 'var(--text-dim)',
                marginBottom: 6,
              }}
            >
              Talking Points
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.86rem', lineHeight: 1.55 }}>
              {talkingPoints.map((pt, idx) => (
                <li key={idx}>{pt}</li>
              ))}
            </ul>
          </div>
        )}

        {nextSteps.length > 0 && (
          <div>
            <div
              style={{
                fontSize: '0.78rem',
                fontWeight: 700,
                color: 'var(--text-dim)',
                marginBottom: 6,
              }}
            >
              Next Steps
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.86rem', lineHeight: 1.55 }}>
              {nextSteps.map((step, idx) => (
                <li key={idx}>{step}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </CollapsibleSectionCard>
  );
};
